import assert from 'node:assert/strict';
import {mkdir,readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
const url=process.env.TABLENS_TEST_URL||'http://127.0.0.1:8766';
const browser=await chromium.launch({headless:true,args:['--mute-audio'],executablePath:process.env.TABLENS_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
try{
  const page=await browser.newPage({viewport:{width:1366,height:768},acceptDownloads:true}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/api/samples',r=>r.fulfill({contentType:'application/json',body:'[]'}));
  await page.goto(url);await page.waitForFunction(()=>document.querySelector('#score-title').value.length);
  const old={style:'clean',drive:55,brightness:50};
  const fixture={schema:'tablens.score',version:1,id:'pickups-song',title:'拾音器保存测试',instrument:'electric',tempo:60,
    timeSignature:[4,4],tuningMidi:[64,59,55,50,45,40],capo:0,sustain:'natural',sources:[],electricAmp:old,
    measures:[
      {id:'pm1',number:1,events:[{id:'pe1',kind:'notes',duration:'1',notes:[{id:'pn1',string:3,fret:9},{id:'pn2',string:5,fret:7}]}]},
      {id:'pm2',number:2,events:[{id:'pe2',kind:'notes',duration:'1',notes:[{id:'pn3',string:2,fret:12,vibrato:{depth:28,rate:5,delay:.28}}]}]}
    ]};
  await page.locator('#file-input').setInputFiles({name:'pickups.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(fixture))});
  await page.waitForFunction(()=>document.querySelector('#score-title').value==='拾音器保存测试');
  const stored=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('tablens.workspace.v1')));
  const withoutSource=value=>{const {source,...rest}=value;return rest;};
  await page.click('#amp-open');assert.deepEqual((await stored()).electricAmp,old);const originalMeasures=structuredClone((await stored()).measures);
  assert.equal(await page.locator('#amp-guitar').inputValue(),'fsbs');assert.equal(await page.locator('#amp-source').inputValue(),'electric-direct');
  await page.locator('[data-preset-id="studio-lead"]').click();
  const controls=withoutSource((await stored()).electricAmp);
  assert.equal(await page.locator('#amp-guitar').inputValue(),'telecaster');assert.equal(await page.locator('#amp-source').inputValue(),'electric-tele');
  await page.selectOption('#amp-guitar','lespaul');assert.equal((await stored()).electricAmp.source,'electric-lespaul-neck');
  await page.selectOption('#amp-source','electric-lespaul-bridge');
  await page.selectOption('#amp-guitar','telecaster');assert.equal((await stored()).electricAmp.source,'electric-tele-bridge');
  assert.deepEqual(withoutSource((await stored()).electricAmp),controls);
  await page.click('#play');await page.waitForFunction(()=>document.querySelector('#play').textContent.includes('暂停'));
  for(const [model,source]of [['lespaul','electric-lespaul-neck'],['lespaul','electric-lespaul-bridge'],['telecaster','electric-tele-bridge']]){
    await page.selectOption('#amp-guitar',model);await page.selectOption('#amp-source',source);
    await page.waitForFunction(()=>!document.querySelector('#amp-availability').textContent.includes('正在准备'));
    assert.match(await page.locator('#play').textContent(),/暂停/);
  }
  assert.deepEqual((await stored()).measures,originalMeasures);await page.click('#stop');
  await page.selectOption('#amp-guitar','lespaul');await page.selectOption('#amp-source','electric-lespaul-bridge');
  await page.click('#amp-copy-slot');await page.click('#amp-slot-b');await page.selectOption('#amp-guitar','telecaster');
  assert.equal((await stored()).electricAmp.source,'electric-tele-bridge');
  await page.click('#amp-slot-a');assert.equal((await stored()).electricAmp.source,'electric-lespaul-bridge');
  assert.equal(await page.locator('#amp-guitar').inputValue(),'lespaul');
  await page.waitForFunction(()=>!document.querySelector('#amp-save-preset').disabled);
  await page.click('#amp-save-preset');await page.fill('#tone-name','Les Paul 拾音器测试');await page.click('#tone-name-confirm');
  await page.waitForFunction(()=>!document.querySelector('#tone-name-dialog').open);
  const own=(await stored()).electricAmp.presetRef.id;
  await page.selectOption('#amp-source','electric-lespaul-neck');await page.click('#amp-update-preset');
  await page.waitForFunction(()=>document.querySelector('#amp-message').textContent.startsWith('已更新'));
  const preset=await page.evaluate(async id=>(await(await fetch('/api/tones')).json()).presets.find(p=>p.id===id),own);
  assert.equal(preset.settings.source,'electric-lespaul-neck');
  await page.click('#amp-builtins-tab');await page.locator('[data-preset-id="studio-clear"]').click();
  await page.click('#amp-user-tab');await page.locator('[data-preset-id="'+own+'"]').click();
  assert.equal(await page.locator('#amp-guitar').inputValue(),'lespaul');assert.equal(await page.locator('#amp-source').inputValue(),'electric-lespaul-neck');
  const saved=page.waitForResponse(r=>r.url().endsWith('/api/library/save')&&r.status()===200);await page.keyboard.press('Control+s');await saved;
  const download=page.waitForEvent('download');await page.click('#export-file');
  const portable=JSON.parse(await readFile(await(await download).path(),'utf8'));assert.equal(portable.electricAmp.source,'electric-lespaul-neck');
  assert.deepEqual(portable.measures,originalMeasures);
  await page.reload();await page.waitForFunction(()=>document.querySelector('#score-title').value==='拾音器保存测试');
  assert.equal(await page.locator('#amp-guitar').inputValue(),'lespaul');assert.equal(await page.locator('#amp-source').inputValue(),'electric-lespaul-neck');
  await mkdir('app/.runtime/pickup-integration/checks',{recursive:true});
  for(const theme of ['dark','light']){
    await page.evaluate(t=>window.TabLensTheme.setTheme(t),theme);await page.waitForTimeout(230);
    const bounds=await page.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth,
      model:document.querySelector('#amp-guitar').getBoundingClientRect().bottom,
      pickup:document.querySelector('#amp-source').getBoundingClientRect().bottom,
      frame:document.querySelector('#electric-amp-panel').getBoundingClientRect().bottom}));
    assert.ok(bounds.scroll<=bounds.width);assert.ok(bounds.model<bounds.frame&&bounds.pickup<bounds.frame);
    await page.screenshot({path:'app/.runtime/pickup-integration/checks/'+theme+'.png'});
  }
  // A missing local sample pack changes only playback fallback, never the saved source.
  await page.route('**/audio/instruments/electric-lespaul-neck/manifest.json',r=>r.fulfill({status:404,body:'missing'}));
  await page.reload();await page.waitForFunction(()=>document.querySelector('#score-title').value==='拾音器保存测试');
  assert.equal((await stored()).electricAmp.source,'electric-lespaul-neck');
  assert.equal(await page.locator('#amp-guitar').inputValue(),'lespaul');assert.equal(await page.locator('#amp-source').inputValue(),'electric-lespaul-neck');
  assert.equal(await page.locator('#amp-source option[value="electric-lespaul-neck"]').evaluate(n=>n.disabled),true);
  assert.match(await page.locator('#amp-availability').textContent(),/未安装/);
  await page.click('#play');await page.waitForFunction(()=>document.querySelector('#play').textContent.includes('暂停'));await page.click('#stop');
  assert.equal((await stored()).electricAmp.source,'electric-lespaul-neck');
  await page.selectOption('#amp-source','electric-lespaul-bridge');
  assert.equal((await stored()).electricAmp.source,'electric-lespaul-bridge');
  assert.deepEqual(errors,[]);console.log('PASS: model/pickup selection, live switching, unchanged amp/notes, A/B, user preset update, Ctrl+S/export/reload, missing-bank fallback and themes.');
}finally{await browser.close();}
