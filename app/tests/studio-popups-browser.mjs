// Generated score, in-memory library and browser-only edits; no personal writes.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {join} from 'node:path';
const base=(process.env.TABLENS_TEST_URL||'http://127.0.0.1:8765').replace(/\/$/,'');
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
const context=await browser.newContext({viewport:{width:1440,height:1000}}),errors=[];
await context.route('**/api/samples',route=>route.fulfill({contentType:'application/json',body:'[]'}));
await context.route('**/api/library**',route=>route.fulfill({status:route.request().method()==='GET'?200:400,
  contentType:'application/json',body:JSON.stringify(route.request().method()==='GET'?{directory:'TEST',records:[]}:{error:'test never saves files'})}));
const page=await context.newPage();
page.on('pageerror',error=>errors.push(error.stack||error.message));
const menus=[['#studio-import-toggle','.studio-import-menu'],['#studio-view-more','.studio-view-menu'],
  ['#studio-techniques-toggle','.studio-technique-menu'],['#studio-transport-more','.studio-transport-menu']];
const shot=async name=>{if(process.env.TABLENS_SCREENSHOTS)await page.screenshot({path:join(process.env.TABLENS_SCREENSHOTS,name+'.png')});};
async function open(toggle,selector){
  await page.locator(toggle).click();
  try{await page.locator(selector).waitFor({state:'visible',timeout:5000});}
  catch(error){if(process.env.TABLENS_POPUP_TRACE)console.log(JSON.stringify(await page.evaluate(()=>window.popupTrace?.slice(-15)),null,2));throw error;}
  await assertPopup(selector);
}
async function assertPopup(selector){
  const result=await page.locator(selector).evaluate(menu=>{
    const r=menu.getBoundingClientRect(),v=window.visualViewport;
    const bounds={left:v?.offsetLeft||0,top:v?.offsetTop||0,width:v?.width||innerWidth,height:v?.height||innerHeight};
    const targets=[...menu.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled)')]
      .filter(node=>node.getClientRects().length&&!node.closest('[hidden]')).flatMap(node=>{
        const b=node.getBoundingClientRect(),y=b.top+b.height/2;
        if(y<=r.top+5||y>=r.bottom-5)return[];
        // Probe the far right of each button as well as its centre. The old
        // import menu was "visible" but this area was clipped by the sidebar.
        return [b.left+b.width/2,Math.min(b.right-9,r.right-9)].map(x=>{
          const hit=document.elementFromPoint(x,y);
          return {name:node.getAttribute('aria-label')||node.textContent,clickable:!!hit&&(hit===node||node.contains(hit))};
        });
      });
    return {rect:{left:r.left,top:r.top,right:r.right,bottom:r.bottom},bounds,targets,
      topLayer:typeof menu.showPopover!=='function'||menu.matches(':popover-open')};
  });
  assert.equal(result.topLayer,true,'supported browsers render the menu in the top layer');
  assert.ok(result.rect.left>=result.bounds.left+7&&result.rect.top>=result.bounds.top+7,JSON.stringify(result));
  assert.ok(result.rect.right<=result.bounds.left+result.bounds.width-7&&result.rect.bottom<=result.bounds.top+result.bounds.height-7,JSON.stringify(result));
  assert.ok(result.targets.length,'menu contains reachable real controls');
  assert.ok(result.targets.every(target=>target.clickable),JSON.stringify(result.targets));
}
try{
  await page.goto(base+'/studio/index.html');
  await page.waitForFunction(()=>document.querySelector('#score-title')?.value==='未命名乐谱');
  if(!await page.locator('#files-sidebar').isVisible())await page.locator('#next-library-toggle').click();
  const fixture={schema:'tablens.score',version:1,id:'popup-test',title:'菜单防裁切验收',tempo:100,timeSignature:[4,4],capo:0,instrument:'synth',
    tuningMidi:[64,59,55,50,45,40],sources:[],measures:Array.from({length:8},(_,m)=>({id:`m${m}`,number:m+1,
      events:Array.from({length:4},(_,i)=>({id:`e${m}-${i}`,kind:'notes',duration:'1/4',notes:[{id:`n${m}-${i}`,string:2,fret:10+i}]}))}))};
  await page.locator('#file-input').setInputFiles({name:'popup-test.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(fixture))});
  await page.waitForFunction(()=>document.querySelector('#score-title').value==='菜单防裁切验收');
  await page.locator('#layout-mode [data-mode="compose"]').click();
  await page.locator('#tab-view .has-note').first().click();
  await page.evaluate(()=>{window.popupOriginals=[...document.querySelectorAll('.studio-popup')];});

  // The import menu genuinely projects outside the clipping sidebar.
  await open(...menus[0]);
  await page.locator('#sidebar-files-content').evaluate(node=>node.dispatchEvent(new Event('scroll')));
  await page.evaluate(()=>{window.dispatchEvent(new Event('resize'));visualViewport.dispatchEvent(new Event('resize'));});
  assert.equal(await page.locator('.studio-import-menu').isVisible(),true,'queued scroll/resize events with unchanged geometry must not dismiss a newly opened menu');
  assert.equal(await page.locator('.studio-import-menu').evaluate(menu=>menu.getBoundingClientRect().right>document.querySelector('#files-sidebar').getBoundingClientRect().right),true);
  await shot('studio-import-popup');
  const importAction=page.locator('.studio-import-menu button').filter({has:page.locator('span')}).last();
  const importBox=await importAction.boundingBox();await page.mouse.click(importBox.x+importBox.width-12,importBox.y+importBox.height/2);
  await page.locator('#recognition-dialog').waitFor({state:'visible'});
  assert.equal(await page.locator('.studio-import-menu').isVisible(),false);
  await page.locator('#recognition-close').click();

  for(const [toggle,selector]of menus){
    await open(toggle,selector);
    await page.keyboard.press('Escape');assert.equal(await page.locator(selector).isVisible(),false);
    assert.equal(await page.locator(toggle).evaluate(node=>node===document.activeElement),true,'Escape restores the triggering control');
  }
  await open(...menus[0]);await open(...menus[1]);
  assert.equal(await page.locator('.studio-import-menu').isVisible(),false,'only one Studio popup stays open');
  const before=await page.locator('body').getAttribute('data-rhythm-style');
  await page.locator('#next-rhythm-style').click();
  assert.notEqual(await page.locator('body').getAttribute('data-rhythm-style'),before,'the moved control keeps its real rhythm handler');
  assert.equal(await page.locator('.studio-view-menu').isVisible(),false);

  await open(...menus[2]);
  // Focusing a tooltip-bearing child keeps the owning menu alive and visible.
  await page.locator('.studio-technique-menu [data-editor-effect="bend"]').focus();
  await page.locator('#ui-tooltip').waitFor({state:'visible'});
  assert.equal(await page.locator('.studio-technique-menu').isVisible(),true);await assertPopup('.studio-technique-menu');
  await page.locator('.studio-technique-menu [data-editor-effect="bend"]').click();
  assert.equal(await page.locator('#effect-bend').getAttribute('open'),'');
  assert.equal(await page.locator('.studio-technique-menu').isVisible(),false);
  await open(...menus[3]);await page.locator('#capo').fill('2');
  await page.locator('#capo').press('ArrowUp');
  assert.equal(await page.locator('#capo').inputValue(),'3','native number editing retains the arrow keys');
  await page.locator('#practice-settings').click();
  await page.locator('#practice-dialog').waitFor({state:'visible'});await page.locator('#practice-close').click();
  assert.equal(await page.locator('.studio-transport-menu').isVisible(),false);

  await open(...menus[0]);await page.locator('#files-close').click();
  assert.equal(await page.locator('.studio-import-menu').isVisible(),false,'closing the owning sidebar closes its top-layer menu');
  await page.locator('#next-library-toggle').click();
  await open(...menus[1]);await page.locator('#tab-view').evaluate(node=>node.dispatchEvent(new Event('scroll')));
  assert.equal(await page.locator('.studio-view-menu').isVisible(),false,'external scrolling dismisses stale anchors');
  await open(...menus[3]);await page.locator('#score-title').click();
  assert.equal(await page.locator('.studio-transport-menu').isVisible(),false,'outside click dismisses the menu');

  // Real responsive layouts exercise left, right and bottom viewport boundaries.
  if(process.env.TABLENS_POPUP_TRACE)await page.evaluate(()=>{
    window.popupTrace=[];
    const record=event=>window.popupTrace.push({event:event.type,target:event.target?.id||event.target?.className,
      width:innerWidth,visualWidth:visualViewport.width,focus:document.activeElement?.id,
      scroll:document.querySelector('#sidebar-files-content').scrollTop,
      anchor:{x:document.querySelector('#studio-import-toggle').getBoundingClientRect().x,y:document.querySelector('#studio-import-toggle').getBoundingClientRect().y},
      menus:[...document.querySelectorAll('.studio-popup')].map(menu=>({id:menu.id,hidden:menu.hidden,open:menu.matches(':popover-open')}))});
    for(const name of ['resize','scroll']){window.addEventListener(name,record,true);visualViewport.addEventListener(name,record);}
    for(const name of ['focusin','pointerdown','beforetoggle','toggle'])document.addEventListener(name,record,true);
  });
  for(const width of [800,1100]){
    await page.setViewportSize({width,height:850});
    if(!await page.locator('#files-sidebar').isVisible())await page.locator('#next-library-toggle').click();
    await open(...menus[0]);await page.keyboard.press('Escape');
    // The overlay sidebar can cover the main work area at narrow widths.
    if(width===800)await page.locator('#files-close').click();
    for(const pair of [menus[1],menus[3]]){await open(...pair);await page.keyboard.press('Escape');}
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  }
  await open(...menus[3]);await page.setViewportSize({width:1000,height:760});
  await page.locator('.studio-transport-menu').waitFor({state:'hidden'});
  assert.equal(await page.locator('.studio-transport-menu').isVisible(),false,'viewport resize/zoom cannot leave a stale top-layer menu');
  assert.equal(await page.evaluate(()=>window.popupOriginals.every(node=>node.isConnected&&document.getElementById(node.id)===node)),true,'popup controls are never cloned');
  assert.deepEqual(errors,[]);
  console.log('PASS: four top-layer menus, unclipped hit targets, real import/effect/rhythm/practice controls, tooltip focus, exclusive open/escape/outside/scroll/resize/sidebar lifecycle, responsive viewport bounds.');
}finally{await browser.close();}
