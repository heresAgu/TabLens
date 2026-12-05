// Synth-only generated scores; all library writes are rejected by the mock.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {join} from 'node:path';
const base=(process.env.TABLENS_TEST_URL||'http://127.0.0.1:8765').replace(/\/$/,'');
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
const context=await browser.newContext({viewport:{width:1600,height:1000}}),errors=[];
await context.route('**/api/samples',route=>route.fulfill({contentType:'application/json',body:'[]'}));
await context.route('**/api/library**',route=>route.fulfill({status:route.request().method()==='GET'?200:400,contentType:'application/json',
  body:JSON.stringify(route.request().method()==='GET'?{directory:'TEST',records:[]}:{error:'test does not save personal files'})}));
await context.addInitScript(()=>{
  window.synthStarts=0;
  const proto=(window.AudioContext||window.webkitAudioContext)?.prototype;
  if(proto){const create=proto.createOscillator;proto.createOscillator=function(...args){
    const oscillator=create.apply(this,args),start=oscillator.start;
    oscillator.start=function(...values){window.synthStarts++;return start.apply(this,values);};return oscillator;
  };}
});
const page=await context.newPage();
page.on('pageerror',error=>errors.push(error.stack||error.message));
const seek=page.locator('#studio-seek'),progress=page.locator('.studio-progress');
const score=(id,bars=8)=>({schema:'tablens.score',version:1,id,title:'进度定位验收 · '+id,tempo:120,timeSignature:[4,4],capo:0,instrument:'synth',
  tuningMidi:[64,59,55,50,45,40],sources:[],measures:Array.from({length:bars},(_,m)=>({id:`${id}-m${m}`,number:m+1,
    events:Array.from({length:4},(_,i)=>({id:`${id}-e${m}-${i}`,kind:'notes',duration:'1/4',notes:[{id:`${id}-n${m}-${i}`,string:2,fret:8+i}]}))}))});
const load=async value=>{
  await page.locator('#file-input').setInputFiles({name:value.id+'.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(value))});
  await page.waitForFunction(title=>document.querySelector('#score-title').value===title,value.title);
};
const count=()=>page.evaluate(()=>window.seekRequests.length);
const snapshot=()=>page.evaluate(()=>JSON.stringify(JSON.parse(localStorage.getItem('tablens.studio.workspace.v1'))));
const shot=async name=>{if(process.env.TABLENS_SCREENSHOTS)await page.screenshot({path:join(process.env.TABLENS_SCREENSHOTS,name+'.png')});};
async function settled(){
  await page.waitForFunction(()=>window.seekRequests.at(-1)?.done);
  await page.waitForFunction(()=>document.querySelector('.studio-progress').getAttribute('aria-busy')==='false');
}
async function clickTrack(fraction){
  const before=await count(),r=await seek.boundingBox();
  await page.mouse.click(r.x+7+(r.width-14)*fraction,r.y+r.height/2);await settled();
  assert.equal(await count(),before+1,'one click sends exactly one seek request');
  const request=await page.evaluate(()=>window.seekRequests.at(-1));
  assert.ok(Math.abs(request.fraction-fraction)<.025,JSON.stringify(request));assert.equal(request.error,undefined);
}
async function startDrag(fraction){
  const r=await seek.boundingBox(),value=Number(await seek.inputValue())/1000;
  await page.mouse.move(r.x+7+(r.width-14)*value,r.y+r.height/2);await page.mouse.down();
  await page.mouse.move(r.x+7+(r.width-14)*fraction,r.y+r.height/2,{steps:6});
}
async function key(name){const before=await count();await seek.press(name);await settled();assert.equal(await count(),before+1);}
async function gateNextAudio(){
  await page.evaluate(async()=>{
    const {Player}=await import('/playback.js'),original=Player.prototype.audio;
    const gate={entered:false,completed:false};let first=true;window.seekAudioGate=gate;
    Player.prototype.audio=async function(...args){
      if(!first)return original.apply(this,args);
      first=false;gate.entered=true;await new Promise(resolve=>{gate.release=resolve;});
      try{return await original.apply(this,args);}finally{gate.completed=true;}
    };
    gate.restore=()=>{Player.prototype.audio=original;};
  });
}
async function releaseAudioGate(){
  await page.evaluate(()=>window.seekAudioGate.release());
  await page.waitForFunction(()=>window.seekAudioGate.completed);
  await page.evaluate(()=>window.seekAudioGate.restore());
}
try{
  await page.goto(base+'/studio/index.html');await page.waitForFunction(()=>document.querySelector('#score-title')?.value==='未命名乐谱');
  if(await page.locator('#files-sidebar').isVisible())await page.locator('#files-close').click();
  await page.evaluate(()=>{
    window.seekRequests=[];window.seekState=null;window.seekPlayback=null;
    document.addEventListener('tablens:seek-state',event=>{window.seekState={...event.detail};});
    document.addEventListener('tablens:playback-view',event=>{window.seekPlayback={...event.detail.view};});
    document.addEventListener('tablens:seek-request',event=>{
      const entry={fraction:event.detail.fraction};window.seekRequests.push(entry);
      if(!event.detail.promise?.then)entry.error='missing app promise';
      Promise.resolve(event.detail.promise).then(()=>{entry.done=true;},error=>{entry.error=error.message;entry.done=true;});
    });
  });
  assert.equal(await seek.isDisabled(),true);assert.ok((await seek.getAttribute('aria-valuetext')).length>0,'disabled slider explains why');
  const fixture=score('full');await load(fixture);
  await page.waitForFunction(()=>window.seekState?.enabled&&window.seekState.total===16);
  assert.equal(await seek.isEnabled(),true);assert.equal(await seek.getAttribute('min'),'0');assert.equal(await seek.getAttribute('max'),'1000');
  assert.ok((await page.locator('#play-time').textContent()).endsWith('0:16'),'duration is ready before the first playback');
  const unchanged=await snapshot();

  await clickTrack(.35);
  assert.equal(await page.evaluate(()=>window.seekPlayback.state),'paused');
  assert.equal(await page.evaluate(()=>window.synthStarts),0,'seeking while stopped does not start audio');
  assert.match(await page.locator('#play').textContent(),/继续/);
  await page.locator('#play').click();await page.waitForFunction(()=>window.seekPlayback?.state==='playing');
  await clickTrack(.6);assert.equal(await page.evaluate(()=>window.seekPlayback.state),'playing','playing seek keeps playback running');
  const beforeDrag=await count();await startDrag(.8);
  const pendingValue=await seek.inputValue(),pendingClock=await page.locator('#play-time').textContent();
  await page.waitForTimeout(120);
  assert.equal(await count(),beforeDrag,'moving a thumb does not repeatedly load/seek');
  assert.equal(await seek.inputValue(),pendingValue,'playback frames do not steal the dragged position');
  assert.equal(await page.locator('#play-time').textContent(),pendingClock,'preview time stays with the dragged position');
  assert.equal(await page.locator('#studio-seek-preview').isVisible(),true);
  await page.mouse.up();await settled();assert.equal(await count(),beforeDrag+1);
  assert.equal(await page.evaluate(()=>window.seekPlayback.state),'playing');
  await page.locator('#play').click();await page.waitForFunction(()=>window.seekPlayback?.state==='paused');
  const starts=await page.evaluate(()=>window.synthStarts),pausedRequests=await count();
  await startDrag(.2);await page.mouse.up();await settled();
  assert.equal(await count(),pausedRequests+1);assert.equal(await page.evaluate(()=>window.seekPlayback.state),'paused');
  assert.equal(await page.evaluate(()=>window.synthStarts),starts,'paused drag remains silent');

  const beforeCancel=await count(),original=await seek.inputValue();
  await startDrag(.75);await page.keyboard.press('Escape');await page.mouse.up();
  assert.equal(await count(),beforeCancel);assert.equal(await seek.inputValue(),original,'Escape restores the live playback position');
  await startDrag(.7);await seek.dispatchEvent('pointercancel');await page.mouse.up();
  assert.equal(await count(),beforeCancel);assert.equal(await seek.inputValue(),original,'pointer cancellation restores the live position');
  await startDrag(.8);await page.evaluate(()=>document.querySelector('#stop').click());await page.mouse.up();
  assert.equal(await count(),beforeCancel);assert.equal(await seek.inputValue(),'0','explicit Stop cancels the current scrub');
  // Hold the bridge promise after the real seek finishes. Stop must also clear
  // this unresolved UI transaction, and its late completion cannot revive it.
  await page.evaluate(()=>document.addEventListener('tablens:seek-request',event=>{
    const actual=event.detail.promise;
    event.detail.promise=Promise.resolve(actual).then(()=>new Promise(resolve=>{window.releaseSeekUi=resolve;}));
  },{once:true}));
  const pendingRect=await seek.boundingBox();
  await page.mouse.click(pendingRect.x+7+(pendingRect.width-14)*.55,pendingRect.y+pendingRect.height/2);
  await page.waitForFunction(()=>document.querySelector('.studio-progress').getAttribute('aria-busy')==='true'&&typeof window.releaseSeekUi==='function');
  await page.evaluate(()=>document.querySelector('#stop').click());
  assert.equal(await seek.inputValue(),'0');assert.equal(await progress.getAttribute('aria-busy'),'false');
  await page.evaluate(()=>window.releaseSeekUi());
  assert.equal(await seek.inputValue(),'0','late completion after Stop cannot restore the old target');
  await key('End');assert.equal(await seek.inputValue(),'1000');
  assert.equal(await page.evaluate(()=>window.seekPlayback.state),'paused');
  assert.equal(await page.locator('#play-time').textContent(),'0:16 / 0:16');
  await key('Home');assert.equal(await seek.inputValue(),'0');
  await key('ArrowRight');assert.equal(await page.locator('#play-time').textContent(),'0:05 / 0:16');
  await key('ArrowLeft');assert.equal(await seek.inputValue(),'0');

  // EOF replay is a playback intent even while its first audio() is pending.
  // The later seek must supersede that preparation and retain the play intent.
  await key('End');await gateNextAudio();
  await page.evaluate(()=>document.querySelector('#play').click());
  await page.waitForFunction(()=>window.seekAudioGate.entered);
  await clickTrack(.5);
  assert.equal(await page.evaluate(()=>window.seekPlayback.state),'playing','seeking during EOF replay preparation continues playback');
  assert.ok(await page.evaluate(()=>window.seekPlayback.time>=7.8&&window.seekPlayback.total===16));
  await releaseAudioGate();
  assert.equal(await page.evaluate(()=>window.seekPlayback.state),'playing');
  assert.ok(await page.evaluate(()=>window.seekPlayback.time>=7.8&&window.seekPlayback.total===16),'old EOF preparation cannot reset the latest seek to the beginning');
  await page.evaluate(()=>document.querySelector('#stop').click());

  // A stopped "play from selection" initially has no Player.data. Its pending
  // excerpt must still own the slider's total and subsequent seek coordinates.
  const selectedEvent='full-e3-0'; // Measure 4, original start 6s, excerpt 10s.
  await page.locator(`#tab-view .has-note[data-event="${selectedEvent}"]`).click();
  assert.equal(await page.locator(`#tab-view .selected-note[data-event="${selectedEvent}"]`).count(),1);
  await gateNextAudio();
  await page.evaluate(()=>document.querySelector('#play-selected').click());
  await page.waitForFunction(()=>window.seekAudioGate.entered);
  await page.waitForFunction(()=>window.seekState?.enabled&&window.seekState.total===10);
  assert.ok((await page.locator('#play-time').textContent()).endsWith('0:10'),'selected excerpt duration is available during its first preparation');
  const excerptRequests=await count();await startDrag(.5);await page.mouse.up();await settled();
  assert.equal(await count(),excerptRequests+1);
  assert.equal(await page.evaluate(()=>window.seekPlayback.state),'playing');
  assert.ok(await page.evaluate(()=>window.seekPlayback.total===10&&window.seekPlayback.time>=4.8&&window.seekPlayback.event?.measure>=4),
    'the seek uses the pending excerpt and cannot select events before the original selected note');
  await releaseAudioGate();
  assert.ok(await page.evaluate(()=>window.seekPlayback.state==='playing'&&window.seekPlayback.total===10&&window.seekPlayback.time>=4.8&&window.seekPlayback.event?.measure>=4),
    'late selected-play preparation cannot replace the newer excerpt seek');
  await page.evaluate(()=>document.querySelector('#stop').click());
  await page.waitForFunction(()=>window.seekState.total===16);

  await page.locator('#studio-transport-more').click();await page.locator('#practice-settings').click();
  await page.locator('#range-from').selectOption('2');await page.locator('#range-to').selectOption('3');
  await page.locator('#practice-close').click();
  await page.waitForFunction(()=>window.seekState?.enabled&&window.seekState.total===4);
  await page.locator('#loop').check();await clickTrack(.9);
  await page.locator('#play').click();await page.waitForFunction(()=>window.seekPlayback?.state==='playing'&&window.seekPlayback.time<2);
  assert.equal(await page.evaluate(()=>window.seekPlayback.total),4,'seek and looping use the selected practice range');
  await page.locator('#play').click();await page.waitForFunction(()=>window.seekPlayback.state==='paused');
  await key('End');assert.equal(await seek.inputValue(),'0','loop end wraps to the range start');
  assert.equal(await snapshot(),unchanged,'seeking, practice range and loop settings never rewrite the score JSON');

  const beforeChange=await count(),invalid=score('incomplete');invalid.measures[0].events[0].duration=null;
  await startDrag(.65);await load(invalid);await page.mouse.up();
  await page.waitForFunction(()=>document.querySelector('#studio-seek').disabled);
  assert.equal(await count(),beforeChange,'a score change cancels an unfinished drag');
  assert.match(await seek.getAttribute('aria-valuetext'),/节奏|时值/);
  await load(score('short',4));await page.waitForFunction(()=>window.seekState?.enabled&&window.seekState.total===8);
  assert.equal(await seek.inputValue(),'0');assert.equal(await page.locator('#play-time').textContent(),'0:00 / 0:08');
  await startDrag(.7);await load(score('same-duration',4));await page.mouse.up();
  assert.equal(await count(),beforeChange,'same-duration score IDs still cancel the previous score drag');
  assert.equal(await seek.inputValue(),'0');
  await page.setViewportSize({width:800,height:850});
  assert.equal(await seek.isVisible(),true);const r=await seek.boundingBox();
  assert.ok(r.height>=20&&r.x>=0&&r.x+r.width<=800,'narrow layout keeps an accessible seek target');
  await clickTrack(.5);await shot('studio-seek-800');
  assert.ok((await seek.getAttribute('aria-valuetext')).includes('0:08'));
  assert.ok((await page.evaluate(()=>window.seekRequests)).every(request=>request.fraction>=0&&request.fraction<=1&&!request.error));
  assert.deepEqual(errors,[]);
  console.log('PASS: ready duration, stopped/paused silent seeking, playing resume, one seek per drag, frame-safe preview, Escape/cancel, keyboard/EOF, pending EOF replay and selected excerpt races, range/loop, score invalidation, immutable score JSON and 800px hit target.');
}finally{await browser.close();}
