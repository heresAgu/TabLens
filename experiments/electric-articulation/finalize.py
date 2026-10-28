"""Export a level-matched articulation comparison without changing the app."""
import json
import math
from pathlib import Path
import wave

import numpy as np


OUT = Path(__file__).resolve().parents[1] / '.runtime' / 'electric-articulation'
RATE = 44100
VARIANTS = {'natural': ('A', '自然延音'), 'timed': ('B', '按时值止音')}


def write_wav(path, audio):
    assert np.isfinite(audio).all() and np.max(np.abs(audio)) < 1
    with wave.open(str(path), 'wb') as target:
        target.setparams((2, 2, RATE, 0, 'NONE', 'not compressed'))
        target.writeframes(np.round(audio * 32767).astype('<i2').tobytes())


def db_rms(audio):
    return 20 * math.log10(max(float(np.sqrt(np.mean(audio.astype('float64') ** 2))), 1e-12))


def main():
    data = json.loads((OUT / 'render-metrics.json').read_text(encoding='utf-8'))
    clips = {}
    for info in data['metrics']:
        key = (info['variant'], info['section'])
        samples = np.fromfile(OUT / f'{key[0]}-{key[1]}.raw.f32', dtype='<f4').reshape(-1, 2)
        assert np.isfinite(samples).all() and np.max(np.abs(samples)) > 1e-4
        assert abs(len(samples) / RATE - info['seconds']) < 1 / RATE
        clips[key] = samples

    # One common gain across every clip: do not normalize the two policies separately.
    raw_peak = max(float(np.max(np.abs(clip))) for clip in clips.values())
    gain = min(1, .88 / raw_peak)
    for key, raw in clips.items():
        samples = raw * gain
        # Only the exported excerpt edge fades; written notes/rests stay untouched.
        fade = round(.10 * RATE)
        samples[-fade:] *= np.linspace(1, 0, fade, dtype='float32')[:, None]
        clips[key] = samples
        letter, _ = VARIANTS[key[0]]
        write_wav(OUT / f'{letter}-{key[0]}-{key[1]}.wav', samples)

    rest_metrics = []
    for info in data['metrics']:
        if info['variant'] != 'timed':
            continue
        for rest in info['rests']:
            # Let the real amp/cabinet response decay before measuring a written rest.
            start, end = rest['start'] + .25, rest['end'] - .04
            if end - start < .12:
                continue
            lo, hi = round((start + info['lead']) * RATE), round((end + info['lead']) * RATE)
            a = db_rms(clips[('natural', info['section'])][lo:hi])
            b = db_rms(clips[('timed', info['section'])][lo:hi])
            rest_metrics.append({'section': info['section'], 'rest_start': rest['start'],
                                 'natural_dbfs': round(a, 2), 'timed_dbfs': round(b, 2)})
    assert rest_metrics and all(item['timed_dbfs'] < -80 for item in rest_metrics), \
        'Timed rests must be quiet after the cabinet tail.'

    gap = np.zeros((round(.45 * RATE), 2), dtype='float32')
    for variant, (letter, _) in VARIANTS.items():
        full = []
        for index, section in enumerate(data['sections']):
            if index:
                full.append(gap)
            full.append(clips[(variant, section['id'])])
        write_wav(OUT / f'{letter}-{variant}.wav', np.concatenate(full))

    choices = [{'id': '', 'title': '完整对比 · 四段短句',
                'description': '依次为换弦短句、同弦接替、休止与长音、技巧与双音。两版的音色、音符、起音、力度与音量完全一致，只改变止音规则。'}]
    choices += [{key: section[key] for key in ('id', 'title', 'description')} for section in data['sections']]
    page = PAGE.replace('__CHOICES__', json.dumps(choices, ensure_ascii=False))
    (OUT / '试听.html').write_text(page, encoding='utf-8')
    report = {'raw_peak': raw_peak, 'common_gain': gain, 'rest_windows': rest_metrics,
              'exported_peak': max(float(np.max(np.abs(clip))) for clip in clips.values())}
    (OUT / 'audition-metrics.json').write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding='utf-8')
    print(f'PASS: eight excerpts + two complete WAVs; common gain {gain:.4f}, peak {report["exported_peak"]:.4f}')
    for item in rest_metrics:
        print(f'{item["section"]} rest {item["rest_start"]:.3f}s: A {item["natural_dbfs"]:.1f} dBFS; B {item["timed_dbfs"]:.1f} dBFS')


PAGE = '''<!doctype html>
<html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>TabLens · 电吉他止音对比</title>
<style>
:root{color-scheme:dark;font-family:"Segoe UI","Microsoft YaHei UI",sans-serif;background:#202020;color:#e3e3e3}
*{box-sizing:border-box}body{max-width:880px;margin:48px auto;padding:0 24px;font-size:15px;line-height:1.7}
h1{font-size:25px;font-weight:600;letter-spacing:.01em;margin:0 0 10px}p{color:#bfbfbf;margin:10px 0}
.caption{font-size:13px;color:#a7a7a7}select,button{font:inherit;border:1px solid #505050;border-radius:4px;background:#303030;color:inherit;padding:7px 12px}
select{width:100%;margin:18px 0 4px}button{cursor:pointer}button:hover{background:#404040}button:focus-visible,select:focus-visible{outline:2px solid #7eb2ea;outline-offset:3px}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin:22px 0 16px}.card{border:1px solid #454545;background:#292929;padding:18px}
h2{font-size:18px;font-weight:600;margin:0 0 9px}.card p{font-size:14px;min-height:48px}audio{width:100%;margin-top:14px}
.note{padding-top:16px;border-top:1px solid #454545;font-size:14px}.actions{display:flex;justify-content:space-between;gap:12px;align-items:center}
@media(max-width:650px){.pair{grid-template-columns:1fr}body{margin-top:24px}}
</style>
<h1>电吉他：延音与止音</h1>
<p>轻过载 55 · 明亮度 50 · 同一套采样。主应用保持原状。</p>
<p class="caption">原创测试短句，非《挪威的森林》转录；本次只比较延音规则，不模拟原曲音箱。</p>
<label for="section">选择试听段落</label><select id="section"></select><p id="description"></p>
<div class="pair">
<section class="card"><h2>A · 自然延音</h2><p>同弦新音接替旧音；换弦或遇到休止，其他弦仍继续衰减。</p><button data-play="a">播放 A</button><audio id="a" controls preload="metadata"></audio></section>
<section class="card"><h2>B · 按时值止音</h2><p>按谱面时值结束发声；长音保留完整拍数，技巧衔接与同时弹保持。</p><button data-play="b">播放 B</button><audio id="b" controls preload="metadata"></audio></section>
</div>
<div class="actions"><button id="restart">两版回到开头</button><span class="caption">播放另一版会暂停当前版</span></div>
<p class="note">重点听：换弦后是否堆叠旧音、休止是否留下空隙。“休止与长音”中的推弦仍持续四拍（2.5 秒），不是统一缩短所有音。实际演奏可能混合两种处理，本次先找出主要问题。</p>
<script>
const choices=__CHOICES__, select=document.querySelector('#section');
const a=document.querySelector('#a'),b=document.querySelector('#b'),players=[a,b];
for(const item of choices){const option=document.createElement('option');option.value=item.id;option.textContent=item.title;select.append(option)}
function load(){const choice=choices.find(item=>item.id===select.value),suffix=choice.id?'-'+choice.id:'';
  for(const player of players)player.pause();
  a.src='A-natural'+suffix+'.wav';b.src='B-timed'+suffix+'.wav';
  document.querySelector('#description').textContent=choice.description;
}
for(const player of players)player.addEventListener('play',()=>{for(const other of players)if(other!==player)other.pause()});
for(const button of document.querySelectorAll('[data-play]'))button.addEventListener('click',()=>{
  const player=document.getElementById(button.dataset.play);player.play().catch(()=>{});
});
document.querySelector('#restart').addEventListener('click',()=>{for(const player of players){player.pause();player.currentTime=0}});
select.addEventListener('change',load);load();
</script></html>
'''


if __name__ == '__main__':
    main()
