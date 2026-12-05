import {uiKey,isWebEdition} from '../ui-context.js';
import {drawRhythms} from '../notation.js';
import {setupStudioWorkspace} from './workspace.js';
import {setupMinimalUI} from './minimal.js';
import {setupStudioAppearance} from './appearance.js';

const $=selector=>document.querySelector(selector);
// Only the new edition starts with the score and inspector as the main view.
try{if(!localStorage.getItem(uiKey('tablens.layout.v1')))localStorage.setItem(uiKey('tablens.layout.v1'),JSON.stringify({mode:'compose'}));}catch{}
try{
  if(!localStorage.getItem(uiKey('tablens.nextShell.v1')))localStorage.setItem(uiKey('tablens.nextShell.v1'),JSON.stringify({practiceFret:true,editFret:true}));
  if(!localStorage.getItem(uiKey('tablens.fretboardExpanded.v1')))localStorage.setItem(uiKey('tablens.fretboardExpanded.v1'),'false');
}catch{}
let latest=null;
document.addEventListener('tablens:score-view',event=>{latest=event.detail;queueMicrotask(sync);});
await import('../next/entry.js');
document.title=isWebEdition?'TabLens · 在线乐谱工作台':'TabLens Studio · 第三版';
$('.brand').href=isWebEdition?'/v4/':'/studio/index.html';$('.brand small').textContent=isWebEdition?'WEB / IV':'STUDIO / III';
$('#next-legacy').href='/next/index.html';
$('#next-legacy').setAttribute('aria-label','在新标签页打开第二版');$('#next-legacy').dataset.tip='打开第二版，保留当前编辑页';
if(isWebEdition)$('#next-legacy').hidden=true;
$('#layout-mode').setAttribute('aria-label','第三版工作模式');
$('#practice-view [data-practice-view="reader"]').textContent='仅原图';
$('#practice-view [data-practice-view="source"]').textContent='原图 + TAB';
$('#practice-view [data-practice-view="tab"]').textContent='仅 TAB';

const selection=document.createElement('div');selection.className='studio-selection';
selection.innerHTML='<span class="studio-selection-label">当前选择</span><strong id="studio-selection-value">请选择音符</strong><span id="studio-selection-meta"></span>';
$('.editor-tabs').after(selection);

const group=document.createElement('div');group.id='studio-rhythm-quick';group.setAttribute('role','group');group.setAttribute('aria-label','当前演奏位置的时值');
const caption=document.createElement('div');caption.className='studio-property-label';caption.textContent='时值';group.append(caption);
const choices=document.createElement('div');choices.className='studio-rhythm-choices';
const NS='http://www.w3.org/2000/svg';
const el=(tag,attrs={},text)=>{const node=document.createElementNS(NS,tag);for(const[key,value]of Object.entries(attrs))node.setAttribute(key,value);if(text!==undefined)node.textContent=text;return node;};
for(const[duration,label]of [['1/4','四分'],['1/8','八分'],['1/16','十六分'],['3/8','附点四分'],['1/2','二分']]){
  const button=document.createElement('button');button.type='button';button.dataset.duration=duration;button.setAttribute('aria-label',label);button.dataset.tip=label;
  const svg=el('svg',{viewBox:'0 173 40 40','aria-hidden':'true'});
  drawRhythms(svg,{events:[{id:'icon',duration,notes:[{}]}]},[4,4],()=>18,el,false);button.append(svg);
  button.addEventListener('click',()=>{
    if(button.disabled)return;
    $('#edit-duration').value=duration;$('#edit-duration').dispatchEvent(new Event('change',{bubbles:true}));
  });choices.append(button);
}
group.append(choices);$('#editor-note .field-pair').after(group);

const fret=$('#edit-fret'),number=document.createElement('div');number.className='studio-number';
fret.before(number);
const less=document.createElement('button'),more=document.createElement('button');
for(const[button,step,label]of [[less,-1,'品位减一'],[more,1,'品位加一']]){
  button.type='button';button.textContent=step<0?'−':'+';button.setAttribute('aria-label',label);button.dataset.tip=label;
  button.addEventListener('click',()=>{
    if(button.disabled)return;
    fret.value=String(Math.min(36,Math.max(0,(Number(fret.value)||0)+step)));$('#apply-note').click();
  });
}
number.append(less,fret,more);
function sync(){
  const value=$('#studio-selection-value');if(!value||!latest)return;
  const {score,selection:selected}=latest;
  const measure=score.measures.find(m=>m.id===selected?.measureId||m.events.some(e=>e.id===selected?.eventId));
  const event=measure?.events.find(e=>e.id===selected?.eventId),note=event?.notes.find(n=>n.id===selected?.noteId);
  value.textContent=note?`${note.string}弦 · ${note.fret??'?'}品`:event?.kind==='rest'?'休止符':event?(event.notes.length?`${event.notes.length} 音同时弹`:'空演奏位置'):measure?`第 ${measure.number} 小节`:'请选择音符';
  $('#studio-selection-meta').textContent=event?`位置 ${measure.events.indexOf(event)+1}`:'';
  for(const button of document.querySelectorAll('#studio-rhythm-quick button')){
    button.disabled=!event||selected?.kind==='multi';button.setAttribute('aria-pressed',String(event?.duration===button.dataset.duration));
  }
  for(const button of document.querySelectorAll('.studio-number button'))button.disabled=!event||$('#apply-note').disabled||['multi','measure','position','rhythm'].includes(selected?.kind);
}
sync();
setupStudioWorkspace();
setupMinimalUI(()=>latest);
setupStudioAppearance();
// Start the new library dock open once, without changing either older edition.
try{if(!localStorage.getItem(uiKey('tablens.librarySidebar.v1'))||localStorage.getItem(uiKey('tablens.librarySidebar.v1'))==='closed'&&!localStorage.getItem(uiKey('tablens.studioVisited.v1'))){
  if($('#files-sidebar').hidden)$('#files-toggle').click();
}localStorage.setItem(uiKey('tablens.studioVisited.v1'),'true');}catch{}
