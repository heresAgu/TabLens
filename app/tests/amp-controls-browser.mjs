import assert from 'node:assert/strict';
import {readFile,mkdir} from 'node:fs/promises';
import {chromium} from 'playwright';
import {control} from './controls.mjs';
import {ampPreset,STUDIO_PRESETS} from '../web/amp-settings.js';
const browser=await chromium.launch({headless:true,args:['--mute-audio'],executablePath:process.env.TABLENS_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
try{
  const page=await browser.newPage({viewport:{width:1440,height:950}}),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/api/samples',route=>route.fulfill({contentType:'application/json',body:'[]'}));
  await page.goto(process.env.TABLENS_TEST_URL||'http://127.0.0.1:8765');
  await page.waitForFunction(()=>document.querySelector('#score-title').value.length);
  const audio=await page.evaluate(async()=>{
    const {createElectricInstrument}=await import('/electric.js'),{ampPreset}=await import('/amp-settings.js');
    const chord={midi:[40,47,52,55,59,64],strings:[6,5,4,3,2,1],dynamics:Array(6).fill(100)},results=[];
    const render=async settings=>{
      const context=new OfflineAudioContext(2,48000*3,48000),sound=createElectricInstrument();sound.setAmp(settings);
      await sound.prepare(context,[chord]);
      for(let i=0;i<6;i++)sound(context,chord.midi[i],.1+i*.006,1.5,.16*1.35/Math.sqrt(6),chord.strings[i],{velocity:100});
      const values=(await context.startRendering()).getChannelData(0);let peak=0,power=0;
      for(const x of values){if(!Number.isFinite(x))throw Error('Nonfinite amp output');peak=Math.max(peak,Math.abs(x));power+=x*x;}
      return {peak,rms:Math.sqrt(power/values.length),tail:sound.tailDuration(),values};
    };
    for(const preset of ['clear','light','warm','rock']){
      const value=await render(ampPreset(preset));results.push({preset,peak:value.peak,rms:value.rms});
    }
    const base=ampPreset('warm');base.delay.enabled=false;base.reverb.enabled=false;
    const full=await render(base),half=await render({...base,level:50}),muted=await render({...base,level:0});
    const ratio=half.rms/full.rms;
    const extremes=[];
    for(const style of ['clean','overdrive','rock'])for(const drive of [0,100])for(const value of [0,100])for(const cabinet of ['british','modern']){
      const result=await render({...base,style,cabinet,drive,brightness:50,tone:{bass:value,middle:value,treble:value,presence:value}});
      extremes.push({style,drive,value,cabinet,peak:result.peak,rms:result.rms,tail:result.tail});
    }
    return {results,ratio,muted:muted.peak,extremes};
  });
  console.log('Audio:',JSON.stringify(audio));
  assert.ok(audio.results.every(result=>result.rms>.002&&result.peak<.98));
  assert.ok(Math.abs(audio.ratio-.5)<1e-4);assert.equal(audio.muted,0);
  assert.ok(audio.extremes.every(result=>result.peak<.98),'Extreme tone controls must not clip');
  assert.ok(audio.extremes.filter(result=>result.cabinet==='modern').every(result=>result.tail>1),'Cabinet tails must survive with delay and reverb disabled');
  if(process.argv.includes('--audio-only')){assert.deepEqual(errors,[]);process.exitCode=0;}
  else{
    const fixture={schema:'tablens.score',version:1,id:'amp-controls-check',title:'Amp Controls Check',instrument:'electric',
      tempo:60,timeSignature:[4,4],tuningMidi:[64,59,55,50,45,40],capo:0,sustain:'natural',sources:[],measures:[
        {id:'c-first',number:1,events:[{id:'c-one',kind:'notes',duration:'1',notes:[{id:'nc-one',string:3,fret:9}]}]},
        {id:'c-last',number:2,events:[{id:'c-two',kind:'notes',duration:'1',sustain:'timed',notes:[{id:'nc-last',string:2,fret:12}]}]}
      ]};
    await page.locator('#file-input').setInputFiles({name:'controls.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(fixture))});
    await page.waitForFunction(()=>document.querySelector('#score-title').value==='Amp Controls Check');
    const stored=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('tablens.workspace.v1')));
    const notes=(await stored()).measures;
    const slider=async(id,value,change=true)=>page.locator('#amp-'+id).evaluate((input,{value,change})=>{
      input.value=value;input.dispatchEvent(new Event('input',{bubbles:true}));if(change)input.dispatchEvent(new Event('change',{bubbles:true}));
    },{value,change});
    await page.click('#amp-open');await page.locator('[data-preset-id=studio-lead]').click();
    const {presetRef,...parameters}=(await stored()).electricAmp;assert.deepEqual(parameters,STUDIO_PRESETS['studio-lead'].settings);assert.equal(await page.locator('#amp-drive-value').textContent(),'5.2');
    await slider('bass',55,false);await slider('bass',60,false);await slider('bass',65);
    await page.click('#amp-close');await page.click('#undo');assert.equal((await stored()).electricAmp.tone.bass,47);
    await page.click('#redo');assert.equal((await stored()).electricAmp.tone.bass,65);
    await page.click('#play');await page.waitForFunction(()=>document.querySelector('#play').textContent.includes('暂停'));
    await page.evaluate(()=>{window.sampleCuts=0;const stop=AudioBufferSourceNode.prototype.stop;AudioBufferSourceNode.prototype.stop=function(...args){window.sampleCuts++;return stop.apply(this,args)}});
    await page.click('#amp-open');await slider('middle',62);await slider('level',75);
    await page.selectOption('#amp-cabinet','modern');await page.uncheck('#amp-delay-enabled');
    assert.equal((await stored()).electricAmp.reverb.enabled,true);
    await page.check('#amp-delay-enabled');await slider('delay-time',360);await slider('delay-feedback',22);await slider('delay-mix',12);
    await page.uncheck('#amp-reverb-enabled');assert.equal((await stored()).electricAmp.delay.enabled,true);
    assert.equal(await page.evaluate(()=>window.sampleCuts),0);assert.match(await page.locator('#play').textContent(),/暂停/);
    await page.click('#amp-close');await page.click('#stop');assert.deepEqual((await stored()).measures,notes);
    await page.click('#amp-open');await page.click('#amp-save-preset');await page.fill('#tone-name','我的独奏测试');await page.click('#tone-name-confirm');await page.waitForFunction(()=>!document.querySelector('#tone-name-dialog').open);
    const presetId=await page.evaluate(()=>JSON.parse(localStorage.getItem('tablens.workspace.v1')).electricAmp.presetRef.id);assert.match(presetId,/^saved:/);
    const expected=(await stored()).electricAmp;
    await page.click('#amp-close');const download=page.waitForEvent('download');await page.click('#export-file');
    const exported=JSON.parse(await readFile(await(await download).path(),'utf8'));assert.deepEqual(exported.electricAmp,expected);
    await page.reload();await page.waitForFunction(()=>document.querySelector('#score-title').value==='Amp Controls Check');
    await page.click('#amp-open');assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('tablens.workspace.v1')).electricAmp.presetRef.id),presetId);
    page.once('dialog',dialog=>dialog.accept());await page.click('#amp-delete-preset');
    await page.waitForFunction(()=>document.querySelector('#amp-message').textContent.includes('回收站'));assert.equal(await page.locator('[data-preset-id="'+presetId+'"]').count(),0);
    assert.deepEqual((await stored()).electricAmp,expected);await page.click('#amp-close');
    await control(page,'#clear-solo-sustain').click();
    let state=await stored();assert.equal(state.sustain,'adaptive');assert.equal(state.endingSustain,'natural');
    assert.deepEqual(state.measures,notes);assert.deepEqual(state.electricAmp,expected);
    await page.click('#practice-close');await page.locator('.tab-cell[data-note="nc-last"]').first().click();
    await control(page,'#event-sustain').selectOption('inherit');
    assert.equal(await control(page,'#event-sustain').inputValue(),'inherit');
    assert.match(await page.locator('#event-sustain option[value="inherit"]').textContent(),/自然延音.*曲末/);
    await control(page,'#event-sustain').selectOption('timed');
    assert.match(await page.locator('#event-sustain').getAttribute('title'),/覆盖/);
    await mkdir('app/.runtime/amp-controls-check',{recursive:true});
    await page.click('#amp-open');
    for(const theme of ['dark','light']){
      await page.evaluate(theme=>window.TabLensTheme.setTheme(theme),theme);await page.waitForTimeout(300);
      await page.screenshot({path:`app/.runtime/amp-controls-check/${theme}.png`});
    }
    assert.deepEqual(errors,[]);
    console.log('PASS: real tone/output controls, preset round-trip, independent effects, undo, live edits, saved presets and clear solo sustain.');
  }
}finally{await browser.close();}
