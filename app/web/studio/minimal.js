import {selectEditorTab} from '../workspace.js';

const $=selector=>document.querySelector(selector);
const make=(tag,className,text)=>{
  const node=document.createElement(tag);if(className)node.className=className;
  if(text!==undefined)node.textContent=text;return node;
};

// Presentation only: the shared library continues to own open, recovery and delete.
export function setupMinimalUI(getView){
  // A body tooltip sits beneath a modal dialog's browser top layer. Keep the
  // existing tooltip in the active dialog while one of its controls is focused.
  const tooltipHost=event=>{
    const anchor=event.target.closest?.('[data-tip]'),tip=$('#ui-tooltip');
    if(!anchor||!tip)return;
    const host=anchor.closest('dialog[open],[popover]:popover-open')||document.body;
    if(tip.parentElement!==host)host.append(tip);
  };
  document.addEventListener('pointerover',tooltipHost,true);
  document.addEventListener('focusin',tooltipHost,true);
  const sidebar=$('#files-sidebar'),search=$('.next-library-search'),options=$('#next-library-options');
  const filters=$('.next-library-kinds'),filter=$('#next-library-filter');
  const searchRow=make('div','studio-library-search');search.before(searchRow);searchRow.append(search,filter);
  options.prepend(filters);
  $('#files-query').placeholder='搜索乐谱';
  $('#next-library-new span').textContent='新建';
  $('#sidebar-files-tab').textContent='乐谱';
  // One sidebar heading, rather than a heading followed by an identical tab row.
  $('.files-head').append($('.sidebar-tabs'));
  $('.files-head').append($('#files-close'));
  $('#sidebar-title').hidden=true;
  filter.dataset.tip='筛选与排序';filter.setAttribute('aria-label','筛选与排序');
  const syncFilter=()=>filter.classList.toggle('is-filtered',
    $('#next-library-period').value!=='all'||$('#next-library-sort').value!=='recent'||
    !!filters.querySelector('[aria-pressed="true"]:not([data-library-kind="all"])'));
  options.addEventListener('change',syncFilter);filters.addEventListener('click',syncFilter);
  for(const [list,text]of [['#files-library-list','乐谱'],['#files-draft-list','暂存']]){
    const group=$(list).parentElement;group.dataset.caption=text;
    group.setAttribute('aria-label',text);
  }
  $('.next-library-footer').dataset.tip='第二版入口与刷新乐谱库';

  const menu=make('div','studio-library-menu');menu.id='studio-library-menu';
  menu.setAttribute('role','menu');menu.setAttribute('aria-label','乐谱操作');menu.hidden=true;
  const heading=make('strong','studio-menu-song'),details=make('dl','studio-song-details');
  heading.setAttribute('aria-hidden','true');details.id='studio-song-details';details.hidden=true;
  let target=null,returnFocus=null,pending=null;
  const actions=[];
  function close(restore=false){
    menu.hidden=true;target=null;
    if(restore&&returnFocus?.isConnected)returnFocus.focus({preventScroll:true});
  }
  function item(text,symbol,fn){
    const button=make('button','studio-context-action');button.type='button';button.setAttribute('role','menuitem');
    const icon=make('span','studio-menu-symbol',symbol);icon.setAttribute('aria-hidden','true');
    button.append(icon,make('span','',text));
    button.addEventListener('click',()=>{
      if(!target?.isConnected){close();return;}
      fn(target,button);
    });actions.push(button);return button;
  }
  function openSong(row,settings=false){
    const open=row.querySelector('.next-library-item');if(open.disabled)return;
    pending=settings?{id:row.dataset.recordId,kind:row.dataset.kind}:null;
    close();open.click();
  }
  const open=item('打开','↗',row=>openSong(row));
  const settings=item('小节设置','⚙',row=>openSong(row,true));
  settings.dataset.tip='打开此谱，前往拍号、小节与原图设置';
  const info=item('歌曲信息','ⓘ',(row,button)=>{
    details.hidden=!details.hidden;button.setAttribute('aria-expanded',String(!details.hidden));positionMenu();
  });info.setAttribute('aria-controls',details.id);info.setAttribute('aria-expanded','false');
  const remove=item('移到回收站','×',row=>{
    const real=row.querySelector('.next-library-remove');close();real.click();
  });remove.classList.add('studio-context-danger');
  menu.append(heading,open,settings,info,details,remove);document.body.append(menu);
  document.addEventListener('tablens:library-opened',event=>{
    const done=event.detail;if(!pending||pending.id!==done.id||pending.kind!==done.kind)return;
    pending=null;if(!done.ok)return;
    $('#layout-mode [data-mode="compose"]').click();selectEditorTab('measure');
  });
  // A later explicit file/tab operation cancels an outstanding settings request.
  document.addEventListener('click',event=>{
    if(pending&&event.isTrusted&&event.target.closest('.document-tab,#file-input,#new-score,#next-library-new,.next-library-item'))pending=null;
  },true);

  let point={x:0,y:0};
  function positionMenu(){
    const rect=menu.getBoundingClientRect();
    menu.style.left=Math.max(8,Math.min(point.x,innerWidth-rect.width-8))+'px';
    menu.style.top=Math.max(8,Math.min(point.y,innerHeight-rect.height-8))+'px';
  }
  function show(row,x,y,focus){
    if(!row.isConnected)return;
    target=row;returnFocus=focus||row.querySelector('.next-library-item');point={x,y};
    const data=row.dataset,view=getView(),score=view?.score;
    const current=score&&(data.kind==='draft'?score.id===data.recordId:score.libraryRecord?.id===data.recordId);
    const live=current&&row.classList.contains('is-dirty');
    const count=live?score.measures.length:data.measures;
    const notes=live?score.measures.reduce((n,m)=>n+m.events.reduce((sum,e)=>sum+e.notes.length,0),0):data.notes;
    const date=new Date(live?score.modifiedAt:data.modifiedAt),time=Number.isFinite(date.getTime())?date.toLocaleString('zh-CN',{hour12:false}):'未知';
    heading.textContent=data.title;details.replaceChildren();
    const fields=[['名称',data.title],['状态',data.kind==='draft'?'本机暂存':live?'有未保存修改':'已保存'],
      ['小节',count??'未知'],['音符',notes??'未知'],['修改',time],...(data.filename?[['文件',data.filename]]:[])];
    for(const[name,value]of fields)details.append(make('dt','',name),make('dd','',String(value)));
    details.hidden=true;info.setAttribute('aria-expanded','false');
    remove.lastElementChild.textContent=data.kind==='draft'?'删除暂存':'移到回收站';
    open.disabled=settings.disabled=row.querySelector('.next-library-item').disabled;
    remove.disabled=row.querySelector('.next-library-remove').disabled;
    menu.hidden=false;positionMenu();open.focus({preventScroll:true});
  }
  function decorate(){
    for(const row of sidebar.querySelectorAll('.next-library-row:not([data-studio-row])')){
      row.dataset.studioRow='true';
      const more=make('button','studio-row-more','⋯');more.type='button';
      more.setAttribute('aria-label','更多乐谱操作');more.setAttribute('aria-haspopup','menu');more.dataset.tip='更多 · 也可右键乐谱';
      more.addEventListener('click',()=>{const r=more.getBoundingClientRect();show(row,r.right,r.bottom+3,more);});row.append(more);
      row.addEventListener('contextmenu',event=>{event.preventDefault();show(row,event.clientX,event.clientY);});
      row.addEventListener('keydown',event=>{
        if(event.key==='ContextMenu'||event.shiftKey&&event.key==='F10'){
          event.preventDefault();const r=row.getBoundingClientRect();show(row,r.left+20,r.bottom,document.activeElement);
        }
      });
    }
    if(target&&!target.isConnected)close();
  }
  decorate();new MutationObserver(decorate).observe($('.next-library-scroll'),{childList:true,subtree:true});
  document.addEventListener('pointerdown',event=>{if(!menu.hidden&&!menu.contains(event.target))close();});
  document.addEventListener('keydown',event=>{
    if(menu.hidden)return;
    if(event.key==='Escape'){event.preventDefault();event.stopPropagation();close(true);}
    else if(['ArrowDown','ArrowUp','Home','End'].includes(event.key)){
      event.preventDefault();const available=actions.filter(b=>!b.disabled),i=available.indexOf(document.activeElement);
      const next=event.key==='Home'?0:event.key==='End'?available.length-1:(i+(event.key==='ArrowDown'?1:-1)+available.length)%available.length;
      available[next]?.focus();
    }else if(event.key==='Tab')close();
  },true);
  document.addEventListener('scroll',event=>{if(!menu.hidden&&!menu.contains(event.target))close();},true);
  new MutationObserver(()=>{if(sidebar.hidden)close();}).observe(sidebar,{attributes:true,attributeFilter:['hidden']});
  window.addEventListener('resize',()=>close());

  const helpSources=new WeakMap();
  function helper(help,anchor){
    if(!help||!anchor)return;
    help.classList.add('studio-hidden-help');
    const sources=helpSources.get(anchor)||[];sources.push(help);helpSources.set(anchor,sources);
    const update=()=>{
      const text=sources.map(source=>source.textContent.trim()).join('\n');anchor.dataset.tip=text;
      if(anchor.classList.contains('studio-help-marker')){
        anchor.setAttribute('aria-label','说明：'+text);anchor.parentElement.dataset.tip=text;
      }
    };update();new MutationObserver(update).observe(help,{childList:true,characterData:true,subtree:true});
  }
  function marker(anchor){
    let dot=anchor.querySelector(':scope > .studio-help-marker');
    if(!dot){dot=make('span','studio-help-marker','ⓘ');dot.tabIndex=0;dot.setAttribute('role','note');anchor.append(dot);}
    return dot;
  }
  // Explanations are still available by mouse or keyboard; field names and
  // validation/status elements remain visible. Never hide paragraphs by tag alone.
  for(const help of document.querySelectorAll('.editor-panel small:not([id])')){
    const field=help.closest('.rhythm-field,label,.editor-page');
    const anchor=field?.querySelector('label,summary')||field;
    if(anchor)helper(help,marker(anchor));
  }
  const measureHint=$('#editor-measure > p:not([id])');
  helper(measureHint,$('#measure-copy'));
  for(const row of document.querySelectorAll('#settings-dialog .settings-row')){
    const help=row.querySelector('p'),label=row.querySelector('label,.settings-label');
    if(help&&label)helper(help,marker(label));
  }
  for(const page of document.querySelectorAll('#settings-dialog .settings-page')){
    const tab=$(`[data-settings-tab="${page.dataset.settingsPage}"]`),hints=[...page.querySelectorAll('.settings-hint,form > p:not([id])')];
    if(hints.length&&tab){tab.dataset.tip=hints.map(p=>p.textContent.trim()).join('\n');hints.forEach(p=>p.classList.add('studio-hidden-help'));}
  }
  for(const section of document.querySelectorAll('.effect-section')){
    const label=section.querySelector('.ornament-editor > label:first-child:not([for])');
    if(label&&!label.querySelector('input,select')){helper(label,section.querySelector('summary'));}
  }
  helper($('#source-description'),$('.source-panel h2'));
  $('.source-panel h2').tabIndex=0;
  helper($('.file-picker-hint'),$('#recognition-file'));
  helper($('#recognition-dialog .panel-heading p:not([id])'),$('#recognition-title'));
  helper($('#amp-summary'),$('#amp-panel-title'));
  const simplifyPresets=()=>{
    for(const help of document.querySelectorAll('#amp-preset-list .tone-preset small:not(.studio-hidden-help)'))helper(help,help.closest('button'));
  };
  simplifyPresets();new MutationObserver(simplifyPresets).observe($('#amp-preset-list'),{childList:true,subtree:true});
  for(const [id,text]of [['chord-preset','和弦指型'],['chord-label','和弦名'],['note-technique','连接'],['event-dynamics','位置力度'],
    ['note-dynamics','单音力度'],['edit-duration','时值'],['strum-speed','扫弦速度'],['event-sustain','延音']]){
    const label=$(`label[for="${id}"]`);if(!label)continue;
    const first=[...label.childNodes].find(n=>n.nodeType===Node.TEXT_NODE);if(first)first.textContent=text;
  }
  if($('#bend-advanced summary'))$('#bend-advanced summary').textContent='曲线细调';
  // Successful saves need no permanent sentence. Storage/open failures do.
  const save=$('#save-status');
  function syncSave(){
    const text=save.textContent;save.dataset.problem=String(/失败|错误/.test(text));
    $('#save-file').dataset.tip='保存 · Ctrl+S\n'+text;
    $('#score-title').dataset.tip=[$('#score-info').textContent,text].filter(Boolean).join('\n');
  }
  syncSave();new MutationObserver(syncSave).observe($('.score-meta'),{childList:true,characterData:true,subtree:true});
  const toneSave=$('#amp-song-save-state');
  const syncToneSave=()=>{
    toneSave.dataset.problem=String(/失败|错误/.test(toneSave.textContent));
    $('#amp-song-save').dataset.tip='保存本曲音色 · Ctrl+S\n'+toneSave.textContent;
  };
  syncToneSave();new MutationObserver(syncToneSave).observe(toneSave,{childList:true,characterData:true,subtree:true});
  const glyphs={'next-fret-trails':'⌁','next-fret-size':'↕','next-fret-motion':'✦'};
  for(const[id,glyph]of Object.entries(glyphs)){
    const button=$('#'+id);if(!button)continue;button.dataset.minimalIcon=glyph;
    const label=()=>button.setAttribute('aria-label',button.textContent.trim());label();
    new MutationObserver(label).observe(button,{childList:true,characterData:true,subtree:true});
  }
}
