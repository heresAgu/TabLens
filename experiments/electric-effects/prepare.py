"""Fetch only the direct recordings needed by this independent amp audition."""
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
from urllib.parse import quote
import hashlib
import json
import re
import sys
import requests
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
OUT = ROOT / 'experiments' / '.runtime' / 'electric-effects'
sys.path.insert(0, str(HERE.parent / 'guitar-banks'))
from prepare import sfz_regions

DIRECT = 'https://raw.githubusercontent.com/freepats/electric-guitar-FSBS-direct/master/'
IRS = 'https://raw.githubusercontent.com/Tinkercaster/tonetinkerer/main/'


def get(url):
    session = requests.Session()
    session.mount('https://', HTTPAdapter(max_retries=Retry(total=3, backoff_factor=.6,
        status_forcelist=[429, 500, 502, 503, 504])))
    response = session.get(url, timeout=60)
    response.raise_for_status()
    return response.content


def download(job):
    url, path = job
    if not path.exists():
        data = get(url)
        if data[:4] != b'RIFF':
            raise ValueError('Not WAV audio: ' + url)
        path.parent.mkdir(parents=True, exist_ok=True)
        temporary = path.with_suffix('.partial')
        temporary.write_bytes(data)
        temporary.replace(path)
    data = path.read_bytes()
    return {'file': str(path.relative_to(OUT)).replace('\\', '/'), 'url': url,
            'bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest()}


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    requests_doc = json.loads((OUT / 'requests.json').read_text(encoding='utf8'))
    sfz = get(DIRECT + quote('EGuitarFSBS-direct bridge 20220911.sfz')).decode('utf8')
    (OUT / 'direct-original.sfz').write_text(sfz, encoding='utf8')
    for url, name in [(DIRECT+'LICENSE.txt','direct-LICENSE.txt'),
                      (DIRECT+'README.txt','direct-README.txt'),
                      (IRS+'ASSETS.md','cabinet-provenance.md'),
                      (IRS+'assets/irs/JESTER-IRS-LICENSE.txt','cabinet-LICENSE.txt')]:
        (OUT / name).write_bytes(get(url))
    regions = sfz_regions(sfz)
    manifest = {'schema':'tablens.instrument.v1', 'id':'electric',
                'name':'FSBS direct, audition subset', 'license':'CC0-1.0',
                'source':DIRECT, 'samples':[]}
    selected, jobs = {}, {}
    for midi in requests_doc['midi']:
        for label, velocity in [('soft',70),('normal',105)]:
            matches = [r for r in regions
                       if int(r.get('key', r.get('lokey',0))) <= midi <= int(r.get('key',r.get('hikey',127)))
                       and int(r.get('lovel',0)) <= velocity <= int(r.get('hivel',127))]
            if len(matches) != 4:
                raise ValueError(f'Expected 4 original takes for {midi}/{label}')
            # Two alternate real recordings per layer for this first small trial.
            for take, region in enumerate(matches[:2]):
                original = region['sample']
                filename = Path(original).name.replace('#','s')
                path = OUT / 'direct' / filename
                if filename == 'E2_s1_01.wav' and not path.exists() and (OUT/'probe.wav').exists():
                    path.parent.mkdir(parents=True, exist_ok=True)
                    (OUT/'probe.wav').replace(path)
                jobs[filename] = (DIRECT + quote(original), path)
                source_midi = int(region.get('pitch_keycenter',region.get('key',midi)))
                key = (label, filename)
                selected[key] = {'midi':source_midi, 'sourceMidi':source_midi,
                    'keyLow':int(region.get('lokey',region.get('key',0))),
                    'keyHigh':int(region.get('hikey',region.get('key',127))),
                    'recordedString':7-int(re.search(r'_s(\d)',filename)[1]),
                    'layer':label, 'take':take, 'frequency':440*2**((source_midi-69)/12),
                    'url':'/audio/instruments/electric/'+filename}
    manifest['samples'] = list(selected.values())
    for name in ['4x12_british.wav','4x12_modern.wav']:
        jobs['ir/'+name] = (IRS+'assets/irs/'+name, OUT/'ir'/name)
    print(f'Preparing {len(jobs)-2} direct samples and 2 cabinet responses.', flush=True)
    records=[]
    with ThreadPoolExecutor(max_workers=4) as pool:
        futures=[pool.submit(download,job) for job in jobs.values()]
        for i,future in enumerate(as_completed(futures),1):
            records.append(future.result())
            if i%10==0 or i==len(futures): print(f'Ready {i}/{len(futures)}',flush=True)
    (OUT/'manifest.json').write_text(json.dumps(manifest,indent=2),encoding='utf8')
    (OUT/'downloads.json').write_text(json.dumps(records,indent=2),encoding='utf8')
    print(f'Assets ready: {sum(item["bytes"] for item in records)/1024**2:.1f} MiB.',flush=True)


if __name__ == '__main__':
    main()
