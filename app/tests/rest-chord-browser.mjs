import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {control} from './controls.mjs';

const browser=await chromium.launch({headless:true,args:['--mute-audio'],
  executablePath:process.env.TABLENS_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
try {
  const page=await browser.newPage({viewport:{width:1360,height:900}}),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/api/samples',route=>route.fulfill({contentType:'application/json',body:'[]'}));
  await page.goto(process.env.TABLENS_TEST_URL||'http://127.0.0.1:8765');
  await page.waitForFunction(()=>document.querySelector('#score-title').value.length>0);
  const snapshot=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('tablens.workspace.v1')));
  const pending=()=>page.locator('.position-selector[data-position="m1-e1"]');
  for(const method of ['inspector','score-menu']){
    const draft={format:'tablens.agent.v1',metadata:{title:`Rest conversion ${method}`,tempo_bpm:80,
      time_signature:[4,4],capo:0},measures:[{number:1,events:[
        {kind:'unknown',duration:'1/8',notes:[],chordName:'C',strum:{direction:'down'}},
        {duration:'1/8',notes:[{string:2,fret:3}]}
      ]}]};
    await page.locator('#file-input').setInputFiles({name:'pending-chord.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(draft))});
    await page.waitForFunction(title=>document.querySelector('#score-title').value===title,draft.metadata.title);
    const original=await snapshot();assert.equal(original.measures[0].events[0].chordPending,true);
    await pending().click();
    const toggle=async()=>{
      if(method==='inspector')await control(page,'#set-rest').click();
      else{
        await page.locator('[data-rhythm="m1-e1"]').click();
        await page.locator('.rhythm-menu [data-rhythm-rest]').click();
      }
    };
    await toggle();
    let score=await snapshot(),event=score.measures[0].events[0];
    assert.equal(event.kind,'rest',await page.locator('#edit-error').textContent());
    assert.equal(event.duration,'1/8');assert.deepEqual(event.notes,[]);
    for(const key of ['chordName','chordPending','strum'])assert.equal(event[key],undefined);
    assert.deepEqual(score.measures[0].events[1],original.measures[0].events[1]);
    assert.equal(await page.locator('.rest-symbol').count(),1);
    assert.equal(await page.locator('#edit-error').textContent(),'');
    await control(page,'#undo').click();
    assert.deepEqual((await snapshot()).measures[0].events,original.measures[0].events);
    await control(page,'#redo').click();
    await toggle();
    event=(await snapshot()).measures[0].events[0];
    assert.equal(event.kind,'unknown');assert.equal(event.duration,'1/8');
    assert.equal(event.chordPending,undefined);assert.equal(event.chordName,undefined);
    await control(page,'#undo').click();
    const downloadPromise=page.waitForEvent('download');await control(page,'#export-file').click();
    const exported=JSON.parse(await readFile(await(await downloadPromise).path(),'utf8'));
    assert.equal(exported.measures[0].events[0].kind,'rest');
    await page.reload();
    await page.waitForFunction(title=>document.querySelector('#score-title').value===title,draft.metadata.title);
    assert.equal((await snapshot()).measures[0].events[0].kind,'rest');
    assert.equal(await page.locator('.rest-symbol').count(),1);
  }
  assert.deepEqual(errors,[]);
  console.log('PASS: pending-chord to rest via inspector and score menu, metadata cleanup, undo/redo, remove-rest, export and reload.');
} finally {await browser.close()}
