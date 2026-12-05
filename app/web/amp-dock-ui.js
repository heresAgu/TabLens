import {ELECTRIC_MODELS,ELECTRIC_SOURCE_INFO,PICKUP_NAMES,sourcesForModel,sourceForModel} from './electric-sources.js';
import {ampSettings,AMP_STYLES,ampDefaults,isNeuralAmp,isStudioAmp,ampSource,AMP_SOURCES,
  ampCabinet,AMP_CABINETS,ampSpace,ampTone,ampLevel,ampEffects,ampChorus,AMP_PRESETS,STUDIO_PRESETS} from './amp-settings.js';
import {createToneLibrary,toneParameters,sameTone} from './tone-library.js';
import {uiKey,interfaceName,isWebEdition} from './ui-context.js';

export function setupElectricAmp({getScore,instruments,layout,onChange,onSaveSong=()=>{},onInstrumentChange=()=>{},onLoopSelection=()=>{}}){
  const $=id=>document.getElementById(id),panel=$('electric-amp-panel'),workspace=document.querySelector('.workspace');
  workspace.append(panel);
  const buttons=[$('amp-open'),$('amp-open-practice')],library=createToneLibrary(),preferencesKey=uiKey('tablens.toneLayout.v1');
  const defaultScoreHeight=interfaceName==='next'?220:180;
  let staged=null,owner=null,activeOwner=null,meterFrame=null,browserTab='builtin',browserVisible=true,scoreHeight=defaultScoreHeight,browserSignature='',nameTask=null;
  try{const saved=JSON.parse(localStorage.getItem(preferencesKey)||'{}');scoreHeight=saved.scoreHeight??defaultScoreHeight;browserVisible=saved.browserVisible!==false;browserTab=saved.browserTab==='user'?'user':'builtin';}catch{}
  const comparisons=new Map(),current=()=>staged??ampSettings(getScore()?.electricAmp),canEdit=()=>instruments.canUseAmp();
  const message=text=>{$('amp-message').textContent=text;};
  const upgrade=value=>({...value,engine:'studio-v1',style:isNeuralAmp(value)?'overdrive':value.style});
  const recommended=()=>Object.entries(STUDIO_PRESETS).map(([id,value])=>({id,...value,settings:{...value.settings,
    source:instruments.canUseAmpSource?.(value.settings.source)?value.settings.source:'electric-direct'}}));
  const allPresets=()=>[...recommended(),...library.presets];
  const selectedPreset=()=>allPresets().find(p=>p.id===current().presetRef?.id)??allPresets().find(p=>sameTone(p.settings,current()));
  const selectedUser=()=>library.presets.find(p=>p.id===current().presetRef?.id);
  const comparison=()=>{
    const score=getScore();if(!score)return null;
    if(!comparisons.has(score.id)){const value=ampSettings(score.electricAmp);comparisons.set(score.id,{active:'a',a:value,b:structuredClone(value)});}
    return comparisons.get(score.id);
  };
  const flush=()=>{
    const score=getScore(),value=staged,identifier=owner;staged=null;owner=null;
    if(value&&score?.id===identifier&&score.instrument==='electric'&&JSON.stringify(score.electricAmp)!==JSON.stringify(value))onChange(value);
  };
  const persist=()=>{try{localStorage.setItem(preferencesKey,JSON.stringify({scoreHeight,browserVisible,browserTab}));}catch{}};
  const resize=()=>{
    scoreHeight=Math.max(140,Math.min(Number.isFinite(scoreHeight)?scoreHeight:180,Math.max(140,workspace.clientHeight-290)));
    workspace.style.setProperty('--tone-score-height',scoreHeight+'px');
  };
  const installed=id=>instruments.canUseAmpSource?.(id)??id==='electric-direct';
  for(const [model,name] of Object.entries(ELECTRIC_MODELS))$('amp-guitar').append(new Option(name,model));
  const syncPickups=()=>{
    const source=ampSource(current()),info=ELECTRIC_SOURCE_INFO[source],model=$('amp-guitar'),pickup=$('amp-source');
    model.value=info.model;
    for(const option of model.options){
      const usable=sourcesForModel(option.value).some(([id])=>installed(id));
      option.disabled=!usable;option.textContent=ELECTRIC_MODELS[option.value]+(usable?'':'（未安装）');
    }
    if(pickup.dataset.model!==info.model){
      pickup.replaceChildren(...sourcesForModel(info.model).map(([id,value])=>new Option(PICKUP_NAMES[value.pickup],id)));
      pickup.dataset.model=info.model;
    }
    for(const option of pickup.options){option.disabled=!installed(option.value);option.textContent=PICKUP_NAMES[ELECTRIC_SOURCE_INFO[option.value].pickup]+(option.disabled?'（未安装）':'');}
    pickup.value=source;
  };
  const renderBrowser=()=>{
    const chosen=selectedPreset()?.id,key=JSON.stringify([browserTab,$('amp-preset-query').value,chosen,library.presets.map(p=>[p.id,p.name,p.revision]),canEdit(),library.ready]);
    if(key===browserSignature)return;browserSignature=key;
    for(const [id,tab] of [['amp-builtins-tab','builtin'],['amp-user-tab','user']])$(id).setAttribute('aria-selected',String(tab===browserTab));
    const list=$('amp-preset-list'),scroll=list.scrollTop;list.replaceChildren();list.setAttribute('aria-labelledby',browserTab==='user'?'amp-user-tab':'amp-builtins-tab');
    const query=$('amp-preset-query').value.trim().toLocaleLowerCase(),source=browserTab==='user'?library.presets:recommended();
    const groups=browserTab==='user'?[['',source]]:[['清音',source.filter(p=>p.settings.style==='clean')],['过载',source.filter(p=>p.settings.style==='overdrive')],['失真',source.filter(p=>p.settings.style==='rock')]];
    let count=0;
    for(const [name,items] of groups){
      const values=items.filter(p=>(p.name+' '+(AMP_STYLES[p.settings.style]??'')).toLocaleLowerCase().includes(query));if(!values.length)continue;
      let container=list;
      if(name){const group=document.createElement('details');group.open=true;const summary=document.createElement('summary');summary.textContent=name;group.append(summary);list.append(group);container=group;}
      for(const preset of values){
        count++;const button=document.createElement('button');button.type='button';button.className='tone-preset';button.dataset.presetId=preset.id;
        button.setAttribute('aria-pressed',String(chosen===preset.id));button.disabled=!canEdit();
        const title=document.createElement('span');title.textContent=preset.name;const detail=document.createElement('small');detail.textContent=AMP_STYLES[preset.settings.style];
        button.title='应用到本曲；乐谱保存独立参数';button.append(title,detail);button.addEventListener('click',()=>applyPreset(preset.id));container.append(button);
      }
    }
    if(!count){const empty=document.createElement('p');empty.className='tone-empty';empty.textContent=query?'没有匹配的音色':library.ready?'还没有我的音色。调好后点“另存为我的音色”。':'正在读取本机音色库…';list.append(empty);}
    list.scrollTop=scroll;
  };
  const draw=()=>{
    const score=getScore(),value=current(),available=canEdit(),effects=ampEffects(value),chorus=ampChorus(value),tone=ampTone(value),preset=selectedPreset(),user=selectedUser();
    $('amp-current-song').textContent=score?.title??'当前乐谱';$('amp-enable-electric').hidden=score?.instrument==='electric';
    $('amp-enable-electric').disabled=!(instruments.canUseElectric?.()??available);$('amp-controls').disabled=!available;
    const adjusted=preset&&!sameTone(preset.settings,value),old=!isStudioAmp(value),origin=preset?.name??value.presetRef?.name;
    $('amp-current-preset').textContent=origin?`${origin}${adjusted?' · 已调整':''}${!preset?' · 独立副本':''}`:old?'旧版音色 · 保留原设置':'独立音色';
    $('amp-update-preset').hidden=!user;$('amp-update-preset').disabled=!available||!library.ready||!adjusted;
    $('amp-save-preset').disabled=!available||!library.ready;
    for(const id of ['amp-rename-preset','amp-delete-preset'])$(id).disabled=!user||!library.ready;
    $('amp-reset').disabled=!available||!preset||!adjusted;
    $('amp-song-save-state').textContent=$('save-status').textContent;
    $('amp-import-presets').disabled=!library.ready;$('amp-export-presets').disabled=!library.ready||!library.presets.length;
    $('amp-library-status').textContent=library.ready?`${library.presets.length} 个我的音色 · ${isWebEdition?'当前浏览器保存':'本机保存'}`:'音色库未连接，仍可调整并保存乐谱';
    $('amp-library-status').title=library.directory;
    for(const effect of ['chorus','delay','reverb'])panel.querySelector(`[data-effect="${effect}"]`).dataset.enabled=String(effect==='chorus'?chorus.enabled:effects[effect].enabled);

    syncPickups();
    for(const [name,number]of Object.entries({...tone,level:ampLevel(value),drive:value.drive})){
      $('amp-'+name).value=number;$('amp-'+name+'-value').value=String(number/10);
    }
    $('amp-brightness').value=value.brightness;$('amp-brightness-value').value=String(value.brightness);
    $('amp-brightness').disabled=isStudioAmp(value);
    $('amp-brightness').title=isStudioAmp(value)?'新调音台使用高频和临场感旋钮；此项仅用于旧版音色':'';
    for(const button of panel.querySelectorAll('[data-amp-style]')){
      button.setAttribute('aria-pressed',String(button.dataset.ampStyle===value.style));
      button.disabled=isNeuralAmp({style:button.dataset.ampStyle})&&!(instruments.canUseNeuralAmp?.()??false);
    }
    $('amp-enabled').checked=value.ampEnabled??true;
    $('amp-enabled').disabled=isNeuralAmp(value);$('amp-chorus-enabled').disabled=isNeuralAmp(value);
    $('amp-chorus-enabled').title=isNeuralAmp(value)?'此固定采集音色暂不支持合唱；可使用调音台预设':'';
    for(const name of ['drive','bass','middle','treble','presence'])$('amp-'+name).disabled=isStudioAmp(value)&&value.ampEnabled===false;
    $('amp-cabinet').value=ampCabinet(value);
    $('amp-cabinet').querySelector('[value="modern"]').disabled=!(instruments.canUseModernCabinet?.()||instruments.canUseNeuralAmp?.());
    $('amp-cabinet').querySelector('[value="none"]').disabled=isNeuralAmp(value);
    const space=ampSpace(value);$('amp-space-enabled').checked=space.enabled;$('amp-space-amount').value=space.amount;
    $('amp-space-value').value=String(space.amount);$('amp-space-amount').disabled=!space.enabled;
    $('amp-legacy-space').hidden=!!(value.delay||value.reverb);
    $('amp-delay-enabled').checked=effects.delay.enabled;$('amp-reverb-enabled').checked=effects.reverb.enabled;$('amp-chorus-enabled').checked=chorus.enabled;
    for(const [name,number,unit]of [['delay-time',effects.delay.timeMs,' ms'],['delay-feedback',effects.delay.feedback,'%'],
      ['delay-mix',effects.delay.mix,'%'],['reverb-mix',effects.reverb.mix,'%'],['chorus-mix',chorus.mix,'%'],
      ['chorus-rate',chorus.rateHz,' Hz'],['chorus-depth',chorus.depth,'%']]){
      $('amp-'+name).value=number;$('amp-'+name+'-value').value=number+unit;
      $('amp-'+name).disabled=name.startsWith('delay')?!effects.delay.enabled:name.startsWith('chorus')?!chorus.enabled:!effects.reverb.enabled;
    }
    $('amp-captures').hidden=isStudioAmp(value);
    $('amp-pack-status').hidden=instruments.canUseNeuralAmp?.()??false;
    const summary=`${AMP_STYLES[value.style]} · ${AMP_SOURCES[ampSource(value)]} · ${AMP_CABINETS[ampCabinet(value)]}`;
    $('amp-summary').textContent=summary;
    for(const button of buttons){button.hidden=false;button.disabled=false;button.title='调整本曲音色 · '+summary;button.textContent='调音台';button.removeAttribute('aria-haspopup');}
    $('amp-availability').textContent=available?(!(instruments.canUseAmpSource?.(ampSource(value))??true)?'此谱音源未安装，暂用原版 Direct。':''):
      score?.instrument!=='electric'?'此模式用于电吉他，请先切换音源。':'请先安装电吉他音源。';
    if(available&&instruments.ampSourceStatus?.())$('amp-availability').textContent=instruments.ampSourceStatus();
    const ab=comparison();if(ab){for(const id of ['a','b'])$('amp-slot-'+id).setAttribute('aria-pressed',String(ab.active===id));$('amp-copy-slot').textContent='复制到 '+(ab.active==='a'?'B':'A');}
    for(const id of ['amp-slot-a','amp-slot-b','amp-copy-slot'])$(id).disabled=!available;
    renderBrowser();
  };
  const preview=value=>{
    if(!canEdit())return;staged=ampSettings(value);owner=getScore()?.id;
    const ab=comparison();if(ab)ab[ab.active]=structuredClone(staged);instruments.previewAmp(staged);draw();
  };
  const applyPreset=id=>{
    const preset=allPresets().find(p=>p.id===id);if(!preset)return;
    preview({...structuredClone(preset.settings),presetRef:{id:preset.id,name:preset.name}});flush();
    message('已应用到本曲；Ctrl+S 保存乐谱。内置预设和其他歌曲保持各自参数。');
  };
  const meter=()=>{
    if(panel.hidden){meterFrame=null;return;}
    const peak=instruments.ampPeak?.()??0,db=peak>0?20*Math.log10(peak):-60;
    $('amp-meter-fill').style.width=Math.max(0,Math.min(100,(db+60)/60*100))+'%';$('amp-meter-fill').classList.toggle('hot',peak>.85);
    $('amp-meter-label').textContent=peak>.85?'输出偏高':'输出';meterFrame=requestAnimationFrame(meter);
    if(canEdit()){const notice=instruments.ampSourceStatus?.()??'';if(notice||(instruments.canUseAmpSource?.(ampSource(current()))??true))$('amp-availability').textContent=notice;}
  };
  const syncMode=()=>{
    const open=layout.getMode()==='tone';if(!open)flush();panel.hidden=!open;separator.hidden=!open;
    for(const button of buttons)button.setAttribute('aria-expanded',String(open));
    resize();if(open&&!meterFrame)meter();
  };
  const open=()=>{document.querySelector('#practice-dialog')?.close();flush();layout.setMode('tone');draw();syncMode();};
  const close=()=>{flush();layout.exitTone();};
  for(const button of buttons)button.addEventListener('click',open);
  $('amp-close').addEventListener('click',close);$('amp-enable-electric').addEventListener('click',()=>{flush();onInstrumentChange('electric');});
  $('amp-loop-selection').addEventListener('click',()=>{flush();onLoopSelection();});
  $('amp-song-save').addEventListener('click',async()=>{flush();try{await onSaveSong();message('已随乐谱保存本曲音色。');}catch(error){message(error.message);}});
    for(const name of ['drive','brightness','bass','middle','treble','presence','level']){
    const control=$('amp-'+name);control.addEventListener('input',()=>{
      const value=current(),number=Number(control.value);preview(['drive','brightness','level'].includes(name)?{...value,[name]:number}:{...value,tone:{...ampTone(value),[name]:number}});
    });control.addEventListener('change',flush);
  }
  const changeSource=id=>{
    if(!id||!installed(id)){draw();return;}
    preview({...current(),source:id});flush();message('已选择 '+AMP_SOURCES[id]+'；准备好后用于后续起音，当前进度保持。');
  };
  $('amp-source').addEventListener('change',()=>changeSource($('amp-source').value));
  $('amp-guitar').addEventListener('change',()=>changeSource(sourceForModel($('amp-guitar').value,ampSource(current()),installed)));
  $('amp-enabled').addEventListener('change',()=>{preview({...upgrade(current()),ampEnabled:$('amp-enabled').checked});flush();});
  $('amp-cabinet').addEventListener('change',()=>{const cabinet=$('amp-cabinet').value;preview({...((cabinet==='none')?upgrade(current()):current()),cabinet});flush();});
  for(const button of panel.querySelectorAll('[data-amp-style]'))button.addEventListener('click',()=>{
    const style=button.dataset.ampStyle;if(style===current().style)return;
    preview(isNeuralAmp({style})?ampDefaults(style):isNeuralAmp(current())?{...ampDefaults(style),engine:'studio-v1',source:ampSource(current())}:{...current(),style});flush();
  });
  for(const effect of ['delay','reverb','chorus'])$('amp-'+effect+'-enabled').addEventListener('change',()=>{
    const value=effect==='chorus'?upgrade(current()):current(),fields=effect==='chorus'?ampChorus(value):ampEffects(value)[effect];
    preview({...value,[effect]:{...fields,enabled:$('amp-'+effect+'-enabled').checked}});flush();
  });
  for(const [name,effect,key]of [['delay-time','delay','timeMs'],['delay-feedback','delay','feedback'],['delay-mix','delay','mix'],
    ['reverb-mix','reverb','mix'],['chorus-mix','chorus','mix'],['chorus-rate','chorus','rateHz'],['chorus-depth','chorus','depth']]){
    const control=$('amp-'+name);control.addEventListener('input',()=>{
      const value=effect==='chorus'?upgrade(current()):current(),fields=effect==='chorus'?ampChorus(value):ampEffects(value)[effect];
      preview({...value,[effect]:{...fields,[key]:Number(control.value)}});
    });control.addEventListener('change',flush);
  }
  $('amp-space-enabled').addEventListener('change',()=>{preview({...current(),space:{...ampSpace(current()),enabled:$('amp-space-enabled').checked}});flush();});
  $('amp-space-amount').addEventListener('input',()=>preview({...current(),space:{...ampSpace(current()),amount:Number($('amp-space-amount').value)}}));$('amp-space-amount').addEventListener('change',flush);
  for(const slot of ['a','b'])$('amp-slot-'+slot).addEventListener('click',()=>{
    flush();const ab=comparison();if(!ab||ab.active===slot)return;ab[ab.active]=ampSettings(getScore().electricAmp);ab.active=slot;preview(structuredClone(ab[slot]));flush();draw();
  });
  $('amp-copy-slot').addEventListener('click',()=>{flush();const ab=comparison();if(!ab)return;const other=ab.active==='a'?'b':'a';ab[other]=ampSettings(current());message('已复制到 '+other.toUpperCase()+'，可以切过去单独调整。');});

  const refresh=async()=>{try{await library.load();browserSignature='';draw();}catch(error){message(error.message+(isWebEdition?'；请检查浏览器是否允许本站保存数据。':'；请确认本机服务已更新并重新启动。'));draw();}};
  const afterLibraryError=async error=>{await library.refresh().catch(()=>{});browserSignature='';draw();message(error.message);};
  const nameDialog=kind=>{
    flush();const user=selectedUser();if(kind==='rename'&&!user)return;
    nameTask={kind,user,scoreId:getScore()?.id,settings:ampSettings(current())};
    $('tone-name-title').textContent=kind==='rename'?'重命名我的音色':'保存我的音色';
    $('tone-name').value=kind==='rename'?user.name:(getScore()?.title??'我的电吉他音色').slice(0,24);
    $('tone-name-error').textContent='';$('tone-name-dialog').showModal();$('tone-name').select();
  };
  $('amp-save-preset').addEventListener('click',()=>nameDialog('new'));
  $('amp-rename-preset').addEventListener('click',()=>nameDialog('rename'));
  $('tone-name-cancel').addEventListener('click',()=>$('tone-name-dialog').close());
  $('tone-name-form').addEventListener('submit',async event=>{
    event.preventDefault();const task=nameTask,name=$('tone-name').value.trim();if(!task||!name)return;
    $('tone-name-confirm').disabled=true;$('tone-name-cancel').disabled=true;
    try{
      const preset=await library.save(name,task.kind==='rename'?task.user.settings:task.settings,task.kind==='rename'?task.user:undefined);
      if(task.kind==='new'&&getScore()?.id===task.scoreId&&sameTone(current(),task.settings)){
        preview({...current(),presetRef:{id:preset.id,name:preset.name}});flush();
      }
      $('tone-name-dialog').close();browserTab='user';browserSignature='';persist();draw();message(task.kind==='rename'?'已重命名；各首歌曲的音色参数不变。':'已保存到本机音色库；本曲参数仍随乐谱保存。');
    }catch(error){$('tone-name-error').textContent=error.message;await library.refresh().catch(()=>{});draw();}
    finally{$('tone-name-confirm').disabled=false;$('tone-name-cancel').disabled=false;}
  });
  $('tone-name-dialog').addEventListener('cancel',event=>{if($('tone-name-confirm').disabled)event.preventDefault();});
  $('amp-update-preset').addEventListener('click',async()=>{
    flush();const user=selectedUser();if(!user)return;const value=ampSettings(current());$('amp-update-preset').disabled=true;
    try{await library.save(user.name,value,user);draw();message('已更新“'+user.name+'”；其他歌曲保留各自的音色副本。');}catch(error){await afterLibraryError(error);}
  });
  $('amp-delete-preset').addEventListener('click',async()=>{
    const user=selectedUser();if(!user||!confirm('删除音色库中的“'+user.name+'”？已保存歌曲中的参数会保留。'))return;
    try{await library.remove(user);draw();message('已移入音色库回收站；本曲音色保留。');}catch(error){await afterLibraryError(error);}
  });
  for(const [id,tab] of [['amp-builtins-tab','builtin'],['amp-user-tab','user']])$(id).addEventListener('click',()=>{browserTab=tab;persist();renderBrowser();});
  $('amp-preset-query').addEventListener('input',renderBrowser);$('amp-library-refresh').addEventListener('click',refresh);
  $('amp-reset').addEventListener('click',()=>{const preset=selectedPreset();if(preset)applyPreset(preset.id);});
  $('amp-export-presets').addEventListener('click',()=>{
    const value={schema:'tablens.tones',version:1,presets:library.presets.map(({id,name,settings})=>({id,name,settings}))};
    const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:'application/json'})),a=document.createElement('a');
    a.href=url;a.download='我的音色.tablens-tones.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  });
  $('amp-import-presets').addEventListener('click',()=>$('amp-preset-file').click());
  $('amp-preset-file').addEventListener('change',async event=>{
    const file=event.target.files[0];event.target.value='';if(!file)return;let imported=0;
    try{
      if(file.size>1000000)throw Error('音色文件不能超过1 MB');const data=JSON.parse(await file.text());
      const items=data.schema==='tablens.tones'&&data.version===1?data.presets:data.schema==='tablens.tone'&&data.version===1?[data]:null;
      if(!Array.isArray(items)||!items.length||items.length>200)throw Error('请选择有效的 TabLens 音色文件（最多200个音色）');
      for(const item of items){if(typeof item?.name!=='string'||!item.name.trim()||item.name.length>24)throw Error('音色名称无效');toneParameters(item.settings);}
      for(const item of items){if(library.presets.some(p=>p.name===item.name&&sameTone(p.settings,item.settings)))continue;await library.save(item.name,item.settings);imported++;}
      browserTab='user';persist();draw();message(`已导入 ${imported} 个音色；相同名称和参数的条目已跳过。`);
    }catch(error){draw();message(`导入中止，已导入 ${imported} 个：${error.message}`);}
  });
  const separator=document.createElement('div');separator.id='tone-score-resizer';separator.tabIndex=0;separator.setAttribute('role','separator');
  separator.setAttribute('aria-label','调整六线谱高度');separator.setAttribute('aria-orientation','horizontal');workspace.append(separator);
  separator.addEventListener('pointerdown',event=>{
    if(event.button!==0)return;event.preventDefault();const start=event.clientY,initial=scoreHeight;separator.setPointerCapture(event.pointerId);
    const move=next=>{scoreHeight=initial+start-next.clientY;resize();};
    const end=()=>{separator.removeEventListener('pointermove',move);separator.removeEventListener('pointerup',end);separator.removeEventListener('pointercancel',end);persist();};
    separator.addEventListener('pointermove',move);separator.addEventListener('pointerup',end);separator.addEventListener('pointercancel',end);
  });
  separator.addEventListener('keydown',event=>{if(['ArrowUp','ArrowDown'].includes(event.key)){event.preventDefault();event.stopPropagation();scoreHeight+=event.key==='ArrowUp'?20:-20;resize();persist();}});
  const syncBrowserVisibility=()=>{panel.dataset.browser=String(browserVisible);$('amp-browser').hidden=!browserVisible;$('amp-browser-toggle').setAttribute('aria-expanded',String(browserVisible));};
  $('amp-browser-toggle').addEventListener('click',()=>{browserVisible=!browserVisible;syncBrowserVisibility();persist();});syncBrowserVisibility();
  document.addEventListener('pointerdown',event=>{if(staged&&!panel.contains(event.target))flush();},true);
  document.addEventListener('keydown',event=>{
    if((event.ctrlKey||event.metaKey)&&['s','z','y'].includes(event.key.toLowerCase()))flush();
    if(event.key==='Escape'&&!panel.hidden&&panel.contains(event.target)&&!$('tone-name-dialog').open){close();event.preventDefault();}
  },true);
  new MutationObserver(()=>{$('amp-song-save-state').textContent=$('save-status').textContent;}).observe($('save-status'),{childList:true,characterData:true,subtree:true});
  document.addEventListener('tablens:layout-change',syncMode);window.addEventListener('resize',resize);syncMode();refresh();
  return {flush,sync(){
    const score=getScore();if(!score)return;if(owner&&owner!==score.id){staged=null;owner=null;}
    const ab=comparison();if(!staged)ab[ab.active]=ampSettings(score.electricAmp);
    if(activeOwner!==score.id){activeOwner=score.id;message('');browserSignature='';}
    draw();syncMode();
  }};
}
