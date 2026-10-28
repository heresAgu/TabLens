import assert from 'node:assert/strict';
import {readFile,mkdir} from 'node:fs/promises';
import {chromium} from 'playwright';
import {control} from './controls.mjs';

const url=process.env.TABLENS_TEST_URL||'http://127.0.0.1:8765';
const browser=await chromium.launch({headless:true,args:['--mute-audio'],
  executablePath:process.env.TABLENS_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
try {
  const page=await browser.newPage({viewport:{width:1440,height:950}}),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/api/samples',route=>route.fulfill({contentType:'application/json',body:'[]'}));
  await page.addInitScript(()=>{
    window.sampleStops=0;
    const stop=AudioBufferSourceNode.prototype.stop;
    AudioBufferSourceNode.prototype.stop=function(...args){window.sampleStops++;return stop.apply(this,args);};
  });
  await page.goto(url);await page.waitForFunction(()=>document.querySelector('#score-title').value.length>0);
  const fixture={schema:'tablens.score',version:1,id:'amp-fixture',title:'Electric Amp Check',instrument:'electric',
    tempo:60,timeSignature:[4,4],tuningMidi:[64,59,55,50,45,40],capo:0,sustain:'natural',sources:[],
    measures:[0,1,2].map(i=>({id:'bar'+i,number:i+1,events:[{id:'event'+i,kind:'notes',duration:'1/1',
      notes:[{id:'note'+i,string:3,fret:9,dynamics:70}]}]}))};
  const open=async value=>{
    await page.locator('#file-input').setInputFiles({name:'amp.tablens.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(value))});
    await page.waitForFunction(title=>document.querySelector('#score-title').value===title,value.title);
  };
  const stored=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('tablens.workspace.v1')));
  const slider=async(id,value,change=true)=>page.locator('#'+id).evaluate((input,{value,change})=>{
    input.value=value;input.dispatchEvent(new Event('input',{bubbles:true}));
    if(change)input.dispatchEvent(new Event('change',{bubbles:true}));
  },{value,change});
  await open(fixture);
  const originalMeasures=(await stored()).measures;
  await page.waitForFunction(()=>!document.querySelector('#amp-open').disabled&&!document.querySelector('#amp-open').hidden);
  await page.click('#amp-open');assert.equal(await page.locator('#amp-drive').inputValue(),'55');
  await page.click('[data-amp-style=overdrive]');assert.equal((await stored()).electricAmp.style,'overdrive');
  await page.click('#amp-close');
  await page.click('#play');await page.waitForFunction(()=>document.querySelector('#play').textContent.includes('暂停'));
  const stops=await page.evaluate(()=>window.sampleStops);
  await page.click('#amp-open');await slider('amp-drive',57,false);await slider('amp-drive',59,false);await slider('amp-drive',63);
  await slider('amp-brightness',42);await page.click('[data-amp-style=rock]');
  assert.match(await page.locator('#play').textContent(),/暂停/);
  assert.equal(await page.evaluate(()=>window.sampleStops),stops,'live amp edits must not cancel playing samples');
  assert.deepEqual((await stored()).electricAmp,{style:'rock',drive:63,brightness:42});
  assert.deepEqual((await stored()).measures,originalMeasures);
  await page.click('#amp-close');await page.click('#play');assert.match(await page.locator('#play').textContent(),/继续/);
  await page.click('#amp-open');await slider('amp-brightness',43);await page.click('#amp-close');
  assert.match(await page.locator('#play').textContent(),/继续/);
  await page.click('#play');await page.waitForFunction(()=>document.querySelector('#play').textContent.includes('暂停'));
  await page.click('#stop');
  await page.click('#amp-open');await slider('amp-drive',75,false);await slider('amp-drive',77,false);await slider('amp-drive',80);
  await page.click('#amp-close');await page.click('#undo');assert.equal((await stored()).electricAmp.drive,63);
  await page.click('#redo');assert.equal((await stored()).electricAmp.drive,80);
  await page.click('#amp-open');assert.equal(await page.locator('#amp-reset').isEnabled(),false);assert.equal((await stored()).electricAmp.drive,80);
  await slider('amp-drive',61);await slider('amp-brightness',42);await page.click('#amp-close');
  const download=page.waitForEvent('download');await page.click('#export-file');
  const exported=JSON.parse(await readFile(await (await download).path(),'utf8'));
  assert.deepEqual(exported.electricAmp,{style:'rock',drive:61,brightness:42});
  await page.reload();await page.waitForFunction(title=>document.querySelector('#score-title').value===title,fixture.title);
  assert.deepEqual((await stored()).electricAmp,exported.electricAmp);
  await control(page,'#instrument').selectOption('guitar');
  await page.click('#practice-close');assert.ok(await page.locator('#amp-open').isVisible());
  await control(page,'#instrument').selectOption('electric');
  await page.click('#amp-open-practice');assert.equal(await page.locator('#amp-drive').inputValue(),'61');
  assert.equal(await page.locator('#practice-dialog').evaluate(dialog=>dialog.open),false);
  await page.click('[data-amp-style=overdrive]');await page.click('#amp-close');
  await page.click('#amp-open');
  await mkdir('app/.runtime/electric-amp-check',{recursive:true});
  for(const theme of ['light','dark']) {
    await page.evaluate(theme=>window.TabLensTheme.setTheme(theme),theme);
    await page.waitForTimeout(220);
    await page.screenshot({path:`app/.runtime/electric-amp-check/${theme}.png`,fullPage:true});
  }
  const audio=await page.evaluate(async()=>{
    const {createElectricInstrument}=await import('/electric.js');
    const instrument=createElectricInstrument();
    const settings={style:'rock',drive:55,brightness:50};instrument.setAmp(settings);
    const context=new OfflineAudioContext(2,44100*3,44100);
    const event={midi:[40,47,52],strings:[6,5,4],dynamics:[100,70,40]};
    await instrument.prepare(context,[event]);
    for(let i=0;i<3;i++)instrument(context,event.midi[i],.1+i*.012,2,.16/Math.sqrt(3),event.strings[i],{velocity:event.dynamics[i]});
    const signal=(await context.startRendering()).getChannelData(0);
    let peak=0,power=0;for(const value of signal){if(!Number.isFinite(value))throw Error('Nonfinite effect signal');peak=Math.max(peak,Math.abs(value));power+=value*value;}
    const sweeps=[];
    for(const style of ['clean','overdrive','rock']) {
      const test=new OfflineAudioContext(2,44100*3,44100),sound=createElectricInstrument();
      sound.setAmp({style,drive:100,brightness:100});
      const chord={midi:[40,47,52,55,59,64],strings:[6,5,4,3,2,1],dynamics:[100,100,100,100,100,100]};
      await sound.prepare(test,[chord]);
      for(let i=0;i<6;i++)sound(test,chord.midi[i],.1+i*.006,2.7,.16*1.35/Math.sqrt(6),chord.strings[i],{velocity:100});
      const low=test.suspend(.35),high=test.suspend(.7),switchStyle=test.suspend(1.1),render=test.startRendering();
      await low;sound.setAmp({style,drive:0,brightness:0});await test.resume();
      await high;sound.setAmp({style,drive:100,brightness:100});await test.resume();
      await switchStyle;sound.setAmp({style:style==='rock'?'overdrive':'rock',drive:55,brightness:50});await test.resume();
      let sweepPeak=0;for(const value of (await render).getChannelData(0)){
        if(!Number.isFinite(value))throw Error('Nonfinite control sweep');sweepPeak=Math.max(sweepPeak,Math.abs(value));
      }
      sweeps.push({style,peak:sweepPeak});
    }
    return {peak,rms:Math.sqrt(power/signal.length),sweeps};
  });
  assert.ok(audio.rms>.005&&audio.peak<.98);assert.deepEqual(errors,[]);
  for(const sweep of audio.sweeps)assert.ok(sweep.peak<.95,'Large live adjustments must not clip: '+sweep.style);
  await page.click('#amp-close');
  await open({...fixture,id:'amp-fixture-2',title:'Electric Amp 2',electricAmp:{style:'clean',drive:12,brightness:77}});
  await page.click('.document-tab[data-tab-id="amp-fixture"] .document-tab-main');
  await page.click('#amp-open');assert.equal(await page.locator('#amp-drive').inputValue(),'61');
  assert.equal(await page.locator('#amp-brightness').inputValue(),'42');await page.click('#amp-close');
  await page.route('**/audio/instruments/electric-direct/manifest.json',route=>route.fulfill({status:404,body:'missing'}));
  await page.reload();await page.waitForFunction(title=>document.querySelector('#score-title').value===title,fixture.title);
  assert.equal(await page.locator('#instrument').inputValue(),'electric');assert.ok(await page.locator('#amp-open').isEnabled());
  await page.click('#amp-open');assert.equal(await page.locator('#amp-controls').evaluate(fieldset=>fieldset.disabled),true);
  assert.equal(await page.locator('#amp-drive').inputValue(),'61');
  assert.equal(await page.evaluate(async()=>((await (await import('/drafts.js')).getDraft('amp-fixture')).electricAmp.drive)),61);
  console.log('PASS: default 55, live controls without sample cancellation, grouped undo, pause/resume, export/reload, tone dock, themes and missing-pack fallback.',JSON.stringify(audio));
}finally{await browser.close();}
