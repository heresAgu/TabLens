import {PRESETS,createAmp,compensationDb,controlValue} from './amp.mjs';

const $=id=>document.getElementById(id),key='tablens-electric-trial-v1';
const descriptions={clean:'本轮同源清音对照，可比较音头与轻重变化。',
  overdrive:'从轻微粗糙感到更明显的过载，保留拨弦层次。',
  rock:'更饱满的失真，适合比较低音、强力和弦和独奏。'};
const patches=Object.fromEntries(Object.keys(PRESETS).map(id=>[id,{drive:50,brightness:50}]));
let preset='overdrive',volume=80,loop=true,clipId='lead',clips=[],calibration;
try {
  const saved=JSON.parse(localStorage.getItem(key));
  if(saved) {
    if(PRESETS[saved.preset])preset=saved.preset;
    if(typeof saved.volume==='number')volume=controlValue(saved.volume);
    if(typeof saved.loop==='boolean')loop=saved.loop;
    if(typeof saved.clip==='string')clipId=saved.clip;
    for(const id of Object.keys(patches))if(saved.patches?.[id])patches[id]={
      drive:controlValue(saved.patches[id].drive),brightness:controlValue(saved.patches[id].brightness)};
  }
}catch{}

let context,master,bus,amps,setupPromise,record=null,buffer=null,offset=0,phase='stopped';
let generation=0,starts=0,seeking=false;
const buffers=new Map();
const status=text=>{$('status').textContent=text;};
const persist=()=>{try{localStorage.setItem(key,JSON.stringify({preset,volume,loop,clip:clipId,patches}));}catch{}};
const time=value=>{const seconds=Math.max(0,Math.floor(value||0));return `${Math.floor(seconds/60)}:${String(seconds%60).padStart(2,'0')}`;};
const summary=()=>`${PRESETS[preset].title} · 失真 ${patches[preset].drive} · 明亮度 ${patches[preset].brightness}`;

function ramp(param,value,smooth=.018) {
  const now=context.currentTime;
  param.cancelAndHoldAtTime(now);
  param.setTargetAtTime(value,now,smooth);
}

function controls(immediate=false) {
  $('drive').value=patches[preset].drive;$('brightness').value=patches[preset].brightness;
  $('drive-value').value=patches[preset].drive;$('brightness-value').value=patches[preset].brightness;
  $('volume').value=volume;$('volume-value').value=volume+'%';$('loop').checked=loop;
  $('summary').value=summary();$('preset-title').textContent=PRESETS[preset].title;
  $('preset-description').textContent=descriptions[preset];
  document.querySelectorAll('[data-preset]').forEach(button=>button.setAttribute('aria-pressed',button.dataset.preset===preset));
  if(amps)for(const [id,graph] of Object.entries(amps)) {
    const patch=patches[id];
    graph.amp.setControls({...patch,gainDb:compensationDb(calibration,id,patch.drive,patch.brightness)},immediate?0:.018);
    if(immediate)graph.mix.gain.value=id===preset ? 1:0;
    else ramp(graph.mix.gain,id===preset ? 1:0,.014);
  }
  if(master){if(immediate)master.gain.value=volume/100;else ramp(master.gain,volume/100);}
}

function transport() {
  $('play').textContent=phase==='playing' ? 'Ⅱ 暂停':phase==='loading' ? '× 取消':'▶ 播放';
  document.body.dataset.playing=String(phase==='playing');
}

async function json(url) {
  const response=await fetch(url);if(!response.ok)throw Error('试听资料未准备完整');return response.json();
}

async function ensureAudio() {
  if(!context)context=new AudioContext();
  await context.resume();
  setupPromise??=(async()=>{
    const response=await fetch('/data/ir.wav');if(!response.ok)throw Error('箱体音色文件缺失');
    const impulse=await context.decodeAudioData(await response.arrayBuffer());
    master=context.createGain();master.gain.value=volume/100;master.connect(context.destination);
    bus=context.createGain();amps={};
    for(const id of Object.keys(PRESETS)) {
      const mix=context.createGain();mix.gain.value=0;mix.connect(master);
      const amp=createAmp(context,mix,id,impulse);bus.connect(amp.input);amps[id]={amp,mix};
    }
    controls(true);
  })().catch(error=>{setupPromise=null;throw error;});
  await setupPromise;
}

async function loadClip(id) {
  if(!buffers.has(id))buffers.set(id,(async()=>{
    const clip=clips.find(clip=>clip.id===id);if(!clip)throw Error('找不到试听片段');
    const response=await fetch(clip.url);if(!response.ok)throw Error('试听音频缺失');
    return context.decodeAudioData(await response.arrayBuffer());
  })().catch(error=>{buffers.delete(id);throw error;}));
  return buffers.get(id);
}

function position() {
  if(phase!=='playing'||!record)return offset;
  const value=record.offset+Math.max(0,context.currentTime-record.origin);
  return loop ? value%buffer.duration:Math.min(value,buffer.duration);
}

function detach() {
  const previous=record;record=null;
  if(previous){
    ramp(previous.fade.gain,0,.004);
    try{previous.source.stop(context.currentTime+.025);}catch{}
  }
}

function pause() {
  offset=position();generation++;detach();phase='paused';transport();status('已暂停，可继续调节音色。');
}

function stop() {
  generation++;detach();offset=0;phase='stopped';transport();status('已停止。');
}

async function play() {
  const token=++generation,requested=clipId;phase='loading';transport();status('正在准备音频…');
  try {
    await ensureAudio();const decoded=await loadClip(requested);
    if(token!==generation)return;
    buffer=decoded;if(offset>=buffer.duration-.02)offset=0;
    const source=context.createBufferSource(),fade=context.createGain(),at=context.currentTime+.015;
    source.buffer=buffer;source.loop=loop;source.loopStart=0;source.loopEnd=buffer.duration;
    fade.gain.setValueAtTime(0,at);fade.gain.linearRampToValueAtTime(1,at+.012);
    source.connect(fade);fade.connect(bus);
    const current={source,fade,origin:at,offset};record=current;starts++;
    source.onended=()=>{
      source.disconnect();fade.disconnect();
      if(record!==current)return;
      record=null;offset=buffer.duration;phase='stopped';transport();status('片段播放结束。');
    };
    source.start(at,offset);phase='playing';transport();
    $('duration').textContent=time(buffer.duration);status('正在试听 · 可直接拖动右侧滑块');
  }catch(error){if(token===generation){phase='stopped';transport();status(error.message);}}
}

$('play').addEventListener('click',()=>{if(phase==='playing'||phase==='loading')pause();else void play();});
$('stop').addEventListener('click',stop);
document.querySelectorAll('[data-preset]').forEach(button=>button.addEventListener('click',()=>{
  preset=button.dataset.preset;controls();persist();
}));
for(const name of ['drive','brightness','volume'])$(name).addEventListener('input',event=>{
  const value=controlValue(event.target.value);
  if(name==='volume')volume=value;else patches[preset][name]=value;
  controls();persist();
});
$('reset').addEventListener('click',()=>{patches[preset]={drive:50,brightness:50};controls();persist();status('已恢复当前风格默认音色，试听音量保持不变。');});
$('loop').addEventListener('change',()=>{
  const at=position();loop=$('loop').checked;
  if(record){record.source.loop=loop;record.offset=at;record.origin=context.currentTime;}
  persist();
});
$('clip').addEventListener('change',()=>{
  const wasPlaying=phase==='playing'||phase==='loading';stop();clipId=$('clip').value;buffer=null;persist();
  $('duration').textContent='—';if(wasPlaying)void play();else status('已选择片段，点击播放开始试听。');
});
$('seek').addEventListener('input',()=>{seeking=true;if(buffer)$('elapsed').textContent=time(Number($('seek').value)/1000*buffer.duration);});
$('seek').addEventListener('change',()=>{
  seeking=false;if(!buffer)return;
  const wasPlaying=phase==='playing';generation++;detach();offset=Number($('seek').value)/1000*buffer.duration;
  phase='paused';transport();if(wasPlaying&&offset<buffer.duration-.02)void play();
});
$('copy').addEventListener('click',async()=>{
  const text=`TabLens 电吉他试听：${summary()} · 音量 ${volume}% · ${clips.find(clip=>clip.id===clipId)?.title??''}`;
  try{await navigator.clipboard.writeText(text);status('参数已复制，可以直接粘贴发给我。');}
  catch{status('复制未完成，可选中右侧参数文字手动复制。');}
});
document.addEventListener('keydown',event=>{
  if(event.code!=='Space'||event.ctrlKey||event.altKey||event.metaKey||event.repeat||
    event.target.closest('input,select,button,textarea,[contenteditable=true]'))return;
  event.preventDefault();if(!$('play').disabled)$('play').click();
});
function tick() {
  if(!seeking){const at=position();$('elapsed').textContent=time(at);$('seek').value=buffer ? at/buffer.duration*1000:0;}
  requestAnimationFrame(tick);
}

// Read-only inspection for this experiment's browser checks.
Object.defineProperty(window,'electricTrial',{value:()=>({phase,preset,patches:structuredClone(patches),
  volume,loop,clip:clipId,position:position(),duration:buffer?.duration??0,starts,
  parameters:amps ? Object.fromEntries(Object.entries(amps).map(([id,graph])=>[id,graph.amp.settings])):null})});
controls();tick();
try {
  [clips,calibration]=await Promise.all([json('/data/clips.json'),json('/data/calibration.json')]);
  for(const id of Object.keys(PRESETS))compensationDb(calibration,id,50,50);
  if(!clips.some(clip=>clip.id===clipId))clipId=clips[0].id;
  for(const clip of clips){const option=document.createElement('option');option.value=clip.id;option.textContent=clip.title;$('clip').append(option);}
  $('clip').value=clipId;
  for(const id of ['play','stop','clip','seek'])$(id).disabled=false;
  status('已就绪 · 点击播放，拖动滑块实时试听。');
}catch(error){status('准备失败：'+error.message);}
