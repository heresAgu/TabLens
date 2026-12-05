// Real sample instruments with generated metadata/WAV; no personal files/audio.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {join} from 'node:path';
const base=(process.env.TABLENS_TEST_URL||'http://127.0.0.1:8765').replace(/\/$/,'');
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
const context=await browser.newContext({viewport:{width:1740,height:980}}),errors=[],sampleRequests=[];
await context.route('**/api/samples',r=>r.fulfill({contentType:'application/json',body:'[]'}));
await context.route('**/api/library**',r=>r.fulfill({contentType:'application/json',body:'{"directory":"TEST","records":[]}'}));
const rate=44100,length=rate*3,wav=Buffer.alloc(44+length*2);
wav.write('RIFF',0);wav.writeUInt32LE(wav.length-8,4);wav.write('WAVEfmt ',8);wav.writeUInt32LE(16,16);
wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22);wav.writeUInt32LE(rate,24);wav.writeUInt32LE(rate*2,28);
wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(length*2,40);
for(let i=0;i<length;i++)wav.writeInt16LE(Math.round(Math.sin(i/rate*2*Math.PI*330)*500*Math.exp(-i/rate)),44+i*2);
await context.route('**/audio/**',r=>{
  const path=new URL(r.request().url()).pathname;
  const id=path==='/audio/guitar/manifest.json'?'guitar':path.match(/^\/audio\/instruments\/(steel|electric)\/manifest.json$/)?.[1];
  if(id){const root=id==='guitar'?'/audio/guitar':'/audio/instruments/'+id;
    return r.fulfill({contentType:'application/json',body:JSON.stringify({schema:'tablens.instrument.v1',id,
      samples:[{midi:64,frequency:330,string:2,layer:'normal',take:0,url:root+'/probe.wav'}]})});}
  if(path.endsWith('/probe.wav')){sampleRequests.push(path);return r.fulfill({contentType:'audio/wav',body:wav});}
  return r.fulfill({status:404,body:'optional audio not installed in test'});
});
await context.addInitScript(()=>{
  window.sampleSeek={contexts:0,starts:0,requests:[],view:null};
  const Native=window.AudioContext;
  window.AudioContext=class extends Native {constructor(...args){super(...args);window.sampleSeek.contexts++;}};
  const create=Native.prototype.createBufferSource;
  Native.prototype.createBufferSource=function(...args){const source=create.apply(this,args),start=source.start;
    source.start=function(...values){window.sampleSeek.starts++;return start.apply(this,values);};return source;};
});
const page=await context.newPage();page.on('pageerror',error=>errors.push(error.stack));
const seek=page.locator('#studio-seek');
async function clickTrack(fraction){
  const before=await page.evaluate(()=>window.sampleSeek.requests.length),box=await seek.boundingBox();
  await page.mouse.click(box.x+7+(box.width-14)*fraction,box.y+box.height/2);
  await page.waitForFunction(before=>window.sampleSeek.requests.length>before&&window.sampleSeek.requests.at(-1).done,before);
  const result=await page.evaluate(()=>window.sampleSeek.requests.at(-1));
  assert.equal(result.error,undefined,JSON.stringify(result));
  assert.ok(Math.abs(Number(await seek.inputValue())/1000-fraction)<.03,'the clicked position must stay selected');
}
const fixture=instrument=>({schema:'tablens.score',version:1,id:'cold-'+instrument,title:'首次定位 · '+instrument,
  instrument,tempo:52,timeSignature:[4,4],capo:0,tuningMidi:[64,59,55,50,45,40],sources:[],
  measures:Array.from({length:12},(_,m)=>({id:instrument+'m'+m,number:m+1,
    events:Array.from({length:4},(_,i)=>({id:instrument+'e'+m+'-'+i,kind:'notes',duration:'1/4',notes:[{id:instrument+'n'+m+'-'+i,string:2,fret:5+i}]}))}))});
try{
  await page.goto(base+'/studio/index.html');
  await page.waitForFunction(()=>document.querySelector('#studio-seek')&&document.querySelector('#instrument option[value="steel"]')?.disabled===false);
  await page.evaluate(()=>{
    document.addEventListener('tablens:playback-view',event=>{window.sampleSeek.view={...event.detail.view};});
    document.addEventListener('tablens:seek-request',event=>{
      const entry={fraction:event.detail.fraction};window.sampleSeek.requests.push(entry);
      Promise.resolve(event.detail.promise).then(()=>entry.done=true,error=>{entry.error=error.message;entry.done=true;});
    });
  });
  assert.equal(await page.locator('.studio-playback>button').count(),1,'only one combined Play/Pause is shown');
  assert.equal(await page.locator('#stop').isVisible(),false);
  assert.equal(await page.locator('#play-selected').isVisible(),false);
  for(const instrument of ['guitar','steel','electric']){
    const score=fixture(instrument);
    await page.locator('#file-input').setInputFiles({name:score.id+'.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(score))});
    await page.waitForFunction(instrument=>document.querySelector('#instrument').value===instrument,instrument);
    await page.waitForFunction(()=>document.querySelector('#studio-seek').disabled===false);
    assert.equal(await page.locator('#play-time').textContent(),'0:00 / 0:55');
    await clickTrack(.6);
    assert.equal(await page.evaluate(()=>window.sampleSeek.view.state),'paused');
    assert.equal(await page.evaluate(()=>window.sampleSeek.contexts),0,'first-use seeking must not open the audio device');
    assert.equal(sampleRequests.length,0,'first-use seeking must not fetch or decode sample audio');
    assert.equal(await page.locator('#play').getAttribute('aria-label'),'继续');
    await page.locator('#studio-transport-more').click();
    assert.equal(await page.locator('#stop').isVisible(),true);assert.equal(await page.locator('#play-selected').isVisible(),true);
    await page.locator('#stop').click();assert.equal(await seek.inputValue(),'0');
  }
  await clickTrack(.4);await page.locator('#play').click();
  await page.waitForFunction(()=>window.sampleSeek.view?.state==='playing'&&window.sampleSeek.starts>0);
  assert.ok(sampleRequests.length>0,'actual playback prepares the selected sample instrument');
  assert.equal(await page.locator('#play').getAttribute('aria-label'),'暂停');
  await clickTrack(.7);assert.equal(await page.evaluate(()=>window.sampleSeek.view.state),'playing');
  await page.locator('#play').click();assert.equal(await page.evaluate(()=>window.sampleSeek.view.state),'paused');
  const starts=await page.evaluate(()=>window.sampleSeek.starts);
  await clickTrack(.3);assert.equal(await page.evaluate(()=>window.sampleSeek.view.state),'paused');
  assert.equal(await page.evaluate(()=>window.sampleSeek.starts),starts,'paused seeks stay silent after samples load');
  if(process.env.TABLENS_SCREENSHOTS)await page.screenshot({path:join(process.env.TABLENS_SCREENSHOTS,'studio-sample-seek.png')});
  assert.deepEqual(errors,[]);
  console.log('PASS: first-use guitar/steel/electric seek at 0:00/0:55, no early audio initialization, true sample playback, play/pause preservation and one-button transport.');
}finally{await browser.close();}
