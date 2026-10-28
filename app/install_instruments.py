"""Install optional guitar recordings and amp resources outside Git."""
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from urllib.parse import quote
import argparse
import hashlib
import json
import re
import shutil
import zipfile
import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / 'app' / '.runtime' / 'instrument-install'
DESTINATION = ROOT / 'app' / 'web' / 'audio' / 'instruments'
STEEL_ROOT = 'https://raw.githubusercontent.com/facebookincubator/Meta-open-sound/main/'
STEEL_ZIP = ('https://github.com/facebookincubator/Meta-open-sound/releases/download/'
             'meta-steel-guitar-v1.0.0/meta-open-sound-meta-steel-guitar-wav.zip')
ELECTRIC_ROOT = 'https://raw.githubusercontent.com/freepats/electric-guitar-FSBS-clean/main/'
DIRECT_ROOT = 'https://raw.githubusercontent.com/freepats/electric-guitar-FSBS-direct/master/'
CAB_ROOT = 'https://raw.githubusercontent.com/Tinkercaster/tonetinkerer/main/'
PITCH = {'C':0, 'D':2, 'E':4, 'F':5, 'G':7, 'A':9, 'B':11}


def fetch(url):
    session = requests.Session()
    session.mount('https://', HTTPAdapter(max_retries=Retry(total=3, backoff_factor=.6,
        status_forcelist=[429,500,502,503,504])))
    response = session.get(url, timeout=(20, 75))
    response.raise_for_status()
    return response.content


def download_zip():
    path = CACHE / 'meta-steel-guitar-wav.zip'
    if path.is_file() and zipfile.is_zipfile(path):
        return path
    partial = path.with_suffix('.zip.partial')
    offset = partial.stat().st_size if partial.exists() else 0
    response = requests.get(STEEL_ZIP, stream=True,
                            headers={'Range':f'bytes={offset}-'} if offset else {}, timeout=(25, 90))
    response.raise_for_status()
    append = offset > 0 and response.status_code == 206
    received = offset if append else 0
    checkpoint = received // (32 * 1024**2)
    with partial.open('ab' if append else 'wb') as handle:
        for chunk in response.iter_content(1024 * 1024):
            handle.write(chunk)
            received += len(chunk)
            if received // (32 * 1024**2) > checkpoint:
                checkpoint = received // (32 * 1024**2)
                print(f'Steel WAV download: {received / 1024**2:.0f} MiB', flush=True)
    if not zipfile.is_zipfile(partial):
        raise ValueError('Steel WAV download is not a valid ZIP')
    partial.replace(path)
    return path


def publish(bank, name, samples, license_text, source):
    folder = DESTINATION / bank
    folder.mkdir(parents=True, exist_ok=True)
    (folder / 'LICENSE.txt').write_text(license_text, encoding='utf-8')
    manifest = {'schema':'tablens.instrument.v1', 'id':bank, 'name':name,
                'license':'CC0-1.0', 'source':source, 'samples':samples}
    temporary = folder / 'manifest.json.tmp'
    temporary.write_text(json.dumps(manifest, indent=2, ensure_ascii=False), encoding='utf-8')
    temporary.replace(folder / 'manifest.json')
    print(f'{bank}: installed {len(samples)} samples', flush=True)


def install_steel():
    specification = json.loads(fetch(STEEL_ROOT + 'systems/instruments/meta-steel-guitar/manifest.json'))
    license_text = fetch(STEEL_ROOT + 'LICENSE').decode('utf-8')
    archive = download_zip()
    folder = DESTINATION / 'steel'
    folder.mkdir(parents=True, exist_ok=True)
    strings = {'HighE':1, 'B':2, 'G':3, 'D':4, 'A':5, 'LowE':6}
    samples = []
    with zipfile.ZipFile(archive) as bundle:
        members = {Path(item.filename).name:item for item in bundle.infolist() if not item.is_dir()}
        for item in specification['samples']:
            filename = item['file']
            match = re.fullmatch(r'INSGuitarSteel_String(HighE|LowE|[ADGB])_Vel0([123])_([A-G])(s?)(\d)_01.wav', filename)
            if not match or filename not in members:
                raise ValueError('Missing or invalid steel sample: ' + filename)
            string_name, layer, note, sharp, octave = match.groups()
            midi = (int(octave) + 1) * 12 + PITCH[note] + bool(sharp)
            path = folder / filename
            if not path.exists() or path.stat().st_size != members[filename].file_size:
                with bundle.open(members[filename]) as source, path.open('wb') as output:
                    shutil.copyfileobj(source, output)
            with path.open('rb') as handle:
                if handle.read(4) != b'RIFF':
                    raise ValueError('Invalid steel WAV: ' + filename)
            samples.append({'string':strings[string_name], 'midi':midi, 'sourceMidi':midi,
                            'layer':{'1':'soft','2':'normal','3':'strong'}[layer], 'take':0,
                            'frequency':440 * 2 ** ((midi - 69) / 12),
                            'url':'/audio/instruments/steel/' + filename})
    if len(samples) != 375:
        raise ValueError('Unexpected steel inventory')
    publish('steel', '民谣吉他 · 钢弦', samples, license_text,
            'https://github.com/facebookincubator/Meta-open-sound/releases/tag/meta-steel-guitar-v1.0.0')


def sfz_regions(text):
    group, result = {}, []
    for match in re.finditer(r'<(global|group|region)>(.*?)(?=<|\Z)', re.sub(r'//[^\n]*', '', text), re.S):
        kind, body = match.groups()
        values = dict(re.findall(r'(\w+)=([^\s]+)', body))
        if kind == 'group':
            group = values
        elif kind == 'region':
            result.append({**group, **values})
    return result


def install_electric(direct=False):
    bank = 'electric-direct' if direct else 'electric'
    base = DIRECT_ROOT if direct else ELECTRIC_ROOT
    sfz = 'EGuitarFSBS-direct bridge 20220911.sfz' if direct else 'EGuitarFSBS-clean bridge 20260807.sfz'
    suffix, magic = ('wav', b'RIFF') if direct else ('flac', b'fLaC')
    mapping = fetch(base + quote(sfz)).decode('utf-8')
    license_text = fetch(base + 'LICENSE.txt').decode('utf-8')
    regions = sfz_regions(mapping)
    folder = DESTINATION / bank
    folder.mkdir(parents=True, exist_ok=True)
    jobs, samples = {}, []
    for region in regions:
        original = region['sample']
        if not re.fullmatch(r'samples/bridge/[A-G]#?\d_s[1-6](?:_soft)?_0[1-4]\.' + suffix, original):
            raise ValueError('Invalid electric sample path')
        filename = Path(original).name.replace('#', 's')
        root = int(region.get('pitch_keycenter', region.get('key', -1)))
        low = int(region.get('lokey', region.get('key', root)))
        high = int(region.get('hikey', region.get('key', root)))
        if not 0 <= low <= root <= high <= 127:
            raise ValueError('Invalid electric note map')
        recorded_string = 7 - int(re.search(r'_s(\d)', original)[1])
        take = int(re.search(r'_(0[1-4])\.' + suffix + '$', original)[1]) - 1
        layer = 'soft' if int(region.get('hivel', 127)) < 127 else 'normal'
        jobs[filename] = original
        samples.append({'midi':root, 'sourceMidi':root, 'recordedString':recorded_string,
                        'keyLow':low, 'keyHigh':high, 'layer':layer, 'take':take,
                        'frequency':440 * 2 ** ((root - 69) / 12),
                        'url':f'/audio/instruments/{bank}/' + filename})

    def download(item):
        filename, original = item
        path = folder / filename
        cached = (ROOT / 'experiments' / '.runtime' / 'electric-effects' / 'direct' / filename if direct else
                  ROOT / 'experiments' / '.runtime' / 'guitar-banks' / 'electric' / Path(original).name)
        if not path.exists():
            data = cached.read_bytes() if cached.is_file() else fetch(base + quote(original))
            if data[:4] != magic:
                raise ValueError('Invalid audio: ' + filename)
            temporary = path.with_suffix('.' + suffix + '.partial')
            temporary.write_bytes(data)
            temporary.replace(path)
        return {'file':filename, 'sha256':hashlib.sha256(path.read_bytes()).hexdigest()}

    records = []
    with ThreadPoolExecutor(max_workers=4) as pool:
        pending = [pool.submit(download, item) for item in jobs.items()]
        for index, future in enumerate(as_completed(pending), 1):
            records.append(future.result())
            if index % 20 == 0 or index == len(pending):
                print(f'{bank} samples ready: {index}/{len(pending)}', flush=True)
    (folder / 'source.sfz').write_text(mapping, encoding='utf-8')
    (folder / 'checksums.json').write_text(json.dumps(records, indent=2), encoding='utf-8')
    if direct:
        for remote, filename in [('assets/irs/4x12_british.wav','cabinet.wav'),
                                 ('assets/irs/4x12_modern.wav','cabinet-modern.wav'),
                                 ('assets/irs/JESTER-IRS-LICENSE.txt','cabinet-LICENSE.txt')]:
            cached_name = {'cabinet.wav':'ir/4x12_british.wav','cabinet-modern.wav':'ir/4x12_modern.wav','cabinet-LICENSE.txt':'cabinet-LICENSE.txt'}[filename]
            cached = ROOT / 'experiments' / '.runtime' / 'electric-effects' / cached_name
            data = cached.read_bytes() if cached.is_file() else fetch(CAB_ROOT + remote)
            if filename.endswith('.wav') and data[:4]!=b'RIFF':
                raise ValueError('Invalid cabinet response')
            (folder / filename).write_bytes(data)
    publish(bank, '电吉他 · 直录' if direct else '电吉他 · 清音', samples, license_text,
            'https://github.com/freepats/electric-guitar-FSBS-' + ('direct' if direct else 'clean'))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--bank', choices=['steel','electric','electric-effects','neural-amp','all'], default='all')
    args = parser.parse_args()
    CACHE.mkdir(parents=True, exist_ok=True)
    if args.bank in ('electric','all'):
        install_electric()
    if args.bank in ('electric-effects','all'):
        install_electric(direct=True)
    if args.bank in ('neural-amp','all'):
        from install_amp_models import install_neural_amp
        install_neural_amp()
    if args.bank in ('steel','all'):
        install_steel()


if __name__ == '__main__':
    main()
