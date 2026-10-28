import assert from 'node:assert/strict';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {chromium} from 'playwright';
const root=fileURLToPath(new URL('../../',import.meta.url)),out=resolve(root,'experiments/.runtime/pickup-audition');
const manifest=JSON.parse(await readFile(resolve(out,'sources.json'),'utf8')),metrics=JSON.parse(await readFile(resolve(out,'metrics.json'),'utf8'));
assert.equal(metrics.length,36);assert.ok(metrics.every(v=>v.peak>0&&v.peak<=.721&&v.rms>1e-5));
for(const source of manifest.versions)for(const mode of manifest.modes){const gains=metrics.filter(v=>v.source===source.id&&v.mode===mode.id).map(v=>v.gain);assert.equal(new Set(gains).size,1);}
const browser=await chromium.launch({headless:true,args:['--mute-audio','--autoplay-policy=no-user-gesture-required'],executablePath:process.env.TABLENS_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
try{
 const page=await browser.newPage({viewport:{width:1366,height:900},colorScheme:'dark'}),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto(process.env.TABLENS_PICKUP_URL||pathToFileURL(resolve(out,'试听.html')).href);await page.waitForFunction(()=>document.querySelector('audio').readyState>=1);
 const durations=await page.evaluate(async()=>{
  const rows=[];
  for(const v of data.versions)for(const m of data.modes)for(const s of data.sections){
   const file=`${v.id}-${m.id}-${s.id}.mp3`,player=new Audio();player.src=file;
   const duration=await new Promise((done,reject)=>{player.onloadedmetadata=()=>done(player.duration);player.onerror=()=>reject(Error('Invalid audio '+file));});
   if(Math.abs(duration-(s.frames/48000+1.5))>.15)throw Error('Duration mismatch '+file);rows.push({file,duration});player.removeAttribute('src');player.load();
  }return rows;
 });
 assert.equal(durations.length,36);
 await page.evaluate(async()=>{const a=document.querySelector('audio');a.currentTime=4;await a.play()});
 await page.click('[data-source="tele-bridge"]');await page.waitForFunction(()=>!document.querySelector('audio').paused&&document.querySelector('audio').currentTime>=4);
 assert.equal(await page.locator('[data-source="tele-bridge"]').getAttribute('aria-pressed'),'true');
 await page.keyboard.press('d');await page.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('D'));
 await page.click('[data-mode="overdrive"]');await page.waitForFunction(()=>document.querySelector('audio').currentTime>=4&&!document.querySelector('audio').paused);
 await page.selectOption('#phrase','solo');await page.waitForFunction(()=>document.querySelector('audio').readyState>=1&&document.querySelector('audio').currentTime<2);
 await page.locator('#volume').evaluate(n=>{n.value=42;n.dispatchEvent(new Event('input'))});assert.equal(await page.locator('#volume-value').textContent(),'42%');assert.equal(await page.locator('audio').evaluate(n=>n.volume),.42);
 assert.equal(await page.locator('#error').textContent(),'');
 await page.evaluate(()=>document.querySelector('audio').pause());await mkdir(resolve(out,'checks'),{recursive:true});
 for(const colorScheme of ['dark','light']){await page.emulateMedia({colorScheme});await page.screenshot({path:resolve(out,'checks',colorScheme+'.png')});}
 assert.deepEqual(errors,[]);console.log('PASS: all 36 audio files, loudness/headroom, fixed per-set trims, A-D progress-preserving switches, modes, phrases, volume and themes.');
}finally{await browser.close();}
