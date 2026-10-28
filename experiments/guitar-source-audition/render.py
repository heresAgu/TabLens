"""Independent, native-engine auditions of user-supplied SFZ and SF3 banks."""
import argparse
import ctypes as C
import hashlib
import importlib.util
import json
import math
import os
from pathlib import Path
import re
import shutil

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'experiments' / '.runtime' / 'guitar-source-audition'
BASE = ROOT / 'experiments' / '.runtime' / 'sf2-audition'
spec = importlib.util.spec_from_file_location('native_sf2', ROOT / 'experiments' / 'sf2-audition' / 'native.py')
native = importlib.util.module_from_spec(spec)
spec.loader.exec_module(native)


def expand(source, stack=()):
    """Expand includes only; keep the original sample path base and region maps."""
    source = source.resolve(strict=True)
    if source in stack:
        raise ValueError('Recursive SFZ include')
    text = source.read_text(encoding='utf-8-sig')
    return re.sub(r'^\s*#include\s+"([^"]+)"\s*$',
                  lambda match: expand(source.parent / match[1], (*stack, source)), text, flags=re.M)


class SoundFont(native.Fluid):
    def __init__(self, source):
        super().__init__(source)
        signatures = {
            'fluid_synth_get_voicelist': (None, [C.c_void_p, C.POINTER(C.c_void_p), C.c_int, C.c_int]),
            'fluid_voice_get_channel': (C.c_int, [C.c_void_p]),
            'fluid_voice_get_key': (C.c_int, [C.c_void_p]),
            'fluid_voice_is_playing': (C.c_int, [C.c_void_p]),
        }
        for name, (result, arguments) in signatures.items():
            function = getattr(self.lib, name)
            function.restype, function.argtypes = result, arguments
        self.completed_noteoffs = 0

    def call(self, name, *arguments):
        if name != 'noteoff':
            return super().call(name, *arguments)
        result = self.lib.fluid_synth_noteoff(self.synth, *arguments)
        if result == 0:
            return
        # Some unlooped SF3 recordings have already ended by their scheduled
        # note-off. Accept this only after verifying no matching voice remains.
        voices = (C.c_void_p * 513)()
        self.lib.fluid_synth_get_voicelist(self.synth, voices, 512, -1)
        channel, key = arguments
        matching = any(voice and self.lib.fluid_voice_is_playing(voice)
                       and self.lib.fluid_voice_get_channel(voice) == channel
                       and self.lib.fluid_voice_get_key(voice) == key for voice in voices)
        if result != -1 or matching:
            raise RuntimeError(f'Unexpected note-off failure on channel {channel}, key {key}')
        self.completed_noteoffs += 1


class Sfizz:
    def __init__(self, source):
        binary = OUT / 'tools' / 'bin' / 'Release' / 'sfizz.dll'
        self.directory = os.add_dll_directory(str(binary.parent))
        self.lib = C.CDLL(str(binary))
        synth, integer, pointer = C.c_void_p, C.c_int, C.POINTER(C.c_float)
        signatures = {
            'create_synth': (synth, []), 'free': (None, [synth]),
            'load_string': (C.c_bool, [synth, C.c_char_p, C.c_char_p]),
            'set_sample_rate': (None, [synth, C.c_float]),
            'set_samples_per_block': (None, [synth, integer]),
            'set_sample_quality': (None, [synth, integer, integer]),
            'set_num_voices': (None, [synth, integer]),
            'set_volume': (None, [synth, C.c_float]),
            'enable_freewheeling': (None, [synth]),
            'send_note_on': (None, [synth, integer, integer, integer]),
            'send_note_off': (None, [synth, integer, integer, integer]),
            'send_cc': (None, [synth, integer, integer, integer]),
            'send_hd_pitch_wheel': (None, [synth, integer, C.c_float]),
            'all_sound_off': (None, [synth]),
            'render_block': (None, [synth, C.POINTER(pointer), integer, integer]),
            'get_num_regions': (integer, [synth]),
        }
        for name, (result, arguments) in signatures.items():
            function = getattr(self.lib, 'sfizz_' + name)
            function.restype, function.argtypes = result, arguments
        self.synth = self.lib.sfizz_create_synth()
        if not self.synth:
            raise RuntimeError('Cannot create sfizz')
        self.call('set_sample_rate', 48000)
        self.call('set_samples_per_block', 256)
        self.call('set_num_voices', 128)
        self.call('set_sample_quality', 1, 10)
        self.call('enable_freewheeling')
        # The library deliberately maps negative wheel travel upwards. Adapt
        # only that mapping for signed TabLens vibrato; samples/envelopes stay.
        text = expand(source)
        text = re.sub(r'\bbend_down=300\b', 'bend_down=-300', text)
        if not self.call('load_string', str(source).encode('utf-8'), text.encode('utf-8')):
            self.close()
            raise RuntimeError('Cannot load SFZ ' + str(source))
        self.regions = self.call('get_num_regions')
        for cc, value in [(7, 127), (11, 127), (27, 31), (29, 0), (70, 0),
                          (100, 0), (111, 0), (112, 0), (113, 0), (117, 0), (118, 0)]:
            self.call('send_cc', 0, cc, value)
        self.buffer = np.zeros((2, 256), dtype=np.float32)
        self.pointers = (pointer * 2)(*(row.ctypes.data_as(pointer) for row in self.buffer))

    def call(self, name, *arguments):
        return getattr(self.lib, 'sfizz_' + name)(self.synth, *arguments)

    def close(self):
        self.call('free')
        self.directory.close()

    def render(self, section):
        rate, lead = section['rate'], section['lead']
        result = np.zeros((section['frames'], 2), dtype=np.float32)
        # One pass per physical string keeps bends independent, without
        # retaining six copies of this large sample library in memory.
        for string in sorted({voice['string'] for voice in section['plan']}):
            voices = [voice for voice in section['plan'] if voice['string'] == string and voice['volume'] > 0]
            self.call('all_sound_off')
            self.call('send_hd_pitch_wheel', 0, 0)
            events = []
            for index, voice in enumerate(voices):
                events.extend([(round((lead + voice['start']) * rate), 2, 'on', index, None),
                               (round((lead + voice['end']) * rate), 0, 'off', index, None)])
                for elapsed in np.arange(0, voice['end'] - voice['start'], 1 / 240):
                    pitch = native.pitch_at(voice, float(elapsed)) - voice['midi']
                    if abs(pitch) > 3:
                        raise ValueError('Pitch curve exceeds native 3-semitone bend range')
                    events.append((round((lead + voice['start'] + elapsed) * rate), 3,
                                   'pitch', index, pitch / 3))
            events.sort()
            cursor, owner = 0, None

            def advance(stop):
                nonlocal cursor
                while cursor < stop:
                    count = min(256, stop - cursor)
                    self.call('render_block', self.pointers, 2, count)
                    result[cursor:cursor + count] += self.buffer[:, :count].T
                    cursor += count

            for frame, _, kind, index, value in events:
                advance(min(len(result), max(0, frame)))
                voice = voices[index]
                if kind == 'on':
                    self.call('all_sound_off')
                    self.call('send_hd_pitch_wheel', 0, 0)
                    scale = max(.0001, voice['volume'] / .16)
                    self.call('set_volume', 20 * math.log10(scale))
                    velocity = max(1, min(127, round(voice['velocity'] * 127 / 100) - 15))
                    self.call('send_note_on', 0, voice['midi'], velocity)
                    owner = index
                elif owner == index:
                    if kind == 'off':
                        self.call('send_note_off', 0, voice['midi'], 64)
                    else:
                        self.call('send_hd_pitch_wheel', 0, value)
            advance(len(result))
        return result


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--karoryfer', type=Path, required=True)
    parser.add_argument('--soundfonts', type=Path, required=True)
    parser.add_argument('--only', nargs='*', help='Render selected variant IDs only')
    args = parser.parse_args()
    requests = json.loads((BASE / 'performance.json').read_text(encoding='utf-8'))
    karoryfer, fonts = args.karoryfer.resolve(strict=True), args.soundfonts.resolve(strict=True)
    sf3 = sorted(fonts.rglob('*.sf3'))
    variants = [dict(id='reference', letter='A', title='FSBS · 中等拨弦', group='原先喜欢的参照',
                     detail='与你上次选中的 A 相同，作者已做好清音处理。', engine='FluidSynth 2.6.1')]
    for name, letter, title, program in [
        ('green', 'B', 'Green · Gretsch', '04-green_twang.sfz'),
        ('black', 'C', 'Black · Hofner', '07-black_twang.sfz')]:
        variants.append(dict(id=name, letter=letter, title=title, group='Black & Green',
                             detail='中等拨弦，保留多力度、轮换采样与松弦录音。',
                             source=karoryfer / 'Programs' / program, engine='sfizz 1.2.3'))
    for name, letter, title, match in [
        ('jaguar', 'D', 'Jaguar · 双拾音器', 'Jaguar'),
        ('tele-bridge', 'E', 'Telecaster · 琴桥', 'Telecaster Electric Guitar Bridge'),
        ('tele-neck', 'F', 'Telecaster · 琴颈', 'Telecaster Electric Guitar Neck'),
        ('lespaul-bridge', 'G', 'Les Paul · 琴桥', 'Les Paul Electric Guitar Bridge'),
        ('lespaul-neck', 'H', 'Les Paul · 琴颈', 'Les Paul Electric Guitar Neck')]:
        matches = [path for path in sf3 if match in path.name]
        if len(matches) != 1:
            raise RuntimeError(f'Expected exactly one {match} bank')
        variants.append(dict(id=name, letter=letter, title=title, group='FlameStudios',
                             detail='原生 Standard 预设，中等拨弦，保留原始力度与收尾设置。',
                             source=matches[0], engine='FluidSynth 2.6.1'))
    OUT.mkdir(parents=True, exist_ok=True)
    licenses = OUT / 'licenses'
    licenses.mkdir(exist_ok=True)
    for source, target in [(karoryfer / 'LICENSE', 'Karoryfer-LICENSE.txt'),
                           (karoryfer / 'readme.txt', 'Karoryfer-README.txt'),
                           (BASE / 'SOURCE_LICENSE.txt', 'FSBS-LICENSE.txt'),
                           (BASE / 'SOURCE_README.txt', 'FSBS-README.txt')]:
        shutil.copyfile(source, licenses / target)
    for source in sorted(fonts.rglob('license.txt')):
        if source.parent.name == 'FlameStudios' and 'SF3' in source.parts:
            shutil.copyfile(source, licenses / 'FlameStudios-LICENSE.txt')
    sf3_readme = next(path for path in fonts.rglob('README.md') if path.parent.name == 'FlameStudios' and 'SF3' in path.parts)
    shutil.copyfile(sf3_readme, licenses / 'FlameStudios-README.md')
    for variant in variants:
        if args.only is not None and variant['id'] not in args.only:
            continue
        source = variant.get('source')
        if source:
            variant['sha256'] = hashlib.sha256(source.read_bytes()).hexdigest()
        instrument = None
        try:
            if variant['id'] != 'reference':
                instrument = Sfizz(source) if source.suffix == '.sfz' else SoundFont(source)
                print(f'Loaded {variant["id"]}', flush=True)
            metrics = []
            for section in requests['sections']:
                if variant['id'] == 'reference':
                    audio = np.fromfile(BASE / f'sf2-{section["id"]}.raw.f32', dtype='<f4').reshape(-1, 2)
                else:
                    audio = instrument.render(section) if source.suffix == '.sfz' else instrument.render(section, -15)
                if audio.shape != (section['frames'], 2) or not np.isfinite(audio).all() or not np.any(audio):
                    raise RuntimeError('Invalid audio: ' + variant['id'] + '/' + section['id'])
                audio.astype('<f4').tofile(OUT / f'{variant["id"]}-{section["id"]}.raw.f32')
                metrics.append(dict(section=section['id'], peak=float(np.max(np.abs(audio))),
                                    tailRms=float(np.sqrt(np.mean(audio[-12000:] ** 2)))))
                print(f'Rendered {variant["id"]}/{section["id"]}', flush=True)
            variant['metrics'] = metrics
            if isinstance(instrument, SoundFont):
                variant['alreadyEndedNoteoffs'] = instrument.completed_noteoffs
        finally:
            if instrument:
                instrument.close()
    for variant in variants:
        if 'source' in variant:
            variant['source'] = str(variant['source'])
    manifest = dict(versions=variants, sections=requests['sections'],
                    protocol='Identical performance plan and pitch curves to the previous SF2 test. Reference unchanged. New banks: moderate MIDI velocity (baseline 74), natural library layers/envelopes, no added amp/cabinet/reverb/chorus. SFZ negative pitch wheel adapted for symmetric vibrato only; release CC27=31, feedback/unison/muting=0. Independent string passes preserve bends and same-string replacement.')
    (OUT / 'sources.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding='utf-8')


if __name__ == '__main__':
    main()
