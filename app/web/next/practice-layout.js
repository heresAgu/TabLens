import {bendLabel} from '../bend.js';

// Conservative ink bounds in SVG units, independent of the score's timing.
// Leave room for two-digit frets, tied frets, grace notes and technique labels.
const labelWidth=text=>[...text].reduce((sum,char)=>sum+(/[\u2e80-\u9fff]/u.test(char)?12:7.2),0);
export function notationExtents(event){
  let left=12,right=16;
  for(const note of event.notes??[]){
    const half=note.tieFromNoteId?21.5:note.fret>=10?13.5:9.5;
    left=Math.max(left,half);right=Math.max(right,half);
    if(note.graceBefore)left=Math.max(left,38);
    if(note.technique)left=Math.max(left,24);
    if(note.vibrato)right=Math.max(right,half+20);
    if(note.bend)right=Math.max(right,13+labelWidth(bendLabel(note.bend)));
  }
  return {left,right};
}

// Keep complete measures in reading order. Dense measures earn more room; an
// oversized measure gets a line to itself and fits that viewport as one SVG.
export function packMeasureRows(widths,available){
  available=Math.max(1,Math.floor(available));
  const rows=[];let row=[],used=0;
  for(const [index,value]of widths.entries()){
    const width=Math.min(available,Math.max(1,value));
    if(row.length&&used+width>available){rows.push(row);row=[];used=0;}
    row.push({index,width});used+=width;
  }
  if(row.length)rows.push(row);
  const result=[];
  for(const [line,items]of rows.entries()){
    const total=items.reduce((sum,item)=>sum+item.width,0);
    // Do not inflate a short final line into a page-wide empty measure.
    const extra=Math.min(available-total,total*(line===rows.length-1?.12:.35));
    for(const item of items)result[item.index]={row:line,width:Math.floor((item.width+extra*item.width/total)*100)/100};
  }
  return result;
}

export function spreadPositions(positions,extra){
  if(positions.length<2||extra<=0)return [...positions];
  return positions.map((x,index)=>x+extra*index/(positions.length-1));
}

export function observePracticeWidth(container){
  let width=null,frame=null;
  const observer=new ResizeObserver(([entry])=>{
    const next=entry.contentRect.width,changed=width!==null&&Math.abs(next-width)>1;width=next;
    const active=document.body.dataset.layout==='practice'&&document.body.dataset.practiceView==='tab'||
      document.documentElement.dataset.edition==='studio'&&document.body.dataset.layout==='compose';
    if(!changed||!active)return;
    cancelAnimationFrame(frame);
    frame=requestAnimationFrame(()=>document.dispatchEvent(new CustomEvent('tablens:layout-change',{detail:{reason:'practice-width'}})));
  });
  observer.observe(container);return ()=>{observer.disconnect();cancelAnimationFrame(frame);};
}
