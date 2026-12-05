import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as nextTurn} from 'node:timers/promises';
import {Player} from '../web/playback.js';

const close=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-8,`${actual} should equal ${expected}`);
const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};};
const data=()=>({total:3,bpm:120,endsScore:true,events:[0,1,2].map(index=>({id:`e${index}`,start:index,duration:1,midi:[60+index*2],strings:[3-index],noteIds:[`n${index}`]}))});

function runtime(t,{prepare,contextResume,naturalDuration=5,tailDuration=.25}={}) {
  const originals=new Map(),frames=new Map(),intervals=new Map(),updates=[],calls=[],prepared=[];
  let nextId=1,contexts=0,oscillators=0,silences=0;
  const replace=(name,value)=>{originals.set(name,Object.getOwnPropertyDescriptor(globalThis,name));Object.defineProperty(globalThis,name,{value,writable:true,configurable:true});};
  class Parameter {
    constructor(){this.value=1;}
    setValueAtTime(){return this;}linearRampToValueAtTime(){return this;}
    exponentialRampToValueAtTime(){return this;}setTargetAtTime(){return this;}cancelScheduledValues(){return this;}
  }
  class Audio {
    constructor(){contexts++;this.currentTime=10;this.state='running';this.destination={};}
    async resume(){await contextResume?.();this.state='running';}
    createGain(){return {gain:new Parameter(),connect(){},disconnect(){}};}
    createOscillator(){oscillators++;return {frequency:new Parameter(),detune:new Parameter(),connect(){},disconnect(){},start(){},stop(){},addEventListener(){}};}
  }
  replace('AudioContext',Audio);
  replace('requestAnimationFrame',callback=>{const id=nextId++;frames.set(id,callback);return id;});
  replace('cancelAnimationFrame',id=>frames.delete(id));
  replace('setInterval',callback=>{const id=nextId++;intervals.set(id,callback);return id;});
  replace('clearInterval',id=>intervals.delete(id));
  const instrument=(context,midi,when,duration,volume,string,options)=>{
    const voice={context,midi,when,duration,volume,string,options,stopped:false};calls.push(voice);
    return ()=>{voice.stopped=true;};
  };
  instrument.prepare=async(...args)=>{prepared.push(args);await prepare?.(...args);};
  instrument.naturalDuration=()=>naturalDuration;
  instrument.tailDuration=()=>tailDuration;
  instrument.silence=()=>{silences++;};
  const player=new Player(value=>updates.push(value),instrument);
  t.after(()=>{player.stop();for(const [name,descriptor] of originals)if(descriptor)Object.defineProperty(globalThis,name,descriptor);else delete globalThis[name];});
  return {player,updates,calls,prepared,frames,intervals,instrument,
    get contexts(){return contexts;},get oscillators(){return oscillators;},get silences(){return silences;},
    get latest(){return updates.at(-1);},
    clock(time){player.context.currentTime=player.origin+time;player.schedule();const callback=frames.get(player.frame);frames.delete(player.frame);if(callback)callback();else player.tick();}
  };
}

test('stopped seek builds a fresh paused plan and updates the position without initializing audio',async t=>{
  const r=runtime(t),value=data(),before=structuredClone(value);
  await r.player.seek(1.25,{data:value,options:{sustain:'timed',countIn:true}});
  assert.equal(r.player.state,'paused');assert.equal(r.player.data,value);assert.equal(r.player.offset,1.25);
  assert.equal(r.latest.time,1.25);assert.equal(r.latest.total,3);assert.equal(r.latest.event.id,'e1');assert.equal(r.latest.progress,.25);
  assert.equal(r.latest.countIn,0);assert.equal(r.player.plan.length,3);
  assert.equal(r.contexts,0);assert.equal(r.prepared.length,0);assert.equal(r.calls.length,0);
  assert.equal(r.frames.size,0);assert.equal(r.intervals.size,0);assert.deepEqual(value,before);
});

test('paused seeks clamp finite input and non-loop EOF is an exact silent paused frame',async t=>{
  const r=runtime(t),value=data();
  await r.player.seek(-7,{data:value});
  assert.equal(r.latest.time,0);assert.equal(r.latest.event.id,'e0');
  await r.player.seek(999);
  assert.equal(r.player.state,'paused');assert.equal(r.player.offset,3);
  assert.equal(r.latest.time,3);assert.equal(r.latest.total,3);assert.equal(r.latest.event,null);assert.equal(r.latest.progress,0);
  await r.player.seek(3,{resume:true});
  assert.equal(r.player.state,'paused');assert.equal(r.contexts,0);assert.equal(r.calls.length,0);
  await r.player.seek(.75);assert.equal(r.latest.event.id,'e0');assert.equal(r.latest.progress,.75);
});

test('invalid time or missing/invalid timeline rejects before cancelling a valid position',async t=>{
  const r=runtime(t);
  await assert.rejects(r.player.seek(1),/时间轴/);
  await assert.rejects(r.player.seek(1,{data:{...data(),total:0}}),/时间轴/);
  await assert.rejects(r.player.seek(1,{data:{...data(),bpm:NaN}}),/时间轴/);
  await r.player.seek(1,{data:data()});const generation=r.player.generation;
  for(const time of [NaN,Infinity,-Infinity,'1',undefined])await assert.rejects(r.player.seek(time),/有限秒数/);
  assert.equal(r.player.generation,generation);assert.equal(r.player.offset,1);assert.equal(r.contexts,0);
});

test('playing seek cancels prior voices and restores the current note at its sample offset',async t=>{
  const r=runtime(t),value=data();await r.player.play(value,{sustain:'timed'});
  assert.equal(r.calls.length,1);const previous=r.calls[0];
  r.clock(.4);
  await r.player.seek(1.4);
  assert.equal(previous.stopped,true);assert.equal(r.player.state,'playing');assert.equal(r.contexts,1);
  const voice=r.calls.at(-1);assert.equal(voice.midi,62);close(voice.options.offset,.4);close(voice.duration,.6);
  assert.equal(r.latest.event.id,'e1');close(r.latest.time,1.4);close(r.latest.progress,.4);
  assert.equal(r.frames.size,1);assert.equal(r.intervals.size,1);
  r.clock(1.6);close(r.latest.time,1.6);
});

test('seeking an exact event boundary does not briefly highlight the previous event during audio preroll',async t=>{
  const r=runtime(t);await r.player.seek(1,{data:data(),options:{sustain:'timed'},resume:true});
  assert.equal(r.latest.event.id,'e1');assert.equal(r.latest.time,1);
  r.player.pause();assert.equal(r.player.offset,1);assert.equal(r.latest.event.id,'e1');
});

test('resume false cancels playback, keeps a paused target, and does not prepare again',async t=>{
  const r=runtime(t),value=data();await r.player.play(value,{sustain:'timed'});
  const count=r.prepared.length;await r.player.seek(2.2,{resume:false});
  assert.equal(r.player.state,'paused');assert.equal(r.prepared.length,count);
  assert.ok(r.calls.every(voice=>voice.stopped));assert.equal(r.frames.size,0);assert.equal(r.intervals.size,0);
  close(r.latest.time,2.2);assert.equal(r.latest.event.id,'e2');
});

test('seek installs a changed practice range and synchronizes its event plan before playing',async t=>{
  const r=runtime(t);await r.player.play(data(),{sustain:'timed'});
  const range={total:2,bpm:90,endsScore:false,events:[{id:'range-17',start:0,duration:2,midi:[72],strings:[1],noteIds:['range-note']} ]};
  await r.player.seek(.8,{data:range,options:{sustain:'natural'},resume:false});
  assert.equal(r.player.data,range);assert.equal(r.player.options.sustain,'natural');
  assert.equal(r.latest.total,2);assert.equal(r.latest.event.id,'range-17');assert.equal(r.player.plan[0].noteId,'range-note');
  await r.player.play(range);const voice=r.calls.at(-1);assert.equal(voice.midi,72);close(voice.options.offset,.8);
});

test('seek restores natural tails and connected slide, bend and vibrato automation through the existing plan',async t=>{
  const r=runtime(t),value={total:3,bpm:120,endsScore:true,events:[
    {id:'a',start:0,duration:1,midi:[60],strings:[1],noteIds:['source']},
    {id:'b',start:1,duration:1,midi:[62],strings:[1],noteIds:['slide'],techniques:[{type:'slide',fromNoteId:'source',ratio:.5}],
      bends:[{semitones:1,reachRatio:.5,release:false}],vibratos:[{depthCents:20,rateHz:5,delay:.6}]},
    {id:'c',start:2,duration:1,midi:[48],strings:[6],noteIds:['bass']}
  ]};
  await r.player.seek(2.3,{data:value,options:{sustain:'natural'},resume:true});
  assert.equal(r.calls.length,2);const melody=r.calls.find(voice=>voice.midi===60),bass=r.calls.find(voice=>voice.midi===48);
  close(melody.options.offset,2.3);close(melody.duration,3.7);assert.equal(melody.options.natural,true);
  assert.ok(melody.options.transitions.some(transition=>transition.type==='slide'));
  assert.ok(melody.options.transitions.some(transition=>transition.type==='bend'));
  assert.equal(melody.options.vibratos.length,1);close(bass.options.offset,.3);close(bass.duration,4.7);
  r.clock(3.2);assert.equal(r.latest.time,3);assert.equal(r.latest.event,null);assert.equal(r.latest.tail,true);
  r.player.pause();close(r.player.offset,3.2);await r.player.play(value);
  assert.equal(r.player.state,'playing');close(r.calls.at(-1).options.offset,1.2);
});

test('loop seek at total wraps to zero, preserves loop plan limits, and rolls into the next cycle',async t=>{
  const r=runtime(t),value=data(),options={loop:true,sustain:'natural',countIn:true};
  await r.player.seek(3,{data:value,options});
  assert.equal(r.player.offset,0);assert.equal(r.latest.time,0);assert.equal(r.latest.event.id,'e0');assert.equal(r.contexts,0);
  assert.ok(r.player.plan.every(voice=>voice.end<=3));
  await r.player.seek(2.95,{resume:true});
  assert.equal(r.player.state,'playing');assert.equal(r.latest.countIn,0);assert.equal(r.oscillators,0);
  assert.ok(r.calls.some(voice=>voice.midi===60),'the upcoming loop onset is scheduled across the boundary');
  const last=r.calls.find(voice=>voice.midi===64);close(last.duration,.05);close(last.options.offset,.95);
  r.clock(3.05);close(r.latest.time,.05);assert.equal(r.latest.cycle,2);assert.equal(r.latest.event.id,'e0');
});

test('seek skips an active count-in but preserves the chosen metronome/count-in preferences',async t=>{
  const r=runtime(t),value=data(),options={sustain:'timed',countIn:true};
  await r.player.play(value,options);assert.equal(r.latest.countIn,4);assert.equal(r.calls.length,0);
  const clicks=r.oscillators;await r.player.seek(.75);
  assert.equal(r.latest.countIn,0);assert.equal(r.latest.event.id,'e0');assert.equal(r.player.options.countIn,true);
  assert.equal(r.oscillators,clicks);close(r.calls.at(-1).options.offset,.75);
});

test('latest explicit playing seek wins when preparations finish out of order',async t=>{
  const first=deferred(),second=deferred();let preparation=0;
  const r=runtime(t,{prepare:()=>++preparation===1?first.promise:second.promise}),value=data();
  const pendingFirst=r.player.seek(.5,{data:value,resume:true});await nextTurn();assert.equal(preparation,1);
  const pendingSecond=r.player.seek(2.4,{data:value,resume:true});await nextTurn();assert.equal(preparation,2);
  second.resolve();await pendingSecond;const count=r.calls.length;
  first.resolve();await pendingFirst;
  assert.equal(r.player.state,'playing');close(r.player.offset,2.4);assert.equal(r.latest.event.id,'e2');
  assert.equal(r.calls.length,count);assert.equal(r.frames.size,1);assert.equal(r.intervals.size,1);
  assert.ok(r.calls.every(voice=>voice.midi===64));
});

test('a stale preparation failure cannot report failure or overwrite a newer successful seek',async t=>{
  const stale=deferred();let preparation=0;
  const r=runtime(t,{prepare:()=>++preparation===1?stale.promise:undefined}),value=data();
  const pending=r.player.seek(.5,{data:value,resume:true});await nextTurn();
  await r.player.seek(2,{resume:true});stale.reject(new Error('stale source failed'));await pending;
  assert.equal(r.player.state,'playing');assert.equal(r.player.offset,2);assert.equal(r.latest.event.id,'e2');
});

test('current preparation failure leaves the requested paused position ready for a play retry',async t=>{
  let fail=true;const r=runtime(t,{prepare:()=>{if(fail)throw new Error('sample unavailable');}}),value=data();
  await assert.rejects(r.player.seek(1.7,{data:value,options:{sustain:'timed'},resume:true}),/sample unavailable/);
  assert.equal(r.player.state,'paused');assert.equal(r.player.offset,1.7);close(r.latest.time,1.7);
  assert.equal(r.latest.event.id,'e1');assert.equal(r.calls.length,0);assert.equal(r.frames.size,0);assert.equal(r.intervals.size,0);
  fail=false;await r.player.play(value);assert.equal(r.player.state,'playing');close(r.calls.at(-1).options.offset,.7);
});

test('stop invalidates a seek waiting for samples and clears its clocks',async t=>{
  const waiting=deferred(),r=runtime(t,{prepare:()=>waiting.promise});
  const pending=r.player.seek(1.5,{data:data(),resume:true});await nextTurn();assert.equal(r.prepared.length,1);
  r.player.stop();waiting.resolve();await pending;
  assert.equal(r.player.state,'stopped');assert.equal(r.player.data,null);assert.equal(r.player.offset,0);
  assert.equal(r.latest.time,0);assert.equal(r.latest.total,0);assert.equal(r.calls.length,0);assert.equal(r.frames.size,0);assert.equal(r.intervals.size,0);
});

test('stop during audio resume does not start sample preparation afterward',async t=>{
  const waiting=deferred(),r=runtime(t,{contextResume:()=>waiting.promise});
  const pending=r.player.seek(.5,{data:data(),resume:true});await nextTurn();
  r.player.stop();waiting.resolve();await pending;
  assert.equal(r.player.state,'stopped');assert.equal(r.prepared.length,0);assert.equal(r.calls.length,0);
});

test('a silent seek cancels a pending playing seek even without a second audio preparation',async t=>{
  const waiting=deferred(),r=runtime(t,{prepare:()=>waiting.promise});
  const pending=r.player.seek(.5,{data:data(),resume:true});await nextTurn();
  await r.player.seek(1.8,{resume:false});waiting.resolve();await pending;
  assert.equal(r.player.state,'paused');close(r.player.offset,1.8);close(r.latest.time,1.8);
  assert.equal(r.latest.event.id,'e1');assert.equal(r.prepared.length,1);assert.equal(r.calls.length,0);
});
