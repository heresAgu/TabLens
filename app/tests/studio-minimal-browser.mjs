// Generated songs and an in-memory library only. Never writes personal files.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {join} from 'node:path';

const base=(process.env.TABLENS_TEST_URL||'http://127.0.0.1:8765').replace(/\/$/,'');
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
const context=await browser.newContext({viewport:{width:1440,height:1000}});
const records=new Map(),errors=[],deletions=[];
const now=new Date().toISOString();let rejectNextDelete=true;
function score(id,title,bars){
  return {schema:'tablens.score',version:1,id,title,tempo:100,timeSignature:[4,4],capo:0,instrument:'synth',
    tuningMidi:[64,59,55,50,45,40],sources:[],modifiedAt:now,
    measures:Array.from({length:bars},(_,m)=>({id:`${id}-m${m}`,number:m+1,
      events:Array.from({length:4},(_,i)=>({id:`${id}-e${m}-${i}`,kind:'notes',duration:'1/4',
        notes:[{id:`${id}-n${m}-${i}`,string:[2,3,2,1][i],fret:[10,7,12,8][i]}]}))}))};
}
for(let i=0;i<18;i++){
  const id=(i+1).toString(16).padStart(24,'0');
  const title=i===0?'Evening Sketch · 晚风练习':i===1?'极简验收曲 · 变奏':i===17?'很久以前的练习曲':`练习 ${String(i+1).padStart(2,'0')}`;
  const bars=i===0?6:i===1?4:2;
  const record={id,title,filename:`minimal-${i+1}.tablens.json`,revision:'b'.repeat(64),
    modifiedAt:i===17?'2020-01-01T00:00:00Z':now,measures:bars,notes:bars*4};
  records.set(id,{record,score:score(`minimal-${i}`,title,bars)});
}
await context.route('**/api/samples',r=>r.fulfill({contentType:'application/json',body:'[]'}));
await context.route('**/api/library**',async route=>{
  const request=route.request(),path=new URL(request.url()).pathname;let body,status=200;
  if(path==='/api/library')body={directory:'TEST / 乐谱库',records:[...records.values()].map(x=>x.record)};
  else if(path==='/api/library/delete'){
    const data=request.postDataJSON(),item=records.get(data.recordId);deletions.push(data);
    assert.ok(item,'the context action must delete the selected row');assert.equal(data.revision,item.record.revision);
    if(rejectNextDelete){rejectNextDelete=false;status=409;body={error:'文件版本已改变，请重新打开后再删除'};}
    else{records.delete(data.recordId);body={scoreId:item.score.id,trash:'TEST / .回收站'};}
  }else{
    body=records.get(path.split('/').at(-1));if(!body){status=404;body={error:'not found'};}
  }
  await route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
});
const page=await context.newPage();
page.on('pageerror',error=>errors.push(error.stack||error.message));
const firstId='1'.padStart(24,'0'),secondId='2'.padStart(24,'0'),oldId='12'.padStart(24,'0');
const firstRecord=records.get(firstId).record,secondRecord=records.get(secondId).record;
const row=id=>page.locator(`.next-library-row[data-kind="saved"][data-record-id="${id}"]`);
const item=id=>row(id).locator('.next-library-item');
const menu=page.locator('#studio-library-menu');
const query=page.locator('#files-query');
const menuItem=name=>menu.getByRole('menuitem',{name,exact:true});
const screenshot=async name=>{if(process.env.TABLENS_SCREENSHOTS){await page.waitForTimeout(150);await page.screenshot({path:join(process.env.TABLENS_SCREENSHOTS,name+'.png')});}};
async function openContext(id){await row(id).click({button:'right'});await menu.waitFor({state:'visible'});}
try{
  await page.goto(base+'/studio/index.html');
  await page.waitForFunction(()=>document.querySelector('#score-title')?.value==='未命名乐谱');
  if(!await page.locator('#files-sidebar').isVisible())await page.locator('#next-library-toggle').click();
  await page.waitForFunction(()=>document.querySelectorAll('#files-library-list [data-library-id]').length===18);
  const metadata=page.locator('#files-library-list .next-library-meta');
  for(let i=0;i<await metadata.count();i++)assert.equal(await metadata.nth(i).isVisible(),false,'metadata belongs in the context view');
  const heights=await page.locator('#files-library-list .next-library-row').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().height));
  assert.ok(heights.every(height=>height>0&&height<=36),'song rows should be compact single lines');
  assert.equal(await page.locator('.next-library-kinds').isVisible(),false,'filter chips should not occupy the default dock');
  await screenshot('studio-minimal-library');

  await query.fill('极简验收曲');assert.equal(await page.locator('#files-library-list [data-library-id]').count(),1);
  await query.fill('');
  const before=await page.locator('#score-title').inputValue();
  await openContext(firstId);
  for(const name of ['打开','小节设置','歌曲信息','移到回收站'])assert.equal(await menuItem(name).isVisible(),true);
  assert.equal(await page.locator('#score-title').inputValue(),before,'right-click alone must not switch the active score');
  await menuItem('歌曲信息').click();
  const details=page.locator('#studio-song-details');await details.waitFor({state:'visible'});
  const info=await details.textContent();
  assert.ok(info.includes(firstRecord.title),'details show the full, untruncated title');
  assert.ok(info.includes(firstRecord.filename),'details retain the saved filename');
  assert.ok(info.includes(String(firstRecord.measures))&&info.includes(String(firstRecord.notes)),'details retain measure and note counts');
  assert.ok(info.includes(String(new Date(firstRecord.modifiedAt).getFullYear())),'details retain the modification date');
  await screenshot('studio-minimal-song-information');
  await page.keyboard.press('Escape');assert.equal(await menu.isVisible(),false);

  await row(firstId).hover();await row(firstId).locator('.studio-row-more').click();
  assert.equal(await menu.isVisible(),true,'more button opens the same context menu');
  await page.locator('#score-title').click();assert.equal(await menu.isVisible(),false,'outside click closes the menu');
  await item(firstId).focus();await page.keyboard.press('Shift+F10');assert.equal(await menu.isVisible(),true);
  await page.keyboard.press('Escape');assert.equal(await menu.isVisible(),false);

  // The menu owns keyboard focus: the next action after Open is Song Settings.
  await item(secondId).focus();await page.keyboard.press('Shift+F10');
  await page.keyboard.press('ArrowDown');
  assert.equal(await menuItem('小节设置').evaluate(n=>n===document.activeElement),true);
  await page.keyboard.press('Enter');
  await page.waitForFunction(title=>document.querySelector('#score-title').value===title,secondRecord.title);
  assert.equal(await page.locator('body').getAttribute('data-layout'),'compose');
  assert.equal(await page.locator('[data-editor-tab="measure"]').getAttribute('aria-selected'),'true');
  assert.equal(await page.locator('#editor-measure').isVisible(),true);
  await openContext(firstId);await menuItem('打开').click();
  await page.waitForFunction(title=>document.querySelector('#score-title').value===title,firstRecord.title);

  await page.locator('#next-library-filter').click();

  await openContext(firstId);await query.fill('极简验收曲');
  await menu.waitFor({state:'hidden'});
  assert.equal(await row(firstId).count(),0,'filtering invalidates an open menu target');
  await query.fill('');

  // Static copy remains reachable by keyboard even though it no longer takes rows.
  await page.locator('#settings-open').click();
  const themeRow=page.locator('#settings-appearance .settings-row').filter({has:page.locator('[for="theme-toggle"]')});
  const themeHelp=themeRow.locator('p'),helpMarker=themeRow.locator('.studio-help-marker');
  assert.equal(await themeHelp.isVisible(),false);
  assert.ok((await helpMarker.getAttribute('data-tip')).includes('主题按钮'));
  await helpMarker.focus();await page.locator('#ui-tooltip').waitFor({state:'visible'});
  assert.ok((await page.locator('#ui-tooltip').textContent()).includes('主题按钮'));
  assert.equal(await page.locator('#ui-tooltip').evaluate(n=>n.closest('dialog')?.id),'settings-dialog','tooltip must be in the modal top layer');
  await page.locator('#settings-close').click();
  await page.locator('#next-library-period').selectOption('7');
  assert.equal(await page.locator('#files-library-list [data-library-id]').count(),17);
  await page.locator('#next-library-period').selectOption('all');
  await page.locator('#next-library-sort').selectOption('name');
  const names=await page.locator('#files-library-list .next-library-title').allTextContents();
  assert.deepEqual(names,[...names].sort((a,b)=>a.localeCompare(b,'zh-CN')));
  await page.locator('#next-library-filter').click();

  await query.fill('很久以前');
  await openContext(oldId);page.once('dialog',dialog=>dialog.dismiss());await menuItem('移到回收站').click();
  assert.equal(deletions.length,0,'cancelled delete must never reach the backend');
  await openContext(oldId);page.once('dialog',dialog=>dialog.accept());await menuItem('移到回收站').click();
  await page.waitForFunction(()=>document.querySelector('#next-library-status')?.textContent.includes('文件版本已改变'));
  assert.equal(await row(oldId).count(),1,'stale revision refusal leaves the record intact');
  assert.equal(await page.locator('#next-library-status').isVisible(),true,'actionable errors must remain visible in the minimal UI');
  await openContext(oldId);page.once('dialog',dialog=>dialog.accept());await menuItem('移到回收站').click();
  await page.waitForFunction(id=>!document.querySelector(`.next-library-row[data-record-id="${id}"]`),oldId);
  assert.equal(deletions.length,2);assert.ok(deletions.every(value=>value.recordId===oldId&&value.revision==='b'.repeat(64)));
  assert.equal(records.size,17);await query.fill('');

  // A new live draft can be listed before IndexedDB stores its count metadata.
  // Its context view must use the active score and deletion must stay browser-local.
  const temporary=score('disposable-minimal','极简暂存验收',3);
  await page.locator('#file-input').setInputFiles({name:'minimal-draft.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(temporary))});
  await page.waitForFunction(()=>document.querySelector('#score-title').value==='极简暂存验收');
  await query.fill('极简暂存验收');
  const draftRow=page.locator('.next-library-row[data-kind="draft"][data-record-id="disposable-minimal"]');
  await draftRow.waitFor({state:'visible'});
  await draftRow.click({button:'right'});await menuItem('歌曲信息').click();
  const draftDetails=await details.evaluate(n=>Object.fromEntries([...n.querySelectorAll('dt')].map(dt=>[dt.textContent,dt.nextElementSibling.textContent])));
  assert.equal(draftDetails['小节'],'3');assert.equal(draftDetails['音符'],'12');
  assert.equal(draftDetails['状态'],'本机暂存');
  assert.ok(!Object.values(draftDetails).includes('未知'),'current draft metadata comes from the live score');
  page.once('dialog',dialog=>dialog.dismiss());await menuItem('删除暂存').click();
  assert.equal(await draftRow.count(),1);assert.equal(deletions.length,2);
  await draftRow.click({button:'right'});page.once('dialog',dialog=>dialog.accept());await menuItem('删除暂存').click();
  await draftRow.waitFor({state:'detached'});
  assert.equal(deletions.length,2,'draft delete must never call the saved-score recycle API');
  assert.equal(records.size,17);await query.fill('');

  // The shared row renderer must keep V2's richer presentation intact.
  const v2=await context.newPage();v2.on('pageerror',error=>errors.push(error.stack||error.message));
  await v2.goto(base+'/next/index.html');await v2.waitForFunction(()=>document.querySelector('#score-title')?.value==='未命名乐谱');
  if(!await v2.locator('#files-sidebar').isVisible())await v2.locator('#next-library-toggle').click();
  await v2.locator('#files-library-list .next-library-meta').first().waitFor({state:'visible'});
  assert.ok((await v2.locator('#files-library-list .next-library-meta').first().textContent()).includes('小节'));
  assert.deepEqual(errors,[]);
  console.log('PASS: minimal song rows, contextual metadata/settings/open, right-click/more/keyboard dismissal, revision-safe recycle/cancel/errors, search and hidden filters, V2 metadata preserved.');
}finally{await browser.close();}
