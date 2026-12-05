import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as nextTurn} from 'node:timers/promises';
import {Player} from '../web/playback.js';
import {createGuitarInstrument} from '../web/guitar.js';
import {createElectricInstrument,DIRECT_PROFILE} from '../web/electric.js';
import {INSTRUMENTS} from '../web/instrument-bank.js';
import {ampDefaults} from '../web/amp-settings.js';

const hz=midi=>440*2**((midi-69)/12);
const near=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-7,`${actual} should equal ${expected}`);
const deferred=()=>{let resolve;const promise=new Promise(done=>{resolve=done;});return {promise,resolve};};
const timeline=(midi=64,string=1)=>({total:1,bpm:120,endsScore:true,events:[{
  id:'first',measure:1,index:1,start:0,duration:1,midi:[midi],strings:[string],noteIds:['note'],dynamics:['normal']
}]});

// Only decoding is faked: selection, mapping, sample preparation, voicePlan,
// bank shaping and Player.seek remain the real production implementations.
class Buffer {
  constructor(channels,length,rate){this.numberOfChannels=channels;this.length=length;this.sampleRate=rate;this.duration=length/rate;this.channels=Array.from({length:channels},()=>new Float32Array(length));}
  getChannelData(channel){return this.channels[channel];}
  copyToChannel(values,channel){this.channels[channel].set(values);}
}
function sampleBuffer(duration=8,midi=64){
  const buffer=new Buffer(1,Math.round(duration*8000),8000),channel=buffer.getChannelData(0);
  for(let index=0;index<channel.length;index++)channel[index]=.2*Math.sin(2*Math.PI*hz(midi)*index/buffer.sampleRate);
  return buffer;
}
function decodingContext(decode){
  return {decodeAudioData:decode,createBuffer:(channels,length,rate)=>new Buffer(channels,length,rate)};
}
function fixture(profile={}){
  const id=profile.id??'guitar',manifestUrl=profile.manifestUrl??'/audio/guitar/manifest.json';
  const sample={midi:64,string:1,frequency:hz(64),url:profile.layered?`/audio/instruments/${id}/normal.wav`:'/audio/guitar/normal.wav',layer:'normal',take:0};
  return {manifestUrl,sample,manifest:{schema:'tablens.instrument.v1',id,samples:[sample]}};
}
function harness(t,fetcher){
  const originals=new Map(),requests=[],updates=[];let audioContexts=0,preparations=0;
  const replace=(name,value)=>{originals.set(name,Object.getOwnPropertyDescriptor(globalThis,name));Object.defineProperty(globalThis,name,{value,writable:true,configurable:true});};
  replace('fetch',async(...args)=>{requests.push(String(args[0]));if(!fetcher)throw Error('silent seek must not fetch');return fetcher(...args);});
  replace('AudioContext',class{constructor(){audioContexts++;throw Error('silent seek must not construct AudioContext');}});
  replace('cancelAnimationFrame',()=>{});
  replace('requestAnimationFrame',()=>{throw Error('paused seek must not schedule animation');});
  t.after(()=>{for(const [name,descriptor]of originals)if(descriptor)Object.defineProperty(globalThis,name,descriptor);else delete globalThis[name];});
  return {requests,updates,get audioContexts(){return audioContexts;},get preparations(){return preparations;},
    player(instrument){const prepare=instrument.prepare;instrument.prepare=(...args)=>{preparations++;return prepare(...args);};return new Player(view=>updates.push(view),instrument);}
  };
}
async function silentSeek(run,player,data=timeline()){
  const before=structuredClone(data),fetches=run.requests.length,preparations=run.preparations;
  await player.seek(.5,{data,options:{sustain:'natural',endingSustain:'natural'},resume:false});
  assert.equal(player.state,'paused');assert.equal(player.offset,.5);assert.equal(player.data,data);
  const view=run.updates.at(-1);assert.equal(view.time,.5);assert.equal(view.total,1);assert.equal(view.event.id,'first');assert.equal(view.progress,.5);
  assert.ok(player.plan.length>0&&player.plan.every(voice=>Number.isFinite(voice.start)&&Number.isFinite(voice.end)));
  assert.equal(run.audioContexts,0);assert.equal(run.requests.length,fetches);assert.equal(run.preparations,preparations);
  assert.deepEqual(data,before,'planning and seeking must not change the score timeline');
}

const coldCases=[
  ['original guitar',()=>createGuitarInstrument()],
  ['steel guitar',()=>createGuitarInstrument(()=>{},{...INSTRUMENTS.steel,id:'steel'})],
  ['legacy electric sample bank',()=>createGuitarInstrument(()=>{},{...INSTRUMENTS.electric,id:'electric'})],
  ['FSBS direct sample bank',()=>createGuitarInstrument(()=>{},DIRECT_PROFILE)],
  ...['clean','rock','lead-soft','lead-modern'].map(style=>['electric '+style,()=>{const instrument=createElectricInstrument(()=>{},{neuralAvailable:true});instrument.setAmp(ampDefaults(style));return instrument;}])
];
for(const [name,create] of coldCases)test(`cold ${name}: silent first seek works before any sample preparation`,async t=>{
  const run=harness(t),instrument=create(),player=run.player(instrument);
  assert.equal(instrument.naturalDuration(64,1,70),3,'an unprepared source supplies a finite provisional lifetime');
  await silentSeek(run,player);assert.equal(run.requests.length,0);assert.equal(run.preparations,0);
  await player.seek(.8);assert.equal(player.state,'paused');near(player.offset,.8);
});

const profiles=[['original',{}],['steel',{...INSTRUMENTS.steel,id:'steel'}],['electric-direct',DIRECT_PROFILE]];
for(const [name,profile]of profiles)test(`${name}: prepared duration uses the real decoded recording and pitch rate`,async t=>{
  const source=fixture(profile),buffer=sampleBuffer();
  const run=harness(t,async url=>url===source.manifestUrl?{ok:true,json:async()=>source.manifest}:{ok:true,arrayBuffer:async()=>new ArrayBuffer(4)});
  const instrument=createGuitarInstrument(()=>{},profile),player=run.player(instrument);
  await silentSeek(run,player,timeline(76));assert.equal(instrument.naturalDuration(76,1,70),3);
  await instrument.prepare(decodingContext(async()=>buffer),timeline(76).events);
  const expected=buffer.duration/(hz(76)/source.sample.frequency);
  near(instrument.naturalDuration(76,1,70),expected);assert.ok(expected>3.9&&expected<4.1);
  await silentSeek(run,player,timeline(76));near(player.plan[0].end,expected);
  near(instrument.naturalDuration(64,1,70),expected*2);
});

for(const [name,profile]of profiles.slice(0,2))test(`${name}: manifest arrived but decoding is pending still permits silent seek`,async t=>{
  const source=fixture(profile),gate=deferred(),buffer=sampleBuffer();let decoding=0;
  const run=harness(t,async url=>url===source.manifestUrl?{ok:true,json:async()=>source.manifest}:{ok:true,arrayBuffer:async()=>new ArrayBuffer(4)});
  const instrument=createGuitarInstrument(()=>{},profile),player=run.player(instrument);
  const preparing=instrument.prepare(decodingContext(async()=>{decoding++;await gate.promise;return buffer;}),timeline(76).events);
  await nextTurn();assert.equal(decoding,1);assert.equal(instrument.naturalDuration(76,1,70),3);
  await silentSeek(run,player,timeline(76));
  gate.resolve();await preparing;
  const expected=buffer.duration/(hz(76)/source.sample.frequency);
  near(instrument.naturalDuration(76,1,70),expected);await silentSeek(run,player,timeline(76));near(player.plan[0].end,expected);
});

test('a partly warmed source permits seeking a different uncached sample',async t=>{
  const source=fixture();source.manifest.samples.push({midi:59,string:2,frequency:hz(59),url:'/audio/guitar/other.wav'});
  const run=harness(t,async url=>url===source.manifestUrl?{ok:true,json:async()=>source.manifest}:{ok:true,arrayBuffer:async()=>new ArrayBuffer(4)});
  const instrument=createGuitarInstrument(),player=run.player(instrument),buffer=sampleBuffer();
  await instrument.prepare(decodingContext(async()=>buffer),timeline().events);
  assert.equal(instrument.naturalDuration(64,1,70),8);assert.equal(instrument.naturalDuration(59,2,70),3);
  await silentSeek(run,player,timeline(59,2));assert.ok(!run.requests.includes('/audio/guitar/other.wav'));
});

test('manifest failure keeps cold seek usable and a later prepare can retry',async t=>{
  const source=fixture(),buffer=sampleBuffer();let manifests=0;
  const run=harness(t,async url=>url===source.manifestUrl?++manifests===1?{ok:false}:{ok:true,json:async()=>source.manifest}:{ok:true,arrayBuffer:async()=>new ArrayBuffer(4)});
  const instrument=createGuitarInstrument(),player=run.player(instrument),context=decodingContext(async()=>buffer);
  await assert.rejects(instrument.prepare(context,timeline().events),/未找到/);
  await silentSeek(run,player);assert.equal(instrument.naturalDuration(64,1),3);
  await instrument.prepare(context,timeline().events);assert.equal(manifests,2);assert.equal(instrument.naturalDuration(64,1),8);
  await silentSeek(run,player);assert.equal(player.plan[0].end,8);
});

test('decode failure leaves a provisional duration and retry fills the missing buffer',async t=>{
  const source=fixture(),buffer=sampleBuffer();let decodes=0;
  const run=harness(t,async url=>url===source.manifestUrl?{ok:true,json:async()=>source.manifest}:{ok:true,arrayBuffer:async()=>new ArrayBuffer(4)});
  const instrument=createGuitarInstrument(),player=run.player(instrument);
  const context=decodingContext(async()=>{if(++decodes===1)throw Error('decode failed');return buffer;});
  await assert.rejects(instrument.prepare(context,timeline().events),/decode failed/);
  await silentSeek(run,player);assert.equal(instrument.naturalDuration(64,1),3);
  await instrument.prepare(context,timeline().events);assert.equal(decodes,2);assert.equal(instrument.naturalDuration(64,1),8);
  assert.equal(run.requests.filter(url=>url===source.manifestUrl).length,1,'the valid manifest survives a decode retry');
  await silentSeek(run,player);assert.equal(player.plan[0].end,8);
});
