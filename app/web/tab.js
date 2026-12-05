import {dynamicCategory as dynamicLevel, timingWarning} from './core.js';
import {suggestedStrumDynamic, strumAccents} from './playback.js';
import {autoStrumBars, getAutoStrumContrast} from './preferences.js';
import {drawRhythms} from './notation.js';
import {previousOnString} from './techniques.js';
import {bendLabel} from './bend.js';
import {interfaceName,uiEdition} from './ui-context.js';
import {drawTabRhythms} from './next/compact-rhythm.js';
import {notationExtents,packMeasureRows,spreadPositions} from './next/practice-layout.js';
const SVG = 'http://www.w3.org/2000/svg';
const studioNoteSize=()=>({small:15,default:17,large:19}[globalThis.document?.documentElement?.dataset?.studioTabSize]??17);
const el = (tag, attrs = {}, text) => {
  const node = document.createElementNS(SVG, tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  if (text !== undefined) node.textContent = text;
  return node;
};
export const durationLabel = value => ({'1': '全音符', '1/2': '二分', '1/4': '四分', '1/8': '八分', '1/16': '十六分', '1/32': '三十二分', '1/64':'六十四分', '1/6':'四分三连', '1/12':'八分三连', '1/24':'十六分三连', '1/48':'三十二分三连', '1/96':'六十四分三连', '3/4':'附点二分', '3/32':'附点十六分', '3/8': '附点四分', '3/16': '附点八分'}[value] ?? (value ? value : '待设节奏'));

// A chord name marks a change. Keep every event's label in the score data, but
// print it only once until the name changes within this measure.
export function displayedChords(events) {
  let previous = null;
  return events.map(event => {
    if (!event.chordName) return null;
    const show = event.chordName !== previous;
    previous = event.chordName;
    return show ? event.chordName : null;
  });
}

export function eventXPositions(events, labels = displayedChords(events), spacing = 49, start = 86, ink = null) {
  const positions = [];
  let lastLabelRight = 0;
  for (const [index, label] of labels.entries()) {
    const halfLabel = label ? Math.max(14, [...label].length * 3.6) : 0;
    let x = index ? positions[index - 1] + spacing : start;
    if(ink)x=index?Math.max(x,positions[index-1]+ink[index-1].right+ink[index].left+7):Math.max(x,ink[index].left+12);
    if(index&&((events[index-1].notes??[]).some(n=>n.bend)||(events[index].notes??[]).some(n=>n.graceBefore))){
      const previous=events[index-1],right=Math.max(21,...(previous.notes??[]).filter(n=>n.bend).map(n=>13+[...bendLabel(n.bend)].length*6));
      const left=(events[index].notes??[]).some(n=>n.graceBefore)?37:21;
      x=Math.max(x,positions[index-1]+right+left+8);
    }
    if (label) {
      x = Math.max(x, halfLabel + 14, lastLabelRight + halfLabel + 12);
      lastLabelRight = x + halfLabel;
    }
    positions.push(x);
  }
  return positions;
}

function measureGeometry(measure,{next,practice,reading,compact,compactRhythm}) {
  const hasStrum=measure.events.some(event=>!!event.strum);
  const hasChord=measure.events.some(event=>!!event.chordName);
  const left = next ? 32 : practice ? 34 : 62;
  const right = next ? 12 : practice ? 14 : 26;
  const strumTop = next ? (hasChord ? 36 : 14) : practice ? (hasChord ? 41 : 19) : 51;
  let top = next ? (hasStrum?strumTop+52:hasChord?55:32) : practice ? (hasStrum ? strumTop + 46 : hasChord ? 59 : 39)
    : compact ? (hasStrum ? 98 : hasChord ? 84 : 72) : 98;
  if(next)top+=Math.max(0,...measure.events.map(event=>(event.notes??[]).filter(note=>note.bend).length-1))*15;
  const studioSize=globalThis.document?.documentElement?.dataset?.studioTabSize;
  const studioGap=reading?({small:15,default:16,large:19}[studioSize]??16):({small:17,default:18,large:20}[studioSize]??18);
  const gap = uiEdition==='studio'?studioGap:next ? (reading?13:16) : practice ? 18 : compact ? 20 : 24;
  const spacing = next ? (reading?24:28) : practice || compact ? 44 : 49;
  const staffBottom = top + 5 * gap;
  const cellHeight = next||practice ? gap : 22;
  const cellWidth=next?Math.min(42,spacing-2):42;
  const chordLabels = displayedChords(measure.events);
  const ink=next?measure.events.map(event=>{
    const bounds=notationExtents(event),scale=uiEdition==='studio'?Math.max(1,studioNoteSize()/17):1;
    return {left:bounds.left*scale,right:bounds.right*scale};
  }):null;
  const eventXs = eventXPositions(measure.events, chordLabels, spacing, next?48:practice ? 52 : 86,ink);
  const lastLabel = chordLabels.at(-1);
  const labelPad = lastLabel ? [...lastLabel].length * 3.6 + right : 0;
  const bendPad = next||practice ? (measure.events.at(-1)?.notes ?? [])
    .filter(note => note.bend).map(note => 16 + bendLabel(note.bend).length * 6) : [];
  const rightPad = Math.max((ink?.at(-1)?.right??0)+12,next?(reading?30:42):practice ? 36 : 80, labelPad, ...bendPad);
  const width = Math.ceil(Math.max(next?210:practice ? 160 : 430, (eventXs.at(-1) ?? left) + rightPad));
  const svgHeight = next ? staffBottom+(compactRhythm?32:49) : practice ? staffBottom + 53 : compact ? staffBottom + 57 : 275;
  const rhythmOffset = compactRhythm ? staffBottom+5 : next||practice || compact ? staffBottom - 163 : 55;
  return {left,right,strumTop,top,gap,spacing,staffBottom,cellHeight,cellWidth,chordLabels,eventXs,width,svgHeight,rhythmOffset};
}

export function renderTab(container, score, selected, range = new Set(), {editable=false} = {}) {
  const next=interfaceName==='next';
  const compactRhythm=next&&document.body.dataset.rhythmStyle!=='standard';
  const mode=document.body.dataset.layout;
  const practice = editable && mode === 'practice';
  const lean=next&&['review','compose','tone'].includes(mode);
  const reading=practice||next&&mode==='tone';
  const showEditControls = editable && !practice && !(next&&mode==='tone');
  const compact=lean||editable&&(mode==='tone'||mode==='review'&&document.body.dataset.scoreDensity==='compact');
  const flow=next&&practice&&document.body.dataset.practiceView==='tab'||uiEdition==='studio'&&mode==='compose';
  const geometries=new Map(score.measures.map(measure=>[measure.id,measureGeometry(measure,{next,practice,reading,compact,compactRhythm})]));
  if(flow){
    const css=getComputedStyle(container);
    const available=Math.max(1,container.clientWidth-parseFloat(css.paddingLeft)-parseFloat(css.paddingRight));
    container.dataset.practiceWidth=String(Math.floor(available));
    const plan=packMeasureRows([...geometries.values()].map(geometry=>geometry.width+1),available);
    const rowTops=new Map();
    for(const [index,geometry]of [...geometries.values()].entries())rowTops.set(plan[index].row,Math.max(rowTops.get(plan[index].row)??0,geometry.top));
    for(const [index,geometry]of [...geometries.values()].entries()){
      const item=plan[index],extra=Math.max(0,item.width-1-geometry.width);
      geometry.row=item.row;geometry.cardWidth=item.width;
      geometry.eventXs=spreadPositions(geometry.eventXs,extra);geometry.width+=extra;
      geometry.top=rowTops.get(item.row);geometry.staffBottom=geometry.top+5*geometry.gap;
      geometry.svgHeight=geometry.staffBottom+(compactRhythm?32:49);
      geometry.rhythmOffset=compactRhythm?geometry.staffBottom+5:geometry.staffBottom-163;
    }
  }else delete container.dataset.practiceWidth;
  const automaticAccents = strumAccents(score);
  const strumContrast = getAutoStrumContrast();
  const sameScore=container.dataset.renderedScore===score.id;
  const scrollTop=sameScore?container.scrollTop:0;
  const scrollLeft=sameScore?container.scrollLeft:0;
  const scrollPositions=new Map(sameScore?[...container.querySelectorAll('.measure-card')].map(card=>[card.dataset.measure,card.querySelector('.tab-scroll')?.scrollLeft??0]):[]);
  container.dataset.renderedScore=score.id;
  container.dataset.practiceTab=String(practice);
  container.replaceChildren();
  const boundary=(measure,placement)=>{
    const row=document.createElement('div');row.className='measure-insertion';
    const button=document.createElement('button');button.textContent='＋';button.title='在这里添加小节';button.setAttribute('aria-label','在这里添加小节');
    button.dataset.directAction='insert-measure';button.dataset.measureId=measure.id;button.dataset.placement=placement;row.append(button);container.append(row);
  };
  if(showEditControls&&!next&&score.measures[0])boundary(score.measures[0],'before');
  for (const measure of score.measures) {
    const card = document.createElement('section');
    card.className = 'measure-card';
    card.dataset.measure=measure.id;
    card.classList.toggle('active-measure',measure.id===selected?.measureId || measure.events.some(e=>e.id===selected?.eventId));
    card.classList.toggle('selected-measure',selected?.kind==='measure'&&measure.id===selected.measureId);
    const head = document.createElement('div');
    head.className = 'measure-head';
    const name = document.createElement('span');
    name.textContent = next ? String(measure.number) : `第 ${measure.number} 小节`;
    name.className='measure-number';name.setAttribute('aria-label',`第 ${measure.number} 小节`);
    if(measure.originalNumber!==undefined){const source=score.sources.find(page=>page.id===measure.source?.pageId);
      name.title=`${source?.name ? source.name+' · ' : ''}识别时第 ${measure.originalNumber} 段`;name.dataset.originalNumber=measure.originalNumber;}
    const state = document.createElement('span');
    state.className = 'measure-state';
    const warning = measure.recognition?.status==='missing'&&!measure.events.length
      ? '原图段落待补录' : timingWarning(score, measure);
    state.textContent = next ? (warning?'!':'') : warning || (practice ? '' : '节奏已设置');
    if(warning)state.title=warning;
    head.append(name);
    if (state.textContent) head.append(state);
    if(showEditControls) {
      const select=document.createElement('button');select.className='small';select.textContent=next?'⋯':'小节操作';
      if(next){select.setAttribute('aria-label','小节操作');select.dataset.tip='选择小节，编辑或调整顺序';}
      select.dataset.selectMeasure=measure.id;head.append(select);
      const add=document.createElement('button');add.className='small';add.textContent=next?'＋音':'＋ 位置';
      if(next){add.setAttribute('aria-label','在小节末尾添加演奏位置');add.dataset.tip='在小节末尾添加演奏位置';}
      add.dataset.addMeasurePosition=measure.id;head.append(add);
      const remove=document.createElement('button');remove.className='measure-remove danger';remove.textContent='×';remove.title='删除这个小节';remove.setAttribute('aria-label','删除这个小节');
      remove.dataset.directAction='delete-measure';remove.dataset.measureId=measure.id;head.append(remove);
    }
    if(next&&showEditControls){
      const insert=document.createElement('button');insert.type='button';insert.className='small next-insert-measure';
      insert.textContent='＋ 小节';insert.setAttribute('aria-label','在本小节后插入小节');
      insert.dataset.directAction='insert-measure';insert.dataset.measureId=measure.id;insert.dataset.placement='after';
      head.append(insert);
    }
    card.append(head);
    const wrap = document.createElement('div');
    wrap.className = 'tab-scroll';
    const geometry=geometries.get(measure.id);
    const {left,right,strumTop,top,gap,spacing,staffBottom,cellHeight,cellWidth,chordLabels,eventXs,width,svgHeight,rhythmOffset}=geometry;
    if(next)card.style.setProperty('--tab-aspect',width/svgHeight);
    if(practice)card.style.setProperty('--practice-measure-width', `${width+2}px`);
    if(flow){
      card.dataset.practiceRow=String(geometry.row);
      card.style.setProperty('--practice-flow-width',`${geometry.cardWidth}px`);
    }
    const svg = el('svg', {viewBox: `0 0 ${width} ${svgHeight}`, width, height: svgHeight, class: 'tab-staff', 'aria-label': `第${measure.number}小节六线谱`});
    if(flow)svg.dataset.practiceFlow='true';
    for (let string = 1; string <= 6; string++) {
      const y = top + (string - 1) * gap;
      svg.append(el('line', {x1: left - 20, x2: width - right + 2, y1: y, y2: y, class: 'string-line'}));
      svg.append(el('text', {x: practice ? 4 : 19, y: y + 4, class: 'string-label'}, `${string}`));
    }
    svg.append(el('line', {x1: left - 20, x2: left - 20, y1: top, y2: top + 5 * gap, class: 'bar-line'}));
    svg.append(el('line', {x1: width - right + 2, x2: width - right + 2, y1: top, y2: top + 5 * gap, class: 'bar-line'}));
    if(showEditControls && !measure.events.length) {
      const start=el('g',{class:'append-position', 'data-direct-action':'append-position','data-measure-id':measure.id,tabindex:0,role:'button','aria-label':'添加第一个演奏位置'});
      start.append(el('rect',{x:left+4,y:1,width:158,height:27,rx:7,class:'append-position-hit'}));
      start.append(el('text',{x:left+14,y:19,class:'append-position-label'},'＋ 添加第1个演奏位置'));svg.append(start);
    }
    if(editable && !measure.events.length) {
      for(let string=1;string<=6;string++) {
        const cell=el('g',{'data-empty-measure':measure.id,'data-string':string,tabindex:0,role:'button',class:'tab-cell',
          'aria-label':`空小节，第${string}弦，添加第一个演奏位置`});
        cell.append(el('rect',{x:left,y:top+(string-1)*gap-cellHeight/2,width:width-left-right,height:cellHeight,rx:4,class:'cell-target'}));svg.append(cell);
      }
      svg.append(el('text',{x:left+12,y:svgHeight-28,class:'duration-label'},practice ? '空小节' : '空小节 · 点击弦线开始写谱'));
    }
    for (const [index, event] of measure.events.entries()) {
      const defaultDynamics = suggestedStrumDynamic(score, event);
      const x = eventXs[index];
      if (selected?.eventId === event.id) svg.append(el('rect', {x: x - 22, y: top - 17, width: 44, height: 5 * gap + 34, rx: 8, class: selected.kind==='position'?'event-selection position-selection':'event-selection'}));
      if(editable&&selected?.eventId===event.id){
        const handle=el('g',{'data-column-position':event.id,class:'column-handle',tabindex:0,role:'button','aria-label':'选中整个演奏位置'});
        handle.append(el('title',{},'选中整个演奏位置'));
        handle.append(el('rect',{x:x-20,y:top-19,width:40,height:7,rx:3}));svg.append(handle);
      }
      else if (range.has(event.id)) svg.append(el('rect', {x: x - 22, y: top - 17, width: 44, height: 5 * gap + 34, rx: 8, class: selected?.kind==='multi'?'range-selection multi-range':'range-selection'}));
      const position=el('g',{class:`position-selector${selected?.eventId===event.id&&selected?.kind==='position'?' active':''}`,...(editable?{'data-position':event.id,tabindex:0,role:'button','aria-label':`选择第${index+1}个演奏位置`}:{})});
      position.append(el('rect',{x:x-15,y:2,width:30,height:practice?17:23,rx:5,class:'position-hit'}));
      position.append(el('text', {x, y: practice ? 14 : 18, 'text-anchor': 'middle', class: 'position-label'}, index + 1));
      if(!reading)svg.append(position);
      if (chordLabels[index]) {
        const chord = el('g', {class: 'chord-trigger', 'data-chord-diagram': event.id,
          tabindex: editable ? 0 : -1, role: 'button',
          'aria-label': `${chordLabels[index]}，查看和弦指型`});
        const halfWidth = Math.max(18, [...chordLabels[index]].length * 3.6 + 5);
        chord.append(el('rect', {x: x - halfWidth, y: next?12:practice ? 21 : 28, width: halfWidth * 2,
          height: practice ? 19 : 22, rx: 5, class: 'chord-hit'}));
        chord.append(el('text', {x, y: next?24:practice ? 33 : 39, 'text-anchor': 'middle', class: 'chord-name'}, chordLabels[index]));
        svg.append(chord);
      }
      if (event.strum) {
        const automatic = event.strum.volume === undefined;
        const accent = automaticAccents.get(event.id) ?? 1;
        const accentBars = autoStrumBars(accent, strumContrast);
        const strum = el('g', {class: event.chordPending ? 'strum-trigger pending' : 'strum-trigger', ...(editable ? {
          'data-position': event.id, tabindex: 0, role: 'button',
          'aria-label': `${event.strum.direction === 'down' ? '下扫' : '上扫'}，${event.chordPending?'按弦待确认':automatic?(accentBars ? `自动拍点力度${['','较轻','中等','较强'][accentBars]}` : '自动拍点起伏已关闭'):`手动扫弦力度${event.strum.volume}`}`
        } : {})});
        strum.append(el('rect', {x: x - 15, y: strumTop, width: 30, height: 28, rx: 6,
          class: 'strum-hit'}));
        strum.append(el('text', {x, y: strumTop + 22, 'text-anchor': 'middle', class: 'strum-marker'},
          event.strum.direction === 'down' ? '↓' : '↑'));
        if (event.strum.volume !== undefined) {
          strum.append(el('text', {x: x + 24, y: strumTop + (next||practice ? 22 : 41), 'text-anchor': 'middle', class: 'strum-volume-marker'},
            String(event.strum.volume)));
          strum.append(el('title', {}, `本次扫弦力度 ${event.strum.volume}`));
        } else if (!event.chordPending && accentBars) {
          for (let bar = 0; bar < accentBars; bar++) {
            const height = 3 + bar * 2;
            strum.append(el('rect', {x: x + 16 + bar * 6, y: strumTop + (next||practice ? 23 : 43) - height, width: 4, height,
              rx: 1, class: 'strum-auto-bar'}));
          }
          strum.append(el('title', {}, `自动拍点起伏：${['','较轻','中等','较强'][accentBars]}；短条只表示这一层的相对强弱`));
        }
        svg.append(strum);
      }
      if(showEditControls&&!next&&index===measure.events.length-1){
        const add=el('g',{class:'append-position', 'data-direct-action':'append-position','data-measure-id':measure.id,tabindex:0,role:'button','aria-label':`在第${index+1}个演奏位置后添加位置`});
        add.append(el('rect',{x:x+25,y:1,width:26,height:25,rx:6,class:'append-position-hit'}));
        add.append(el('text',{x:x+38,y:19,'text-anchor':'middle',class:'append-position-label'},'＋'));
        svg.append(add);
      }
      for (let string = 1; string <= 6; string++) {
        const y = top + (string - 1) * gap;
        const note = event.notes.find(n => n.string === string);
        const multiSelected=!!note&&selected?.kind==='multi'&&selected.noteIds.includes(note.id);
        const isCellSelected=selected?.kind==='multi'?multiSelected:selected?.kind!=='position'&&selected?.kind!=='rhythm'&&selected?.eventId===event.id&&selected.string===string;
        const cell = el('g', {class: `tab-cell${note ? ` has-note dynamic-${dynamicLevel(event, note, defaultDynamics)}` : ''}${note&&(note.id===selected?.noteId||multiSelected) ? ' selected-note' : ''}${isCellSelected?' selected-cell':''}`,
          'data-event': event.id, 'data-note': note?.id ?? '', 'data-string': string, 'data-x': x,
          'data-span': (eventXs[index+1] ?? x+spacing)-x,
          tabindex: 0, role: 'button', 'aria-label': `${index + 1}位置，第${string}弦${note ? `，${note.fret ?? '未知'}品，${{soft: '轻', normal: '中', strong: '重'}[dynamicLevel(event, note, defaultDynamics)]}力度` : '，添加音符'}`});
        cell.append(el('rect', {x: x - cellWidth/2, y: y - cellHeight/2, width: cellWidth, height: cellHeight, rx: 5, class: 'cell-target'}));
        if (note) {
          const numberScale=uiEdition==='studio'?studioNoteSize()/17:1;
          const textWidth = (note.tieFromNoteId ? 43 : note.fret !== null && note.fret >= 10 ? 27 : 19)*numberScale;
          const fretHeight = (practice ? 16 : 20)*numberScale;
          cell.append(el('rect', {x: x - textWidth / 2, y: y - fretHeight/2, width: textWidth, height: fretHeight, rx: 4, class: 'fret-background'}));
          cell.append(el('text', {x, y: y + (practice ? 5 : 6)*numberScale, 'text-anchor': 'middle', class: 'fret-number'}, note.tieFromNoteId ? '('+note.fret+')' : note.fret ?? '?'));
          if(note.tieFromNoteId){
            const from=index?eventXs[index-1]+16:x-29;
            svg.append(el('path',{d:'M '+from+' '+(y+8)+' Q '+((from+x-16)/2)+' '+(y+20)+' '+(x-16)+' '+(y+8),class:'tie-marker',fill:'none','pointer-events':'none'}));
            cell.append(el('title',{},'延音续接：保持前音，不重新拨弦'));
          }
          if (note.graceBefore) {
            const graceY = top + (note.graceBefore.string - 1) * gap;
            cell.append(el('rect', {x: x - 36, y: graceY - 9, width: 17, height: 18,
              class: 'grace-background'}));
            cell.append(el('text', {x: x - 27, y: graceY + 4, 'text-anchor': 'middle',
              class: 'grace-number', 'data-grace': note.graceBefore.id}, note.graceBefore.fret));
            cell.append(el('title', {}, '倚音：' + note.graceBefore.string + '弦' +
              note.graceBefore.fret + '品，进入主音'));
          }
          if (note.bend) {
            const lane=event.notes.filter(note=>note.bend).findIndex(item=>item.id===note.id);
            svg.append(el('text', {x: x + 13, y: next?top-14-lane*15:y-12,
              class: 'bend-marker','pointer-events':'none'}, bendLabel(note.bend)));
          }
          if(note.vibrato) {
            const start=next?x+textWidth/2+6:x+15;
            const wave=el('path',{d:`M ${start} ${y+1} q 1.5 -3 3 0 t 3 0 t 3 0 t 3 0`,
              class:'vibrato-marker',fill:'none','data-vibrato':note.id,'pointer-events':'none'});
            cell.append(wave,el('title',{},`揉弦：${note.vibrato.depth}音分，${note.vibrato.rate}次/秒，等待${note.vibrato.delay}秒`));
          }
          if (note.technique) {
            const previous = previousOnString(score, event.id, string);
            const marker = note.technique.type === 'slide' ? (note.fret > previous?.note.fret ? '/' : '\\') : note.technique.type === 'hammer' ? 'h' : 'p';
            cell.append(el('text', {x: x - 18, y: y - 12, class: 'technique-marker'}, marker));
            cell.append(el('title', {}, `${previous?.note.fret ?? '?'}${marker}${note.fret ?? '?'}`));
          }
        }
        svg.append(cell);
      }
    }
    const rhythms=el('g',{transform:`translate(0 ${rhythmOffset})`});
    (compactRhythm?drawTabRhythms:drawRhythms)(rhythms,measure,score.timeSignature,index=>eventXs[index],el,editable);
    svg.append(rhythms);
    if(selected?.kind==='rhythm')svg.querySelector(`[data-rhythm="${CSS.escape(selected.eventId)}"]`)?.classList.add('selected-rhythm');
    svg.append(el('line', {x1: 0, x2: 0, y1: practice||compact?Math.min(69,top-3):69, y2: svgHeight-6, class: 'playhead', visibility: 'hidden'}));
    wrap.append(svg);
    card.append(wrap);
    if(showEditControls&&selected?.kind==='position'&&measure.events.some(e=>e.id===selected.eventId)){
      const actions=document.createElement('div');actions.className='position-actions';
      const label=document.createElement('span');label.textContent=`位置 ${measure.events.findIndex(e=>e.id===selected.eventId)+1}`;actions.append(label);
      const current=measure.events.find(e=>e.id===selected.eventId);
      if(current.notes.length>=2){
        for(const [direction,text] of [['down','↓ 下扫'],['up','↑ 上扫'],['','同时弹']]){
          const button=document.createElement('button');button.textContent=text;
          button.dataset.strumAction=direction;button.dataset.eventId=current.id;
          button.classList.toggle('active', (current.strum?.direction??'')===direction);
          actions.append(button);
        }
      }
      for(const [action,text] of [['position-before','＋ 前'],['delete-position','× 删除位置'],['position-after','＋ 后']]){
        const button=document.createElement('button');button.textContent=text;button.dataset.directAction=action;button.dataset.eventId=selected.eventId;actions.append(button);
      }head.append(actions);
    }
    container.append(card);
    wrap.scrollLeft=flow?0:scrollPositions.get(measure.id)??0;
    if(showEditControls&&!next)boundary(measure,'after');
  }
  // Rebuilding children temporarily collapses the scrollable content to zero.
  // Restore vertical position only after all measures are back in the DOM.
  container.scrollTop=scrollTop;
  container.scrollLeft=scrollLeft;
}

export function updatePlayhead(container, eventId, progress = 0, follow = false, graceNoteId = null, soundingStrings = null) {
  let first = null;
  for (const cell of container.querySelectorAll('[data-event]')) {
    const active = cell.dataset.event === eventId;
    cell.classList.toggle('playing-note', active && !graceNoteId &&
      (soundingStrings === null || (cell.dataset.note && soundingStrings.includes(Number(cell.dataset.string)))));
    if (active && !first) first = cell;
  }
  for (const marker of container.querySelectorAll('[data-grace]'))
    marker.classList.toggle('playing-grace', marker.dataset.grace === graceNoteId);
  for (const line of container.querySelectorAll('.playhead')) line.setAttribute('visibility', 'hidden');
  if (!first) return;
  const svg = first.closest('svg'), line = svg.querySelector('.playhead');
  const x = Number(first.dataset.x) - 20 + Math.min(1, Math.max(0, progress)) * Number(first.dataset.span);
  line.setAttribute('x1', x); line.setAttribute('x2', x); line.setAttribute('visibility', 'visible');
  if (follow && container.dataset.followSuspended!=='true') {
    const wrap = svg.closest('.tab-scroll'), center = Number(first.dataset.x)*(document.body.dataset.layout==='tone'?svg.getBoundingClientRect().width/svg.viewBox.baseVal.width:1);
    if (svg.dataset.practiceFlow!=='true'&&(center < wrap.scrollLeft + 55 || center > wrap.scrollLeft + wrap.clientWidth - 55)) wrap.scrollLeft = Math.max(0, center - wrap.clientWidth / 2);
    const card = svg.closest('.measure-card'), rect = card.getBoundingClientRect();
    const viewport=container.getBoundingClientRect();
    if(document.body.dataset.layout==='tone'&&(rect.left<viewport.left||rect.right>viewport.right))
      container.scrollLeft+=rect.left-viewport.left;
    if (rect.top < viewport.top || rect.bottom > viewport.bottom) {
      container.scrollTop += rect.top-viewport.top-(container.clientHeight-rect.height)/2;
    }
  }
}

function appendSourceHighlights(svg, page, event, selected) {
  for (const note of event?.notes ?? []) {
    if (note.source?.pageId !== page.id || !note.source.box) continue;
    const [a, b, c, d] = note.source.box;
    svg.append(el('rect', {x: a - 2, y: b - 2, width: c - a + 4, height: d - b + 4,
      class: note.id === selected?.noteId ? 'source-focus' : 'source-chord', rx: 3}));
  }
}

export function renderSource(svg, score, selected, wholePage = false) {
  svg.replaceChildren();
  delete svg.dataset.pageId;
  delete svg.dataset.rowKey;
  const measure = score.measures.find(m => m.id===selected?.measureId || m.events.some(e => e.id === selected?.eventId));
  const event = measure?.events.find(e => e.id === selected?.eventId);
  const pageId = measure?.source?.pageId ?? event?.notes.find(n => n.source)?.source.pageId ?? measure?.events.flatMap(e=>e.notes).find(n=>n.source)?.source.pageId;
  if(measure?.authored && !pageId)return false;
  const page = pageId ? score.sources.find(p => p.id === pageId) : measure ? null : score.sources[0];
  if (!page || !(page.dataUrl || page.url)) return false;
  const crop = measure?.source?.pageId === page.id ? measure.source.box : page.cropBox;
  let [x1, y1, x2, y2] = !wholePage && crop ? crop : [0, 0, page.width, page.height];
  svg.dataset.pageId = page.id;
  if (!wholePage && !measure?.source && page.cropBox && selected) {
    const boxes = measure?.events.flatMap(e => e.notes).filter(n => n.source?.pageId === page.id && n.source.box).map(n => n.source.box) ?? [];
    if (boxes.length) {
      x1 = Math.min(...boxes.map(b => b[0]));
      x2 = Math.max(...boxes.map(b => b[2]));
    }
  }
  const padding = wholePage ? 0 : 22;
  const left = Math.max(0, x1 - padding), top = Math.max(0, y1 - padding);
  svg.setAttribute('viewBox', `${left} ${top} ${x2 - left + padding} ${y2 - top + padding}`);
  svg.append(el('image', {href: page.dataUrl || page.url, x: 0, y: 0, width: page.width, height: page.height}));
  appendSourceHighlights(svg,page,event,selected);
  return true;
}

export function renderSourceRow(svg, score, row, selected=null) {
  const page=score.sources.find(source=>source.id===row?.pageId);
  if(!page || !(page.dataUrl || page.url)){
    svg.replaceChildren();delete svg.dataset.pageId;delete svg.dataset.rowKey;
    return false;
  }
  const sameRow=svg.dataset.rowKey===row.key&&svg.dataset.pageId===page.id;
  if(sameRow)svg.querySelectorAll('.source-focus,.source-chord').forEach(element=>element.remove());
  else svg.replaceChildren();
  const [x1,y1,x2,y2]=row.box;
  const padding=14;
  const left=Math.max(0,x1-padding),top=Math.max(0,y1-padding);
  svg.setAttribute('viewBox',`${left} ${top} ${Math.min(page.width,x2+padding)-left} ${Math.min(page.height,y2+padding)-top}`);
  svg.dataset.pageId=page.id;
  svg.dataset.rowKey=row.key;
  if(!sameRow)svg.append(el('image',{href:page.dataUrl||page.url,x:0,y:0,width:page.width,height:page.height}));
  if(selected){
    const event=score.measures.flatMap(measure=>measure.events).find(item=>item.id===selected.eventId);
    appendSourceHighlights(svg,page,event,selected);
  }
  return true;
}
