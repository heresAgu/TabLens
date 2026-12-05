// Real static V4 UI, real IndexedDB, generated scores only. No mocked app APIs.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
const base=(process.env.TABLENS_TEST_URL||'http://127.0.0.1:8765').replace(/\/$/,'');
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
const context=await browser.newContext({viewport:{width:1600,height:1050},acceptDownloads:true}),errors=[],apiRequests=[];
await context.route('**/api/**',route=>{apiRequests.push(route.request().url());return route.abort('blockedbyclient');});
await context.addInitScript(()=>{
  window.v4Test={starts:0,requests:[],seek:null,view:null};
  document.addEventListener('tablens:seek-state',event=>{window.v4Test.seek={...event.detail};});
  document.addEventListener('tablens:playback-view',event=>{window.v4Test.view={...event.detail.view};});
  document.addEventListener('tablens:seek-request',event=>{
    const item={fraction:event.detail.fraction};window.v4Test.requests.push(item);
    Promise.resolve(event.detail.promise).then(()=>{item.done=true;},error=>{item.done=true;item.error=error.message;});
  });
  const proto=(window.AudioContext||window.webkitAudioContext)?.prototype;
  if(proto){const create=proto.createOscillator;proto.createOscillator=function(...args){
    const oscillator=create.apply(this,args),start=oscillator.start;
    oscillator.start=function(...values){window.v4Test.starts++;return start.apply(this,values);};return oscillator;
  };}
});
const page=await context.newPage();
page.on('pageerror',error=>errors.push(error.stack||error.message));
const current=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('tablens.v4.workspace.v1')));
const api=async path=>page.evaluate(async path=>{const{localApiFetch}=await import('/v4/local-api.js');const response=await localApiFetch(path);return response.json();},path);
const load=async fixture=>{
  await page.locator('#file-input').setInputFiles({name:fixture.id+'.tablens.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(fixture))});
  await page.waitForFunction(title=>document.querySelector('#score-title').value===title,fixture.title);
};
const fixture=(id,title,sourceImage)=>({schema:'tablens.score',version:1,id,title,tempo:120,timeSignature:[4,4],capo:0,instrument:'synth',
  tuningMidi:[64,59,55,50,45,40],sources:[{id:'page',name:'generated.png',width:1200,height:480,dataUrl:sourceImage}],
  measures:Array.from({length:12},(_,m)=>({id:`${id}-m${m}`,number:m+1,source:{pageId:'page',box:[m%4*300,Math.floor(m/4)*160,(m%4+1)*300,(Math.floor(m/4)+1)*160]},
    events:Array.from({length:4},(_,n)=>({id:`${id}-e${m}-${n}`,kind:'notes',duration:'1/4',notes:[{id:`${id}-n${m}-${n}`,string:[2,3,2,1][n],fret:[8,7,10,8][n]}]}))}))});
const clickSeek=async fraction=>{
  const seek=page.locator('#studio-seek'),rect=await seek.boundingBox(),before=await page.evaluate(()=>window.v4Test.requests.length);
  await page.mouse.click(rect.x+7+(rect.width-14)*fraction,rect.y+rect.height/2);
  await page.waitForFunction(()=>window.v4Test.requests.at(-1)?.done&&document.querySelector('.studio-progress').getAttribute('aria-busy')==='false');
  const requests=await page.evaluate(()=>window.v4Test.requests);
  assert.equal(requests.length,before+1);assert.equal(requests.at(-1).error,undefined);
  assert.ok(Math.abs(requests.at(-1).fraction-fraction)<.03);
};

try{
  await page.goto(base+'/v4/');
  await page.waitForFunction(()=>document.querySelector('#score-title')?.value==='未命名乐谱');
  assert.equal(await page.locator('html').getAttribute('data-web-edition'),'v4');
  const image=await page.evaluate(()=>{
    const canvas=document.createElement('canvas');canvas.width=1200;canvas.height=480;const c=canvas.getContext('2d');
    c.fillStyle='#fffefa';c.fillRect(0,0,1200,480);c.font='18px sans-serif';
    for(let row=0;row<3;row++)for(let bar=0;bar<4;bar++){
      const x=bar*300,y=row*160;c.fillStyle='#747b79';c.font='13px sans-serif';c.fillText(String(row*4+bar+1),x+12,y+20);
      c.strokeStyle='#b5bbb7';c.lineWidth=1;
      for(let string=0;string<6;string++){c.beginPath();c.moveTo(x+9,y+44+string*15);c.lineTo(x+299,y+44+string*15);c.stroke();}
      c.strokeStyle='#818b84';c.beginPath();c.moveTo(x+299,y+44);c.lineTo(x+299,y+119);c.stroke();
      c.font='18px sans-serif';for(let note=0;note<4;note++){
        const nx=x+42+note*65,ny=y+44+([2,3,2,1][note]-1)*15;
        c.fillStyle='#fffefa';c.fillRect(nx-5,ny-10,26,20);c.fillStyle='#343e39';c.fillText(String([8,7,10,8][note]),nx,ny+6);
        c.strokeStyle='#526b5e';c.beginPath();c.moveTo(nx+8,y+127);c.lineTo(nx+8,y+143);c.stroke();
      }
    }return canvas.toDataURL('image/png');
  });
  const first=fixture('v4-ui-first','City Lights · 在线练习',image),second=fixture('v4-ui-second','Evening Sketch · 未保存编曲',image);
  await load(first);
  assert.equal((await current()).measures[0].events[0].notes[0].fret,8);
  await page.getByRole('button',{name:'品位加一',exact:true}).click();
  assert.equal((await current()).measures[0].events[0].notes[0].fret,9);
  await page.locator('#undo').click();assert.equal((await current()).measures[0].events[0].notes[0].fret,8);
  await page.keyboard.press('Control+s');
  await page.waitForFunction(()=>document.querySelector('#save-status').textContent.includes('✓'));
  let library=await api('/api/library');
  assert.equal(library.records.length,1);assert.equal(library.records[0].title,first.title);
  const record=library.records[0];
  const saved=await api('/api/library/'+record.id);
  assert.equal(saved.score.sources[0].dataUrl,image);
  assert.equal(saved.score.measures[0].events[0].notes[0].fret,8);
  assert.equal(await page.locator(`.document-tab[data-tab-id="${first.id}"]`).evaluate(node=>node.classList.contains('dirty')),false);

  await load(second);await page.getByRole('button',{name:'品位加一',exact:true}).click();
  assert.equal((await current()).measures[0].events[0].notes[0].fret,9);
  assert.equal(await page.locator(`.document-tab[data-tab-id="${second.id}"]`).evaluate(node=>node.classList.contains('dirty')),true);
  await page.reload();await page.waitForFunction(title=>document.querySelector('#score-title')?.value===title,second.title);
  assert.equal(await page.locator(`.document-tab[data-tab-id="${first.id}"]`).count(),1);
  assert.equal(await page.locator(`.document-tab[data-tab-id="${second.id}"]`).count(),1);
  assert.equal((await current()).measures[0].events[0].notes[0].fret,9,'an unsaved tab survives reload');
  assert.equal((await api('/api/library')).records.length,1,'automatic drafts are separate from explicit saves');

  // Close the saved tab, then reopen it from the visible library rather than
  // merely reusing an already open tab. The unsaved composition stays intact.
  await page.locator(`.document-tab[data-tab-id="${first.id}"] .document-tab-close`).click();
  if(!await page.locator('#files-sidebar').isVisible())await page.locator('#next-library-toggle').click();
  await page.locator('#files-query').fill('City Lights');await page.locator('#files-manage').click();
  const savedRow=page.locator(`.next-library-item[data-library-id="${record.id}"]`);
  await savedRow.click();await page.waitForFunction(title=>document.querySelector('#score-title').value===title,first.title);
  assert.equal((await current()).measures[0].events[0].notes[0].fret,8);
  assert.equal(await page.locator(`.document-tab[data-tab-id="${second.id}"]`).count(),1);
  const downloadPromise=page.waitForEvent('download');await page.locator('#export-file').click();const download=await downloadPromise;
  assert.match(download.suggestedFilename(),/\.tablens\.json$/);
  const exported=JSON.parse(await readFile(await download.path(),'utf8'));
  assert.equal(exported.id,first.id);assert.equal(exported.sources[0].dataUrl,image);
  assert.equal(exported.libraryRecord,undefined);
  console.log('PASS: import/edit/undo, Ctrl+S, saved/unsaved tab restoration, library reopen and original-image export.');

  // Real synth playback: stopped/paused seek is silent; a playing seek resumes.
  await page.locator('#files-close').click();
  await page.locator('#layout-mode [data-mode="practice"]').click();
  await page.locator('#practice-view [data-practice-view="tab"]').click();
  await page.waitForFunction(()=>window.v4Test.seek?.enabled&&window.v4Test.seek.total===24);
  await clickSeek(.3);
  assert.equal(await page.evaluate(()=>window.v4Test.view.state),'paused');
  assert.equal(await page.evaluate(()=>window.v4Test.starts),0,'first seek does not start synth audio');
  await page.locator('#play').click();await page.waitForFunction(()=>window.v4Test.view?.state==='playing');
  await page.waitForFunction(()=>window.v4Test.starts>0);
  await clickSeek(.5);assert.equal(await page.evaluate(()=>window.v4Test.view.state),'playing');
  await page.locator('#play').click();await page.waitForFunction(()=>window.v4Test.view.state==='paused');
  const starts=await page.evaluate(()=>window.v4Test.starts);await clickSeek(.15);
  assert.equal(await page.evaluate(()=>window.v4Test.view.state),'paused');
  assert.equal(await page.evaluate(()=>window.v4Test.starts),starts,'paused seeking never starts voices');
  await page.locator('#studio-transport-more').click();await page.locator('#stop').click();
  await page.screenshot({path:process.env.TABLENS_V4_PREVIEW||resolve('v4-preview.png')});
  console.log('PASS: real synth playback, silent stopped/paused seek, running seek and practice screenshot.');

  // Full optional electric bank is available on the release test server. If it
  // is omitted from a lightweight build, synth/storage checks still run above.
  await page.locator(`.document-tab[data-tab-id="${second.id}"] .document-tab-main`).click();
  await page.locator('#layout-mode [data-mode="tone"]').click();
  if(await page.locator('#amp-enable-electric').isEnabled()){
    await page.locator('#amp-enable-electric').click();
    await page.waitForFunction(()=>!document.querySelector('#amp-save-preset').disabled);
    await page.locator('#amp-save-preset').click();await page.locator('#tone-name').fill('V4 在线测试音色');
    await page.locator('#tone-name-confirm').click();await page.waitForFunction(()=>!document.querySelector('#tone-name-dialog').open);
    const tones=await api('/api/tones');assert.equal(tones.presets.length,1);assert.equal(tones.presets[0].name,'V4 在线测试音色');
    assert.equal(await page.locator('#amp-user-tab').getAttribute('aria-selected'),'true');
    await page.reload();await page.waitForFunction(()=>document.querySelector('#amp-user-tab')?.getAttribute('aria-selected')==='true');
    await page.waitForFunction(()=>document.querySelector('#amp-preset-list').textContent.includes('V4 在线测试音色'));
  }else console.log('Optional electric preset UI skipped: this static build has no electric instrument bank.');

  const dbs=await page.evaluate(()=>indexedDB.databases());
  assert.ok(dbs.some(db=>db.name==='tablens-v4-library'));assert.ok(dbs.some(db=>db.name==='tablens-v4-drafts'));
  const forbidden=await page.evaluate(()=>Object.keys(localStorage).filter(key=>/^tablens\.(?:studio|next)\./.test(key)));
  assert.deepEqual(forbidden,[],'V4 does not write another edition’s UI/draft state');
  assert.deepEqual(apiRequests,[],'save/open/tone operations never require an HTTP API on the static host');
  assert.deepEqual(errors,[]);
  console.log('PASS: real V4 import/edit/undo, image-preserving IndexedDB save and export, unsaved tabs/reload, saved library reopen, synth silent/playing seek, optional tone save and browser-state isolation.');
}catch(error){
  console.error('V4 diagnostics:',{errors,apiRequests,title:await page.locator('#score-title').inputValue().catch(()=>''),
    notice:await page.locator('#toast').textContent().catch(()=>''),state:await page.evaluate(()=>window.v4Test).catch(()=>null)});
  await page.screenshot({path:resolve('v4-browser-failure.png')}).catch(()=>{});throw error;
}finally{await browser.close();}
