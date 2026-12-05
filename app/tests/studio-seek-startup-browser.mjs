// Reproduce first-use seeking with restored scores and pending editor fields.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const base=(process.env.TABLENS_TEST_URL||'http://127.0.0.1:8765').replace(/\/$/,'');
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
const context=await browser.newContext({viewport:{width:1600,height:1000}}),errors=[],failures=[];
const score=id=>({schema:'tablens.score',version:1,id,title:'首次定位验收 · '+id,tempo:80,timeSignature:[4,4],capo:0,instrument:'synth',
  tuningMidi:[64,59,55,50,45,40],sources:[],measures:Array.from({length:30},(_,m)=>({id:`${id}-m${m}`,number:m+1,
    events:Array.from({length:4},(_,i)=>({id:`${id}-e${m}-${i}`,kind:'notes',duration:'1/4',notes:[{id:`${id}-n${m}-${i}`,string:2,fret:8+i}]}))}))});
const cached=score('cache'),library=score('library'),unknown=score('unknown');unknown.measures[0].events[0].duration=null;
const records=[library,unknown].map((value,i)=>({id:String(i+1).padStart(24,'0'),title:value.title,filename:value.id+'.tablens.json',revision:'b'.repeat(64),modifiedAt:new Date().toISOString(),measures:30,notes:120}));
await context.route('**/api/samples',route=>route.fulfill({contentType:'application/json',body:'[]'}));
await context.route('**/api/library**',route=>{
  const path=new URL(route.request().url()).pathname,index=records.findIndex(record=>path.endsWith('/'+record.id));
  return route.fulfill({status:route.request().method()==='GET'?200:400,contentType:'application/json',
    body:JSON.stringify(path==='/api/library'?{directory:'TEST',records}:index>=0?{record:records[index],score:[library,unknown][index]}:{error:'no writes in test'})});
});
await context.addInitScript(value=>{
  if(!sessionStorage.getItem('seek-startup-seeded')){
    localStorage.setItem('tablens.studio.workspace.v1',JSON.stringify(value));
    localStorage.setItem('tablens.studio.layout.v1',JSON.stringify({mode:'compose',practiceView:'tab',readerVersion:1}));
    localStorage.setItem('tablens.studio.appearanceControls.v1',JSON.stringify({uiSize:'large',tabSize:'default',background:{type:'glow',strength:40}}));
    localStorage.setItem('tablens.studio.librarySidebar.v1','closed');localStorage.setItem('tablens.studio.studioVisited.v1','true');
    sessionStorage.setItem('seek-startup-seeded','1');
  }
  window.seekStartup={requests:[],states:[],events:[]};
  document.addEventListener('tablens:seek-request',event=>window.seekStartup.requests.push(event.detail.fraction));
  document.addEventListener('tablens:seek-state',event=>{window.seekStartup.states.push({...event.detail});});
  for(const type of ['pointerdown','input','change','pointerup','focusin','focusout'])document.addEventListener(type,event=>{
    if(event.target?.id==='studio-seek')window.seekStartup.events.push({type,value:event.target.value,disabled:event.target.disabled,state:window.seekStartup.states.at(-1)});
  });
},cached);
const page=await context.newPage();
page.on('pageerror',error=>errors.push(error.stack||error.message));
const seek=page.locator('#studio-seek');
async function ready(title){await page.waitForFunction(value=>document.querySelector('#score-title')?.value===value,title);await seek.waitFor({state:'visible'});}
async function inspect(label){return page.evaluate(label=>({label,title:document.querySelector('#score-title').value,disabled:document.querySelector('#studio-seek').disabled,
  value:document.querySelector('#studio-seek').value,time:document.querySelector('#play-time').textContent,
  state:window.seekStartup.states.at(-1),requests:[...window.seekStartup.requests],events:window.seekStartup.events.slice(-7)}),label);}
async function nativeClick(label,y=.5,reset=true){
  if(reset)await page.evaluate(()=>document.querySelector('#stop').click());
  const before=await page.evaluate(()=>window.seekStartup.requests.length),r=await seek.boundingBox();
  await page.mouse.click(r.x+7+(r.width-14)*.55,r.y+r.height*y);
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const result=await inspect(label),ok=!result.disabled&&result.requests.length===before+1&&Number(result.value)>400;
  if(!ok){failures.push(result);console.log('STARTUP SEEK FAILURE',JSON.stringify(result));}
  else if(process.env.TABLENS_SEEK_TRACE)console.log('STARTUP SEEK OK',JSON.stringify({label,disabled:result.disabled,value:result.value,time:result.time,state:result.state,requests:result.requests.length-before}));
  return result;
}
async function openLibrary(index){
  if(!await page.locator('#files-sidebar').isVisible())await page.locator('#next-library-toggle').click();
  await page.locator(`[data-library-id="${records[index].id}"]`).click();await ready(records[index].title);
  if(await page.locator('#files-sidebar').isVisible())await page.locator('#files-close').click();
}
try{
  await page.goto(base+'/studio/index.html');await ready(cached.title);
  if(process.env.TABLENS_SEEK_TRACE)console.log('STARTUP INITIAL',JSON.stringify(await inspect('cache ready before any playback')));
  for(const y of [.5,.1,.9])await nativeClick('localStorage restored y='+y,y,false);
  await page.locator('#score-title').focus();
  const foreground=await context.newPage();await foreground.goto('about:blank');await page.bringToFront();await foreground.close();
  await nativeClick('restored page after foreground and input focus');
  await page.evaluate(async()=>{
    const {getDraft}=await import('/drafts.js');if(!await getDraft('cache'))throw Error('draft did not persist');
    localStorage.removeItem('tablens.studio.workspace.v1');localStorage.removeItem('tablens.studio.activeDraft.v1');
  });
  await page.reload();await ready(cached.title);await nativeClick('IndexedDB open-tabs restore');
  await openLibrary(0);await nativeClick('saved library open');
  await page.reload();await ready(library.title);await nativeClick('saved library reload');

  // These edits are intentionally left unconfirmed until the first track click.
  await page.evaluate(()=>document.querySelector('#stop').click());
  const expectedInline=await page.evaluate(()=>JSON.parse(localStorage.getItem('tablens.studio.workspace.v1')));
  expectedInline.measures[0].events[0].notes[0].fret=14;delete expectedInline.modifiedAt;
  const note=page.locator('#tab-view .has-note[data-event="library-e0-0"]');
  await note.click();await note.click();await page.locator('#inline-fret').fill('14');
  await nativeClick('first click commits pending inline fret',.5,false);
  assert.equal(await page.locator('#inline-fret').count(),0);
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('tablens.studio.workspace.v1')).measures[0].events[0].notes[0].fret),14,'the pending fret edit is committed before seeking');
  assert.deepEqual(await page.evaluate(()=>{const value=JSON.parse(localStorage.getItem('tablens.studio.workspace.v1'));delete value.modifiedAt;return value;}),expectedInline,'only the intentional fret edit changes the score');
  await page.evaluate(()=>document.querySelector('#stop').click());await page.locator('#tempo').fill('100');
  const expectedTempo=structuredClone(expectedInline);expectedTempo.tempo=100;
  await nativeClick('first click commits pending tempo',.5,false);
  assert.equal(await page.locator('#tempo').inputValue(),'100');
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('tablens.studio.workspace.v1')).tempo),100);
  assert.deepEqual(await page.evaluate(()=>{const value=JSON.parse(localStorage.getItem('tablens.studio.workspace.v1'));delete value.modifiedAt;return value;}),expectedTempo,'only the intentional tempo edit changes the score');

  await openLibrary(1);assert.equal(await seek.isDisabled(),true);
  assert.match(await seek.getAttribute('aria-valuetext'),/节奏|时值/,'unknown rhythm remains disabled with an actionable reason');
  assert.deepEqual(errors,[]);assert.deepEqual(failures,[],'every first click with a complete score should issue a seek and change position');
  console.log('PASS: first-load/reload/cache/IndexedDB/library, appearance and layout preferences, native track hit height, foreground focus and pending inline/tempo edits.');
}finally{await browser.close();}
