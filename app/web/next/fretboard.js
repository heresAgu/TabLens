import {uiKey,uiEdition} from '../ui-context.js';
import {fretPosition,fingerPosition,fretboardFrame,contactFeedback,fretboardTrail,fretboardEchoes} from './fretboard-model.js';
const NS='http://www.w3.org/2000/svg';
const element=(name,attrs={},text)=>{
  const node=document.createElementNS(NS,name);
  for(const [key,value]of Object.entries(attrs))node.setAttribute(key,value);
  if(text!==undefined)node.textContent=text;return node;
};
export function setupFretboard(parent){
  const studio=uiEdition==='studio';
  const panel=document.createElement('section');panel.id='next-fretboard';panel.hidden=true;
  panel.setAttribute('aria-label','吉他指板：完整24品');
  const header=document.createElement('div');header.className='next-fret-head';
  const name=document.createElement('strong');name.textContent='指板';
  const position=document.createElement('span');position.id='next-fret-position';
  const tuning=document.createElement('span');tuning.id='next-fret-tuning';
  const actions=document.createElement('div');actions.className='next-fret-actions';
  const motion=document.createElement('button');motion.type='button';motion.textContent='动态效果';
  motion.id='next-fret-motion';
  motion.dataset.tip='短促按下反馈；滑弦连贯移动，换品落点按拍点亮，推弦保留原位虚影';
  const trails=document.createElement('button');trails.id='next-fret-trails';trails.type='button';trails.textContent='演奏轨迹';
  trails.dataset.tip=studio?'短残影随移动渐隐；实线为滑弦，虚线为换位，不提前显示未弹位置':'显示刚弹过的最近三段轨迹；实线为滑弦，虚线为换位，均不提前显示未弹位置';
  const size=document.createElement('button');size.id='next-fret-size';size.type='button';
  size.dataset.tip='切换宽敞指板与紧凑指板';
  actions.append(trails,size,motion);header.append(name,position,tuning,actions);
  const svg=element('svg',{role:'img','aria-label':'六根弦、真实品距、0至24品'});
  const base=element('g',{'class':'next-fret-base'}),strings=element('g'),routes=element('g',{'class':'next-fret-routes','aria-hidden':'true'}),echoes=element('g',{'class':'next-fret-echoes','aria-hidden':'true'}),markers=element('g');
  const defs=element('defs'),arrow=element('marker',{id:'next-route-arrow',viewBox:'0 0 6 6',refX:5,refY:3,markerWidth:4,markerHeight:4,orient:'auto'});
  arrow.append(element('path',{d:'M0 0 L6 3 L0 6 Z',class:'next-route-arrow'}));defs.append(arrow);
  const gradient=(id,stops,horizontal=false)=>{
    const g=element('linearGradient',{id,x1:0,y1:0,x2:horizontal?1:0,y2:horizontal?0:1});
    for(const[offset,color]of stops)g.append(element('stop',{offset,'stop-color':color}));defs.append(g);
  };
  gradient('next-neck-wood',[[0,'#454340'],[.24,'#35322f'],[.52,'#3e3a34'],[.83,'#302e2b'],[1,'#242527']]);
  gradient('next-fret-nickel',[[0,'#52575e'],[.24,'#8e969e'],[.5,'#c9ccd0'],[.72,'#939ba2'],[1,'#515961']],true);
  gradient('next-nut-ivory',[[0,'#c8b891'],[.48,'#f3ead0'],[1,'#b8a983']],true);
  gradient('next-inlay-pearl',[[0,'#d1c8b5'],[.42,'#f9f2df'],[1,'#a3aaa4']]);
  gradient('next-target-teal',[[0,'#78c9ad'],[.35,'#3d9a7c'],[1,'#21644f']]);
  const grain=element('pattern',{id:'next-wood-grain',patternUnits:'userSpaceOnUse',width:340,height:38});
  grain.append(element('path',{d:'M-10 7 C80 -1 150 18 350 5 M-10 18 C80 6 165 29 350 15 M-10 29 C120 19 230 40 350 27',class:'next-wood-grain'}));defs.append(grain);
  svg.append(defs,base,strings,routes,echoes,markers);panel.append(header,svg);parent.append(panel);
  let score=null,selection=null,detail=null,width=0,baseSignature='',enabled=true,expanded=true,showTrails=true;
  const live=new Map();let echoSince=Infinity;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  try{enabled=localStorage.getItem(uiKey('tablens.fretboardMotion.v1'))!=='false';}catch{}
  try{expanded=localStorage.getItem(uiKey('tablens.fretboardExpanded.v1'))!=='false';showTrails=localStorage.getItem(uiKey('tablens.fretboardTrails.v1'))!=='false';}catch{}
  function updateControls(){
    trails.setAttribute('aria-pressed',String(showTrails));panel.dataset.expanded=String(expanded);size.textContent=expanded?'收起指板':'放大指板';
  }
  trails.addEventListener('click',()=>{showTrails=!showTrails;echoSince=detail?.animationTime??Infinity;try{localStorage.setItem(uiKey('tablens.fretboardTrails.v1'),String(showTrails));}catch{}updateControls();paint();});
  size.addEventListener('click',()=>{expanded=!expanded;try{localStorage.setItem(uiKey('tablens.fretboardExpanded.v1'),String(expanded));}catch{}updateControls();paint();});
  const animate=()=>enabled&&!reduced.matches;
  function updateMotion(){
    echoSince=detail?.animationTime??Infinity;
    motion.setAttribute('aria-pressed',String(enabled));panel.dataset.motion=String(animate());
    if(!animate()){
      for(const[key,entry]of live){entry.node.getAnimations().forEach(a=>a.cancel());if(entry.fade){entry.node.remove();live.delete(key);}}
    }
  }
  motion.addEventListener('click',()=>{enabled=!enabled;try{localStorage.setItem(uiKey('tablens.fretboardMotion.v1'),String(enabled));}catch{}updateMotion();paint();});
  reduced.addEventListener('change',()=>{updateMotion();paint();});
  const left=42,right=()=>width-16;
  let top=40,gap=26;
  const fretX=fret=>left+(right()-left)*fretPosition(fret);
  const noteX=note=>note.open?(score.capo?fretX(score.capo):left-14):left+(right()-left)*fingerPosition(note.fret+(score.capo??0));
  function drawBase(){
    const fresh=Math.max(320,svg.clientWidth),key=fresh+':'+score.capo+':'+score.tuningMidi+':'+expanded;
    if(key===baseSignature)return;
    width=fresh;baseSignature=key;top=expanded?40:studio?30:28;gap=expanded?26:studio?20:13;
    svg.setAttribute('viewBox',`0 0 ${width} ${expanded?198:studio?146:112}`);
    base.replaceChildren();strings.replaceChildren();
    base.append(element('rect',{x:left-4,y:top-9,width:right()-left+8,height:5*gap+18,rx:3,'class':'next-neck'}));
    base.append(element('rect',{x:left-4,y:top-9,width:right()-left+8,height:5*gap+18,rx:3,fill:'url(#next-wood-grain)','pointer-events':'none'}));
    for(const y of [top-9,top+5*gap+7])base.append(element('rect',{x:left-4,y,width:right()-left+8,height:2,class:'next-neck-binding'}));
    for(let fret=0;fret<=24;fret++){
      const x=fretX(fret);
      base.append(element('line',{x1:x,y1:top-9,x2:x,y2:top+5*gap+9,'class':fret?'next-fret-wire':'next-nut','data-fret-line':fret}));
      base.append(element('rect',{x:x-(fret?2.1:3.4),y:top-9,width:fret?4.2:6.8,height:5*gap+18,rx:fret?1.2:1,
        class:fret?'next-fret-metal':'next-nut-surface'}));
      if(fret)base.append(element('text',{x:left+(right()-left)*fingerPosition(fret),y:expanded?16:12,'text-anchor':'middle','class':'next-fret-label','data-neck-fret':fret},String(fret)));
    }
    for(const fret of [3,5,7,9,12,15,17,19,21,24]){
      const x=left+(right()-left)*fingerPosition(fret);
      for(const y of fret%12===0?[top+1.5*gap,top+3.5*gap]:[top+2.5*gap])base.append(element('circle',{cx:x,cy:y,r:expanded?4:3,'class':'next-fret-inlay'}));
    }
    if(score.capo>0)base.append(element('line',{x1:fretX(score.capo),x2:fretX(score.capo),y1:top-10,y2:top+5*gap+10,'class':'next-capo'}));
    for(let string=1;string<=6;string++){
      const y=top+(string-1)*gap;
      const d=`M ${left} ${y} L ${right()} ${y}`,thickness=string<=3?.7+string*.25:1.5+(string-4)*.5;
      strings.append(element('path',{d,class:'next-string-shadow','stroke-width':thickness+1.8,fill:'none'}));
      strings.append(element('path',{d,class:'next-neck-string '+(string>=4?'next-string-wound':'next-string-plain'),
        'data-neck-string':string,'stroke-width':thickness,fill:'none'}));
      strings.append(element('path',{d:`M ${left} ${y-.3} L ${right()} ${y-.3}`,class:'next-string-glint','stroke-width':.38,fill:'none'}));
      if(string>=4)strings.append(element('path',{d,class:'next-string-wrap','stroke-width':thickness,fill:'none'}));
      const midi=score.tuningMidi?.[string-1]??[64,59,55,50,45,40][string-1];
      base.append(element('text',{x:10,y:y+4,'class':'next-string-label','data-string-label':string},['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'][midi%12]));
    }
  }
  function clear(){for(const entry of live.values()){entry.fade?.cancel();entry.node.remove();}live.clear();routes.replaceChildren();echoes.replaceChildren();echoSince=Infinity;}
  function drawEchoes(frame){
    echoes.replaceChildren();
    if(!studio||!showTrails||!animate())return;
    const radius=expanded?10.3:8.7;
    for(const echo of fretboardEchoes(score,{...detail,echoSince},frame)){
      if(echo.fret+(score.capo??0)<0||echo.fret+(score.capo??0)>24)continue;
      const x=noteX({...echo,open:echo.fret===0});
      const offset=Math.max(-.8,Math.min(!expanded?4:7.3,echo.bend*3));
      const y=top+(echo.string-1+(echo.lift??0))*gap+offset;
      echoes.append(element('circle',{cx:x.toFixed(3),cy:y.toFixed(3),r:(radius*echo.scale).toFixed(3),
        opacity:echo.opacity.toFixed(3),class:'next-fret-echo','data-echo-kind':echo.kind,'data-echo-time':echo.at.toFixed(6)}));
    }
  }
  function drawTrails(frame){
    routes.replaceChildren();
    if(!showTrails)return;
    const point=note=>({x:noteX({...note,open:note.fret===0}),y:top+(note.string-1)*gap});
    const visible=n=>n.fret+(score.capo??0)>=0&&n.fret+(score.capo??0)<=24;
    for(const edge of fretboardTrail(score,detail,frame)){
      if(!visible(edge.from)||!visible(edge.to))continue;
      const a=point(edge.from),b=point(edge.to),dx=b.x-a.x;
      const d=edge.kind==='slide'?'M'+a.x+' '+a.y+' L'+b.x+' '+b.y:
        a.y===b.y?'M'+a.x+' '+a.y+' Q'+((a.x+b.x)/2)+' '+(a.y-(expanded?17:9))+' '+b.x+' '+b.y:
        'M'+a.x+' '+a.y+' C'+(a.x+(Math.abs(dx)<12?20:dx*.4))+' '+a.y+' '+(b.x-(Math.abs(dx)<12?-20:dx*.4))+' '+b.y+' '+b.x+' '+b.y;
      const segment=element('g',{class:'next-trail-segment',opacity:edge.opacity,'data-route-kind':edge.kind,
        'data-route-in-progress':String(edge.inProgress),'data-route-to-fret':edge.to.fret});
      segment.append(element('path',{d,class:'next-trail-outline'}));
      segment.append(element('path',{d,class:'next-route-path next-route-'+edge.kind,'marker-end':'url(#next-route-arrow)'}));
      routes.append(segment);
    }
  }
  function paint(){
    if(panel.hidden||!score)return;
    drawBase();
    const frame=fretboardFrame(score,detail,selection).map(note=>!animate()&&note.gesture==='slide'
      ?{...note,fret:note.gestureAge<0?note.fromFret:note.toFret}:note),seen=new Set();
    drawTrails(frame);
    drawEchoes(frame);
    const playing=['playing','paused'].includes(detail?.view?.state);
    const fullPosition=frame.length?frame.map(n=>`${n.string}弦 · ${n.gesture==='slide'&&n.gestureAge<0?'滑弦中':Math.round(n.fret)+'品'}`).join('   '):playing?'休止 / 等待下一音':'选择音符查看位置';
    position.textContent=studio&&frame.length>1?
      (frame.every(n=>Math.round(n.fret)===Math.round(frame[0].fret))?`${Math.round(frame[0].fret)}品 · `:'')+`${frame.length}弦同时弹`:fullPosition;
    if(studio)position.dataset.tip=fullPosition;
    tuning.textContent='0–24品'+(score.capo?' · Capo '+score.capo+'，音符为相对品位':' · 标准品距');
    for(const note of frame){
      const physical=note.fret+(score.capo??0);
      if(physical<0||physical>24){tuning.textContent+=' · 有音符超出24品';continue;}
      seen.add(note.key);
      let entry=live.get(note.key);
      if(!entry){
        // Drop an older fading target on the same string. Fast passages should
        // never accumulate a trail of unrelated fretting instructions.
        for(const[key,old]of live)if(old.fade&&old.string===note.string){old.fade.cancel();old.node.remove();live.delete(key);}
        const node=element('g',{'class':'next-fret-note'});
        const cell=element('rect',{'class':'next-fret-cell',rx:2});
        const origin=element('circle',{'class':'next-fret-origin',r:6.8});
        const link=element('line',{'class':'next-fret-bend-link',x1:0,x2:0});
        const ring=element('circle',{r:9,'class':'next-fret-press-ring'});
        const circle=element('circle',{r:7.4,'class':'next-fret-dot'});
        const contour=element('path',{'class':'next-fret-contour'});
        const glint=element('circle',{cx:-3.4,cy:-3.4,r:1.3,'class':'next-fret-hit'});
        const label=element('text',{y:3.7,'text-anchor':'middle','class':'next-fret-digit'});
        const badge=element('text',{'class':'next-fret-technique','text-anchor':'middle',y:-10.2});
        const title=element('title');node.append(cell,origin,link,ring,contour,circle,glint,label,badge,title);markers.append(node);
        entry={node,cell,origin,link,ring,contour,circle,glint,label,badge,title,string:note.string};live.set(note.key,entry);
      }
      const {node,cell,origin,link,ring,contour,circle,glint,label,badge,title}=entry;
      if(entry.fade){entry.fade.cancel();entry.fade=null;node.classList.remove('next-fret-releasing');}
      const x=noteX(note),baseline=top+(note.string-1)*gap;
      // Keep strings and the original contact location fixed. Pitch changes are
      // a compact motion of the marker, never an animation of the whole string.
      const offset=animate()?Math.max(-.8,Math.min(studio&&!expanded?4:7.3,note.bend*3+note.vibrato*2)):0;
      const y=baseline+offset,sliding=animate()&&note.gesture==='slide'&&note.gestureAge<0;
      const feedback=animate()?contactFeedback(note.attackAge,note.cue,note.duration):{scale:1,hit:0};
      node.setAttribute('transform',`translate(${x.toFixed(3)} ${y.toFixed(3)})`);
      node.setAttribute('opacity',note.opacity);node.dataset.string=note.string;node.dataset.fret=Number(note.fret.toFixed(3));node.dataset.gesture=note.gesture;
      node.dataset.cue=note.cue;node.dataset.onset=note.onsetKey;node.dataset.moving=String(sliding);
      const radius=studio?(expanded?10.3:8.7):expanded?9.7:7.1,outline=studio?radius+1:expanded?11.4:8.5,cut=expanded?3.6:2.8;
      contour.setAttribute('d',`M${-outline+cut} ${-outline} H${outline-cut} L${outline} ${-outline+cut} V${outline-cut} L${outline-cut} ${outline} H${-outline+cut} L${-outline} ${outline-cut} V${-outline+cut} Z`);
      contour.setAttribute('transform',`scale(${feedback.scale.toFixed(3)})`);
      circle.setAttribute('r',(radius*(studio?1+(feedback.scale-1)*.45:feedback.scale)).toFixed(3));
      label.setAttribute('y',studio ? .3 : expanded?4.5:3.6);label.setAttribute('font-size',expanded?12.5:10);
      badge.setAttribute('y',expanded?-14:studio?-12:-10.5);
      ring.setAttribute('opacity',(feedback.hit*(studio ? .35 : 1)).toFixed(3));ring.setAttribute('r',(outline+(studio ? .5 : 1.8)+(1-feedback.hit)*(studio ? .5 : 1.4)).toFixed(3));
      glint.setAttribute('opacity',(feedback.hit*.65).toFixed(3));
      const physicalFret=Math.max(1,Math.ceil(physical)),cellWidth=Math.max(12,fretX(physicalFret)-fretX(physicalFret-1)-4);
      cell.setAttribute('x',-cellWidth/2);cell.setAttribute('y',-(expanded?9:6)-offset);cell.setAttribute('width',cellWidth);cell.setAttribute('height',expanded?18:12);
      cell.setAttribute('opacity',sliding?0:.65+feedback.hit*.35);
      const pushed=animate()&&Math.abs(note.bend)>.02;
      origin.setAttribute('r',outline);
      origin.setAttribute('cy',(-offset).toFixed(3));origin.setAttribute('opacity',pushed ? .46 : 0);
      link.setAttribute('y1',(-offset).toFixed(3));link.setAttribute('y2',0);link.setAttribute('opacity',pushed ? .5 : 0);
      label.textContent=Math.round(note.fret);
      badge.textContent=sliding?'/':{hammer:'H',pull:'P',slide:'/'}[note.cue]??'';
      badge.setAttribute('opacity',badge.textContent?1:0);
      title.textContent=`${note.string}弦 ${Number(note.fret.toFixed(2))}品${note.gesture?' · '+({slide:'滑弦',hammer:'击弦',pull:'勾弦',bend:'推弦',vibrato:'揉弦'}[note.gesture]??''):''}`;
    }
    for(const[key,entry]of live){
      if(seen.has(key)||entry.fade)continue;
      if(!animate()){entry.node.remove();live.delete(key);continue;}
      entry.node.classList.add('next-fret-releasing');
      entry.fade=entry.node.animate([{opacity:studio ? .38 : .5},{opacity:0}],{duration:studio?95:65,fill:'forwards'});
      const fading=entry.fade;
      fading.finished.then(()=>{if(entry.fade===fading){entry.node.remove();if(live.get(key)===entry)live.delete(key);}},()=>{});
    }
    const activeStrings=new Set(frame.map(n=>n.string));
    const activeFrets=new Set(frame.filter(n=>!(n.gesture==='slide'&&n.gestureAge<0)).map(n=>Math.round(n.fret+(score.capo??0))));
    for(const label of base.querySelectorAll('[data-string-label]'))label.classList.toggle('is-current',activeStrings.has(Number(label.dataset.stringLabel)));
    for(const label of base.querySelectorAll('[data-neck-fret]'))label.classList.toggle('is-current',activeFrets.has(Number(label.dataset.neckFret)));
    svg.setAttribute('aria-label',`完整24品；${fullPosition}`);
  }
  updateMotion();updateControls();new ResizeObserver(paint).observe(svg);
  return {
    sync(value){if(score?.id!==value.score.id){clear();detail=null;}score=value.score;selection=value.selection;paint();},
    playback(value){
      const playing=value.view?.state==='playing';
      const starting=playing&&!['playing','paused'].includes(detail?.view?.state);
      const changedPlan=detail?.plan&&value.plan&&detail.plan!==value.plan;
      const rewound=Number.isFinite(detail?.animationTime)&&Number.isFinite(value.animationTime)&&value.animationTime<detail.animationTime-.02;
      const delta=value.animationTime-detail?.animationTime;
      const jumped=delta>.2||(detail?.view?.state==='paused'&&value.view?.state==='paused'&&Math.abs(delta)>.001);
      if(starting||changedPlan||rewound||jumped)clear();
      if(panel.hidden||!['playing','paused'].includes(value.view?.state))echoSince=Infinity;
      else if(!Number.isFinite(echoSince))echoSince=value.animationTime??Infinity;
      score=value.score??score;detail=value;paint();
    },
    show(visible){const changed=panel.hidden===visible;panel.hidden=!visible;if(changed){echoSince=detail?.animationTime??Infinity;echoes.replaceChildren();if(visible)paint();}}
  };
}
