import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {readFile,mkdir} from 'node:fs/promises';
import {control} from './controls.mjs';
const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
const page=await browser.newPage({viewport:{width:1440,height:1050},acceptDownloads:true}),errors=[];
page.on('pageerror',e=>errors.push(e.message));
const fixture={format:'tablens.agent.v1',metadata:{title:'曲线与延音UI验证',tempo_bpm:120,time_signature:[4,4],capo:0},
  measures:[{number:1,events:[
    {duration:'1/2',notes:[{string:1,fret:15},{string:2,fret:18,bend:{type:'bend',semitones:3}}]},
    {duration:'1/2',notes:[{string:1,fret:15},{string:2,fret:18,tie:true}]}
  ]}]};
try {
  await page.goto('http://127.0.0.1:8765');
  await page.waitForFunction(()=>document.querySelector('.measure-card'));
  await page.locator('#file-input').setInputFiles({name:'curve.agent.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(fixture))});
  await page.waitForFunction(()=>document.querySelector('#score-title').value==='曲线与延音UI验证');
  assert.equal(await page.locator('.tie-marker').count(),1);
  const cells=page.locator('.tab-cell.has-note[data-string="2"]');
  await cells.first().click();
  await control(page,'#bend-semitones').selectOption('4');
  await control(page,'#bend-shape').selectOption('repeat');
  assert.match(await page.locator('#bend-info').textContent(),/2/);
  await page.locator('#bend-advanced>summary').click();
  const before=await page.locator('#bend-curve circle').count();
  await page.locator('#bend-add-point').click();
  assert.equal(await page.locator('#bend-curve circle').count(),before+1);
  const point=page.locator('#bend-curve circle').nth(1),box=await point.boundingBox();
  await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();
  await page.mouse.move(box.x+box.width/2+8,box.y+box.height/2-8,{steps:4});await page.mouse.up();
  assert.equal(await page.locator('#bend-shape').inputValue(),'custom');
  assert.equal(await page.locator('.tie-marker').count(),1);
  await cells.last().click();
  assert.equal(await control(page,'#note-technique').inputValue(),'tie');
  await control(page,'#note-technique').selectOption('');
  assert.equal(await page.locator('.tie-marker').count(),0);
  await control(page,'#note-technique').selectOption('tie');
  assert.equal(await page.locator('.tie-marker').count(),1);
  await page.locator('.tab-cell.has-note[data-string="1"]').first().click();
  assert.equal(await control(page,'#grace-articulation').inputValue(),'slide');
  await control(page,'#grace-fret').fill('13');await control(page,'#apply-grace').click();
  assert.equal(await page.locator('.grace-number').textContent(),'13');
  await control(page,'#edit-duration').selectOption('1/24');
  assert.equal(await page.locator('.tuplet-number').count(),1);
  await page.locator('#custom-duration').evaluate(n=>n.closest('details').open=true);
  await page.locator('#custom-duration').fill('7/32');await page.locator('#apply-custom-duration').click();
  assert.equal(await page.locator('#edit-duration').inputValue(),'7/32');
  assert.match(await page.locator('.rhythm-unknown').first().textContent(),/7\/32/);
  await control(page,'#play').click();await page.waitForTimeout(250);await control(page,'#play').click();
  await control(page,'#play').click();await page.waitForTimeout(100);await control(page,'#stop').click();
  const downloaded=page.waitForEvent('download');await control(page,'#export-file').click();
  const saved=JSON.parse(await readFile(await(await downloaded).path(),'utf8'));
  const source=saved.measures[0].events[0].notes.find(n=>n.string===2),target=saved.measures[0].events[1].notes.find(n=>n.string===2);
  assert.equal(target.tieFromNoteId,source.id);
  assert.equal(source.bend.points.length,before+1);
  assert.equal(saved.measures[0].events[0].duration,'7/32');
  saved.id='curve-reopened';saved.title='曲线重开验证';
  await page.locator('#file-input').setInputFiles({name:'reopen.tablens.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(saved))});
  await page.waitForFunction(()=>document.querySelector('#score-title').value==='曲线重开验证');
  assert.equal(await page.locator('.tie-marker').count(),1);
  const audio=await page.evaluate(async()=>{
    const {importScore}=await import('/core.js'),{timeline,voicePlan}=await import('/playback.js');
    const {createGuitarInstrument}=await import('/guitar.js'),{DIRECT_PROFILE}=await import('/electric.js');
    const score=importScore({format:'tablens.agent.v1',metadata:{title:'audio',tempo_bpm:60,time_signature:[4,4],capo:0},measures:[{number:1,events:[
      {duration:'1/4',notes:[{string:2,fret:10,bend:{type:'bend',semitones:3}}]},
      {duration:'1/4',notes:[{string:2,fret:10,tie:true,bend:{points:[{at:0,semitones:3},{at:.2,semitones:3},{at:.9,semitones:0},{at:1,semitones:0}]}}]}
    ]}]});
    const rate=48000,context=new OfflineAudioContext(1,rate*3,rate),sampler=createGuitarInstrument(()=>{},DIRECT_PROFILE);
    const data=timeline(score,60);await sampler.prepare(context,data.events);
    const plan=voicePlan(data,{sustain:'timed'},sampler.naturalDuration);
    for(const v of plan)sampler(context,v.midi,.1+v.start,v.end-v.start,v.volume,v.string,{transitions:v.transitions,velocity:v.velocity});
    const output=await context.startRendering(),samples=output.getChannelData(0);
    function pitch(time,expected) {
      const start=Math.round(time*rate),size=2048,low=Math.floor(rate/(expected*1.06)),high=Math.ceil(rate/(expected*.94)),scores=[];
      for(let lag=low;lag<=high;lag++) {let dot=0,a=0,b=0;for(let i=0;i<size;i++){const x=samples[start+i],y=samples[start+i+lag];dot+=x*y;a+=x*x;b+=y*y;}scores.push(dot/Math.sqrt(a*b));}
      const i=scores.indexOf(Math.max(...scores));if(i===0||i===scores.length-1)throw Error('Pitch outside expected band');
      const [a,b,c]=scores.slice(i-1,i+2),lag=low+i+.5*(a-c)/(a-2*b+c);return rate/lag;
    }
    let endEnergy=0;for(let i=rate*1.8;i<rate*2;i++)endEnergy+=samples[i]*samples[i];
    return {voices:plan.length,pushedHz:pitch(.8,523.251),releasedHz:pitch(2,440),endRms:Math.sqrt(endEnergy/(.2*rate))};
  });
  assert.equal(audio.voices,1);assert(Math.abs(audio.pushedHz-523.251)<5);
  assert(Math.abs(audio.releasedHz-440)<5);assert(audio.endRms>1e-5);
  await mkdir('app/.runtime/articulations-upgrade-20261020/screenshots',{recursive:true});
  await page.locator('.tab-cell.has-note[data-string="2"]').first().click();
  await control(page,'#bend-shape').click();await page.keyboard.press('Escape');await page.locator('#bend-advanced').evaluate(n=>n.open=true);
  for(const theme of ['light','dark']) {
    await page.evaluate(t=>window.TabLensTheme.setTheme(t),theme);
    await page.screenshot({path:'app/.runtime/articulations-upgrade-20261020/screenshots/'+theme+'.png'});
  }
  assert.deepEqual(errors,[]);
  console.log('PASS: Agent import, editable curve/drag, tie on/off, slide grace, tuplets/custom rhythm, playback pause/resume, export/reopen and actual sampled bend pitch.');
  console.log(JSON.stringify(audio));
} finally {await browser.close();}
