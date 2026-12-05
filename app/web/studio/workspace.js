// Recompose real controls; score editing, undo, file recovery and audio stay
// owned by their existing application handlers.
const $=selector=>document.querySelector(selector);
const box=(cls)=>{const n=document.createElement('div');n.className=cls;return n;};
function action(id,label,text=label){const b=document.createElement('button');b.type='button';b.id=id;b.textContent=text;b.setAttribute('aria-label',label);b.dataset.tip=label;return b;}
// app.js can publish readiness before Studio finishes mounting its controls.
let latestSeekState=null;
document.addEventListener('tablens:seek-state',event=>{latestSeekState={...event.detail};});
let activePopup=null;
function popup(toggle,panel){
  // A top-layer popover escapes the sidebar's overflow/backdrop-filter while
  // retaining the real controls, their ancestors, inherited theme and handlers.
  const native=typeof panel.showPopover==='function',home=panel.parentElement,next=panel.nextSibling;
  let opened=false,openedViewport='',openedScrolls=new Map();
  const viewportState=()=>[innerWidth,innerHeight,window.visualViewport?.width,window.visualViewport?.height,
    window.visualViewport?.offsetLeft,window.visualViewport?.offsetTop,window.visualViewport?.scale].join(',');
  const scrollState=node=>node===document?[scrollX,scrollY].join(','):[node.scrollLeft,node.scrollTop].join(',');
  function rememberPosition(){
    openedViewport=viewportState();openedScrolls=new Map([[document,scrollState(document)]]);
    for(let node=toggle.parentElement;node;node=node.parentElement)openedScrolls.set(node,scrollState(node));
  }
  panel.hidden=true;panel.classList.add('studio-popup');
  if(native)panel.setAttribute('popover','manual');
  if(!panel.id)panel.id='studio-popup-'+toggle.id;
  toggle.setAttribute('aria-controls',panel.id);toggle.setAttribute('aria-expanded','false');toggle.setAttribute('aria-haspopup','true');
  const items=()=>[...panel.querySelectorAll('button:not(:disabled),input:not(:disabled):not([type="hidden"]),select:not(:disabled),[tabindex="0"]')]
    .filter(item=>item.getClientRects().length&&!item.closest('[hidden]'));
  const close=(restore=false)=>{
    if(!opened&&panel.hidden)return;
    const focused=panel.contains(document.activeElement);
    opened=false;if(activePopup===close)activePopup=null;
    if(native&&panel.matches(':popover-open'))panel.hidePopover();
    panel.hidden=true;toggle.setAttribute('aria-expanded','false');
    if(!native&&panel.parentElement!==home)home.insertBefore(panel,next?.parentElement===home?next:null);
    if(restore&&focused&&toggle.isConnected&&!toggle.closest('[hidden]'))toggle.focus({preventScroll:true});
  };
  function place(){
    const viewport=window.visualViewport,left=viewport?.offsetLeft||0,top=viewport?.offsetTop||0;
    const width=viewport?.width||innerWidth,height=viewport?.height||innerHeight,edge=8,gap=7;
    const anchor=toggle.getBoundingClientRect();
    if(!toggle.isConnected||!anchor.width||!anchor.height||toggle.closest('[hidden]')||
      anchor.right<=left||anchor.left>=left+width||anchor.bottom<=top||anchor.top>=top+height){close();return false;}
    const minimum=panel.classList.contains('studio-technique-menu')?192:panel.classList.contains('studio-transport-menu')?220:205;
    panel.style.minWidth=Math.min(minimum,Math.max(0,width-edge*2))+'px';
    panel.style.maxWidth=Math.max(0,width-edge*2)+'px';
    panel.style.maxHeight=Math.max(0,height-edge*2)+'px';
    const rect=panel.getBoundingClientRect(),below=top+height-edge-anchor.bottom-gap,above=anchor.top-top-edge-gap;
    const preferAbove=panel.classList.contains('studio-transport-menu');
    const up=preferAbove?(above>=rect.height||above>=below):below<rect.height&&above>below;
    const wantedX=panel.classList.contains('studio-import-menu')?anchor.left:anchor.right-rect.width;
    panel.style.left=Math.max(left+edge,Math.min(wantedX,left+width-edge-rect.width))+'px';
    panel.style.top=Math.max(top+edge,Math.min(up?anchor.top-gap-rect.height:anchor.bottom+gap,top+height-edge-rect.height))+'px';
    return true;
  }
  function show(){
    activePopup?.();opened=true;activePopup=close;
    if(!native)document.body.append(panel); // Compatibility fallback; restore on close.
    panel.hidden=false;toggle.setAttribute('aria-expanded','true');
    if(native)panel.showPopover();
    if(place())items()[0]?.focus({preventScroll:true});
    rememberPosition();
  }
  toggle.addEventListener('click',()=>opened?close():show());
  panel.addEventListener('click',event=>{if(event.target.closest('button'))close(true);});
  document.addEventListener('pointerdown',event=>{if(opened&&!panel.contains(event.target)&&!toggle.contains(event.target))close();});
  document.addEventListener('focusin',event=>{if(opened&&!panel.contains(event.target)&&!toggle.contains(event.target))close();});
  document.addEventListener('keydown',event=>{
    if(opened&&event.key==='Escape'){event.preventDefault();event.stopPropagation();close(true);}
  },true);
  panel.addEventListener('keydown',event=>{
    // Native value editing in e.g. the capo input keeps its arrow keys.
    if(event.target.closest('input,select,textarea,[contenteditable="true"]')||!['ArrowDown','ArrowUp','Home','End'].includes(event.key))return;
    event.preventDefault();const available=items(),index=available.indexOf(document.activeElement);
    available[event.key==='Home'?0:event.key==='End'?available.length-1:(index+(event.key==='ArrowDown'?1:-1)+available.length)%available.length]?.focus({preventScroll:true});
  });
  document.addEventListener('scroll',event=>{
    if(!opened||panel.contains(event.target))return;
    // Revealing/focusing a sidebar can queue a scroll event before this menu
    // opens. Its position is already accounted for; only a new movement closes.
    if(openedScrolls.has(event.target)&&openedScrolls.get(event.target)===scrollState(event.target))return;
    close();
  },true);
  const viewportChanged=()=>{if(opened&&openedViewport!==viewportState())close();};
  window.addEventListener('resize',viewportChanged);
  window.visualViewport?.addEventListener('resize',viewportChanged);
  window.visualViewport?.addEventListener('scroll',viewportChanged);
  if(native)panel.addEventListener('toggle',()=>{if(opened&&!panel.matches(':popover-open'))close();});
  // Shared editor state may hide the toolbar, or the owning sidebar/panel may
  // close. Keep the top layer, hidden state and aria-expanded in agreement.
  new MutationObserver(()=>{
    if(opened&&(panel.hidden||!toggle.isConnected||toggle.closest('[hidden]')||!toggle.getClientRects().length))close();
    else if(!opened&&!panel.hidden)panel.hidden=true;
  }).observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden','data-layout','data-pane']});
  return close;
}

function setupPracticeViews(){
  // Move the original group, whose listener owns the saved practiceView. The
  // reader intentionally hides score-panel, so it cannot own the view switch.
  const control=$('#practice-view'),tools=box('studio-practice-tools');
  tools.setAttribute('aria-label','练习乐谱显示');control.setAttribute('aria-label','练习乐谱显示');
  const labels={reader:'原图',source:'原图＋TAB',tab:'仅 TAB'};
  const tips={reader:'连续显示原图谱行',source:'原图与可编辑六线谱对照',tab:'只显示紧凑六线谱'};
  const buttons=[...control.querySelectorAll('[data-practice-view]')];
  for(const button of buttons){
    button.textContent=labels[button.dataset.practiceView];button.dataset.tip=tips[button.dataset.practiceView];
  }
  tools.append(control);$('.document-bar').append(tools);
  control.addEventListener('keydown',event=>{
    if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)||!buttons.includes(event.target))return;
    event.preventDefault();const current=buttons.indexOf(event.target);
    const next=event.key==='Home'?0:event.key==='End'?buttons.length-1:(current+(event.key==='ArrowRight'?1:-1)+buttons.length)%buttons.length;
    buttons[next].click();buttons[next].focus({preventScroll:true});
  });

  // A discoverable settings entry delegates to that same control; no parallel
  // preference or score field is introduced. Shared layout.js persists it.
  const row=box('settings-row'),description=document.createElement('div'),label=document.createElement('label');
  const select=document.createElement('select');select.id='studio-default-practice-view';
  label.htmlFor=select.id;label.textContent='默认乐谱视图';
  const help=document.createElement('p');help.textContent='记住上次选择；也可在练习页顶部切换，不改变乐谱内容。';
  description.append(label,help);
  for(const[value,text]of Object.entries(labels)){
    const option=document.createElement('option');option.value=value;option.textContent=text;select.append(option);
  }
  row.append(description,select);$('#settings-practice').prepend(row);
  select.addEventListener('change',()=>buttons.find(button=>button.dataset.practiceView===select.value)?.click());
  const sync=()=>{select.value=buttons.find(button=>button.getAttribute('aria-pressed')==='true')?.dataset.practiceView||'reader';};
  sync();new MutationObserver(sync).observe(control,{attributes:true,subtree:true,attributeFilter:['aria-pressed']});
}

function setupSeek(progress,time){
  const range=document.createElement('input');range.type='range';range.id='studio-seek';
  range.min='0';range.max='1000';range.step='1';range.value='0';range.setAttribute('aria-label','播放进度');
  const preview=document.createElement('output');preview.id='studio-seek-preview';preview.className='studio-seek-preview';
  preview.hidden=true;preview.setAttribute('aria-hidden','true');document.body.append(preview);
  progress.append(range);progress.setAttribute('role','group');
  let live={total:0,time:0,enabled:false,reason:'设置完整音符和节奏后可定位',state:'stopped',...latestSeekState};
  let fraction=null,dragging=false,dirty=false,cancelled=false,pointer=null,pending=false,request=0,hovered=false;
  const clamp=value=>Math.max(0,Math.min(1,Number(value)||0));
  const clock=seconds=>{const value=Math.max(0,Math.floor(Number(seconds)||0));return Math.floor(value/60)+':'+String(value%60).padStart(2,'0');};
  const actualFraction=()=>live.total>0?clamp(live.time/live.total):0;
  function paint(){
    const value=fraction??actualFraction(),seconds=value*live.total,label=clock(seconds)+' / '+clock(live.total);
    range.value=String(Math.round(value*1000));progress.style.setProperty('--seek-progress',value*100+'%');
    range.disabled=!live.enabled||!(live.total>0);progress.dataset.disabled=String(range.disabled);
    progress.setAttribute('aria-busy',String(pending));progress.tabIndex=range.disabled?0:-1;
    const reason=live.reason||'当前乐谱暂不能定位';
    progress.setAttribute('aria-label',range.disabled?'播放进度：'+reason:'播放进度');
    if(range.disabled)progress.dataset.tip=reason;else delete progress.dataset.tip;
    range.setAttribute('aria-valuetext',range.disabled?reason:label);
    range.title=range.disabled?reason:'';
    // The shared app keeps this same node. Reapply a drag preview after each
    // playback event so its clock cannot overwrite the user's pending position.
    time.textContent=label;preview.textContent=label;
    preview.hidden=range.disabled||!(dragging||pending||hovered||document.activeElement===range);
    if(!preview.hidden){
      const rect=range.getBoundingClientRect(),tip=preview.getBoundingClientRect();
      preview.style.left=Math.max(8,Math.min(innerWidth-tip.width-8,rect.right-tip.width))+'px';
      preview.style.top=Math.max(8,rect.top-tip.height-7)+'px';
    }
  }
  function cancel(){
    if(!dragging&&!dirty)return;
    cancelled=true;dragging=false;dirty=false;fraction=null;paint();
  }
  async function submit(){
    if(cancelled||!dirty||range.disabled)return;
    const value=clamp(fraction??Number(range.value)/1000),generation=++request;
    dirty=false;dragging=false;pending=true;fraction=value;paint();
    const detail={fraction:value,promise:null};
    document.dispatchEvent(new CustomEvent('tablens:seek-request',{detail}));
    try{await detail.promise;}catch{/* app.js owns the error notification. */}
    finally{if(generation===request){pending=false;fraction=null;paint();}}
  }
  function receive(next){
    const invalidated=next.reset===true||next.enabled===false||Number.isFinite(next.total)&&next.total!==live.total||
      next.scoreId!==undefined&&next.scoreId!==live.scoreId;
    if(invalidated){cancel();request++;pending=false;dirty=false;fraction=null;}
    live={...live,...next};live.total=Math.max(0,Number(live.total)||0);live.time=Math.max(0,Number(live.time)||0);paint();
  }
  range.addEventListener('pointerdown',event=>{
    if(range.disabled||event.button!==0)return;
    // Confirm an inline fret / tempo field before this new scrub begins.
    // Its blur handler can commit, stop playback and publish reset:true. If
    // dragging were already set, that legitimate edit reset would cancel the
    // very first track click before the native range processes it.
    const active=document.activeElement;
    if(active!==range&&active?.matches('input,textarea,select,[contenteditable="true"]'))active.blur();
    if(range.disabled)return;
    cancelled=false;dragging=true;dirty=true;pointer=event.pointerId;fraction=Number(range.value)/1000;
    range.setPointerCapture?.(pointer);paint();
  });
  range.addEventListener('input',()=>{
    if(cancelled||range.disabled){paint();return;}
    dirty=true;fraction=clamp(Number(range.value)/1000);paint();
  });
  range.addEventListener('change',()=>{void submit();});
  range.addEventListener('pointerup',event=>{
    if(pointer!==event.pointerId)return;
    pointer=null;if(cancelled){cancelled=false;dirty=false;fraction=null;paint();return;}
    void submit();
  });
  range.addEventListener('pointercancel',()=>{cancel();pointer=null;});
  range.addEventListener('keydown',event=>{
    if(event.key==='Escape'&&(dragging||dirty)){
      event.preventDefault();event.stopPropagation();cancel();return;
    }
    if(range.disabled||!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
    event.preventDefault();cancelled=false;
    fraction=event.key==='Home'?0:event.key==='End'?1:clamp((fraction??actualFraction())+(event.key==='ArrowRight'?1:-1)*(event.shiftKey?10:5)/live.total);
    dirty=true;paint();void submit();
  });
  range.addEventListener('pointerenter',()=>{hovered=true;paint();});
  range.addEventListener('pointerleave',()=>{hovered=false;paint();});
  range.addEventListener('focus',paint);range.addEventListener('blur',()=>{cancel();paint();});
  window.addEventListener('blur',cancel);
  window.addEventListener('resize',()=>{cancel();preview.hidden=true;});
  document.addEventListener('tablens:seek-state',event=>receive(event.detail));
  document.addEventListener('tablens:playback-view',event=>{
    const view=event.detail.view;
    receive({time:view.time,state:view.state,...(view.total>0?{total:view.total}:{})});
  });
  paint();
}

export function setupStudioWorkspace(){
  const requiredIds=[...document.querySelectorAll('[id]')].map(node=>node.id);
  // A full library dock replaces the narrow command rail.
  const brandbar=box('studio-brandbar');$('.brand').before(brandbar);
  const toggle=$('#next-library-toggle');toggle.classList.add('studio-dock-toggle');toggle.setAttribute('aria-label','展开或收起乐谱库');
  brandbar.append(toggle,$('.brand'));
  const old=$('#next-legacy');old.replaceChildren(document.createTextNode('第二版 ↗'));old.className='studio-version-link';
  $('.next-library-footer').prepend(old);
  const imports=box('studio-popup-anchor'),menu=box('studio-import-menu'),importButton=action('studio-import-toggle','导入文件或谱图','导入 ▾');
  const actions=$('.next-library-actions');
  for(const button of [...actions.querySelectorAll('button')].slice(1)){
    button.className='studio-menu-action';const label=document.createElement('span');label.textContent=button.getAttribute('aria-label');button.append(label);menu.append(button);
  }
  imports.append(importButton,menu);actions.append(imports);popup(importButton,menu);

  // The score owns its title and view tools, eliminating a duplicate title row.
  const identity=$('.score-identity');identity.classList.add('studio-score-identity');
  const scoreHead=$('.score-panel>.panel-heading');scoreHead.querySelector('h1').parentElement.replaceWith(identity);
  const views=$('.heading-right');views.classList.add('studio-score-views');
  const history=scoreHead.querySelector('.history-actions');history.prepend(views);
  setupPracticeViews();
  const more=box('studio-popup-anchor'),viewMenu=box('studio-view-menu'),moreButton=action('studio-view-more','谱面显示与布局','⋯');
  for(const id of ['next-rhythm-style','score-density-toggle','dock-layout-preset','score-help'])if($('#'+id))viewMenu.append($('#'+id));
  more.append(moreButton,viewMenu);history.append(more);popup(moreButton,viewMenu);
  $('#undo').setAttribute('aria-label','撤销');$('#redo').setAttribute('aria-label','重做');

  // Basic note properties remain pinned while technique details scroll below.
  const editor=$('.editor-panel'),content=$('.editor-content'),basic=box('studio-basics');basic.id='studio-basics';
  const page=$('#editor-note');
  for(const selector of ['#note-form','.editor-actions']){
    const n=page.querySelector(selector);if(n)basic.append(n);
  }
  content.before(basic);
  const effectHead=box('studio-effects-head');effectHead.innerHTML='<strong>演奏技巧</strong>';
  const effectAnchor=box('studio-popup-anchor'),effectButton=action('studio-techniques-toggle','添加或编辑演奏技巧','＋ 添加');
  const toolbar=$('.editor-effect-toolbar');toolbar.classList.add('studio-technique-menu');toolbar.removeAttribute('hidden');
  effectAnchor.append(effectButton,toolbar);effectHead.append(effectAnchor);content.before(effectHead);
  const closeEffects=popup(effectButton,toolbar);
  const empty=document.createElement('p');empty.className='studio-techniques-empty';empty.textContent='用“添加”设置击勾弦、滑弦、倚音或推弦。';page.prepend(empty);
  const handle=editor.querySelector('.panel-dock-handle');if(handle)$('.studio-selection').append(handle);
  const preview=$('#preview');preview.classList.add('studio-preview');preview.textContent='♪ 试听';$('.studio-selection').append(preview);
  const update=()=>{
    const noteTab=!page.hidden;basic.hidden=!noteTab;effectHead.hidden=!noteTab;
    if(!noteTab)closeEffects();
    if(effectButton.getAttribute('aria-expanded')!=='true')toolbar.hidden=true;
    const hide=!!page.querySelector('.effect-section.has-effect,.effect-section[open]');if(empty.hidden!==hide)empty.hidden=hide;
  };
  new MutationObserver(update).observe($('.editor-tabs'),{attributes:true,subtree:true,attributeFilter:['aria-selected']});
  new MutationObserver(update).observe(page,{attributes:true,subtree:true,attributeFilter:['class','open','hidden']});update();

  // Transport hierarchy: playback, timing, tempo, volume, then less-used tools.
  const controls=$('.practice-controls'),playback=box('studio-playback'),time=box('studio-timing'),settings=box('studio-transport-settings');
  const originalControls=[...controls.children];controls.append(playback,time,settings);
  playback.append($('#play'));
  $('#play-selected').setAttribute('aria-label','从当前选中位置播放');$('#play-selected').dataset.tip='从当前选中位置播放';$('#play-selected').textContent='从选中位置播放';
  $('#stop').setAttribute('aria-label','停止');$('#stop').dataset.tip='停止';
  $('#stop').textContent='停止并回到开头';
  const state=()=>{$('#play').dataset.state=$('#play').textContent.includes('暂停')?'playing':'stopped';$('#play').setAttribute('aria-label',$('#play').textContent.replace(/[▶Ⅱ]/g,'').trim());};
  new MutationObserver(state).observe($('#play'),{childList:true});state();
  const progress=box('studio-progress');setupSeek(progress,$('#play-time'));
  time.append($('#play-time'),progress);
  const tempo=$('#tempo').closest('label');tempo.classList.add('studio-tempo');
  const speed=$('#speed').closest('label');speed.classList.add('studio-speed');$('#speed').setAttribute('aria-label','练习速度');
  const loop=$('#loop').closest('label');loop.classList.add('studio-loop-control');loop.dataset.tip='循环练习';$('#loop').setAttribute('aria-label','循环练习');
  const moreTransport=box('studio-popup-anchor'),transportButton=action('studio-transport-more','播放与练习设置','⋯'),transportMenu=box('studio-transport-menu');
  transportMenu.append($('#play-selected'),$('#stop'),$('#capo').closest('label'),$('#amp-open'),$('#practice-settings'));
  moreTransport.append(transportButton,transportMenu);popup(transportButton,transportMenu);
  settings.append(tempo,speed,loop,moreTransport,$('#next-fullscreen'));
  const volume=$('.volume-controls');
  // Controls added by instrument/amp modules remain available in the menu.
  for(const node of originalControls)if(node.parentElement===controls&&node!==volume)transportMenu.append(node);
  controls.replaceChildren(playback,time,...(volume?[volume]:[]),settings);
  document.addEventListener('tablens:playback-view',event=>{
    state();
  });
  const missing=requiredIds.filter(id=>!document.getElementById(id));
  if(missing.length)throw new Error('Studio layout lost controls: '+missing.join(', '));
}
