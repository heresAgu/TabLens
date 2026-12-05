// Generated source art and score, mocked library, ephemeral browser drafts only.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {join} from 'node:path';
const base=(process.env.TABLENS_TEST_URL||'http://127.0.0.1:8765').replace(/\/$/,'');
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
const context=await browser.newContext({viewport:{width:1440,height:1000}}),errors=[];
await context.route('**/api/samples',route=>route.fulfill({contentType:'application/json',body:'[]'}));
await context.route('**/api/library**',route=>route.fulfill({status:route.request().method()==='GET'?200:400,contentType:'application/json',
  body:JSON.stringify(route.request().method()==='GET'?{directory:'TEST',records:[]}:{error:'test never saves personal files'})}));
const page=await context.newPage();
page.on('pageerror',error=>errors.push(error.stack||error.message));
const button=view=>page.locator(`#practice-view [data-practice-view="${view}"]`);
const shot=async name=>{if(process.env.TABLENS_SCREENSHOTS)await page.screenshot({path:join(process.env.TABLENS_SCREENSHOTS,name+'.png')});};
async function assertSwitch(){
  assert.equal(await page.locator('#practice-view').count(),1);
  assert.equal(await page.locator('.document-bar #practice-view').isVisible(),true,'practice view controls remain outside every panel they can hide');
  const bounds=await page.locator('#practice-view button').evaluateAll(nodes=>nodes.map(node=>{
    const r=node.getBoundingClientRect(),hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
    return {text:node.textContent,left:r.left,right:r.right,top:r.top,bottom:r.bottom,inViewport:r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight,visible:!!hit&&(hit===node||node.contains(hit))};
  }));
  assert.ok(bounds.every(r=>r.visible&&r.inViewport),JSON.stringify(bounds));
  const overflow=await page.locator('#practice-view').evaluate(node=>node.getBoundingClientRect().right>innerWidth);
  assert.equal(overflow,false,'all three labels fit the viewport');
}
async function select(view){
  await assertSwitch();await button(view).click();
  await page.waitForFunction(value=>document.body.dataset.practiceView===value,view);
  assert.equal(await button(view).getAttribute('aria-pressed'),'true');await assertSwitch();
}
try{
  await page.goto(base+'/studio/index.html');
  await page.waitForFunction(()=>document.querySelector('#score-title')?.value==='未命名乐谱');
  if(await page.locator('#files-sidebar').isVisible())await page.locator('#files-close').click();
  const dataUrl=await page.evaluate(()=>{
    const canvas=document.createElement('canvas');canvas.width=1200;canvas.height=360;const c=canvas.getContext('2d');
    c.fillStyle='#fff';c.fillRect(0,0,1200,360);c.strokeStyle='#777';c.fillStyle='#222';c.font='20px sans-serif';
    for(let row=0;row<2;row++)for(let string=0;string<6;string++){
      c.beginPath();c.moveTo(8,row*180+40+string*15);c.lineTo(1192,row*180+40+string*15);c.stroke();
      if(string===1)for(let bar=0;bar<4;bar++)c.fillText('10  12  13  10',bar*300+40,row*180+60);
    }return canvas.toDataURL();
  });
  const fixture={schema:'tablens.score',version:1,id:'practice-view-test',title:'练习视图切换 · 生成谱例',tempo:100,timeSignature:[4,4],capo:0,instrument:'synth',
    tuningMidi:[64,59,55,50,45,40],sources:[{id:'page',name:'generated.png',width:1200,height:360,dataUrl}],
    measures:Array.from({length:8},(_,m)=>({id:`m${m}`,number:m+1,source:{pageId:'page',box:[m%4*300,Math.floor(m/4)*180,(m%4+1)*300,(Math.floor(m/4)+1)*180]},
      events:Array.from({length:4},(_,i)=>({id:`e${m}-${i}`,kind:'notes',duration:'1/4',notes:[{id:`n${m}-${i}`,string:2,fret:[10,12,13,10][i]}]}))}))};
  await page.locator('#file-input').setInputFiles({name:'practice-views.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(fixture))});
  await page.waitForFunction(()=>document.querySelector('#score-title').value==='练习视图切换 · 生成谱例');
  await page.evaluate(()=>{window.originalPracticeView=document.querySelector('#practice-view');window.originalModeParent=document.querySelector('#layout-mode').parentElement;});
  assert.equal(await page.locator('.studio-practice-tools').isVisible(),false);
  await page.locator('#layout-mode [data-mode="practice"]').click();
  await page.locator('#practice-reader').waitFor({state:'visible'});
  assert.equal(await page.locator('.score-panel').isVisible(),false,'reader hides the former switch owner');
  assert.deepEqual(await page.locator('#practice-view button').allTextContents(),['原图','原图＋TAB','仅 TAB']);
  await assertSwitch();await shot('studio-practice-view-original');
  await select('tab');assert.equal(await page.locator('#tab-view').isVisible(),true);
  await select('source');assert.equal(await page.locator('.source-panel').isVisible(),true);
  assert.equal(await page.locator('.score-panel').isVisible(),true);
  await select('reader');await page.locator('#practice-reader').waitFor({state:'visible'});
  const zoom=await page.locator('#reader-zoom-level').textContent();await page.locator('#reader-zoom-in').click();
  assert.notEqual(await page.locator('#reader-zoom-level').textContent(),zoom);await assertSwitch();
  await page.locator('#reader-fit').click();
  assert.equal(await page.evaluate(()=>window.originalPracticeView===document.querySelector('#practice-view')),true,'switches keep the original listener-bearing DOM group');

  // Preferences reuse layout.js's one saved practiceView, including settings.
  await page.locator('#settings-open').click();await page.locator('[data-settings-tab="practice"]').click();
  assert.equal(await page.locator('#studio-default-practice-view').inputValue(),'reader');
  await page.locator('#studio-default-practice-view').selectOption('source');
  await page.locator('#settings-close').click();await assertSwitch();
  assert.equal(await button('source').getAttribute('aria-pressed'),'true');
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('tablens.studio.layout.v1')).practiceView),'source');
  await page.reload();await page.waitForFunction(()=>document.querySelector('#score-title').value==='练习视图切换 · 生成谱例');
  await assertSwitch();assert.equal(await button('source').getAttribute('aria-pressed'),'true');
  await page.evaluate(()=>{window.originalPracticeView=document.querySelector('#practice-view');});

  for(const mode of ['review','compose','tone']){
    await page.locator(`#layout-mode [data-mode="${mode}"]`).click();
    assert.equal(await page.locator('.studio-practice-tools').isVisible(),false);
    assert.equal(await page.locator('#layout-mode').evaluate(node=>node.closest('.topbar')!==null),true);
  }
  await page.locator('#layout-mode [data-mode="practice"]').click();await assertSwitch();

  await select('reader');await page.locator('#reader-fullscreen').click();
  await page.waitForFunction(()=>document.body.dataset.readerFullscreen==='true');await assertSwitch();
  await select('tab');await page.waitForFunction(()=>!document.fullscreenElement);await assertSwitch();
  await page.locator('#next-fullscreen').click();await page.waitForFunction(()=>document.body.dataset.nextFullscreen==='true');
  await assertSwitch();await select('source');await select('tab');
  await page.locator('#next-fullscreen').click();await page.waitForFunction(()=>!document.fullscreenElement);

  for(const width of [800,420]){
    await page.setViewportSize({width,height:850});await select('reader');
    const controls=await page.locator('.reader-controls button').evaluateAll(nodes=>nodes.map(node=>{
      const r=node.getBoundingClientRect(),hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
      return {name:node.id,visible:!!hit&&(hit===node||node.contains(hit)),left:r.left,right:r.right};
    }));
    assert.ok(controls.every(control=>control.visible&&control.left>=0&&control.right<=width),JSON.stringify(controls));
    await select('tab');await select('source');await select('reader');await shot('studio-practice-view-'+width);
  }
  assert.equal(await page.evaluate(()=>window.originalPracticeView===document.querySelector('#practice-view')),true,'fullscreen and responsive changes keep the original control');
  assert.equal(await page.locator('#practice-view').count(),1);
  assert.equal(await page.locator('#next-legacy').getAttribute('href'),'/next/index.html');
  const old=await context.newPage();old.on('pageerror',error=>errors.push(error.stack||error.message));
  await old.goto(base+'/next/index.html');await old.waitForFunction(()=>document.querySelector('#score-title')?.value==='未命名乐谱');
  assert.equal(await old.locator('.studio-practice-tools').count(),0);
  assert.equal(await old.locator('.heading-right #practice-view').count(),1,'second edition keeps its existing placement');
  assert.deepEqual(errors,[]);
  console.log('PASS: persistent original/source/TAB view controls, reader escape route, real zoom, shared preference setting/reload, all work modes, both fullscreens, narrow tool hit targets, old UI unchanged.');
}finally{await browser.close();}
