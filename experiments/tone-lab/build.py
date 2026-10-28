"""Prepare local, embedded DI phrases for an independent real-time tone lab."""
import base64
import ctypes as C
import importlib.util
import json
import math
from pathlib import Path
import shutil
import subprocess
import sys

import imageio_ffmpeg
import numpy as np

sys.dont_write_bytecode = True
ROOT = Path(__file__).resolve().parents[2]
BASE = Path(__file__).resolve().parent
OUT = ROOT / 'experiments' / '.runtime' / 'tone-lab'
OUT.mkdir(parents=True, exist_ok=True)
for filename in ['tone-engine.js', 'tone-ui.js', '调音实验台.html']:
    shutil.copyfile(BASE / filename, OUT / filename)
spec = importlib.util.spec_from_file_location('bank_render', ROOT / 'experiments/guitar-source-audition/render.py')
bank = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bank)
manifest = json.loads((ROOT / 'experiments/.runtime/guitar-source-audition/sources.json').read_text(encoding='utf-8'))
levels = json.loads((ROOT / 'experiments/.runtime/clean-amp-audition/render-metrics.json').read_text(encoding='utf-8'))
source = Path(next(v['source'] for v in manifest['versions'] if v['id'] == 'tele-neck'))
RATE, FADE, STEPS = 48000, 384, 16


def render(section):
    """Native SF3, same notes/velocities/bends; fade only the replaced old voice."""
    synth = bank.SoundFont(source)
    result = np.zeros((section['frames'], 2), dtype=np.float32)
    events, previous, owners = [], {}, {}
    try:
        for index, voice in enumerate(section['plan']):
            if voice['volume'] <= 0:
                continue
            frame = round((section['lead'] + voice['start']) * RATE)
            events.extend([(frame, 2, 'on', index, 0),
                           (round((section['lead'] + voice['end']) * RATE), 0, 'off', index, 0)])
            for t in np.arange(0, voice['end'] - voice['start'], 1 / 240):
                pitch = bank.native.pitch_at(voice, float(t))
                wheel = max(0, min(16383, round(8192 + (pitch - voice['midi']) / 12 * 8192)))
                events.append((round((section['lead'] + voice['start'] + t) * RATE), 3, 'pitch', index, wheel))
            if voice['string'] in previous:
                old = previous[voice['string']]
                for step in range(1, STEPS + 1):
                    gain = max(.0001, .5 + .5 * math.cos(math.pi * step / STEPS))
                    events.append((frame + round(FADE * step / STEPS), 1, 'fade', old, gain))
                events.append((frame + FADE + 128, 1, 'kill', old, 0))
            previous[voice['string']] = index
        events.sort()
        cursor = 0
        for frame, _, kind, index, value in events:
            frame = min(len(result), max(0, frame))
            if frame > cursor:
                pointer = C.c_void_p(result.ctypes.data + cursor * 8)
                synth.call('write_float', frame - cursor, pointer, 0, 2, pointer, 1, 2)
                cursor = frame
            voice = section['plan'][index]
            channel = synth.channels[index % len(synth.channels)]
            attenuation = -200 * math.log10(max(.0001, voice['volume'] / .16))
            if kind == 'on':
                # The supplied phrases never need to reuse an occupied channel.
                if channel in owners:
                    raise RuntimeError('Phrase exceeds independent voice capacity')
                synth.call('all_sounds_off', channel)
                owners[channel] = index
                synth.call('pitch_bend', channel, 8192)
                synth.call('set_gen', channel, 48, attenuation)
                velocity = max(1, min(127, round(voice['velocity'] * 127 / 100) - 15))
                synth.call('noteon', channel, voice['midi'], velocity)
            elif owners.get(channel) == index:
                if kind == 'off':
                    synth.call('noteoff', channel, voice['midi'])
                    # Keep ownership until replacement/end: native release can ring.
                elif kind == 'fade':
                    synth.call('set_gen', channel, 48, attenuation - 200 * math.log10(value))
                elif kind == 'kill':
                    synth.call('all_sounds_off', channel)
                    owners.pop(channel, None)
                elif kind == 'pitch':
                    synth.call('pitch_bend', channel, value)
        if cursor < len(result):
            pointer = C.c_void_p(result.ctypes.data + cursor * 8)
            synth.call('write_float', len(result) - cursor, pointer, 0, 2, pointer, 1, 2)
        return result
    finally:
        synth.close()


def encode(values, target):
    subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), '-hide_banner', '-loglevel', 'error', '-y',
                    '-f', 'f32le', '-ar', str(RATE), '-ac', '1', '-i', 'pipe:0',
                    '-c:a', 'flac', '-sample_fmt', 's32', '-compression_level', '8', str(target)],
                   input=values.astype('<f4').tobytes(), check=True)
    return base64.b64encode(target.read_bytes()).decode('ascii')


def main():
    # Original Karoryfer native render stays as a second source reference.
    # It is not represented as having the new SF3 release scheduler.
    payload = {'version': 1, 'rate': RATE, 'banks': [
        {'id': 'tele', 'title': 'F · Telecaster 琴颈', 'detail': '直接输入采样；同弦换音使用短淡出。'},
        {'id': 'black', 'title': 'C · Black / Hofner', 'detail': '保留之前的原生采样器演奏，作为第二种琴的参照。'}],
        'clips': [], 'audio': {}, 'cabinets': {}}
    metrics = []
    for section in manifest['sections']:
        key = section['id']
        payload['clips'].append({'id': key, 'title': section['title'], 'duration': section['frames'] / RATE})
        for identity in ['tele', 'black']:
            raw = (render(section) if identity == 'tele' else
                   np.fromfile(ROOT / f'experiments/.runtime/guitar-source-audition/black-{key}.raw.f32', dtype='<f4').reshape(-1, 2))
            audio = raw.mean(axis=1) * levels['inputMetrics'][identity]['gain']
            if len(audio) != section['frames'] or not np.isfinite(audio).all() or not np.any(audio):
                raise RuntimeError('Invalid audio')
            # A short file-edge taper avoids loop-boundary discontinuities;
            # musical note timings and the complete natural endings are retained.
            n = 240
            audio[:n] *= np.linspace(0, 1, n)
            audio[-n:] *= np.linspace(1, 0, n)
            audio.astype('<f4').tofile(OUT / f'{identity}-{key}.f32')
            payload['audio'][identity + '-' + key] = encode(audio, OUT / f'{identity}-{key}.flac')
            metrics.append({'bank': identity, 'clip': key, 'peak': float(np.max(np.abs(audio))),
                            'rms': float(np.sqrt(np.mean(audio ** 2))), 'frames': len(audio)})
            print('Prepared', identity, key, flush=True)
    for key, filename in [('british', ROOT / 'app/web/audio/instruments/electric-direct/cabinet.wav'),
                          ('modern', ROOT / 'experiments/.runtime/electric-effects/ir/4x12_modern.wav')]:
        shutil.copyfile(filename, OUT / f'{key}-cabinet.wav')
        payload['cabinets'][key] = base64.b64encode(filename.read_bytes()).decode('ascii')
    # The proven compensation is used as an initial level reference only.
    payload['calibration'] = json.loads((ROOT / 'app/web/audio/electric-amp-calibration.json').read_text(encoding='utf-8'))
    (OUT / 'media.js').write_text('window.TONE_MEDIA=' + json.dumps(payload, ensure_ascii=False, separators=(',', ':')) + ';', encoding='utf-8')
    (OUT / 'media-metrics.json').write_text(json.dumps({'metrics': metrics, 'sourceGain': levels['inputMetrics'],
        'note': 'One fixed input gain per bank, never normalize individual notes or phrases. F uses native old-voice attenuation; C is the existing native reference. This lab uses prerecorded DI performance, not a new real-time SF3 instrument.'}, ensure_ascii=False, indent=2), encoding='utf-8')
    print('Media bundle ready', (OUT / 'media.js').stat().st_size, flush=True)


if __name__ == '__main__':
    main()
