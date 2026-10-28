"""Make level-matched 16-bit WAV auditions from offline float renders."""
from pathlib import Path
import json
import math
import wave
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'experiments' / '.runtime' / 'guitar-banks'
RATE = 44100
BANKS = {'current':('A', '当前吉他音源'), 'steel':('B', '民谣钢弦候选'),
         'electric':('C', '电吉他清音候选')}


def gated_rms(audio):
    block = round(RATE * .1)
    values = np.array([np.mean(audio[start:start + block] ** 2)
                       for start in range(0, len(audio), block)])
    selected = values[values > max(float(values.max()) * .01, 1e-12)]
    return float(np.sqrt(selected.mean()))


def save(path, audio):
    if not np.isfinite(audio).all() or np.max(np.abs(audio)) >= .999:
        raise ValueError('Invalid or clipping audio: ' + str(path))
    with wave.open(str(path), 'wb') as handle:
        handle.setnchannels(2)
        handle.setsampwidth(2)
        handle.setframerate(RATE)
        handle.writeframes(np.round(audio * 32767).astype('<i2').tobytes())


def main():
    sections = json.loads((OUT / 'requests.json').read_text(encoding='utf-8'))['sections']
    rendered, levels = {}, {}
    for bank in BANKS:
        rendered[bank] = {}
        for section in sections:
            data = np.fromfile(OUT / f'{bank}-{section["id"]}.raw.f32', dtype='<f4').reshape(-1, 2)
            if not np.isfinite(data).all() or not np.any(data):
                raise ValueError('Empty/nonfinite render: ' + bank + '/' + section['id'])
            # Retain natural tails inside the clip; fade only the final 45 ms.
            count = min(len(data), round(RATE * .045))
            data[-count:] *= np.linspace(1, 0, count)[:, None]
            rendered[bank][section['id']] = data
        reference = np.concatenate([rendered[bank][key] for key in ['single','arpeggio','strum']])
        rms = gated_rms(reference)
        peak = max(float(np.max(np.abs(data))) for data in rendered[bank].values())
        levels[bank] = {'referenceRms':rms, 'rawPeak':peak}
    # One constant gain per bank. Never normalize individual notes or dynamics.
    target = min(.075, *(.92 * v['referenceRms'] / v['rawPeak'] for v in levels.values()))
    metrics, track_sections = [], []
    for bank, (letter, title) in BANKS.items():
        gain = target / levels[bank]['referenceRms']
        clips, cursor = [], 0.
        offsets = []
        for section in sections:
            audio = rendered[bank][section['id']] * gain
            name = f'{letter}-{bank}-{section["id"]}.wav'
            save(OUT / name, audio)
            offsets.append({'id':section['id'], 'title':section['title'],
                            'start':round(cursor, 3), 'seconds':round(len(audio) / RATE, 3)})
            clips.extend([audio, np.zeros((round(.65 * RATE), 2), dtype=np.float32)])
            cursor += len(audio) / RATE + .65
        complete = np.concatenate(clips[:-1])
        save(OUT / f'{letter}-{bank}.wav', complete)
        metrics.append({'bank':bank, 'title':title, 'gainDb':20 * math.log10(gain),
                        'referenceDbfs':20 * math.log10(target),
                        'peakDbfs':20 * math.log10(float(np.max(np.abs(complete)))),
                        'seconds':round(len(complete) / RATE, 3)})
        if not track_sections:
            track_sections = offsets
    (OUT / 'audition-metrics.json').write_text(json.dumps({'banks':metrics, 'sections':track_sections},
                                                         indent=2, ensure_ascii=False), encoding='utf-8')
    labels = [('full', '完整试听')] + [(s['id'], s['title']) for s in sections]
    options = ''.join(f'<option value="{key}">{title}</option>' for key,title in labels)
    cards = ''.join(f'<article><h2>{letter} · {title}</h2><audio controls preload="metadata" '
                    f'data-bank="{bank}" data-letter="{letter}" src="{letter}-{bank}.wav"></audio></article>'
                    for bank,(letter,title) in BANKS.items())
    html = '''<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>TabLens 音源试听</title>
<style>body{max-width:850px;margin:40px auto;padding:0 24px;background:#202124;color:#eee;font:15px/1.7 "Microsoft YaHei",sans-serif}
h1{font-size:25px}h2{font-size:18px;margin:0 0 12px}p{color:#c4c6c9}article{padding:20px;background:#2b2d30;margin:15px 0}
audio{width:100%}select{background:#333;color:#eee;border:1px solid #777;padding:8px;font:inherit}
label{display:block;margin:24px 0}small{color:#b7b9bd}a{color:#9bc8ff}</style>
<h1>TabLens · 三种吉他音源试听</h1>
<p>三个版本使用相同乐谱、96 BPM、扫弦方向与节奏。每套音源只做整套音量匹配，保留音符间的轻重变化。</p>
<label>试听片段 <select id="section">OPTIONS</select></label>CARDS
<p>完整试听顺序：单音与延音 → 分解和弦 → 连续上下扫 → 击勾弦、滑弦、推弦 → 轻中重力度。</p>
<p><small>B 使用官方 OGG 试听文件，最终接入时再验证 WAV 原版；C 使用无损 FLAC。新音源的技巧沿用当前合成方法，尚未针对新采样细调。电吉他不保证每个音都有对应弦的原始录音。</small></p>
<p><a href="https://github.com/facebookincubator/Meta-open-sound">民谣采样来源（CC0）</a> ·
<a href="https://github.com/freepats/electric-guitar-FSBS-clean">电吉他采样来源（CC0）</a></p>
<script>const players=[...document.querySelectorAll('audio')];
players.forEach(p=>p.addEventListener('play',()=>players.forEach(other=>{if(other!==p)other.pause()})));
document.querySelector('#section').addEventListener('change',e=>players.forEach(p=>{
p.pause();p.src=p.dataset.letter+'-'+p.dataset.bank+(e.target.value==='full'?'':'-'+e.target.value)+'.wav';p.load()}));
</script></html>'''.replace('OPTIONS', options).replace('CARDS', cards)
    (OUT / '试听.html').write_text(html, encoding='utf-8')
    for metric in metrics:
        print(metric)
    print('Audition page:', OUT / '试听.html')


if __name__ == '__main__':
    main()
