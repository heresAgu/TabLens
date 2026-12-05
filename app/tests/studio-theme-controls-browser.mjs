// A generated score and source image; no personal files, samples or library writes.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {join} from 'node:path';
const base=(process.env.TABLENS_TEST_URL||'http://127.0.0.1:8765').replace(/\/$/,'');
const key='tablens.studio.appearanceControls.v1',themeKey='tablens.studio.theme.v1',legacyKey='tablens.studio.appearance.v1';
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
const context=await browser.newContext({viewport:{width:1600,height:1050},colorScheme:'light'});
const errors=[];
await context.route('**/api/samples',route=>route.fulfill({contentType:'application/json',body:'[]'}));
await context.route('**/api/library**',route=>route.fulfill({status:route.request().method()==='GET'?200:400,contentType:'application/json',body:JSON.stringify(route.request().method()==='GET'?{directory:'TEST',records:[]}:{error:'test does not write library files'})}));
const page=await context.newPage();
page.on('pageerror',error=>errors.push(error.stack||error.message));
const control=name=>page.locator('#studio-appearance-'+name);
const stored=()=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)),key);
const frame=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
const ready=async()=>{await page.waitForFunction(key=>document.querySelector('#score-title')?.value&&JSON.parse(localStorage.getItem(key)||'null')?.version===3,key);await frame();};
const open=async()=>{await page.locator('#settings-open').click();await page.locator('[data-settings-tab="appearance"]').click();};
const close=()=>page.locator('#settings-close').click();
const color=async(name,value)=>{await control(name).evaluate((node,value)=>{node.value=value;node.dispatchEvent(new Event('input',{bubbles:true}));},value);await frame();};
const hex=async(name,value)=>{await control(name).fill(value);await control(name).press('Enter');await frame();};
const shot=async name=>{if(process.env.TABLENS_SCREENSHOTS){await frame();await page.screenshot({path:join(process.env.TABLENS_SCREENSHOTS,name+'.png')});}};
const scoreSnapshot=()=>page.evaluate(()=>localStorage.getItem('tablens.studio.workspace.v1'));
const primaryButtons=()=>page.evaluate(()=>Object.fromEntries(['play','save-file','next-library-new','apply-note'].map(id=>[id,getComputedStyle(document.getElementById(id)).backgroundColor])));
async function quick(value){await page.locator('#theme-quick-toggle').click();await page.locator(`[data-theme-choice="${value}"]`).click();await frame();}

async function screenshotPixels(points){
  const png=(await page.screenshot()).toString('base64');
  return page.evaluate(async({png,points})=>{
    const image=new Image();image.src='data:image/png;base64,'+png;await image.decode();
    const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;
    const context=canvas.getContext('2d',{willReadFrequently:true});context.drawImage(image,0,0);
    return points.map(point=>{
      const x=Math.min(image.width-2,Math.max(1,Math.round(point.x))),y=Math.min(image.height-2,Math.max(1,Math.round(point.y))),data=context.getImageData(x-1,y-1,3,3).data;
      return [0,1,2].map(c=>Array.from({length:9},(_,i)=>data[i*4+c]).sort((a,b)=>a-b)[4]);
    });
  },{png,points});
}
async function sourcePixel(){
  await page.locator('#source-view image').waitFor({state:'visible'});
  const point=await page.locator('#source-view image').evaluate(node=>{const r=node.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};});
  return (await screenshotPixels([point]))[0];
}
async function seedLegacy(theme,appearance,controls){
  await page.evaluate(({key,themeKey,legacyKey,theme,appearance,controls})=>{
    localStorage.setItem(themeKey,theme);localStorage.setItem(legacyKey,JSON.stringify(appearance));
    if(controls)localStorage.setItem(key,JSON.stringify(controls));else localStorage.removeItem(key);
  },{key,themeKey,legacyKey,theme,appearance,controls});
  await page.reload();await ready();return stored();
}

try{
  await page.goto(base+'/studio/index.html');await ready();
  const source=await page.evaluate(()=>{const canvas=document.createElement('canvas');canvas.width=600;canvas.height=220;const c=canvas.getContext('2d');c.fillStyle='#ffffff';c.fillRect(0,0,600,220);c.fillStyle='#ebc9a8';c.fillRect(200,70,200,80);return canvas.toDataURL();});
  const fixture={schema:'tablens.score',version:1,id:'unified-theme-test',title:'统一外观验收',tempo:100,timeSignature:[4,4],capo:0,instrument:'synth',tuningMidi:[64,59,55,50,45,40],sources:[{id:'page',name:'generated.png',width:600,height:220,dataUrl:source}],
    measures:[{id:'m1',number:1,source:{pageId:'page',box:[0,0,600,220]},events:Array.from({length:4},(_,i)=>({id:'e'+i,kind:'notes',duration:'1/4',notes:[{id:'n'+i,string:2,fret:10+i}]}))}]};
  await page.locator('#file-input').setInputFiles({name:'unified-theme.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(fixture))});
  await page.waitForFunction(()=>document.querySelector('#score-title').value==='统一外观验收');
  await page.locator('#layout-mode [data-mode="review"]').click();
  const original=await sourcePixel();assert.deepEqual(original,[235,201,168]);
  const beforeScore=await scoreSnapshot();
  const noteInk=await page.locator('.has-note:not(.selected-note) .fret-number').first().evaluate(node=>getComputedStyle(node).fill);
  const danger=await page.locator('#delete-note').evaluate(node=>getComputedStyle(node).color);
  await open();
  assert.equal(await page.locator('#theme-toggle').evaluate(node=>node.tagName),'SELECT');
  assert.deepEqual(await page.locator('#theme-toggle option').evaluateAll(nodes=>nodes.map(node=>node.value)),['system','light','dark']);
  assert.equal(await control('advanced').evaluate(node=>node.open),false);
  assert.equal(await page.locator('#custom-theme-background').isVisible(),false,'there is one visible background editor');
  assert.equal(await page.locator('#use-custom-theme').isVisible(),false,'colors no longer require a separate activation button');
  await page.locator('#theme-toggle').selectOption('system');
  assert.equal(await page.locator('html').getAttribute('data-theme-preference'),'system');
  await shot('studio-theme-controls-settings');

  await page.locator('[data-color-preset="gray"]').click();await close();
  const grayPoints=await page.locator('.workspace').evaluate(node=>{const r=node.getBoundingClientRect();return [{x:r.right-4,y:r.top+8},{x:r.right-4,y:r.bottom-8}];});
  const grayPixels=await screenshotPixels(grayPoints);
  assert.ok(grayPixels.every(rgb=>Math.max(...rgb)-Math.min(...rgb)<=2),JSON.stringify({grayPixels}));
  await shot('studio-theme-controls-gray');
  assert.deepEqual(await sourcePixel(),original);await open();
  assert.equal(await control('background-color-one').isEnabled(),true);assert.equal(await control('background-color-two').isEnabled(),true);
  const second=await control('background-color-two').inputValue();
  await color('background-color-one','#f2e3eb');
  let value=await stored();assert.equal(value.preset,'custom');assert.equal(value.background.custom,true);
  assert.equal(value.background.colors.light[0],'#f2e3eb');assert.equal(value.background.colors.light[1],second,'first edit preserves the other currently visible endpoint');
  assert.equal(await page.locator('#theme-toggle').inputValue(),'system');
  const savedBeforePartial=await stored(),paintBeforePartial=await page.evaluate(()=>getComputedStyle(document.body).backgroundImage);
  await control('background-color-one-hex').fill('#12');await frame();
  assert.deepEqual(await stored(),savedBeforePartial,'partial HEX must not be saved');
  assert.equal(await page.evaluate(()=>getComputedStyle(document.body).backgroundImage),paintBeforePartial);
  await control('background-color-one-hex').fill('#zzzzzz');await frame();assert.deepEqual(await stored(),savedBeforePartial,'invalid HEX must not be saved');
  await hex('background-color-one-hex','#e8edf5');await hex('background-color-two-hex','#d4e8db');
  assert.equal((await stored()).background.colors.light[0],'#e8edf5');assert.equal((await stored()).background.colors.light[1],'#d4e8db');
  await control('background-type').selectOption('solid');
  assert.equal(await control('background-color-two').isVisible(),false);assert.equal(await control('background-color-one').isEnabled(),true);
  await color('background-color-one','#e4d8c9');await control('background-type').selectOption('linear');
  assert.equal(await control('background-color-two').isVisible(),true);assert.equal(await control('background-color-two').inputValue(),'#d4e8db');
  const buttonsBefore=await primaryButtons();
  await hex('accent-hex','#9a4868');
  await page.waitForFunction(()=>{
    const swatch=document.createElement('span');swatch.style.backgroundColor=getComputedStyle(document.documentElement).getPropertyValue('--ui-primary').trim();
    return ['play','save-file','next-library-new','apply-note'].every(id=>getComputedStyle(document.getElementById(id)).backgroundColor===swatch.style.backgroundColor);
  });
  const buttonsAfter=await primaryButtons();
  for(const id of Object.keys(buttonsBefore))assert.notEqual(buttonsAfter[id],buttonsBefore[id],id+' follows the accent color');
  assert.equal(new Set(Object.values(buttonsAfter)).size,1,'the four primary actions use the same accent background');
  assert.equal((await stored()).accent.light,'#9a4868');assert.equal(await page.locator('#theme-toggle').inputValue(),'system');
  const beforeAccentPartial=await stored();await control('accent-hex').fill('#f');await frame();assert.deepEqual(await stored(),beforeAccentPartial);
  await hex('accent-hex','#9a4868');
  assert.equal(await page.locator('.has-note:not(.selected-note) .fret-number').first().evaluate(node=>getComputedStyle(node).fill),noteInk);
  assert.equal(await page.locator('#delete-note').evaluate(node=>getComputedStyle(node).color),danger);
  await close();await shot('studio-theme-controls-custom');assert.deepEqual(await sourcePixel(),original);

  await quick('custom');assert.equal(await page.locator('#settings-dialog').isVisible(),true);
  assert.equal(await page.locator('#theme-toggle').inputValue(),'system');assert.equal(await page.locator('html').getAttribute('data-theme-preference'),'system');
  await close();await quick('dark');
  assert.equal(await page.locator('html').getAttribute('data-theme-preference'),'dark');assert.equal(await page.locator('#theme-toggle').inputValue(),'dark');
  await open();await page.locator('#theme-toggle').selectOption('system');await close();
  const light=(await stored()).background.colors.light,lightAccent=(await stored()).accent.light;
  await page.emulateMedia({colorScheme:'dark'});await page.waitForFunction(()=>document.documentElement.dataset.theme==='dark');
  assert.equal(await page.locator('html').getAttribute('data-theme-preference'),'system');
  await open();await color('background-color-one','#192530');await color('background-color-two','#2b3b4c');await color('accent','#d5ad73');
  await page.waitForFunction(()=>{
    const swatch=document.createElement('span');swatch.style.backgroundColor=getComputedStyle(document.documentElement).getPropertyValue('--ui-primary').trim();
    return ['play','save-file','next-library-new','apply-note'].every(id=>getComputedStyle(document.getElementById(id)).backgroundColor===swatch.style.backgroundColor);
  });
  value=await stored();assert.deepEqual(value.background.colors.light,light);assert.equal(value.accent.light,lightAccent);
  await shot('studio-theme-controls-system-dark');await close();assert.deepEqual(await sourcePixel(),original);
  await page.emulateMedia({colorScheme:'light'});await page.waitForFunction(()=>document.documentElement.dataset.theme==='light');
  await open();assert.equal(await control('background-color-one').inputValue(),light[0]);assert.equal(await control('accent').inputValue(),lightAccent);
  await control('advanced').locator('summary').click();assert.equal(await control('advanced').evaluate(node=>node.open),true);
  assert.equal(await page.locator('#corner-style').isVisible(),true);
  await control('text-colors').selectOption('custom');await color('text-body','#ffffff');await color('text-muted','#fffffe');
  assert.equal(await control('contrast-status').getAttribute('data-adjusted'),'true');assert.match(await control('contrast-status').textContent(),/对比度/);
  await control('ui-size').locator('[data-ui-size="large"]').click();await control('tab-size').locator('[data-tab-size="small"]').click();
  const saved=await stored();await close();assert.deepEqual(await sourcePixel(),original);
  assert.equal(await scoreSnapshot(),beforeScore,'appearance changes never change the score document');
  await page.reload();await ready();assert.deepEqual(await stored(),saved);
  await open();assert.equal(await control('advanced').evaluate(node=>node.open),false,'advanced settings start collapsed after reload');
  assert.equal(await page.locator('#theme-toggle').inputValue(),'system');await close();

  const legacy={tone:'dark',corners:'rounded',darkBackground:'#18212b',lightBackground:'#f2f5f8',accent:'#d7ad76'};
  const imported=await seedLegacy('custom',legacy,null);
  assert.equal(await page.locator('html').getAttribute('data-theme-preference'),'dark');
  assert.equal(imported.version,3);assert.equal(imported.accent.dark,legacy.accent);
  assert.ok(imported.background.colors.dark.includes(legacy.darkBackground));
  const explicit={version:2,uiSize:'small',tabSize:'large',background:{type:'linear',strength:75,angle:90,custom:true,colors:{light:['#f1e5dc','#cfdfd3'],dark:['#1d242b','#2d3e42']}},
    text:{light:{custom:true,body:'#31445c',muted:'#55677b'},dark:{custom:false,body:'#e4eaf2',muted:'#a4b0c2'}}};
  const oldLight={...legacy,tone:'light',accent:'#9f5470'};
  const preserved=await seedLegacy('custom',oldLight,explicit);
  assert.equal(await page.locator('html').getAttribute('data-theme-preference'),'light');
  assert.equal(preserved.uiSize,'small');assert.equal(preserved.tabSize,'large');assert.deepEqual(preserved.background,explicit.background);assert.deepEqual(preserved.text,explicit.text);
  assert.equal(preserved.accent.light,oldLight.accent,'v2 has no accent field, so its legacy accent migrates independently of explicit background colors');
  const current={...preserved,version:3,preset:'custom',accent:{light:'#865573',dark:'#c5c996'}};
  const currentPreserved=await seedLegacy('custom',legacy,current);
  assert.deepEqual(currentPreserved.background,current.background);assert.deepEqual(currentPreserved.accent,current.accent);assert.deepEqual(currentPreserved.text,current.text);
  const inactive=structuredClone(explicit);inactive.background.custom=false;
  await seedLegacy('light',oldLight,inactive);await open();await page.locator('[data-color-preset="custom"]').click();
  assert.deepEqual((await stored()).background.colors,inactive.background.colors,'a previously saved inactive custom palette remains recoverable');
  await close();

  await page.setViewportSize({width:800,height:850});await open();
  await control('advanced').locator('summary').click();await control('ui-size').locator('[data-ui-size="large"]').click();await frame();
  const buttonBefore=await page.locator('#settings-close').boundingBox();
  const scroll=await page.locator('#settings-appearance').evaluate(node=>{node.scrollTop=node.scrollHeight;return {top:node.scrollTop,height:node.clientHeight,content:node.scrollHeight};});await frame();
  assert.ok(scroll.content>scroll.height&&scroll.top>0,'advanced settings actually scroll inside the modal');
  const buttonAfter=await page.locator('#settings-close').boundingBox(),dialog=await page.locator('#settings-dialog').boundingBox();
  assert.ok(Math.abs(buttonAfter.y-buttonBefore.y)<1&&buttonAfter.y>=0&&buttonAfter.y+buttonAfter.height<=850,'close stays fixed while settings content scrolls');
  assert.ok(dialog.x>=0&&dialog.x+dialog.width<=801&&dialog.y>=0&&dialog.y+dialog.height<=851,'800px settings fit the viewport');
  assert.equal(await page.locator('#settings-close').isVisible(),true);await shot('studio-theme-controls-800');
  await close();assert.equal(await page.locator('#settings-dialog').isVisible(),false);
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({ok:true,grayPixels,buttonsAfter,systemPreserved:true,hexValidation:true,legacyMigration:true,explicitStudioPriority:true,sourcePixels:original,narrowModal:true},null,2));
}finally{await browser.close();}
