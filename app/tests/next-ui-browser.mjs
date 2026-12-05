// Uses generated notes/images and an in-memory library. Never writes user scores.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';

const base=(process.env.TABLENS_TEST_URL||'http://127.0.0.1:8765').replace(/\/$/,'');
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
const context=await browser.newContext({viewport:{width:1440,height:1000}});
const errors=[],records=new Map();let savedScore;
const scoreKey='tablens.next.workspace.v1';
await context.route('**/api/samples',r=>r.fulfill({contentType:'application/json',body:'[]'}));
await context.route('**/api/library**',async route=>{
  const request=route.request(),path=new URL(request.url()).pathname;let body,status=200;
  if(request.method()==='POST'&&path==='/api/library/save'){
    savedScore=request.postDataJSON().score;
    const record={id:'a'.repeat(24),title:savedScore.title,filename:'test.tablens.json',revision:'b'.repeat(64),modifiedAt:new Date().toISOString(),measures:savedScore.measures.length,notes:savedScore.measures.flatMap(m=>m.events).flatMap(e=>e.notes).length};
    records.set(record.id,{score:savedScore,record});body={directory:'TEST',record};
  }else if(path==='/api/library')body={directory:'TEST',records:[...records.values()].map(r=>r.record)};
  else {body=records.get(path.split('/').at(-1));if(!body){status=404;body={error:'not found'};}}
  await route.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
});
const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
const current=()=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)),scoreKey);
const upload=score=>page.locator('#file-input').setInputFiles({name:'test.tablens.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(score))});
try{
  await page.goto(base+'/next/index.html');
  await page.waitForFunction(()=>document.querySelector('#score-title').value==='未命名乐谱');
  assert.equal(await page.locator('html').getAttribute('data-interface'),'next');
  assert.equal(await page.locator('html').getAttribute('data-theme'),'light');
  assert.ok(['guitar','synth'].includes(await page.locator('#instrument').inputValue()));
  // Protect legacy UI state and drafts before exercising any of the new tools.
  const legacyState=await page.evaluate(()=>{
    const draft={schema:'tablens.score',version:1,id:'legacy-untouched',title:'旧版未保存草稿',tempo:80,timeSignature:[4,4],capo:0,tuningMidi:[64,59,55,50,45,40],sources:[],measures:[{id:'old-bar',number:1,events:[]}]};
    const state={'tablens.workspace.v1':JSON.stringify(draft),'tablens.theme.v1':'dark','tablens.layout.v1':JSON.stringify({mode:'compose'})};
    for(const [key,value]of Object.entries(state))localStorage.setItem(key,value);return state;
  });
  const image=await page.evaluate(()=>{
    const canvas=document.createElement('canvas');canvas.width=1200;canvas.height=360;
    const c=canvas.getContext('2d');c.fillStyle='white';c.fillRect(0,0,1200,360);c.strokeStyle='#777';c.fillStyle='#333';c.font='20px sans-serif';
    for(let row=0;row<3;row++)for(let string=0;string<6;string++){const y=row*120+25+string*12;c.beginPath();c.moveTo(0,y);c.lineTo(1200,y);c.stroke();}
    for(let n=0;n<12;n++)c.fillText('3     5     7     8',(n%4)*300+20,Math.floor(n/4)*120+30);
    return canvas.toDataURL();
  });
  const fixture={schema:'tablens.score',version:1,id:'next-test',title:'新版工作台测试',tempo:180,timeSignature:[4,4],capo:0,instrument:'synth',tuningMidi:[64,59,55,50,45,40],
    sources:[{id:'source',name:'generated.png',width:1200,height:360,dataUrl:image}],
    measures:Array.from({length:12},(_,m)=>({id:`m${m}`,number:m+1,source:{pageId:'source',box:[(m%4)*300,Math.floor(m/4)*120,(m%4+1)*300,(Math.floor(m/4)+1)*120]},
      events:Array.from({length:4},(_,n)=>({id:`e${m}-${n}`,kind:'notes',duration:'1/4',...(n===0?{chordName:'Cadd9',strum:{direction:'down',spreadBeats:.16}}:{}),notes:[{id:`n${m}-${n}`,string:2,fret:[3,5,7,8][n]},...(n===0?[{id:`bass${m}`,string:5,fret:3}]:[])]}))}))};
  await upload(fixture);await page.waitForFunction(()=>document.querySelector('#score-title').value==='新版工作台测试');
  const geometry=await page.evaluate(()=>Object.fromEntries(['.source-panel','.score-panel','.editor-panel','.practice-panel'].map(s=>{const r=document.querySelector(s).getBoundingClientRect();return[s,{x:r.x,y:r.y,w:r.width,h:r.height}];})));
  assert.ok(geometry['.source-panel'].y<geometry['.score-panel'].y);
  assert.ok(geometry['.editor-panel'].x>geometry['.score-panel'].x);
  assert.ok(geometry['.practice-panel'].y>900);
  assert.equal(await page.locator('#preview').isVisible(),true);
  assert.equal(await page.locator('.compact-rhythm').count(),48);
  const shortStaff=await page.locator('.tab-staff').first().getAttribute('height');
  await page.locator('#next-rhythm-style').click();
  assert.equal(await page.locator('.compact-rhythm').count(),0);
  assert.ok(Number(await page.locator('.tab-staff').first().getAttribute('height'))>Number(shortStaff));
  await page.locator('#next-rhythm-style').click();
  await page.locator('[data-rhythm]').first().click();
  await page.locator('#edit-duration').selectOption('1/8');assert.equal((await current()).measures[0].events[0].duration,'1/8');
  await page.locator('#undo').click();
  await page.locator('[data-editor-tab="note"]').click();
  await page.locator('#tab-view .has-note').first().click();
  await page.locator('#edit-fret').fill('4');await page.locator('#apply-note').click();
  assert.equal((await current()).measures[0].events[0].notes[0].fret,4);
  await page.locator('#undo').click();assert.equal((await current()).measures[0].events[0].notes[0].fret,3);
  await page.locator('#tab-view .has-note').first().click();await page.keyboard.press('Escape');await page.keyboard.press('Backspace');
  assert.equal((await current()).measures[0].events[0].notes.length,1);
  await page.locator('#undo').click();assert.equal((await current()).measures[0].events[0].notes.length,2);
  await page.locator('.next-insert-measure').first().click();assert.equal((await current()).measures.length,13);
  await page.locator('#undo').click();assert.equal((await current()).measures.length,12);
  await page.locator('#dock-layout-preset').click();assert.equal(await page.locator('.workspace').getAttribute('data-dock-side'),'left');
  await page.locator('#dock-layout-preset').click();assert.equal(await page.locator('.workspace').getAttribute('data-dock-side'),'right');
  await page.keyboard.press('Control+s');await page.waitForFunction(()=>document.querySelector('#save-status').textContent.includes('✓'));
  assert.equal(savedScore.title,fixture.title);assert.equal(savedScore.sources[0].dataUrl,image);
  await page.locator('#layout-mode [data-mode="practice"]').click();
  assert.equal(await page.locator('#practice-reader').isVisible(),true);
  assert.equal(await page.locator('#next-fretboard').isVisible(),true);
  const largeBoard=await page.locator('#next-fretboard').boundingBox();
  await page.locator('#next-fret-size').click();const smallBoard=await page.locator('#next-fretboard').boundingBox();
  assert.ok(largeBoard.height>smallBoard.height+40);
  await page.locator('#next-fret-size').click();
  await page.locator('#practice-view [data-practice-view="tab"]').click();
  assert.equal(await page.locator('.source-panel').isVisible(),false);
  const cards=await page.locator('.measure-card').evaluateAll(elements=>elements.map(e=>{const r=e.getBoundingClientRect();return{x:r.x,y:r.y,h:r.height};}));
  assert.equal(cards[0].y,cards[2].y);assert.ok(cards[2].x>cards[1].x&&cards[1].x>cards[0].x);assert.ok(cards.at(-1).y>cards[0].y+cards[0].h);
  await page.locator('#tab-view .has-note').first().click();
  assert.equal(await page.locator('.next-fret-note:not(.next-fret-releasing)').count(),2);
  assert.equal(await page.locator('.next-upcoming-note,#next-fret-next,#next-fret-guides').count(),0);
  const controlBox=await page.locator('#next-fret-trails').boundingBox();assert.ok(controlBox.width>=70&&controlBox.height>=30);
  const materials=await page.evaluate(()=>({
    plain:getComputedStyle(document.querySelector('.next-string-plain')).stroke,
    wound:getComputedStyle(document.querySelector('.next-string-wound')).stroke,
    metal:getComputedStyle(document.querySelector('.next-fret-metal')).fill,
    label:parseFloat(getComputedStyle(document.querySelector('.next-fret-digit')).fontSize)
  }));
  assert.notEqual(materials.plain,materials.wound);assert.match(materials.metal,/next-fret-nickel/);assert.ok(materials.label>=12);
  assert.ok(await page.locator('.next-fret-contour').count()>0);
  assert.equal(await page.locator('[data-fret-line]').count(),25);
  const neck=await page.evaluate(()=>Object.fromEntries([0,1,12,13,24].map(n=>[n,Number(document.querySelector(`[data-fret-line="${n}"]`).getAttribute('x1'))])));
  assert.ok(Math.abs((neck[12]-neck[0])/(neck[24]-neck[0])-2/3)<1e-7);
  assert.ok(neck[1]-neck[0]>(neck[13]-neck[12])*1.99);
  // Content-aware rows fit more bars now; use a short viewport to exercise
  // manual browsing while playback continues.
  await page.setViewportSize({width:1440,height:650});
  await page.evaluate(()=>{window.nextPlaybackIds=[];document.addEventListener('tablens:playback-view',e=>{const id=e.detail.view.event?.id;if(id&&!window.nextPlaybackIds.includes(id))window.nextPlaybackIds.push(id);});});
  await page.locator('#play').click();
  await page.waitForFunction(()=>document.querySelector('#play').textContent.includes('暂停'));
  await page.waitForFunction(()=>window.nextPlaybackIds.length>=2);
  assert.ok(await page.locator('.playing-note').count()>0);
  await page.locator('#tab-view').hover();await page.mouse.wheel(0,1000);
  await page.waitForFunction(()=>document.querySelector('#tab-view').dataset.followSuspended==='true');
  await page.waitForTimeout(160);const browsed=await page.locator('#tab-view').evaluate(e=>e.scrollTop);
  assert.ok(browsed>100);
  await page.waitForTimeout(750);
  assert.equal(await page.locator('#tab-view').evaluate(e=>e.scrollTop),browsed,'playback must not steal a manually scrolled viewport');
  await page.locator('#next-score-follow').click();assert.equal(await page.locator('#tab-view').getAttribute('data-follow-suspended'),'false');
  assert.ok(await page.locator('#tab-view').evaluate(e=>e.scrollTop)<browsed);
  await page.locator('#play').click();
  const paused=await page.locator('#play-time').textContent();await page.waitForTimeout(450);
  assert.equal(await page.locator('#play-time').textContent(),paused);
  assert.match(await page.locator('#play').textContent(),/继续/);
  await page.locator('#play').click();await page.waitForFunction(()=>document.querySelector('#play').textContent.includes('暂停'));
  await page.locator('#stop').click();
  await page.setViewportSize({width:1440,height:1000});
  // Drive the visual from a real audio plan at controlled times; do not guess
  // motion durations from the browser frame rate or from a target beat alone.
  await page.evaluate(async key=>{
    const {timeline,voicePlan}=await import('/playback.js');
    const probe=JSON.parse(localStorage.getItem(key));
    probe.measures=[{id:'probe-m',number:1,events:[
      {id:'probe-a',kind:'notes',duration:'1/4',notes:[{id:'probe-n1',string:2,fret:5}]},
      {id:'probe-b',kind:'notes',duration:'1/4',notes:[{id:'probe-n2',string:2,fret:9,technique:{type:'slide',ratio:.4,fromNoteId:'probe-n1'}}]},
      {id:'probe-c',kind:'notes',duration:'1/4',notes:[{id:'probe-n3',string:2,fret:12,technique:{type:'hammer',fromNoteId:'probe-n2'}}]},
      {id:'probe-d',kind:'notes',duration:'1/4',notes:[{id:'probe-n4',string:2,fret:9,technique:{type:'pull',fromNoteId:'probe-n3'},bend:{semitones:2,reachRatio:.35,release:false},vibrato:{depth:28,rate:5,delay:.2}}]}
    ]}];
    const data=timeline(probe,60),plan=voicePlan(data,{sustain:'timed'});
    window.nextAnimationAt=(time,state='playing')=>document.dispatchEvent(new CustomEvent('tablens:playback-view',{
      detail:{score:probe,plan,timeline:data,animationTime:time,view:{state,time,event:data.events.find(e=>time>=e.start&&time<e.start+e.duration)}}
    }));
    window.nextAnimationAt(.04,'paused');
    window.nextPulseRadius=document.querySelector('.next-fret-note:not(.next-fret-releasing) .next-fret-dot').getAttribute('r');
    window.nextProbe=probe;
  },scoreKey);
  await page.waitForTimeout(150);
  assert.equal(await page.locator('.next-fret-note:not(.next-fret-releasing) .next-fret-dot').getAttribute('r'),await page.evaluate(()=>window.nextPulseRadius));
  await page.evaluate(()=>window.nextAnimationAt(.65));
  const moving=page.locator('.next-fret-note:not(.next-fret-releasing)[data-gesture="slide"]');
  await moving.evaluate(e=>e.dataset.testIdentity='same-voice');
  const beforeSlide=await moving.getAttribute('transform');
  await page.evaluate(()=>window.nextAnimationAt(.85));
  assert.equal(await moving.getAttribute('data-test-identity'),'same-voice');
  assert.notEqual(await moving.getAttribute('transform'),beforeSlide);
  assert.ok(Math.abs(Number(await moving.getAttribute('data-fret'))-7.5)<.001);
  assert.equal(await moving.getAttribute('data-moving'),'true');
  const slideTrail=page.locator('[data-route-kind="slide"][data-route-in-progress="true"]');
  assert.ok(await slideTrail.count()>0);
  assert.ok(Math.abs(Number(await slideTrail.getAttribute('data-route-to-fret'))-7.5)<.001);
  assert.equal(await page.locator('.next-upcoming-note').count(),0);
  await page.evaluate(()=>window.nextAnimationAt(2.05));
  const hammer=page.locator('.next-fret-note:not(.next-fret-releasing)[data-gesture="hammer"]');
  assert.ok(Number(await hammer.locator('.next-fret-press-ring').getAttribute('opacity'))>0);
  await page.evaluate(()=>window.nextAnimationAt(3.61));
  const bent=page.locator('.next-fret-note:not(.next-fret-releasing)[data-gesture="bend"]');
  assert.equal(await bent.getAttribute('data-fret'),'9');
  assert.doesNotMatch(await page.locator('[data-neck-string="2"]').getAttribute('d'),/Q/,'strings remain straight during a bend');
  const bendAnchor=await bent.evaluate(node=>{
    const point=node.querySelector('.next-fret-origin'),matrix=node.getCTM();
    const at=new DOMPoint(0,Number(point.getAttribute('cy'))).matrixTransform(matrix);
    return {y:at.y,opacity:Number(point.getAttribute('opacity'))};
  });
  assert.ok(bendAnchor.opacity>0,'keep a ghost at the original fretting location');
  const vibratoA=await bent.getAttribute('transform');await page.evaluate(()=>window.nextAnimationAt(3.66));
  assert.notEqual(await bent.getAttribute('transform'),vibratoA);
  const stableAnchor=await bent.evaluate(node=>new DOMPoint(0,Number(node.querySelector('.next-fret-origin').getAttribute('cy'))).matrixTransform(node.getCTM()).y);
  assert.ok(Math.abs(stableAnchor-bendAnchor.y)<.01,'the bend ghost stays fixed while the dot moves');
  await page.evaluate(()=>window.nextAnimationAt(3.66,'paused'));
  const held=await bent.getAttribute('transform');await page.waitForTimeout(100);
  assert.equal(await bent.getAttribute('transform'),held,'paused gestures keep their audio phase');
  assert.ok(await page.locator('.next-trail-segment').count()>0);
  await page.locator('#next-fret-trails').click();assert.equal(await page.locator('.next-trail-segment').count(),0);
  await page.locator('#next-fret-trails').click();assert.ok(await page.locator('.next-trail-segment').count()>0);
  await page.locator('#next-fret-motion').click();assert.equal(await page.locator('#next-fretboard').getAttribute('data-motion'),'false');
  await page.locator('#next-fret-motion').click();
  await page.evaluate(async()=>{
    const {timeline,voicePlan}=await import('/playback.js');
    const plain=structuredClone(window.nextProbe);plain.measures[0].events=plain.measures[0].events.slice(0,2);
    delete plain.measures[0].events[1].notes[0].technique;
    const data=timeline(plain,60),plan=voicePlan(data,{sustain:'natural'});
    document.dispatchEvent(new CustomEvent('tablens:playback-view',{detail:{score:plain,plan,timeline:data,animationTime:1.02,view:{state:'playing',event:data.events[1]}}}));
  });
  const plain=page.locator('.next-fret-note:not(.next-fret-releasing)');
  assert.equal(await plain.count(),1);assert.equal(await plain.getAttribute('data-fret'),'9');
  assert.equal(await plain.getAttribute('data-cue'),'pick');assert.equal(await plain.getAttribute('data-moving'),'false');
  assert.equal(await plain.locator('.next-slide-rail,.next-slide-landing').count(),0);
  assert.ok(await page.locator('[data-route-kind="move"]').count()>0);
  assert.ok(Number(await plain.locator('.next-fret-press-ring').getAttribute('opacity'))>0,'newly picked notes get immediate contact feedback');
  await page.waitForTimeout(100);assert.equal(await page.locator('.next-fret-releasing').count(),0);
  await page.locator('#next-fullscreen').click();await page.waitForFunction(()=>document.body.dataset.nextFullscreen==='true');
  assert.equal(await page.locator('.topbar').isVisible(),false);assert.equal(await page.locator('#play').isVisible(),true);
  await page.locator('#next-fullscreen').click();await page.waitForFunction(()=>!document.fullscreenElement);
  await page.locator('#layout-mode [data-mode="tone"]').click();assert.equal(await page.locator('#electric-amp-panel').isVisible(),true);
  assert.equal(await page.locator('.position-selector').count(),0);
  const clipping=await page.locator('.measure-card').first().evaluate(card=>{
    const wrap=card.querySelector('.tab-scroll').getBoundingClientRect(),svg=card.querySelector('svg').getBoundingClientRect();
    const lines=[...card.querySelectorAll('.string-line')].map(n=>n.getBoundingClientRect());
    return {wrap:{top:wrap.top,bottom:wrap.bottom},svg:{top:svg.top,bottom:svg.bottom},last:lines.at(-1).bottom};
  });
  assert.ok(clipping.last<=clipping.wrap.bottom+1,'the sixth string must stay visible in tone mode');
  assert.ok(clipping.svg.bottom<=clipping.wrap.bottom+1,'rhythm must fit with all six strings');
  await page.locator('#layout-mode [data-mode="review"]').click();
  await page.locator('#next-rail button').first().click();assert.equal(await page.locator('#files-sidebar').isVisible(),true);
  await page.locator('#files-close').click();
  await page.evaluate(()=>window.TabLensTheme.setTheme('dark'));
  assert.equal(await page.evaluate(()=>localStorage.getItem('tablens.next.theme.v1')),'dark');
  const before=await page.locator('main').boundingBox();
  await page.locator('#settings-open').click();const during=await page.locator('main').boundingBox();
  assert.equal(during.width,before.width);assert.equal(await page.locator('#settings-close').isVisible(),true);
  await page.locator('#settings-close').click();
  for(const[key,value]of Object.entries(legacyState))assert.equal(await page.evaluate(k=>localStorage.getItem(k),key),value,`legacy state preserved: ${key}`);
  await page.reload();await page.waitForFunction(()=>document.querySelector('#score-title').value==='新版工作台测试');
  assert.equal(await page.locator('html').getAttribute('data-theme'),'dark');
  await page.setViewportSize({width:1280,height:800});
  await page.locator('#layout-mode [data-mode="compose"]').click();
  assert.equal(await page.locator('.editor-panel').isVisible(),true);assert.equal(await page.locator('#play').isVisible(),true);
  const legacy=await context.newPage();legacy.on('pageerror',e=>errors.push(e.message));
  await legacy.goto(base);await legacy.waitForFunction(()=>document.querySelector('#score-title').value==='旧版未保存草稿');
  assert.equal(await legacy.locator('#next-rail').count(),0);
  assert.equal(await legacy.locator('html').getAttribute('data-theme'),'dark');
  await legacy.locator('#open-library').click();await legacy.locator('[data-library-id]').first().click();
  await legacy.waitForFunction(()=>document.querySelector('#score-title').value==='新版工作台测试');
  assert.equal(await legacy.locator('.has-note').count(),60);
  const databases=await page.evaluate(()=>indexedDB.databases());
  assert.ok(databases.some(d=>d.name==='tablens-next-drafts')&&databases.some(d=>d.name==='tablens-drafts'));
  assert.deepEqual(errors,[]);
  console.log('PASS: next and legacy isolation, shared files, edit/delete/undo/save/reload, dock layout, compact TAB, image reader, fretboard, playback/pause/resume, fullscreen, themes and dialogs.');
}finally{await browser.close();}
