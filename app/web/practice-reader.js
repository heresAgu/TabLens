import {uiKey} from './ui-context.js';
// A screen-only, continuous original-score reader. Never edits score data.
const KEY = uiKey('tablens.practiceReader.v1');
const NS = 'http://www.w3.org/2000/svg';
const clamp = (n,lo,hi) => Math.max(lo,Math.min(hi,n));
const make = (tag,cls,text) => {
  const node=document.createElement(tag);if(cls)node.className=cls;
  if(text!==undefined)node.textContent=text;return node;
};
const svgNode = (tag,attributes) => {
  const node=document.createElementNS(NS,tag);
  for(const [key,value] of Object.entries(attributes))node.setAttribute(key,value);
  return node;
};

export function setupPracticeReader({root,onSelect,onPlay,onError}) {
  let saved={};try{saved=JSON.parse(localStorage.getItem(KEY))??{};}catch{}
  let zoom=clamp(Number.isFinite(saved.zoom)?saved.zoom:1,.5,3);
  let following=saved.following!==false, suspended=false, active=false;
  let currentScore=null, signature='', sources=[], currentRow=null, ownsFullscreen=false;
  const rowsByMeasure=new Map(), buttonsByMeasure=new Map();
  const panel=make('section','practice-reader panel');panel.id='practice-reader';panel.hidden=true;
  panel.setAttribute('aria-label','连续原图看谱');
  const toolbar=make('div','reader-toolbar');
  const title=make('h2','reader-title');
  const position=make('span','reader-position');position.id='reader-position';
  const controls=make('div','reader-controls');
  const button=(id,label,tip,action)=>{
    const node=make('button','small',label);node.id=id;node.type='button';
    node.setAttribute('aria-label',tip);node.dataset.tip=tip;
    node.addEventListener('click',action);controls.append(node);return node;
  };
  button('reader-zoom-out','−','缩小谱图',()=>setZoom(zoom/1.15));
  const level=make('output','reader-zoom-level');level.id='reader-zoom-level';controls.append(level);
  button('reader-zoom-in','＋','放大谱图',()=>setZoom(zoom*1.15));
  button('reader-fit','适宽','按可用宽度显示谱图',()=>setZoom(1));
  const follow=button('reader-follow','跟随播放','跟随当前播放谱行；手动翻谱后点击这里恢复',()=>{
    if(suspended){following=true;suspended=false;}else following=!following;
    updateControls();persist();if(following)reveal(currentRow,true);
  });
  const fullscreen=button('reader-fullscreen','⛶ 全屏','全屏看谱 / 退出全屏（Esc）',()=>toggleFullscreen());
  toolbar.append(title,position,controls);
  const viewport=make('div','reader-viewport');viewport.id='reader-viewport';viewport.tabIndex=0;
  viewport.setAttribute('aria-label','谱图；滚轮翻谱，Alt加滚轮缩放，空格播放或暂停');
  const strip=make('div','reader-strip');strip.id='reader-strip';viewport.append(strip);
  const empty=make('p','reader-empty');empty.hidden=true;
  panel.append(toolbar,viewport,empty);root.append(panel);
  const persist=()=>{try{localStorage.setItem(KEY,JSON.stringify({zoom,following}));}catch{}};
  const updateControls=()=>{
    level.textContent=Math.round(zoom*100)+'%';
    follow.textContent=suspended?'恢复跟随':'跟随播放';
    follow.setAttribute('aria-pressed',String(following&&!suspended));
    fullscreen.textContent=ownsFullscreen?'⛶ 退出全屏':'⛶ 全屏';
    fullscreen.setAttribute('aria-pressed',String(ownsFullscreen));
  };
  function resizeStrip(){strip.style.width=Math.max(1,viewport.clientWidth-24)*zoom+'px';}
  function setZoom(value,anchor=null) {
    const before=zoom;zoom=clamp(value,.5,3);
    const box=viewport.getBoundingClientRect();
    const x=anchor?anchor.x-box.left:viewport.clientWidth/2;
    const y=anchor?anchor.y-box.top:viewport.clientHeight/2;
    const ratio=zoom/before,top=(viewport.scrollTop+y)*ratio-y,left=(viewport.scrollLeft+x)*ratio-x;
    resizeStrip();viewport.scrollTop=top;viewport.scrollLeft=left;
    updateControls();persist();
  }
  function suspend() {
    if(following&&!suspended){suspended=true;updateControls();}
  }
  function reveal(row,force=false) {
    if(!row||!active||!following||suspended)return;
    const bounds=row.getBoundingClientRect(),box=viewport.getBoundingClientRect();
    const comfortablyVisible=bounds.top>=box.top+6 && bounds.bottom<=box.bottom-12;
    if(force||!comfortablyVisible){
      viewport.scrollTo({top:Math.max(0,viewport.scrollTop+bounds.top-box.top-16),behavior:'instant'});
    }
  }
  async function toggleFullscreen() {
    try{
      if(ownsFullscreen){await document.exitFullscreen();return;}
      if(!document.documentElement.requestFullscreen)throw new Error('当前浏览器不支持全屏，可使用 F11。');
      await document.documentElement.requestFullscreen();
      ownsFullscreen=true;syncFullscreen();
    }catch(error){onError?.('无法进入全屏：'+error.message);}
  }
  function syncFullscreen(){
    ownsFullscreen=ownsFullscreen&&!!document.fullscreenElement;
    document.body.dataset.readerFullscreen=String(ownsFullscreen);
    updateControls();requestAnimationFrame(()=>{resizeStrip();reveal(currentRow,true);});
  }
  document.addEventListener('fullscreenchange',syncFullscreen);
  viewport.addEventListener('wheel',event=>{
    if(event.ctrlKey||event.metaKey)return; // Keep browser zoom available.
    if(event.altKey){
      event.preventDefault();setZoom(zoom*Math.exp(-event.deltaY*.002),{x:event.clientX,y:event.clientY});
    }else suspend();
  },{passive:false});
  // Scrollbar interaction does not emit wheel events.
  viewport.addEventListener('pointerdown',event=>{
    const box=viewport.getBoundingClientRect();
    if(event.clientX>=box.left+viewport.clientWidth||event.clientY>=box.top+viewport.clientHeight)suspend();
  });
  // Drag to pan enlarged images; a click without a drag still selects a measure.
  let dragged=false;
  viewport.addEventListener('pointerdown',event=>{
    if(event.button!==0||event.target.closest('button')?.classList.contains('reader-placeholder'))return;
    const x=event.clientX,y=event.clientY,left=viewport.scrollLeft,top=viewport.scrollTop;
    dragged=false;
    const move=next=>{
      if(next.pointerId!==event.pointerId||Math.hypot(next.clientX-x,next.clientY-y)<5)return;
      dragged=true;suspend();
      viewport.scrollLeft=left+x-next.clientX;viewport.scrollTop=top+y-next.clientY;
    };
    const finish=()=>{
      window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',finish);
      window.removeEventListener('pointercancel',finish);
      if(dragged)setTimeout(()=>{dragged=false;},0);
    };
    window.addEventListener('pointermove',move);window.addEventListener('pointerup',finish);
    window.addEventListener('pointercancel',finish);
  });
  viewport.addEventListener('click',event=>{
    if(dragged){event.preventDefault();event.stopImmediatePropagation();}
  },true);
  document.addEventListener('keydown',event=>{
    if(!active||event.ctrlKey||event.metaKey||event.altKey||event.repeat||
       event.target.closest('input,select,textarea,button,[contenteditable="true"]')||
       document.querySelector('dialog[open]'))return;
    if(event.code==='Space'){event.preventDefault();onPlay?.();}
    else if(event.key.toLowerCase()==='f'){event.preventDefault();toggleFullscreen();}
    else if(['PageDown','PageUp','ArrowDown','ArrowUp','Home','End'].includes(event.key))suspend();
  });

  function rebuild(score,rows) {
    strip.replaceChildren();rowsByMeasure.clear();buttonsByMeasure.clear();
    const pages=new Map(score.sources.map(page=>[page.id,page]));
    const maxWidths=new Map();
    for(const row of rows)maxWidths.set(row.pageId,Math.max(maxWidths.get(row.pageId)??0,row.box[2]-row.box[0]));
    const rowFor=new Map(rows.flatMap(row=>row.measureIds.map(id=>[id,row])));
    const seen=new Set();
    for(const measure of score.measures){
      const row=rowFor.get(measure.id);
      if(row&&seen.has(row.key))continue;
      if(row)seen.add(row.key);
      const page=pages.get(row?.pageId);
      const image=page&&(page.dataUrl||page.url);
      const entry=make('div','reader-row');entry.dataset.rowKey=row?.key??measure.id;
      const label=make('span','reader-row-label',row?
        (row.start===row.end?String(row.start):row.start+'–'+row.end):String(measure.number));
      label.setAttribute('aria-hidden','true');entry.append(label);
      if(!row||!image){
        const placeholder=make('button','reader-placeholder','第 '+measure.number+' 小节暂无原图，可切换 TAB 查看');
        placeholder.type='button';placeholder.addEventListener('click',()=>onSelect(measure));
        entry.append(placeholder);strip.append(entry);rowsByMeasure.set(measure.id,entry);continue;
      }
      const [x1,y1,x2,y2]=row.box;
      const left=Math.max(0,x1-2),top=Math.max(0,y1-4);
      const width=Math.min(page.width,x2+2)-left,height=Math.min(page.height,y2+4)-top;
      entry.style.width=((width/(maxWidths.get(row.pageId)+4))*100)+'%';
      const frame=make('div','reader-image-frame');
      const svg=svgNode('svg',{viewBox:[left,top,width,height].join(' '),'aria-hidden':'true'});
      svg.append(svgNode('image',{href:image,x:0,y:0,width:page.width,height:page.height}));
      frame.append(svg);
      const measures=row.measureIds.map(id=>score.measures.find(m=>m.id===id));
      for(const [i,m] of measures.entries()){
        const measureBox=m.source?.box??null;
        // Older OCR files may have note-only source boxes. Divide only the
        // click regions in that case; the image remains the original full row.
        const start=measureBox?.[0]??(x1+(x2-x1)*i/measures.length);
        const end=measureBox?.[2]??(x1+(x2-x1)*(i+1)/measures.length);
        const previous=measures[i-1]?.source?.box,next=measures[i+1]?.source?.box;
        const hitLeft=previous?Math.max(start,(previous[2]+start)/2):start;
        const hitRight=next?Math.min(end,(end+next[0])/2):end;
        const hit=make('button','reader-measure');hit.type='button';
        hit.dataset.measureId=m.id;hit.dataset.measureNumber=m.number;
        hit.setAttribute('aria-label','选择第 '+m.number+' 小节');
        hit.style.left=((hitLeft-left)/width*100)+'%';
        hit.style.width=((hitRight-hitLeft)/width*100)+'%';
        hit.addEventListener('click',()=>{if(!dragged)onSelect(m);});
        frame.append(hit);buttonsByMeasure.set(m.id,hit);rowsByMeasure.set(m.id,entry);
      }
      entry.append(frame);strip.append(entry);
    }
    resizeStrip();
  }
  function update({score,rows,measure,enabled}) {
    active=enabled;panel.hidden=!active;document.body.dataset.readerActive=String(active);
    if(!active){
      if(ownsFullscreen)document.exitFullscreen().catch(()=>{});
      return;
    }
    title.textContent=score.title;
    const fresh=JSON.stringify([score.measures.map(m=>m.id),rows]),imageChanged=sources.length!==score.sources.length||
      sources.some((source,index)=>source!==(score.sources[index].dataUrl||score.sources[index].url));
    const changed=currentScore!==score.id;
    if(changed||fresh!==signature||imageChanged){
      currentScore=score.id;signature=fresh;sources=score.sources.map(s=>s.dataUrl||s.url);
      rebuild(score,rows);currentRow=null;if(changed){suspended=false;viewport.scrollTop=0;viewport.scrollLeft=0;}
    }
    for(const [id,button] of buttonsByMeasure){
      const selected=id===measure?.id;
      button.classList.toggle('reader-current',selected);
      if(selected)button.setAttribute('aria-current','true');else button.removeAttribute('aria-current');
    }
    position.textContent='第 '+(measure?.number??1)+' / '+score.measures.length+' 小节';
    const next=rowsByMeasure.get(measure?.id);
    if(next!==currentRow){currentRow=next;requestAnimationFrame(()=>reveal(next));}
    updateControls();
  }
  new ResizeObserver(()=>{if(active)resizeStrip();}).observe(viewport);
  updateControls();
  return {update};
}
