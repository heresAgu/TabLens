import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {dirname,join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
const root=fileURLToPath(new URL('../../',import.meta.url));
const require=createRequire(join(root,'package.json')),{chromium}=require('playwright');
const out=join(root,'experiments/.runtime/tone-lab');
await mkdir(join(out,'test-downloads'),{recursive:true});
const browser=await chromium.launch({headless:true,downloadsPath:join(out,'test-downloads'),executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe',args:['--mute-audio']});
const result={};
try{
  const page=await browser.newPage({viewport:{width:1440,height:1000},acceptDownloads:true}),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.on('console',message=>{if(message.text().startsWith('Audio checked'))console.log(message.text());});
  await page.goto(pathToFileURL(join(out,'调音实验台.html')).href);
  await page.evaluate(()=>localStorage.clear());await page.reload();
  assert.equal(await page.locator('[data-preset]').count(),6);
  await page.locator('#play').click();
  await page.waitForFunction(()=>toneLabDebug.running&&toneLabDebug.ready,{timeout:30000});
  assert.equal(await page.evaluate(()=>Object.keys(toneLabDebug.assets.audio).length),8);
  await page.locator('#seek').evaluate(el=>{el.value='300';el.dispatchEvent(new Event('input'));});
  const before=await page.evaluate(()=>toneLabDebug.position);
  await page.locator('#slot-b').click();
  const after=await page.evaluate(()=>toneLabDebug.position);
  assert.ok(after>=before&&after-before<.7,'A/B unexpectedly restarted or skipped');
  await page.locator('[data-key="drive"]').evaluate(el=>{el.value='69';el.dispatchEvent(new Event('input'));});
  await page.locator('#slot-a').click();assert.equal(await page.locator('#drive').inputValue(),'32');
  await page.locator('#slot-b').click();assert.equal(await page.locator('#drive').inputValue(),'69');
  await page.locator('#copy-slot').click();await page.locator('#slot-a').click();assert.equal(await page.locator('#drive').inputValue(),'69');
  const p1=await page.evaluate(()=>toneLabDebug.position);await page.selectOption('#bank','black');
  const p2=await page.evaluate(()=>toneLabDebug.position);assert.ok(p2>=p1&&p2-p1<.6);
  await page.locator('#play').click();const paused=await page.evaluate(()=>toneLabDebug.position);
  await page.locator('#play').click();assert.ok(Math.abs(await page.evaluate(()=>toneLabDebug.position)-paused)<.5);
  await page.locator('#play').click();
  await page.locator('#raw').click();assert.equal(await page.locator('#raw').getAttribute('aria-pressed'),'true');
  await page.locator('[data-preset="space"]').click();assert.equal(await page.locator('#raw').getAttribute('aria-pressed'),'false');
  await page.locator('#save-preset').click();await page.fill('#preset-name','空间测试音色');await page.locator('#save-form button[type="submit"]').click();
  assert.equal(await page.locator('#user-preset option').textContent(),'空间测试音色');
  await page.locator('[data-preset="rock"]').click();await page.locator('#load-user').click();
  assert.equal(await page.locator('#current-name').textContent(),'空间测试音色');
  const downloadPromise=page.waitForEvent('download');await page.locator('#export').click();const download=await downloadPromise;
  const downloadPath=await download.path().catch(async error=>{throw Error('Download failed: '+await download.failure()+' / '+error.message)});
  const data=JSON.parse(await readFile(downloadPath,'utf8'));
  assert.equal(data.format,'tablens-tone-lab');assert.equal(data.program.state.chorusEnabled,true);
  await page.locator('[data-preset="heavy"]').click();await page.locator('#import-file').setInputFiles({name:'import.tone-lab.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
  await page.waitForFunction(()=>document.querySelector('#current-name').textContent==='空间测试音色');
  await page.locator('#import-file').setInputFiles({name:'wrong.json',mimeType:'application/json',buffer:Buffer.from('{"format":"tablens"}')});
  await page.waitForFunction(()=>document.querySelector('#error').textContent.includes('不是乐谱文件'));
  const bad=structuredClone(data);bad.program.state.delayFeedback=1000;
  await page.locator('#import-file').setInputFiles({name:'bad.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(bad))});
  await page.waitForFunction(()=>document.querySelector('#error').textContent.includes('数值超出范围'));
  assert.equal(await page.locator('#current-name').textContent(),'空间测试音色');
  await page.reload();assert.equal(await page.locator('#current-name').textContent(),'空间测试音色');
  assert.equal(await page.locator('#user-preset option').count(),1);
  await page.locator('#play').click();await page.waitForFunction(()=>toneLabDebug.ready&&toneLabDebug.running);
  await page.locator('#play').click();
  result.interaction={abKeepsTime:after-before,bankKeepsTime:p2-p1,independentSnapshots:true,pauseResume:true,
    savedPreset:true,importExport:true,rejectedScoreAndInvalidRange:true,sessionRestored:true,decodedClips:8};
  console.log('Interaction checks passed');
  result.audio=await page.evaluate(async()=>{
    const lab=ToneLab,assets=toneLabDebug.assets,rate=48000,rows=[];
    async function render(state,audio,{volume=.65,protect=true,extra=0}={}){
      const context=new OfflineAudioContext(2,audio.length+Math.round(extra*rate),rate),graph=lab.create(context,context.destination,assets,state,{volume,protect});
      const source=context.createBufferSource();source.buffer=audio;source.connect(graph.input);source.start();
      const rendered=await context.startRendering();graph.dispose();
      const left=rendered.getChannelData(0),right=rendered.getChannelData(1);let peak=0,energy=0,hot=0;
      for(let i=0;i<left.length;i++){if(!Number.isFinite(left[i])||!Number.isFinite(right[i]))throw Error('Nonfinite audio');peak=Math.max(peak,Math.abs(left[i]),Math.abs(right[i]));energy+=left[i]**2+right[i]**2;if(Math.abs(left[i])>.85||Math.abs(right[i])>.85)hot++;}
      return {left,right,peak,rms:Math.sqrt(energy/left.length/2),hotFraction:hot/left.length};
    }
    for(const bank of ['tele','black'])for(const clip of ['single','arpeggio','strum','solo'])for(const preset of lab.presets){
      const audio=assets.audio[bank+'-'+clip],rendered=await render(lab.factory(preset.id),audio);
      if(rendered.peak<1e-5||rendered.peak>=1)throw Error('Silent or clipping preset '+bank+clip+preset.id);
      rows.push({bank,clip,preset:preset.id,peak:rendered.peak,rms:rendered.rms,hotFraction:rendered.hotFraction});
      if(preset.id==='space')console.log('Audio checked',bank,clip);
    }
    const raw=assets.audio['tele-arpeggio'];
    const bypass=await render({...lab.defaults,ampEnabled:false,cabinet:'none',chorusEnabled:false,delayEnabled:false,reverbEnabled:false},raw,{volume:1,protect:false});
    let bypassError=0;for(let i=0;i<raw.length;i++)bypassError=Math.max(bypassError,Math.abs(raw.getChannelData(0)[i]*2-bypass.left[i]));
    if(bypassError>1e-7)throw Error('Full bypass alters the raw source: '+bypassError);
    const a=await render(lab.factory('rock'),raw,{volume:.2,protect:false}),b=await render(lab.factory('rock'),raw,{volume:.4,protect:false});
    let volumeError=0;for(let i=0;i<raw.length;i++)volumeError=Math.max(volumeError,Math.abs(a.left[i]*2-b.left[i]));
    if(volumeError>1e-6)throw Error('Monitor volume changes distortion');
    const dry=await render({...lab.factory('space'),chorusEnabled:false,delayEnabled:false,reverbEnabled:false},raw);
    const wet=await render(lab.factory('space'),raw);let difference=0;
    for(let i=0;i<raw.length;i++)difference+=(dry.left[i]-wet.left[i])**2;
    if(Math.sqrt(difference/raw.length)<.001)throw Error('Effects do not change sound');
    const driven=[];
    for(const drive of [0,50,100]){
      const rendered=await render({...lab.factory('rock'),drive},raw);driven.push({drive,rms:rendered.rms,peak:rendered.peak});
    }
    const extreme=await render({...lab.factory('heavy'),drive:100,bass:10,middle:10,treble:10,presence:10,
      chorusEnabled:true,chorusMix:30,delayEnabled:true,delayFeedback:60,delayMix:30,reverbEnabled:true,reverbMix:30},assets.audio['black-strum'],{volume:1,extra:6});
    if(extreme.peak>=1)throw Error('Protection failed');
    // Drive changes are tested on a sustained signal, without new note attacks
    // masking an unintended transient during inverse level compensation.
    const probe=new AudioBuffer({numberOfChannels:1,length:rate*3,sampleRate:rate}),values=probe.getChannelData(0);
    for(let i=0;i<values.length;i++)values[i]=Math.sin(i/rate*2*Math.PI*220)*.08*Math.min(1,i/480);
    const plain={...lab.factory('rock'),drive:0,delayEnabled:false,reverbEnabled:false};
    const low=await render(plain,probe,{protect:false}),high=await render({...plain,drive:100},probe,{protect:false});
    const rampContext=new OfflineAudioContext(2,probe.length,rate),rampGraph=lab.create(rampContext,rampContext.destination,assets,plain,{volume:.65,protect:false});
    const rampSource=rampContext.createBufferSource();rampSource.buffer=probe;rampSource.connect(rampGraph.input);rampSource.start();
    const changes=[[.6,100],[1.1,0],[1.6,100],[2.1,0]];
    const jobs=changes.map(([time,drive])=>rampContext.suspend(time).then(()=>{rampGraph.set({...plain,drive});return rampContext.resume();}));
    const rampBuffer=await rampContext.startRendering();await Promise.all(jobs);rampGraph.dispose();
    let rampPeak=0;for(const sample of rampBuffer.getChannelData(0)){if(!Number.isFinite(sample))throw Error('Nonfinite live transition');rampPeak=Math.max(rampPeak,Math.abs(sample));}
    const endpointPeak=Math.max(low.peak,high.peak);
    if(rampPeak>endpointPeak*1.6)throw Error('Drive transition creates an excessive output bump: '+rampPeak+'/'+endpointPeak);
    return {rows,monitorReferenceGain:2,bypassError,volumeError,effectsDifference:Math.sqrt(difference/raw.length),driven,
      driveTransition:{rampPeak,endpointPeak},extreme:{peak:extreme.peak,rms:extreme.rms,hotFraction:extreme.hotFraction}};
  });
  console.log('Offline signal checks passed',result.audio.rows.length);
  await page.locator('[data-preset="lead"]').click();await page.selectOption('#bank','tele');
  await page.locator('#play').click();await page.waitForFunction(()=>toneLabDebug.running);
  // Exercise smooth parameter changes and repeated graph retire/create cycles.
  for(let i=0;i<6;i++){
    await page.locator('#drive').evaluate((el,i)=>{el.value=String(i%2?95:5);el.dispatchEvent(new Event('input'));},i);
    await page.locator('#play').click();await page.locator('#play').click();
    await page.waitForFunction(()=>toneLabDebug.running);
  }
  await page.locator('#play').click();
  result.layout=[];
  for(const width of [1440,1366,960,600]){
    await page.setViewportSize({width,height:1000});
    const metrics=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth}));
    assert.ok(metrics.scroll<=metrics.width,JSON.stringify(metrics));result.layout.push(metrics);
  }
  await page.setViewportSize({width:1440,height:1000});
  await page.locator('#slot-a').click();await page.locator('[data-preset="lead"]').click();
  await page.evaluate(()=>document.activeElement.blur());await page.screenshot({path:join(out,'preview.png'),fullPage:true});
  assert.deepEqual(errors,[]);assert.equal(await page.locator('#error').textContent(),'');
  result.browserErrors=errors;
}finally{await browser.close();}
await writeFile(join(out,'verification.json'),JSON.stringify(result,null,2));
console.log(JSON.stringify({interaction:result.interaction,audioCases:result.audio.rows.length,bypassError:result.audio.bypassError,
  volumeError:result.audio.volumeError,presetPeakMax:Math.max(...result.audio.rows.map(r=>r.peak)),extreme:result.audio.extreme,layout:result.layout}));
