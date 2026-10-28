import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {control} from './controls.mjs';
import {ampDefaults} from '../web/amp-settings.js';

const url=process.env.TABLENS_TEST_URL||'http://127.0.0.1:8765';
const browser=await chromium.launch({headless:true,args:['--mute-audio'],
  executablePath:process.env.TABLENS_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
const report={};
try{
  const page=await browser.newPage({viewport:{width:1440,height:950}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/api/samples',route=>route.fulfill({contentType:'application/json',body:'[]'}));
  await page.addInitScript(()=>{
    window.sampleCuts=0;
    const stop=AudioBufferSourceNode.prototype.stop;
    AudioBufferSourceNode.prototype.stop=function(when){
      if(when===undefined||when<=this.context.currentTime+.01)window.sampleCuts++;
      return stop.apply(this,arguments);
    };
  });
  const response=await page.goto(url),policy=response.headers()['content-security-policy'];
  assert.ok(policy.includes("'wasm-unsafe-eval'")&&!policy.includes("'unsafe-eval'"));
  await page.waitForFunction(()=>document.querySelector('#score-title').value.length>0);
  const fixture={schema:'tablens.score',version:1,id:'neural-fixture',title:'Neural Amp Check',instrument:'electric',
    tempo:60,timeSignature:[4,4],tuningMidi:[64,59,55,50,45,40],capo:0,sustain:'timed',endingSustain:'timed',sources:[],
    measures:[0,1,2].map(i=>({id:'nbar'+i,number:i+1,events:[{id:'nevent'+i,kind:'notes',duration:'1/1',
      notes:[{id:'nnote'+i,string:2,fret:10,dynamics:80}]}]}))};
  const open=async score=>{
    await page.locator('#file-input').setInputFiles({name:'neural.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(score))});
    await page.waitForFunction(title=>document.querySelector('#score-title').value===title,score.title);
  };
  const stored=()=>page.evaluate(async()=>((await import('/drafts.js')).getDraft('neural-fixture')));
  const slider=async(id,value,change=true)=>page.locator('#'+id).evaluate((input,{value,change})=>{
    input.value=value;input.dispatchEvent(new Event('input',{bubbles:true}));if(change)input.dispatchEvent(new Event('change',{bubbles:true}));
  },{value,change});
  await open(fixture);await page.waitForFunction(()=>!document.querySelector('[data-amp-style="lead-soft"]').disabled);
  await page.locator('#amp-captures').evaluate(node=>{node.open=true});
  const originalMeasures=(await stored()).measures;
  await page.click('#play');await page.waitForFunction(()=>document.querySelector('#play').textContent.includes('暂停'));
  const beforeLoad=await page.evaluate(()=>window.sampleCuts);
  await page.click('#amp-open');await page.click('[data-amp-style="lead-soft"]');
  await page.waitForFunction(()=>document.querySelector('#sound-status').textContent.includes('采集过载 · 英式已就绪'));
  assert.equal(await page.evaluate(()=>window.sampleCuts),beforeLoad,'First neural model load must preserve the current note');
  assert.deepEqual((await stored()).electricAmp,ampDefaults('lead-soft'));
  assert.deepEqual((await stored()).measures,originalMeasures);
  await page.click('#amp-more summary');assert.equal(await page.locator('#amp-space-enabled').isChecked(),true);
  await page.click('#amp-close');
  await page.waitForFunction(()=>document.querySelector('#play').textContent.includes('暂停'));
  assert.match(await page.locator('#sound-status').textContent(),/采集过载.*英式.*就绪/);
  const cuts=await page.evaluate(()=>window.sampleCuts);
  await page.click('#amp-open');await slider('amp-drive',44);await slider('amp-brightness',41);
  await page.selectOption('#amp-cabinet','modern');await page.uncheck('#amp-space-enabled');await page.check('#amp-space-enabled');
  await slider('amp-space-amount',29,false);await slider('amp-space-amount',30);
  assert.equal(await page.evaluate(()=>window.sampleCuts),cuts,'Live tone edits must not cancel samples');
  assert.match(await page.locator('#play').textContent(),/暂停/);
  const chosen={style:'lead-soft',drive:44,brightness:41,cabinet:'modern',space:{enabled:true,amount:30}};
  assert.deepEqual((await stored()).electricAmp,chosen);
  await page.click('[data-amp-style="lead-soft"]');assert.deepEqual((await stored()).electricAmp,chosen,'Clicking the selected preset must not reset custom controls');
  await page.click('#amp-close');await page.click('#play');assert.match(await page.locator('#play').textContent(),/继续/);
  await page.click('#play');await page.waitForFunction(()=>document.querySelector('#play').textContent.includes('暂停'));await page.click('#stop');
  await page.click('#undo');assert.equal((await stored()).electricAmp.space.amount,50);await page.click('#redo');assert.deepEqual((await stored()).electricAmp,chosen);
  const download=page.waitForEvent('download');await page.click('#export-file');
  const exported=JSON.parse(await readFile(await(await download).path(),'utf8'));assert.deepEqual(exported.electricAmp,chosen);
  await page.reload();await page.waitForFunction(()=>document.querySelector('#score-title').value==='Neural Amp Check');
  assert.deepEqual((await stored()).electricAmp,chosen);
  await page.click('#amp-open');await page.locator('#amp-captures').evaluate(node=>{node.open=true});
  await page.click('[data-amp-style="lead-modern"]');assert.deepEqual((await stored()).electricAmp,ampDefaults('lead-modern'));
  if(!await page.locator('#amp-more').evaluate(el=>el.open))await page.click('#amp-more summary');
  await slider('amp-space-amount',72);await page.click('#amp-reset');assert.deepEqual((await stored()).electricAmp,ampDefaults('lead-modern'));
  await mkdir('app/.runtime/neural-amp-check',{recursive:true});
  for(const theme of ['light','dark']){
    await page.evaluate(theme=>window.TabLensTheme.setTheme(theme),theme);
    await page.waitForTimeout(300);
    await page.screenshot({path:`app/.runtime/neural-amp-check/${theme}.png`,fullPage:true});
  }
  await page.click('#amp-close');await control(page,'#instrument').selectOption('guitar');await page.click('#practice-close');
  assert.ok(await page.locator('#amp-open').isHidden());await control(page,'#instrument').selectOption('electric');
  await page.click('#amp-open-practice');assert.equal(await page.locator('#amp-drive').inputValue(),'50');
  await page.click('#amp-close');await page.click('#practice-close');
  // Missing optional models leave a portable preset intact and give a clear fallback.
  await page.route('**/audio/instruments/electric-nam/manifest.json',route=>route.fulfill({status:404,body:'missing'}));
  await page.reload();await page.waitForFunction(()=>document.querySelector('#score-title').value==='Neural Amp Check');
  await page.click('#amp-open');assert.ok(await page.locator('[data-amp-style="lead-soft"]').isDisabled());
  assert.equal((await stored()).electricAmp.style,'lead-modern');await page.click('#amp-close');
  await page.locator('.tab-cell[data-note="nnote0"]').first().click();
  await page.click('#preview');await page.waitForFunction(()=>document.querySelector('#sound-status').textContent.includes('暂用现有轻过载'));
  assert.deepEqual(errors,[]);report.ui=true;

  const audio=await browser.newPage();audio.on('pageerror',e=>errors.push(e.message));
  await audio.route('**/api/samples',route=>route.fulfill({contentType:'application/json',body:'[]'}));await audio.goto(url);
  report.audio=await audio.evaluate(async()=>{
    const {createElectricInstrument}=await import('/electric.js'),{ampDefaults}=await import('/amp-settings.js');
    const chord={midi:[40,47,52,55,59,64],strings:[6,5,4,3,2,1],dynamics:[100,100,100,100,100,100]},results=[];
    for(const style of ['lead-soft','lead-modern'])for(const edge of [0,100]){
      const context=new OfflineAudioContext(2,48000*3,48000),status=[],sound=createElectricInstrument(message=>status.push(message));
      sound.setAmp({...ampDefaults(style),drive:edge,brightness:edge});await sound.prepare(context,[chord]);
      if(!status.some(s=>s.includes('已就绪')&&s.includes(style==='lead-soft'?'采集过载 · 英式':'采集过载 · 现代')))throw Error('Neural preset fell back during audio test');
      for(let i=0;i<6;i++)sound(context,chord.midi[i],.1+i*.006,1.3,.16*1.35/Math.sqrt(6),chord.strings[i],{velocity:100});
      const buffer=(await context.startRendering()).getChannelData(0);let peak=0,power=0;
      for(const value of buffer){if(!Number.isFinite(value))throw Error('Nonfinite NAM audio');peak=Math.max(peak,Math.abs(value));power+=value*value;}
      results.push({style,edge,peak,rms:Math.sqrt(power/buffer.length)});
    }
    return results;
  });
  for(const result of report.audio)assert.ok(result.peak<.95&&result.rms>.003,JSON.stringify(result));
  // Real-time transport with effect tails, silence, resume and short looping.
  report.transport=await audio.evaluate(async()=>{
    const {Player}=await import('/playback.js'),{createElectricInstrument}=await import('/electric.js'),{ampDefaults}=await import('/amp-settings.js');
    const sound=createElectricInstrument(),updates=[],player=new Player(view=>updates.push(view),sound);sound.setAmp(ampDefaults('lead-soft'));
    const context=await player.audio(),analyser=context.createAnalyser();analyser.fftSize=1024;player.master.connect(analyser);
    const mute=context.createGain();mute.gain.value=0;analyser.connect(mute).connect(context.destination);
    const wait=ms=>new Promise(ok=>setTimeout(ok,ms));
    const peak=()=>{const a=new Float32Array(analyser.fftSize);analyser.getFloatTimeDomainData(a);return a.reduce((m,x)=>Math.max(m,Math.abs(x)),0)};
    const data={bpm:120,total:.4,events:[{id:'one',measure:1,index:1,start:0,duration:.4,midi:[69],strings:[2],dynamics:[80]}]};
    await player.play(data,{sustain:'timed',endingSustain:'inherit'});await wait(240);const before=peak();
    player.pause();const offset=player.offset;await wait(180);const paused=peak();
    if(player.state!=='paused'||paused>1e-4||offset<.15)throw Error('Pause failed to clear audio');
    await player.play(data,{sustain:'timed'});if(player.offset!==offset)throw Error('Resume restarted at zero');
    await wait(300);if(player.state!=='playing'||!updates.some(u=>u.tail))throw Error('Effect tail was cut at score end');
    const finish=player.finish;await wait(Math.ceil((finish+.2)*1000));if(player.state!=='stopped')throw Error('Effect tail never finished');
    await player.play(data,{sustain:'timed'});await wait(360);player.stop();await wait(180);const stopped=peak();
    if(stopped>1e-4)throw Error('Stop left an audible delay/room tail');
    const rests={bpm:120,total:.4,events:[{id:'rest',measure:1,index:1,start:0,duration:.4,midi:[],strings:[]}]};
    await player.play(rests,{sustain:'timed'});await wait(360);const stale=peak();if(stale>1e-4)throw Error('Previous echo leaked into new playback');player.stop();
    await player.play(data,{sustain:'timed',loop:true});await wait(1500);
    const cycles=updates.filter(u=>u.cycle).at(-1)?.cycle;if(cycles<3||player.state!=='playing')throw Error('Loop stopped during effects');player.stop();
    await context.close();return {before,paused,stopped,stale,offset,finish,cycles};
  });
  assert.ok(report.transport.before>.001);assert.deepEqual(errors,[]);
  await writeFile('app/.runtime/neural-amp-check/results.json',JSON.stringify(report,null,2));
  console.log('PASS: neural presets, independent controls, undo/export/reopen, modal access, missing-pack fallback, audio limits, pause/resume, cleared tails and looping.',JSON.stringify(report));
}finally{await browser.close()}
