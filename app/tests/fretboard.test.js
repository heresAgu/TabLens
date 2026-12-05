import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fretPosition,voicePose,fretboardFrame,contactFeedback,fretboardTrail,fretboardEchoes} from '../web/next/fretboard-model.js';
import {timeline,voicePlan} from '../web/playback.js';

test('24-fret neck uses physical spacing, with the octave at two thirds of the visible span',()=>{
  assert.equal(fretPosition(0),0);assert.equal(fretPosition(24),1);
  assert.ok(Math.abs(fretPosition(12)-2/3)<1e-10);
  const first=fretPosition(1)-fretPosition(0),thirteenth=fretPosition(13)-fretPosition(12);
  assert.ok(Math.abs(first/thirteenth-2)<1e-10);
});
const fixture=()=>({schema:'tablens.score',version:1,title:'指板测试',id:'s',tempo:60,capo:0,tuningMidi:[64,59,55,50,45,40],timeSignature:[4,4],sources:[],measures:[{id:'m',number:1,events:[
  {id:'e1',kind:'notes',duration:'1/4',notes:[{id:'a',string:2,fret:5}]},
  {id:'e2',kind:'notes',duration:'1/4',notes:[{id:'b',string:2,fret:9,technique:{type:'slide',fromNoteId:'a',ratio:.4}}]}
]}]});
test('a slide follows the audio plan before arrival, rather than starting at the target beat',()=>{
  const score=fixture(),plan=voicePlan(timeline(score,60),{sustain:'timed'}),voice=plan[0];
  assert.equal(voicePose(voice,.5,59).fret,5);
  assert.ok(Math.abs(voicePose(voice,.8,59).fret-7)<1e-9);
  assert.equal(voicePose(voice,1,59).fret,9);
});
test('hammer and pull change fretting positions at onset; bend and release never change the held fret',()=>{
  const voice={start:0,midi:64,transitions:[{type:'hammer',at:1,midi:66},{type:'pull',at:2,midi:64},
    {type:'bend',begin:2,at:2.5,midi:66},{type:'bend',begin:2.7,at:3,midi:64}]};
  assert.equal(voicePose(voice,.99,59).fret,5);assert.equal(voicePose(voice,1,59).fret,7);
  const pushed=voicePose(voice,2.25,59);assert.equal(pushed.fret,5);assert.equal(pushed.bend,1);
  assert.ok(voicePose(voice,2.85,59).bend>0);assert.equal(voicePose(voice,3,59).bend,0);
});
test('vibrato respects its delay, oscillation phase and end',()=>{
  const voice={start:0,midi:64,vibratos:[{begin:.3,end:2,depth:28,rate:5}]};
  assert.equal(voicePose(voice,.2,59).vibrato,0);
  assert.ok(voicePose(voice,.55,59).vibrato>.1);
  assert.ok(voicePose(voice,.65,59).vibrato<-.1);
  assert.equal(voicePose(voice,2.1,59).vibrato,0);
});
test('chords, grace slides, strum onsets and capo use the same voices as playback',()=>{
  const score=fixture();score.capo=2;
  score.measures[0].events[0].notes.push({id:'bass',string:5,fret:3});
  score.measures[0].events[0].strum={direction:'down',spreadBeats:.16};
  const data=timeline(score,60),plan=voicePlan(data,{sustain:'timed'});
  const at=time=>fretboardFrame(score,{plan,animationTime:time,view:{state:'playing',event:data.events[0]}},null);
  assert.equal(at(.001).length,1);assert.equal(at(.2).length,2);
  assert.deepEqual(at(.2).map(n=>n.fret).sort((a,b)=>a-b),[3,5]);
  const paused=fretboardFrame(score,{plan,animationTime:.2,view:{state:'paused',event:data.events[0]}},null);
  assert.deepEqual(paused,at(.2));
  const graceScore=fixture();delete graceScore.measures[0].events[1].notes[0].technique;
  graceScore.measures[0].events[1].notes[0].graceBefore={id:'grace',string:2,fret:7,articulation:'slide',leadBeats:.15};
  const gracePlan=voicePlan(timeline(graceScore,60),{sustain:'timed'}),grace=gracePlan.find(v=>v.noteId==='grace');
  assert.ok(grace&&grace.transitions.some(t=>t.type==='slide'));
  assert.ok(voicePose(grace,.95,59).fret>7);
  const graceData=timeline(graceScore,60);
  const incoming=fretboardFrame(graceScore,{plan:gracePlan,timeline:graceData,animationTime:.95,
    view:{state:'playing',event:graceData.events[1],graceNoteId:'grace'}},null);
  assert.equal(incoming.length,1);assert.ok(incoming[0].fret>7&&incoming[0].fret<9);
  const arrived=fretboardFrame(graceScore,{plan:gracePlan,timeline:graceData,animationTime:1.05,
    view:{state:'playing',event:graceData.events[1]}},null);
  assert.equal(arrived[0].key,incoming[0].key);assert.equal(arrived[0].fret,9);
});

test('natural audio tails do not compete with the current fretting instruction',()=>{
  const score=fixture();
  score.measures[0].events[0].notes=[{id:'a',string:5,fret:3}];
  score.measures[0].events[1].notes=[{id:'b',string:2,fret:5}];
  const data=timeline(score,60),plan=voicePlan(data,{sustain:'natural'});
  assert.ok(plan.find(v=>v.noteId==='a').end>1.1,'the first string still rings in the audio plan');
  const frame=fretboardFrame(score,{plan,timeline:data,animationTime:1.1,view:{state:'playing',event:data.events[1]}},null);
  assert.deepEqual(frame.map(n=>[n.string,n.fret]),[[2,5]]);
  assert.ok(plan.find(v=>v.noteId==='a').end>1.1,'rendering must not mute that tail');
});

test('a held instruction stays readable after its sample has naturally decayed',()=>{
  const score=fixture(),data=timeline(score,60),plan=voicePlan(data,{sustain:'natural'},()=>.2);
  const frame=fretboardFrame(score,{plan,timeline:data,animationTime:1.5,view:{state:'playing',event:data.events[1]}},null);
  assert.equal(frame.length,1);assert.equal(frame[0].fret,9);
});

test('a staggered chord does not show old frets before the new strings are struck',()=>{
  const score=fixture();
  for(const [i,event]of score.measures[0].events.entries()){
    event.notes=[{id:'treble'+i,string:2,fret:i?5:3},{id:'bass'+i,string:5,fret:i?5:3}];
    event.strum={direction:'down',spreadBeats:.16};
  }
  const data=timeline(score,60),plan=voicePlan(data,{sustain:'natural'});
  const at=time=>fretboardFrame(score,{plan,timeline:data,animationTime:time,view:{state:'playing',event:data.events[1]}},null);
  assert.deepEqual(at(1.001).map(n=>[n.string,n.fret]),[[5,5]]);
  assert.deepEqual(at(1.2).map(n=>[n.string,n.fret]),[[2,5],[5,5]]);
});

test('contact feedback is a single short cue; ties stay held without a second attack',()=>{
  assert.ok(contactFeedback(0,'pick').scale>contactFeedback(0,'slide').scale);
  assert.deepEqual(contactFeedback(.15,'pick'),{scale:1,hit:0});
  assert.deepEqual(contactFeedback(0,'hold'),{scale:1,hit:0});
  const score=fixture();score.measures[0].events[1].notes=[{id:'b',string:2,fret:5,tieFromNoteId:'a'}];
  const data=timeline(score,60),plan=voicePlan(data,{sustain:'timed'});
  const frame=fretboardFrame(score,{plan,timeline:data,animationTime:1.001,view:{state:'playing',event:data.events[1]}},null);
  assert.equal(frame.length,1);assert.equal(frame[0].cue,'hold');
});

test('a trail never reveals a future position and a moving slide ends at the sounding fret',()=>{
  const score=fixture(),data=timeline(score,60),plan=voicePlan(data,{sustain:'timed'});
  const at=(time,index)=>{
    const detail={timeline:data,plan,animationTime:time,view:{state:'playing',event:data.events[index]}};
    return fretboardTrail(score,detail,fretboardFrame(score,detail,null));
  };
  assert.deepEqual(at(.4,0),[]);
  const sliding=at(.8,0);
  assert.equal(sliding.length,1);assert.equal(sliding[0].kind,'slide');
  assert.equal(sliding[0].inProgress,true);assert.ok(Math.abs(sliding[0].to.fret-7)<1e-9);
  assert.ok(sliding.every(e=>e.to.fret<9),'the unplayed destination must remain hidden');
  const arrived=at(1.05,1);assert.equal(arrived[0].to.fret,9);assert.equal(arrived[0].inProgress,false);
});

test('a trail retains only the last three reached hops and fades with musical time',()=>{
  const score=fixture();
  score.measures[0].events=Array.from({length:6},(_,i)=>({id:'e'+i,kind:'notes',duration:'1/8',
    notes:[{id:'n'+i,string:i%2?1:2,fret:5+i}]}));
  const data=timeline(score,80),time=1.9;
  const detail={timeline:data,animationTime:time,view:{state:'playing',event:data.events[5]}};
  const trail=fretboardTrail(score,detail);
  assert.equal(trail.length,3);assert.deepEqual(trail.map(e=>e.to.id),['n3','n4','n5']);
  assert.ok(trail.every(e=>e.at<=time&&e.kind==='move'));
  assert.ok(trail.at(-1).opacity>.8&&trail[0].opacity<trail.at(-1).opacity);
  const paused={...detail,view:{...detail.view,state:'paused'}};
  assert.deepEqual(fretboardTrail(score,paused),trail);
  assert.deepEqual(fretboardTrail(score,{...detail,animationTime:4,view:{state:'playing',tail:true}}),[]);
});

test('trails break at rests and chords instead of inventing finger paths',()=>{
  const score=fixture();score.measures[0].events[1].notes=[{id:'b',string:1,fret:9}];
  score.measures[0].events.splice(1,0,{id:'rest',kind:'rest',duration:'1/8',notes:[]});
  let data=timeline(score,60);
  assert.deepEqual(fretboardTrail(score,{timeline:data,animationTime:1.6,view:{state:'playing',event:data.events[2]}}),[]);
  score.measures[0].events.splice(1,1);
  score.measures[0].events[0].notes.push({id:'bass',string:5,fret:3});
  data=timeline(score,60);
  assert.deepEqual(fretboardTrail(score,{timeline:data,animationTime:1.1,view:{state:'playing',event:data.events[1]}}),[]);
});

test('loop trails reflect the already-played wrap, while stopped selection shows no path',()=>{
  const score=fixture(),data=timeline(score,60);
  const wrap=fretboardTrail(score,{timeline:data,animationTime:.04,view:{state:'playing',event:data.events[0],cycle:2}});
  assert.ok(wrap.some(e=>e.from.fret===9&&e.to.fret===5&&e.at===0));
  assert.deepEqual(fretboardTrail(score,null),[]);
});

test('slide afterimages follow only past sounding frets and freeze with the audio clock',()=>{
  const score=fixture(),data=timeline(score,60),plan=voicePlan(data,{sustain:'timed'});
  const detail={timeline:data,plan,animationTime:.8,view:{state:'playing',event:data.events[0]}};
  const frame=fretboardFrame(score,detail,null),echoes=fretboardEchoes(score,detail,frame);
  assert.equal(frame[0].fret,7);assert.equal(echoes.length,4);
  assert.ok(echoes.every(e=>e.at<.8&&e.fret<7&&e.fret>=5&&e.kind==='slide'));
  assert.ok(echoes.every(e=>e.opacity<.35&&e.scale<1),'echoes cannot compete with the current contact');
  assert.deepEqual(fretboardEchoes(score,{...detail,view:{...detail.view,state:'paused'}},frame),echoes);
  const later={...detail,animationTime:1.15,view:{state:'playing',event:data.events[1]}};
  assert.deepEqual(fretboardEchoes(score,later,fretboardFrame(score,later,null)),[]);
});

test('a picked change lands immediately, with a brief lifted echo instead of a false slide',()=>{
  const score=fixture();delete score.measures[0].events[1].notes[0].technique;
  const data=timeline(score,60),plan=voicePlan(data,{sustain:'timed'});
  const at=time=>{
    const detail={timeline:data,plan,animationTime:time,view:{state:'playing',event:data.events[time<1?0:1]}};
    return {frame:fretboardFrame(score,detail,null),echoes:fretboardEchoes(score,detail,fretboardFrame(score,detail,null))};
  };
  assert.deepEqual(at(.99).echoes,[]);
  assert.equal(at(1.03).frame[0].fret,9);
  assert.equal(at(1.03).echoes.length,3);
  assert.ok(at(1.03).echoes.every(e=>e.kind==='move'&&e.fret>=5&&e.fret<=9));
  assert.ok(at(1.03).echoes.some(e=>e.lift<0));
  assert.deepEqual(at(1.12).echoes,[]);
});

test('echoes cannot bridge a seek, a rest, a chord or a stopped selection',()=>{
  const score=fixture();delete score.measures[0].events[1].notes[0].technique;
  let data=timeline(score,60),plan=voicePlan(data,{sustain:'timed'});
  const at=(time,extra={})=>{const detail={timeline:data,plan,animationTime:time,view:{state:'playing',event:data.events.at(-1)},...extra};
    return fretboardEchoes(score,detail,fretboardFrame(score,detail,null));};
  assert.deepEqual(at(1.03,{echoSince:1}),[],'a seek cannot invent a hop from the previous session');
  assert.deepEqual(at(1.03,{view:{state:'stopped'}}),[]);
  score.measures[0].events.splice(1,0,{id:'rest',kind:'rest',duration:'1/8',notes:[]});
  data=timeline(score,60);plan=voicePlan(data,{sustain:'timed'});assert.deepEqual(at(1.53),[]);
  score.measures[0].events.splice(1,1);score.measures[0].events[0].notes.push({id:'bass',string:5,fret:3});
  data=timeline(score,60);plan=voicePlan(data,{sustain:'timed'});assert.deepEqual(at(1.03),[]);
});

test('bend afterimages keep the physical fret, and vibrato does not multiply markers',()=>{
  const score=fixture();score.measures[0].events=[{id:'bend',kind:'notes',duration:'1/1',notes:[{
    id:'bent',string:2,fret:9,bend:{semitones:2,reachRatio:.5,release:false},vibrato:{depth:28,rate:5,delay:0}}]}];
  const data=timeline(score,60),plan=voicePlan(data,{sustain:'timed'});
  const detail={timeline:data,plan,animationTime:.8,view:{state:'playing',event:data.events[0]}};
  const frame=fretboardFrame(score,detail,null),echoes=fretboardEchoes(score,detail,frame);
  assert.ok(echoes.length>0&&echoes.length<=4);assert.ok(echoes.every(e=>e.fret===9&&e.kind==='bend'&&e.bend<frame[0].bend));
  const settled={...detail,animationTime:2.5};assert.deepEqual(fretboardEchoes(score,settled,fretboardFrame(score,settled,null)),[]);
});

test('hammer and pull echoes remain distinct from continuous pitch slides',()=>{
  for(const kind of ['hammer','pull']){
    const score=fixture();score.measures[0].events[1].notes[0].technique={type:kind,fromNoteId:'a'};
    if(kind==='pull'){score.measures[0].events[0].notes[0].fret=9;score.measures[0].events[1].notes[0].fret=5;}
    const data=timeline(score,60),plan=voicePlan(data,{sustain:'timed'});
    const detail={timeline:data,plan,animationTime:1.03,view:{state:'playing',event:data.events[1]}};
    const frame=fretboardFrame(score,detail,null),echoes=fretboardEchoes(score,detail,frame);
    assert.equal(frame[0].fret,kind==='hammer'?9:5);assert.equal(echoes.length,3);
    assert.ok(echoes.every(e=>e.kind===kind));
  }
});
