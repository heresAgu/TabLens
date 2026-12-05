import {uiKey} from '../ui-context.js';

const $=selector=>document.querySelector(selector);
const paths={search:'M21 21l-5-5 M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0',
  plus:'M12 5v14 M5 12h14',open:'M3 6h6l2 3h10l-3 11H3z M3 9V4h6l2 2h7v3',
  import:'M12 16V3 M7 8l5-5 5 5 M4 16v5h16v-5',
  filter:'M4 7h16 M7 12h10 M10 17h4',trash:'M4 7h16 M9 7V4h6v3 M6 7l1 14h10l1-14 M10 11v6 M14 11v6',
  refresh:'M20 9a8 8 0 1 0 0 7 M20 3v6h-6',score:'M6 3h9l4 4v14H6z M14 3v5h5 M9 12h7 M9 16h5',
  draft:'M4 20l4-1L20 7l-3-3L5 16z M14 7l3 3'};
function node(tag,className,text){const n=document.createElement(tag);if(className)n.className=className;if(text!==undefined)n.textContent=text;return n;}
function icon(name){
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
  const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d',paths[name]);svg.append(path);return svg;
}
function button(label,name,action){
  const b=node('button','next-library-icon');b.type='button';b.setAttribute('aria-label',label);b.dataset.tip=label;
  b.append(icon(name));b.addEventListener('click',action);return b;
}
function dateLabel(value){
  const date=new Date(value);return Number.isFinite(date.getTime())?
    new Intl.DateTimeFormat('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}).format(date):'时间未知';
}

// This view receives the application's file operations, including draft recovery
// and revision-checked deletion. It never writes score files on its own.
export function setupLibrarySidebar(controller){
  const sidebar=$('#files-sidebar'),content=$('#sidebar-files-content');
  const savedList=$('#files-library-list'),draftList=$('#files-draft-list'),query=$('#files-query');
  const savedTitle=node('h3'),draftTitle=node('h3');
  const savedSection=node('section','next-library-group'),draftSection=node('section','next-library-group');
  savedSection.append(savedTitle,savedList);draftSection.append(draftTitle,draftList);
  const actions=node('div','next-library-actions');
  const create=button('新建乐谱','plus',()=>$('#new-score').click());create.id='next-library-new';create.append(node('span','','新建乐谱'));
  actions.append(create,button('打开外部乐谱文件','open',()=>$('#open-file').click()),button('导入谱图或 PDF','import',()=>$('#import-image').click()));
  const search=node('label','next-library-search');search.append(icon('search'),query);
  query.placeholder='搜索歌曲或暂存…';
  const tools=node('div','next-library-tools'),filters=node('div','next-library-kinds');
  filters.setAttribute('role','group');filters.setAttribute('aria-label','乐谱类型');
  let kind='all',records=[],drafts=[],requestId=0;
  for(const [value,label]of [['all','全部'],['saved','已保存'],['draft','暂存']]){
    const b=node('button','',label);b.type='button';b.dataset.libraryKind=value;
    b.setAttribute('aria-pressed',String(kind===value));b.addEventListener('click',()=>{kind=value;filter();});filters.append(b);
  }
  const extra=node('div','next-library-options');extra.id='next-library-options';extra.hidden=true;
  const sort=node('select');sort.id='next-library-sort';sort.setAttribute('aria-label','乐谱排序');
  for(const[value,label]of [['recent','最近修改'],['name','按歌名排序']]){const o=node('option','',label);o.value=value;sort.append(o);}
  const period=node('select');period.id='next-library-period';period.setAttribute('aria-label','修改时间范围');
  for(const[value,label]of [['all','全部时间'],['7','最近 7 天'],['30','最近 30 天'],['90','最近 90 天']]){const o=node('option','',label);o.value=value;period.append(o);}
  const filterToggle=button('排序与时间筛选','filter',()=>{extra.hidden=!extra.hidden;filterToggle.setAttribute('aria-expanded',String(!extra.hidden));});
  filterToggle.id='next-library-filter';filterToggle.setAttribute('aria-expanded','false');filterToggle.setAttribute('aria-controls',extra.id);
  tools.append(filters,filterToggle);extra.append(sort,period);
  const scroll=node('div','next-library-scroll');scroll.append(savedSection,draftSection);
  const empty=node('div','next-library-empty');empty.hidden=true;
  const emptyTitle=node('strong','','这里还没有乐谱'),emptyText=node('p','','新建一份编曲，或打开已有的乐谱文件。');
  empty.append(icon('score'),emptyTitle,emptyText);scroll.append(empty);
  const status=node('p','next-library-status');status.id='next-library-status';status.setAttribute('role','status');
  const footer=node('div','next-library-footer'),count=node('span');count.id='next-library-count';
  const refreshButton=$('#files-manage');refreshButton.replaceChildren(icon('refresh'));refreshButton.className='next-library-icon';
  refreshButton.setAttribute('aria-label','刷新乐谱库');refreshButton.dataset.tip='刷新乐谱库';
  refreshButton.addEventListener('click',event=>{event.stopImmediatePropagation();refresh();},true);
  footer.append(count,refreshButton);
  // The old open-file list still backs document tabs; avoid showing every saved
  // song twice in the new sidebar.
  const openList=$('#files-open-list');openList.hidden=true;
  content.replaceChildren(actions,search,tools,extra,scroll,status,footer,openList);
  $('#sidebar-files-tab').textContent='乐谱库';$('#sidebar-measures-tab').textContent='小节';
  query.addEventListener('input',filter);sort.addEventListener('change',filter);period.addEventListener('change',filter);
  function row(item,isDraft){
    const wrapper=node('div','next-library-row');wrapper.dataset.kind=isDraft?'draft':'saved';
    wrapper.dataset.title=item.title||'未命名乐谱';wrapper.dataset.modifiedAt=item.modifiedAt||'';
    wrapper.dataset.recordId=item.id;
    // Compact editions expose this information on demand, without loading a song.
    const measureCount=Array.isArray(item.measures)?item.measures.length:item.measures;
    const noteCount=Array.isArray(item.measures)?item.measures.reduce((sum,m)=>sum+m.events.reduce((n,e)=>n+e.notes.length,0),0):item.notes;
    if(Number.isInteger(measureCount))wrapper.dataset.measures=String(measureCount);
    if(Number.isInteger(noteCount))wrapper.dataset.notes=String(noteCount);
    if(item.filename)wrapper.dataset.filename=item.filename;
    const open=node('button','next-library-item');open.type='button';
    open.setAttribute(isDraft?'data-draft-id':'data-library-id',item.id);
    const glyph=node('span','next-library-glyph');glyph.append(icon(isDraft?'draft':'score'));
    const labels=node('span','next-library-labels');
    labels.append(node('span','next-library-title',wrapper.dataset.title),node('span','next-library-meta',
      `${isDraft?'未保存':`${item.measures??0} 小节`} · ${dateLabel(item.modifiedAt)}`));
    const dot=node('span','next-library-dot');dot.setAttribute('aria-hidden','true');
    open.append(glyph,labels,dot);open.title=wrapper.dataset.title;
    open.addEventListener('click',async()=>{
      open.disabled=true;
      try{await (isDraft?controller.openDraft(item):controller.openSaved(item));syncActive();
        document.dispatchEvent(new CustomEvent('tablens:library-opened',{detail:{id:item.id,kind:isDraft?'draft':'saved',ok:true}}));}
      catch(error){status.textContent=`打开失败：${error.message}`;
        document.dispatchEvent(new CustomEvent('tablens:library-opened',{detail:{id:item.id,kind:isDraft?'draft':'saved',ok:false}}));}
      finally{open.disabled=false;}
    });
    const remove=button(isDraft?'删除本机暂存':'移到乐谱库回收站','trash',async()=>{
      remove.disabled=true;
      try{if(await (isDraft?controller.deleteDraft(item):controller.deleteSaved(item)))await refresh();}
      catch(error){status.textContent=`删除失败：${error.message}`;}
      finally{remove.disabled=false;}
    });
    remove.classList.add('next-library-remove');
    remove.setAttribute('aria-label',`${isDraft?'删除暂存':'移至回收站'}《${wrapper.dataset.title}》`);
    remove.dataset[isDraft?'deleteDraftId':'deleteLibraryId']=item.id;
    wrapper.append(open,remove);return wrapper;
  }
  function syncActive(){
    const active=controller.current();
    const currentDraft=drafts.find(draft=>draft.id===active.id);
    if(active.dirty&&currentDraft&&currentDraft.title!==active.title){
      currentDraft.title=active.title;currentDraft.modifiedAt=active.modifiedAt;filter();return;
    }
    if(active.dirty&&active.id&&!drafts.some(draft=>draft.id===active.id)){
      // Newly created tabs are available immediately, before the asynchronous
      // IndexedDB write finishes. Opening one reuses its live editing session.
      drafts.push({id:active.id,title:active.title,modifiedAt:active.modifiedAt});filter();return;
    }
    for(const wrapper of scroll.querySelectorAll('.next-library-row')){
      const isDraft=wrapper.dataset.kind==='draft';
      const selected=wrapper.dataset.recordId===(isDraft?active.id:active.recordId);
      wrapper.classList.toggle('active',selected);
      wrapper.classList.toggle('is-dirty',isDraft||selected&&active.dirty);
      wrapper.querySelector('.next-library-item').setAttribute('aria-current',String(selected));
    }
  }
  function filter(){
    const term=query.value.trim().toLocaleLowerCase(),cutoff=period.value==='all'?null:Date.now()-Number(period.value)*86400000;
    const matches=item=>(item.title||'未命名乐谱').toLocaleLowerCase().includes(term)&&
      (cutoff===null||new Date(item.modifiedAt).getTime()>=cutoff);
    const compare=sort.value==='name'?(a,b)=>(a.title||'').localeCompare(b.title||'','zh-CN'):
      (a,b)=>(Date.parse(b.modifiedAt)||0)-(Date.parse(a.modifiedAt)||0)||(a.title||'').localeCompare(b.title||'','zh-CN');
    for(const [list,items,isDraft]of [[savedList,records,false],[draftList,drafts,true]]){
      const ordered=items.filter(matches).sort(compare);
      list.replaceChildren(...ordered.map(item=>row(item,isDraft)));
    }
    savedSection.hidden=kind==='draft'||!savedList.childElementCount;
    draftSection.hidden=kind==='saved'||!draftList.childElementCount;
    savedTitle.textContent=`已保存 · ${savedList.childElementCount}`;draftTitle.textContent=`本机暂存 · ${draftList.childElementCount}`;
    for(const b of filters.children)b.setAttribute('aria-pressed',String(b.dataset.libraryKind===kind));
    const found=(!savedSection.hidden?savedList.childElementCount:0)+(!draftSection.hidden?draftList.childElementCount:0);
    empty.hidden=found>0;
    const filtered=term||period.value!=='all'||kind!=='all';
    emptyTitle.textContent=filtered?'没有匹配的乐谱':'这里还没有乐谱';
    emptyText.textContent=filtered?'试试其他歌名，或调整筛选条件。':'新建一份编曲，或打开已有的乐谱文件。';
    count.textContent=`${records.length} 份乐谱 · ${drafts.length} 份暂存`;syncActive();
  }
  async function refresh(){
    const request=++requestId,top=scroll.scrollTop;status.textContent='正在读取乐谱库…';content.setAttribute('aria-busy','true');
    try{
      const result=await controller.load();if(request!==requestId)return;
      records=result.records;drafts=result.drafts;filter();scroll.scrollTop=top;
      footer.title=result.directory||'';status.textContent='';
    }catch(error){if(request===requestId)status.textContent=`读取失败：${error.message}，可点击下方刷新重试。`;}
    finally{if(request===requestId)content.setAttribute('aria-busy','false');}
  }
  const key=uiKey('tablens.librarySidebar.v1');
  function syncPane(){
    const files=!sidebar.hidden&&sidebar.dataset.pane==='files',measures=!sidebar.hidden&&sidebar.dataset.pane==='measures';
    $('#next-library-toggle')?.setAttribute('aria-pressed',String(files));
    $('#next-measures-toggle')?.setAttribute('aria-pressed',String(measures));
    try{localStorage.setItem(key,files?'open':measures?'measures':'closed');}catch{}
  }
  let initial;try{initial=localStorage.getItem(key);}catch{}
  new MutationObserver(syncPane).observe(sidebar,{attributes:true,attributeFilter:['hidden','data-pane']});
  if(initial==='open')queueMicrotask(()=>controller.show());else if(initial==='measures')queueMicrotask(()=>$('#measures-toggle').click());
  syncPane();
  return {refresh,syncActive};
}
