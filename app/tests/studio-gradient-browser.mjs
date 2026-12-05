// Generated images, isolated preferences and read-only API mocks.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {join} from 'node:path';
const base=(process.env.TABLENS_TEST_URL||'http://127.0.0.1:8765').replace(/\/$/,'');
const appearanceKey='tablens.studio.appearanceControls.v1';
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
const context=await browser.newContext({viewport:{width:1600,height:1000}});
const errors=[];
await context.route('**/api/samples',route=>route.fulfill({contentType:'application/json',body:'[]'}));
await context.route('**/api/library**',route=>route.fulfill({status:route.request().method()==='GET'?200:400,contentType:'application/json',body:JSON.stringify(route.request().method()==='GET'?{directory:'TEST',records:[]}:{error:'test makes no library writes'})}));
const page=await context.newPage();
page.on('pageerror',error=>errors.push(error.stack||error.message));
const control=name=>page.locator('#studio-appearance-'+name);
const state=()=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)),appearanceKey);
const ready=()=>page.waitForFunction(()=>document.documentElement.dataset.studioAppearanceReady==='true'&&document.querySelector('#score-title')?.value);
const open=async()=>{await page.locator('#settings-open').click();await page.locator('[data-settings-tab="appearance"]').click();};
const setColor=(name,value)=>control(name).evaluate((element,color)=>{element.value=color;element.dispatchEvent(new Event('input',{bubbles:true}));},value);
const shot=async name=>{if(process.env.TABLENS_SCREENSHOTS)await page.screenshot({path:join(process.env.TABLENS_SCREENSHOTS,name+'.png')});};

// Samples the browser's actual composited screenshot, not CSS gradient strings.
async function pixels(points) {
  const png=(await page.screenshot()).toString('base64');
  return page.evaluate(async({png,points})=>{
    const image=new Image();image.src='data:image/png;base64,'+png;await image.decode();
    const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;
    const context=canvas.getContext('2d',{willReadFrequently:true});context.drawImage(image,0,0);
    return points.map(point=>{
      const x=Math.max(1,Math.min(image.width-2,Math.round(point.x))),y=Math.max(1,Math.min(image.height-2,Math.round(point.y)));
      const data=context.getImageData(x-1,y-1,3,3).data;
      return [0,1,2].map(channel=>Array.from({length:9},(_,index)=>data[index*4+channel]).sort((a,b)=>a-b)[4]);
    });
  },{png,points});
}
async function backdropPixels() {
  const points=await page.locator('.workspace').evaluate(node=>{const r=node.getBoundingClientRect();return [{x:r.right-4,y:r.top+8},{x:r.right-4,y:r.bottom-8}];});
  return pixels(points);
}
async function originalPixel() {
  const image=page.locator('#source-view image');await image.waitFor({state:'visible'});
  const point=await image.evaluate(node=>{const r=node.getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};});
  return (await pixels([point]))[0];
}
async function reseed(value) {
  await page.evaluate(({key,value})=>localStorage.setItem(key,JSON.stringify(value)),{key:appearanceKey,value});
  await page.reload();await ready();return state();
}

try {
  await page.goto(base+'/studio/index.html');await ready();
  const initial=await state();assert.equal(initial.version,3);
  assert.deepEqual([initial.background.type,initial.background.strength,initial.background.angle,initial.background.custom],['linear',100,180,false]);
  const lightPixels=await backdropPixels();
  assert.ok(lightPixels[0][0]-lightPixels[1][0]>=15,JSON.stringify({lightPixels}));
  assert.ok(lightPixels[1][2]-lightPixels[1][0]>=lightPixels[0][2]-lightPixels[0][0]+12,'lower visible workspace is more blue than upper workspace');
  await shot('studio-gradient-light');

  const sourceImage=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=600;c.height=220;const ctx=c.getContext('2d');ctx.fillStyle='#ffffff';ctx.fillRect(0,0,600,220);ctx.fillStyle='#f3b9a7';ctx.fillRect(200,70,200,80);return c.toDataURL();});
  const fixture={schema:'tablens.score',version:1,id:'gradient-source-test',title:'背景与原图验收',tempo:120,timeSignature:[4,4],capo:0,instrument:'synth',tuningMidi:[64,59,55,50,45,40],sources:[{id:'generated',name:'generated.png',width:600,height:220,dataUrl:sourceImage}],
    measures:[{id:'m1',number:1,source:{pageId:'generated',box:[0,0,600,220]},events:Array.from({length:4},(_,i)=>({id:'e'+i,kind:'notes',duration:'1/4',notes:[{id:'n'+i,string:2,fret:10+i}]}))}]};
  await page.locator('#file-input').setInputFiles({name:'gradient-source.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(fixture))});
  await page.waitForFunction(()=>document.querySelector('#score-title').value==='背景与原图验收');
  await page.locator('#layout-mode [data-mode="review"]').click();
  const original=await originalPixel();assert.deepEqual(original,[243,185,167]);
  const scoreBefore=await page.evaluate(()=>localStorage.getItem('tablens.studio.workspace.v1'));
  const noteInk=await page.locator('.fret-number').first().evaluate(node=>getComputedStyle(node).fill);

  await open();await control('ui-size').locator('[data-ui-size="large"]').click();
  await control('tab-size').locator('[data-tab-size="small"]').click();
  await control('advanced').locator('summary').click();
  await control('text-colors').selectOption('custom');await setColor('text-body','#273749');
  await setColor('background-color-one','#f6fbff');await setColor('background-color-two','#679de1');
  const endpoints=await page.evaluate(()=>document.documentElement.style.getPropertyValue('--studio-appearance-background'));
  assert.equal(endpoints,'linear-gradient(180deg,#f6fbff,#679de1)');
  await control('background-strength').evaluate(element=>{element.value='50';element.dispatchEvent(new Event('input',{bubbles:true}));});
  const half=await page.evaluate(()=>document.documentElement.style.getPropertyValue('--studio-appearance-background'));
  assert.equal(half,'linear-gradient(180deg,#f6fbff,#afccf0)','strength blends between chosen colors instead of washing both into page');
  const beforePreset=await state();await control('preset-daylight').click();const afterPreset=await state();
  assert.equal(afterPreset.uiSize,'large');assert.equal(afterPreset.tabSize,'small');assert.deepEqual(afterPreset.text,beforePreset.text);
  assert.equal(afterPreset.background.custom,false);assert.equal(afterPreset.background.angle,180);assert.equal(afterPreset.background.strength,100);
  assert.equal(await control('preset-daylight').getAttribute('aria-pressed'),'true');
  await page.locator('#settings-close').click();assert.deepEqual(await originalPixel(),original);

  await page.evaluate(()=>window.TabLensTheme.setTheme('dark'));
  const darkPixels=await backdropPixels();assert.ok(darkPixels.flat().every(value=>value<100),JSON.stringify({darkPixels}));
  assert.deepEqual(await originalPixel(),original,'dark chrome does not tint source bitmap pixels');
  assert.equal(await page.locator('#source-view image').evaluate(node=>getComputedStyle(node).filter),'none');
  await shot('studio-gradient-dark');
  await page.evaluate(()=>window.TabLensTheme.setTheme('light'));
  assert.equal(await page.locator('.fret-number').first().evaluate(node=>getComputedStyle(node).fill),noteInk);
  assert.equal(await page.evaluate(()=>localStorage.getItem('tablens.studio.workspace.v1')),scoreBefore);

  const legacy={uiSize:'large',tabSize:'small',background:{type:'glow',strength:40,angle:135,custom:false,colors:{light:['#9bb8df','#beb2de'],dark:['#536784','#8a7050']}},
    text:{light:{custom:true,body:'#32465a',muted:'#4b6075'},dark:{custom:true,body:'#e1e8f0',muted:'#b0bfce'}}};
  const migrated=await reseed(legacy);
  assert.equal(migrated.version,3);assert.equal(migrated.background.type,'linear');assert.equal(migrated.background.angle,180);assert.equal(migrated.background.strength,100);
  assert.equal(migrated.uiSize,legacy.uiSize);assert.equal(migrated.tabSize,legacy.tabSize);assert.deepEqual(migrated.text,legacy.text);
  const explicit=structuredClone(legacy);explicit.background.custom=true;explicit.background.colors.light=['#f7cfce','#9cbce4'];
  const custom=await reseed(explicit);assert.deepEqual(custom.background,explicit.background,'explicit custom colors are never migrated away');
  const changed=structuredClone(legacy);changed.background.strength=65;
  const kept=await reseed(changed);assert.equal(kept.background.type,'glow');assert.equal(kept.background.strength,65);
  const current=structuredClone(legacy);current.version=2;
  const deliberate=await reseed(current);assert.equal(deliberate.background.type,'glow','v2 users can deliberately choose the former glow settings');
  await open();await control('preset-daylight').click();const saved=await state();await page.reload();await ready();assert.deepEqual(await state(),saved);
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({ok:true,lightPixels,darkPixels,original,migration:true,customEndpoints:true,presetPreservesText:true},null,2));
}finally{await browser.close();}
