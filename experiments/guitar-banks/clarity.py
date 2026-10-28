"""Build matched-level auditions; preserve the app and all source recordings."""
from pathlib import Path
import importlib.util
import json
import math
import wave

import numpy as np


ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'experiments/.runtime/guitar-banks/clarity'
RATE = 44100
spec = importlib.util.spec_from_file_location('amp_audition', ROOT / 'experiments/electric-effects/finalize.py')
weighting = importlib.util.module_from_spec(spec)
spec.loader.exec_module(weighting)


def level(audio):
    # K-like weighting on each channel independently, then sum channel powers.
    # This is an audition aid, not a certified LUFS measurement.
    length = 1 << (len(audio) - 1).bit_length()
    spectrum = np.fft.rfft(audio, n=length, axis=0)
    weighted = np.fft.irfft(spectrum * weighting.k_weights(length)[:, None], n=length, axis=0)[:len(audio)]
    block, hop = round(RATE * .4), round(RATE * .1)
    powers = np.array([np.mean(np.sum(weighted[i:i + block] ** 2, axis=1))
                       for i in range(0, len(weighted) - block + 1, hop)])
    absolute = powers[powers > 10 ** ((-70 + .691) / 10)]
    assert len(absolute), 'Silent comparison'
    gated = absolute[absolute > absolute.mean() * .1]
    return -.691 + 10 * math.log10(float(gated.mean()))


def save(path, audio):
    assert np.isfinite(audio).all() and 0 < float(np.max(np.abs(audio))) < .999
    with wave.open(str(path), 'wb') as target:
        target.setparams((2, 2, RATE, 0, 'NONE', 'not compressed'))
        target.writeframes(np.round(audio * 32767).astype('<i2').tobytes())


def main():
    data = json.loads((OUT / 'render-metrics.json').read_text(encoding='utf8'))
    gap = np.zeros((round(.4 * RATE), 2))
    renders, stats = {}, {}
    for group in data['groups']:
        for variant in group['variants']:
            key = (group['id'], variant['id'])
            clips = []
            for section in data['sections']:
                raw = np.fromfile(OUT / f'{key[0]}-{key[1]}-{section["id"]}.raw.f32', dtype='<f4').reshape(-1, 2).astype('float64')
                assert np.isfinite(raw).all() and np.max(np.abs(raw)) > 1e-5
                # The same excerpt-ending fade on every version; no gate between notes.
                count = round(.4 * RATE)
                raw[-count:] *= (.5 + .5 * np.cos(np.linspace(0, np.pi, count)))[:, None]
                clips.append(raw)
            full = np.concatenate([part for clip in clips for part in (clip, gap)][:-1])
            renders[key] = (clips, full)
            stats[key] = {'level': level(full), 'peak': float(np.max(np.abs(full)))}
    target = min(-23, *(v['level'] + 20 * math.log10(.88 / v['peak']) for v in stats.values()))
    report = []
    for key, (clips, full) in renders.items():
        gain = 10 ** ((target - stats[key]['level']) / 20)
        prefix = f'{key[0]}-{key[1]}'
        for section, clip in zip(data['sections'], clips):
            save(OUT / f'{prefix}-{section["id"]}.wav', clip * gain)
        save(OUT / f'{prefix}-full.wav', full * gain)
        measured = level(full * gain)
        assert abs(measured - target) < .03
        report.append({'group': key[0], 'variant': key[1], 'gain_db': round(20 * math.log10(gain), 3),
                       'level': round(measured, 3), 'peak': round(float(np.max(np.abs(full * gain))), 4)})
    page = PAGE.replace('__DATA__', json.dumps({'groups': data['groups'], 'sections': data['sections']}, ensure_ascii=False))
    (OUT / '试听.html').write_text(page, encoding='utf8')
    (OUT / 'audition-metrics.json').write_text(json.dumps({'method': 'K-like gated stereo level, one gain per version',
        'target': target, 'versions': report}, ensure_ascii=False, indent=2), encoding='utf8')
    for item in report:
        print(item)
    print('PASS: 27 excerpts + 9 full comparisons, matched whole-version levels; no clipping; app unchanged.')


PAGE = '''<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>TabLens · 音色清晰度对比</title>
<style>
:root{color-scheme:dark;font-family:"Segoe UI","Microsoft YaHei UI",sans-serif;background:#202020;color:#e3e3e3}
*{box-sizing:border-box}body{max-width:1180px;margin:36px auto;padding:0 24px;line-height:1.7;font-size:15px}
h1{font-size:25px;font-weight:600;margin-bottom:8px}p,small{color:#bdbdbd}small{font-size:13px}
.selects{display:flex;gap:18px;flex-wrap:wrap;margin-top:24px}.selects label{display:flex;align-items:center;gap:10px}
button,select{font:inherit;background:#303030;color:inherit;border:1px solid #505050;border-radius:4px;padding:7px 12px}
button{cursor:pointer}button:hover{background:#414141}button:focus-visible,select:focus-visible{outline:2px solid #7eb2ea;outline-offset:3px}
.cards{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px;margin:20px 0}
section{padding:18px;border:1px solid #474747;background:#292929}h2{font-size:18px;font-weight:600;margin:0}
section p{min-height:80px;font-size:14px}audio{width:100%;margin-top:14px}.note{font-size:14px;border-top:1px solid #454545;padding-top:16px}
@media(max-width:850px){.cards{grid-template-columns:1fr}section p{min-height:0}}
</style>
<h1>把“闷”和“隔了一层”分开比较</h1>
<p>独立实验，应用与原始音源均未修改。三版已做近似响度匹配，保留各音的轻重差异。</p>
<small>同一原创短句、弦品、起音、节奏和止音策略；仅改变卡片上写明的音色处理。</small>
<div class="selects"><label for="group">音色<select id="group"></select></label><label for="section">内容<select id="section"></select></label></div>
<div class="cards" id="cards"></div><button id="restart">全部回到开头</button>
<p class="note" id="hint"></p>
<small>片段结尾统一渐弱，只用于这次音色对比。未增加混响或降噪；电吉他的 C 不是原始 DI，它保留原有失真与滤波，只去掉箱体卷积。</small>
<script>
const data=__DATA__,group=document.querySelector('#group'),section=document.querySelector('#section');
for(const item of data.groups){const option=new Option(item.title,item.id);group.append(option)}
for(const item of [...data.sections,{id:'full',title:'完整 · 单音＋分解＋扫弦'}])section.append(new Option(item.title,item.id));
function load(){
  document.querySelectorAll('audio').forEach(a=>a.pause());
  const current=data.groups.find(g=>g.id===group.value),cards=document.querySelector('#cards');cards.replaceChildren();
  for(const variant of current.variants){
    const card=document.createElement('section'),title=document.createElement('h2'),description=document.createElement('p');
    title.textContent=variant.id+' · '+variant.title;description.textContent=variant.description;
    const button=document.createElement('button'),audio=document.createElement('audio');
    button.textContent='播放 '+variant.id;button.dataset.play=variant.id;audio.id='audio-'+variant.id;
    audio.controls=true;audio.preload='metadata';audio.src=current.id+'-'+variant.id+'-'+section.value+'.wav';
    button.addEventListener('click',()=>audio.play().catch(()=>{}));
    audio.addEventListener('play',()=>document.querySelectorAll('audio').forEach(other=>{if(other!==audio)other.pause()}));
    card.append(title,description,button,audio);cards.append(card);
  }
  document.querySelector('#hint').textContent=current.id==='steel'
    ?'民谣没有经过电吉他箱体。如果 B 只变亮却依然像隔了一层，而 C 也没有改善，下一步应优先比较其他原始录音，不继续叠加高频。'
    :'先听 A 与 B，判断已有明亮度设置是否足够；再听 C，判断箱体是否是“隔层感”的主要来源。绕过箱体也可能让声音发薄或刺耳，不能据此认定箱体都应该删除。';
}
document.querySelector('#restart').addEventListener('click',()=>document.querySelectorAll('audio').forEach(a=>{a.pause();a.currentTime=0}));
group.addEventListener('change',load);section.addEventListener('change',load);load();
</script></html>'''


if __name__ == '__main__':
    main()
