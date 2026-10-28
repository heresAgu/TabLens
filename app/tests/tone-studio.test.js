import test from 'node:test';
import assert from 'node:assert/strict';
import {ampSettings,validateAmp,STUDIO_PRESETS} from '../web/amp-settings.js';
import {newScore,portable,importScore} from '../web/core.js';

test('studio source, independent effects and amp bypass survive the real score export/import path',()=>{
  const score=newScore('Tone round trip');score.instrument='electric';
  score.electricAmp={...structuredClone(STUDIO_PRESETS['studio-space'].settings),ampEnabled:false,cabinet:'none'};
  const before=structuredClone(score.measures),loaded=importScore(JSON.parse(JSON.stringify(portable(score))));
  assert.deepEqual(loaded.electricAmp,score.electricAmp);assert.deepEqual(loaded.measures,before);
  loaded.electricAmp.chorus.depth=70;
  assert.equal(STUDIO_PRESETS['studio-space'].settings.chorus.depth,48);
});

test('old scores keep their exact amp defaults while unsupported source and effect settings are rejected',()=>{
  assert.deepEqual(ampSettings(),{style:'clean',drive:55,brightness:50});
  const base=structuredClone(STUDIO_PRESETS['studio-clear'].settings);
  for(const patch of [{source:'https://example.com/bank'},{engine:'unknown'},{style:'lead-soft'},
    {chorus:{enabled:true,mix:31,rateHz:.8,depth:45}},{chorus:{enabled:true,mix:10,rateHz:NaN,depth:45}},
    {ampEnabled:'false'},{delay:{enabled:true,timeMs:310,feedback:100,mix:10}}]){
    assert.throws(()=>validateAmp({...base,...patch}));
  }
  assert.throws(()=>validateAmp({style:'clean',drive:55,brightness:50,cabinet:'none'}));
});


test('pickup choices survive portable songs without rewriting amp controls or notes',async()=>{
  const {ELECTRIC_SOURCE_INFO,sourceForModel}=await import('../web/electric-sources.js');
  for(const source of Object.keys(ELECTRIC_SOURCE_INFO)){
    const score=newScore('Pickup round trip');score.instrument='electric';
    score.electricAmp={...structuredClone(STUDIO_PRESETS['studio-lead'].settings),source};
    const copy=importScore(JSON.parse(JSON.stringify(portable(score))));
    assert.deepEqual(copy.electricAmp,score.electricAmp);assert.deepEqual(copy.measures,score.measures);
  }
  assert.equal(sourceForModel('lespaul','electric-tele'),'electric-lespaul-neck');
  assert.equal(sourceForModel('telecaster','electric-lespaul-bridge'),'electric-tele-bridge');
  assert.equal(sourceForModel('fsbs','electric-lespaul-neck'),'electric-direct');
  assert.equal(sourceForModel('lespaul','electric-tele',id=>id==='electric-lespaul-bridge'),'electric-lespaul-bridge');
  assert.equal(sourceForModel('lespaul','electric-tele',()=>false),null);
});
