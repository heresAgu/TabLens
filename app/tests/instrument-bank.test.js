import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {chooseBankSample, bankVoicePlan, validateBank, steelBodyGain} from '../web/instrument-bank.js';
import {newScore, portable, importScore, validate} from '../web/core.js';
import {voicePlan} from '../web/playback.js';

test('steel chooses the played string and real velocity layer; electric follows its SFZ key zone', () => {
  const steel = [{string:1,midi:64,layer:'soft',take:0}, {string:1,midi:64,layer:'normal',take:0},
    {string:2,midi:64,layer:'normal',take:0}, {string:1,midi:64,layer:'strong',take:0}];
  assert.equal(chooseBankSample(steel,64,1,40).layer,'soft');
  assert.equal(chooseBankSample(steel,64,2,70).string,2);
  assert.equal(chooseBankSample(steel,64,1,100).layer,'strong');
  const electric = [0,1,2,3].map(take => ({midi:64,recordedString:1,keyLow:63,keyHigh:65,layer:'normal',take}));
  electric.push({midi:65,recordedString:3,keyLow:66,keyHigh:69,layer:'normal',take:0});
  assert.equal(chooseBankSample(electric,65,3,70,2).midi,64);
  assert.equal(chooseBankSample(electric,65,3,100,6).take,2);
});

function sweepData() {
  return {bpm:120,total:.75,events:[0,1,2].map(index => ({id:'e'+index,start:index*.25,duration:.25,
    midi:index===2?[62,64]:[60,64],strings:[2,1],noteIds:['n'+index+'b','n'+index+'e'],
    dynamics:['soft','soft'],strum:{direction:index%2?'up':'down',spreadBeats:.08}}))};
}

test('steel B3 connects only natural same-note fast strokes and keeps timing, changes and loop boundaries', () => {
  const data=sweepData(),original=voicePlan(data,{sustain:'natural'},()=>3);
  const snapshot=structuredClone(original);
  const plan=bankVoicePlan(original,data,{}, {steelSustain:true});
  assert.deepEqual(original,snapshot);
  assert.deepEqual(plan.map(v=>v.start),original.map(v=>v.start));
  assert.deepEqual(plan.map(v=>v.volume),original.map(v=>v.volume));
  assert.ok(plan.find(v=>v.noteId==='n0b').end>original.find(v=>v.noteId==='n0b').end);
  assert.equal(plan.find(v=>v.noteId==='n1b').end,original.find(v=>v.noteId==='n1b').end);
  assert.ok(plan.every(v=>v.bodyBoost));
  const timed=voicePlan(data,{sustain:'timed'},()=>3);
  assert.deepEqual(bankVoicePlan(timed,data,{}, {steelSustain:true}).map(v=>v.end),timed.map(v=>v.end));
  const loop=bankVoicePlan(voicePlan(data,{sustain:'natural',loop:true},()=>3),data,{loop:true},{steelSustain:true});
  assert.ok(loop.every(v=>v.end<=data.total));
  assert.equal(steelBodyGain(.04),1);assert.equal(steelBodyGain(.3),1.55);assert.equal(steelBodyGain(.8),1);
});

test('round-robin choices survive rebuilding the same playback plan after pause', () => {
  const data=sweepData(),plan=voicePlan(data,{sustain:'natural'},()=>3);
  const first=bankVoicePlan(plan,data),resumed=bankVoicePlan(plan,data);
  assert.deepEqual(first.map(v=>v.take),resumed.map(v=>v.take));
  assert.deepEqual(first.filter(v=>v.string===1).map(v=>v.take),[0,1,2]);
});

test('sound choice is portable and legacy scores remain valid', () => {
  const score=newScore('Tone',{instrument:'steel'});
  assert.equal(importScore(portable(score)).instrument,'steel');
  delete score.instrument;assert.equal(validate(score).instrument,undefined);
  score.instrument='unknown';assert.throws(()=>validate(score),/音色/);
});

test('optional manifests reject remote and unsafe audio URLs', () => {
  const manifest={schema:'tablens.instrument.v1',id:'steel',samples:[{midi:64,frequency:330,string:1,
    layer:'normal',take:0,url:'/audio/instruments/steel/E4.wav'}]};
  validateBank(manifest,'steel');
  manifest.samples[0].url='https://example.com/E4.wav';
  assert.throws(()=>validateBank(manifest,'steel'),/映射/);
});

for (const [id, expected] of [['steel',375],['electric',120]]) {
  const file=new URL(`../web/audio/instruments/${id}/manifest.json`,import.meta.url);
  test(`${id} installed pack has complete playable mappings`,{skip:!existsSync(file)&&'可选音源未安装'},()=>{
    const manifest=validateBank(JSON.parse(readFileSync(file,'utf8')),id);
    assert.equal(manifest.samples.length,expected);
    if(id==='steel')for(let string=1;string<=6;string++)for(let fret=0;fret<=20;fret++){
      const midi=[64,59,55,50,45,40][string-1]+fret;
      const sample=chooseBankSample(manifest.samples,midi,string,70);
      assert.equal(sample.string,string);assert.ok(Math.abs(sample.midi-midi)<=1);
    }
    for(const sample of manifest.samples)assert.ok(existsSync(new URL('../web'+sample.url,import.meta.url)));
  });
}
