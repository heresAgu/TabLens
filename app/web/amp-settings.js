import {ELECTRIC_SOURCE_INFO} from './electric-sources.js';
export const AMP_STYLES=Object.freeze({clean:'清音',overdrive:'轻过载',rock:'摇滚失真',
  'lead-soft':'采集过载 · 英式','lead-modern':'采集过载 · 现代'});
export const DEFAULT_ELECTRIC_AMP=Object.freeze({style:'clean',drive:55,brightness:50});
export const AMP_CABINETS=Object.freeze({british:'英式 4×12',modern:'现代 4×12',none:'关闭箱体'});
export const AMP_SOURCES=Object.freeze(Object.fromEntries(Object.entries(ELECTRIC_SOURCE_INFO).map(([id,info])=>[id,info.name])));
export const isStudioAmp=value=>value?.engine==='studio-v1';
export const ampSource=value=>value?.source??'electric-direct';
export const ampChorus=value=>value?.chorus??{enabled:false,mix:16,rateHz:.8,depth:45};
export const isNeuralAmp=value=>['lead-soft','lead-modern'].includes(value?.style);
export const ampCabinet=value=>value?.cabinet??(value?.style==='lead-modern'?'modern':'british');
export const ampSpace=value=>value?.space??{enabled:isNeuralAmp(value),amount:50};
export const neuralDriveDb=value=>(value.style==='lead-soft'?-6:0)+(value.drive-50)*.24;
export const DEFAULT_AMP_TONE=Object.freeze({bass:50,middle:50,treble:50,presence:50});
export const ampTone=value=>({...DEFAULT_AMP_TONE,...value?.tone});
export const ampLevel=value=>value?.level??100;
export function ampEffects(value={}) {
  const space=ampSpace(value),scale=space.amount/50;
  return {delay:value.delay??{enabled:space.enabled,timeMs:310,feedback:18,mix:10.5*scale},
    reverb:value.reverb??{enabled:space.enabled,mix:6.5*scale},legacy:!value.delay&&!value.reverb};
}
export const AMP_PRESETS=Object.freeze({
  clear:{name:'干净分解',settings:{style:'clean',drive:45,brightness:50,tone:{bass:48,middle:50,treble:52,presence:45},level:100,cabinet:'british',delay:{enabled:false,timeMs:310,feedback:18,mix:10},reverb:{enabled:true,mix:5}}},
  light:{name:'轻过载伴奏',settings:{style:'overdrive',drive:25,brightness:50,tone:{bass:45,middle:52,treble:48,presence:45},level:100,cabinet:'british',delay:{enabled:false,timeMs:310,feedback:18,mix:10},reverb:{enabled:true,mix:4}}},
  warm:{name:'温暖独奏',settings:{style:'overdrive',drive:42,brightness:50,tone:{bass:48,middle:60,treble:44,presence:42},level:100,cabinet:'british',delay:{enabled:true,timeMs:310,feedback:18,mix:9},reverb:{enabled:true,mix:6}}},
  rock:{name:'摇滚主奏',settings:{style:'rock',drive:48,brightness:50,tone:{bass:43,middle:57,treble:48,presence:44},level:100,cabinet:'british',delay:{enabled:true,timeMs:280,feedback:18,mix:7},reverb:{enabled:true,mix:4}}}
});
export const ampPreset=id=>{
  if(!Object.hasOwn(AMP_PRESETS,id))throw Error('未知音箱预设');
  return structuredClone(AMP_PRESETS[id].settings);
};
const studio=(style,changes={})=>({engine:'studio-v1',source:'electric-tele',style,drive:32,brightness:50,
  ampEnabled:true,cabinet:'british',tone:{bass:48,middle:50,treble:52,presence:45},level:100,
  chorus:{enabled:false,mix:16,rateHz:.8,depth:45},delay:{enabled:false,timeMs:310,feedback:24,mix:12},
  reverb:{enabled:true,mix:5},...changes});
export const STUDIO_PRESETS=Object.freeze({
  'studio-clear':{name:'干净分解',settings:studio('clean')},
  'studio-light':{name:'轻过载伴奏',settings:studio('overdrive',{drive:26,tone:{bass:45,middle:54,treble:48,presence:45},reverb:{enabled:true,mix:4}})},
  'studio-lead':{name:'温暖独奏',settings:studio('overdrive',{drive:52,tone:{bass:47,middle:62,treble:44,presence:42},
    delay:{enabled:true,timeMs:330,feedback:25,mix:12},reverb:{enabled:true,mix:7}})},
  'studio-rock':{name:'摇滚主奏',settings:studio('rock',{drive:48,tone:{bass:44,middle:58,treble:47,presence:42},
    delay:{enabled:true,timeMs:280,feedback:21,mix:9},reverb:{enabled:true,mix:5}})},
  'studio-heavy':{name:'厚重节奏',settings:studio('rock',{drive:74,cabinet:'modern',tone:{bass:58,middle:42,treble:52,presence:47},reverb:{enabled:false,mix:5}})},
  'studio-space':{name:'空间清音',settings:studio('clean',{drive:24,tone:{bass:46,middle:47,treble:56,presence:48},
    chorus:{enabled:true,mix:17,rateHz:.7,depth:48},delay:{enabled:true,timeMs:380,feedback:27,mix:12},reverb:{enabled:true,mix:12}})}
});
export function ampDefaults(style='clean') {
  if(!Object.hasOwn(AMP_STYLES,style))throw Error('未知电吉他音箱');
  return isNeuralAmp({style}) ? {style,drive:50,brightness:50,
    cabinet:style==='lead-modern'?'modern':'british',space:{enabled:true,amount:50}} :
    {...DEFAULT_ELECTRIC_AMP,style};
}

export function validateAmp(value) {
  if(value===undefined)return;
  if(!value||typeof value!=='object'||Array.isArray(value)||!Object.hasOwn(AMP_STYLES,value.style)||
    !Number.isFinite(value.drive)||value.drive<0||value.drive>100||
    !Number.isFinite(value.brightness)||value.brightness<0||value.brightness>100)
    throw Error('电吉他音箱预设无效，失真与明亮度须为0–100');
  if(value.engine!==undefined&&value.engine!=='studio-v1')throw Error('未知调音引擎');
  if(isStudioAmp(value)&&isNeuralAmp(value))throw Error('采集音色应使用原有调音引擎');
  if(value.source!==undefined&&!Object.hasOwn(AMP_SOURCES,value.source))throw Error('未知电吉他音源');
  if(value.ampEnabled!==undefined&&typeof value.ampEnabled!=='boolean')throw Error('音箱开关须为布尔值');
  if(value.ampEnabled===false&&!isStudioAmp(value))throw Error('关闭音箱需使用调音台引擎');
  if(value.chorus?.enabled&&!isStudioAmp(value))throw Error('合唱需使用调音台引擎');
  if(value.cabinet==='none'&&!isStudioAmp(value))throw Error('关闭箱体需使用调音台引擎');
  if(value.cabinet!==undefined&&!Object.hasOwn(AMP_CABINETS,value.cabinet))throw Error('电吉他音箱的箱体无效');
  if(value.space!==undefined&&(!value.space||typeof value.space!=='object'||Array.isArray(value.space)||
    typeof value.space.enabled!=='boolean'||!Number.isFinite(value.space.amount)||value.space.amount<0||value.space.amount>100))
    throw Error('电吉他音箱的空间效果须指定开关与0–100的强度');
  if(value.presetRef!==undefined&&(!value.presetRef||typeof value.presetRef.id!=='string'||value.presetRef.id.length>120||
    typeof value.presetRef.name!=='string'||value.presetRef.name.length>24))throw Error('音色预设来源无效');
  const range=(v,min,max)=>Number.isFinite(v)&&v>=min&&v<=max;
  if(value.chorus!==undefined&&(!value.chorus||typeof value.chorus.enabled!=='boolean'||
    !range(value.chorus.mix,0,30)||!range(value.chorus.rateHz,.2,2.5)||!range(value.chorus.depth,0,100)))throw Error('合唱设置无效');
  if(value.tone!==undefined&&(!value.tone||typeof value.tone!=='object'||Array.isArray(value.tone)||
    Object.keys(DEFAULT_AMP_TONE).some(key=>!range(value.tone[key],0,100))))throw Error('音箱低中高频与临场感须为0–100');
  if(value.level!==undefined&&!range(value.level,0,100))throw Error('音箱输出音量须为0–100');
  if(value.delay!==undefined&&(!value.delay||typeof value.delay.enabled!=='boolean'||!range(value.delay.mix,0,30)||
    !range(value.delay.timeMs,80,800)||!range(value.delay.feedback,0,60)))throw Error('音箱延迟设置无效');
  if(value.reverb!==undefined&&(!value.reverb||typeof value.reverb.enabled!=='boolean'||!range(value.reverb.mix,0,30)))throw Error('音箱混响设置无效');
}

export function ampSettings(value) {
  validateAmp(value);return structuredClone(value??DEFAULT_ELECTRIC_AMP);
}
