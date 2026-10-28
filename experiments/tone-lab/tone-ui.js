(() => {
  'use strict';
  const $=selector=>document.querySelector(selector),media=window.TONE_MEDIA,lab=window.ToneLab;
  const STORAGE='tablens-tone-lab-v1',savedKey=STORAGE+'-presets';
  let storageWorks=true;
  function read(key,fallback){try{return JSON.parse(localStorage.getItem(key))??fallback;}catch{return fallback;}}
  function write(key,value){try{localStorage.setItem(key,JSON.stringify(value));return true;}catch{storageWorks=false;return false;}}
  function program(value) {
    if(!value||typeof value!=='object'||!media.banks.some(bank=>bank.id===value.bank))throw Error('电吉他音源不正确');
    if(typeof value.name!=='string'||!value.name.trim()||value.name.length>60)throw Error('音色名称不正确');
    return {state:lab.validate(value.state),bank:value.bank,name:value.name,modified:Boolean(value.modified)};
  }
  let slots={a:{state:lab.factory('clear'),bank:'tele',name:'干净分解',modified:false},
    b:{state:lab.factory('lead'),bank:'tele',name:'温暖独奏',modified:false}},slot='a',clip='arpeggio',volume=65;
  try{
    const last=read(STORAGE,null);
    if(last){slots={a:program(last.slots.a),b:program(last.slots.b)};slot=last.slot==='b'?'b':'a';
      if(media.clips.some(c=>c.id===last.clip))clip=last.clip;
      if(Number.isFinite(last.volume)&&last.volume>=0&&last.volume<=100)volume=last.volume;}
  }catch{ /* Invalid prior experiments do not prevent opening a fresh lab. */ }
  let users=[];
  for(const value of read(savedKey,[]) instanceof Array?read(savedKey,[]):[]){try{
    if(typeof value.id==='string')users.push({...program(value),id:value.id});
  }catch{}}
  const current=()=>slots[slot];
  let context=null,assets=null,preparing=null,graph=null,voice=null;
  let running=false,offset=0,started=0,command=0,raw=false,ready=false,looping=true;
  const duration=()=>media.clips.find(c=>c.id===clip).duration;
  const controls=[...document.querySelectorAll('[data-key]')];
  const persist=()=>write(STORAGE,{slots,slot,clip,volume});
  const error=message=>$('#error').textContent=message||'';
  const status=message=>$('#status').textContent=message;
  const report=exception=>{error(exception?.message||String(exception));status('操作未完成');};
  const format=(key,value)=>['bass','middle','treble','presence'].includes(key)?value.toFixed(1):
    key==='drive'?(value/10).toFixed(1):key==='chorusRate'?value.toFixed(2)+' Hz':
    key==='delayTime'?value+' ms':value+'%';
  function sync() {
    const p=current(),state=p.state;
    for(const element of controls){const value=state[element.dataset.key];if(element.type==='checkbox')element.checked=value;else element.value=String(value);}
    for(const output of document.querySelectorAll('[data-output]'))output.textContent=format(output.dataset.output,state[output.dataset.output]);
    for(const fx of ['chorus','delay','reverb']){
      const enabled=state[fx+'Enabled'];$(`[data-fx="${fx}"]`).classList.toggle('off',!enabled);
      $(`[data-fx="${fx}"]`).querySelectorAll('input').forEach(input=>input.disabled=!enabled);
    }
    for(const key of ['style','drive','bass','middle','treble','presence'])$(`[data-key="${key}"]`).disabled=!state.ampEnabled;
    $('#reset-eq').disabled=!state.ampEnabled;
    $('#bank').value=p.bank;$('#clip').value=clip;$('#volume').value=volume;$('#volume-value').textContent=volume+'%';
    $('#slot-a').setAttribute('aria-pressed',String(slot==='a'));$('#slot-b').setAttribute('aria-pressed',String(slot==='b'));
    $('#copy-slot').textContent='复制到 '+(slot==='a'?'B':'A');
    $('#current-name').textContent=p.name+(p.modified?' · 已调整':'');
    for(const button of document.querySelectorAll('[data-preset]'))button.classList.toggle('active',JSON.stringify(lab.factory(button.dataset.preset))===JSON.stringify(state));
    $('#raw').setAttribute('aria-pressed',String(raw));$('#raw').textContent=raw?'恢复当前音色':'听原始电吉他';
    $('#clip-detail').textContent=raw?'正在听原始电吉他，音箱、箱体与效果暂时绕过。':'音色变化实时生效，切换预设保留进度。';
    $('#play').textContent=running?'暂停':'播放';
  }
  function refreshUsers(selected) {
    const select=$('#user-preset');select.replaceChildren();
    if(!users.length){const option=document.createElement('option');option.value='';option.textContent='尚未保存';select.append(option);}
    for(const user of users){const option=document.createElement('option');option.value=user.id;option.textContent=user.name;select.append(option);}
    if(selected)select.value=selected;
    $('#load-user').disabled=!users.length;$('#delete-user').disabled=!users.length;
  }
  function position() {
    if(!running||!context)return offset;
    const elapsed=offset+context.currentTime-started;
    return looping?elapsed%duration():Math.min(duration(),elapsed);
  }
  const bytes=text=>Uint8Array.from(atob(text),c=>c.charCodeAt(0)).buffer;
  async function ensureAudio() {
    if(assets)return;
    if(preparing)return preparing;
    context??=new AudioContext({sampleRate:48000,latencyHint:'interactive'});
    // Resume inside the user's gesture, before asynchronous decoding.
    await context.resume();
    preparing=(async()=>{
      status('正在准备两种电吉他的试听乐句…');$('#play').disabled=true;$('#restart').disabled=true;
      try{
        const audio={},cabinets={};
        await Promise.all(Object.entries(media.audio).map(async([id,data])=>audio[id]=await context.decodeAudioData(bytes(data))));
        await Promise.all(Object.entries(media.cabinets).map(async([id,data])=>cabinets[id]=await context.decodeAudioData(bytes(data))));
        assets={audio,cabinets,calibration:media.calibration};ready=true;
        drawWave();status('已就绪 · 音色可实时调整');
      }finally{$('#play').disabled=false;$('#restart').disabled=false;preparing=null;}
    })();
    return preparing;
  }
  function retire() {
    const oldVoice=voice,oldGraph=graph;voice=null;graph=null;
    if(oldGraph)oldGraph.silence();
    if(oldVoice)try{oldVoice.source.stop(context.currentTime+.055)}catch{}
    setTimeout(()=>{oldVoice?.gain.disconnect();oldVoice?.source.disconnect();oldGraph?.dispose();},90);
  }
  function sourceAt(at) {
    const old=voice,now=context.currentTime;
    const source=context.createBufferSource(),gain=context.createGain();
    source.buffer=assets.audio[current().bank+'-'+clip];source.loop=$('#loop').checked;
    gain.gain.setValueAtTime(0,now);gain.gain.linearRampToValueAtTime(1,now+.012);
    source.connect(gain).connect(graph.input);const fresh={source,gain};voice=fresh;
    source.onended=()=>{
      source.disconnect();gain.disconnect();
      if(voice!==fresh||!running||source.loop)return;
      running=false;offset=duration();voice=null;sync();status('播放结束 · 效果尾音自然衰减');
    };
    source.start(now,Math.min(at,source.buffer.duration-.001));offset=at;started=now;
    if(old){old.gain.gain.cancelAndHoldAtTime(now);old.gain.gain.linearRampToValueAtTime(0,now+.02);
      try{old.source.stop(now+.025)}catch{}}
  }
  async function play(at=offset) {
    const token=++command;error('');
    try{
      await ensureAudio();if(token!==command)return;
      await context.resume();if(token!==command)return;
      retire();graph=lab.create(context,context.destination,assets,current().state,{volume:volume/100});graph.setRaw(raw);
      running=true;sourceAt(at>=duration()-.005?0:at);sync();status('播放中 · 可直接切换音色和调整旋钮');
    }catch(exception){running=false;sync();report(exception);}
  }
  function pause() {++command;offset=position();running=false;retire();sync();status('已暂停 · 继续会保留当前进度');}
  function applySound({sourceChanged=false}={}) {
    if(graph){graph.set(current().state);graph.setRaw(raw);if(sourceChanged&&running)sourceAt(position());}
    sync();persist();
  }
  function loadSound(next) {
    const before=current().bank;slots[slot]=program(next);raw=false;
    applySound({sourceChanged:before!==current().bank});drawWave();
  }
  function drawWave() {
    const canvas=$('#wave'),box=canvas.getBoundingClientRect(),scale=devicePixelRatio||1;
    canvas.width=Math.round(box.width*scale);canvas.height=Math.round(box.height*scale);
    const painter=canvas.getContext('2d'),width=canvas.width,height=canvas.height;
    painter.clearRect(0,0,width,height);painter.strokeStyle='#42424b';painter.beginPath();painter.moveTo(0,height/2);painter.lineTo(width,height/2);painter.stroke();
    if(!assets)return;
    const values=assets.audio[current().bank+'-'+clip].getChannelData(0),stride=Math.max(1,Math.floor(values.length/width));
    let max=0;for(let i=0;i<values.length;i++)max=Math.max(max,Math.abs(values[i]));
    painter.strokeStyle='#91b6a4';painter.lineWidth=Math.max(1,scale);painter.beginPath();
    for(let x=0;x<width;x+=Math.max(1,Math.round(scale))){
      const begin=Math.floor(x/width*values.length),end=Math.min(values.length,begin+stride);let low=0,high=0;
      for(let i=begin;i<end;i++){low=Math.min(low,values[i]);high=Math.max(high,values[i]);}
      painter.moveTo(x,height/2+low/max*height*.42);painter.lineTo(x,height/2+high/max*height*.42);
    }
    painter.stroke();
  }
  function initialize() {
    for(const bank of media.banks){const option=document.createElement('option');option.value=bank.id;option.textContent=bank.title;$('#bank').append(option);}
    for(const choice of media.clips){const option=document.createElement('option');option.value=choice.id;option.textContent=choice.title;$('#clip').append(option);}
    for(const preset of lab.presets){const button=document.createElement('button');button.textContent=preset.name;button.dataset.preset=preset.id;
      button.onclick=()=>loadSound({state:lab.factory(preset.id),bank:current().bank,name:preset.name,modified:false});
      $('#factory').insertBefore(button,$('#current-name'));}
    for(const control of controls){
      control.addEventListener('input',()=>{
        const key=control.dataset.key,value=control.type==='checkbox'?control.checked:control.tagName==='SELECT'?control.value:Number(control.value);
        current().state=lab.validate({...current().state,[key]:value});current().modified=true;raw=false;applySound();
      });
      if(control.type==='range')control.addEventListener('dblclick',()=>{control.value=lab.defaults[control.dataset.key];control.dispatchEvent(new Event('input'));});
    }
    $('#play').onclick=()=>running?pause():play();$('#restart').onclick=()=>play(0);
    $('#loop').onchange=()=>{const now=position();looping=$('#loop').checked;if(voice)voice.source.loop=looping;if(running){offset=now;started=context.currentTime;}};
    $('#seek').oninput=()=>{const at=Number($('#seek').value)/1000*duration();if(running)sourceAt(at);else offset=at;};
    $('#bank').onchange=()=>{current().bank=$('#bank').value;applySound({sourceChanged:true});drawWave();};
    $('#clip').onchange=()=>{const wasRunning=running;if(wasRunning)pause();clip=$('#clip').value;offset=0;drawWave();persist();if(wasRunning)play(0);};
    $('#volume').oninput=()=>{volume=Number($('#volume').value);$('#volume-value').textContent=volume+'%';graph?.setVolume(volume/100);persist();};
    for(const id of ['a','b'])$('#slot-'+id).onclick=()=>{
      const previous=current().bank;slot=id;raw=false;applySound({sourceChanged:previous!==current().bank});drawWave();};
    $('#copy-slot').onclick=()=>{const other=slot==='a'?'b':'a';slots[other]=structuredClone(current());persist();status('已复制到 '+other.toUpperCase()+' · 可在另一栏继续调整');};
    $('#reset-eq').onclick=()=>{current().state=lab.validate({...current().state,bass:5,middle:5,treble:5,presence:5});current().modified=true;raw=false;applySound();};
    $('#raw').onclick=()=>{raw=!raw;graph?.setRaw(raw);sync();};
    $('#save-preset').onclick=()=>{$('#preset-name').value=current().name;$('#save-dialog').showModal();$('#preset-name').select();};
    $('#cancel-save').onclick=()=>$('#save-dialog').close();
    $('#save-form').onsubmit=event=>{
      event.preventDefault();const name=$('#preset-name').value.trim();if(!name)return;
      const existing=users.find(user=>user.name===name),id=existing?.id??Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,7);
      const next={...program({...current(),name,modified:false}),id};
      if(existing)users=users.map(user=>user.id===id?next:user);else users.push(next);
      current().name=name;current().modified=false;const stored=write(savedKey,users);persist();refreshUsers(id);sync();$('#save-dialog').close();
      status(stored?'音色已保存在此浏览器；也可导出备份':'浏览器暂存不可用，请使用导出备份');
    };
    $('#load-user').onclick=()=>{const value=users.find(user=>user.id===$('#user-preset').value);if(value){loadSound(value);status('已载入：'+value.name);}};
    $('#delete-user').onclick=()=>{const id=$('#user-preset').value,user=users.find(p=>p.id===id);if(user&&confirm('删除实验音色“'+user.name+'”？')){
      users=users.filter(p=>p.id!==id);write(savedKey,users);refreshUsers();status('已删除实验音色');}};
    $('#export').onclick=()=>{
      const data={format:'tablens-tone-lab',version:1,program:program(current())};
      // Small JSON data URLs also work when opened directly from disk; they
      // avoid relying on an opaque file-origin Blob download.
      const a=document.createElement('a');
      a.href='data:application/json;charset=utf-8,'+encodeURIComponent(JSON.stringify(data,null,2));
      a.download=current().name.replace(/[<>:"/\\|?*]/g,'_')+'.tone-lab.json';document.body.append(a);a.click();a.remove();
      status('已导出实验音色；可在此页面重新导入');
    };
    $('#import').onclick=()=>$('#import-file').click();
    $('#import-file').onchange=async()=>{
      error('');try{const file=$('#import-file').files[0];if(!file)return;if(file.size>100000)throw Error('实验音色文件过大');
        const data=JSON.parse(await file.text());if(data.format!=='tablens-tone-lab'||data.version!==1)throw Error('请选择本实验台导出的音色文件，不是乐谱文件');
        const next=program(data.program);loadSound(next);status('已导入：'+next.name);
      }catch(exception){report(exception);}finally{$('#import-file').value='';}
    };
    window.addEventListener('resize',drawWave);
    document.addEventListener('keydown',event=>{if(event.code==='Space'&&!/INPUT|SELECT|BUTTON|TEXTAREA/.test(event.target.tagName)&&!$('#save-dialog').open){event.preventDefault();running?pause():play();}});
    sync();refreshUsers();drawWave();$('#play').disabled=false;$('#restart').disabled=false;status('点击播放开始试听 · 首次会准备音频');
  }
  const samples=new Float32Array(2048);
  function tick() {
    const at=position(),length=duration(),stamp=value=>Math.floor(value/60)+':'+String(Math.floor(value%60)).padStart(2,'0');
    if(document.activeElement!==$('#seek'))$('#seek').value=String(at/length*1000);
    $('#playhead').style.left=(at/length*100)+'%';$('#time').textContent=stamp(at)+' / '+stamp(length);
    let peak=0;if(graph){graph.meter.getFloatTimeDomainData(samples);for(const value of samples)peak=Math.max(peak,Math.abs(value));}
    const db=peak>0?20*Math.log10(peak):-60;$('#meter').style.width=(Math.max(0,Math.min(1,(db+60)/60))*100)+'%';
    $('#meter').classList.toggle('hot',peak>.85);$('#peak-label').textContent=peak>.85?'降低试听音量':'输出';
    requestAnimationFrame(tick);
  }
  // Exposed only for the independent offline/audio/browser verification.
  window.toneLabDebug={get context(){return context},get assets(){return assets},get graph(){return graph},
    get position(){return position()},get running(){return running},get slot(){return slot},
    get current(){return structuredClone(current())},get clip(){return clip},get ready(){return ready},get storageWorks(){return storageWorks}};
  initialize();requestAnimationFrame(tick);
})();
