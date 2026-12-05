// Generated scores and an in-memory backend only. No personal library writes.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {join} from 'node:path';
const base=(process.env.TABLENS_TEST_URL||'http://127.0.0.1:8765').replace(/\/$/,'');
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
const context=await browser.newContext({viewport:{width:1440,height:1000}});
const records=new Map(),errors=[],deletions=[];
const now=new Date().toISOString();
function score(id,title){return {schema:'tablens.score',version:1,id,title,tempo:100,timeSignature:[4,4],capo:0,
  instrument:'synth',tuningMidi:[64,59,55,50,45,40],sources:[],modifiedAt:now,
  measures:Array.from({length:9},(_,m)=>({id:`${id}-m${m}`,number:m+1,events:Array.from({length:8},(_,n)=>({
    id:`${id}-e${m}-${n}`,kind:'notes',duration:'1/8',notes:[{id:`${id}-n${m}-${n}`,string:[2,3,2,1,2,3,4,2][n],fret:[5,7,8,5,8,7,7,5][n]}]
  }))}))};}
for(let i=0;i<26;i++){
  const id=(i+1).toString(16).padStart(24,'0'),title=i===0?'夜曲':i===1?'晴天练习':`练习曲 ${String(i+1).padStart(2,'0')}`;
  const record={id,title,filename:title+'.tablens.json',revision:'b'.repeat(64),modifiedAt:i===25?'2020-01-01T00:00:00Z':now,measures:9,notes:72};
  records.set(id,{record,score:score('piece-'+i,title)});
}
await context.route('**/api/samples',r=>r.fulfill({contentType:'application/json',body:'[]'}));
await context.route('**/api/library**',async route=>{
  const request=route.request(),path=new URL(request.url()).pathname;let body,status=200;
  if(path==='/api/library')body={directory:'TEST / 乐谱库',records:[...records.values()].map(x=>x.record)};
  else if(path==='/api/library/delete'){
    const data=request.postDataJSON(),item=records.get(data.recordId);deletions.push(data);
    assert.equal(data.revision,item.record.revision);records.delete(data.recordId);body={scoreId:item.score.id,trash:'TEST / .回收站'};
  }else {body=records.get(path.split('/').at(-1));if(!body){status=404;body={error:'not found'};}}
  await route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
});
const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
const query=page.locator('#files-query'),saved=id=>page.locator(`[data-library-id="${id}"]`);
const firstId='1'.padStart(24,'0'),secondId='2'.padStart(24,'0'),oldId='1a'.padStart(24,'0');
const shot=async name=>{
  if(process.env.TABLENS_SCREENSHOTS){
    await page.waitForTimeout(250);
    await page.screenshot({path:join(process.env.TABLENS_SCREENSHOTS,name+'.png')});
  }
};
try{
  await page.goto(base+'/next/index.html');await page.waitForFunction(()=>document.querySelector('#score-title').value==='未命名乐谱');
  const sourceImage=await page.evaluate(()=>{
    const canvas=document.createElement('canvas');canvas.width=1200;canvas.height=360;
    const c=canvas.getContext('2d');c.fillStyle='white';c.fillRect(0,0,1200,360);c.strokeStyle='#a5aaa8';c.fillStyle='#333';c.font='18px sans-serif';
    for(let row=0;row<3;row++){
      for(let string=0;string<6;string++){const y=row*120+25+string*12;c.beginPath();c.moveTo(0,y);c.lineTo(1200,y);c.stroke();}
      for(let m=0;m<3;m++)for(let n=0;n<8;n++)c.fillText(String([5,7,8,5,8,7,7,5][n]),m*400+22+n*46,row*120+41+[0,1,0,-1,0,1,2,0][n]*12);
    }
    return canvas.toDataURL();
  });
  for(const item of records.values()){
    item.score.sources=[{id:'page',name:'generated.png',width:1200,height:360,dataUrl:sourceImage}];
    item.score.measures.forEach((m,i)=>m.source={pageId:'page',box:[i%3*400,Math.floor(i/3)*120,(i%3+1)*400,(Math.floor(i/3)+1)*120]});
  }
  await page.locator('#next-library-toggle').click();
  await page.waitForFunction(()=>document.querySelectorAll('[data-library-id]').length===26);
  assert.equal(await page.locator('#library-dialog').isVisible(),false);
  assert.equal(await page.locator('#next-library-toggle').getAttribute('aria-pressed'),'true');
  assert.equal(await page.locator('#sidebar-title').textContent(),'乐谱库');
  const beforeDialog=await page.locator('#files-sidebar').boundingBox();
  await page.locator('#settings-open').click();
  assert.deepEqual(await page.locator('#files-sidebar').boundingBox(),beforeDialog);
  await page.locator('#settings-close').click();
  await query.fill('夜曲');assert.equal(await page.locator('[data-library-id]').count(),1);
  await saved(firstId).click();await page.waitForFunction(()=>document.querySelector('#score-title').value==='夜曲');
  await page.locator('#score-title').fill('夜曲 · 我的练习');await page.locator('#score-title').blur();
  await page.locator('#tab-view .has-note').first().click();await page.keyboard.press('6');await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('tablens.next.workspace.v1')).measures[0].events[0].notes[0].fret),6);
  await page.waitForFunction(()=>document.querySelector('#open-tabs .dirty'));
  assert.equal(await saved(firstId).getAttribute('aria-current'),'true');
  assert.equal(await saved(firstId).locator('..').evaluate(n=>n.classList.contains('is-dirty')),true);
  await query.fill('晴天');await saved(secondId).click();
  await page.waitForFunction(()=>document.querySelector('#score-title').value==='晴天练习');
  await query.fill('夜曲');await saved(firstId).click();
  await page.waitForFunction(()=>document.querySelector('#score-title').value==='夜曲 · 我的练习');
  assert.equal(await page.locator('#edit-fret').inputValue(),'6','switching tabs preserves the live note edit');
  assert.equal(await page.locator('#library-dialog').isVisible(),false,'switch songs without opening a modal');
  await page.locator('[data-library-kind="draft"]').click();
  await page.locator('[data-draft-id="piece-0"]').click();
  assert.equal(await page.locator('#score-title').inputValue(),'夜曲 · 我的练习','draft uses the live editing session');
  await page.locator('[data-library-kind="saved"]').click();
  await query.fill('不存在的歌曲');assert.equal(await page.locator('.next-library-empty').isVisible(),true);
  await query.fill('');await page.locator('#next-library-filter').click();
  await page.locator('#next-library-period').selectOption('7');assert.equal(await page.locator('[data-library-id]').count(),25);
  await page.locator('#next-library-period').selectOption('all');
  await page.locator('#next-library-sort').selectOption('name');
  const names=await page.locator('#files-library-list .next-library-title').allTextContents();
  assert.deepEqual(names,[...names].sort((a,b)=>a.localeCompare(b,'zh-CN')));
  await page.locator('#next-library-sort').selectOption('recent');await page.locator('#next-library-filter').click();
  const searchY=(await query.boundingBox()).y,closeY=(await page.locator('#files-close').boundingBox()).y;
  await page.locator('.next-library-scroll').evaluate(n=>n.scrollTop=n.scrollHeight);
  assert.equal((await query.boundingBox()).y,searchY);assert.equal((await page.locator('#files-close').boundingBox()).y,closeY);
  await query.fill('练习曲 26');await page.locator(`[data-library-id="${oldId}"]`).locator('..').hover();
  page.once('dialog',dialog=>dialog.dismiss());await page.locator(`[data-delete-library-id="${oldId}"]`).click();
  assert.equal(deletions.length,0);
  page.once('dialog',dialog=>dialog.accept());await page.locator(`[data-delete-library-id="${oldId}"]`).click();
  await page.waitForFunction(()=>!document.querySelector('[data-delete-library-id="00000000000000000000001a"]'));
  assert.equal(deletions.length,1);assert.equal(deletions[0].recordId,oldId);
  // Deleting a browser draft must not invoke the saved-file delete API.
  const temporary=score('disposable','临时试写');
  await page.locator('#file-input').setInputFiles({name:'draft.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(temporary))});
  await page.waitForFunction(()=>document.querySelector('#score-title').value==='临时试写');
  await query.fill('临时试写');await page.locator('[data-library-kind="draft"]').click();
  await page.waitForFunction(()=>document.querySelector('[data-draft-id="disposable"]'));
  await page.locator('[data-draft-id="disposable"]').locator('..').hover();
  page.once('dialog',dialog=>dialog.accept());await page.locator('[data-delete-draft-id="disposable"]').click();
  await page.waitForFunction(()=>!document.querySelector('[data-delete-draft-id="disposable"]'));
  assert.equal(deletions.length,1);assert.equal(records.size,25);
  await query.fill('夜曲');await page.locator('[data-library-kind="saved"]').click();await saved(firstId).click();
  assert.equal(await page.locator('#score-title').inputValue(),'夜曲 · 我的练习');
  await page.locator('#open-tabs .active .document-tab-close').click();
  await page.locator('[data-close-choice="draft"]').click();
  await page.waitForFunction(()=>!document.querySelector('#close-tab-dialog').open);
  await page.locator('[data-library-kind="draft"]').click();
  await page.locator('[data-draft-id="piece-0"]').click();
  await page.waitForFunction(()=>document.querySelector('#score-title').value==='夜曲 · 我的练习');
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('tablens.next.workspace.v1')).measures[0].events[0].notes[0].fret),6,'reopening a closed tab reads the latest persisted draft');
  await query.fill('');await page.locator('[data-library-kind="all"]').click();
  await page.locator('.next-library-scroll').evaluate(n=>n.scrollTop=0);
  await shot('workspace-light');
  await page.locator('#layout-mode [data-mode="practice"]').click();
  await page.locator('#practice-view [data-practice-view="tab"]').click();
  await page.locator('#tab-view .has-note').first().click();
  await shot('practice-light');
  await page.evaluate(()=>window.TabLensTheme.setTheme('dark'));await shot('practice-dark');
  const palette=await page.evaluate(()=>{const n=document.querySelector('main');return {gradient:getComputedStyle(document.querySelector('.workspace')).backgroundImage,overflow:document.documentElement.scrollWidth>innerWidth};});
  assert.ok(palette.gradient.includes('gradient'));assert.equal(palette.overflow,false);
  await page.locator('#layout-mode [data-mode="review"]').click();await shot('workspace-dark');
  await page.reload();await page.waitForFunction(()=>document.querySelector('#score-title').value==='夜曲 · 我的练习');
  await page.waitForFunction(()=>document.querySelector('#files-sidebar').hidden===false);
  await page.locator('#files-close').click();await page.reload();
  await page.waitForFunction(()=>document.querySelector('#score-title').value==='夜曲 · 我的练习');
  assert.equal(await page.locator('#files-sidebar').isVisible(),false);
  await page.evaluate(()=>document.querySelector('#open-library').click());
  assert.equal(await page.locator('#files-sidebar').isVisible(),true);assert.equal(await page.locator('#library-dialog').isVisible(),false);
  await page.setViewportSize({width:800,height:800});
  assert.equal(await page.locator('#files-close').isVisible(),true);assert.equal(await page.locator('#play').isVisible(),true);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  assert.deepEqual(errors,[]);
  console.log('PASS: docked library, search/date/sort, live unsaved switching, draft recovery, revision-checked recycling, separate draft deletion, pinned controls, light/dark, responsive layout and reopen preferences.');
}finally{await browser.close();}
