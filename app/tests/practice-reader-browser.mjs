import {chromium} from 'playwright';
import assert from 'node:assert/strict';

const base=process.env.TABLENS_TEST_URL||'http://127.0.0.1:8765';
const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
const page=await browser.newPage({viewport:{width:1440,height:1000}});
const errors=[];page.on('pageerror',error=>errors.push(error.message));
try {
  await page.goto(base);
  await page.locator('#tab-view .measure-card').first().waitFor();
  const image=await page.evaluate(()=>{
    const canvas=document.createElement('canvas');canvas.width=2400;canvas.height=2800;
    const ctx=canvas.getContext('2d');ctx.fillStyle='white';ctx.fillRect(0,0,2400,2800);
    for(let row=0;row<6;row++){
      const y=100+row*420;
      ctx.strokeStyle='black';ctx.lineWidth=2;
      for(let s=0;s<6;s++){ctx.beginPath();ctx.moveTo(100,y+70+s*30);ctx.lineTo(2300,y+70+s*30);ctx.stroke();}
      ctx.font='35px sans-serif';ctx.fillStyle='black';
      ctx.fillText(String(row*2+1),140,y+40);ctx.fillText(String(row*2+2),1240,y+40);
      ctx.fillText('5',500,y+76);ctx.fillText('7',1600,y+76);
      ctx.fillText('Image text stays in the source',140,y+280);
    }
    return canvas.toDataURL('image/png');
  });
  const raw={format:'tablens.agent.v2',
    metadata:{title:'连续看谱测试',tempo_bpm:100,time_signature:[4,4],capo:0},
    sources:[{id:'page-1',name:'source.png',width:2400,height:2800,dataUrl:image}],
    measures:Array.from({length:12},(_,i)=>({number:i+1,
      events:[{duration:'1',notes:[{string:1,fret:i%2?7:5}]}],
      source:{pageId:'page-1',box:[i%2?1200:100,100+Math.floor(i/2)*420,i%2?2300:1200,420+Math.floor(i/2)*420]}}))};
  await page.locator('#file-input').setInputFiles({name:'reader-test.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(raw))});
  await page.waitForFunction(()=>document.querySelector('#score-title').value==='连续看谱测试');
  await page.locator('[data-mode="practice"]').click();
  await page.locator('button[data-practice-view="reader"]').click();
  assert.equal(await page.locator('.reader-measure').count(),12);
  assert.equal(await page.locator('.reader-row').count(),6);
  assert.equal(await page.locator('.score-panel').isVisible(),false);
  assert.equal(await page.locator('#reader-viewport').evaluate(n=>n.scrollWidth-n.clientWidth),0);
  const musical=await page.evaluate(()=>JSON.parse(localStorage.getItem('tablens.workspace.v1')));
  await page.locator('#reader-zoom-in').click();
  assert.ok(await page.locator('#reader-viewport').evaluate(n=>n.scrollWidth>n.clientWidth));
  const bounds=await page.locator('#reader-viewport').boundingBox();
  await page.mouse.move(bounds.x+bounds.width/2,bounds.y+bounds.height/2);
  await page.mouse.wheel(0,450);
  await page.waitForFunction(()=>document.querySelector('#reader-follow').textContent==='恢复跟随');
  await page.locator('#reader-follow').click();
  await page.locator('#reader-fit').click();
  assert.equal(await page.locator('#reader-zoom-level').textContent(),'100%');
  await page.locator('#reader-fullscreen').click();
  await page.waitForFunction(()=>document.body.dataset.readerFullscreen==='true');
  assert.equal(await page.locator('.topbar').isVisible(),false);
  assert.equal(await page.locator('#play').isVisible(),true);
  assert.ok((await page.locator('#reader-viewport').boundingBox()).height>850);
  await page.locator('#practice-settings').click();
  assert.equal(await page.locator('#practice-dialog').isVisible(),true);
  await page.locator('#practice-close').click();
  await page.locator('#reader-fullscreen').click();
  await page.waitForFunction(()=>document.body.dataset.readerFullscreen==='false');
  assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem('tablens.workspace.v1'))),musical);
  await page.locator('.reader-measure[data-measure-number="2"]').click();
  assert.match(await page.locator('#reader-position').textContent(),/第 2/);
  assert.equal(await page.locator('#play-selected').isEnabled(),true);

  // Hit areas must never cover the score, including hovered/held buttons.
  const isTransparent=()=>page.locator('.reader-measure[data-measure-number="2"]').evaluate(node=>{
    const style=getComputedStyle(node);
    return style.backgroundColor==='rgba(0, 0, 0, 0)'&&style.backgroundImage==='none';
  });
  for(const [theme,tone] of [['light'],['dark'],['custom','light'],['custom','dark']]){
    await page.evaluate(({theme,tone})=>{
      if(tone)window.TabLensTheme.setAppearance({tone});
      window.TabLensTheme.setTheme(theme);
    },{theme,tone});
    await page.locator('.reader-measure[data-measure-number="1"]').click();
    await page.mouse.move(0,0);
    assert.ok(await isTransparent(),theme+' idle hit area stays transparent');
    const measure=page.locator('.reader-measure[data-measure-number="2"]');
    await measure.hover();
    await page.waitForTimeout(200); // Include the shared theme's hover transition.
    assert.ok(await isTransparent(),theme+' hovered hit area stays transparent');
    await page.mouse.down();
    await page.waitForTimeout(200);
    assert.ok(await isTransparent(),theme+' held hit area stays transparent');
    await page.mouse.up();
    assert.ok(await isTransparent(),theme+' selected hit area stays transparent');
    assert.equal(await measure.getAttribute('aria-current'),'true');
    await measure.focus();
    assert.ok(await isTransparent(),theme+' focused hit area stays transparent');
    await page.keyboard.down('Space');
    assert.ok(await isTransparent(),theme+' keyboard-pressed hit area stays transparent');
    await page.keyboard.up('Space');
    assert.ok(await isTransparent(),theme+' keyboard-selected hit area stays transparent');
    assert.notEqual(await measure.evaluate(n=>getComputedStyle(n).boxShadow),'none');
  }
  await page.evaluate(()=>window.TabLensTheme.setTheme('light'));

  await page.locator('button[data-practice-view="source"]').click();
  assert.equal(await page.locator('.source-panel').isVisible(),true);
  await page.locator('button[data-practice-view="tab"]').click();
  assert.equal(await page.locator('.score-panel').isVisible(),true);
  await page.locator('[data-mode="review"]').click();
  assert.equal(await page.locator('.editor-panel').isVisible(),true);
  assert.equal(await page.locator('#practice-reader').isVisible(),false);
  assert.deepEqual(errors,[]);
  console.log('PASS: source rows, read-only zoom, manual browsing, fullscreen, selected playback and mode fallback.');
} finally {await browser.close();}
