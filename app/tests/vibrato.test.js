import test from 'node:test';
import assert from 'node:assert/strict';
import {newScore,importScore,portable,insertMeasure,validate} from '../web/core.js';
import {setBend,setGraceBefore,setVibrato,pruneOrnaments} from '../web/ornaments.js';
import {timeline,voicePlan} from '../web/playback.js';
import {VIBRATO_PRESETS,vibratoCurve,scheduleVibrato} from '../web/vibrato.js';
import {vibratoCurve as acceptedCurve} from '../../experiments/electric-effects/solo-audio.mjs';
import {reviewSnapshot} from '../web/review.js';

function fixture(){
  const score=newScore('揉弦');score.capo=0;score.sustain='timed';score.endingSustain='timed';
  score.measures[0].events=[
    {id:'a',kind:'notes',duration:'1/2',notes:[{id:'a1',string:2,fret:10},{id:'a2',string:6,fret:0}]},
    {id:'b',kind:'notes',duration:'1/2',notes:[{id:'b1',string:2,fret:12}]}
  ];return score;
}

test('standard vibrato retains the exact curve of the previously auditioned C experiment',()=>{
  const standard=VIBRATO_PRESETS.standard;
  assert.deepEqual(standard,{depth:28,rate:5,delay:.28});
  for(const duration of [.15,1.23,3])assert.deepEqual(vibratoCurve(standard,duration),acceptedCurve(standard,duration));
});

test('per-note vibrato round-trips and copies without changing a chord partner or musical timing',()=>{
  const score=fixture(),before=structuredClone(score.measures[0].events);
  setVibrato(score,'a','a1',VIBRATO_PRESETS.standard);validate(score);
  const saved=importScore(JSON.parse(JSON.stringify(portable(score))));
  assert.deepEqual(saved.measures[0].events[0].notes[0].vibrato,VIBRATO_PRESETS.standard);
  assert.deepEqual(saved.measures[0].events[0].notes[1],before[0].notes[1]);
  assert.equal(saved.measures[0].events[0].duration,before[0].duration);
  const copied=insertMeasure(saved,saved.measures[0].id,'after',true);
  copied.events[0].notes[0].vibrato.depth=45;
  assert.equal(saved.measures[0].events[0].notes[0].vibrato.depth,28);
  setVibrato(saved,'a','a1',null);assert.equal(saved.measures[0].events[0].notes[0].vibrato,undefined);
});

test('invalid and open-string vibrato are rejected atomically; pruning preserves valid grace and bend',()=>{
  const score=fixture();setVibrato(score,'a','a1',VIBRATO_PRESETS.standard);
  for(const settings of [{depth:0,rate:5,delay:.28},{depth:28,rate:20,delay:.28},{depth:28,rate:5,delay:NaN}]){
    assert.throws(()=>setVibrato(score,'a','a1',settings),/揉弦/);
    assert.deepEqual(score.measures[0].events[0].notes[0].vibrato,VIBRATO_PRESETS.standard);
  }
  assert.throws(()=>setVibrato(score,'a','a2',VIBRATO_PRESETS.standard),/非空弦/);
  setBend(score,'a','a1',{semitones:1,reachRatio:.35,release:false});
  setGraceBefore(score,'a','a1',{string:2,fret:8,leadBeats:.125,articulation:'pick'});
  const note=score.measures[0].events[0].notes[0];note.vibrato.depth=1000;
  assert.equal(pruneOrnaments(score),1);assert.ok(note.bend);assert.ok(note.graceBefore);validate(score);
});

test('vibrato windows wait for bend arrival, end before release and leave other strings unchanged',()=>{
  const score=fixture();setBend(score,'a','a1',{semitones:2,reachRatio:.35,release:true});
  setVibrato(score,'a','a1',VIBRATO_PRESETS.standard);
  const data=timeline(score,60),plan=voicePlan(data,score,()=>4),voice=plan.find(v=>v.noteId==='a1');
  assert.equal(voice.vibratos[0].begin,.7);
  assert.equal(voice.vibratos[0].end,1.3);
  assert.equal(voice.end,2);assert.equal(data.total,4);
  assert.equal(plan.find(v=>v.noteId==='a2').vibratos,undefined);
  assert.deepEqual(voice.transitions.map(t=>t.type),['bend','bend']);
});

test('legato windows belong to each target note and never restart the picked chain',()=>{
  const score=fixture(),[source,target]=score.measures[0].events;
  setVibrato(score,'a','a1',VIBRATO_PRESETS.standard);
  setVibrato(score,'b','b1',VIBRATO_PRESETS.light);
  target.notes[0].technique={type:'slide',fromNoteId:source.notes[0].id,ratio:.2};
  const plan=voicePlan(timeline(score,60),score,()=>4),voice=plan.find(v=>v.noteId==='a1');
  assert.equal(plan.length,2);
  assert.equal(voice.transitions[0].type,'slide');
  assert.equal(voice.vibratos.length,2);
  assert.ok(voice.vibratos[0].end<2);
  assert.ok(Math.abs(voice.vibratos[1].begin-2.28)<1e-10);
  assert.ok(voice.vibratos[1].end<=voice.end);
});

test('short notes stay short and cannot be stretched merely to fit a vibrato',()=>{
  const score=fixture();score.measures[0].events[0].duration='1/16';
  setVibrato(score,'a','a1',VIBRATO_PRESETS.standard);
  const plan=voicePlan(timeline(score,120),score,()=>4),voice=plan.find(v=>v.noteId==='a1');
  assert.equal(voice.end,.125);assert.equal(voice.vibratos,undefined);
});

test('review marks vibrato changes without invalidating unchanged legacy confirmations',()=>{
  const score=fixture(),measure=score.measures[0],before=reviewSnapshot(measure);
  assert.ok(!before.includes('vibrato'));
  setVibrato(score,'a','a1',VIBRATO_PRESETS.standard);
  assert.notEqual(reviewSnapshot(measure),before);
  setVibrato(score,'a','a1',null);assert.equal(reviewSnapshot(measure),before);
});

test('resuming vibrato retains its original phase and envelope instead of repeating the attack',()=>{
  const config={...VIBRATO_PRESETS.standard,begin:.28,end:2.28},calls=[];
  scheduleVibrato({setValueCurveAtTime:(curve,when,duration)=>calls.push({curve,when,duration})},[config],
    {when:10,offset:.917,duration:1.5});
  assert.equal(calls.length,1);assert.equal(calls[0].when,10);
  const time=.917-.28;
  assert.ok(Math.abs(calls[0].curve[0]-28*Math.sin(2*Math.PI*5*time))<1e-5);
  assert.ok(Math.abs(calls[0].duration-(2.28-.917))<1e-10);
  assert.ok(Math.abs(calls[0].curve.at(-1))<1e-10);
});
