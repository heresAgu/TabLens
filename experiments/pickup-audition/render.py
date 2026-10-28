"""Independent four-source pickup audition; original banks and app stay unchanged."""
import argparse
import ctypes as C
import hashlib
import importlib.util
import json
import math
from pathlib import Path
import shutil
import subprocess
import sys
import imageio_ffmpeg
import numpy as np

sys.dont_write_bytecode=True
ROOT=Path(__file__).resolve().parents[2]
BASE=Path(__file__).resolve().parent
OUT=ROOT/'experiments/.runtime/pickup-audition'
RATE=48000
VERSIONS=[('tele-neck','A','Telecaster · 琴颈','Fender Telecaster Electric Guitar Neck'),
          ('tele-bridge','B','Telecaster · 琴桥','Fender Telecaster Electric Guitar Bridge'),
          ('lespaul-neck','C','Les Paul · 琴颈','Gibson Les Paul Electric Guitar Neck'),
          ('lespaul-bridge','D','Les Paul · 琴桥','Gibson Les Paul Electric Guitar Bridge')]
MODES=[{'id':'clean','title':'清音＋箱体'}, {'id':'overdrive','title':'轻过载＋箱体'}, {'id':'dry','title':'原始直录'}]


def engine():
    spec=importlib.util.spec_from_file_location('pickup_native',ROOT/'experiments/guitar-source-audition/render.py')
    module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module);return module


def render_native(bank,source,section):
    """Independent channels and a short fade on the replaced old string voice."""
    synth=bank.SoundFont(source)
    result=np.zeros((section['frames'],2),dtype=np.float32)
    events=[];previous={};owners={};fade=384;steps=16
    try:
        for index,voice in enumerate(section['plan']):
            if voice['volume']<=0:continue
            if index>=len(synth.channels):raise ValueError('Phrase exceeds independent channel capacity')
            frame=round((section['lead']+voice['start'])*RATE)
            events.extend([(frame,2,'on',index,0),(round((section['lead']+voice['end'])*RATE),0,'off',index,0)])
            last=None
            for time in np.arange(0,voice['end']-voice['start'],1/240):
                pitch=bank.native.pitch_at(voice,float(time));wheel=max(0,min(16383,round(8192+(pitch-voice['midi'])/12*8192)))
                if wheel!=last:events.append((round((section['lead']+voice['start']+time)*RATE),3,'pitch',index,wheel));last=wheel
            if voice['string'] in previous:
                old=previous[voice['string']]
                for step in range(1,steps+1):events.append((frame+round(fade*step/steps),1,'fade',old,max(.0001,.5+.5*math.cos(math.pi*step/steps))))
                events.append((frame+fade+128,1,'kill',old,0))
            previous[voice['string']]=index
        cursor=0
        for frame,_,kind,index,value in sorted(events):
            frame=min(len(result),max(0,frame))
            if frame>cursor:
                ptr=C.c_void_p(result.ctypes.data+cursor*8);synth.call('write_float',frame-cursor,ptr,0,2,ptr,1,2);cursor=frame
            voice=section['plan'][index];channel=synth.channels[index]
            attenuation=-200*math.log10(max(.0001,voice['volume']/.16))
            if kind=='on':
                if channel in owners:raise RuntimeError('Unexpected occupied channel')
                synth.call('all_sounds_off',channel);owners[channel]=index
                synth.call('pitch_bend',channel,8192);synth.call('set_gen',channel,48,attenuation)
                velocity=max(1,min(127,round(voice['velocity']*127/100)-15));synth.call('noteon',channel,voice['midi'],velocity)
            elif owners.get(channel)==index:
                if kind=='off':synth.call('noteoff',channel,voice['midi'])
                elif kind=='fade':synth.call('set_gen',channel,48,attenuation-200*math.log10(value))
                elif kind=='kill':synth.call('all_sounds_off',channel);owners.pop(channel,None)
                elif kind=='pitch':synth.call('pitch_bend',channel,value)
        if cursor<len(result):
            ptr=C.c_void_p(result.ctypes.data+cursor*8);synth.call('write_float',len(result)-cursor,ptr,0,2,ptr,1,2)
        if not np.isfinite(result).all() or np.max(np.abs(result))<1e-7:raise RuntimeError('Invalid native output')
        return result.mean(axis=1)
    finally:synth.close()


def active_rms(clips):
    energies=np.concatenate([np.array([np.mean(clip[start:start+4800].astype(np.float64)**2) for start in range(0,len(clip),4800)]) for clip in clips])
    return float(np.sqrt(energies[energies>max(1e-12,float(energies.max())*.01)].mean()))


def encode(path,audio,codec):
    if not np.isfinite(audio).all() or np.max(np.abs(audio))>=.98:raise RuntimeError('Invalid/clipping output: '+path.name)
    args=['-c:a','pcm_s24le'] if codec=='wav' else ['-c:a','libmp3lame','-b:a','192k']
    subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(),'-v','error','-y','-f','f32le','-ar',str(RATE),'-ac','1','-i','pipe:0',*args,str(path)],input=audio.astype('<f4').tobytes(),check=True)


def prepare(fonts):
    OUT.mkdir(parents=True,exist_ok=True);bank=engine()
    requests=json.loads((ROOT/'experiments/.runtime/guitar-source-audition/sources.json').read_text(encoding='utf8'))
    sections=[s for s in requests['sections'] if s['id'] in ('single','arpeggio','solo')]
    versions=[];raw={}
    for identity,letter,title,match in VERSIONS:
        candidates=[p for p in fonts.rglob('*.sf3') if match in p.name]
        if len(candidates)!=1:raise ValueError('Cannot uniquely locate '+match)
        source=candidates[0];digest=hashlib.sha256(source.read_bytes()).hexdigest()
        versions.append({'id':identity,'letter':letter,'title':title,'source':str(source),'sha256':digest,'license':'GPL-3.0'})
        for section in sections:
            raw[identity,section['id']]=render_native(bank,source,section)
            print('Rendered',identity,section['id'],flush=True)
        if hashlib.sha256(source.read_bytes()).hexdigest()!=digest:raise RuntimeError('Original source changed')
    rms={v['id']:active_rms([raw[v['id'],s['id']] for s in sections]) for v in versions}
    reference_gain=json.loads((ROOT/'experiments/.runtime/clean-amp-audition/render-metrics.json').read_text(encoding='utf8'))['inputMetrics']['tele']['gain']
    target=rms['tele-neck']*reference_gain
    gains={identity:target/value for identity,value in rms.items()}
    max_peak=max(float(np.max(np.abs(audio)))*gains[identity] for (identity,_),audio in raw.items())
    common=min(1,.65/max_peak);gains={key:value*common for key,value in gains.items()}
    for (identity,clip),audio in raw.items():
        values=audio*gains[identity];values[:240]*=np.linspace(0,1,240);values[-240:]*=np.linspace(1,0,240)
        encode(OUT/f'input-{identity}-{clip}.wav',values,'wav')
    for name in ('license.txt','README.md'):
        p=fonts/'SF3/FlameStudios'/name
        if p.is_file():shutil.copyfile(p,OUT/('SOURCE_LICENSE.txt' if name=='license.txt' else 'SOURCE_README.md'))
    manifest={'version':1,'rate':RATE,'versions':versions,'sections':[{k:s[k] for k in ('id','title','frames','lead')} for s in sections],
              'modes':MODES,'inputGain':gains,'nativeRms':rms,'protocol':'Same native Standard preset, MIDI velocity/pitch curves, releases, per-string old-voice fade and amp settings. One fixed input gain per bank across all phrases; no per-note normalization. No artificial room/chorus/delay. These are different recordings/guitars, not a controlled hardware pickup swap.'}
    (OUT/'sources.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2),encoding='utf8')
    print('Native sources ready',flush=True)


def finalize():
    manifest=json.loads((OUT/'sources.json').read_text(encoding='utf8'));metrics=[]
    for version in manifest['versions']:
        identity=version['id']
        for mode in MODES:
            clips=[np.fromfile(OUT/f"render-{identity}-{mode['id']}-{s['id']}.f32",dtype='<f4') for s in manifest['sections']]
            peak=max(float(np.max(np.abs(c))) for c in clips);rms=active_rms(clips)
            gain=min(.09/rms,.72/peak)
            for section,audio in zip(manifest['sections'],clips):
                if len(audio)!=section['frames']+RATE*1.5:raise RuntimeError('Duration mismatch')
                values=audio*gain;values[-240:]*=np.linspace(1,0,240)
                stem=f"{identity}-{mode['id']}-{section['id']}"
                encode(OUT/(stem+'.wav'),values,'wav');encode(OUT/(stem+'.mp3'),values,'mp3')
                metrics.append({'source':identity,'mode':mode['id'],'section':section['id'],'peak':float(np.max(np.abs(values))),'rms':float(np.sqrt(np.mean(values.astype(np.float64)**2))),'gain':gain,'frames':len(values)})
            print('Encoded',identity,mode['id'],flush=True)
    (OUT/'metrics.json').write_text(json.dumps(metrics,indent=2),encoding='utf8')
    payload={k:manifest[k] for k in ('versions','sections','modes')}
    for version in payload['versions']:version.pop('source');version.pop('sha256')
    html=(BASE/'试听.html').read_text(encoding='utf8').replace('/* AUDITION_DATA */',json.dumps(payload,ensure_ascii=False))
    (OUT/'试听.html').write_text(html,encoding='utf8')
    print('Audition ready:',OUT/'试听.html',flush=True)


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--soundfonts',type=Path);parser.add_argument('--finalize',action='store_true');args=parser.parse_args()
    if args.finalize:finalize()
    elif args.soundfonts:prepare(args.soundfonts.resolve(strict=True))
    else:parser.error('Specify --soundfonts or --finalize')
