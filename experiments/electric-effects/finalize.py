"""Level-match whole presets, retaining the dynamics inside each performance."""
from pathlib import Path
import json
import math
import wave
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'experiments' / '.runtime' / 'electric-effects'
RATE = 44100
PRESETS = {'clean':('A','清音对照'), 'overdrive':('B','轻过载'), 'rock':('C','摇滚失真')}


def k_weights(length):
    """Frequency-domain K-like weighting for comparison, not a certified LUFS meter."""
    frequency = np.fft.rfftfreq(length, 1/RATE)
    z = np.exp(-2j*np.pi*frequency/RATE)
    w = 2*np.pi*1681.974/RATE
    a = 10**(4/40)
    alpha = math.sin(w)/(2*math.sqrt(.5))
    c = math.cos(w)
    b = [a*((a+1)+(a-1)*c+2*math.sqrt(a)*alpha),
         -2*a*((a-1)+(a+1)*c), a*((a+1)+(a-1)*c-2*math.sqrt(a)*alpha)]
    d = [(a+1)-(a-1)*c+2*math.sqrt(a)*alpha,
         2*((a-1)-(a+1)*c), (a+1)-(a-1)*c-2*math.sqrt(a)*alpha]
    shelf = (b[0]+b[1]*z+b[2]*z*z)/(d[0]+d[1]*z+d[2]*z*z)
    w = 2*np.pi*38.135/RATE
    alpha = math.sin(w)/(2*.5003)
    c = math.cos(w)
    highpass = ((1+c)/2-(1+c)*z+(1+c)/2*z*z)/((1+alpha)-2*c*z+(1-alpha)*z*z)
    return shelf*highpass


def weighted_level(audio):
    mono = audio.mean(axis=1)
    length = 1 << (len(mono)-1).bit_length()
    weighted = np.fft.irfft(np.fft.rfft(mono, length)*k_weights(length), length)[:len(mono)]
    # Every render is dual mono. Keep the same stereo convention across presets.
    block, hop = round(RATE*.4), round(RATE*.1)
    powers = np.array([2*np.mean(weighted[i:i+block]**2)
                       for i in range(0, len(weighted)-block+1, hop)])
    absolute = powers[powers > 10**((-70+.691)/10)]
    if not len(absolute):
        raise ValueError('Silent audition')
    gated = absolute[absolute > absolute.mean()*.1]
    return -.691+10*math.log10(float(gated.mean()))


def save(path, audio):
    peak = float(abs(audio).max())
    if not np.isfinite(audio).all() or not 0 < peak < .999:
        raise ValueError('Invalid/clipping output: '+str(path))
    with wave.open(str(path), 'wb') as handle:
        handle.setnchannels(2)
        handle.setsampwidth(2)
        handle.setframerate(RATE)
        handle.writeframes(np.round(audio*32767).astype('<i2').tobytes())


def main():
    sections = json.loads((OUT/'requests.json').read_text(encoding='utf8'))['sections']
    rendered, stats = {}, {}
    silence = np.zeros((round(.55*RATE),2))
    for preset in PRESETS:
        clips = {}
        for section in sections:
            name = section['id']
            audio = np.fromfile(OUT/f'{preset}-{name}.raw.f32',dtype='<f4').reshape(-1,2).astype(np.float64)
            # Only the end of each audition fades, after two seconds of ring-out.
            # No gate or additional envelope acts between played notes.
            count = round(.18*RATE)
            audio[-count:] *= (.5-.5*np.cos(np.linspace(np.pi,0,count)))[:,None]
            clips[name] = audio
        rendered[preset] = clips
        complete = np.concatenate([part for clip in clips.values() for part in [clip,silence]][:-1])
        stats[preset] = {'rawLevel':weighted_level(complete),'rawPeak':float(abs(complete).max())}
    # One fixed output gain per preset: no per-note/section normalization or limiter.
    target = min(-21,*(v['rawLevel']+20*math.log10(.90/v['rawPeak']) for v in stats.values()))
    metrics = []
    for preset,(letter,title) in PRESETS.items():
        gain = 10**((target-stats[preset]['rawLevel'])/20)
        clips = []
        for section in sections:
            audio = rendered[preset][section['id']]*gain
            save(OUT/f'{letter}-{preset}-{section["id"]}.wav',audio)
            clips.extend([audio,silence])
        complete = np.concatenate(clips[:-1])
        save(OUT/f'{letter}-{preset}.wav',complete)
        # A compact lead + riff version makes first-round comparison less tiring.
        compact = np.concatenate([rendered[preset]['lead']*gain,silence,
                                  rendered[preset]['riff']*gain])
        save(OUT/f'{letter}-{preset}-quick.wav',compact)
        final_level = weighted_level(complete)
        if abs(final_level-target) > .02:
            raise ValueError('Preset level matching drifted')
        metrics.append({'preset':preset,'gainDb':20*math.log10(gain),
            'comparisonLevel':final_level,'peakDbfs':20*math.log10(float(abs(complete).max())),
            'seconds':len(complete)/RATE})
        print(metrics[-1])
    (OUT/'audition-metrics.json').write_text(json.dumps({'method':'K-like weighted gated comparison',
        'presets':metrics},indent=2),encoding='utf8')
    options = '<option value="quick">先听旋律 + 强力和弦（25秒）</option>' + ''.join(
        f'<option value="{s["id"]}">{s["title"]}</option>' for s in sections) + '<option value="full">完整试听</option>'
    cards = ''.join(f'<article><h2>{letter} · {title}</h2><audio controls preload="metadata" '
        f'data-base="{letter}-{preset}" src="{letter}-{preset}-quick.wav"></audio></article>'
        for preset,(letter,title) in PRESETS.items())
    page = '''<!doctype html><html lang="zh-CN"><meta charset="utf-8">
<title>TabLens 电吉他效果试听</title><meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{max-width:820px;margin:36px auto;padding:0 24px;background:#202124;color:#eee;
font:15px/1.7 "Microsoft YaHei",sans-serif}h1{font-size:24px}h2{font-size:18px;margin:0 0 10px}
p{color:#c7c9cc}article{background:#2d2e31;padding:18px;margin:16px 0}audio{width:100%}
select{font:inherit;background:#353639;color:#fff;border:1px solid #777;padding:8px;max-width:100%}
a{color:#9fc8ff}small{color:#b8bbc0}</style>
<h1>TabLens · 电吉他效果试听</h1>
<p>先比较 B 和 C，再用 A 判断是否丢失音头、层次或延音。切换片段可单独检查快扫和轻重变化。</p>
<label>试听内容 <select id="section">OPTIONS</select></label>CARDS
<p>三版使用同一份直录演奏音频、相同箱体响应；只改变音箱增益和音色设置。
A 是本轮同源的清音对照，与网页中原有的清音方案不同。每版只做一次整体响度匹配，保留音符间轻重。
本轮未加混响、延迟或噪声门。片段结束留两秒尾音，再淡出收尾。</p>
<p><small>完整顺序：旋律 → 低音与强力和弦 → 连续上下扫 → 轻中重拨弦。
这是试听实验，尚未接入网页；最终听感由你确认。</small></p>
<p><a href="https://github.com/freepats/electric-guitar-FSBS-direct">直录音源（FreePats，CC0）</a> ·
<a href="https://github.com/Tinkercaster/tonetinkerer/blob/main/assets/irs/JESTER-IRS-LICENSE.txt">箱体响应（Jester Dyne，CC0）</a></p>
<script>const players=[...document.querySelectorAll('audio')];
players.forEach(p=>p.addEventListener('play',()=>players.forEach(other=>{if(other!==p)other.pause()})));
document.querySelector('#section').addEventListener('change',e=>players.forEach(p=>{
p.pause();p.src=p.dataset.base+(e.target.value==='full'?'':'-'+e.target.value)+'.wav';p.load()}));
</script></html>'''.replace('OPTIONS',options).replace('CARDS',cards)
    (OUT/'试听.html').write_text(page,encoding='utf8')
    print('Ready: electric-effects audition page and 18 WAV files.')


if __name__ == '__main__':
    main()
