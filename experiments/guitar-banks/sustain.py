"""Package the steel-guitar sustain trial without altering the first auditions."""
from pathlib import Path
import json
import math
import wave
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'experiments' / '.runtime' / 'guitar-banks'
RATE = 44100
PROFILES = [
    ('original', 'B1', '上一轮原版'),
    ('join', 'B2', '同音快扫平滑衔接'),
    ('body', 'B3', '平滑衔接，加少量琴身延音'),
]


def read(profile):
    return np.fromfile(OUT / f'steel-sustain-{profile}-strum.raw.f32', dtype='<f4').reshape(-1, 2)


def main():
    previous = json.loads((OUT / 'audition-metrics.json').read_text(encoding='utf-8'))
    gain_db = next(bank['gainDb'] for bank in previous['banks'] if bank['bank'] == 'steel')
    gain = 10 ** (gain_db / 20)
    reference = read('original')
    old = np.fromfile(OUT / 'steel-strum.raw.f32', dtype='<f4').reshape(-1, 2)
    delta = float(np.max(np.abs(reference - old)))
    if delta > 1e-6:
        raise ValueError(f'Baseline drifted: {delta}')
    cards, metrics = [], []
    for profile, label, title in PROFILES:
        raw = read(profile)
        if raw.shape != reference.shape or not np.isfinite(raw).all() or not np.any(raw):
            raise ValueError('Invalid render: ' + profile)
        report = json.loads((OUT / f'sustain-{profile}-metrics.json').read_text(encoding='utf-8'))['metrics'][0]
        for join in report['joins']:
            assert join['midi'] == join['nextMidi']
            assert abs(join['oldEnd'] - join['nextStart']) < 1e-7
            assert 0 < join['newEnd'] - join['oldEnd'] <= .0450001
        opening_delta = float(np.max(np.abs(raw[:round(.18 * RATE)] - reference[:round(.18 * RATE)])))
        if opening_delta > 1e-7:
            raise ValueError('Opening pick attack changed: ' + profile)
        audio = raw * gain
        fade = round(.045 * RATE)
        audio[-fade:] *= np.linspace(1, 0, fade)[:, None]
        peak = float(np.max(np.abs(audio)))
        if peak >= .98:
            raise ValueError('Clipping risk: ' + profile)
        filename = f'{label}-steel-sustain.wav'
        with wave.open(str(OUT / filename), 'wb') as handle:
            handle.setnchannels(2)
            handle.setsampwidth(2)
            handle.setframerate(RATE)
            handle.writeframes(np.round(audio * 32767).astype('<i2').tobytes())
        power_ratio = float(np.mean(raw ** 2) / np.mean(reference ** 2))
        metrics.append({'profile':profile, 'peakDbfs':20 * math.log10(peak),
                        'openingMaxDelta':opening_delta,
                        'rmsChangeDb':10 * math.log10(power_ratio),
                        'joins':len(report['joins']), 'bodyVoices':len(report['bodies'])})
        cards.append(f'<article><h2>{label} · {title}</h2><audio controls preload="metadata" '
                     f'src="{filename}"></audio></article>')
    html = '''<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>TabLens 民谣快扫延音试听</title>
<style>body{max-width:850px;margin:40px auto;padding:0 24px;background:#202124;color:#eee;font:15px/1.7 "Microsoft YaHei",sans-serif}
h1{font-size:25px}h2{font-size:18px;margin:0 0 12px}p{color:#c4c6c9}article{padding:20px;background:#2b2d30;margin:15px 0}
audio{width:100%}a{color:#9bc8ff}</style><h1>民谣钢弦 · 快扫延音对比</h1>
<p>三段都是同一段 96 BPM 扫弦。沿用上一轮 B 的音量，保持拨弦起音与节奏；没有增加混响或循环采样。</p>
CARDS
<p>B2：同一根弦重复同音快扫时，前音保留到下一次触弦，再用 45 毫秒淡出。换音时不额外叠留旧音。</p>
<p>B3：在 B2 的基础上，轻奏快扫的起音后约 70 毫秒开始，稍微抬高琴身延音；不会一直维持响度。</p>
<p>C 电吉他与正式网页都保持原样。<a href="试听.html">返回三种音源试听</a></p>
<script>const players=[...document.querySelectorAll('audio')];players.forEach(p=>p.addEventListener('play',()=>players.forEach(other=>{if(other!==p)other.pause()})));</script>
</html>'''.replace('CARDS', ''.join(cards))
    (OUT / '民谣延音试听.html').write_text(html, encoding='utf-8')
    result = {'baselineMaxDelta':delta, 'gainDb':gain_db, 'profiles':metrics}
    (OUT / 'sustain-comparison.json').write_text(json.dumps(result, indent=2), encoding='utf-8')
    print(json.dumps(result, indent=2))


if __name__ == '__main__':
    main()
