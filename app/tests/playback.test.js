import test from 'node:test';
import assert from 'node:assert/strict';
import {importScore,renumberMeasures,applyMelodySustain,portable} from '../web/core.js';
import {timeline, pitches, voicePlan} from '../web/playback.js';

const score = () => importScore({metadata: {tempo_bpm: 80, capo: 6}, measures: [{number: 2, events: [
  {duration: '1/8', notes: [{string: 1, fret: 0}, {string: 5, fret: 2}]},
  {duration: '3/16', notes: [{string: 2, fret: 3}]},
  {kind: 'rest', duration: '1/16', notes: []}
]}]});
test('chord shares one onset; tuning/capo and dotted durations affect playback', () => {
  const data = timeline(score(), 80);
  assert.deepEqual(data.events[0].midi, [70, 53]);
  assert.equal(data.events[0].start, 0);
  assert.equal(data.events[0].duration, 0.375);
  assert.equal(data.events[1].start, 0.375);
  assert.equal(data.events[1].duration, 0.5625);
  assert.deepEqual(data.events[2].midi, []);
  assert.equal(data.total, 1.125);
});
test('missing timing is rejected with a position, never guessed', () => {
  const value = score(); value.measures[0].events[1].duration = null;
  assert.throws(() => timeline(value, 80), error => error.eventId === 'm1-e2' && /节奏/.test(error.message));
});
test('unknown fret and empty positions do not turn into open strings or rests', () => {
  const value = score(), event = value.measures[0].events[0];
  event.notes[0].fret = null;
  assert.throws(() => pitches(value, event), /未知品位/);
  event.notes = []; event.kind = 'unknown';
  assert.throws(() => timeline(value, 80), /空位置/);
});
test('practice speed changes time without altering frets or chord groups', () => {
  const value = score(), before = structuredClone(value);
  assert.equal(timeline(value, 40).total, 2 * timeline(value, 80).total);
  assert.deepEqual(value, before);
  assert.throws(() => timeline(value, 0), /速度/);
});
test('practice range validates only included notes and resets their onset', () => {
  const value = score();
  value.measures.unshift({id: 'unknown-bar', number: 1, events: [{id: 'unknown-event', kind: 'unknown', duration: null, notes: []}]});
  renumberMeasures(value);
  assert.throws(() => timeline(value, 80), /节奏/);
  const excerpt = timeline(value, 80, {from: 1, to: 1});
  assert.equal(excerpt.events[0].measure, 2);
  assert.equal(excerpt.events[0].start, 0);
  assert.equal(excerpt.total, 1.125);
  assert.throws(() => timeline(value, 80, {from: 1, to: 0}), /范围/);
});
test('natural tails cross other strings and rests, but end at the next same-string note', () => {
  const data = {total: 1, events: [
    {start: 0, duration: 0.25, midi: [40, 64], strings: [6, 1]},
    {start: 0.25, duration: 0.25, midi: [59], strings: [2]},
    {start: 0.5, duration: 0.25, midi: [], strings: []},
    {start: 0.75, duration: 0.25, midi: [42], strings: [6]}
  ]};
  const before = structuredClone(data);
  const notes = voicePlan(data, {sustain: 'natural'}, () => 4);
  assert.equal(notes.find(n => n.midi === 40).end, 0.75);
  assert.equal(notes.find(n => n.midi === 64).end, 4);
  assert.equal(notes.find(n => n.midi === 59).end, 4.25);
  assert.deepEqual(data, before);
  const loop = voicePlan(data, {sustain: 'natural', loop: true}, () => 4);
  assert.ok(loop.every(n => n.end <= data.total));
});
test('per-position articulation overrides the global setting without changing musical time', () => {
  const data = {total: 1, events: [
    {start: 0, duration: 0.5, midi: [40], strings: [6], sustain: 'timed'},
    {start: 0.5, duration: 0.5, midi: [64], strings: [1], sustain: 'natural'}
  ]};
  const plan = voicePlan(data, {sustain: 'natural'}, () => 2);
  assert.equal(plan[0].end, 0.5);
  assert.equal(plan[1].end, 2.5);
  assert.equal(voicePlan(data, {sustain: 'timed'}, () => 2)[1].end, 2.5);
});

test('natural ending extends only the final sounding position, including a final chord and trailing rest', () => {
  const data = {total: 2, endsScore: true, events: [
    {start: 0, duration: .5, midi: [55], strings: [3]},
    {start: .5, duration: .5, midi: [], strings: []},
    {start: 1, duration: .5, midi: [59, 64], strings: [2, 1]},
    {start: 1.5, duration: .5, midi: [], strings: []}
  ]};
  const before = structuredClone(data);
  const plan = voicePlan(data, {sustain: 'timed', endingSustain: 'natural'}, () => 4);
  assert.deepEqual(plan.map(v => v.end), [.5, 5, 5]);
  assert.deepEqual(plan.map(v => v.start), [0, 1, 1]);
  assert.deepEqual(data, before);
});

test('explicit per-position sustain wins over ending rules; inherit preserves the global rule', () => {
  const data = {total: 1, endsScore: true, events: [{start: 0, duration: 1, midi: [64], strings: [1]}]};
  const options = {sustain: 'timed', endingSustain: 'natural'};
  assert.equal(voicePlan(data, options, () => 4)[0].end, 4);
  data.events[0].sustain = 'timed';
  assert.equal(voicePlan(data, options, () => 4)[0].end, 1);
  data.events[0].sustain = 'natural';
  assert.equal(voicePlan(data, {...options, endingSustain: 'timed'}, () => 4)[0].end, 4);
  delete data.events[0].sustain;
  assert.equal(voicePlan(data, {...options, endingSustain: 'inherit'}, () => 4)[0].end, 1);
  assert.equal(voicePlan(data, {sustain: 'natural', endingSustain: 'timed'}, () => 4)[0].end, 1);
  assert.deepEqual(voicePlan({total: 1, endsScore: true, events: [{start: 0, duration: 1, midi: []}]}, options), []);
});

test('ending rules do not apply to a loop or an excerpt that ends inside the score', () => {
  const data = {total: 2, endsScore: true, events: [
    {start: 0, duration: 1, midi: [64], strings: [1]},
    {start: 1, duration: 1, midi: [], strings: []}
  ]};
  assert.equal(voicePlan(data, {sustain: 'timed', endingSustain: 'natural', loop: true}, () => 4)[0].end, 1);
  assert.equal(voicePlan(data, {sustain: 'natural', endingSustain: 'timed', loop: true}, () => 4)[0].end, 2);
  assert.equal(voicePlan({...data, endsScore: false}, {sustain: 'timed', endingSustain: 'natural'}, () => 4)[0].end, 1);
});

test('timeline identifies the actual score ending when playing ranges and starting mid-score', () => {
  const value = importScore({measures: [1, 2].map(number => ({number, events: [
    {duration: '1/4', notes: [{string: 1, fret: number}]}
  ]}))});
  assert.equal(timeline(value, 80).endsScore, true);
  assert.equal(timeline(value, 80, {from: 0, to: 0}).endsScore, false);
  const lastId = value.measures[1].events[0].id;
  assert.equal(timeline(value, 80, {from: 0, to: 1, startEventId: lastId}).endsScore, true);
});

test('a final connected technique keeps one attack and extends only its release', () => {
  const data = {total: 1, endsScore: true, events: [
    {start: 0, duration: .5, midi: [64], strings: [1], noteIds: ['source']},
    {start: .5, duration: .5, midi: [66], strings: [1], noteIds: ['target'],
      techniques: [{type: 'hammer', fromNoteId: 'source'}]}
  ]};
  const plan = voicePlan(data, {sustain: 'timed', endingSustain: 'natural'}, () => 4);
  assert.equal(plan.length, 1);
  assert.equal(plan[0].start, 0);
  assert.equal(plan[0].end, 4.5);
  assert.equal(plan[0].transitions[0].type, 'hammer');
  assert.equal(plan[0].transitions[0].at, .5);
});

test('enabling adaptive melody sustain preserves explicit choices, score content and amp settings', () => {
  const value = importScore({metadata:{tempo_bpm:120,capo:0},measures:[{number:1,events:[
    {duration:'1/16',notes:[{string:6,fret:0}]},
    {duration:'1/16',notes:[{string:2,fret:3}]},
    {duration:'1/16',kind:'rest',notes:[]},
    {duration:'1/2',notes:[{string:3,fret:7}]},
    {duration:'1/8',notes:[{string:1,fret:5},{string:2,fret:5}],chordName:'Am',
      strum:{direction:'down',spreadBeats:.08}},
    {duration:'1/4',kind:'rest',notes:[]}
  ]}]});
  value.sustain='natural';value.endingSustain='timed';
  const events=value.measures[0].events;
  events.forEach(event=>{event.sustain=event.notes.length?'natural':'timed';});
  events[4].sustain='timed';
  value.electricAmp={style:'overdrive',drive:42,brightness:50,delay:{enabled:true,timeMs:310,feedback:18,mix:9}};
  const before=structuredClone(value),expected=structuredClone(value);
  expected.sustain='adaptive';expected.endingSustain='natural';
  assert.equal(applyMelodySustain(value),6);
  assert.deepEqual(value,expected); // Nothing else in the score or amp is rewritten.
  const reopened=importScore(JSON.parse(JSON.stringify(portable(value))));
  assert.deepEqual(reopened,expected);
  assert.equal(before.measures[0].events[0].sustain,'natural');
});

test('unifying sustain preserves hammer, pull and slide connections across timed positions', () => {
  for (const type of ['hammer','pull','slide']) {
    const value=importScore({measures:[{number:1,events:[
      {duration:'1/16',notes:[{string:1,fret:type==='pull'?7:5}]},
      {duration:'1/16',notes:[{string:1,fret:type==='pull'?5:7}]},
      {duration:'1/4',notes:[{string:2,fret:3}]}
    ]}]});
    const [source,target]=value.measures[0].events;
    target.notes[0].technique={type,fromNoteId:source.notes[0].id,...(type==='slide'?{ratio:.2}:{})};
    source.sustain='natural';target.sustain='natural';
    applyMelodySustain(value);
    delete source.sustain;delete target.sustain;
    const plan=voicePlan(timeline(value,120),value,()=>4);
    assert.equal(plan.length,2);
    assert.equal(plan[0].end,.25);
    assert.equal(plan[0].transitions[0].type,type);
    assert.equal(plan[0].transitions[0].at,.125);
    assert.equal(plan[1].end,4.25);
  }
});
