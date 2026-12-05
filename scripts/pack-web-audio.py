#!/usr/bin/env python3
"""Package the explicit public audio bank allowlist; never upload anything."""
import argparse
import concurrent.futures
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import sys
import zipfile

ROOT = Path(__file__).resolve().parents[1]
PACK_IDS = ('steel', 'electric', 'electric-direct', 'electric-nam', 'electric-tele', 'electric-tele-bridge', 'electric-lespaul-neck', 'electric-lespaul-bridge')
EXTENSIONS = {'.wav', '.flac', '.json', '.txt', '.md', '.sfz', '.nam', '.js', '.mjs', '.wasm'}
SOURCE_URL = 'https://github.com/gdm-2112/electric-guitar-soundfonts/releases'

def read_json(file):
    return json.loads(file.read_text(encoding='utf-8-sig'))

def digest(file):
    value = hashlib.sha256()
    with file.open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''):
            value.update(block)
    return value.hexdigest()

def below(root, file):
    if file.is_symlink() or not file.resolve().is_relative_to(root.resolve()):
        raise ValueError('Refusing symbolic link or outside path: ' + str(file))
    return file

def bank_files(audio, pack):
    directory = below(audio, audio / pack['target'])
    if not directory.is_dir():
        raise ValueError('Missing bank directory: ' + str(directory))
    files = []
    for file in sorted(directory.rglob('*')):
        below(directory, file)
        if file.is_dir():
            continue
        if not file.is_file() or file.suffix.lower() not in EXTENSIONS or any(part.startswith('.') for part in file.relative_to(directory).parts):
            raise ValueError('Non-public or unrecognized bank file: ' + str(file))
        files.append((file, file.relative_to(audio).as_posix()))
    names = {name for _, name in files}
    for name in pack['requiredFiles']:
        if pack['target'] + '/' + name not in names:
            raise ValueError('Missing required asset/license: ' + pack['target'] + '/' + name)
    manifest = read_json(directory / 'manifest.json')
    if pack['id'] == 'electric-nam':
        if manifest.get('schema') != 'tablens.neural-amp.v1':
            raise ValueError('Wrong neural manifest')
        if not any(name.endswith('.wasm') for _, name in files):
            raise ValueError('Missing neural WASM runtime')
    else:
        if manifest.get('schema') != 'tablens.instrument.v1' or manifest.get('id') != pack['id'] or not manifest.get('samples'):
            raise ValueError('Wrong bank manifest: ' + pack['id'])
        for sample in manifest['samples']:
            url = sample.get('url', '')
            if not url.startswith('/audio/' + pack['target'] + '/') or url[len('/audio/'):] not in names:
                raise ValueError('Unpackaged sample reference: ' + url)
    return files

def zip_files(output, name, files, metadata, overwrite=False, level=3):
    output.mkdir(parents=True, exist_ok=True)
    destination = output / name
    if destination.exists() and not overwrite:
        raise ValueError('Asset already exists; use --overwrite deliberately: ' + str(destination))
    temporary = output / (name + '.tmp')
    if temporary.exists():
        raise ValueError('Another packaging run may own: ' + str(temporary))
    try:
        with zipfile.ZipFile(temporary, 'x', allowZip64=False, compression=zipfile.ZIP_DEFLATED, compresslevel=level) as archive:
            for file, relative in files:
                compression = zipfile.ZIP_STORED if file.suffix.lower() in {'.flac', '.sf3', '.wasm'} else zipfile.ZIP_DEFLATED
                archive.write(file, relative, compress_type=compression, compresslevel=level)
        with zipfile.ZipFile(temporary) as archive:
            if len(archive.namelist()) != len(files):
                raise ValueError('Incomplete ZIP directory')
        os.replace(temporary, destination)
    finally:
        if temporary.exists():
            temporary.unlink()
    result = {**metadata, 'file': str(destination.resolve()), 'asset': name, 'bytes': destination.stat().st_size,
              'sha256': digest(destination), 'files': len(files), 'unpackedBytes': sum(file.stat().st_size for file, _ in files)}
    destination.with_suffix(destination.suffix + '.json').write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps(result, ensure_ascii=False), flush=True)
    return result

def source_files(audio, packs, source_root, output):
    if source_root is None:
        raise ValueError('--source requires --source-root pointing to SF3/FlameStudios')
    source_root = source_root.resolve()
    files, manifest = [], []
    for pack in packs:
        if not pack.get('sourceAssetRequired'):
            continue
        bank = read_json(audio / pack['target'] / 'manifest.json')
        name = bank.get('source', '')
        if Path(name).name != name or not name.endswith('.sf3') or not re.fullmatch(r'[a-fA-F0-9]{64}', bank.get('sourceSha256', '')):
            raise ValueError('Unsafe or unhashed source name: ' + name)
        file = below(source_root, source_root / 'std_muted_mod' / name)
        if digest(file) != bank['sourceSha256']:
            raise ValueError('Original SoundFont SHA256 differs: ' + name)
        files.append((file, 'sources/flamestudios/std_muted_mod/' + name))
        manifest.append({'bank': pack['id'], 'source': name, 'sha256': bank['sourceSha256'], 'bytes': file.stat().st_size})
    for name in ['README.md', 'license.txt']:
        file = below(source_root, source_root / name)
        if not file.is_file():
            raise ValueError('Missing original source notice: ' + str(file))
        files.append((file, 'sources/flamestudios/' + name))
    files.append((audio / 'instruments/electric-nam/model-COPYING.txt', 'sources/flamestudios/COPYING-GPL-3.0.txt'))
    files.append((audio / 'instruments/electric-tele/SOURCE_README.md', 'sources/flamestudios/MODIFICATIONS.md'))
    output.mkdir(parents=True, exist_ok=True)
    notice = output / 'web-audio-sources-manifest.json'
    notice.write_text(json.dumps({'sourceRelease': SOURCE_URL, 'license': 'GPL-3.0', 'sources': manifest}, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    files.append((notice, 'sources/manifest.json'))
    return files

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--audio-root', type=Path, default=ROOT / 'app/web/audio')
    parser.add_argument('--packlist', type=Path, default=ROOT / 'audio/web-audio-packlist.json')
    parser.add_argument('--output', type=Path, default=ROOT / '.release')
    parser.add_argument('--pack', action='append', choices=PACK_IDS)
    parser.add_argument('--all', action='store_true')
    parser.add_argument('--source', action='store_true', help='also emit the four explicitly referenced GPL SoundFont sources')
    parser.add_argument('--source-root', type=Path)
    parser.add_argument('--list', '--dry-run', dest='dry_run', action='store_true')
    parser.add_argument('--overwrite', action='store_true')
    parser.add_argument('--jobs', type=int, default=4)
    parser.add_argument('--level', type=int, choices=range(0, 10), default=3)
    parser.add_argument('--tag', default='web-audio-v1-20261205')
    args = parser.parse_args()
    config = read_json(args.packlist)
    if config.get('schema') != 'tablens.web-audio-packlist.v1' or {p['id'] for p in config['packs']} != set(PACK_IDS):
        raise ValueError('Unexpected public bank allowlist')
    audio, output = args.audio_root.resolve(), args.output.resolve()
    if output.is_relative_to(audio) or audio.is_relative_to(output):
        raise ValueError('Output must be separate from the source audio tree')
    selected = set(PACK_IDS if args.all or not args.pack and not args.source else args.pack or [])
    jobs, inventory = [], []
    for pack in config['packs']:
        if pack['id'] not in selected:
            continue
        if pack['target'] != 'instruments/' + pack['id']:
            raise ValueError('Unexpected pack target')
        files = bank_files(audio, pack)
        inventory.append({'id': pack['id'], 'files': len(files), 'bytes': sum(file.stat().st_size for file, _ in files), 'license': pack['license'], 'sourceAssetRequired': pack.get('sourceAssetRequired', False)})
        jobs.append((pack['id'] + '.zip', files, {'id': pack['id'], 'tag': args.tag, 'license': pack['license']}))
    if args.dry_run:
        print(json.dumps({'audioRoot': str(audio), 'packs': inventory, 'sourcesRequested': args.source}, ensure_ascii=False, indent=2))
        return
    if args.source:
        files = source_files(audio, config['packs'], args.source_root, output)
        jobs.append(('web-audio-gpl-sources.zip', files, {'id': 'gpl-sources', 'tag': args.tag, 'license': 'GPL-3.0', 'sourceRelease': SOURCE_URL}))
    results = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=max(1, min(args.jobs, 8))) as pool:
        futures = [pool.submit(zip_files, output, name, files, metadata, args.overwrite, args.level) for name, files, metadata in jobs]
        for future in concurrent.futures.as_completed(futures):
            results.append(future.result())
    result = {'schema': 'tablens.web-audio-assets.v1', 'tag': args.tag, 'assets': sorted(results, key=lambda value: value['id'])}
    (output / 'web-audio-assets.json').write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')

if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        print('Audio packaging failed: ' + str(error), file=sys.stderr)
        sys.exit(1)
