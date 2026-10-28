import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {chromium} from 'playwright';

const out=resolve(dirname(fileURLToPath(import.meta.url)),'../.runtime/nam-amps');
const metadata=JSON.parse(await readFile(resolve(out,'render-metrics.json'),'utf8'));
const browser=await chromium.launch({headless:true,args:['--mute-audio','--autoplay-policy=no-user-gesture-required'],
  executablePath:process.env.TABLENS_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
try{
  const page=await browser.newPage({viewport:{width:1250,height:950}}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(pathToFileURL(resolve(out,'试听.html')).href);
  await page.waitForFunction(()=>[...document.querySelectorAll('audio')].every(a=>a.readyState>=1));
  assert.equal(await page.locator('audio').count(),5);
  const files=metadata.versions.flatMap(v=>[...metadata.sections.map(s=>`${v.id}-${s.id}.wav`),`${v.id}-full.wav`]);
  const durations=await page.evaluate(async files=>{
    const values=[];
    for(const file of files){
      const audio=new Audio(file);audio.preload='metadata';
      await new Promise((ok,fail)=>{audio.onloadedmetadata=ok;audio.onerror=()=>fail(Error('Could not load '+file));audio.load()});
      if(!Number.isFinite(audio.duration)||audio.duration<=0)throw Error('Invalid duration '+file);
      values.push({file,seconds:audio.duration});audio.src='';
    }
    return values;
  },files);
  await page.click('[data-play="A"]');
  await page.waitForFunction(()=>document.querySelector('#audio-A').currentTime>.15);
  await page.click('[data-play="D"]');
  await page.waitForFunction(()=>!document.querySelector('#audio-D').paused);
  assert.equal(await page.evaluate(()=>document.querySelector('#audio-A').paused),true);
  assert.ok(await page.evaluate(()=>document.querySelector('#audio-D').currentTime)>.15);
  await page.locator('#volume').evaluate(el=>{el.value='35';el.dispatchEvent(new Event('input',{bubbles:true}))});
  assert.ok(await page.evaluate(()=>[...document.querySelectorAll('audio')].every(a=>Math.abs(a.volume-.35)<1e-8)));
  await page.click('#reset');
  assert.ok(await page.evaluate(()=>[...document.querySelectorAll('audio')].every(a=>a.paused&&a.currentTime===0)));
  await page.selectOption('#section','riff');
  await page.waitForFunction(()=>[...document.querySelectorAll('audio')].every(a=>a.readyState>=1));
  assert.ok(await page.evaluate(()=>[...document.querySelectorAll('audio')].every(a=>a.src.endsWith('-riff.wav'))));
  await page.selectOption('#section','phrase');
  await page.screenshot({path:resolve(out,'preview.png'),fullPage:true});
  assert.deepEqual(errors,[]);
  await writeFile(resolve(out,'browser-check.json'),JSON.stringify({passed:true,files:durations,checks:
    ['20 audio files decode','exclusive playback','same-position switching','shared volume','reset','section switching','no page errors']},null,2));
  console.log('PASS: 20 audio files; file:// page; exclusive playback; same-position switching; shared volume; reset; no browser errors.');
}finally{await browser.close()}
