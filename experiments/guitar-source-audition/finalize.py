"""Level-match complete takes and create a standalone eight-way listening page."""
import json
import math
from pathlib import Path
import subprocess

import imageio_ffmpeg
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'experiments' / '.runtime' / 'guitar-source-audition'
RATE = 48000


def level(audio):
    energies = np.array([np.mean(audio[start:start + 4800] ** 2)
                         for start in range(0, len(audio), 4800)])
    gate = max(float(energies.max()) * .01, 1e-12)
    return float(np.sqrt(energies[energies > gate].mean()))


def encode(stem, audio, ffmpeg):
    if not np.isfinite(audio).all() or np.max(np.abs(audio)) >= .99:
        raise RuntimeError('Nonfinite or clipping output: ' + stem.name)
    subprocess.run([ffmpeg, '-v', 'error', '-y', '-f', 'f32le', '-ar', str(RATE), '-ac', '2',
                    '-i', 'pipe:0', '-c:a', 'pcm_s24le', str(stem.with_suffix('.wav'))],
                   input=audio.astype('<f4').tobytes(), check=True)
    subprocess.run([ffmpeg, '-v', 'error', '-y', '-i', str(stem.with_suffix('.wav')),
                    '-c:a', 'libmp3lame', '-b:a', '256k', str(stem.with_suffix('.mp3'))], check=True)


def main():
    manifest = json.loads((OUT / 'sources.json').read_text(encoding='utf-8'))
    sections, versions = manifest['sections'], manifest['versions']
    clips, full, metrics = {}, {}, {}
    for variant in versions:
        key = variant['id']
        clips[key] = []
        for section in sections:
            audio = np.fromfile(OUT / f'{key}-{section["id"]}.raw.f32', dtype='<f4').reshape(-1, 2)
            if len(audio) != section['frames'] or not np.isfinite(audio).all() or not np.any(audio):
                raise RuntimeError('Invalid render: ' + key + '/' + section['id'])
            tail = float(np.sqrt(np.mean(audio[-12000:] ** 2)))
            if tail > 1e-5:
                raise RuntimeError(f'Audible tail would be truncated: {key}/{section["id"]}: {tail}')
            audio[-14400:] *= np.linspace(1, 0, 14400, dtype=np.float32)[:, None]
            clips[key].append(audio)
        gap = np.zeros((16800, 2), dtype=np.float32)
        full[key] = np.concatenate([item for clip in clips[key] for item in (clip, gap)][:-1])
        metrics[key] = dict(rms=level(full[key]), peak=float(np.max(np.abs(full[key]))))
    target = min(.075, *(item['rms'] / item['peak'] * .82 for item in metrics.values()))
    ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
    for variant in versions:
        key = variant['id']
        gain = target / metrics[key]['rms']
        metrics[key].update(gainDb=20 * math.log10(gain), matchedRms=level(full[key] * gain),
                            outputPeak=float(np.max(np.abs(full[key] * gain))))
        for section, audio in zip(sections, clips[key]):
            encode(OUT / f'{key}-{section["id"]}', audio * gain, ffmpeg)
        encode(OUT / f'{key}-full', full[key] * gain, ffmpeg)
        print('Encoded', key, 'peak', round(metrics[key]['outputPeak'], 4), flush=True)
    spread = max(v['matchedRms'] for v in metrics.values()) / min(v['matchedRms'] for v in metrics.values())
    if abs(20 * math.log10(spread)) > .01:
        raise RuntimeError('Level matching failed')
    data = dict(versions=[{field: variant[field] for field in ['id', 'letter', 'title', 'group', 'detail']}
                          for variant in versions],
                sections=[dict(id='full', title='完整试听 · 约54秒')] +
                         [dict(id=section['id'], title=section['title']) for section in sections],
                levels=metrics)
    (OUT / 'listening.json').write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding='utf-8')
    page = r'''<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>TabLens · 新电吉他音源试听</title><style>
*{box-sizing:border-box}body{margin:0;background:#f1f3f4;color:#252b30;font:15px/1.6 "Segoe UI","Microsoft YaHei UI",sans-serif}
main{max-width:1160px;margin:auto;padding:30px 28px 48px}h1{font-size:26px;letter-spacing:.02em;margin:0 0 5px}.intro{color:#59636b;margin:0 0 18px}
.player{position:sticky;top:0;z-index:2;background:#fff;border:1px solid #cdd5da;padding:16px 20px;box-shadow:0 4px 12px #00000008}.player-head{display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap}#status{font-weight:600;color:#24684f;font-size:17px}select{font:inherit;padding:4px 7px;max-width:100%;margin-left:6px;border:1px solid #bdc8ce;background:#fff;color:inherit}audio{display:block;width:100%;height:42px;margin-top:12px}.player-foot{display:flex;justify-content:space-between;gap:12px;flex-wrap:wrap;font-size:12px;color:#66727b}.links{display:flex;gap:16px}a{color:#28664f;text-decoration:none}a:hover{text-decoration:underline}
h2{font-size:14px;color:#606b73;margin:22px 0 9px;font-weight:600}.choices{display:grid;gap:10px;grid-template-columns:repeat(3,minmax(0,1fr))}.choices.fonts{grid-template-columns:repeat(5,minmax(0,1fr))}
button{background:#fff;color:inherit;border:1px solid #cfd6da;padding:15px 16px;text-align:left;font:inherit;cursor:pointer;min-width:0}button:hover{border-color:#719883;background:#fcfefc}button.active{border:2px solid #287455;padding:14px 15px;background:#f1f8f4}button:focus-visible,select:focus-visible{outline:2px solid #257b59;outline-offset:3px}.letter{font-size:22px;font-weight:650;display:block;color:#287455;line-height:1.2}strong{display:block;margin:7px 0 5px;font-size:15px}small{display:block;color:#68737b;font-size:12px;line-height:1.65}.notes{font-size:13px;color:#626e76;margin-top:20px}.notes p{margin:6px 0}.error{color:#a52626;min-height:20px;margin:0}
@media(max-width:950px){.choices.fonts{grid-template-columns:repeat(3,minmax(0,1fr))}}@media(max-width:650px){main{padding:20px 14px}.choices,.choices.fonts{grid-template-columns:1fr}.player{padding:12px}.player-head{align-items:flex-start}.player-head label{font-size:13px}}
</style></head><body><main><h1>新电吉他音源试听</h1><p class="intro">A 是你喜欢的中等拨弦。B–C 来自 Black & Green；D–H 来自 FlameStudios。点击切换，播放进度保持不变。</p>
<section class="player" aria-label="试听播放器"><div class="player-head"><div id="status" aria-live="polite"></div><label>试听片段<select id="section"></select></label></div><audio id="audio" controls preload="metadata"></audio><div class="player-foot"><span>同一段演奏 · 整体音量已匹配 · 可按 A–H 切换</span><div class="links"><a id="wav" download>下载 WAV</a><a id="mp3" download>下载 MP3</a></div></div><p id="error" class="error" role="alert"></p></section>
<h2>参照与 Black & Green</h2><div id="main-choices" class="choices"></div><h2>FlameStudios · 不同琴型与拾音器</h2><div id="font-choices" class="choices fonts"></div>
<div class="notes"><p>完整试听依次包含：单音与延音 → 分解和弦 → 连续上下扫 → 独奏、滑弦、推弦与揉弦。想快速比较可以先选“独奏与揉弦”。</p><p>新音源均未额外添加音箱、失真、混响或合唱。A 的录音本身已有作者的清音处理，其余音源可能听起来更干；这轮先比较音色本身。所有版本只统一整体响度，保留音符之间的轻重。</p><p>Black & Green 通过 sfizz 读取原始 SFZ，保留力度分区、轮换与松弦录音；其专用 Sforzando 界面没有参与本次试听。FlameStudios 使用包内可直接读取的 SF3 Standard 预设。原始文件与应用均未修改。</p></div></main>
<script>
const data=DATA, select=document.querySelector('#section'), audio=document.querySelector('#audio'),error=document.querySelector('#error');let current='reference',generation=0;
for(const section of data.sections){const option=document.createElement('option');option.value=section.id;option.textContent=section.title;select.append(option)}
for(const version of data.versions){const button=document.createElement('button');button.dataset.version=version.id;button.setAttribute('aria-pressed','false');button.innerHTML=`<span class="letter">${version.letter}</span><strong>${version.title}</strong><small>${version.detail}</small>`;button.onclick=()=>load(version.id,true);document.querySelector(version.group==='FlameStudios'?'#font-choices':'#main-choices').append(button)}
function load(id,preserve){const token=++generation,position=preserve?audio.currentTime:0,playing=!audio.paused;audio.pause();current=id;error.textContent='';audio.onloadedmetadata=()=>{if(token!==generation)return;audio.currentTime=Math.min(position,Math.max(0,audio.duration-.05));if(playing)audio.play().catch(e=>error.textContent='请点击播放继续试听。')};audio.src=id+'-'+select.value+'.mp3';document.querySelectorAll('[data-version]').forEach(button=>{const active=button.dataset.version===id;button.classList.toggle('active',active);button.setAttribute('aria-pressed',String(active))});const variant=data.versions.find(v=>v.id===id);document.querySelector('#status').textContent=variant.letter+' · '+variant.title;for(const type of ['wav','mp3'])document.querySelector('#'+type).href=id+'-'+select.value+'.'+type}
audio.onerror=()=>error.textContent='音频未能加载，请检查文件是否完整。';select.onchange=()=>load(current,false);document.addEventListener('keydown',event=>{if(event.ctrlKey||event.metaKey||event.altKey||event.target.closest('input,select,textarea'))return;const variant=data.versions.find(v=>v.letter===event.key.toUpperCase());if(variant){event.preventDefault();load(variant.id,true)}});load(current,false);
</script></body></html>'''
    (OUT / '试听.html').write_text(page.replace('DATA', json.dumps(data, ensure_ascii=False)), encoding='utf-8')
    print('Audition page:', OUT / '试听.html')


if __name__ == '__main__':
    main()
