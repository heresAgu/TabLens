import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {dirname,resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {createExperimentServer} from './server.mjs';

const out=resolve(dirname(fileURLToPath(import.meta.url)),'../.runtime/electric-effects');
const server=createExperimentServer();await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
const url=`http://127.0.0.1:${server.address().port}`;
let browser;
try {
  browser=await chromium.launch({headless:true,args:['--mute-audio'],
    executablePath:process.env.TABLENS_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
  const page=await browser.newPage({viewport:{width:1280,height:900}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{
    value:{writeText:async text=>{window.copiedParameters=text;}}}));
  const state=()=>page.evaluate(()=>window.electricTrial());
  const slider=async(id,value,change=false)=>page.locator('#'+id).evaluate((input,{value,change})=>{
    input.value=value;input.dispatchEvent(new Event('input',{bubbles:true}));
    if(change)input.dispatchEvent(new Event('change',{bubbles:true}));
  },{value,change});
  await page.route('**/data/dry-lead.wav',async route=>{
    await new Promise(ok=>setTimeout(ok,250));await route.continue();
  });
  await page.goto(url);await page.waitForFunction(()=>!document.querySelector('#play').disabled);
  await page.click('#play');await page.click('#stop');
  await page.waitForTimeout(700);assert.equal((await state()).phase,'stopped');assert.equal((await state()).starts,0);
  await page.unroute('**/data/dry-lead.wav');
  await page.click('#play');await page.waitForFunction(()=>window.electricTrial().phase==='playing');
  await page.waitForTimeout(250);const initial=await state();
  await slider('drive',81);await slider('brightness',23);
  await page.click('[data-preset=rock]');
  await page.waitForTimeout(200);const live=await state();
  assert.equal(live.starts,initial.starts);assert.ok(live.position>initial.position);
  assert.equal(live.parameters.overdrive.drive,81);assert.equal(live.patches.overdrive.brightness,23);
  await page.click('[data-preset=overdrive]');assert.equal((await state()).patches.overdrive.drive,81);
  await page.click('#play');const paused=await state();assert.equal(paused.phase,'paused');
  await page.waitForTimeout(200);assert.equal((await state()).position,paused.position);
  await page.click('#play');await page.waitForFunction(()=>window.electricTrial().phase==='playing');
  await page.waitForTimeout(100);assert.ok((await state()).position>=paused.position);
  await slider('seek',450,true);await page.waitForFunction(()=>window.electricTrial().phase==='playing');
  assert.ok(Math.abs((await state()).position-(await state()).duration*.45)<.2);
  await page.selectOption('#clip','strum');await page.waitForFunction(()=>window.electricTrial().phase==='playing');
  assert.equal((await state()).duration,7.12);
  await slider('seek',970,true);await page.waitForFunction(()=>window.electricTrial().phase==='playing');
  await page.waitForTimeout(500);assert.equal((await state()).phase,'playing');assert.ok((await state()).position<1);
  await page.uncheck('#loop');await slider('seek',980,true);
  await page.waitForFunction(()=>window.electricTrial().phase==='stopped');
  await slider('volume',47);await page.click('#reset');
  assert.deepEqual((await state()).patches.overdrive,{drive:50,brightness:50});assert.equal((await state()).volume,47);
  await slider('drive',63);await slider('brightness',58);await page.click('#copy');
  assert.match(await page.evaluate(()=>window.copiedParameters),/失真 63.*明亮度 58.*音量 47%/);
  await page.reload();await page.waitForFunction(()=>!document.querySelector('#play').disabled);
  const saved=await state();assert.equal(saved.phase,'stopped');assert.equal(saved.volume,47);
  assert.equal(saved.clip,'strum');assert.equal(saved.loop,false);assert.deepEqual(saved.patches.overdrive,{drive:63,brightness:58});
  await page.screenshot({path:join(out,'interactive-preview.png'),fullPage:true});
  const response=await fetch(url+'/data/../../app/server.py');assert.equal(response.status,404);
  assert.deepEqual(errors,[]);
  const calibration=JSON.parse(await readFile(join(out,'calibration.json'),'utf8'));
  for(const points of Object.values(calibration.presets)) {
    assert.equal(points.length,15);
    for(const point of points)assert.ok(Number.isFinite(point.gainDb)&&point.peakAfter<=.851);
  }
  const harmonics=await page.evaluate(async()=>{
    const {createAmp}=await import('/amp.mjs'),result=[];
    const decoder=new OfflineAudioContext(1,44100,44100);
    const impulse=await decoder.decodeAudioData(await (await fetch('/data/ir.wav')).arrayBuffer());
    for(const preset of ['clean','overdrive','rock'])for(const drive of [0,100]) {
      const context=new OfflineAudioContext(1,3*44100,44100),amp=createAmp(context,context.destination,preset,impulse);
      amp.setControls({drive,brightness:50},0);
      const oscillator=context.createOscillator(),gain=context.createGain();
      oscillator.frequency.value=220;gain.gain.value=.1;
      oscillator.connect(gain);gain.connect(amp.input);oscillator.start();
      const signal=(await context.startRendering()).getChannelData(0);
      const powers=[];
      for(let harmonic=1;harmonic<=8;harmonic++) {
        let real=0,imaginary=0;
        for(let i=44100;i<88200;i++) {
          const angle=2*Math.PI*220*harmonic*i/44100;
          real+=signal[i]*Math.cos(angle);imaginary+=signal[i]*Math.sin(angle);
        }
        powers.push(real*real+imaginary*imaginary);
      }
      result.push({preset,drive,harmonicRatio:Math.sqrt(powers.slice(1).reduce((a,b)=>a+b,0)/powers[0])});
    }
    return result;
  });
  for(const preset of ['clean','overdrive','rock']) {
    const low=harmonics.find(p=>p.preset===preset&&p.drive===0).harmonicRatio;
    const high=harmonics.find(p=>p.preset===preset&&p.drive===100).harmonicRatio;
    assert.ok(high>low*2&&high>.015,'Drive must change distortion harmonics, not only level: '+preset);
  }
  console.log('Measured sine harmonic ratios:',JSON.stringify(harmonics));
  console.log('PASS: live controls/preset switches preserve playback; cancel, pause/resume, seek, loop, end, reset, copy and persistence; local asset boundary; calibration headroom.');
}finally{await browser?.close();await new Promise(ok=>server.close(ok));}
