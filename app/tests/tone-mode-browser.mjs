import assert from 'node:assert/strict';
import {mkdir,readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {STUDIO_PRESETS} from '../web/amp-settings.js';
const url=process.env.TABLENS_TEST_URL||'http://127.0.0.1:8766';
const browser=await chromium.launch({headless:true,args:['--mute-audio'],executablePath:process.env.TABLENS_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
try{
  const context=await browser.newContext({viewport:{width:1440,height:950},acceptDownloads:true}),page=await context.newPage(),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/api/samples',route=>route.fulfill({contentType:'application/json',body:'[]'}));
  await context.addInitScript(()=>{
    if(!localStorage.getItem('tone-test-seeded')){
      localStorage.setItem('tablens.ampPresets.v1',JSON.stringify([{id:'saved:migration-test',name:'旧浏览器音色',settings:{style:'clean',drive:43,brightness:51}}]));
      localStorage.setItem('tone-test-seeded','yes');
    }
  });
  await page.goto(url);await page.waitForFunction(()=>document.querySelector('#score-title').value.length);
  await page.click('#amp-open');await page.waitForFunction(()=>document.body.dataset.layout==='tone');
  assert.equal(await page.locator('.editor-panel').isVisible(),false);assert.equal(await page.locator('#amp-controls').evaluate(n=>n.disabled),true);
  await page.click('#amp-enable-electric');await page.waitForFunction(()=>!document.querySelector('#amp-controls').disabled);
  const fixture={schema:'tablens.score',version:1,id:'tone-mode-a',title:'专属音色 A',instrument:'electric',tempo:60,timeSignature:[4,4],tuningMidi:[64,59,55,50,45,40],capo:0,sustain:'natural',sources:[],measures:[
    {id:'tma',number:1,events:[{id:'tea',kind:'notes',duration:'1',notes:[{id:'tna',string:3,fret:9}]}]},
    {id:'tmb',number:2,events:[{id:'teb',kind:'notes',duration:'1',notes:[{id:'tnb',string:2,fret:12}]}]}
  ]};
  const open=async score=>{await page.locator('#file-input').setInputFiles({name:'tone.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(score))});await page.waitForFunction(title=>document.querySelector('#score-title').value===title,score.title);};
  const stored=()=>page.evaluate(async()=>{const cached=JSON.parse(localStorage.getItem('tablens.workspace.v1')),active=JSON.parse(localStorage.getItem('tablens.openTabs.v1')).active;return cached?.id===active?cached:(await import('/drafts.js')).getDraft(active);});
  const presets=()=>page.evaluate(async()=>(await(await fetch('/api/tones')).json()).presets);
  const slider=async(name,value,change=true)=>page.locator('#amp-'+name).evaluate((node,{value,change})=>{node.value=value;node.dispatchEvent(new Event('input',{bubbles:true}));if(change)node.dispatchEvent(new Event('change',{bubbles:true}));},{value,change});
  const selectPreset=async id=>page.locator(`[data-preset-id="${id}"]`).click();
  await open(fixture);assert.equal((await stored()).electricAmp,undefined);
  await page.waitForFunction(()=>localStorage.getItem('tablens.ampPresets.v1')===null);
  assert.ok((await presets()).some(p=>p.id==='saved:migration-test'));
  assert.equal(await page.locator('#amp-quick-preset').count(),0);
  await selectPreset('studio-lead');let value=(await stored()).electricAmp;const {presetRef,...params}=value;
  assert.deepEqual(params,STUDIO_PRESETS['studio-lead'].settings);assert.equal(presetRef.id,'studio-lead');
  assert.equal(await page.locator('#amp-update-preset').isVisible(),false);assert.equal(await page.locator('#amp-captures').isVisible(),false);
  await slider('drive',63);assert.match(await page.locator('#amp-current-preset').textContent(),/已调整/);
  await page.click('#amp-save-preset');await page.fill('#tone-name','歌曲专用主奏');await page.click('#tone-name-confirm');
  await page.waitForFunction(()=>!document.querySelector('#tone-name-dialog').open);
  const ownId=(await stored()).electricAmp.presetRef.id;assert.match(ownId,/^saved:/);
  assert.equal(await page.locator('#amp-user-tab').getAttribute('aria-selected'),'true');assert.equal(await page.locator('#amp-update-preset').isEnabled(),false);
  const own=(await presets()).find(p=>p.id===ownId);assert.equal(own.settings.drive,63);assert.equal(own.settings.presetRef,undefined);
  const second=structuredClone(fixture);second.id='tone-mode-b';second.title='独立副本 B';second.electricAmp=(await stored()).electricAmp;
  await open(second);await page.locator('.document-tab-main').filter({hasText:'专属音色 A'}).click();
  await slider('drive',76);assert.equal(await page.locator('#amp-update-preset').isEnabled(),true);
  await page.click('#amp-update-preset');await page.waitForFunction(()=>document.querySelector('#amp-message').textContent.startsWith('已更新'));
  assert.equal((await presets()).find(p=>p.id===ownId).settings.drive,76);assert.equal((await presets()).filter(p=>p.id===ownId).length,1);
  await page.locator('.document-tab-main').filter({hasText:'独立副本 B'}).click();assert.equal((await stored()).electricAmp.drive,63);
  await page.locator('.document-tab-main').filter({hasText:'专属音色 A'}).click();
  const beforeNotes=structuredClone((await stored()).measures);
  await page.click('#play');await page.waitForFunction(()=>document.querySelector('#play').textContent.includes('暂停'));
  await page.evaluate(()=>{window.toneCuts=0;const original=AudioBufferSourceNode.prototype.stop;AudioBufferSourceNode.prototype.stop=function(when,...rest){if(when===undefined||when<=this.context.currentTime+.03)window.toneCuts++;return original.call(this,when,...rest);};});
  await slider('drive',67,false);await slider('drive',69);await page.check('#amp-chorus-enabled');await slider('chorus-mix',18);
  await page.click('#amp-copy-slot');await page.click('#amp-slot-b');await slider('drive',80);await page.click('#amp-slot-a');assert.equal(await page.locator('#amp-drive').inputValue(),'69');
  assert.equal(await page.evaluate(()=>window.toneCuts),0);assert.match(await page.locator('#play').textContent(),/暂停/);
  await page.click('[data-mode="practice"]');assert.equal(await page.locator('#electric-amp-panel').isVisible(),false);
  assert.match(await page.locator('#play').textContent(),/暂停/);await page.click('#amp-open');await page.click('#amp-close');
  assert.equal(await page.locator('body').getAttribute('data-layout'),'practice');await page.click('#amp-open');await page.click('#stop');
  await slider('drive',71,false);const done=page.waitForResponse(r=>r.url().endsWith('/api/library/save')&&r.status()===200);await page.keyboard.press('Control+s');await done;
  const saved=(await stored());assert.equal(saved.electricAmp.drive,71);assert.deepEqual(saved.measures,beforeNotes);
  const serverScore=await page.evaluate(async id=>(await(await fetch('/api/library/'+id)).json()).score,saved.libraryRecord.id);assert.equal(serverScore.electricAmp.drive,71);
  await page.reload();await page.waitForFunction(()=>document.querySelector('#score-title').value==='专属音色 A');
  assert.equal(await page.locator('body').getAttribute('data-layout'),'tone');assert.equal((await stored()).electricAmp.presetRef.id,ownId);
  assert.equal(await page.locator('#amp-update-preset').isVisible(),true);assert.equal(await page.locator('#amp-drive').inputValue(),'71');
  // A stale browser must not overwrite a preset edited from a second window.
  const external=(await presets()).find(p=>p.id===ownId);external.settings.drive=38;
  await page.evaluate(async preset=>fetch('/api/tones/save',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({preset,revision:preset.revision})}),external);
  await page.click('#amp-update-preset');await page.waitForFunction(()=>document.querySelector('#amp-message').textContent.includes('其他窗口'));
  assert.equal((await presets()).find(p=>p.id===ownId).settings.drive,38);assert.equal((await stored()).electricAmp.drive,71);
  await page.click('#amp-update-preset');await page.waitForFunction(()=>document.querySelector('#amp-message').textContent.startsWith('已更新'));
  await page.click('#amp-rename-preset');await page.fill('#tone-name','改名后的主奏');await page.click('#tone-name-confirm');await page.waitForFunction(()=>!document.querySelector('#tone-name-dialog').open);
  await page.fill('#amp-preset-query','改名');assert.equal(await page.locator('.tone-preset').count(),1);await page.fill('#amp-preset-query','');
  const exported=page.waitForEvent('download');await page.click('#amp-export-presets');const toneFile=await readFile(await(await exported).path());
  const bundle=JSON.parse(toneFile);assert.equal(bundle.schema,'tablens.tones');
  await page.locator('#amp-preset-file').setInputFiles({name:'tones.json',mimeType:'application/json',buffer:toneFile});await page.waitForFunction(()=>document.querySelector('#amp-message').textContent.includes('已导入 0'));
  // Another browser sees disk presets without the first browser's localStorage.
  const other=await browser.newContext(),otherPage=await other.newPage();await otherPage.goto(url);
  const fromOther=await otherPage.evaluate(async()=>(await(await fetch('/api/tones')).json()).presets);assert.ok(fromOther.some(p=>p.id===ownId&&p.name==='改名后的主奏'));await other.close();
  const deletionSnapshot=(await stored()).electricAmp;page.once('dialog',d=>d.accept());await page.click('#amp-delete-preset');await page.waitForFunction(()=>document.querySelector('#amp-message').textContent.includes('回收站'));
  assert.equal((await presets()).some(p=>p.id===ownId),false);assert.deepEqual((await stored()).electricAmp,deletionSnapshot);
  await page.locator('#amp-preset-file').setInputFiles({name:'tones.json',mimeType:'application/json',buffer:toneFile});await page.waitForFunction(()=>document.querySelector('#amp-message').textContent.includes('已导入 1'));
  await page.click('#amp-builtins-tab');await selectPreset('studio-space');
  await page.selectOption('#amp-guitar','fsbs');await page.selectOption('#amp-guitar','telecaster');await page.selectOption('#amp-source','electric-tele');
  await mkdir('app/.runtime/tone-mode-check',{recursive:true});
  for(const [width,height]of [[1440,950],[1366,768],[1920,1080]])for(const theme of ['dark','light']){
    await page.setViewportSize({width,height});await page.evaluate(theme=>window.TabLensTheme.setTheme(theme),theme);await page.waitForTimeout(250);
    const boxes=await page.evaluate(()=>{const box=id=>document.querySelector(id).getBoundingClientRect();return {scroll:document.documentElement.scrollWidth,width:innerWidth,amp:box('#electric-amp-panel').height,score:box('.score-panel').height,bottom:box('.workspace').bottom,close:box('#amp-close').bottom,height:innerHeight};});
    assert.ok(boxes.scroll<=width,JSON.stringify(boxes));assert.ok(boxes.amp>boxes.score,JSON.stringify(boxes));assert.ok(boxes.score>=140);assert.ok(boxes.bottom<=height+1,JSON.stringify(boxes));assert.ok(boxes.close<height);
    await page.screenshot({path:`app/.runtime/tone-mode-check/${theme}-${width}.png`});
  }
  const h=(await page.locator('.score-panel').boundingBox()).height;await page.locator('#tone-score-resizer').focus();await page.keyboard.press('ArrowUp');assert.ok((await page.locator('.score-panel').boundingBox()).height>h);
  await page.click('#amp-browser-toggle');assert.equal(await page.locator('#amp-browser').isVisible(),false);await page.click('#amp-browser-toggle');
  await page.click('[data-mode="review"]');assert.equal(await page.locator('#electric-amp-panel').isVisible(),false);assert.equal(await page.locator('.editor-panel').isVisible(),true);
  assert.deepEqual(errors,[]);console.log('PASS: tone mode, per-song snapshots, live A/B, disk migration, create/update/rename/delete/import/export, stale revision, Ctrl+S, tabs/reload, layout and themes.');
}finally{await browser.close();}
