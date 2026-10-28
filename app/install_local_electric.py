"""Install a user-provided Standard SF3 as a playable local pickup bank.

Usage: python app/install_local_electric.py source.sf3 --fluidsynth libfluidsynth-3.dll
The bank ID is inferred from known source names. Existing complete banks are
reused; a different original never overwrites an installed bank.
"""
import argparse
import ctypes as C
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import struct
import tempfile
import imageio_ffmpeg
import numpy as np

ROOT=Path(__file__).resolve().parent.parent
LOCAL_BANKS={
    'electric-tele':('Telecaster · 琴颈','Fender Telecaster Electric Guitar Neck'),
    'electric-tele-bridge':('Telecaster · 琴桥','Fender Telecaster Electric Guitar Bridge'),
    'electric-lespaul-neck':('Les Paul · 琴颈','Gibson Les Paul Electric Guitar Neck'),
    'electric-lespaul-bridge':('Les Paul · 琴桥','Gibson Les Paul Electric Guitar Bridge'),
}


def source_bank(source,requested=None):
    matches=[key for key,(_,match) in LOCAL_BANKS.items() if match.lower() in source.name.lower()]
    if len(matches)!=1:
        raise ValueError('Cannot identify this guitar/pickup from the source filename')
    if requested is not None and requested!=matches[0]:
        raise ValueError('Requested bank does not match the guitar/pickup in the original filename')
    return matches[0]


def mapped_pitches(source):
    """Read the first instrument's explicit SF2/SF3 key zones."""
    data=source.read_bytes()
    def chunks(start,end):
        while start+8<=end:
            name=data[start:start+4];size=struct.unpack_from('<I',data,start+4)[0]
            if start+8+size>end:raise ValueError('Invalid SoundFont chunk')
            yield name,start+8,size
            next_at=start+8+size
            # Some supplied SF3 writers omit the pad after compressed sdta.
            unpadded_sf3=(name==b'LIST' and data[start+8:start+12]==b'sdta' and data[next_at:next_at+4]==b'LIST')
            start=next_at+(size%2 if not unpadded_sf3 else 0)
    tables={}
    for name,at,size in chunks(12,len(data)):
        if name==b'LIST' and data[at:at+4]==b'pdta':
            tables={name:data[at:at+size] for name,at,size in chunks(at+4,at+size)}
    instruments=tables[b'inst'];bags=list(struct.iter_unpack('<HH',tables[b'ibag']));gens=list(struct.iter_unpack('<HH',tables[b'igen']))
    begin=struct.unpack_from('<H',instruments,20)[0];end=struct.unpack_from('<H',instruments,42)[0];result=set()
    for index in range(begin,end):
        for operator,value in gens[bags[index][0]:bags[index+1][0]]:
            if operator==43:result.update(range(value&255,(value>>8)+1))
    if not result:raise ValueError('No explicit playable key zones')
    return sorted(result)


def existing_bank(folder,source_hash,bank_id,pitches):
    if not folder.exists():return False
    manifest=folder/'manifest.json'
    try:
        value=json.loads(manifest.read_text(encoding='utf8'))
        expected={(midi,layer) for midi in pitches for layer in ('soft','normal','strong')}
        found={(sample['midi'],sample['layer']) for sample in value['samples']}
        valid=value['id']==bank_id and value['sourceSha256']==source_hash and found==expected
        for sample in value['samples']:
            path=folder/Path(sample['url']).name
            with path.open('rb') as stream:valid=valid and stream.read(4)==b'fLaC'
        if valid:return True
    except (OSError,ValueError,KeyError,TypeError):pass
    raise ValueError('An incomplete or different bank already exists; refusing to overwrite '+str(folder))


def install(source,binary,bank_id=None):
    bank_id=source_bank(source,bank_id);name=LOCAL_BANKS[bank_id][0]
    source_hash=hashlib.sha256(source.read_bytes()).hexdigest();pitches=mapped_pitches(source)
    parent=ROOT/'app/web/audio/instruments';folder=parent/bank_id
    if existing_bank(folder,source_hash,bank_id,pitches):
        print('Already installed:',bank_id,flush=True);return
    parent.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='.'+bank_id+'-',dir=parent) as staging:
        target=Path(staging)/bank_id;target.mkdir()
        directory=os.add_dll_directory(str(binary.parent));lib=C.CDLL(str(binary))
        pointer,integer=C.c_void_p,C.c_int
        signatures={
            'new_fluid_settings':(pointer,[]),
            'fluid_settings_setnum':(integer,[pointer,C.c_char_p,C.c_double]),
            'fluid_settings_setint':(integer,[pointer,C.c_char_p,integer]),
            'new_fluid_synth':(pointer,[pointer]),
            'fluid_synth_sfload':(integer,[pointer,C.c_char_p,integer]),
            'fluid_synth_program_select':(integer,[pointer,integer,integer,integer,integer]),
            'fluid_synth_set_interp_method':(integer,[pointer,integer,integer]),
            'fluid_synth_noteon':(integer,[pointer,integer,integer,integer]),
            'fluid_synth_cc':(integer,[pointer,integer,integer,integer]),
            'fluid_synth_all_sounds_off':(integer,[pointer,integer]),
            'fluid_synth_write_float':(integer,[pointer,integer,pointer,integer,integer,pointer,integer,integer]),
            'delete_fluid_synth':(None,[pointer]),'delete_fluid_settings':(None,[pointer]),
        }
        for function,(result,arguments) in signatures.items():
            getattr(lib,function).restype=result;getattr(lib,function).argtypes=arguments
        settings=lib.new_fluid_settings();synth=None
        try:
            for key,value in [('synth.sample-rate',48000),('synth.gain',.25)]:
                if lib.fluid_settings_setnum(settings,key.encode(),value)!=0:raise RuntimeError('Cannot set '+key)
            for key,value in [('synth.reverb.active',0),('synth.chorus.active',0),('synth.cpu-cores',1)]:
                if lib.fluid_settings_setint(settings,key.encode(),value)!=0:raise RuntimeError('Cannot set '+key)
            synth=lib.new_fluid_synth(settings)
            if not synth:raise RuntimeError('Cannot create FluidSynth')
            bank=lib.fluid_synth_sfload(synth,str(source).encode('utf8'),0)
            if bank<0 or lib.fluid_synth_program_select(synth,0,bank,0,0)!=0:raise RuntimeError('Cannot load Standard preset')
            if lib.fluid_synth_set_interp_method(synth,-1,7)!=0:raise RuntimeError('Cannot set interpolation')
            for cc,value in [(7,127),(11,127),(91,0),(93,0)]:
                if lib.fluid_synth_cc(synth,0,cc,value)!=0:raise RuntimeError('Cannot set controller')
            recordings=[]
            for number,midi in enumerate(pitches,1):
                for layer,velocity in [('soft',36),('normal',74),('strong',112)]:
                    audio=np.zeros((48000*9,2),dtype=np.float32)
                    lib.fluid_synth_all_sounds_off(synth,0)
                    if lib.fluid_synth_noteon(synth,0,midi,velocity)!=0:raise RuntimeError('Cannot play note')
                    address=C.c_void_p(audio.ctypes.data)
                    if lib.fluid_synth_write_float(synth,len(audio),address,0,2,address,1,2)!=0:raise RuntimeError('Native render failed')
                    peak=float(np.max(np.abs(audio)))
                    if not np.isfinite(audio).all() or peak<1e-7:raise RuntimeError(f'Silent/invalid note {midi}/{layer}')
                    sounding=np.flatnonzero(np.max(np.abs(audio),axis=1)>max(1e-7,peak*1e-5))
                    end=min(len(audio),max(4800,int(sounding[-1])+4800));audio=audio[:end].copy()
                    audio[-240:]*=np.linspace(1,0,240)[:,None]
                    filename=f'n{midi}_{layer}.flac'
                    subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(),'-hide_banner','-loglevel','error','-y',
                        '-f','f32le','-ar','48000','-ac','2','-i','pipe:0','-c:a','flac','-sample_fmt','s32',
                        '-compression_level','8',str(target/filename)],input=audio.astype('<f4').tobytes(),check=True)
                    recordings.append({'midi':midi,'sourceMidi':midi,'frequency':440*2**((midi-69)/12),
                        'keyLow':midi,'keyHigh':midi,'layer':layer,'take':0,'url':f'/audio/instruments/{bank_id}/{filename}'})
                if number%10==0:print(f'{bank_id}: prepared {number}/{len(pitches)} pitches',flush=True)
            for filename in ('license.txt','README.md'):
                original=source.parent.parent/filename
                if original.is_file():shutil.copyfile(original,target/('LICENSE.txt' if filename=='license.txt' else 'SOURCE_README.md'))
            if hashlib.sha256(source.read_bytes()).hexdigest()!=source_hash:raise RuntimeError('Original source changed during install')
            manifest={'schema':'tablens.instrument.v1','id':bank_id,'name':name,'license':'GPL-3.0',
                'source':source.name,'sourceSha256':source_hash,
                'method':'Native FluidSynth Standard preset, 48 kHz, interpolation 7, effects off; sustained per-pitch recordings at MIDI velocity 36/74/112. Live player supplies note releases and techniques.',
                'samples':recordings}
            (target/'manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2),encoding='utf8')
            # Publish only the complete bank, without touching existing F samples.
            target.rename(folder)
            print('Installed',bank_id,len(recordings),'recordings',flush=True)
        finally:
            if synth:lib.delete_fluid_synth(synth)
            lib.delete_fluid_settings(settings);directory.close()


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source',type=Path);parser.add_argument('--fluidsynth',required=True,type=Path)
    parser.add_argument('--bank',choices=LOCAL_BANKS,help='Optional consistency check; normally inferred')
    args=parser.parse_args();install(args.source.resolve(strict=True),args.fluidsynth.resolve(strict=True),args.bank)
