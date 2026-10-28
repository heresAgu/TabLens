import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {dirname,resolve,join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {chromium} from 'playwright';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const out=join(root,'experiments/.runtime/guitar-source-audition');
const data=JSON.parse(await readFile(join(out,'listening.json'),'utf8'));
const browser=await chromium.launch({headless:true,executablePath:process.env.TABLENS_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe',args:['--mute-audio','--autoplay-policy=no-user-gesture-required']});
try{
  const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.goto(pathToFileURL(join(out,'试听.html')).href);
  await page.waitForFunction(()=>document.querySelector('#audio').readyState>=1);
  assert.equal(await page.locator('[data-version]').count(),8);
  const decoded=await page.evaluate(async data=>{
    const results=[];
    for(const section of data.sections){
      const group=await Promise.all(data.versions.map(version=>new Promise((resolve,reject)=>{
        const audio=new Audio(),file=version.id+'-'+section.id+'.mp3';
        audio.preload='metadata';
        const timer=setTimeout(()=>reject(Error('Metadata timed out: '+file)),15000);
        audio.onloadedmetadata=()=>{clearTimeout(timer);const duration=audio.duration;audio.removeAttribute('src');audio.load();duration>5?resolve({file,duration}):reject(Error('Short audio: '+file))};
        audio.onerror=()=>{clearTimeout(timer);reject(Error('Cannot decode '+file))};audio.src=file;
      })));
      results.push(...group);
    }
    return results;
  },data);
  assert.equal(decoded.length,40);
  await page.evaluate(()=>document.querySelector('#audio').currentTime=3);
  await page.locator('[data-version="green"]').click();
  await page.waitForFunction(()=>document.querySelector('#audio').readyState>=1&&document.querySelector('#audio').currentTime>2.9);
  const switched=await page.locator('#audio').evaluate(audio=>audio.currentTime);
  assert.ok(Math.abs(switched-3)<.05);
  await page.locator('#audio').evaluate(audio=>audio.play());
  await page.waitForFunction(()=>!document.querySelector('#audio').paused&&document.querySelector('#audio').currentTime>3.15);
  await page.keyboard.press('c');
  await page.waitForFunction(()=>document.querySelector('[data-version="black"]').getAttribute('aria-pressed')==='true'&&!document.querySelector('#audio').paused);
  await page.locator('#audio').evaluate(audio=>audio.pause());
  await page.selectOption('#section','solo');
  await page.waitForFunction(()=>document.querySelector('#audio').readyState>=1&&document.querySelector('#audio').currentTime<.1);
  const width=await page.evaluate(()=>({scroll:document.documentElement.scrollWidth,viewport:innerWidth}));
  assert.ok(width.scroll<=width.viewport);
  await page.evaluate(()=>scrollTo(0,0));
  await page.screenshot({path:join(out,'preview.png'),fullPage:true});
  assert.deepEqual(errors,[]);
  assert.equal(await page.locator('#error').textContent(),'');
  console.log(JSON.stringify({decoded:decoded.length,preservedTime:switched,playbackAdvanced:true,keyboardSwitch:true,sectionReset:true,noHorizontalOverflow:true}));
}finally{await browser.close()}
