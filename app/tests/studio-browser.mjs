// Generated scores and an in-memory library. Never writes personal files.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {join} from 'node:path';
const base=(process.env.TABLENS_TEST_URL||'http://127.0.0.1:8765').replace(/\/$/,'');
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
const context=await browser.newContext({viewport:{width:1600,height:1050}}),errors=[],records=new Map();
await context.route('**/api/samples',r=>r.fulfill({contentType:'application/json',body:'[]'}));
await context.route('**/api/library**',async route=>{
  const request=route.request(),path=new URL(request.url()).pathname;let body;
  if(path==='/api/library/save'){
    const score=request.postDataJSON().score;
    const record={id:'a'.repeat(24),title:score.title,filename:'test.tablens.json',revision:'b'.repeat(64),modifiedAt:new Date().toISOString(),measures:score.measures.length,notes:48};
    records.set(record.id,{score,record});body={directory:'TEST',record};
  }else if(path==='/api/library')body={directory:'TEST',records:[...records.values()].map(x=>x.record)};
  else body=records.get(path.split('/').at(-1))||{error:'not found'};
  await route.fulfill({contentType:'application/json',body:JSON.stringify(body)});
});
const page=await context.newPage();page.on('pageerror',e=>errors.push(e.stack));
const stateKey='tablens.studio.workspace.v1';
const current=()=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)),stateKey);
const screenshot=async name=>{if(process.env.TABLENS_SCREENSHOTS){await page.waitForTimeout(200);await page.screenshot({path:join(process.env.TABLENS_SCREENSHOTS,name+'.png')});}};
try{
  await page.goto(base+'/next/index.html');await page.waitForFunction(()=>document.querySelector('#score-title').value==='未命名乐谱');
  const protectedState=await page.evaluate(()=>{
    const values={'tablens.next.theme.v1':'dark','tablens.next.layout.v1':'{"mode":"practice"}','tablens.workspace.v1':'{"keep":"legacy"}'};
    for(const[k,v]of Object.entries(values))localStorage.setItem(k,v);return values;
  });
  await page.goto(base+'/studio/index.html');await page.waitForFunction(()=>document.querySelector('#studio-selection-value'));
  await page.waitForFunction(()=>document.querySelector('#score-title').value==='未命名乐谱',{},{timeout:5000}).catch(async error=>{console.log({errors,notice:await page.locator('#toast').textContent()});throw error;});
  assert.equal(await page.locator('html').getAttribute('data-edition'),'studio');assert.equal(await page.locator('body').getAttribute('data-layout'),'compose');
  assert.equal(await page.locator('html').getAttribute('data-theme'),'light');assert.equal(await page.locator('#files-sidebar').isVisible(),true);
  assert.equal(await page.locator('.brand').getAttribute('href'),'/studio/index.html');
  const sourceImage=await page.evaluate(()=>{const canvas=document.createElement('canvas');canvas.width=1200;canvas.height=360;const c=canvas.getContext('2d');c.fillStyle='white';c.fillRect(0,0,1200,360);c.strokeStyle='#777';for(let r=0;r<3;r++)for(let i=0;i<6;i++){c.beginPath();c.moveTo(0,r*120+25+i*12);c.lineTo(1200,r*120+25+i*12);c.stroke();}return canvas.toDataURL();});
  const fixture={schema:'tablens.score',version:1,id:'studio-test',title:'Evening Sketch · 晚风练习',tempo:100,timeSignature:[4,4],capo:0,instrument:'synth',tuningMidi:[64,59,55,50,45,40],sources:[{id:'page',name:'generated.png',width:1200,height:360,dataUrl:sourceImage}],
    measures:Array.from({length:12},(_,m)=>({id:`m${m}`,number:m+1,source:{pageId:'page',box:[m%4*300,Math.floor(m/4)*120,(m%4+1)*300,(Math.floor(m/4)+1)*120]},
      events:Array.from({length:4},(_,n)=>({id:`e${m}-${n}`,kind:'notes',duration:'1/4',notes:[{
        id:`n${m}-${n}`,string:[2,3,2,1][n],fret:[10,7,12,8][n],...(n===2?{bend:{semitones:2,reachRatio:.35,release:true}}:{})
      }]}))
    }))};
  await page.locator('#file-input').setInputFiles({name:'studio.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(fixture))});
  await page.waitForFunction(()=>document.querySelector('#studio-selection-value').textContent==='2弦 · 10品',{},{timeout:5000}).catch(async error=>{console.log({errors,title:await page.locator('#score-title').inputValue(),notice:await page.locator('#toast').textContent()});throw error;});
  const type=await page.evaluate(()=>({body:parseFloat(getComputedStyle(document.body).fontSize),button:parseFloat(getComputedStyle(document.querySelector('#apply-note')).fontSize),note:parseFloat(getComputedStyle(document.querySelector('.fret-number')).fontSize),background:getComputedStyle(document.body).backgroundImage}));
  assert.ok(type.body>=14&&type.button>=13&&type.note>=17);assert.match(type.background,/gradient/);
  await page.getByRole('button',{name:'品位加一',exact:true}).click();assert.equal((await current()).measures[0].events[0].notes[0].fret,11);
  await page.locator('#undo').click();assert.equal((await current()).measures[0].events[0].notes[0].fret,10);
  await page.locator('#studio-rhythm-quick [data-duration="1/8"]').click();assert.equal((await current()).measures[0].events[0].duration,'1/8');
  await page.locator('#undo').click();
  const basicY=(await page.locator('#studio-basics').boundingBox()).y;
  await page.locator('#studio-techniques-toggle').click();
  await page.locator('[data-editor-effect="bend"]').click();
  assert.equal((await page.locator('#studio-basics').boundingBox()).y,basicY);
  assert.equal(await page.locator('[data-editor-effect="bend"]').getAttribute('aria-expanded'),'true');
  await screenshot('studio-compose-light');
  assert.equal(await page.locator('#edit-fret').isVisible(),true,'basic properties stay visible when editing techniques');
  await page.locator('#studio-techniques-toggle').click();await page.locator('[data-editor-effect="basic"]').click();
  await page.locator('#studio-import-toggle').click();assert.equal(await page.locator('.studio-import-menu').isVisible(),true);await page.keyboard.press('Escape');
  await page.locator('#speed').selectOption('0.75');assert.equal(await page.locator('#speed').inputValue(),'0.75');
  await page.locator('#loop').check();assert.equal(await page.locator('#loop').isChecked(),true);await page.locator('#loop').uncheck();
  await page.keyboard.press('Control+s');await page.waitForFunction(()=>document.querySelector('#save-status').textContent.includes('✓'));
  assert.equal(records.size,1);assert.equal([...records.values()][0].score.title,fixture.title);
  await page.locator('#settings-open').click();const width=await page.locator('main').evaluate(n=>n.clientWidth);
  await page.locator('#settings-close').click();assert.equal(await page.locator('main').evaluate(n=>n.clientWidth),width);
  await page.evaluate(()=>window.TabLensTheme.setTheme('dark'));await screenshot('studio-compose-dark');
  await page.locator('#layout-mode [data-mode="review"]').click();assert.equal(await page.locator('.source-panel').isVisible(),true);assert.equal(await page.locator('.editor-panel').isVisible(),true);
  await page.locator('#layout-mode [data-mode="tone"]').click();assert.equal(await page.locator('#electric-amp-panel').isVisible(),true);
  await page.locator('#layout-mode [data-mode="compose"]').click();
  assert.equal(await page.evaluate(()=>localStorage.getItem('tablens.studio.theme.v1')),'dark');
  await page.evaluate(()=>document.querySelector('#practice-view [data-practice-view="tab"]').click());
  await page.locator('#layout-mode [data-mode="practice"]').click();
  await page.waitForFunction(()=>document.querySelector('#next-fretboard').hidden===false);
  assert.equal(await page.locator('#next-fretboard').isVisible(),true);
  await page.locator('#next-fullscreen').click();await page.waitForFunction(()=>document.body.dataset.nextFullscreen==='true');assert.equal(await page.locator('#play').isVisible(),true);
  await page.locator('#next-fullscreen').click();await page.waitForFunction(()=>!document.fullscreenElement);
  const spills=await page.locator('.tab-scroll').evaluateAll(nodes=>nodes.filter(n=>n.scrollWidth>n.clientWidth+1).length);assert.equal(spills,0);
  await screenshot('studio-practice-dark');
  await page.locator('#play').click();await page.waitForFunction(()=>document.querySelector('#play').textContent.includes('暂停'));
  await page.waitForFunction(()=>document.querySelectorAll('.playing-note').length>0);await page.evaluate(()=>document.querySelector('#stop').click());
  await page.evaluate(()=>window.TabLensTheme.setTheme('light'));await screenshot('studio-practice-light');
  for(const[key,value]of Object.entries(protectedState))assert.equal(await page.evaluate(k=>localStorage.getItem(k),key),value);
  await page.reload();await page.waitForFunction(()=>document.querySelector('#score-title').value==='Evening Sketch · 晚风练习');
  const dbs=await page.evaluate(()=>indexedDB.databases());assert.ok(dbs.some(d=>d.name==='tablens-studio-drafts'));
  assert.ok(dbs.some(d=>d.name==='tablens-next-drafts'));
  await page.evaluate(()=>window.TabLensTheme.setAppearance({corners:'sharp'}));assert.equal(await page.locator('html').getAttribute('data-corners'),'sharp');
  const brightness=await page.locator('html').getAttribute('data-theme-preference');
  await page.evaluate(()=>window.TabLensTheme.setTheme('custom'));
  assert.equal(await page.locator('html').getAttribute('data-theme-preference'),brightness);
  assert.equal(await page.locator('#settings-dialog').evaluate(node=>node.open),true);
  await page.locator('#settings-close').click();
  await page.setViewportSize({width:800,height:850});assert.equal(await page.locator('#play').isVisible(),true);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  assert.deepEqual(errors,[]);console.log('PASS: Studio/next/legacy state isolation, shared file save/reopen, stepper undo, real rhythm editing, effect access, playback/fretboard, light/dark/custom and responsive layout.');
}finally{await browser.close();}
