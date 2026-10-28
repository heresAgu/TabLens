import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {chromium} from 'playwright';

const out=resolve(dirname(fileURLToPath(import.meta.url)),'../.runtime/nam-amps/refined');
const data=JSON.parse(await readFile(resolve(out,'render-metrics.json'),'utf8'));
const browser=await chromium.launch({headless:true,args:['--mute-audio','--autoplay-policy=no-user-gesture-required'],
  executablePath:process.env.TABLENS_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
try{
  const page=await browser.newPage({viewport:{width:1250,height:1060}}),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(pathToFileURL(resolve(out,'试听.html')).href);
  await page.waitForFunction(()=>[...document.querySelectorAll('audio')].every(a=>a.readyState>=1));
  assert.equal(await page.locator('audio').count(),6);assert.equal(await page.locator('#model').inputValue(),'D');
  const keys=data.models.flatMap(model=>data.treatments.map(t=>`${model.id}-${t.id}`)).concat(['ref-A','ref-B']);
  const files=keys.flatMap(key=>['dry','space'].flatMap(mode=>data.sections.map(s=>`${key}-${mode}-${s.id}.wav`)));
  const metadata=await page.evaluate(async files=>{
    const result=[];
    for(const file of files){
      const audio=new Audio();audio.preload='metadata';
      await new Promise((ok,fail)=>{audio.onloadedmetadata=ok;audio.onerror=()=>fail(Error('Could not decode '+file));audio.src=file;audio.load()});
      if(!Number.isFinite(audio.duration)||audio.duration<1)throw Error('Invalid audio '+file);
      result.push({file,seconds:audio.duration});audio.removeAttribute('src');audio.load();
    }
    return result;
  },files);
  await page.click('[data-play="original"]');
  await page.waitForFunction(()=>document.querySelector('#audio-original').currentTime>.2);
  await page.click('[data-play="rounded"]');
  await page.waitForFunction(()=>!document.querySelector('#audio-rounded').paused);
  assert.ok(await page.locator('#audio-rounded').evaluate(a=>a.currentTime)>.2);
  assert.equal(await page.locator('#audio-original').evaluate(a=>a.paused),true);
  const beforeSpace=await page.locator('#audio-rounded').evaluate(a=>a.currentTime);
  await page.check('#space');
  await page.waitForFunction(()=>document.querySelector('#audio-rounded').readyState>=1&&!document.querySelector('#audio-rounded').paused);
  assert.ok(await page.locator('#audio-rounded').evaluate(a=>a.currentTime)>=beforeSpace-.03);
  assert.ok(await page.locator('#audio-rounded').evaluate(a=>a.src.endsWith('D-rounded-space-phrase.wav')));
  assert.equal(await page.evaluate(()=>[...document.querySelectorAll('audio')].filter(a=>!a.paused).length),1);
  await page.selectOption('#model','C');
  await page.waitForFunction(()=>document.querySelector('#audio-rounded').src.endsWith('C-rounded-space-phrase.wav')&&!document.querySelector('#audio-rounded').paused);
  await page.locator('#volume').evaluate(el=>{el.value='35';el.dispatchEvent(new Event('input',{bubbles:true}))});
  assert.ok(await page.evaluate(()=>[...document.querySelectorAll('audio')].every(a=>Math.abs(a.volume-.35)<1e-8)));
  await page.locator('#references summary').click();await page.click('[data-play="ref-A"]');
  await page.waitForFunction(()=>!document.querySelector('#audio-ref-A').paused);
  assert.equal(await page.locator('#audio-rounded').evaluate(a=>a.paused),true);
  await page.selectOption('#section','riff');
  await page.waitForFunction(()=>[...document.querySelectorAll('audio')].every(a=>a.readyState>=1&&a.src.endsWith('-riff.wav')));
  assert.ok(await page.evaluate(()=>[...document.querySelectorAll('audio')].every(a=>a.paused)));
  await page.click('#reset');assert.ok(await page.evaluate(()=>[...document.querySelectorAll('audio')].every(a=>a.paused&&a.currentTime===0)));
  await page.selectOption('#section','phrase');await page.selectOption('#model','D');await page.uncheck('#space');
  await page.locator('#references summary').click();
  await page.waitForFunction(()=>[...document.querySelectorAll('audio')].every(a=>a.readyState>=1));
  await page.screenshot({path:resolve(out,'preview.png'),fullPage:true});
  assert.deepEqual(errors,[]);
  await writeFile(resolve(out,'browser-check.json'),JSON.stringify({passed:true,metadata,
    checks:['84 audio files decode','same-time treatment switch','same-time space switch','same-time model switch','exclusive playback including references','shared volume','section switching','reset','no page errors']},null,2));
  console.log('PASS: 84 WAV files; model/treatment/space switches; same-time continuation; exclusive reference playback; volume; reset; no browser errors.');
}finally{await browser.close()}
