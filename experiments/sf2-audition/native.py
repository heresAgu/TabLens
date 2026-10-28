"""Render the supplied SF2 with portable FluidSynth; never edit the source bank."""
import argparse
import ctypes as C
import hashlib
import json
import math
import os
from pathlib import Path
import shutil
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'experiments' / '.runtime' / 'sf2-audition'


class Fluid:
    def __init__(self, source):
        binary = next((OUT / 'tools').rglob('libfluidsynth-3.dll'))
        self.directory = os.add_dll_directory(str(binary.parent))
        self.lib = C.CDLL(str(binary))
        signatures = {
            'new_fluid_settings': (C.c_void_p, []),
            'fluid_settings_setnum': (C.c_int, [C.c_void_p, C.c_char_p, C.c_double]),
            'fluid_settings_setint': (C.c_int, [C.c_void_p, C.c_char_p, C.c_int]),
            'new_fluid_synth': (C.c_void_p, [C.c_void_p]),
            'fluid_synth_sfload': (C.c_int, [C.c_void_p, C.c_char_p, C.c_int]),
            'fluid_synth_program_select': (C.c_int, [C.c_void_p, C.c_int, C.c_int, C.c_int, C.c_int]),
            'fluid_synth_cc': (C.c_int, [C.c_void_p, C.c_int, C.c_int, C.c_int]),
            'fluid_synth_pitch_wheel_sens': (C.c_int, [C.c_void_p, C.c_int, C.c_int]),
            'fluid_synth_pitch_bend': (C.c_int, [C.c_void_p, C.c_int, C.c_int]),
            'fluid_synth_noteon': (C.c_int, [C.c_void_p, C.c_int, C.c_int, C.c_int]),
            'fluid_synth_noteoff': (C.c_int, [C.c_void_p, C.c_int, C.c_int]),
            'fluid_synth_set_gen': (C.c_int, [C.c_void_p, C.c_int, C.c_int, C.c_float]),
            'fluid_synth_set_interp_method': (C.c_int, [C.c_void_p, C.c_int, C.c_int]),
            'fluid_synth_all_sounds_off': (C.c_int, [C.c_void_p, C.c_int]),
            'fluid_synth_write_float': (C.c_int, [C.c_void_p, C.c_int, C.c_void_p, C.c_int, C.c_int, C.c_void_p, C.c_int, C.c_int]),
            'delete_fluid_synth': (None, [C.c_void_p]),
            'delete_fluid_settings': (None, [C.c_void_p]),
        }
        for name, (result, arguments) in signatures.items():
            function = getattr(self.lib, name)
            function.restype, function.argtypes = result, arguments
        self.settings = self.lib.new_fluid_settings()
        for key, value in [('synth.sample-rate', 48000), ('synth.gain', .25)]:
            self.lib.fluid_settings_setnum(self.settings, key.encode(), value)
        for key, value in [('synth.reverb.active', 0), ('synth.chorus.active', 0),
                           ('synth.midi-channels', 64), ('synth.polyphony', 512), ('synth.cpu-cores', 1)]:
            self.lib.fluid_settings_setint(self.settings, key.encode(), value)
        self.synth = self.lib.new_fluid_synth(self.settings)
        if not self.synth:
            raise RuntimeError('Could not create FluidSynth')
        self.bank = self.lib.fluid_synth_sfload(self.synth, str(source).encode('utf-8'), 0)
        if self.bank < 0:
            raise RuntimeError('Cannot read the supplied SoundFont')
        self.channels = [channel for channel in range(64) if channel != 9]
        for channel in self.channels:
            self.call('program_select', channel, self.bank, 0, 0)
            self.call('pitch_wheel_sens', channel, 12)
            self.call('cc', channel, 7, 127)
            self.call('cc', channel, 11, 127)
            self.call('cc', channel, 91, 0)
            self.call('cc', channel, 93, 0)
        self.call('set_interp_method', -1, 7)

    def call(self, name, *arguments):
        result = getattr(self.lib, 'fluid_synth_' + name)(self.synth, *arguments)
        if result != 0:
            raise RuntimeError(f'FluidSynth {name} failed: {result}')

    def close(self):
        self.lib.delete_fluid_synth(self.synth)
        self.lib.delete_fluid_settings(self.settings)
        self.directory.close()

    def render(self, section, extra_velocity):
        rate, lead = section['rate'], section['lead']
        audio = np.zeros((section['frames'], 2), dtype=np.float32)
        events = []
        for index, voice in enumerate(section['plan']):
            if voice['volume'] <= 0:
                continue
            events.extend([(round((lead + voice['start']) * rate), 2, 'on', index, None),
                           (round((lead + voice['end']) * rate), 0, 'off', index, None)])
            last = None
            for t in np.arange(0, voice['end'] - voice['start'], 1 / 240):
                pitch = pitch_at(voice, float(t))
                wheel = max(0, min(16383, round(8192 + (pitch - voice['midi']) / 12 * 8192)))
                if wheel != last:
                    events.append((round((lead + voice['start'] + t) * rate), 3, 'pitch', index, wheel))
                    last = wheel
        events.sort()
        owners, previous_string, cursor = {}, {}, 0
        for channel in self.channels:
            self.call('all_sounds_off', channel)
        for frame, _, kind, index, value in events:
            frame = min(len(audio), max(0, frame))
            if frame > cursor:
                pointer = C.c_void_p(audio.ctypes.data + cursor * 8)
                self.call('write_float', frame - cursor, pointer, 0, 2, pointer, 1, 2)
                cursor = frame
            voice = section['plan'][index]
            channel = self.channels[index % len(self.channels)]
            if kind == 'on':
                # Each physical string replaces its previous vibration at a new
                # pluck. Other-string note-off envelopes remain native SF2.
                previous = previous_string.get(voice['string'])
                if previous is not None and owners.get(previous[0]) == previous[1]:
                    self.call('all_sounds_off', previous[0])
                    owners.pop(previous[0], None)
                self.call('all_sounds_off', channel)
                owners[channel] = index
                previous_string[voice['string']] = (channel, index)
                self.call('pitch_bend', channel, 8192)
                scale = max(.0001, voice['volume'] / .16)
                self.call('set_gen', channel, 48, -200 * math.log10(scale))
                velocity = max(1, min(127, round(voice['velocity'] * 127 / 100) + extra_velocity))
                self.call('noteon', channel, voice['midi'], velocity)
            elif owners.get(channel) == index:
                if kind == 'off':
                    self.call('noteoff', channel, voice['midi'])
                else:
                    self.call('pitch_bend', channel, value)
        if cursor < len(audio):
            pointer = C.c_void_p(audio.ctypes.data + cursor * 8)
            self.call('write_float', len(audio) - cursor, pointer, 0, 2, pointer, 1, 2)
        if not np.isfinite(audio).all() or not np.any(audio):
            raise RuntimeError('Silent or invalid SoundFont render')
        return audio


def pitch_at(voice, time):
    pitch = voice['midi']
    for transition in voice.get('transitions', []):
        if time >= transition['at']:
            pitch = transition['midi']
            continue
        if transition['type'] in ('slide', 'bend'):
            begin = transition.get('begin', transition['at'] - transition.get('gap', 0) * transition.get('ratio', .2))
            if time > begin:
                pitch += (transition['midi'] - pitch) * (time - begin) / (transition['at'] - begin)
        break
    for window in voice.get('vibratos', []):
        if window['begin'] <= time < window['end']:
            elapsed, duration = time - window['begin'], window['end'] - window['begin']
            fade_in, fade_out = min(1, elapsed / .2), min(1, (duration - elapsed) / .07)
            cents = window['depth'] * (.5 - .5 * math.cos(math.pi * fade_in)) * max(0, fade_out)
            pitch += cents * math.sin(2 * math.pi * window['rate'] * elapsed) / 100
    return pitch


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--sf2', type=Path, required=True)
    source = parser.parse_args().sf2.resolve(strict=True)
    source_hash = hashlib.file_digest(source.open('rb'), 'sha256').hexdigest()
    requests = json.loads((OUT / 'performance.json').read_text(encoding='utf-8'))
    fluid = Fluid(source)
    try:
        metrics = []
        for label, extra in [('sf2', 0), ('sf2-bright', 20)]:
            for section in requests['sections']:
                audio = fluid.render(section, extra)
                audio.tofile(OUT / f'{label}-{section["id"]}.raw.f32')
                metrics.append({'variant': label, 'section': section['id'], 'peak': float(np.max(np.abs(audio))),
                                'tailRms': float(np.sqrt(np.mean(audio[-24000:] ** 2)))})
                print(f'Rendered {label}/{section["id"]}', flush=True)
        shutil.copyfile(source.parent / 'LICENSE.txt', OUT / 'SOURCE_LICENSE.txt')
        shutil.copyfile(source.parent / 'README.txt', OUT / 'SOURCE_README.txt')
        (OUT / 'source.json').write_text(json.dumps({'filename': source.name, 'bytes': source.stat().st_size,
            'sha256': source_hash, 'metrics': metrics, 'engine': 'Portable FluidSynth 2.6.1, 48 kHz, interpolation 7; engine reverb/chorus disabled; native SF2 velocity maps and release retained.'}, indent=2), encoding='utf-8')
    finally:
        fluid.close()


if __name__ == '__main__':
    main()
