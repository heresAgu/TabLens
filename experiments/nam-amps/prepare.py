"""Fetch an isolated, pinned NAM runtime and four community amp captures."""
from pathlib import Path
import base64
import hashlib
import io
import json
import tarfile

import requests

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'experiments/.runtime/nam-amps'
PACKAGE_URL = 'https://registry.npmjs.org/neural-amp-modeler-wasm/-/neural-amp-modeler-wasm-2.0.1.tgz'
INTEGRITY = '3Pki618H0qQrERQR5KclUO5QWSJLgETi5be8uLjCNQeVHTsKS0lfR4hFHrPqSIghRI0nIiqWhGClvM9yYz5mtw=='
MODEL_BASE = 'https://raw.githubusercontent.com/pelennor2170/NAM_models/main/'
MODELS = [
    ('B', 'JVM 清音', 'Phillipe P JVM-CL-GR-NoDrive-ESR0,005.nam'),
    ('C', 'Bugera 333 Crunch', 'Phillipe P Bug333-Crunch-NoDrive-ESR0,002.nam'),
    ('D', 'JVM OD1 主奏', 'Phillipe P JVM-OD1-GR-NoDrive-ESR0,015.nam'),
    ('E', 'Bugera 6262 Lead', 'Phillipe P Bugera6262-Lead-NoDrive-ESR0,009.nam'),
]


def fetch(url):
    response = requests.get(url, timeout=45)
    response.raise_for_status()
    return response.content


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    engine = OUT / 'engine'
    engine.mkdir(exist_ok=True)
    archive = fetch(PACKAGE_URL)
    assert base64.b64encode(hashlib.sha512(archive).digest()).decode() == INTEGRITY
    with tarfile.open(fileobj=io.BytesIO(archive), mode='r:gz') as package:
        # Copy only these known files; never extract untrusted archive paths.
        for name in ['index.js', 'nam-worklet.js', 'nam-engine.wasm']:
            (engine / name).write_bytes(package.extractfile('package/dist/engine/' + name).read())
        (engine / 'package.json').write_bytes(package.extractfile('package/package.json').read())
    # The worklet bundles the exact same factory used by the browser engine.
    # Export its glue for deterministic block benchmarks, without changing WASM.
    worklet = (engine / 'nam-worklet.js').read_text(encoding='utf8')
    marker = '/**\n * Message protocol'
    boundary = worklet.index(marker)
    assert boundary > 5000 and 'AudioWorkletProcessor' not in worklet[:boundary]
    (engine / 'offline-engine.mjs').write_text(worklet[:boundary] + '\nexport default createNamEngine;\n', encoding='utf8')
    notices = {
        'wasm-LICENSE.txt': 'https://raw.githubusercontent.com/tone-3000/neural-amp-modeler-wasm/main/LICENSE',
        'core-LICENSE.txt': 'https://raw.githubusercontent.com/sdatkinson/NeuralAmpModelerCore/main/LICENSE',
        'models-COPYING.txt': MODEL_BASE + 'COPYING',
        'models-README.txt': MODEL_BASE + 'README.md',
    }
    for name, url in notices.items():
        (OUT / name).write_bytes(fetch(url))
    models = []
    for identifier, title, filename in MODELS:
        url = MODEL_BASE + requests.utils.quote(filename, safe='')
        data = fetch(url)
        model = json.loads(data)
        assert model['architecture'] == 'WaveNet' and len(model['weights']) > 1000
        (OUT / f'{identifier}.nam').write_bytes(data)
        models.append({'id': identifier, 'title': title, 'filename': filename, 'url': url,
                       'sha256': hashlib.sha256(data).hexdigest(), 'license': 'GPL-3.0',
                       'cabinet': 'external', 'cabinetEvidence': 'Filename explicitly omits Cab; same repository supplies separately named Cab captures.',
                       'sampleRate': model.get('sample_rate', 48000)})
        print(f'{identifier}: {title}, {len(data)} bytes')
    manifest = {'engine': {'package': PACKAGE_URL, 'version': '2.0.1', 'integritySha512': INTEGRITY,
                           'packageLicense': 'ISC', 'repositoryLicense': 'MIT', 'coreLicense': 'MIT'},
                'models': models, 'sourceNote': 'Community-reported equipment captures, not independently verified hardware measurements.',
                'distributionNote': 'Downloaded assets and licenses stay in the ignored local experiment directory; no application dependency changes.'}
    (OUT / 'assets.json').write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding='utf8')
    print('Prepared local experimental assets; app and package dependencies unchanged.')


if __name__ == '__main__':
    main()
