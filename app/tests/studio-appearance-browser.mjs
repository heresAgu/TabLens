// Uses a generated score and isolated browser storage, never personal files or APIs.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {join} from 'node:path';
const base=(process.env.TABLENS_TEST_URL||'http://127.0.0.1:8765').replace(/\/$/,'');
const key='tablens.studio.appearanceControls.v1',scoreKey='tablens.studio.workspace.v1';
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
const context=await browser.newContext({viewport:{width:1600,height:1050}});
await context.route('**/api/samples',route=>route.fulfill({contentType:'application/json',body:'[]'}));
await context.route('**/api/library**',route=>route.fulfill({contentType:'application/json',body:'{"directory":"TEST","records":[]}'}));
const page=await context.newPage();const errors=[];
page.on('pageerror',error=>errors.push(error.stack));
const control=name=>page.locator('#studio-appearance-'+name);
const input=async(name,value)=>control(name).evaluate((element,next)=>{element.value=String(next);element.dispatchEvent(new Event('input',{bubbles:true}));},value);
const stored=()=>page.evaluate(name=>JSON.parse(localStorage.getItem(name)),key);
const open=async()=>{await page.locator('#settings-open').click();await page.locator('[data-settings-tab="appearance"]').click();};
const frame=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
const screenshot=async name=>{if(process.env.TABLENS_SCREENSHOTS){await frame();await page.screenshot({path:join(process.env.TABLENS_SCREENSHOTS,name+'.png')});}};
async function iconSizes() {
  return page.evaluate(()=>Object.fromEntries(['play','master-mute','score-help'].map(id=>[id,getComputedStyle(document.getElementById(id)).fontSize])));
}
try {
  await page.goto(base+'/studio/index.html');
  await page.waitForFunction(()=>document.querySelector('#score-title')?.value==='未命名乐谱');
  await page.waitForSelector('#studio-appearance-controls',{state:'attached'});
  const sourceImage=await page.evaluate(()=>{const canvas=document.createElement('canvas');canvas.width=1200;canvas.height=300;const c=canvas.getContext('2d');c.fillStyle='#ffffff';c.fillRect(0,0,1200,300);c.fillStyle='#222222';c.font='24px sans-serif';c.fillText('generated source — original image colors',25,70);return canvas.toDataURL();});
  const fixture={schema:'tablens.score',version:1,id:'studio-appearance-test',title:'Appearance fixture',tempo:100,timeSignature:[4,4],capo:0,instrument:'synth',tuningMidi:[64,59,55,50,45,40],sources:[{id:'page',name:'generated.png',width:1200,height:300,dataUrl:sourceImage}],
    measures:Array.from({length:4},(_,measure)=>({id:`m${measure}`,number:measure+1,source:{pageId:'page',box:[measure*300,0,(measure+1)*300,300]},events:Array.from({length:4},(_,event)=>({id:`e${measure}-${event}`,kind:'notes',duration:'1/4',notes:Array.from({length:6},(_,string)=>({id:`n${measure}-${event}-${string}`,string:string+1,fret:event%2?12:10}))}))}))};
  await page.locator('#file-input').setInputFiles({name:'appearance.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(fixture))});
  await page.waitForFunction(()=>document.querySelector('#score-title').value==='Appearance fixture');
  const scoreBefore=await page.evaluate(name=>localStorage.getItem(name),scoreKey);
  const initialIcons=await iconSizes();
  const noteColor=await page.locator('.fret-number').first().evaluate(node=>getComputedStyle(node).fill);
  const danger=await page.locator('#delete-note').evaluate(node=>getComputedStyle(node).color);
  await open();
  await screenshot('studio-appearance-settings');
  await control('advanced').locator('summary').click();
  assert.equal(await page.evaluate(()=>getComputedStyle(document.body).fontSize),'14px');
  assert.equal(await page.locator('#apply-note').evaluate(node=>getComputedStyle(node).fontSize),'13px');
  const sizeResults=[];
  for(const [size,body,button] of [['small',13,12],['large',16,15],['default',14,13]]) {
    await control('ui-size').locator(`[data-ui-size="${size}"]`).click();await frame();
    assert.equal(await page.evaluate(()=>getComputedStyle(document.body).fontSize),body+'px');
    assert.equal(await page.locator('#apply-note').evaluate(node=>getComputedStyle(node).fontSize),button+'px');
    assert.deepEqual(await iconSizes(),initialIcons,'UI size must not expose accessible icon labels');
    sizeResults.push(size);
  }
  for(const [size,number] of [['small',15],['large',19],['default',17]]) {
    await control('tab-size').locator(`[data-tab-size="${size}"]`).click();await frame();
    assert.equal(await page.locator('html').getAttribute('data-studio-tab-size'),size);
    assert.equal(await page.locator('.fret-number').first().evaluate(node=>getComputedStyle(node).fontSize),number+'px');
  }
  const backgroundBefore=await page.evaluate(()=>getComputedStyle(document.body).backgroundImage);
  await control('background-type').selectOption('linear');await input('background-strength',85);await input('background-angle',45);
  const backgroundAfter=await page.evaluate(()=>getComputedStyle(document.body).backgroundImage);
  assert.match(backgroundAfter,/linear-gradient/);assert.notEqual(backgroundBefore,backgroundAfter);
  assert.equal(await page.locator('.workspace').evaluate(node=>getComputedStyle(node).backgroundImage),'none');
  await input('background-color-one','#bad1ed');await input('background-color-two','#e5bce0');
  const preference=await page.locator('html').getAttribute('data-theme-preference');
  assert.notEqual(preference,'custom','Appearance colors must not force the custom theme');
  await control('text-colors').selectOption('custom');await input('text-body','#ffffff');await input('text-muted','#fffffe');
  assert.equal(await control('contrast-status').getAttribute('data-adjusted'),'true');
  assert.match(await control('contrast-status').textContent(),/提高文字对比度/);
  await screenshot('studio-appearance-custom-colors');
  assert.equal(await page.locator('.fret-number').first().evaluate(node=>getComputedStyle(node).fill),noteColor);
  assert.equal(await page.locator('#delete-note').evaluate(node=>getComputedStyle(node).color),danger);
  const lightState=(await stored()).text.light;
  await page.evaluate(()=>window.TabLensTheme.setTheme('dark'));
  assert.equal(await control('text-colors').inputValue(),'theme','A light text override must not spill into the dark theme');
  await control('text-colors').selectOption('custom');await input('text-body','#e6edf5');await input('text-muted','#c0cad8');
  assert.deepEqual((await stored()).text.light,lightState);
  await page.evaluate(()=>window.TabLensTheme.setTheme('light'));
  assert.equal(await control('text-body').inputValue(),'#ffffff');
  assert.equal(await control('text-muted').inputValue(),'#fffffe');
  const sourceFilters=await page.locator('#source-view,#source-view image,.source-canvas canvas,.source-canvas img,.reader-viewport img').evaluateAll(nodes=>nodes.map(node=>getComputedStyle(node).filter));
  assert.ok(sourceFilters.every(value=>value==='none'));
  assert.equal(await page.evaluate(name=>localStorage.getItem(name),scoreKey),scoreBefore,'Changing appearance must not write the score');
  const saved=await stored();await page.reload();await page.waitForSelector('#studio-appearance-controls',{state:'attached'});assert.deepEqual(await stored(),saved);
  await open();await control('reset').click();await frame();
  assert.equal(await page.locator('html').getAttribute('data-studio-ui-size'),'default');
  assert.equal(await page.locator('html').getAttribute('data-studio-tab-size'),'default');
  assert.equal((await stored()).text.light.custom,false);assert.equal((await stored()).background.custom,false);
  await page.locator('#settings-close').click();
  // Every size is also exercised in the compact reader, where SVG bounds differ.
  await page.locator('#layout-mode [data-mode="practice"]').click().catch(async()=>{await page.locator('#layout-mode button').filter({hasText:'练习'}).click();});
  await page.locator('#practice-view [data-practice-view="tab"]').click();
  const glyphChecks=[];
  for(const [size,number] of [['small',15],['large',19],['default',17]]) {
    await open();await control('tab-size').locator(`[data-tab-size="${size}"]`).click();await page.locator('#settings-close').click();await frame();
    const bounds=await page.locator('.tab-cell.has-note').evaluateAll(nodes=>nodes.map(node=>{
      const text=node.querySelector('.fret-number'),background=node.querySelector('.fret-background');if(!text||!background)return null;
      const a=text.getBBox(),b=background.getBBox();return {top:a.y,bottom:a.y+a.height,x:a.x,right:a.x+a.width,bgTop:b.y,bgBottom:b.y+b.height,bgX:b.x,bgRight:b.x+b.width,group:node.parentElement.dataset.event,font:parseFloat(getComputedStyle(text).fontSize)};
    }).filter(Boolean));
    assert.ok(bounds.length>=6);assert.ok(bounds.every(value=>value.font===number));
    if(size==='large')await screenshot('studio-appearance-large-tab');
    // SVG font em boxes include unused descenders; the visible digit ink is
    // checked in screenshots. Horizontal bounds must fit the actual mask.
    const widthOverflow=bounds.filter(a=>a.x<a.bgX-.75||a.right>a.bgRight+.75).length;
    assert.equal(widthOverflow,0,'two-digit frets stay inside their background masks');
    glyphChecks.push({size,count:bounds.length,widthOverflow});
  }
  await open();await control('ui-size').locator('[data-ui-size="large"]').click();
  await page.setViewportSize({width:800,height:800});await frame();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'large UI text fits a narrow workspace');
  assert.equal(await page.locator('#settings-close').isVisible(),true);
  await page.locator('#settings-close').click();
  assert.equal(await page.locator('#practice-view').isVisible(),true,'the view switch stays reachable with large text');
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({ok:true,sizeResults,glyphChecks,sourceFilters},null,2));
}finally{await context.close();await browser.close();}
