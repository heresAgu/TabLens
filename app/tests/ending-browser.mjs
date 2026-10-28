import assert from 'node:assert/strict';
import {mkdir, readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {control} from './controls.mjs';

const browser=await chromium.launch({headless:true,args:['--mute-audio'],
  executablePath:process.env.TABLENS_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
const fixture={schema:'tablens.score',version:1,id:'ending-ui-check',title:'Ending check',
  tempo:120,capo:0,timeSignature:[4,4],tuningMidi:[64,59,55,50,45,40],sources:[],
  instrument:'electric',sustain:'timed',measures:[
    {id:'first',number:1,events:[
      {id:'a',kind:'notes',duration:'1/8',notes:[{id:'na',string:3,fret:9}]},
      {id:'r1',kind:'rest',duration:'1/8',notes:[]},
      {id:'b',kind:'notes',duration:'1/4',notes:[{id:'nb',string:2,fret:8}]}
    ]},
    {id:'last',number:2,events:[
      {id:'c',kind:'notes',duration:'1/4',notes:[{id:'nc',string:1,fret:7}]},
      {id:'r2',kind:'rest',duration:'1/4',notes:[]}
    ]}
  ]};
try {
  const page=await browser.newPage({viewport:{width:1440,height:950}}),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/api/samples',route=>route.fulfill({contentType:'application/json',body:'[]'}));
  // Check the actual save request without writing a test score to the user's library.
  let saved;
  await page.route('**/api/library/save',route=>{
    saved=route.request().postDataJSON();
    return route.fulfill({contentType:'application/json',body:JSON.stringify({record:{id:'ending-test-memory',
      filename:'ending-test.tablens.json',revision:'test-revision'}})});
  });
  await page.goto(process.env.TABLENS_TEST_URL||'http://127.0.0.1:8765');
  await page.waitForFunction(()=>document.querySelector('#score-title').value.length>0);
  async function open(score){
    await page.locator('#file-input').setInputFiles({name:'ending.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(score))});
    await page.waitForFunction(title=>document.querySelector('#score-title').value===title,score.title);
  }
  await open(fixture);
  assert.equal(await control(page,'#sustain').inputValue(),'timed');
  assert.equal(await control(page,'#ending-sustain').inputValue(),'natural');
  await control(page,'#ending-sustain').selectOption('timed');
  await control(page,'#undo').click();
  assert.equal(await control(page,'#ending-sustain').inputValue(),'natural');
  await control(page,'#redo').click();
  assert.equal(await control(page,'#ending-sustain').inputValue(),'timed');
  await control(page,'#ending-sustain').selectOption('inherit');
  await page.reload();
  await page.waitForFunction(()=>document.querySelector('#score-title').value==='Ending check');
  assert.equal(await control(page,'#ending-sustain').inputValue(),'inherit');
  await control(page,'#ending-sustain').selectOption('natural');
  await control(page,'#save-file').click();
  await page.waitForFunction(()=>document.querySelector('#save-status').textContent.includes('已保存到乐谱库'));
  assert.equal(saved.score.endingSustain,'natural');
  assert.equal(saved.score.sustain,'timed');
  assert.deepEqual(saved.score.measures,fixture.measures.map(measure=>({...measure,originalNumber:measure.number})));
  const downloadPromise=page.waitForEvent('download');
  await control(page,'#export-file').click();
  const exported=JSON.parse(await readFile(await (await downloadPromise).path(),'utf8'));
  assert.equal(exported.endingSustain,'natural');
  assert.equal(exported.sustain,'timed');
  await open({...exported,id:'ending-reopened',title:'Ending reopened'});
  assert.equal(await control(page,'#ending-sustain').inputValue(),'natural');
  await page.locator('.tab-cell[data-note="nc"]').first().click();
  await control(page,'#event-sustain').selectOption('timed');
  const override=await page.evaluate(async()=>{
    const {getDraft}=await import('/drafts.js');return (await getDraft('ending-reopened')).measures[1].events[0].sustain;
  });
  assert.equal(override,'timed');
  await control(page,'#undo').click();

  const legacy=structuredClone(fixture);
  legacy.id='ending-unify';legacy.title='Ending unify';
  legacy.sustain='natural';legacy.endingSustain='timed';
  legacy.electricAmp={style:'overdrive',drive:42,brightness:50,
    delay:{enabled:true,timeMs:310,feedback:18,mix:9},reverb:{enabled:true,mix:6}};
  for(const measure of legacy.measures)for(const event of measure.events)
    event.sustain=event.id==='c'?'timed':'natural';
  await open(legacy);
  const stored=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('tablens.workspace.v1')));
  const before=await stored(),expected=structuredClone(before.measures);
  assert.equal(await page.locator('#clear-solo-sustain').textContent(),'采用旋律自动收音');
  await control(page,'#clear-solo-sustain').click();
  let unified=await stored();
  assert.equal(unified.sustain,'adaptive');assert.equal(unified.endingSustain,'natural');
  assert.deepEqual(unified.measures,expected);assert.deepEqual(unified.electricAmp,legacy.electricAmp);
  await control(page,'#undo').click();
  const undone=await stored();
  assert.equal(undone.sustain,'natural');assert.equal(undone.endingSustain,'timed');
  assert.deepEqual(undone.measures,before.measures);
  await control(page,'#redo').click();
  assert.deepEqual((await stored()).measures,expected);
  await page.reload();
  await page.waitForFunction(()=>document.querySelector('#score-title').value==='Ending unify');
  unified=await stored();
  assert.equal(unified.sustain,'adaptive');assert.equal(unified.endingSustain,'natural');
  assert.deepEqual(unified.measures,expected);assert.deepEqual(unified.electricAmp,legacy.electricAmp);
  const unifiedDownload=page.waitForEvent('download');await control(page,'#export-file').click();
  const unifiedExport=JSON.parse(await readFile(await(await unifiedDownload).path(),'utf8'));
  assert.equal(unifiedExport.sustain,'adaptive');assert.equal(unifiedExport.endingSustain,'natural');
  assert.deepEqual(unifiedExport.measures,expected);
  await open({...unifiedExport,id:'ending-unified-reopened',title:'Unified reopened'});
  await page.locator('.tab-cell[data-note="nc"]').first().click();
  assert.equal(await control(page,'#event-sustain').inputValue(),'timed');
  await control(page,'#event-sustain').selectOption('inherit');
  assert.equal(await control(page,'#event-sustain').inputValue(),'inherit');
  assert.match(await page.locator('#event-sustain option[value="inherit"]').textContent(),/自然延音.*曲末/);
  await page.locator('.tab-cell[data-note="na"]').first().click();
  await control(page,'#event-sustain').selectOption('inherit');
  assert.match(await page.locator('#event-sustain option[value="inherit"]').textContent(),/自动.*落点延音/);
  assert.match(await page.locator('#event-sustain').getAttribute('title'),/后面有停顿/);

  const result=await page.evaluate(async fixture=>{
    const {timeline,voicePlan,Player}=await import('/playback.js');
    const {createElectricInstrument}=await import('/electric.js');
    const data=timeline(fixture,120),summaries=[];
    const energy=(samples,begin,end)=>{
      const region=samples.subarray(Math.round(begin*44100),Math.round(end*44100));
      return region.reduce((sum,n)=>sum+n*n,0)/region.length;
    };
    const signals=[];
    for(const endingSustain of ['timed','natural']){
      const context=new OfflineAudioContext(2,44100*3,44100),instrument=createElectricInstrument();
      instrument.setAmp({style:'overdrive',drive:55,brightness:50});
      await instrument.prepare(context,data.events);
      const options={sustain:'timed',endingSustain},plan=instrument.shapePlan(voicePlan(data,options,instrument.naturalDuration),data,options);
      for(const voice of plan)instrument(context,voice.midi,.1+voice.start,voice.end-voice.start,
        voice.volume,voice.string,{velocity:voice.velocity,take:voice.take,transitions:voice.transitions});
      const signal=(await context.startRendering()).getChannelData(0);signals.push(signal);
      let peak=0;for(const sample of signal){if(!Number.isFinite(sample))throw Error('Nonfinite signal');peak=Math.max(peak,Math.abs(sample));}
      summaries.push({endingSustain,tailEnergy:energy(signal,2.2,2.7),peak});
    }
    // Isolate the old phrase on the left and the next phrase on the right.
    // This exposes lingering old-string audio instead of hiding it in a mix.
    const {createGuitarInstrument}=await import('/guitar.js');
    const {DIRECT_PROFILE}=await import('/electric.js');
    const {importScore,applyMelodySustain}=await import('/core.js');
    const adaptiveScore=importScore({metadata:{capo:0},measures:[
      {number:1,events:[
        {duration:'1/16',notes:[{string:6,fret:0}]},
        {duration:'1/16',notes:[{string:3,fret:7}]},
        {duration:'1/4',notes:[{string:1,fret:9}]},
        {duration:'1/4',kind:'rest',notes:[]}]},
      {number:2,events:[
        {duration:'1/16',notes:[{string:2,fret:7}]},
        {duration:'1/16',notes:[{string:3,fret:9}]},
        {duration:'1/2',notes:[{string:1,fret:12}]}]}
    ]});
    applyMelodySustain(adaptiveScore);
    const phrase=timeline(adaptiveScore,120),oldIds=new Set(phrase.events.slice(0,3).flatMap(event=>event.noteIds));
    const phraseAudio=[];
    for(const sustain of ['timed','adaptive']){
      const context=new OfflineAudioContext(2,44100*5,44100),sampler=createGuitarInstrument(()=>{},DIRECT_PROFILE);
      const merger=context.createChannelMerger(2),buses=[context.createGain(),context.createGain()];
      buses.forEach((bus,index)=>{bus.channelCount=1;bus.channelCountMode='explicit';bus.connect(merger,0,index)});
      merger.connect(context.destination);
      await sampler.prepare(context,phrase.events);
      const plan=sampler.shapePlan(voicePlan(phrase,{sustain,endingSustain:'natural'},sampler.naturalDuration),phrase,{sustain});
      for(const voice of plan)sampler(context,voice.midi,.1+voice.start,voice.end-voice.start,voice.volume,voice.string,
        {velocity:voice.velocity,take:voice.take,release:voice.release,transitions:voice.transitions,
          destination:buses[oldIds.has(voice.noteId)?0:1]});
      const output=await context.startRendering();
      phraseAudio.push({sustain,pause:energy(output.getChannelData(0),1,1.2),
        oldAfterNext:energy(output.getChannelData(0),1.45,1.6),ending:energy(output.getChannelData(1),3,3.5)});
    }
    let earlyDifference=0;
    for(let i=0;i<44100;i++)earlyDifference=Math.max(earlyDifference,Math.abs(signals[0][i]-signals[1][i]));
    let clock=0;const calls=[],updates=[];
    const sound=(context,midi,when,duration,volume,string,options)=>{
      const call={midi,when,duration,offset:options.offset,stopped:false};calls.push(call);return()=>{call.stopped=true};
    };
    sound.naturalDuration=()=>3;
    const player=new Player(state=>updates.push(state),sound);
    player.context={get currentTime(){return clock}};player.audio=async()=>player.context;
    await player.play(data,{sustain:'timed',endingSustain:'natural'});
    clock=.8;player.schedule();clock=2.3;player.schedule();player.tick();
    const tailState=updates.at(-1),finish=player.finish;
    player.pause();const before=calls.length;
    await player.play(data);
    const resumed=calls.slice(before).map(call=>({...call}));
    player.stop();const cancelled=calls.slice(before).every(call=>call.stopped);
    // Preview must use the ending exception for both ordinary and ornamented notes.
    const preview=async bend=>{
      const score=structuredClone(fixture),event=score.measures[1].events[0];
      if(bend)event.notes[0].bend={semitones:1,reachRatio:.3,release:false};
      const before=calls.length;
      await player.preview([71],[1],'timed',[],{score,event,bpm:120});
      const length=calls[before].duration;player.stop();return length;
    };
    const previewLengths=[];
    for(const index of [0,2]){
      const event=adaptiveScore.measures[0].events[index],before=calls.length;
      await player.preview([64],[event.notes[0].string],'adaptive',[],{score:adaptiveScore,event,bpm:120});
      previewLengths.push(calls[before].duration);player.stop();
    }
    return {summaries,phraseAudio,earlyDifference,tailState,finish,resumed,cancelled,previewLengths,
      preview:[await preview(false),await preview(true)]};
  },fixture);
  assert.ok(result.summaries.every(item=>item.peak>0&&item.peak<1));
  assert.ok(result.summaries[0].tailEnergy<1e-10);
  assert.ok(result.summaries[1].tailEnergy>1e-8);
  assert.ok(result.earlyDifference<1e-6);
  assert.equal(result.tailState.state,'playing');assert.equal(result.tailState.tail,true);
  assert.equal(result.finish,4);assert.equal(result.resumed.length,1);
  assert.ok(result.resumed[0].offset>1);assert.equal(result.cancelled,true);
  assert.deepEqual(result.preview,[3,3]);
  assert.deepEqual(result.previewLengths,[.125,1.025]);
  assert.equal(result.phraseAudio[0].pause,0);
  assert.ok(result.phraseAudio[1].pause>1e-9,'Adaptive landing must survive the written pause');
  assert.equal(result.phraseAudio[1].oldAfterNext,0,'Old phrase must stop beneath the new fast notes');
  assert.ok(result.phraseAudio[1].ending>1e-9);
  await control(page,'#ending-sustain').selectOption('natural');
  await mkdir('app/.runtime/ending-check',{recursive:true});
  for(const theme of ['light','dark']){
    await page.evaluate(theme=>window.TabLensTheme.setTheme(theme),theme);
    await page.waitForTimeout(250);
    await page.screenshot({path:`app/.runtime/ending-check/${theme}.png`});
  }
  assert.deepEqual(errors,[]);
  console.log('PASS: ending UI/save/export, adaptive defaults/undo/redo/reopen preserving overrides, visible suggestions, isolated real phrase tails, next-phrase damping, loop boundaries, transport and matching preview.');
  console.log(JSON.stringify({ending:result.summaries,adaptive:result.phraseAudio}));
} finally {await browser.close()}
