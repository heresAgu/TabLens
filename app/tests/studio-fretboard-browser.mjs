// Deterministic visual checks use the real voice plan, without playing audio.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {join} from 'node:path';
const base=(process.env.TABLENS_TEST_URL||'http://127.0.0.1:8765').replace(/\/$/,'');
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
const context=await browser.newContext({viewport:{width:1500,height:1000}}),errors=[];
await context.route('**/api/samples',r=>r.fulfill({contentType:'application/json',body:'[]'}));
await context.route('**/api/library',r=>r.fulfill({contentType:'application/json',body:'{"directory":"TEST","records":[]}'}));
const page=await context.newPage();page.on('pageerror',e=>errors.push(e.stack));
const board=page.locator('#next-fretboard'),notes=page.locator('.next-fret-note:not(.next-fret-releasing)');
const shot=async name=>{if(process.env.TABLENS_SCREENSHOTS){await page.waitForTimeout(110);await board.screenshot({path:join(process.env.TABLENS_SCREENSHOTS,name+'.png')});}};
try{
  await page.goto(base+'/studio/index.html');await page.waitForFunction(()=>document.querySelector('#studio-selection-value'));
  await page.waitForFunction(()=>document.querySelector('#score-title').value==='未命名乐谱');
  const score={schema:'tablens.score',version:1,id:'marker-probe',title:'指板样式验收',tempo:60,timeSignature:[6,4],capo:0,instrument:'synth',tuningMidi:[64,59,55,50,45,40],sources:[],
    measures:[{id:'m',number:1,events:[
      {id:'chord',kind:'notes',duration:'1/4',notes:Array.from({length:6},(_,i)=>({id:'chord-'+i,string:i+1,fret:12}))},
      {id:'a',kind:'notes',duration:'1/4',notes:[{id:'n1',string:2,fret:5}]},
      {id:'b',kind:'notes',duration:'1/4',notes:[{id:'n2',string:2,fret:9,technique:{type:'slide',fromNoteId:'n1',ratio:.4}}]},
      {id:'c',kind:'notes',duration:'1/4',notes:[{id:'n3',string:2,fret:12,technique:{type:'hammer',fromNoteId:'n2'}}]},
      {id:'d',kind:'notes',duration:'1/4',notes:[{id:'n4',string:2,fret:9,technique:{type:'pull',fromNoteId:'n3'},bend:{semitones:2,reachRatio:.35,release:false},vibrato:{depth:28,rate:5,delay:.2}}]},
      {id:'high',kind:'notes',duration:'1/4',notes:[{id:'n5',string:1,fret:24}]}
    ]}]};
  await page.locator('#file-input').setInputFiles({name:'marker.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(score))});
  await page.waitForFunction(()=>document.querySelector('#score-title').value==='指板样式验收');
  if(!await board.isVisible())await page.evaluate(()=>document.querySelector('#next-fret-toggle').click());
  const setTime=async (time,state='paused')=>page.evaluate(({time,state})=>window.markerAt(time,state),{time,state});
  await page.evaluate(async score=>{
    const {timeline,voicePlan}=await import('/playback.js'),data=timeline(score,60),plan=voicePlan(data,{sustain:'timed'});
    window.markerAt=(time,state='paused')=>document.dispatchEvent(new CustomEvent('tablens:playback-view',{detail:{score,plan,timeline:data,animationTime:time,
      view:{state,time,event:data.events.find(e=>time>=e.start&&time<e.start+e.duration)}}}));
    window.markerAt(.25);
  },score);
  assert.equal(await notes.count(),6,'all held chord notes remain visible');
  async function readableChord(){
    const geometry=await notes.evaluateAll(nodes=>nodes.map(n=>{
      const c=n.querySelector('.next-fret-dot').getBoundingClientRect(),d=n.querySelector('.next-fret-digit').getBoundingClientRect();
      return {top:c.top,bottom:c.bottom,width:c.width,labelWidth:d.width};
    }));
    for(let i=1;i<geometry.length;i++)assert.ok(geometry[i].top>geometry[i-1].bottom,'same-fret chord markers must not overlap adjacent strings');
    assert.ok(geometry.every(x=>x.labelWidth<x.width),'two-digit frets fit inside the contact');
    assert.ok((await board.boundingBox()).y+(await board.boundingBox()).height<=(await page.locator('.practice-panel').boundingBox()).y+1,'the board fits its reserved row');
  }
  await readableChord();await shot('studio-fretboard-chord-light');
  await page.locator('#next-fret-size').click();await readableChord();await shot('studio-fretboard-chord-expanded');
  await page.locator('#next-fret-size').click();
  await setTime(1.85);
  const moving=notes.filter({has:page.locator('.next-fret-dot')});
  assert.equal(await moving.getAttribute('data-moving'),'true');assert.ok(Math.abs(Number(await moving.getAttribute('data-fret'))-7.5)<.001);
  assert.equal(await page.locator('.next-upcoming-note,#next-fret-next').count(),0);
  await shot('studio-fretboard-slide-light');
  await setTime(4.61);
  const bent=page.locator('.next-fret-note:not(.next-fret-releasing)[data-gesture="bend"]');
  const anchor=()=>bent.evaluate(n=>new DOMPoint(0,Number(n.querySelector('.next-fret-origin').getAttribute('cy'))).matrixTransform(n.getCTM()).y);
  const original=await anchor();assert.ok(Number(await bent.locator('.next-fret-origin').getAttribute('opacity'))>0);
  await setTime(4.66);assert.ok(Math.abs(await anchor()-original)<.01,'bend ghost stays at the actual fret contact');
  assert.doesNotMatch(await page.locator('[data-neck-string="2"]').getAttribute('d'),/Q/,'bends leave the physical string fixed');
  await shot('studio-fretboard-bend-light');

  for(let t=1.6;t<=1.705;t+=.016)await setTime(t,'playing');
  const echoes=page.locator('.next-fret-echo');
  assert.ok(await echoes.count()>0&&await echoes.count()<=4,'a continuous slide has a short bounded tail');
  assert.equal(await echoes.locator('text').count(),0,'afterimages must never add competing fret digits');
  assert.ok(await echoes.evaluateAll(nodes=>nodes.every(n=>Number(n.dataset.echoTime)<1.705)));
  assert.ok(Number(await notes.getAttribute('data-fret'))<9,'a slide never previews its unreached destination');
  const frozen=await echoes.evaluateAll(nodes=>nodes.map(n=>n.outerHTML));
  await setTime(1.696);await page.waitForTimeout(160);
  assert.deepEqual(await echoes.evaluateAll(nodes=>nodes.map(n=>n.outerHTML)),frozen,'pause freezes the afterimages');
  await shot('studio-fretboard-slide-echo');
  await setTime(4.2);assert.equal(await echoes.count(),0,'seeking cannot connect unrelated playback positions');
  for(let i=0;i<=63;i++)await setTime(4+i/60,'playing');
  assert.equal(await notes.getAttribute('data-fret'),'24','the picked landing stays on its beat');
  assert.ok(await page.locator('.next-fret-echo[data-echo-kind="move"]').count()>0,'a cross-string picked change has a separate motion echo');
  await shot('studio-fretboard-picked-echo');
  await page.locator('#next-fret-motion').click();assert.equal(await echoes.count(),0);
  await page.locator('#next-fret-motion').click();
  for(let t=1.6;t<=1.705;t+=.016)await setTime(t,'playing');
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.waitForFunction(()=>document.querySelector('#next-fretboard').dataset.motion==='false');
  assert.equal(await echoes.count(),0);
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.waitForFunction(()=>document.querySelector('#next-fretboard').dataset.motion==='true');
  await page.locator('#next-fret-trails').click();assert.equal(await echoes.count(),0);
  await page.locator('#next-fret-trails').click();
  await page.waitForTimeout(110);await setTime(5.2);
  assert.equal(await notes.getAttribute('data-fret'),'24');
  assert.equal(await page.locator('[data-neck-fret]').count(),24);
  await page.evaluate(()=>window.TabLensTheme.setTheme('dark'));await setTime(.25);await shot('studio-fretboard-chord-dark');
  await page.setViewportSize({width:800,height:800});await readableChord();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  assert.deepEqual(errors,[]);console.log('PASS: readable chords, 24 frets, exact slide timing, short motion echoes, paused/seek-safe tails, motion/reduced settings, stable bend ghost and responsive light/dark boards.');
}finally{await browser.close();}
