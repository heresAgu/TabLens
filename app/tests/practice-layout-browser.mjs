// All images and scores are generated. No private files or live library writes.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {join} from 'node:path';
const base=(process.env.TABLENS_TEST_URL||'http://127.0.0.1:8765').replace(/\/$/,'');
const browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
const context=await browser.newContext({viewport:{width:1440,height:1000}});
await context.route('**/api/samples',r=>r.fulfill({contentType:'application/json',body:'[]'}));
await context.route('**/api/library**',r=>r.fulfill({contentType:'application/json',body:'{"directory":"TEST","records":[]}'}));
const page=await context.newPage();
const errors=[];page.on('pageerror',e=>errors.push(e.message));
const bend=()=>({semitones:2,reachRatio:.25,release:true});
function measure(id,type){
  const count=type==='dense'?6:type==='oversized'?32:type==='sparse'?1:4;
  return {id,number:0,events:Array.from({length:count},(_,i)=>({id:`${id}-e${i}`,kind:type==='sparse'?'rest':'notes',
    duration:type==='sparse'?'1':type==='oversized'?'1/32':type==='dense'?['3/16','3/16','1/8'][i%3]:'1/4',
    notes:type==='sparse'?[]:type==='dense'?[{id:`${id}-n${i}`,string:1,fret:15},{id:`${id}-b${i}`,string:2,fret:18,bend:bend()}]:
      [{id:`${id}-n${i}`,string:2,fret:[12,15,17,18][i%4],...(type==='oversized'&&i%3===0?{bend:bend()}:{})}]}))};
}
const measures=[measure('dense','dense'),measure('tied','simple'),measure('short','simple'),measure('rest','sparse'),measure('long','oversized'),
  ...Array.from({length:18},(_,i)=>measure(`m${i}`,i%4===0?'dense':'simple'))];
const tied=measures[1].events;
tied[1].notes[0].fret=12;tied[1].notes[0].tieFromNoteId=tied[0].notes[0].id;
tied[1].notes[0].vibrato={depth:28,rate:5,delay:.2};
tied[2].notes[0].graceBefore={id:'grace',string:2,fret:15,articulation:'slide',leadBeats:.08};
tied[3].notes[0].bend={points:[{at:0,semitones:2},{at:1,semitones:2}]};
measures.forEach((m,i)=>m.number=i+1);
try{
  await page.goto(base+'/next/index.html');await page.waitForFunction(()=>document.querySelector('#score-title').value==='未命名乐谱');
  const dataUrl=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=320;c.height=100;const x=c.getContext('2d');x.fillStyle='white';x.fillRect(0,0,320,100);return c.toDataURL();});
  const fixture={schema:'tablens.score',version:1,id:'flow-test',title:'复杂小节排版测试',tempo:100,timeSignature:[4,4],capo:0,instrument:'synth',
    tuningMidi:[64,59,55,50,45,40],sources:[{id:'page',name:'generated.png',width:320,height:100,dataUrl}],
    measures:measures.map(m=>({...m,source:{pageId:'page',box:[0,0,320,100]}}))};
  await page.locator('#file-input').setInputFiles({name:'layout.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(fixture))});
  await page.waitForFunction(()=>document.querySelector('#score-title').value==='复杂小节排版测试',{},{timeout:5000}).catch(async error=>{
    console.log({notice:await page.locator('#toast').textContent(),errors});throw error;
  });
  const original=await page.evaluate(()=>JSON.stringify(JSON.parse(localStorage.getItem('tablens.next.workspace.v1')).measures));
  await page.locator('#layout-mode [data-mode="practice"]').click();await page.locator('#practice-view [data-practice-view="tab"]').click();
  async function settled(){
    // Fullscreen changes the native state before fullscreenchange updates the
    // shell. Let that event and its ResizeObserver reflow complete first.
    await page.waitForFunction(()=>(document.body.dataset.nextFullscreen==='true')===!!document.fullscreenElement);
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    await page.waitForFunction(()=>{
      const container=document.querySelector('#tab-view'),s=getComputedStyle(container);
      return Number(container.dataset.practiceWidth)===Math.floor(container.clientWidth-parseFloat(s.paddingLeft)-parseFloat(s.paddingRight));
    },{},{timeout:5000}).catch(async error=>{
      console.log(await page.evaluate(()=>{const n=document.querySelector('#tab-view'),s=getComputedStyle(n);return {layout:document.body.dataset.layout,view:document.body.dataset.practiceView,data:n.dataset.practiceWidth,width:n.clientWidth,padding:[s.paddingLeft,s.paddingRight],cards:n.children.length};}));
      console.log(errors);throw error;
    });
  }
  async function check(){
    await settled();
    const problems=await page.evaluate(()=>{
      const issues=[],container=document.querySelector('#tab-view'),outer=container.getBoundingClientRect(),rows=new Map();
      for(const card of container.querySelectorAll('.measure-card')){
        const rect=card.getBoundingClientRect(),wrap=card.querySelector('.tab-scroll'),svg=card.querySelector('.tab-staff'),row=card.dataset.practiceRow;
        if(rect.left<outer.left-1||rect.right>outer.right+1)issues.push(card.dataset.measure+': outside viewport');
        if(wrap.scrollWidth>wrap.clientWidth+1||wrap.scrollLeft!==0)issues.push(card.dataset.measure+': horizontal clipping');
        const staffY=svg.querySelector('.string-line').getBoundingClientRect().y;
        if(rows.has(row)&&Math.abs(rows.get(row)-staffY)>1)issues.push(card.dataset.measure+': staff alignment');else rows.set(row,staffY);
        const texts=[...svg.querySelectorAll('.fret-number,.bend-marker,.grace-number,.technique-marker')];
        for(const text of texts){const box=text.getBBox();if(box.x<-.5||box.x+box.width>svg.viewBox.baseVal.width+.5||box.y<-.5||box.y+box.height>svg.viewBox.baseVal.height+.5)issues.push(card.dataset.measure+': clipped '+text.textContent);}
        const numbers=[...svg.querySelectorAll('.fret-number')].map(n=>n.getBBox());
        for(let i=0;i<numbers.length;i++)for(let j=i+1;j<numbers.length;j++){
          const a=numbers[i],b=numbers[j];if(Math.abs(a.y-b.y)<2&&a.x<b.x+b.width&&b.x<a.x+a.width)issues.push(card.dataset.measure+': overlapping frets');
        }
        for(const bend of svg.querySelectorAll('.bend-marker'))if(bend.getBBox().y+bend.getBBox().height>Number(svg.querySelector('.string-line').getAttribute('y1'))-2)issues.push(card.dataset.measure+': bend overlaps strings');
      }
      return issues;
    });
    assert.deepEqual(problems,[]);
  }
  await check();
  assert.ok((await page.locator('[data-measure="dense"]').boundingBox()).width>(await page.locator('[data-measure="rest"]').boundingBox()).width*2);
  const shot=async name=>{if(process.env.TABLENS_SCREENSHOTS){await page.waitForTimeout(150);await page.screenshot({path:join(process.env.TABLENS_SCREENSHOTS,name+'.png')});}};
  await shot('practice-flow-compact');
  await page.locator('#next-rhythm-style').click();assert.equal(await page.locator('.compact-rhythm').count(),0);await check();await shot('practice-flow-standard');
  for(const [width,height]of [[2560,1440],[1100,800],[800,800],[1440,1000]]){
    await page.setViewportSize({width,height});await check();
  }
  await page.locator('#next-library-toggle').click();await check();await page.locator('#files-close').click();await check();
  await page.locator('#next-fullscreen').click();await page.waitForFunction(()=>document.fullscreenElement);await check();
  await page.locator('#next-fullscreen').click();await page.waitForFunction(()=>!document.fullscreenElement);await check();
  assert.equal(await page.evaluate(()=>JSON.stringify(JSON.parse(localStorage.getItem('tablens.next.workspace.v1')).measures)),original,'layout must not rewrite music data');
  await page.locator('[data-rhythm="dense-e0"]').click();await page.locator('.rhythm-menu [data-duration="1/8"]').click();
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('tablens.next.workspace.v1')).measures[0].events[0].duration),'1/8');
  await page.evaluate(()=>window.TabLensTheme.setTheme('dark'));await check();await shot('practice-flow-dark');
  assert.deepEqual(errors,[]);console.log('PASS: variable measure widths, whole-measure wrapping, no clipped frets/marks or horizontal scroll, aligned staffs, standard/compact rhythm, responsive/sidebar/fullscreen reflow and editable unchanged score data.');
}finally{await browser.close();}
