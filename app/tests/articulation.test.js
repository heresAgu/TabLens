import test from 'node:test';
import assert from 'node:assert/strict';
import {importScore,applyMelodySustain} from '../web/core.js';
import {timeline,voicePlan,scoreArticulations} from '../web/playback.js';

function phrase() {
  const score=importScore({metadata:{tempo_bpm:120,capo:0},measures:[
    {number:1,events:[
      {duration:'1/16',notes:[{string:6,fret:0}]},
      {duration:'1/16',notes:[{string:3,fret:7}]},
      {duration:'1/4',notes:[{string:1,fret:9}]},
      {duration:'1/4',kind:'rest',notes:[]}
    ]},
    {number:2,events:[
      {duration:'1/16',notes:[{string:2,fret:7}]},
      {duration:'1/16',notes:[{string:3,fret:9}]},
      {duration:'1/2',notes:[{string:1,fret:12}]}
    ]}
  ]});
  applyMelodySustain(score);return score;
}

test('adaptive melody lets a landing ring through its pause and clears it as the next phrase starts',()=>{
  const score=phrase(),data=timeline(score,120),plan=voicePlan(data,score,()=>4);
  const [first,second,landing]=plan;
  assert.equal(first.end,.125);assert.equal(second.end,.25);
  assert.ok(landing.end>1.2,'Landing survives well beyond its written .75-second end');
  assert.ok(landing.end<=data.events[4].start+.025,'No long old-string tail under the new phrase');
  assert.ok(landing.release>=.08,'Landing has a smooth release rather than the short-note gate');
  assert.ok(plan.at(-1).end>data.total,'The actual ending decays naturally');
});

test('barlines do not define phrase endings and shifting them leaves playback unchanged',()=>{
  const score=phrase(),before=voicePlan(timeline(score,120),score,()=>4);
  const moved=structuredClone(score);
  moved.measures[0].events.push(moved.measures[1].events.shift());
  const after=voicePlan(timeline(moved,120),moved,()=>4);
  assert.deepEqual(after,before);
  const edge=scoreArticulations(moved,120).get(moved.measures[0].events.at(-1).id);
  assert.equal(edge.kind,'flow','A short note at the barline is still a passing note');
});

test('automatic held notes yield immediately to a new note on the same string',()=>{
  const score=phrase();score.measures[1].events[0].notes[0].string=1;
  const data=timeline(score,120),plan=voicePlan(data,score,()=>4);
  assert.equal(plan[2].end,data.events[4].start);
});

test('manual damping and natural ringing take precedence over automatic suggestions',()=>{
  const score=phrase(),events=score.measures[0].events;
  events[0].sustain='natural';events[2].sustain='timed';
  const plan=voicePlan(timeline(score,120),score,()=>4);
  assert.equal(plan[0].end,4);assert.equal(plan[2].end,.75);
  assert.equal(plan[2].release,undefined);
});

test('tempo and relative length distinguish rapid passages from slow held notes',()=>{
  const score=importScore({measures:[{number:1,events:[1,2,3,4].map(fret=>({
    duration:'1/8',notes:[{string:1,fret}]
  }))}]});
  const event=score.measures[0].events[1];
  assert.equal(scoreArticulations(score,120).get(event.id).kind,'flow');
  assert.equal(scoreArticulations(score,50).get(event.id).kind,'held');
  // A relatively long landing still stands out at a fast tempo.
  event.duration='1/4';
  score.measures[0].events[0].duration='1/16';score.measures[0].events[2].duration='1/16';
  score.measures[0].events[3].duration='1/16';
  assert.equal(scoreArticulations(score,180).get(event.id).kind,'held');
});

test('practice excerpts use full-score hints, but cannot spill held tails past a loop boundary',()=>{
  const score=phrase(),whole=timeline(score,120),excerpt=timeline(score,120,{from:0,to:0});
  assert.deepEqual(excerpt.events[2].articulation,whole.events[2].articulation);
  const plan=voicePlan(excerpt,{...score,loop:true},()=>4);
  assert.ok(plan.every(note=>note.end<=excerpt.total));
  assert.equal(plan[2].end,excerpt.total);
});

test('adaptive mode preserves continuous strum resonance and independent manual note dynamics',()=>{
  const score=importScore({measures:[{number:1,events:['down','up','down'].map(direction=>({
    duration:'1/8',strum:{direction,spreadBeats:.08},
    notes:[{string:1,fret:0,dynamics:'strong'},{string:5,fret:3}]
  }))}]});
  applyMelodySustain(score);
  const data=timeline(score,120),automatic=voicePlan(data,score,()=>4);
  const natural=voicePlan(data,{...score,sustain:'natural'},()=>4);
  assert.deepEqual(automatic,natural);
});

test('connected techniques inherit a held landing release instead of cutting the chain abruptly',()=>{
  const score=phrase(),[source,target]=score.measures[0].events;
  source.notes[0].string=target.notes[0].string=1;
  source.notes[0].fret=5;target.notes[0].fret=7;target.duration='1/4';
  target.notes[0].technique={type:'hammer',fromNoteId:source.notes[0].id};
  const plan=voicePlan(timeline(score,120),score,()=>4);
  assert.equal(plan[0].transitions[0].type,'hammer');
  assert.ok(plan[0].release>=.08);
  assert.ok(plan[0].end>.6);
});

test('unfinished timing outside a selection does not prevent suggesting its articulation',()=>{
  const score=phrase();score.measures[1].events[1].duration=null;
  assert.ok(scoreArticulations(score,120).get(score.measures[0].events[2].id));
});
