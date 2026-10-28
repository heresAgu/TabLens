"""Download only audition samples; never change application assets or saved scores."""
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from urllib.parse import quote
import hashlib
import json
import re
import requests

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'experiments' / '.runtime' / 'guitar-banks'
RAW = 'https://raw.githubusercontent.com/'
STEEL = RAW + 'facebookincubator/Meta-open-sound/main/'
ELECTRIC = RAW + 'freepats/electric-guitar-FSBS-clean/main/'


def get_text(url):
    response = requests.get(url, timeout=45)
    response.raise_for_status()
    return response.text


def sfz_regions(text):
    """Read this library's key/velocity/sample map, not a general SFZ interpreter."""
    group, result = {}, []
    for match in re.finditer(r'<(global|group|region)>(.*?)(?=<|\Z)',
                             re.sub(r'//[^\n]*', '', text), re.S):
        kind, body = match.groups()
        values = dict(re.findall(r'(\w+)=([^\s]+)', body))
        if kind == 'group':
            group = values
        elif kind == 'region':
            result.append({**group, **values})
    return result


def download(job):
    url, path = job
    path.parent.mkdir(parents=True, exist_ok=True)
    if not path.exists():
        response = requests.get(url, timeout=75)
        response.raise_for_status()
        magic = response.content[:4]
        if magic not in (b'OggS', b'fLaC', b'RIFF'):
            raise ValueError('Not audio: ' + url)
        temporary = path.with_suffix(path.suffix + '.partial')
        temporary.write_bytes(response.content)
        temporary.replace(path)
    data = path.read_bytes()
    return {'file': str(path.relative_to(OUT)).replace('\\', '/'), 'url': url,
            'bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest()}


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    wanted = json.loads((OUT / 'requests.json').read_text(encoding='utf-8'))['targets']
    inventory = json.loads(get_text(STEEL + 'systems/instruments/meta-steel-guitar/manifest.json'))
    available = {item['file'] for item in inventory['samples']}
    steel_license = get_text(STEEL + 'LICENSE')
    electric_license = get_text(ELECTRIC + 'LICENSE.txt')
    sfz = get_text(ELECTRIC + quote('EGuitarFSBS-clean bridge 20260807.sfz'))
    regions = sfz_regions(sfz)
    (OUT / 'steel-LICENSE.txt').write_text(steel_license, encoding='utf-8')
    (OUT / 'electric-LICENSE.txt').write_text(electric_license, encoding='utf-8')
    (OUT / 'electric-original.sfz').write_text(sfz, encoding='utf-8')
    names = {1:'HighE',2:'B',3:'G',4:'D',5:'A',6:'LowE'}
    pitch_names = ['C','Cs','D','Ds','E','F','Fs','G','Gs','A','As','B']
    banks, jobs = {}, {}

    for bank, layer_names in [('steel', [('soft',1),('normal',2),('strong',3)]),
                              ('electric', [('soft',70),('normal',105)])]:
        layers = {}
        for label, velocity in layer_names:
            takes = [[] for _ in range(1 if bank == 'steel' else 4)]
            for pair in wanted:
                midi, string = pair['midi'], pair['string']
                if bank == 'steel':
                    pitch = pitch_names[midi % 12] + str(midi // 12 - 1)
                    name = f'INSGuitarSteel_String{names[string]}_Vel{velocity:02}_{pitch}_01.wav'
                    if name not in available:
                        raise ValueError(f'No exact steel sample: {string}:{midi}')
                    relative = 'steel/' + name.replace('.wav', '.ogg')
                    url = STEEL + 'systems/instruments/meta-steel-guitar/ogg/' + relative.split('/')[-1]
                    entries = [(relative, url, midi, string)]
                else:
                    matches = [r for r in regions
                               if int(r.get('key', r.get('lokey', 0))) <= midi <= int(r.get('key', r.get('hikey', 127)))
                               and int(r.get('lovel', 0)) <= velocity <= int(r.get('hivel', 127))]
                    if len(matches) != 4:
                        raise ValueError(f'Expected 4 electric takes at {midi}/{velocity}, got {len(matches)}')
                    entries = []
                    for r in matches:
                        relative = 'electric/' + Path(r['sample']).name
                        recorded = int(re.search(r'_s(\d)', r['sample'])[1])
                        entries.append((relative, ELECTRIC + quote(r['sample']),
                                        int(r.get('pitch_keycenter', r.get('key', midi))), 7 - recorded))
                for take, (relative, url, source_midi, recorded_string) in zip(takes, entries):
                    jobs[relative] = (url, OUT / relative)
                    take.append({'string':string, 'midi':midi, 'sourceMidi':source_midi,
                                 'recordedString':recorded_string,
                                 'frequency':440 * 2 ** ((source_midi - 69) / 12),
                                 'url':'/trial/' + quote(relative)})
            layers[label] = [{'samples':samples} for samples in takes]
        banks[bank] = {'layers':layers, 'format':'official OGG preview' if bank == 'steel' else 'lossless FLAC',
                       'license':'CC0-1.0'}

    records = []
    print(f'Downloading {len(jobs)} distinct samples for {len(wanted)} string/pitch pairs.', flush=True)
    with ThreadPoolExecutor(max_workers=4) as pool:
        pending = [pool.submit(download, job) for job in jobs.values()]
        for index, future in enumerate(as_completed(pending), 1):
            records.append(future.result())
            if index % 10 == 0 or index == len(pending):
                print(f'Audio ready: {index}/{len(pending)}', flush=True)
    (OUT / 'banks.json').write_text(json.dumps(banks, indent=2), encoding='utf-8')
    (OUT / 'downloads.json').write_text(json.dumps(records, indent=2), encoding='utf-8')
    print(f'Ready: {sum(item["bytes"] for item in records) / 1024**2:.1f} MiB.', flush=True)


if __name__ == '__main__':
    main()
