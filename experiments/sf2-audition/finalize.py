"""Make a compact, level-matched listening page without touching the app."""
from pathlib import Path
import json
import math
import subprocess
import numpy as np
import imageio_ffmpeg

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'experiments' / '.runtime' / 'sf2-audition'
RATE = 48000
VERSIONS = [('sf2', 'A', '你的 SF2 · 中等拨弦', '保留音源自己的力度分配与收尾，没有额外叠加音箱或空间效果。'),
            ('sf2-bright', 'B', '你的 SF2 · 较强拨弦', '提高触弦力度，试听较强拨弦录音层；没有额外提亮 EQ。'),
            ('current', 'C', '当前应用 · 清音对照', '当前直录音源与清音音箱；增益55、明亮度50，关闭额外延迟与混响。')]


def level(audio):
    values = np.array([np.mean(audio[start:start + 4800] ** 2) for start in range(0, len(audio), 4800)])
    selected = values[values > max(float(values.max()) * .01, 1e-12)]
    return float(np.sqrt(selected.mean()))


def encode(path, audio, ffmpeg):
    if not np.isfinite(audio).all() or np.max(np.abs(audio)) >= .99:
        raise RuntimeError('Invalid or clipping output: ' + path.name)
    subprocess.run([ffmpeg, '-v', 'error', '-y', '-f', 'f32le', '-ar', str(RATE), '-ac', '2',
                    '-i', 'pipe:0', '-c:a', 'pcm_s24le', str(path.with_suffix('.wav'))],
                   input=audio.astype('<f4').tobytes(), check=True)
    subprocess.run([ffmpeg, '-v', 'error', '-y', '-i', str(path.with_suffix('.wav')), '-c:a', 'libmp3lame',
                    '-b:a', '256k', str(path.with_suffix('.mp3'))], check=True)


def main():
    performance = json.loads((OUT / 'performance.json').read_text(encoding='utf-8'))
    source = json.loads((OUT / 'source.json').read_text(encoding='utf-8'))
    ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
    clips, joined, stats = {}, {}, {}
    for name, *_ in VERSIONS:
        clips[name] = []
        for section in performance['sections']:
            audio = np.fromfile(OUT / f'{name}-{section["id"]}.raw.f32', dtype='<f4').reshape(-1, 2)
            if len(audio) != section['frames'] or not np.isfinite(audio).all() or not np.any(audio):
                raise RuntimeError('Invalid render: ' + name + '/' + section['id'])
            tail_rms = float(np.sqrt(np.mean(audio[-12000:] ** 2)))
            if tail_rms > 1e-5:
                raise RuntimeError('An audible ending was truncated: ' + name + '/' + section['id'])
            audio[-14400:] *= np.linspace(1, 0, 14400, dtype=np.float32)[:, None]
            clips[name].append(audio)
        gap = np.zeros((16800, 2), dtype=np.float32)
        joined[name] = np.concatenate([part for clip in clips[name] for part in (clip, gap)][:-1])
        stats[name] = {'rms': level(joined[name]), 'peak': float(np.max(np.abs(joined[name])))}
    target = min(.075, *(stat['rms'] / stat['peak'] * .82 for stat in stats.values()))
    for name, *_ in VERSIONS:
        gain = target / stats[name]['rms']
        stats[name]['gainDb'] = 20 * math.log10(gain)
        stats[name]['matchedRms'] = level(joined[name] * gain)
        stats[name]['outputPeak'] = float(np.max(np.abs(joined[name] * gain)))
        for section, audio in zip(performance['sections'], clips[name]):
            encode(OUT / f'{name}-{section["id"]}', audio * gain, ffmpeg)
        encode(OUT / f'{name}-full', joined[name] * gain, ffmpeg)
    spread = max(stat['matchedRms'] for stat in stats.values()) / min(stat['matchedRms'] for stat in stats.values())
    if abs(20 * math.log10(spread)) > .01:
        raise RuntimeError('Versions were not level matched')
    data = {'versions': [{'id': name, 'letter': letter, 'title': title, 'detail': detail} for name, letter, title, detail in VERSIONS],
            'sections': [{'id': 'full', 'title': '完整试听 · 约一分钟'}] +
                        [{'id': item['id'], 'title': item['title']} for item in performance['sections']],
            'source': source['filename'], 'sourceBytes': source['bytes'], 'levels': stats}
    (OUT / 'listening.json').write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding='utf-8')
    page = r'''<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>TabLens · SF2 电吉他试听</title><style>
*{box-sizing:border-box}body{margin:0;background:#f3f4f4;color:#24282c;font:16px/1.65 "Segoe UI","Microsoft YaHei UI",sans-serif}
main{max-width:1080px;padding:48px 28px;margin:auto}h1{font-size:28px;margin:0 0 8px}p{color:#596269;margin:8px 0 24px}.choices{display:grid;grid-template-columns:repeat(3,1fr);gap:14px}
button{border:1px solid #d1d6d8;background:white;color:inherit;text-align:left;padding:20px;border-radius:8px;cursor:pointer;font:inherit}button.active{border:2px solid #287457;background:#f2faf5;padding:19px}
.letter{font-size:24px;font-weight:700;display:block;color:#287457}button strong{display:block;margin:6px 0}button small{display:block;color:#657076;font-size:13px;min-height:64px}
.player{background:white;border:1px solid #d8dddf;border-radius:8px;padding:24px;margin-top:24px}select{font:inherit;padding:7px 12px;margin-left:8px;max-width:100%}audio{width:100%;margin-top:18px}.links{display:flex;gap:18px;font-size:14px;margin-top:10px}a{color:#236e50}.status{font-size:14px;margin:14px 0 0}.notes{font-size:13px;margin-top:22px}.notes p{margin:4px 0}label{font-size:14px}@media(max-width:700px){main{padding:24px 16px}.choices{grid-template-columns:1fr}button small{min-height:0}}
</style><main><h1>SF2 电吉他试听</h1><p>先听 A、B，再与 C 对照。切换音色会保留播放进度；整体音量已匹配，便于比较音色。</p>
<div class="choices" id="choices"></div><section class="player"><label>试听内容<select id="section"></select></label><div class="status" id="status"></div><audio id="audio" controls preload="metadata"></audio><div class="links"><a id="wav" download>下载当前 WAV</a><a id="mp3" download>下载当前 MP3</a></div></section>
<div class="notes"><p>四段内容：低中高音与延音 → 分解和弦 → 连续上下扫 → 独奏、滑弦、推弦与揉弦。</p><p>你的 SF2 属于此前试听过的 FSBS Clean 同版本；本次直接按 SoundFont 自带设置播放。引擎额外混响、合唱均关闭，录音本身的效果保留。B 通过触弦力度进入较强拨弦区域，各音高实际层次以原音源为准。</p><p>三版共用演奏位置与节奏，每版只做一次整套响度调整；未逐音拉平、未降噪或压缩。SF2 的原生力度响应、收尾包络与当前播放器不同。本次不更改应用。</p></div></main>
<script>
const data=DATA, choices=document.querySelector('#choices'),select=document.querySelector('#section'),audio=document.querySelector('#audio');let current='sf2';
for(const section of data.sections){const option=document.createElement('option');option.value=section.id;option.textContent=section.title;select.append(option)}
for(const version of data.versions){const button=document.createElement('button');button.dataset.version=version.id;button.innerHTML=`<span class="letter">${version.letter}</span><strong>${version.title}</strong><small>${version.detail}</small>`;button.onclick=()=>load(version.id,true);choices.append(button)}
function load(id,preserve){const position=preserve?audio.currentTime:0,playing=!audio.paused;audio.pause();current=id;audio.src=id+'-'+select.value+'.mp3';audio.onloadedmetadata=()=>{audio.currentTime=Math.min(position,Math.max(0,audio.duration-.05));if(playing)audio.play().catch(()=>{})};document.querySelectorAll('[data-version]').forEach(button=>button.classList.toggle('active',button.dataset.version===id));document.querySelector('#status').textContent=data.versions.find(v=>v.id===id).title;for(const type of ['wav','mp3'])document.querySelector('#'+type).href=id+'-'+select.value+'.'+type}
select.onchange=()=>load(current,false);load(current,false);
</script></html>'''
    (OUT / '试听.html').write_text(page.replace('DATA', json.dumps(data, ensure_ascii=False)), encoding='utf-8')
    print(json.dumps(stats, indent=2))
    print('Audition page:', OUT / '试听.html')


if __name__ == '__main__':
    main()
