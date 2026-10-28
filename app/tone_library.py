"""User tone snapshots. Factory presets never enter this writable library."""
import copy
import datetime
import hashlib
import json
import math
from pathlib import Path
import re
import threading
import uuid
from library import ScoreLibrary, LibraryConflict


def validate_settings(value):
    if not isinstance(value, dict):
        raise ValueError('音色参数不完整')
    def number(item, low, high):
        return type(item) in (int, float) and math.isfinite(item) and low <= item <= high
    styles={'clean','overdrive','rock','lead-soft','lead-modern'}
    if value.get('style') not in styles or not all(number(value.get(k),0,100) for k in ('drive','brightness')):
        raise ValueError('音箱类型或失真参数无效')
    studio=value.get('engine')=='studio-v1'
    neural=value['style'].startswith('lead-')
    if 'engine' in value and (not studio or neural):
        raise ValueError('调音引擎与音箱类型不匹配')
    if 'source' in value and value['source'] not in ('electric-direct','electric-tele','electric-tele-bridge','electric-lespaul-neck','electric-lespaul-bridge'):
        raise ValueError('未知电吉他音源')
    if 'cabinet' in value and value['cabinet'] not in ('british','modern','none'):
        raise ValueError('未知箱体')
    if 'ampEnabled' in value and type(value['ampEnabled']) is not bool:
        raise ValueError('音箱开关无效')
    if not studio and (value.get('ampEnabled') is False or value.get('cabinet')=='none'):
        raise ValueError('此开关需要调音台引擎')
    if 'level' in value and not number(value['level'],0,100):
        raise ValueError('输出音量须为0–100')
    if 'tone' in value and (not isinstance(value['tone'],dict) or not all(number(value['tone'].get(k),0,100) for k in ('bass','middle','treble','presence'))):
        raise ValueError('均衡参数无效')
    for key,ranges in {'space':{'amount':(0,100)},'delay':{'timeMs':(80,800),'feedback':(0,60),'mix':(0,30)},
                       'reverb':{'mix':(0,30)},'chorus':{'mix':(0,30),'rateHz':(.2,2.5),'depth':(0,100)}}.items():
        if key not in value: continue
        block=value[key]
        if not isinstance(block,dict) or type(block.get('enabled')) is not bool or not all(number(block.get(k),*bounds) for k,bounds in ranges.items()):
            raise ValueError('效果参数无效：'+key)
        if key=='chorus' and block['enabled'] and not studio:
            raise ValueError('合唱需要调音台引擎')
    # No paths, credentials or embedded media belong in a tone preset.
    allowed={'engine','style','source','drive','brightness','ampEnabled','cabinet','tone','level','space','delay','reverb','chorus'}
    if set(value)-allowed: raise ValueError('音色含有未知字段')
    if len(json.dumps(value,allow_nan=False))>16000: raise ValueError('音色参数过大')
    return copy.deepcopy(value)


class ToneLibrary:
    def __init__(self,directory):
        self.directory=Path(directory).resolve()
        self.lock=threading.RLock()

    def path(self,identifier):
        if not isinstance(identifier,str) or not re.fullmatch(r'saved:[A-Za-z0-9-]{1,100}',identifier):
            raise ValueError('只能修改自定义音色')
        path=self.directory/(hashlib.sha256(identifier.encode()).hexdigest()[:24]+'.tone.json')
        if path.is_symlink(): raise ValueError('音色文件不可为链接')
        return path

    def validate(self,preset):
        if not isinstance(preset,dict): raise ValueError('音色文件格式无效')
        self.path(preset.get('id'))
        name=preset.get('name')
        if not isinstance(name,str) or not 1<=len(name.strip())<=24 or any(ord(c)<32 for c in name):
            raise ValueError('音色名称须为1–24字')
        return {'schema':'tablens.tone','version':1,'id':preset['id'],'name':name.strip(),'settings':validate_settings(preset.get('settings'))}

    def read(self,path):
        data=path.read_bytes()
        if len(data)>20000: raise ValueError('音色文件过大')
        preset=json.loads(data);self.validate(preset)
        if self.path(preset['id'])!=path: raise ValueError('音色编号不匹配')
        return {**preset,'revision':hashlib.sha256(data).hexdigest()}

    def list(self):
        with self.lock:
            presets=[]
            for path in self.directory.glob('*.tone.json'):
                try: presets.append(self.read(path))
                except (OSError,ValueError,TypeError): continue
            return {'directory':str(self.directory),'presets':sorted(presets,key=lambda p:p.get('updatedAt',''),reverse=True)}

    def save(self,value):
        preset=self.validate(value.get('preset'));path=self.path(preset['id'])
        with self.lock:
            if path.exists():
                old=self.read(path)
                if value.get('revision')!=old['revision']:
                    raise LibraryConflict('音色已在其他窗口修改，请刷新音色库后重新操作')
            elif value.get('revision') is not None:
                raise LibraryConflict('原音色已被删除，请另存为新音色')
            preset['updatedAt']=datetime.datetime.now(datetime.timezone.utc).isoformat()
            data=json.dumps(preset,ensure_ascii=False,indent=2,allow_nan=False).encode('utf8')
            self.directory.mkdir(parents=True,exist_ok=True)
            if path.exists():
                backup=self.directory/'.备份';backup.mkdir(exist_ok=True)
                ScoreLibrary.atomic(backup/path.name,path.read_bytes())
            ScoreLibrary.atomic(path,data)
            return {'preset':self.read(path)}

    def delete(self,value):
        path=self.path(value.get('id'))
        with self.lock:
            if not path.exists(): raise LibraryConflict('音色已被删除，请刷新音色库')
            if self.read(path)['revision']!=value.get('revision'):
                raise LibraryConflict('音色已在其他窗口修改，请刷新音色库后重新操作')
            trash=self.directory/'.回收站'/uuid.uuid4().hex;trash.mkdir(parents=True)
            path.replace(trash/path.name)
            return {'id':value['id']}

    def migrate(self,value):
        items=value.get('presets')
        if not isinstance(items,list) or len(items)>200: raise ValueError('迁移音色数量无效')
        presets=[self.validate(p) for p in items]
        with self.lock:
            for preset in presets:
                # Repeated migration never overwrites a newer local file.
                if not self.path(preset['id']).exists(): self.save({'preset':preset})
            return self.list()
