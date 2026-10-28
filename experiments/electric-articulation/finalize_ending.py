"""Compare a deliberate final-note exception with the two existing policies."""
import json
from pathlib import Path

import numpy as np

from finalize import RATE, OUT as BASE, db_rms, write_wav


OUT = BASE / 'ending'
VARIANTS = {'natural': ('A', '自然延音'), 'timed': ('B', '按时值止音'),
            'release': ('C', '中间止音，末音延续')}


def main():
    data = json.loads((OUT / 'render-metrics.json').read_text(encoding='utf-8'))
    clips = {}
    for info in data['metrics']:
        key = (info['variant'], info['section'])
        clip = np.fromfile(OUT / f'{key[0]}-{key[1]}.raw.f32', dtype='<f4').reshape(-1, 2)
        assert np.isfinite(clip).all() and np.max(np.abs(clip)) > 1e-4
        clips[key] = clip
    peak = max(float(np.max(np.abs(clip))) for clip in clips.values())
    gain = min(1, .88 / peak)
    for key, raw in clips.items():
        clip = raw * gain
        # The entire recorded ending and cabinet tail have already elapsed.
        assert db_rms(clip[-round(.25 * RATE):]) < -80, 'Export must end after the recorded tail, not cut it off.'
        clips[key] = clip
        write_wav(OUT / f'{VARIANTS[key[0]][0]}-{key[0]}-{key[1]}.wav', clip)

    checks = []
    for info in data['metrics']:
        if info['variant'] != 'release':
            continue
        base = clips[('timed', info['section'])]
        released = clips[('release', info['section'])]
        # Except for a subaudible DSP residual, C must equal B until the written
        # final note would have stopped. No extra pick, gain change or new tail layer.
        cutoff = round((info['lead'] + info['lastWrittenEnd'] - .06) * RATE)
        assert np.max(np.abs(base[:cutoff] - released[:cutoff])) < 1e-6
        first = round((info['lead'] + info['lastWrittenEnd'] + .25) * RATE)
        last = first + round(.4 * RATE)
        tail_level = db_rms(released[first:last])
        assert tail_level > -65, 'Final note must remain audible after its written duration.'
        checks.append({'section': info['section'], 'tail_dbfs': round(tail_level, 2)})

    sections = [{key: section[key] for key in ('id', 'title', 'description')}
                | {'lastStart': next(info['lastStart'] for info in data['metrics'] if info['section'] == section['id'])}
                for section in data['sections']]
    page = PAGE.replace('__SECTIONS__', json.dumps(sections, ensure_ascii=False))
    (OUT / '试听.html').write_text(page, encoding='utf-8')
    (OUT / 'audition-metrics.json').write_text(json.dumps({'common_gain': gain, 'peak': peak * gain,
        'checks': checks}, indent=2, ensure_ascii=False), encoding='utf-8')
    print(f'PASS: 12 WAVs; common gain {gain:.4f}; C equals B before final release; full decay ends quietly.')
    for item in checks:
        print(f'{item["section"]}: extended final tail {item["tail_dbfs"]:.1f} dBFS')


PAGE = '''<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>TabLens · 末音收尾对比</title>
<style>
:root{color-scheme:dark;font-family:"Segoe UI","Microsoft YaHei UI",sans-serif;background:#202020;color:#e3e3e3}
*{box-sizing:border-box}body{max-width:1160px;margin:40px auto;padding:0 24px;font-size:15px;line-height:1.7}
h1{font-size:25px;font-weight:600;margin:0 0 10px}p{color:#c0c0c0}small{color:#aaa}
select,button{font:inherit;border:1px solid #505050;border-radius:4px;background:#303030;color:inherit;padding:7px 12px}
select{width:100%;margin:10px 0}button{cursor:pointer}button:hover{background:#414141}
button:focus-visible,select:focus-visible{outline:2px solid #7eb2ea;outline-offset:3px}
.cards{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px;margin:20px 0}
section{padding:17px;border:1px solid #454545;background:#292929}section:last-child{border-color:#8293a7}
h2{font-size:18px;font-weight:600;margin:0 0 8px}section p{font-size:14px;min-height:72px}audio{width:100%;margin-top:15px}
.actions{display:flex;flex-wrap:wrap;gap:12px}.note{border-top:1px solid #454545;padding-top:18px;font-size:14px}
@media(max-width:850px){.cards{grid-template-columns:1fr}section p{min-height:0}}
</style>
<h1>中间清楚，结尾留住尾音</h1>
<p>轻过载 55 · 明亮度 50 · 同一音色、力度和音量设置。主应用未修改。</p>
<small>原创测试短句，非原曲转录。C 仅将最后一个发声位置设为自然延音，中间部分与 B 相同。</small>
<p><label for="section">试听段落</label><select id="section"></select><span id="description"></span></p>
<div class="cards">
<section><h2>A · 自然延音</h2><p>旧音可以跨弦、跨休止继续衰减。对照原来的声音堆叠。</p><button data-play="a">播放 A</button><audio id="a" controls preload="metadata"></audio></section>
<section><h2>B · 按时值止音</h2><p>中间与末音都按写入的时值停止。结尾的休止仍止音。</p><button data-play="b">播放 B</button><audio id="b" controls preload="metadata"></audio></section>
<section><h2>C · 末音自然收尾</h2><p>中间采用 B；末音明确选择自然延音，延续到采样衰减结束。</p><button data-play="c">播放 C</button><audio id="c" controls preload="metadata"></audio></section>
</div>
<div class="actions"><button id="restart">全部回到开头</button><button id="ending">定位到末音前</button></div>
<p class="note">B 与 C 的片长相同，B 后面的一段安静是正常的。C 保留完整录音衰减，没有在文件末尾突然切断，也没有再次拨弦。实际乐谱可用“全谱延音”搭配“这个位置的延音”设置例外；循环边界与手动停止仍须止音。</p>
<script>
const sections=__SECTIONS__,select=document.querySelector('#section');
const players=['a','b','c'].map(id=>document.getElementById(id));
for(const item of sections){const option=document.createElement('option');option.value=item.id;option.textContent=item.title;select.append(option)}
function load(){const item=sections.find(s=>s.id===select.value);
  players.forEach((player,index)=>{player.pause();player.src=['A-natural-','B-timed-','C-release-'][index]+item.id+'.wav'});
  document.querySelector('#description').textContent=item.description;
}
for(const player of players)player.addEventListener('play',()=>players.forEach(other=>{if(other!==player)other.pause()}));
for(const button of document.querySelectorAll('[data-play]'))button.addEventListener('click',()=>document.getElementById(button.dataset.play).play().catch(()=>{}));
function seek(time){players.forEach(player=>{player.pause();player.currentTime=time})}
document.querySelector('#restart').addEventListener('click',()=>seek(0));
document.querySelector('#ending').addEventListener('click',()=>seek(Math.max(0,sections.find(s=>s.id===select.value).lastStart-.4)));
select.addEventListener('change',load);load();
</script></html>'''


if __name__ == '__main__':
    main()
