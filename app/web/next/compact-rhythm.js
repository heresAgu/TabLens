import {rhythmInfo,beamGroups} from '../notation.js';

// Common TAB uses headless stems and beams beside the staff. Keep a distinct
// short half-note stem, a whole-note oval, rests, dots and tuplet indicators.
export function drawTabRhythms(svg,measure,meter,xAt,el,editable){
  const groups=beamGroups(measure.events,meter),joined=new Set(groups.flat());
  for(const[index,event]of measure.events.entries()){
    const x=xAt(index),info=rhythmInfo(event.duration);
    const node=el('g',{class:`rhythm-symbol compact-rhythm${event.kind==='rest'?' rest-symbol':''}`,'data-rhythm':event.id,
      ...(editable?{tabindex:0,role:'button','aria-label':`位置${index+1}，${event.kind==='rest'?'休止，':''}时值${event.duration??'待设置'}，修改节奏`}:{})});
    node.append(el('title',{},`时值 ${event.duration??'待设置'}${editable?' · 点击修改':''}`));
    node.append(el('rect',{x:x-11,y:0,width:22,height:24,rx:3,class:'rhythm-hit'}));
    if(!info)node.append(el('text',{x,y:17,'text-anchor':'middle',class:'tab-rhythm-unknown'},event.duration??'?'));
    else if(event.kind==='rest'){
      if(!info.stem||info.head==='open'){
        node.append(el('line',{x1:x-6,x2:x+6,y1:11,y2:11,class:'tab-rhythm-stroke'}));
        node.append(el('rect',{x:x-4,y:!info.stem?11:8,width:8,height:3,class:'tab-rhythm-filled'}));
      }else if(info.flags){
        node.append(el('line',{x1:x+3,x2:x-2,y1:3,y2:21,class:'tab-rhythm-stroke'}));
        for(let level=0;level<info.flags;level++){
          const y=4+level*3.7;
          node.append(el('circle',{cx:x-2,cy:y,r:1.9,class:'tab-rhythm-filled'}));
          node.append(el('path',{d:`M${x-2} ${y} Q${x+4} ${y+4} ${x+3} ${y-1}`,class:'tab-rhythm-stroke'}));
        }
      }else node.append(el('path',{d:`M${x+1} 2 l-3 5 5 5 -4 3 q-4 3 0 6`,class:'tab-rhythm-stroke'}));
    }else if(!info.stem){
      node.append(el('ellipse',{cx:x,cy:12,rx:5,ry:3,class:'tab-rhythm-open'}));
    }else{
      node.append(el('line',{x1:x,x2:x,y1:info.head==='open'?10:2,y2:18,class:'tab-rhythm-stroke tab-rhythm-stem',
        'data-stem-kind':info.head==='open'?'half':'quarter'}));
      if(!joined.has(index))for(let level=0;level<info.flags;level++)node.append(el('path',{
        d:`M${x} ${18-level*3.3} q8 -3 4 -7`,class:'tab-rhythm-stroke tab-rhythm-flag'}));
    }
    if(info?.dotted)node.append(el('circle',{cx:x+6,cy:15,r:1.4,class:'tab-rhythm-filled'}));
    if(info?.tuplet)node.append(el('text',{x:x+7,y:3,'text-anchor':'middle',class:'tab-rhythm-tuplet'},'3'));
    svg.append(node);
  }
  for(const group of groups)for(let level=0;level<4;level++){
    let run=[];
    const flush=()=>{
      if(!run.length)return;
      const first=xAt(run[0]),last=run.length===1?first+(run[0]===group.at(-1)?-7:7):xAt(run.at(-1));
      svg.append(el('line',{x1:first,x2:last,y1:18-level*3.3,y2:18-level*3.3,class:'tab-rhythm-beam'}));run=[];
    };
    for(const index of group){if(rhythmInfo(measure.events[index].duration).flags>level)run.push(index);else flush();}flush();
  }
}
