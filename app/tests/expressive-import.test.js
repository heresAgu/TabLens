import test from 'node:test';

test('every complete JSON example in the Agent template remains importable with full bars',async()=>{
  const {readFile}=await import('node:fs/promises'),{fraction}=await import('../web/core.js');
  const md=await readFile(new URL('../../AGENT_IMPORT_TEMPLATE.md',import.meta.url),'utf8');
  const examples=[...md.matchAll(/~~~json\s*\n([\s\S]*?)\n~~~/g)];
  assert(examples.length>=2);
  for(const [,json]of examples) {
    const score=importScore(JSON.parse(json));validate(score);
    for(const m of score.measures)assert(Math.abs(m.events.reduce((a,e)=>a+fraction(e.duration),0)-1)<1e-10);
  }
});

import assert from 'node:assert/strict';
import {importScore,validate,newScore,insertMeasure} from '../web/core.js';
import {setGraceBefore,setBend} from '../web/ornaments.js';
import {setNoteTie,pruneTies} from '../web/ties.js';
import {bendPreset,bendPoints,bendError} from '../web/bend.js';
import {timeline,voicePlan} from '../web/playback.js';
const n=(string,fret,extra={})=>({string,fret,...extra});
const e=(duration,...notes)=>({duration,notes});
const draft=events=>({format:'tablens.agent.v1',metadata:{title:'演奏记号',tempo_bpm:120,time_signature:[4,4],capo:0},
  measures:events.map((events,i)=>({number:i+1,events}))});
test('Agent ornaments and exact tuplets survive import and preserve the main beat',()=>{
  const score=importScore(draft([[
    e('3/4',n(3,12,{graceBefore:{fret:10},vibrato:true})),
    e('1/12',n(2,13)),e('1/12',n(2,15)),e('1/12',n(1,12))
  ]]));
  const note=score.measures[0].events[0].notes[0];
  assert.equal(note.graceBefore.articulation,'slide');
  assert.equal(note.graceBefore.string,3);
  assert.equal(note.vibrato.depth,28);
  const data=timeline(score,120);
  assert.equal(data.total,2);
  assert.equal(data.events[0].start,0);
  const chain=voicePlan(data,{sustain:'timed'}).find(v=>v.isGrace);
  assert(chain.start<0&&chain.transitions[0].graceSlide);
});
test('ties preserve one attack, raised pitch and independent chord partners across bars',()=>{
  const score=importScore(draft([
    [e('1',n(1,10,{bend:{type:'bend',semitones:3}}),n(2,13))],
    [e('1/2',n(1,10,{tie:true,bend:{points:[{at:0,semitones:3},{at:.25,semitones:3},{at:1,semitones:0}]}}),n(2,13)),
     e('1/2',n(1,12))]
  ]));
  const source=score.measures[0].events[0].notes[0],target=score.measures[1].events[0].notes[0];
  assert.equal(target.tieFromNoteId,source.id);
  const before=structuredClone(score);
  assert.throws(()=>setBend(score,score.measures[1].events[0].id,target.id,bendPreset('bend',3)),/起点/);
  assert.deepEqual(score,before,'invalid continuation curves must not alter the saved tie');
  const plan=voicePlan(timeline(score,120),{sustain:'timed'});
  assert(!plan.some(v=>v.noteId===target.id));
  const chain=plan.find(v=>v.noteId===source.id);
  assert.equal(chain.end,3);
  assert.deepEqual(chain.transitions.map(t=>t.midi),[77,74]);
  assert.equal(plan.filter(v=>v.string===2).length,2);
  const excerpt=voicePlan(timeline(score,120,{from:1,to:1}),{sustain:'timed'});
  const start=excerpt.find(v=>v.noteId===target.id);
  assert.equal(start.start,0);
  assert.equal(start.transitions[0].at,0);
  assert.equal(start.transitions[0].midi,77);
});
test('tie without a new curve inherits pitch and changing its source prunes the stale connection',()=>{
  const score=importScore(draft([[e('1/2',n(2,10,{bend:{type:'prebend',semitones:3}})),e('1/2',n(2,10,{tie:true}))]]));
  const plan=voicePlan(timeline(score,120),{sustain:'timed'});
  assert.equal(plan.length,1);assert.equal(plan[0].end,2);
  assert.equal(plan[0].transitions[0].at,0);assert.equal(plan[0].transitions[0].midi,72);
  const copy=insertMeasure(score,score.measures[0].id,'after',true);
  assert.equal(copy.events[1].notes[0].tieFromNoteId,copy.events[0].notes[0].id);
  score.measures[0].events[0].notes[0].fret=11;
  assert.equal(pruneTies(score),1);validate(score);
});
test('curve bends accept large bends and keep legacy timing unchanged',()=>{
  const score=newScore();
  score.measures[0].events=[{id:'a',kind:'notes',duration:'1/2',notes:[{id:'n',string:1,fret:10}]}];
  setBend(score,'a','n',bendPreset('repeat',4));
  const plan=voicePlan(timeline(score,120),{sustain:'timed'});
  assert.deepEqual(plan[0].transitions.map(t=>t.midi),[78,74,78,74]);
  setBend(score,'a','n',{semitones:2,reachRatio:.35,release:true});
  assert.deepEqual(bendPoints(score.measures[0].events[0].notes[0].bend).map(p=>p.at),[0,.35,.65,.9,1]);
  const before=structuredClone(score);
  assert.throws(()=>setBend(score,'a','n',{points:[{at:0,semitones:0},{at:1,semitones:7}]}),/0–6/);
  assert.deepEqual(score,before);
});
test('Agent rejects invalid ties, fake fields and unsafe curves at their exact location',()=>{
  assert.throws(()=>importScore(draft([[e('1/4',n(1,10,{tie:true}))]])),/第1小节.*前一位置/);
  assert.throws(()=>importScore(draft([[e('1/4',n(1,10)),e('1/4',n(1,11,{tie:true}))]])),/同弦同品/);
  assert.throws(()=>importScore(draft([[e('1/4',n(1,10,{bend:{points:[{at:0,semitones:0},{at:0,semitones:2},{at:1,semitones:2}]}}))]])),/递增/);
  assert.throws(()=>importScore(draft([[e('1/4',n(1,10,{graceBefore:{string:2,fret:8}}))]])),/同一根弦/);
  assert.throws(()=>importScore(draft([[e('1/4',n(1,10,{vibrato:{rate:10}}))]])),/揉弦/);
  assert.throws(()=>importScore(draft([[e('1/4',n(1,10,{bend:{points:[{at:0,semitones:0,foo:1},{at:1,semitones:2}]}}))]])),/推弦点/);
  assert.throws(()=>importScore(draft([[e('1/99999999',n(1,10))]])),/duration/);
});
test('new grace defaults to slide; explicit picked grace and saved legacy bends stay explicit',()=>{
  const score=newScore();score.measures[0].events=[{id:'a',kind:'notes',duration:'1/4',notes:[{id:'n',string:3,fret:12}]}];
  setGraceBefore(score,'a','n',{string:3,fret:10});assert.equal(score.measures[0].events[0].notes[0].graceBefore.articulation,'slide');
  setGraceBefore(score,'a','n',{string:2,fret:10,articulation:'pick'});
  assert.equal(importScore(JSON.parse(JSON.stringify(score))).measures[0].events[0].notes[0].graceBefore.articulation,'pick');
});
