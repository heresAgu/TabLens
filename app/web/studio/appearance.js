import {uiKey} from '../ui-context.js';

// Brightness is owned by theme.js; this is Studio's single color editor.
const STORAGE_KEY=uiKey('tablens.appearanceControls.v1'),VERSION=3,HEX=/^#[0-9a-f]{6}$/i;
const SIZES=['small','default','large'],NUMBER_SIZE={small:15,default:17,large:19},UI_SIZE={small:[13,12,11,11],default:[14,13,12,11],large:[16,15,14,12]};
const PRESETS={
  blue:{name:'雾蓝',colors:{light:['#fbfdff','#c7dbfa'],dark:['#151a22','#27374c']},accent:{light:'#4f6e9f',dark:'#dfaf67'}},
  gray:{name:'中性灰',colors:{light:['#fcfcfc','#dedede'],dark:['#18191b','#2c2d30']},accent:{light:'#515862',dark:'#b7c1cf'}},
  warm:{name:'暖米色',colors:{light:['#fffdf8','#e9d8c2'],dark:['#1c1916','#342c25']},accent:{light:'#986534',dark:'#d5ac7c'}}
};
const PALETTES={
  blue:{light:['#edf1f8','#ffffff','#f1f4f9','#e5ebf4','#d7dfeb','#29364a','#64738a'],dark:['#141b25','#1e2734','#283342','#334155','#39485b','#e4eaf2','#a4b0c2']},
  gray:{light:['#f3f3f3','#ffffff','#f0f0f0','#e7e7e7','#d7d7d7','#292b2f','#656970'],dark:['#18191b','#232428','#2d2e33','#383a40','#44464d','#eceef1','#b1b5bd']},
  warm:{light:['#f4eee5','#fffdf9','#f4ede3','#eadfce','#dacebc','#3d332a','#776657'],dark:['#1c1916','#27221e','#322b25','#40362c','#574a3e','#f0e8de','#beb0a0']}
};
const DEFAULTS={version:VERSION,preset:'blue',basePreset:'blue',hasCustom:false,background:{type:'linear',strength:100,angle:180,custom:false,colors:PRESETS.blue.colors},accent:PRESETS.blue.accent,uiSize:'default',tabSize:'default',text:{light:{custom:false,body:'#29364a',muted:'#64738a'},dark:{custom:false,body:'#e4eaf2',muted:'#a4b0c2'}}};
let controller;
const clone=value=>JSON.parse(JSON.stringify(value));
const choose=(value,options,fallback)=>options.includes(value)?value:fallback;
const clamp=(value,min,max,fallback)=>Number.isFinite(Number(value))?Math.min(max,Math.max(min,Number(value))):fallback;
const color=(value,fallback)=>typeof value==='string'&&HEX.test(value)?value.toLowerCase():fallback;
function normalize(input,legacy){
  const result=clone(DEFAULTS),bg=input?.background;
  const oldDefault=Number(input?.version??1)<2&&bg?.type==='glow'&&Number(bg.strength??40)===40&&Number(bg.angle??135)===135&&bg.custom!==true;
  result.uiSize=choose(input?.uiSize,SIZES,result.uiSize);result.tabSize=choose(input?.tabSize,SIZES,result.tabSize);
  result.background.type=oldDefault?'linear':choose(bg?.type,['solid','linear','glow'],'linear');
  result.background.strength=oldDefault?100:clamp(bg?.strength,0,100,100);result.background.angle=oldDefault?180:clamp(bg?.angle,0,360,180);
  result.background.custom=bg?.custom===true;
  result.preset=choose(input?.preset,['blue','gray','warm','custom'],result.background.custom?'custom':'blue');
  result.basePreset=choose(input?.basePreset,['blue','gray','warm'],'blue');result.hasCustom=input?.hasCustom===true||result.preset==='custom';
  for(const tone of ['light','dark']){
    result.background.colors[tone]=result.background.colors[tone].map((fallback,i)=>color(bg?.colors?.[tone]?.[i],fallback));
    result.accent[tone]=color(input?.accent?.[tone],result.accent[tone]);
    const text=input?.text?.[tone];result.text[tone]={custom:text?.custom===true,body:color(text?.body,result.text[tone].body),muted:color(text?.muted,result.text[tone].muted)};
  }
  if(Number(input?.version??0)<VERSION&&['light','dark'].some(tone=>result.background.colors[tone].some((value,i)=>value!==PRESETS.blue.colors[tone][i])))result.hasCustom=true;
  // Explicit Studio backgrounds win. Old custom accents migrate independently.
  if(Number(input?.version??0)<VERSION&&legacy?.legacyCustom){
    result.preset='custom';result.hasCustom=true;result.background.custom=true;
    for(const tone of ['light','dark']){
      if(bg?.custom!==true){const old=color(legacy[tone+'Background'],result.background.colors[tone][0]);result.background.colors[tone]=[old,old];}
      result.accent[tone]=color(legacy.accent,result.accent[tone]);
    }
  }
  return result;
}
const rgb=value=>[1,3,5].map(start=>parseInt(value.slice(start,start+2),16));
const hex=values=>'#'+values.map(value=>Math.round(Math.min(255,Math.max(0,value))).toString(16).padStart(2,'0')).join('');
const mix=(a,b,amount)=>hex(rgb(a).map((value,i)=>value+(rgb(b)[i]-value)*amount));
const luminance=value=>rgb(value).map(n=>n/255).map(n=>n<=.04045?n/12.92:((n+.055)/1.055)**2.4).reduce((sum,n,i)=>sum+n*[.2126,.7152,.0722][i],0);
const contrast=(a,b)=>(Math.max(luminance(a),luminance(b))+.05)/(Math.min(luminance(a),luminance(b))+.05);
function readable(requested,backgrounds,target=4.5){
  const minimum=value=>Math.min(...backgrounds.map(bg=>contrast(value,bg)));if(minimum(requested)>=target)return requested;
  const endpoints=['#000000','#ffffff'].sort((a,b)=>minimum(b)-minimum(a));let best=endpoints[0],distance=Infinity;
  for(const endpoint of endpoints){if(minimum(endpoint)<target)continue;let low=0,high=1;
    for(let i=0;i<18;i++){const mid=(low+high)/2;if(minimum(mix(requested,endpoint,mid))>=target)high=mid;else low=mid;}
    if(high<distance){best=mix(requested,endpoint,high);distance=high;}}
  return best;
}
function surfaceOpacity(backdrops,surface,dark,minimum){let amount=minimum;const ink=dark?'#ffffff':'#000000';while(amount<1&&backdrops.some(value=>contrast(ink,mix(value,surface,amount))<4.5))amount=Math.min(1,amount+.02);return amount;}
const sizeGroup=(id,label,attribute)=>`<div class="studio-appearance-field"><span id="studio-appearance-${id}-label">${label}</span><div id="studio-appearance-${id}-size" class="studio-appearance-segment" role="group" aria-labelledby="studio-appearance-${id}-label">${SIZES.map((size,i)=>`<button type="button" data-${attribute}-size="${size}">${['小','标准','大'][i]}</button>`).join('')}</div></div>`;
const colorField=(id,label)=>`<label id="studio-appearance-${id}-field" class="studio-appearance-field"><span id="studio-appearance-${id}-label">${label}</span><span class="studio-appearance-color-edit"><input id="studio-appearance-${id}" type="color" aria-label="${label}"><input id="studio-appearance-${id}-hex" type="text" aria-label="${label}色号" maxlength="7" spellcheck="false" autocomplete="off" placeholder="#AABBCC"></span></label>`;
const markup=`
  <fieldset class="studio-appearance-group"><legend>界面配色</legend>
    <div class="studio-appearance-presets" role="group" aria-label="界面配色">${[...Object.entries(PRESETS),['custom',{name:'自定义'}]].map(([id,preset])=>`<button type="button" ${id==='blue'?'id="studio-appearance-preset-daylight"':''} data-color-preset="${id}" aria-pressed="false"><span class="studio-appearance-preset-swatch" aria-hidden="true"></span>${preset.name}</button>`).join('')}</div>
    <div class="studio-appearance-grid studio-appearance-background-grid"><label class="studio-appearance-field">背景样式<select id="studio-appearance-background-type"><option value="solid">纯色</option><option value="linear">渐变</option><option value="glow">柔和光晕</option></select></label>${colorField('background-color-one','上方颜色')}${colorField('background-color-two','下方颜色')}${colorField('accent','按钮与选中颜色')}</div>
  </fieldset>
  <fieldset class="studio-appearance-group"><legend>文字大小</legend><div class="studio-appearance-grid studio-appearance-size-grid">${sizeGroup('ui','界面文字','ui')}${sizeGroup('tab','谱面数字','tab')}</div></fieldset>
  <details id="studio-appearance-advanced" class="studio-appearance-advanced"><summary>更多外观设置</summary>
    <div class="studio-appearance-grid"><label class="studio-appearance-range" id="studio-appearance-strength-field">渐变强度<output id="studio-appearance-strength-value"></output><input id="studio-appearance-background-strength" type="range" min="0" max="100" step="1"></label><label class="studio-appearance-range" id="studio-appearance-angle-field">渐变方向<output id="studio-appearance-angle-value"></output><input id="studio-appearance-background-angle" type="range" min="0" max="360" step="15"></label><label class="studio-appearance-field">文字颜色<select id="studio-appearance-text-colors"><option value="theme">自动（推荐）</option><option value="custom">自行调整</option></select></label></div>
    <div id="studio-appearance-text-fields" class="studio-appearance-grid">${colorField('text-body','正文颜色')}${colorField('text-muted','次要文字颜色')}</div><div id="studio-appearance-workspace-options"></div>
  </details>
  <p id="studio-appearance-contrast-status" class="studio-appearance-status" role="status" aria-live="polite"></p><div class="studio-appearance-footer"><span>即时生效 · 自动保存在本机</span><button id="studio-appearance-reset" type="button">恢复外观默认</button></div>`;

export function setupStudioAppearance(){
  const root=document.documentElement;if(root.dataset.edition!=='studio')return null;if(controller)return controller;
  const page=document.querySelector('#settings-appearance');if(!page)return null;
  const theme=window.TabLensTheme;let stored,state;try{stored=JSON.parse(localStorage.getItem(STORAGE_KEY));}catch{}state=normalize(stored,theme?.getState());
  const section=document.createElement('div');section.id='studio-appearance-controls';section.innerHTML=markup;
  const themeRow=page.querySelector('#theme-toggle')?.closest('.settings-row');if(themeRow)themeRow.after(section);else page.prepend(section);
  const $=id=>section.querySelector('#studio-appearance-'+id),invalid=new Set();
  page.querySelector('#custom-theme-tone')?.closest('.settings-row').setAttribute('hidden','');
  for(const id of ['corner-style','layout-reset']){const row=page.querySelector('#'+id)?.closest('.settings-row');if(row)$('workspace-options').append(row);}
  const cornerLabel=page.querySelector('label[for="corner-style"]');if(cornerLabel)cornerLabel.textContent='按钮边角';
  let lastSize='',frame=0,storageError=false;
  const tone=()=>root.dataset.theme==='dark'?'dark':'light';
  const save=()=>{try{localStorage.setItem(STORAGE_KEY,JSON.stringify(state));storageError=false;}catch{storageError=true;}};
  const preset=()=>PRESETS[state.preset==='custom'?state.basePreset:state.preset];
  const colors=current=>state.preset==='custom'?state.background.colors[current]:preset().colors[current];
  const accent=current=>state.preset==='custom'?state.accent[current]:preset().accent[current];
  function custom(restore=false){if(state.preset==='custom')return;if(!restore||!state.hasCustom){state.background.colors=clone(preset().colors);state.accent=clone(preset().accent);state.basePreset=state.preset;}state.preset='custom';state.hasCustom=true;state.background.custom=true;}
  function syncColor(id,value){$(id).value=value;const field=$(id+'-hex');if(document.activeElement!==field){field.value=value;field.removeAttribute('aria-invalid');invalid.delete(id);}}
  function preview(){
    const current=tone(),dark=current==='dark',bg=state.background,text=state.text[current];
    const [pageColor,surface,control,hover,border,bodyColor,mutedColor]=PALETTES[state.preset==='custom'?state.basePreset:state.preset][current];
    const requestedAccent=accent(current),ink=readable(requestedAccent,[surface]),primary=readable(requestedAccent,[surface],3),primaryText=contrast(primary,'#ffffff')>=contrast(primary,'#000000')?'#ffffff':'#000000';
    const tokens={'--ui-page':pageColor,'--ui-surface':surface,'--ui-inset':control,'--ui-control':control,'--ui-control-hover':hover,'--ui-border':border,'--line':border,'--ui-strong':bodyColor,'--ui-muted':mutedColor,'--ui-accent':ink,'--ui-focus':ink,'--ui-accent-soft':mix(surface,ink,.16),'--ui-accent-border':mix(surface,ink,.48),'--ui-primary':primary,'--ui-primary-hover':mix(primary,dark?'#ffffff':'#000000',.12),'--ui-primary-text':primaryText,'--green':primary};
    for(const [name,value]of Object.entries(tokens))root.style.setProperty(name,value);
    const ends=colors(current),strength=bg.strength/100;let paint,backdrops;
    if(bg.type==='solid'){paint=ends[0];backdrops=[paint];}
    else if(bg.type==='linear'){const to=mix(ends[0],ends[1],strength);paint=`linear-gradient(${bg.angle}deg,${ends[0]},${to})`;backdrops=[ends[0],to];}
    else{const radians=bg.angle*Math.PI/180,x=Math.round(50+Math.cos(radians)*48),y=Math.round(50+Math.sin(radians)*45),rgba=value=>`rgba(${rgb(value).join(',')},${strength.toFixed(3)})`;paint=`radial-gradient(ellipse at ${x}% ${y}%,${rgba(ends[0])},transparent 64%),radial-gradient(ellipse at ${100-x}% ${100-y}%,${rgba(ends[1])},transparent 68%),${pageColor}`;backdrops=[pageColor,mix(pageColor,ends[0],strength),mix(pageColor,ends[1],strength)];}
    root.style.setProperty('--studio-appearance-background',paint);
    const glass=surfaceOpacity(backdrops,surface,dark,.58),sidebar=surfaceOpacity(backdrops,surface,dark,.48);
    root.style.setProperty('--studio-appearance-glass-amount',Math.round(glass*100)+'%');root.style.setProperty('--studio-appearance-sidebar-amount',Math.round(sidebar*100)+'%');
    const backgrounds=[surface,control,hover,...backdrops.flatMap(value=>[.45,.58,glass,sidebar].map(amount=>mix(value,surface,amount)))],requestedBody=text.custom?text.body:bodyColor,requestedMuted=text.custom?text.muted:mutedColor;
    const body=readable(requestedBody,backgrounds),muted=readable(requestedMuted,backgrounds),adjusted=body!==requestedBody||muted!==requestedMuted;
    root.style.setProperty('--studio-appearance-text',body);root.style.setProperty('--studio-appearance-muted',muted);root.dataset.studioTextCustom=String(text.custom||adjusted);
    root.dataset.studioUiSize=state.uiSize;root.dataset.studioTabSize=state.tabSize;root.dataset.studioColorPreset=state.preset;
    const [base,controlSize,label,small]=UI_SIZE[state.uiSize];for(const [key,value]of Object.entries({base,control:controlSize,label,small}))root.style.setProperty('--studio-ui-'+key+'-size',value+'px');root.style.setProperty('--studio-tab-number-size',NUMBER_SIZE[state.tabSize]+'px');root.dataset.studioAppearanceReady='true';
    $('background-type').value=bg.type;syncColor('background-color-one',ends[0]);syncColor('background-color-two',ends[1]);syncColor('accent',requestedAccent);
    const labels=bg.type==='solid'?['背景颜色','']:bg.type==='linear'&&bg.angle===180?['上方颜色','下方颜色']:['起始颜色','结束颜色'];
    for(const [i,id]of ['background-color-one','background-color-two'].entries()){$(id+'-label').textContent=labels[i];$(id).setAttribute('aria-label',labels[i]||'结束颜色');$(id+'-hex').setAttribute('aria-label',(labels[i]||'结束颜色')+'色号');}
    $('background-color-two-field').hidden=bg.type==='solid';$('strength-field').hidden=$('angle-field').hidden=bg.type==='solid';
    $('background-strength').value=bg.strength;$('background-angle').value=bg.angle;$('strength-value').value=bg.strength+'%';$('angle-value').value=bg.angle+'°';
    for(const button of section.querySelectorAll('[data-color-preset]')){const id=button.dataset.colorPreset;button.setAttribute('aria-pressed',String(id===state.preset));const swatch=id==='custom'?state.background.colors[current]:PRESETS[id].colors[current];button.style.setProperty('--preset-start',swatch[0]);button.style.setProperty('--preset-end',swatch[1]);}
    for(const button of section.querySelectorAll('[data-ui-size]'))button.setAttribute('aria-pressed',String(button.dataset.uiSize===state.uiSize));for(const button of section.querySelectorAll('[data-tab-size]'))button.setAttribute('aria-pressed',String(button.dataset.tabSize===state.tabSize));
    $('text-colors').value=text.custom?'custom':'theme';$('text-fields').hidden=!text.custom;syncColor('text-body',text.custom?text.body:bodyColor);syncColor('text-muted',text.custom?text.muted:mutedColor);
    $('contrast-status').textContent=invalid.size?'请输入完整色号，例如 #AABBCC。':storageError?'浏览器未能保存；当前预览仍有效。':adjusted&&text.custom?'已自动提高文字对比度。':'';$('contrast-status').dataset.adjusted=String(adjusted);
    const sizeKey=state.uiSize+'/'+state.tabSize;if(sizeKey!==lastSize){lastSize=sizeKey;cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>document.dispatchEvent(new CustomEvent('tablens:layout-change')));}
  }
  const update=mutation=>{mutation();save();preview();};
  section.addEventListener('click',event=>{const button=event.target.closest('[data-color-preset]');if(button)update(()=>{if(button.dataset.colorPreset==='custom')custom(true);else{state.preset=button.dataset.colorPreset;Object.assign(state.background,{type:'linear',strength:100,angle:180,custom:false});}});});
  $('background-type').addEventListener('change',event=>update(()=>{state.background.type=event.target.value;}));
  for(const [id,key]of [['background-strength','strength'],['background-angle','angle']])$(id).addEventListener('input',event=>update(()=>{state.background[key]=Number(event.target.value);}));
  const setters={'background-color-one':value=>{custom();state.background.colors[tone()][0]=value;},'background-color-two':value=>{custom();state.background.colors[tone()][1]=value;},accent:value=>{custom();state.accent[tone()]=value;},'text-body':value=>{state.text[tone()].custom=true;state.text[tone()].body=value;},'text-muted':value=>{state.text[tone()].custom=true;state.text[tone()].muted=value;}};
  for(const [id,set]of Object.entries(setters)){
    const edit=event=>update(()=>{invalid.delete(id);set(event.target.value.toLowerCase());});$(id).addEventListener('input',edit);$(id).addEventListener('change',edit);
    const field=$(id+'-hex');field.addEventListener('input',()=>{const value=field.value.trim();if(!HEX.test(value)){invalid.add(id);field.setAttribute('aria-invalid','true');$('contrast-status').textContent='请输入完整色号，例如 #AABBCC。';return;}invalid.delete(id);field.removeAttribute('aria-invalid');update(()=>set(value.toLowerCase()));});
    field.addEventListener('blur',()=>{invalid.delete(id);field.removeAttribute('aria-invalid');field.value=$(id).value;preview();});
  }
  $('ui-size').addEventListener('click',event=>{const button=event.target.closest('[data-ui-size]');if(button)update(()=>{state.uiSize=button.dataset.uiSize;});});$('tab-size').addEventListener('click',event=>{const button=event.target.closest('[data-tab-size]');if(button)update(()=>{state.tabSize=button.dataset.tabSize;});});
  $('text-colors').addEventListener('change',event=>update(()=>{state.text[tone()].custom=event.target.value==='custom';}));
  const reset=()=>{state=clone(DEFAULTS);invalid.clear();save();preview();};$('reset').addEventListener('click',reset);
  document.addEventListener('tablens:theme-change',preview);
  document.addEventListener('tablens:appearance-customize',()=>{update(()=>custom(true));if(!document.querySelector('#settings-dialog').open)document.querySelector('#settings-open').click();document.querySelector('[data-settings-tab="appearance"]').click();section.scrollIntoView({block:'nearest'});$('background-color-one-hex').focus({preventScroll:true});});
  if(stored?.version!==VERSION)save();
  if(theme?.getState().legacyCustom&&!storageError)theme.setTheme(theme.getState().preference);
  preview();controller={getState:()=>clone(state),reset,storageKey:STORAGE_KEY};return controller;
}
