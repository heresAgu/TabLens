import {locate} from './core.js';
import {setBend} from './ornaments.js';
import {bendPoints,bendPreset,bendAmount,bendLabel,bendStates} from './bend.js';

export function createBendEditor({getScore,getSelection,commit}) {
  const $=id=>document.getElementById(id),shape=$('bend-shape'),amount=$('bend-semitones'),
    reach=$('bend-reach'),release=$('bend-release'),svg=$('bend-curve'),rows=$('bend-point-rows');
  const ns='http://www.w3.org/2000/svg';
  let active=null,drag=null;
  const selected=()=>{const s=getSelection();return s?locate(getScore(),s.eventId,s.noteId)?.note:null;};
  const incoming=note=>note?.tieFromNoteId?(bendStates(getScore()).get(note.id)?.incoming??0):0;
  function save(value) {
    const s=getSelection();if(!s?.noteId)return;
    commit(()=>setBend(getScore(),s.eventId,s.noteId,value));
    sync(selected());
  }
  function extraOption(select,value,label) {
    for(const option of select.querySelectorAll('[data-curve-current]'))option.remove();
    if(value!==''&&![...select.options].some(o=>o.value===String(value))) {
      const option=new Option(label,String(value));option.dataset.curveCurrent='true';select.append(option);
    }
    select.value=String(value);
  }
  function matchingShape(bend,start) {
    if(!bend?.points)return 'simple';
    const p=bend.points,a=bendAmount(bend),same=value=>JSON.stringify(value.points)===JSON.stringify(p);
    if(same(bendPreset('bend',a,.35,start))||same(bendPreset('bendRelease',a,.35,start)))return 'simple';
    if(p.every(v=>v.semitones===p[0].semitones))return start?'hold':'prebend';
    for(const type of ['prebendRelease','step','repeat'])if(same(bendPreset(type,a,.35,start)))return type;
    return 'custom';
  }
  function sync(note) {
    active=note??null;
    const enabled=!!note&&Number.isInteger(note.fret)&&note.fret>0,has=enabled&&!!note.bend;
    const start=incoming(note);
    extraOption(amount,has?bendAmount(note.bend):'',has?bendAmount(note.bend)+' 半音':'');
    shape.value=has?matchingShape(note.bend,start):'simple';
    extraOption(reach,note?.bend?.reachRatio??.35,'自定义到达时间');
    release.checked=!!note?.bend?.release||!!note?.bend?.points?.some((v,i,p)=>i&&v.semitones<p[i-1].semitones);
    amount.disabled=!enabled;shape.disabled=!enabled;
    reach.disabled=release.disabled=!has||shape.value!=='simple';
    $('bend-add-point').disabled=!has||bendPoints(note.bend).length>=40;
    $('bend-info').textContent=!enabled?'选中非空弦音符后设置推弦。':has?
      bendLabel(note.bend)+' · 控制点以半音计，横向为此位置的时值。'+(note.tieFromNoteId?'起点承接前音，续接时不重新拨弦。':''):'可选常用动作，或在曲线细调中设置时间与音高。';
    draw(has?bendPoints(note.bend):[]);
  }
  function applyPreset() {
    const note=selected();if(!note)return;
    if(!amount.value){save(null);return;}
    const a=Number(amount.value),start=incoming(note),type=shape.value;
    if(type==='custom'&&note.bend) {
      const p=bendPoints(note.bend),old=bendAmount(note.bend);
      save({points:p.map((v,i)=>({...v,semitones:i===0&&note.tieFromNoteId?start:Math.min(6,v.semitones*(old?a/old:1))}))});
    } else if(type==='simple'&&!note.tieFromNoteId)save({semitones:a,reachRatio:Number(reach.value),release:release.checked});
    else save(bendPreset(type==='simple'?(release.checked?'bendRelease':'bend'):type==='custom'?'bend':type,a,Number(reach.value),start));
  }
  amount.addEventListener('change',applyPreset);
  shape.addEventListener('change',()=>{
    if(!amount.value)amount.value='2';
    if(shape.value==='custom'){$('bend-advanced').open=true;if(!selected()?.bend)applyPreset();return;}
    applyPreset();
  });
  reach.addEventListener('change',applyPreset);release.addEventListener('change',applyPreset);
  function pointEdit(points) {save({points:points.map(v=>({at:Number(v.at.toFixed(4)),semitones:Number(v.semitones.toFixed(3))}))});}
  function element(tag,attrs={},text) {
    const el=document.createElementNS(ns,tag);for(const [key,value]of Object.entries(attrs))el.setAttribute(key,value);
    if(text!==undefined)el.textContent=text;return el;
  }
  const x=at=>26+at*240,y=pitch=>112-pitch*16;
  function graph(points) {
    svg.querySelector('.bend-polyline')?.setAttribute('points',points.map(p=>x(p.at)+','+y(p.semitones)).join(' '));
    for(const circle of svg.querySelectorAll('[data-point]')) {
      const p=points[Number(circle.dataset.point)];circle.setAttribute('cx',x(p.at));circle.setAttribute('cy',y(p.semitones));
      circle.setAttribute('aria-label',Math.round(p.at*100)+'% · '+p.semitones+'半音');
    }
  }
  function draw(points) {
    svg.replaceChildren();rows.replaceChildren();
    for(const pitch of [0,2,4,6]) {
      svg.append(element('line',{x1:26,x2:266,y1:y(pitch),y2:y(pitch),class:'bend-grid'}),element('text',{x:19,y:y(pitch)+4,'text-anchor':'end'},pitch));
    }
    svg.append(element('text',{x:26,y:132},'0%'),element('text',{x:266,y:132,'text-anchor':'end'},'100%'));
    if(!points.length)return;
    svg.append(element('polyline',{class:'bend-polyline',fill:'none'}));
    points.forEach((p,i)=>{
      const circle=element('circle',{cx:x(p.at),cy:y(p.semitones),r:5,'data-point':i,tabindex:0,role:'slider',
        'aria-valuemin':0,'aria-valuemax':6,'aria-valuenow':p.semitones});
      svg.append(circle);
      const tr=document.createElement('tr');
      for(const field of ['at','semitones']) {
        const td=document.createElement('td'),input=document.createElement('input');input.type='number';
        input.min='0';input.max=field==='at'?'100':'6';input.step=field==='at'?'1':'0.5';
        input.value=String(field==='at'?Number((p.at*100).toFixed(2)):p.semitones);
        input.setAttribute('aria-label','控制点'+(i+1)+(field==='at'?'时间百分比':'半音'));
        input.disabled=field==='at'&&(i===0||i===points.length-1)||field==='semitones'&&i===0&&!!active?.tieFromNoteId;
        input.addEventListener('change',()=>{
          const updated=points.map(v=>({...v}));updated[i][field]=Number(input.value)/(field==='at'?100:1);pointEdit(updated);
        });
        td.append(input);tr.append(td);
      }
      const td=document.createElement('td'),remove=document.createElement('button');remove.type='button';remove.textContent='×';
      remove.title='删除控制点';remove.setAttribute('aria-label','删除控制点'+(i+1));remove.disabled=i===0||i===points.length-1;
      remove.addEventListener('click',()=>pointEdit(points.filter((_,j)=>j!==i)));td.append(remove);tr.append(td);rows.append(tr);
    });
    graph(points);
  }
  $('bend-add-point').addEventListener('click',()=>{
    const note=selected();if(!note?.bend)return;
    const p=bendPoints(note.bend);let index=1;
    for(let i=2;i<p.length;i++)if(p[i].at-p[i-1].at>p[index].at-p[index-1].at)index=i;
    p.splice(index,0,{at:(p[index-1].at+p[index].at)/2,semitones:(p[index-1].semitones+p[index].semitones)/2});pointEdit(p);
    $('bend-advanced').open=true;
  });
  function movePoint(points,i,at,pitch) {
    points[i].at=i===0?0:i===points.length-1?1:Math.max(points[i-1].at+.001,Math.min(points[i+1].at-.001,at));
    points[i].semitones=i===0&&active?.tieFromNoteId?incoming(active):Math.max(0,Math.min(6,pitch));
  }
  svg.addEventListener('pointerdown',event=>{
    const target=event.target.closest('[data-point]');if(!target||!active?.bend)return;
    event.preventDefault();drag={id:event.pointerId,index:Number(target.dataset.point),points:bendPoints(active.bend)};
    svg.setPointerCapture(event.pointerId);
  });
  svg.addEventListener('pointermove',event=>{
    if(!drag||drag.id!==event.pointerId)return;
    const position=new DOMPoint(event.clientX,event.clientY).matrixTransform(svg.getScreenCTM().inverse());
    movePoint(drag.points,drag.index,(position.x-26)/240,Math.round((112-position.y)/16*4)/4);graph(drag.points);
  });
  svg.addEventListener('pointerup',event=>{
    if(!drag||drag.id!==event.pointerId)return;
    const value=drag.points;drag=null;svg.releasePointerCapture(event.pointerId);pointEdit(value);
  });
  svg.addEventListener('pointercancel',()=>{drag=null;sync(selected());});
  svg.addEventListener('keydown',event=>{
    const target=event.target.closest('[data-point]');if(!target||!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key))return;
    event.preventDefault();event.stopPropagation();
    const i=Number(target.dataset.point),points=bendPoints(selected().bend);
    movePoint(points,i,points[i].at+({ArrowLeft:-.01,ArrowRight:.01}[event.key]??0),points[i].semitones+({ArrowUp:.5,ArrowDown:-.5}[event.key]??0));
    pointEdit(points);svg.querySelector('[data-point="'+i+'"]')?.focus();
  });
  return {sync};
}
