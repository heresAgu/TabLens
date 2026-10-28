"""Export level-matched amp comparisons and a standalone local audition page."""
from pathlib import Path
import importlib.util
import json
import math
import wave

import numpy as np

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'experiments/.runtime/nam-amps'
RATE = 48000
spec = importlib.util.spec_from_file_location('clarity_meter', ROOT / 'experiments/guitar-banks/clarity.py')
meter = importlib.util.module_from_spec(spec)
spec.loader.exec_module(meter)
meter.RATE = RATE
meter.weighting.RATE = RATE


def write(path, audio):
    assert np.isfinite(audio).all() and 0 < np.max(np.abs(audio)) < .999
    with wave.open(str(path), 'wb') as target:
        target.setparams((2, 2, RATE, 0, 'NONE', 'not compressed'))
        target.writeframes(np.round(audio * 32767).astype('<i2').tobytes())


def main():
    data = json.loads((OUT / 'render-metrics.json').read_text(encoding='utf8'))
    assert data['rate'] == RATE
    versions, stats = {}, {}
    gap = np.zeros((round(.4 * RATE), 2))
    for version in data['versions']:
        clips = []
        for section in data['sections']:
            clip = np.fromfile(OUT / f'{version["id"]}-{section["id"]}.raw.f32', dtype='<f4').reshape(-1, 2).astype('float64')
            assert len(clip) == section['length'] and np.isfinite(clip).all()
            tail_db = 10 * math.log10(max(1e-24, float(np.mean(clip[-round(.15 * RATE):] ** 2))))
            assert tail_db < -75, f'{version["id"]}/{section["id"]}: audible export tail {tail_db:.1f}'
            # A final fade only in already inaudible samples; no gate between notes.
            clip[-round(.05 * RATE):] *= np.linspace(1, 0, round(.05 * RATE))[:, None]
            clips.append(clip)
        full = np.concatenate([part for clip in clips for part in (clip, gap)][:-1])
        versions[version['id']] = (clips, full)
        stats[version['id']] = {'level': meter.level(full), 'peak': float(np.max(np.abs(full)))}
    target = min(-23, *(s['level'] + 20 * math.log10(.88 / s['peak']) for s in stats.values()))
    levels = []
    for identifier, (clips, full) in versions.items():
        gain = 10 ** ((target - stats[identifier]['level']) / 20)
        for section, clip in zip(data['sections'], clips):
            write(OUT / f'{identifier}-{section["id"]}.wav', clip * gain)
        write(OUT / f'{identifier}-full.wav', full * gain)
        level = meter.level(full * gain)
        assert abs(level - target) < .04
        levels.append({'id': identifier, 'gainDb': round(20 * math.log10(gain), 3),
                       'level': round(level, 3), 'peak': round(float(np.max(np.abs(full * gain))), 4)})
    # Check the new captures did not silently bypass NAM or all load the same model.
    differences = []
    for a in range(1, len(data['versions'])):
        for b in range(a + 1, len(data['versions'])):
            first, second = (versions[data['versions'][i]['id']][1] for i in (a, b))
            cosine = float(np.sum(first * second) / np.sqrt(np.sum(first ** 2) * np.sum(second ** 2)))
            assert abs(cosine) < .999, 'Two captures produced effectively identical output'
            differences.append({'a': data['versions'][a]['id'], 'b': data['versions'][b]['id'], 'correlation': round(cosine, 4)})
    (OUT / 'audition-metrics.json').write_text(json.dumps({'target': target,
        'method': 'K-like gated stereo comparison at 48 kHz, one fixed gain per whole amp version',
        'levels': levels, 'differences': differences}, ensure_ascii=False, indent=2), encoding='utf8')
    page_data = {key: data[key] for key in ('versions', 'sections')}
    (OUT / '试听.html').write_text(PAGE.replace('__DATA__', json.dumps(page_data, ensure_ascii=False)), encoding='utf8')
    for row in levels:
        print(row)
    print('PASS: 20 WAV files, matched whole-version levels, distinct model outputs, silent endings, no clipping.')


PAGE = '''<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>TabLens · 新音箱模型对比</title>
<style>
:root{color-scheme:dark;font-family:"Segoe UI","Microsoft YaHei UI",sans-serif;background:#202020;color:#e4e4e4}
*{box-sizing:border-box}body{max-width:1150px;margin:32px auto;padding:0 24px;line-height:1.65;font-size:15px}
h1{font-size:25px;font-weight:600;margin:0 0 10px}p,small{color:#bfbfbf}small{font-size:13px}
.toolbar{display:flex;align-items:center;gap:18px;flex-wrap:wrap;margin:22px 0}
label{display:flex;align-items:center;gap:8px}button,select{font:inherit;color:inherit;background:#303030;border:1px solid #505050;border-radius:3px;padding:7px 12px}
button{cursor:pointer}button:hover{background:#454545}button:focus-visible,select:focus-visible{outline:2px solid #96badd;outline-offset:3px}
.cards{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin-bottom:20px}
article{padding:18px;background:#292929;border:1px solid #454545}article.playing{border-color:#9bbbd9}
h2{font-size:17px;font-weight:600;margin:0}article p{font-size:13px;min-height:65px}audio{display:block;width:100%;margin-top:13px;height:38px}
details{border-top:1px solid #414141;padding-top:14px;color:#b7b7b7}summary{cursor:pointer}
@media(max-width:850px){.cards{grid-template-columns:1fr}article p{min-height:0}}
</style>
<h1>新音箱模型对比</h1>
<p>A 是现有轻过载，B—E 换成不同的 NAM 设备采集模型。相同演奏、相同箱体，未额外加入揉弦、回音或混响。<br>先比较 A、D、E 的独奏短句，再听 B、C。重点听音色的性格与质感，之后再选箱体和效果。</p>
<div class="toolbar"><label>内容<select id="section"></select></label>
<label><input type="checkbox" id="continue" checked>切换时接着听</label>
<label>音量<input id="volume" type="range" min="0" max="100" value="80" aria-label="试听总音量"><output id="volume-value">80%</output></label>
<button id="reset">全部回到开头</button></div>
<div class="cards" id="cards"></div>
<details><summary>这次实验说明</summary><p>四个模型来自社区标注的设备采集，均选择无箱体版本，随后接入与 A 相同的 British 4×12 箱体。设备和旋钮状态由采集者提供，未独立验证。它们代表固定设置，不等于一整台旋钮均可准确建模的音箱。</p>
<p>每个版本只使用一个整体音量补偿，保留内部轻重与衰减；没有逐音拉平或限制器。模型缺少输入电平标定，本轮使用相同输入电平，仍需后续调试。这里的字母仅对应本轮，不是上一轮揉弦实验。</p>
<p>独立实验，不改变应用音色。这能验证扩大音色范围的路线，不能证明复刻了《挪威的森林》或其他歌曲的录音音色；现有直录采样本身也仍有限制。</p></details>
<script>
const data=__DATA__,section=document.querySelector('#section'),cards=document.querySelector('#cards'),volume=document.querySelector('#volume');
for(const item of [...data.sections,{id:'full',title:'全部内容'}])section.append(new Option(item.title,item.id));
const players=[];let last=null;
function updateVolume(){for(const audio of players)audio.volume=Number(volume.value)/100;document.querySelector('#volume-value').value=volume.value+'%'}
for(const variant of data.versions){
  const card=document.createElement('article'),title=document.createElement('h2'),description=document.createElement('p'),button=document.createElement('button'),audio=document.createElement('audio');
  title.textContent=variant.id+' · '+variant.title;description.textContent=variant.description;
  audio.id='audio-'+variant.id;audio.controls=true;audio.preload='metadata';audio.src=variant.id+'-'+section.value+'.wav';
  button.textContent='播放 '+variant.id;button.dataset.play=variant.id;
  button.addEventListener('click',()=>{
    if(document.querySelector('#continue').checked&&last&&last!==audio&&Number.isFinite(audio.duration))audio.currentTime=Math.min(last.currentTime,audio.duration-.01);
    audio.play().catch(()=>{});
  });
  audio.addEventListener('play',()=>{
    for(const player of players)if(player!==audio)player.pause();
    last=audio;document.querySelectorAll('article').forEach(el=>el.classList.toggle('playing',el===card));
  });
  audio.addEventListener('pause',()=>card.classList.remove('playing'));
  players.push(audio);card.append(title,description,button,audio);cards.append(card);
}
volume.addEventListener('input',updateVolume);updateVolume();
document.querySelector('#reset').addEventListener('click',()=>{for(const audio of players){audio.pause();audio.currentTime=0}last=null});
section.addEventListener('change',()=>{players.forEach((audio,i)=>{audio.pause();audio.src=data.versions[i].id+'-'+section.value+'.wav';audio.load()});last=null});
</script></html>'''


if __name__ == '__main__':
    main()
