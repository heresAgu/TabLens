"""Export the independent solo comparison with whole-version level matching."""
import importlib.util
import json
import math
from pathlib import Path
import wave

import numpy as np


ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'experiments/.runtime/electric-effects/solo'
RATE = 44100
spec = importlib.util.spec_from_file_location('clarity_meter', ROOT / 'experiments/guitar-banks/clarity.py')
meter = importlib.util.module_from_spec(spec)
spec.loader.exec_module(meter)


def write(path, audio):
    assert np.isfinite(audio).all() and 0 < np.max(np.abs(audio)) < .999
    with wave.open(str(path), 'wb') as target:
        target.setparams((2, 2, RATE, 0, 'NONE', 'not compressed'))
        target.writeframes(np.round(audio * 32767).astype('<i2').tobytes())


def pitch_at(samples, at, expected=440):
    start = round(at * RATE)
    length = round(.08 * RATE)
    low, high = round(RATE / expected / 1.06), round(RATE / expected / .94)
    frame = samples[start:start + length + high].mean(axis=1).astype('float64')
    frame -= frame.mean()
    reference = frame[:length]
    scores = []
    for lag in range(low, high + 1):
        delayed = frame[lag:lag + length]
        scores.append(np.dot(reference, delayed) / max(1e-20, np.linalg.norm(reference) * np.linalg.norm(delayed)))
    index = int(np.argmax(scores))
    assert 0 < index < len(scores) - 1 and scores[index] > .5
    a, b, c = scores[index - 1:index + 2]
    lag = low + index + .5 * (a - c) / (a - 2 * b + c)
    return RATE / lag


def main():
    data = json.loads((OUT / 'render-metrics.json').read_text(encoding='utf8'))
    renders, stats = {}, {}
    gap = np.zeros((round(.45 * RATE), 2))
    for version in data['versions']:
        clips = []
        for section in data['sections']:
            audio = np.fromfile(OUT / f'{version["id"]}-{section["id"]}.raw.f32', dtype='<f4').reshape(-1, 2).astype('float64')
            assert np.isfinite(audio).all() and np.max(np.abs(audio)) > 1e-5
            # Rendered through full sample decay plus 2.5 s of effect ring-out.
            tail = audio[-round(.15 * RATE):]
            tail_db = 10 * math.log10(max(1e-24, float(np.mean(tail ** 2))))
            assert tail_db < -75, f'{version["id"]}/{section["id"]} export would truncate an audible ending ({tail_db:.1f} dBFS)'
            audio[-round(.05 * RATE):] *= np.linspace(1, 0, round(.05 * RATE))[:, None]
            clips.append(audio)
        full = np.concatenate([part for clip in clips for part in (clip, gap)][:-1])
        renders[version['id']] = (clips, full)
        stats[version['id']] = {'level': meter.level(full), 'peak': float(np.max(np.abs(full)))}
    target = min(-23, *(info['level'] + 20 * math.log10(.88 / info['peak']) for info in stats.values()))
    levels = []
    for version in data['versions']:
        clips, full = renders[version['id']]
        gain = 10 ** ((target - stats[version['id']]['level']) / 20)
        for section, audio in zip(data['sections'], clips):
            write(OUT / f'{version["id"]}-{section["id"]}.wav', audio * gain)
        write(OUT / f'{version["id"]}-full.wav', full * gain)
        measured = meter.level(full * gain)
        assert abs(measured - target) < .03
        levels.append({'id': version['id'], 'gain_db': round(20 * math.log10(gain), 3),
                       'level': round(measured, 3), 'peak': round(float(np.max(np.abs(full * gain))), 4)})

    steady = np.fromfile(OUT / 'held-steady-di.raw.f32', dtype='<f4').reshape(-1, 2)
    vibrato = np.fromfile(OUT / 'held-vibrato-di.raw.f32', dtype='<f4').reshape(-1, 2)
    pitch_trace = []
    for time in np.arange(.72, 1.92, .025):
        a, b = pitch_at(steady, time), pitch_at(vibrato, time)
        pitch_trace.append({'time': round(float(time), 3), 'delta_cents': round(1200 * math.log2(b / a), 2)})
    pitch_span = max(item['delta_cents'] for item in pitch_trace) - min(item['delta_cents'] for item in pitch_trace)
    assert 25 < pitch_span < 85, 'The actual decoded vibrato must produce a bounded, audible pitch variation'
    assert all(item['earlyDifference'] < 1e-6 and item['dryDifference'] < 1e-6 for item in data['metrics'])
    assert next(item['baselineDifference'] for item in data['metrics'] if item['section'] == 'held') < 1e-5
    ref = data.get('reference')
    if ref:
        audio = np.fromfile(OUT / 'reference-tail.raw.f32', dtype='<f4').reshape(-1, 2).astype('float64')
        gain = min(10 ** ((target - meter.level(audio)) / 20), .88 / float(np.max(np.abs(audio))))
        fade = round(.015 * RATE)
        audio[:fade] *= np.linspace(0, 1, fade)[:, None]
        audio[-fade:] *= np.linspace(1, 0, fade)[:, None]
        write(OUT / 'reference-tail.wav', audio * gain)
    view = {key: data[key] for key in ('versions', 'sections', 'metrics', 'reference')}
    (OUT / '试听.html').write_text(PAGE.replace('__DATA__', json.dumps(view, ensure_ascii=False)), encoding='utf8')
    (OUT / 'audition-metrics.json').write_text(json.dumps({'method': 'One gain per full version, K-like gated stereo level',
        'levels': levels, 'pitch_span_cents': pitch_span, 'pitch_trace': pitch_trace}, ensure_ascii=False, indent=2), encoding='utf8')
    for item in levels:
        print(item)
    print(f'PASS: actual vibrato spans {pitch_span:.1f} cents; A matches production; dry path intact; endings below -75 dBFS; no clipping.')


PAGE = '''<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>TabLens · Solo 分层试听</title>
<style>
:root{color-scheme:dark;font-family:"Segoe UI","Microsoft YaHei UI",sans-serif;background:#202020;color:#e3e3e3}
*{box-sizing:border-box}body{max-width:1100px;margin:30px auto;padding:0 24px;line-height:1.7;font-size:15px}
h1{font-size:25px;font-weight:600;margin-bottom:6px}p{color:#bfbfbf}small{font-size:13px;color:#aaa}
select,button{font:inherit;color:inherit;background:#303030;border:1px solid #555;border-radius:4px;padding:7px 12px}
button{cursor:pointer}button:hover{background:#414141}button:focus-visible,select:focus-visible{outline:2px solid #8eb5e2;outline-offset:3px}
.tools{display:flex;flex-wrap:wrap;align-items:center;gap:12px;margin:22px 0}.cards{display:grid;grid-template-columns:1fr 1fr;gap:14px}
section{padding:18px;border:1px solid #484848;background:#292929}h2{font-size:18px;font-weight:600;margin:0}section p{font-size:14px;min-height:48px;margin:10px 0}
audio{width:100%;margin-top:12px}.note{font-size:14px;border-top:1px solid #454545;padding-top:16px}details{margin:20px 0;background:#282828;padding:14px 18px}summary{cursor:pointer}
@media(max-width:700px){.cards{grid-template-columns:1fr}select{max-width:100%}}
</style>
<h1>Solo：音色、揉弦、空间分别带来什么</h1>
<p>先比较 A／B，再听 B／C，最后比较 C／D。主应用音色未修改。</p>
<small>同一原创短句、音源、弦品、起音、节奏和止音规则；整体近似响度已匹配。未转录参考歌曲，也不宣称复刻原曲设备。</small>
<div class="tools"><label for="section">内容</label><select id="section"></select><button id="restart">全部回到开头</button><button id="jump">跳到第一处揉弦前</button></div>
<div class="cards" id="cards"></div>
<p class="note">短音和曲中的休止仍按谱止音，最后一个音自然衰减。C 只给指定长音加音高起伏；D 的回声／混响允许轻微延续到休止，但不延长直接音的时值。四版保留到完整尾音消退后再结束文件。</p>
<details id="reference" hidden><summary>参考：你提供的《挪威的森林》末尾片段</summary><p id="reference-info"></p><audio id="reference-audio" controls preload="metadata"></audio><small>参考是包含伴奏的完整混音；A–D 为独奏音轨。片段仅保存在本机实验目录。</small></details>
<script>
const data=__DATA__,selector=document.querySelector('#section'),cards=document.querySelector('#cards');
for(const section of [...data.sections,{id:'full',title:'完整 · 短句＋单颗长音＋短音止音'}])selector.append(new Option(section.title,section.id));
function load(){
  document.querySelectorAll('audio').forEach(a=>a.pause());cards.replaceChildren();
  for(const version of data.versions){
    const card=document.createElement('section'),title=document.createElement('h2'),description=document.createElement('p'),button=document.createElement('button'),audio=document.createElement('audio');
    title.textContent=version.id+' · '+version.title;description.textContent=version.description;
    button.textContent='播放 '+version.id;button.dataset.play=version.id;audio.id='audio-'+version.id;
    audio.src=version.id+'-'+selector.value+'.wav';audio.controls=true;audio.preload='metadata';
    button.addEventListener('click',()=>audio.play().catch(()=>{}));card.append(title,description,button,audio);cards.append(card);
  }
  const info=data.metrics.find(item=>item.section===selector.value);
  document.querySelector('#jump').disabled=!info||info.firstVibrato===null;
}
document.addEventListener('play',event=>document.querySelectorAll('audio').forEach(other=>{if(other!==event.target)other.pause()}),true);
document.querySelector('#restart').addEventListener('click',()=>document.querySelectorAll('.cards audio').forEach(a=>{a.pause();a.currentTime=0}));
document.querySelector('#jump').addEventListener('click',()=>{
  const info=data.metrics.find(item=>item.section===selector.value);if(!info||info.firstVibrato===null)return;
  document.querySelectorAll('.cards audio').forEach(a=>{a.pause();a.currentTime=Math.max(0,info.lead+info.firstVibrato-.3)});
});
if(data.reference){
  document.querySelector('#reference').hidden=false;
  const time=value=>Math.floor(value/60)+':'+String(Math.floor(value%60)).padStart(2,'0');
  document.querySelector('#reference-info').textContent=time(data.reference.start)+' 至 '+time(data.reference.total)+'（包含原录音淡出）。';
  document.querySelector('#reference-audio').src='reference-tail.wav';
}
selector.addEventListener('change',load);load();
</script></html>'''


if __name__ == '__main__':
    main()
