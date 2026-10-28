import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {ampSettings,ampDefaults,ampCabinet,ampSpace,neuralDriveDb,ampTone,ampLevel,ampEffects,AMP_PRESETS,ampPreset} from '../web/amp-settings.js';
import {createNeuralAmp} from '../web/neural-amp.js';
import {compensationDb} from '../web/electric-amp.js';
import {newScore,portable,importScore,validate} from '../web/core.js';
import {validateBank} from '../web/instrument-bank.js';

test('legacy scores use clean at 55; amp settings round-trip without altering notes or dynamics',()=>{
  const score=newScore('Electric',{instrument:'electric'});
  assert.deepEqual(ampSettings(score.electricAmp),{style:'clean',drive:55,brightness:50});
  const original=structuredClone(score.measures);
  score.electricAmp={style:'rock',drive:61,brightness:42};
  const reopened=importScore(portable(score));
  assert.deepEqual(reopened.electricAmp,score.electricAmp);assert.deepEqual(reopened.measures,original);
  for(const value of [null,{}, {style:'other',drive:55,brightness:50},
    {style:'rock',drive:NaN,brightness:50},{style:'rock',drive:101,brightness:50},
    {style:'rock',drive:50,brightness:-1},{style:'rock',drive:'55',brightness:50}]) {
    score.electricAmp=value;assert.throws(()=>validate(score),/音箱/);
  }
});

test('amp output compensation covers all controls and interpolates the measured grid',()=>{
  const table=JSON.parse(readFileSync(new URL('../web/audio/electric-amp-calibration.json',import.meta.url),'utf8'));
  for(const style of ['clean','overdrive','rock']) {
    for(const row of table.presets[style])assert.ok(Math.abs(compensationDb(table,style,row.drive,row.brightness)-row.gainDb)<1e-9);
    for(const drive of [0,12.5,55,87.5,100])for(const brightness of [0,25,50,75,100])
      assert.ok(Number.isFinite(compensationDb(table,style,drive,brightness)));
  }
});

test('auditioned neural presets retain independent drive, cabinet and space across save/reopen',()=>{
  const score=newScore('Lead',{instrument:'electric'}),original=structuredClone(score.measures);
  for(const style of ['lead-soft','lead-modern']){
    score.electricAmp=ampDefaults(style);
    assert.equal(neuralDriveDb(score.electricAmp),style==='lead-soft'?-6:0);
    assert.equal(ampCabinet(score.electricAmp),style==='lead-soft'?'british':'modern');
    assert.deepEqual(ampSpace(score.electricAmp),{enabled:true,amount:50});
    score.electricAmp.cabinet='modern';score.electricAmp.space={enabled:false,amount:73};
    const reopened=importScore(portable(score));
    assert.deepEqual(reopened.electricAmp,score.electricAmp);assert.deepEqual(reopened.measures,original);
    const copy=ampSettings(reopened.electricAmp);copy.space.amount=12;
    assert.equal(reopened.electricAmp.space.amount,73);
  }
  for(const fields of [{cabinet:'other'},{space:null},{space:{enabled:1,amount:50}},
    {space:{enabled:true,amount:101}},{space:{enabled:true,amount:'50'}}]){
    score.electricAmp={...ampDefaults('lead-soft'),...fields};assert.throws(()=>validate(score),/音箱/);
  }
});

test('neural compensation covers both independently selectable cabinets and all controls',()=>{
  const table=JSON.parse(readFileSync(new URL('../web/audio/neural-amp-calibration.json',import.meta.url),'utf8'));
  assert.equal(table.sampleRate,48000);
  for(const style of ['lead-soft','lead-modern'])for(const cabinet of ['british','modern']){
    const key=style+':'+cabinet;
    for(const row of table.presets[key])assert.ok(Math.abs(compensationDb(table,key,row.drive,row.brightness)-row.gainDb)<1e-9);
    for(const drive of [0,12.5,50,87.5,100])for(const brightness of [0,25,50,75,100])
      assert.ok(Number.isFinite(compensationDb(table,key,drive,brightness)));
  }
});

test('a capture never silently runs at the wrong sample rate',async()=>{
  await assert.rejects(()=>createNeuralAmp({sampleRate:44100}),/48 kHz/);
});

const direct=new URL('../web/audio/instruments/electric-direct/manifest.json',import.meta.url);
test('editable amp presets preserve tone, output and independent effects without changing the score',()=>{
  const score=newScore('Controls',{instrument:'electric'}),notes=structuredClone(score.measures);
  for(const id of Object.keys(AMP_PRESETS)){
    score.electricAmp=ampPreset(id);assert.deepEqual(importScore(portable(score)).electricAmp,score.electricAmp);
    assert.deepEqual(score.measures,notes);assert.ok(ampTone(score.electricAmp).middle>=0);assert.equal(ampLevel(score.electricAmp),100);
  }
  const warm=ampPreset('warm'),copy=ampPreset('warm');copy.tone.bass=0;assert.equal(warm.tone.bass,48);
  for(const fields of [{tone:{bass:50,middle:50,treble:50}},{tone:{bass:101,middle:50,treble:50,presence:50}},
    {level:-1},{delay:{enabled:true,timeMs:900,feedback:18,mix:9}},{delay:{enabled:true,timeMs:310,feedback:61,mix:9}},
    {reverb:{enabled:true,mix:31}}])assert.throws(()=>ampSettings({...warm,...fields}),/音箱/);
});
test('independent delay and reverb retain the exact legacy wet levels until explicitly edited',()=>{
  const legacy=ampDefaults('lead-soft'),effects=ampEffects(legacy);
  assert.deepEqual(effects.delay,{enabled:true,timeMs:310,feedback:18,mix:10.5});
  assert.deepEqual(effects.reverb,{enabled:true,mix:6.5});
  assert.equal(ampEffects({...legacy,delay:{...effects.delay,enabled:false}}).reverb.enabled,true);
  assert.equal(ampEffects({...legacy,reverb:{...effects.reverb,enabled:false}}).delay.enabled,true);
  assert.deepEqual(ampTone(legacy),{bass:50,middle:50,treble:50,presence:50});assert.equal(ampLevel(legacy),100);
});
test('installed direct bank has all 120 recordings and the cabinet', {skip:!existsSync(direct)&&'未安装可选电吉他效果采样'},()=>{
  const bank=validateBank(JSON.parse(readFileSync(direct,'utf8')),'electric-direct');
  assert.equal(bank.samples.length,120);
  for(const sample of bank.samples)assert.ok(existsSync(new URL('../web'+sample.url,import.meta.url)));
  assert.ok(existsSync(new URL('../web/audio/instruments/electric-direct/cabinet.wav',import.meta.url)));
});
