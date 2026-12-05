import {ampSettings} from './amp-settings.js';
import {platformFetch} from './platform-api.js';
import {isWebEdition,uiKey} from './ui-context.js';

export function toneParameters(value){const result=ampSettings(value);delete result.presetRef;return result;}
export function sameTone(a,b){
  const stable=value=>value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(k=>[k,stable(value[k])])):value;
  return JSON.stringify(stable(toneParameters(a)))===JSON.stringify(stable(toneParameters(b)));
}
export function createToneLibrary(){
  let presets=[],directory='',ready=false;
  const request=async(path='',value)=>{
    const response=await platformFetch('/api/tones'+path,value===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(value)});
    const data=await response.json();if(!response.ok)throw Error(data.error??'本机音色库操作失败');return data;
  };
  const accept=data=>{presets=data.presets;directory=data.directory;ready=true;return presets;};
  const refresh=async()=>accept(await request());
  return {get presets(){return presets;},get directory(){return directory;},get ready(){return ready;},refresh,
    async load(){
      await refresh();const key=isWebEdition?uiKey('tablens.ampPresets.v1'):'tablens.ampPresets.v1';
      let old;try{old=JSON.parse(localStorage.getItem(key)||'[]');}catch{return presets;}
      if(Array.isArray(old)&&old.length){
        // Keep the old browser copy until a successful, idempotent migration.
        accept(await request('/migrate',{presets:old.map(p=>({...p,settings:toneParameters(p.settings)}))}));localStorage.removeItem(key);
      }
      return presets;
    },
    async save(name,settings,existing){
      const preset={id:existing?.id??'saved:'+crypto.randomUUID(),name,settings:toneParameters(settings)};
      const result=await request('/save',{preset,...(existing?{revision:existing.revision}:{})});
      presets=[result.preset,...presets.filter(p=>p.id!==result.preset.id)];return result.preset;
    },
    async remove(preset){await request('/delete',{id:preset.id,revision:preset.revision});presets=presets.filter(p=>p.id!==preset.id);}
  };
}
