"""Install the optional NAM runtime and licensed capture independently of scores."""
from pathlib import Path
import base64
import hashlib
import io
import json
import tarfile

import requests

ROOT = Path(__file__).resolve().parent.parent
DESTINATION = ROOT / 'app/web/audio/instruments/electric-nam'
EXPERIMENT = ROOT / 'experiments/.runtime/nam-amps'
PACKAGE = 'https://registry.npmjs.org/neural-amp-modeler-wasm/-/neural-amp-modeler-wasm-2.0.1.tgz'
INTEGRITY = '3Pki618H0qQrERQR5KclUO5QWSJLgETi5be8uLjCNQeVHTsKS0lfR4hFHrPqSIghRI0nIiqWhGClvM9yYz5mtw=='
MODEL_URL = ('https://raw.githubusercontent.com/pelennor2170/NAM_models/main/'
             'Phillipe%20P%20JVM-OD1-GR-NoDrive-ESR0%2C015.nam')
MODEL_HASH = '5ab96bf78fdd0edceef4502b9bfce34220c0f859c6e996793da9887a398189e6'
CABINET_HASH = 'e15d16bbc727a0a3a5033f1498a23f796ec712cd163ebc70f86bfc0960fe1146'


def fetch(url):
    response = requests.get(url, timeout=(20, 60))
    response.raise_for_status()
    return response.content


def cached_or_fetch(path, url):
    return path.read_bytes() if path.is_file() else fetch(url)


def install_neural_amp():
    engine = DESTINATION / 'engine'
    engine.mkdir(parents=True, exist_ok=True)
    # Verify the published archive even when a previous experiment cached the build.
    archive_path = ROOT / 'app/.runtime/instrument-install/nam-wasm-2.0.1.tgz'
    archive = cached_or_fetch(archive_path, PACKAGE)
    if base64.b64encode(hashlib.sha512(archive).digest()).decode() != INTEGRITY:
        raise ValueError('NAM runtime checksum does not match version 2.0.1')
    archive_path.parent.mkdir(parents=True, exist_ok=True)
    archive_path.write_bytes(archive)
    with tarfile.open(fileobj=io.BytesIO(archive), mode='r:gz') as bundle:
        for filename in ['index.js', 'nam-worklet.js', 'nam-engine.wasm']:
            (engine / filename).write_bytes(bundle.extractfile('package/dist/engine/' + filename).read())
        (engine / 'package.json').write_bytes(bundle.extractfile('package/package.json').read())
    model = cached_or_fetch(EXPERIMENT / 'D.nam', MODEL_URL)
    if hashlib.sha256(model).hexdigest() != MODEL_HASH:
        raise ValueError('NAM capture checksum does not match the auditioned model')
    (DESTINATION / 'jvm-od1.nam').write_bytes(model)
    cab_root = 'https://raw.githubusercontent.com/Tinkercaster/tonetinkerer/main/'
    cab = cached_or_fetch(ROOT / 'experiments/.runtime/electric-effects/ir/4x12_modern.wav',
                          cab_root + 'assets/irs/4x12_modern.wav')
    if cab[:4] != b'RIFF' or hashlib.sha256(cab).hexdigest() != CABINET_HASH:
        raise ValueError('Cabinet response does not match the auditioned version')
    (DESTINATION / 'modern.wav').write_bytes(cab)
    licenses = [
        ('engine-LICENSE.txt', 'wasm-LICENSE.txt', 'https://raw.githubusercontent.com/tone-3000/neural-amp-modeler-wasm/main/LICENSE'),
        ('core-LICENSE.txt', 'core-LICENSE.txt', 'https://raw.githubusercontent.com/sdatkinson/NeuralAmpModelerCore/v0.5.4/LICENSE'),
        ('model-COPYING.txt', 'models-COPYING.txt', 'https://raw.githubusercontent.com/pelennor2170/NAM_models/main/COPYING'),
        ('models-README.txt', 'models-README.txt', 'https://raw.githubusercontent.com/pelennor2170/NAM_models/main/README.md'),
    ]
    for filename, cached, url in licenses:
        (DESTINATION / filename).write_bytes(cached_or_fetch(EXPERIMENT / cached, url))
    (DESTINATION / 'cabinet-LICENSE.txt').write_bytes(cached_or_fetch(
        ROOT / 'experiments/.runtime/electric-effects/cabinet-LICENSE.txt', cab_root + 'assets/irs/JESTER-IRS-LICENSE.txt'))
    # Eigen and nlohmann are dependencies compiled into NAM Core; retain notices.
    for filename, url in [
        ('Eigen-COPYING.MPL2.txt', 'https://raw.githubusercontent.com/sdatkinson/NeuralAmpModelerCore/v0.5.4/Dependencies/eigen/COPYING.MPL2'),
        ('nlohmann-LICENSE.txt', 'https://raw.githubusercontent.com/nlohmann/json/v3.12.0/LICENSE.MIT'),
        ('AudioDSPTools-LICENSE.txt', 'https://raw.githubusercontent.com/sdatkinson/AudioDSPTools/main/LICENSE'),
    ]:
        path = DESTINATION / filename
        if not path.is_file():
            if filename.startswith('Eigen'):
                url = 'https://raw.githubusercontent.com/eigenteam/eigen-git-mirror/master/COPYING.MPL2'
            path.write_bytes(fetch(url))
    manifest = {'schema': 'tablens.neural-amp.v1', 'engineVersion': '2.0.1', 'sampleRate': 48000,
                'model': 'jvm-od1.nam', 'modelSha256': MODEL_HASH, 'modelSource': MODEL_URL,
                'modelLicense': 'GPL-3.0', 'enginePackageLicense': 'ISC', 'engineRepositoryLicense': 'MIT',
                'engineSource': 'https://github.com/tone-3000/neural-amp-modeler-wasm',
                'coreSource': 'https://github.com/sdatkinson/NeuralAmpModelerCore/tree/v0.5.4',
                'cabinet': 'modern.wav', 'cabinetSha256': CABINET_HASH, 'cabinetLicense': 'CC0-1.0'}
    temporary = DESTINATION / 'manifest.json.tmp'
    temporary.write_text(json.dumps(manifest, ensure_ascii=False, indent=2), encoding='utf8')
    temporary.replace(DESTINATION / 'manifest.json')
    print('electric-nam: installed auditioned JVM OD1 capture, browser runtime and alternate cabinet', flush=True)


if __name__ == '__main__':
    install_neural_amp()
