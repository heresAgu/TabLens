"""Level-match tone treatments while preserving the space switch's dry gain."""
from pathlib import Path
import json
import math

import numpy as np

from finalize import meter, write, RATE

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'experiments/.runtime/nam-amps/refined'


def bands(audio):
    mono = audio.mean(axis=1)
    size = 4096
    frames = np.lib.stride_tricks.sliding_window_view(mono, size)[::2048]
    power = np.mean(np.abs(np.fft.rfft(frames * np.hanning(size), axis=1)) ** 2, axis=0)
    frequency = np.fft.rfftfreq(size, 1 / RATE)
    def energy(low, high):
        return float(np.sum(power[(frequency >= low) & (frequency < high)]))
    body = energy(900, 2000)
    return {'upperMidToBodyDb': 10 * math.log10(max(1e-24, energy(2200, 4500) / body)),
            'highToBodyDb': 10 * math.log10(max(1e-24, energy(4500, 8000) / body))}


def main():
    data = json.loads((OUT / 'render-metrics.json').read_text(encoding='utf8'))
    assert data['rate'] == RATE
    keys = [f'{model["id"]}-{t["id"]}' for model in data['models'] for t in data['treatments']] + ['ref-A', 'ref-B']
    gap = np.zeros((round(.4 * RATE), 2))
    versions, stats = {}, {}
    for key in keys:
        clips = {}
        for mode in ['dry', 'space']:
            clips[mode] = []
            for section, record in zip(data['sections'], data['records']):
                assert section['id'] == record['section']
                clip = np.fromfile(OUT / f'{key}-{mode}-{section["id"]}.raw.f32', dtype='<f4').reshape(-1, 2).astype('float64')
                assert len(clip) == record['length'] and np.isfinite(clip).all()
                clips[mode].append(clip)
        dry_full = np.concatenate([part for clip in clips['dry'] for part in (clip, gap)][:-1])
        stats[key] = {'dryLevel': meter.level(dry_full), 'peak': max(float(np.max(np.abs(clip))) for mode in clips.values() for clip in mode)}
        versions[key] = clips
    target = min(-23, *(s['dryLevel'] + 20 * math.log10(.88 / s['peak']) for s in stats.values()))
    levels, profiles = [], {}
    for key, clips in versions.items():
        gain = 10 ** ((target - stats[key]['dryLevel']) / 20)
        for mode in ['dry', 'space']:
            for section, clip in zip(data['sections'], clips[mode]):
                audio = clip * gain
                tail_db = 10 * math.log10(max(1e-24, float(np.mean(audio[-round(.15 * RATE):] ** 2))))
                assert tail_db < -75, f'{key}/{mode}/{section["id"]}: audible truncation {tail_db:.1f}'
                # Identical last 50 ms fade on already inaudible output only.
                audio[-round(.05 * RATE):] *= np.linspace(1, 0, round(.05 * RATE))[:, None]
                write(OUT / f'{key}-{mode}-{section["id"]}.wav', audio)
        complete = {mode: np.concatenate([part for clip in clips[mode] for part in (clip * gain, gap)][:-1]) for mode in clips}
        dry_level, wet_level = (meter.level(complete[mode]) for mode in ['dry', 'space'])
        assert abs(dry_level - target) < .04
        assert abs(wet_level - dry_level) < 1.5, f'Space overwhelms direct sound: {key}'
        levels.append({'key': key, 'gainDb': round(20 * math.log10(gain), 3), 'dryLevel': round(dry_level, 3),
                       'spaceLevel': round(wet_level, 3), 'peak': round(stats[key]['peak'] * gain, 4)})
        profiles[key] = bands(clips['dry'][0])
    for model in data['models']:
        old, new = (profiles[model['id'] + '-' + name] for name in ['original', 'rounded'])
        assert new['upperMidToBodyDb'] < old['upperMidToBodyDb'] - 2
        assert new['highToBodyDb'] < old['highToBodyDb'] - 4
    (OUT / 'audition-metrics.json').write_text(json.dumps({'target': target,
        'method': 'One dry-derived gain per model+treatment, applied unchanged to all sections and both dry/space versions.',
        'levels': levels, 'spectralProfiles': profiles}, ensure_ascii=False, indent=2), encoding='utf8')
    page_data = {key: data[key] for key in ['models', 'treatments', 'sections']}
    (OUT / '试听.html').write_text(PAGE.replace('__DATA__', json.dumps(page_data, ensure_ascii=False)), encoding='utf8')
    for model in data['models']:
        old, new = (profiles[model['id'] + '-' + name] for name in ['original', 'rounded'])
        print(model['id'], 'upper-mid/body change', round(new['upperMidToBodyDb'] - old['upperMidToBodyDb'], 2),
              'high/body change', round(new['highToBodyDb'] - old['highToBodyDb'], 2))
    print('PASS: 84 WAV files; matched dry levels; identical dry gain with space; reduced relative high bands; full endings; no clipping.')


PAGE = '''<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>TabLens · 收尖与空间对比</title>
<style>
:root{color-scheme:dark;font-family:"Segoe UI","Microsoft YaHei UI",sans-serif;background:#202020;color:#e5e5e5}
*{box-sizing:border-box}body{max-width:1140px;margin:30px auto;padding:0 24px;line-height:1.65;font-size:15px}
h1{font-size:25px;font-weight:600;margin:0 0 8px}p,small{color:#bfbfbf}small{font-size:13px}
.toolbar{display:flex;gap:16px;flex-wrap:wrap;align-items:center;margin:20px 0 12px}label{display:flex;align-items:center;gap:8px}
button,select{font:inherit;color:inherit;background:#303030;border:1px solid #505050;border-radius:3px;padding:7px 12px}
button{cursor:pointer}button:hover{background:#454545}button:focus-visible,select:focus-visible{outline:2px solid #96badd;outline-offset:3px}
.cards{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin:16px 0}article{background:#292929;border:1px solid #454545;padding:16px 18px}
article.playing{border-color:#98b8d4}h2{font-size:17px;font-weight:600;margin:0}article p{font-size:13px;margin:7px 0 14px}
audio{display:block;width:100%;height:38px;margin-top:12px}.refs{display:grid;grid-template-columns:1fr 1fr;gap:12px}
details{border-top:1px solid #414141;margin:16px 0;padding-top:12px}summary{cursor:pointer}#status{color:#bcd0e1}
@media(max-width:750px){.cards,.refs{grid-template-columns:1fr}}
</style>
<h1>先解决尖锐，再比较空间感</h1>
<p>先听 D 的 1 → 2 → 3；再勾选“少量回音／混响”，比较同一版本。4 仅更换箱体，供进一步比较。<br>不额外加揉弦；演奏、节奏和尾音保持一致，主应用未修改。</p>
<div class="toolbar"><label>音箱<select id="model"></select></label><label>内容<select id="section"></select></label>
<label><input type="checkbox" id="space">少量回音／混响</label></div>
<div class="toolbar"><label><input type="checkbox" id="continue" checked>切换时接着听</label>
<label>音量<input id="volume" type="range" min="0" max="100" value="80" aria-label="试听总音量"><output id="volume-value">80%</output></label>
<button id="reset">全部回到开头</button><small id="status">空间效果：关闭</small></div>
<div id="cards" class="cards"></div>
<details id="references"><summary>保留参考：A 原版轻过载 / B JVM 清音</summary><div class="refs" id="refs"></div></details>
<details><summary>这次改了什么</summary><p>2：在原模型之后加入温和的均衡与高频削减，目标是减轻尖锐感。3：在 2 的基础上把进入音箱的电平降低 6 dB，随后补偿整体输出；不只把声音调小。4：保留 2 的均衡，换成另一份实测 4×12 箱体响应，不预设哪一款更好。</p>
<p>空间开关为并行的少量回音和短混响，直接声增益保持一致；开启后整体响度可能略升。空间效果不能代替基础音色的调整，也不是实际音箱旋钮的精确建模。1 与上一轮原始音频逐样本核对；A、B 不收尖，仍可独立作为参考。</p></details>
<script>
const data=__DATA__,model=document.querySelector('#model'),section=document.querySelector('#section'),space=document.querySelector('#space'),volume=document.querySelector('#volume');
for(const item of data.models)model.append(new Option(item.id+' · '+item.title,item.id));model.value='D';
for(const item of data.sections)section.append(new Option(item.title,item.id));
const players=[];let last=null,revision=0;
function play(entry){
  if(document.querySelector('#continue').checked&&last&&last!==entry&&Number.isFinite(entry.audio.duration))entry.audio.currentTime=Math.min(last.audio.currentTime,entry.audio.duration-.01);
  entry.audio.play().catch(()=>{});
}
function create(container,key,title,description){
  const card=document.createElement('article'),heading=document.createElement('h2'),desc=document.createElement('p'),button=document.createElement('button'),audio=document.createElement('audio');
  heading.textContent=title;desc.textContent=description;audio.controls=true;audio.preload='metadata';audio.id='audio-'+key;
  button.dataset.play=key;button.textContent='播放';
  const entry={key,card,heading,audio};button.addEventListener('click',()=>play(entry));
  audio.addEventListener('play',()=>{players.forEach(other=>{if(other!==entry)other.audio.pause();other.card.classList.toggle('playing',other===entry)});last=entry});
  audio.addEventListener('pause',()=>card.classList.remove('playing'));
  card.append(heading,desc,button,audio);container.append(card);players.push(entry);return entry;
}
for(const item of data.treatments)create(document.querySelector('#cards'),item.id,item.number+' · '+item.title,item.description);
create(document.querySelector('#refs'),'ref-A','A · 现有轻过载','保留原版处理。');
create(document.querySelector('#refs'),'ref-B','B · JVM 清音','保留上一轮清音。');
function updateVolume(){players.forEach(p=>p.audio.volume=Number(volume.value)/100);document.querySelector('#volume-value').value=volume.value+'%'}
function load(keepTime=false){
  const currentRevision=++revision,position=keepTime&&last?last.audio.currentTime:0,active=keepTime&&last&&!last.audio.paused?last.key:null;
  for(const entry of players){
    entry.audio.pause();const prefix=entry.key.startsWith('ref-')?entry.key:model.value+'-'+entry.key;
    entry.audio.src=prefix+'-'+(space.checked?'space':'dry')+'-'+section.value+'.wav';
    entry.audio.onloadedmetadata=()=>{
      if(currentRevision!==revision)return;
      entry.audio.currentTime=Math.min(position,Math.max(0,entry.audio.duration-.01));
      if(active===entry.key)entry.audio.play().catch(()=>{});
    };
    entry.audio.load();
  }
  document.querySelector('#status').textContent='空间效果：'+(space.checked?'开启':'关闭');
}
model.addEventListener('change',()=>load(document.querySelector('#continue').checked));
section.addEventListener('change',()=>{last=null;load(false)});space.addEventListener('change',()=>load(true));
volume.addEventListener('input',updateVolume);document.querySelector('#reset').addEventListener('click',()=>{revision++;players.forEach(p=>{p.audio.pause();p.audio.currentTime=0});last=null});
updateVolume();load();
</script></html>'''


if __name__ == '__main__':
    main()
