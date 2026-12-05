import {setupFretboard} from './fretboard.js';
import {setupScoreFollow} from './score-follow.js';
import {uiKey} from '../ui-context.js';
import {setupLibrarySidebar} from './library-sidebar.js';
import {observePracticeWidth} from './practice-layout.js';
const $=selector=>document.querySelector(selector);
const paths={
  file:'M3 5h6l2 3h10v12H3z',
  grid:'M3 3h18v7H3z M3 14h18v7H3z',
  plus:'M12 4v16 M4 12h16',
  upload:'M12 16V3 M7 8l5-5 5 5 M4 16v5h16v-5',
  open:'M4 4h7l3 3h6v13H4z M14 13h7 M18 10l3 3-3 3',
  settings:'M4 6h16 M4 12h16 M4 18h16 M8 3v6 M16 9v6 M9 15v6',
  old:'M9 5l-6 7 6 7 M3 12h18',
  fret:'M3 5h18v14H3z M3 10h18 M3 14h18 M8 5v14 M14 5v14',
  expand:'M3 9V3h6 M15 3h6v6 M21 15v6h-6 M9 21H3v-6',
};
function icon(name){
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
  const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d',paths[name]);svg.append(path);return svg;
}
function control(label,name,action){
  const button=document.createElement('button');button.type='button';button.className='next-icon';
  button.setAttribute('aria-label',label);button.dataset.tip=label;
  button.append(icon(name));button.addEventListener('click',action);return button;
}
const main=$('main'),rail=document.createElement('nav');rail.id='next-rail';rail.setAttribute('aria-label','文件与工作区');
for(const [label,name,target] of [
  ['乐谱库','file','#files-toggle'],['小节缩略图','grid','#measures-toggle'],
  ['新建乐谱','plus','#new-score'],['打开乐谱文件','open','#open-file'],['导入谱图 / PDF','upload','#import-image'],
]){
  const button=control(label,name,()=>$(target).click());
  if(target==='#files-toggle'){button.id='next-library-toggle';button.setAttribute('aria-controls','files-sidebar');}
  if(target==='#measures-toggle'){button.id='next-measures-toggle';button.setAttribute('aria-controls','files-sidebar');}
  rail.append(button);
}
const legacy=document.createElement('a');legacy.href='/';legacy.target='_blank';legacy.rel='noopener';
legacy.id='next-legacy';legacy.className='next-icon';legacy.setAttribute('aria-label','在新标签页打开旧版');legacy.dataset.tip='打开旧版界面';
legacy.append(icon('old'));rail.append(legacy);
main.append(rail);
$('.topbar').insertBefore($('#layout-mode'),$('.top-actions'));
const brand=$('.brand small');brand.textContent='新版';
$('.brand').href='/next/index.html';
const fretButton=control('显示或收起指板','fret',()=>{if(document.body.dataset.layout==='practice')practiceFret=!practiceFret;else editFret=!editFret;persist();syncLayout();});
fretButton.id='next-fret-toggle';$('.heading-right').append(fretButton);
const fullscreen=control('全屏练习 / 退出全屏','expand',async()=>{
  try{
    if(document.fullscreenElement){await document.exitFullscreen();return;}
    await document.documentElement.requestFullscreen();
    document.body.dataset.nextFullscreen='true';
  }catch(error){showNotice('全屏不可用：'+error.message);}
});
fullscreen.id='next-fullscreen';$('.practice-controls').append(fullscreen);
document.addEventListener('fullscreenchange',()=>{
  document.body.dataset.nextFullscreen=String(!!document.fullscreenElement);
  fullscreen.setAttribute('aria-pressed',String(!!document.fullscreenElement));
});
let saved={};try{saved=JSON.parse(localStorage.getItem(uiKey('tablens.nextShell.v1')))??{};}catch{}
let practiceFret=saved.practiceFret!==false,editFret=saved.editFret===true;
const fretboard=setupFretboard(main);
setupScoreFollow($('#tab-view'));
observePracticeWidth($('#tab-view'));
let rhythmStyle='compact';
try{if(localStorage.getItem(uiKey('tablens.rhythmStyle.v1'))==='standard')rhythmStyle='standard';}catch{}
const rhythmButton=document.createElement('button');rhythmButton.id='next-rhythm-style';rhythmButton.type='button';rhythmButton.className='small';
rhythmButton.dataset.tip='切换紧凑 TAB 符干/横梁与标准音符；二分用短符干，四分用长符干，横梁层数表示更短时值';
function syncRhythmStyle(){document.body.dataset.rhythmStyle=rhythmStyle;rhythmButton.textContent=rhythmStyle==='compact'?'紧凑节奏':'标准节奏';rhythmButton.setAttribute('aria-pressed',String(rhythmStyle==='compact'));}
rhythmButton.addEventListener('click',()=>{
  rhythmStyle=rhythmStyle==='compact'?'standard':'compact';syncRhythmStyle();
  try{localStorage.setItem(uiKey('tablens.rhythmStyle.v1'),rhythmStyle);}catch{}
  document.dispatchEvent(new CustomEvent('tablens:layout-change'));
});
$('.score-panel .history-actions').prepend(rhythmButton);syncRhythmStyle();
function persist(){try{localStorage.setItem(uiKey('tablens.nextShell.v1'),JSON.stringify({practiceFret,editFret}));}catch{}}
function showNotice(text){
  const notice=$('#toast');notice.textContent=text;notice.hidden=false;setTimeout(()=>{notice.hidden=true;},3500);
}
function syncLayout(){
  const mode=document.body.dataset.layout,visible=mode!=='tone'&&(mode==='practice'?practiceFret:editFret);
  document.body.dataset.nextFretVisible=String(visible);fretButton.setAttribute('aria-pressed',String(visible));
  fretboard.show(visible);
}
document.addEventListener('tablens:score-view',event=>{fretboard.sync(event.detail);syncLayout();});
document.addEventListener('tablens:playback-view',event=>fretboard.playback(event.detail));
document.addEventListener('tablens:layout-change',syncLayout);
new MutationObserver(syncLayout).observe(document.body,{attributes:true,attributeFilter:['data-layout']});
const app=await import('../app.js');
app.mountLibrarySidebar(setupLibrarySidebar);
syncLayout();
const topbarMode=$('#layout-mode');
topbarMode.setAttribute('aria-label','新版工作模式');
$('#practice-view [data-practice-view="reader"]').textContent='原图';
$('#practice-view [data-practice-view="tab"]').textContent='紧凑 TAB';
// The existing desktop transport owns timing and playback. Only move its node.
main.append($('.practice-panel'));
