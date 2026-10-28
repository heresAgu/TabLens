/* Standalone DSP prototype. No app imports, fixed NAM captures, or network calls. */
(() => {
  'use strict';
  const styles = {
    clean: {title:'清音', input:1.4, cut:65, bass:-1.5, drive:.8, bias:.02, stages:1, presence:0, high:7400},
    overdrive: {title:'轻过载', input:3.1, cut:85, bass:-3, drive:2.1, bias:.12, stages:1, presence:1.3, high:6900},
    rock: {title:'摇滚失真', input:5.2, cut:115, bass:-4.5, drive:3, bias:.08, stages:2, presence:1.7, high:6300}
  };
  const defaults = Object.freeze({ampEnabled:true, style:'clean', drive:42,
    bass:5, middle:5, treble:5, presence:5, cabinet:'british',
    chorusEnabled:false, chorusMix:16, chorusRate:.8, chorusDepth:45,
    delayEnabled:false, delayMix:12, delayTime:310, delayFeedback:24,
    reverbEnabled:true, reverbMix:6});
  const limits = {drive:[0,100], bass:[0,10], middle:[0,10], treble:[0,10], presence:[0,10],
    chorusMix:[0,30], chorusRate:[.2,2.5], chorusDepth:[0,100],
    delayMix:[0,30], delayTime:[80,800], delayFeedback:[0,60], reverbMix:[0,30]};
  const presets = [
    {id:'clear', name:'干净分解', state:{style:'clean', drive:32, bass:4.8, middle:5, treble:5.2, presence:4.5, reverbMix:5}},
    {id:'crunch', name:'轻过载伴奏', state:{style:'overdrive', drive:26, bass:4.5, middle:5.4, treble:4.8, presence:4.5, reverbMix:4}},
    {id:'lead', name:'温暖独奏', state:{style:'overdrive', drive:52, bass:4.7, middle:6.2, treble:4.4, presence:4.2,
      delayEnabled:true, delayMix:12, delayTime:330, delayFeedback:25, reverbMix:7}},
    {id:'rock', name:'摇滚主奏', state:{style:'rock', drive:48, bass:4.4, middle:5.8, treble:4.7, presence:4.2,
      delayEnabled:true, delayMix:9, delayTime:280, delayFeedback:21, reverbMix:5}},
    {id:'heavy', name:'厚重节奏', state:{style:'rock', drive:74, cabinet:'modern', bass:5.8, middle:4.2, treble:5.2,
      presence:4.7, reverbEnabled:false, delayEnabled:false}},
    {id:'space', name:'空间清音', state:{style:'clean', drive:24, bass:4.6, middle:4.7, treble:5.6, presence:4.8,
      chorusEnabled:true, chorusMix:17, chorusRate:.7, chorusDepth:48,
      delayEnabled:true, delayMix:12, delayTime:380, delayFeedback:27, reverbMix:12}}
  ];
  function validate(value) {
    if(!value || typeof value!=='object' || Array.isArray(value))throw Error('音色设置格式不正确');
    const state={...defaults,...value};
    for(const key of Object.keys(value))if(!Object.hasOwn(defaults,key))throw Error('未知音色设置：'+key);
    for(const key of ['ampEnabled','chorusEnabled','delayEnabled','reverbEnabled'])
      if(typeof state[key]!=='boolean')throw Error('开关设置不正确：'+key);
    if(!Object.hasOwn(styles,state.style)||!['british','modern','none'].includes(state.cabinet))throw Error('音箱或箱体选项不正确');
    for(const [key,[low,high]]of Object.entries(limits))
      if(!Number.isFinite(state[key])||state[key]<low||state[key]>high)throw Error('数值超出范围：'+key);
    return state;
  }
  const factory=id=>validate(presets.find(p=>p.id===id)?.state??defaults);
  function gainDb(table,id,drive,cabinet) {
    const key=cabinet==='modern'&&table.presets[id+':modern']?id+':modern':id;
    const rows=table.presets[key].filter(row=>row.brightness===50).sort((a,b)=>a.drive-b.drive);
    const a=[...rows].reverse().find(row=>row.drive<=drive)??rows[0], b=rows.find(row=>row.drive>=drive)??rows.at(-1);
    const ratio=a.drive===b.drive?0:(drive-a.drive)/(b.drive-a.drive);
    return a.gainDb*(1-ratio)+b.gainDb*ratio;
  }
  function curve(drive,bias) {
    const result=new Float32Array(65537),zero=Math.tanh(bias);
    for(let i=0;i<result.length;i++)result[i]=Math.tanh(drive*(2*i/(result.length-1)-1)+bias)-zero;
    return result;
  }
  const shapes = Object.fromEntries(Object.entries(styles).map(([id,p])=>[id,curve(p.drive,p.bias)]));
  const secondShape=curve(2,-.06);
  const protection=new Float32Array(65537);
  for(let i=0;i<protection.length;i++){
    const x=2*i/(protection.length-1)-1,a=Math.abs(x);
    protection[i]=Math.sign(x)*(a<=.85?a:.85+.13*Math.tanh((a-.85)/.13));
  }
  function room(context) {
    const buffer=context.createBuffer(2,Math.round(context.sampleRate*1.6),context.sampleRate);
    let seed=20261019;
    for(let c=0;c<2;c++){
      const values=buffer.getChannelData(c);let low=0;
      for(let i=0;i<values.length;i++){
        const time=i/context.sampleRate;if(time<.022)continue;
        seed=(Math.imul(seed,1664525)+1013904223)>>>0;
        low=.6*low+.4*(seed/4294967296*2-1);
        values[i]=low*Math.exp(-time*5.5)*Math.min(1,(time-.022)/.025);
      }
    }
    return buffer;
  }
  function create(context,destination,assets,initial=defaults,{volume=.65,protect=true}={}) {
    const nodes=[],oscillators=[];
    const node=n=>{nodes.push(n);return n;};
    const gain=value=>{const n=node(context.createGain());n.gain.value=value;return n;};
    const filter=(type,hz,q=.707,db=0)=>{const n=node(context.createBiquadFilter());n.type=type;n.frequency.value=hz;n.Q.value=q;n.gain.value=db;return n;};
    const smooth=(param,value,seconds=.018)=>{
      const now=context.currentTime;
      if(seconds>0){param.cancelAndHoldAtTime(now);param.setTargetAtTime(value,now,seconds);}
      else{param.cancelScheduledValues(now);param.setValueAtTime(value,now);}
    };
    // Drive and inverse compensation must move in decibels together. Two
    // opposing amplitude ramps can otherwise create an unintended loud bump.
    const smoothGain=(param,value,seconds=.018)=>{
      if(seconds<=0){smooth(param,value,0);return;}
      const now=context.currentTime;param.cancelAndHoldAtTime(now);
      param.setValueAtTime(Math.max(.000001,param.value),now);
      param.exponentialRampToValueAtTime(value,now+seconds*3);
    };
    const input=gain(1);input.channelCount=1;input.channelCountMode='explicit';
    const ampBus=gain(1),dryAmp=gain(0);input.connect(dryAmp).connect(ampBus);
    const branches={};
    for(const [id,p]of Object.entries(styles)){
      const high=filter('highpass',p.cut),low=filter('lowshelf',230,.707,p.bass),pre=gain(p.input),preCut=filter('lowpass',8800);
      input.connect(high).connect(low).connect(pre).connect(preCut);
      let tail=preCut,compensation;
      const stage=(shape,last)=>{
        const shaper=node(context.createWaveShaper());shaper.curve=shape;shaper.oversample='4x';tail.connect(shaper);tail=shaper;
        if(last){compensation=gain(1);tail.connect(compensation);tail=compensation;}
        const dc=filter('highpass',25);tail.connect(dc);tail=dc;
      };
      stage(shapes[id],p.stages===1);
      const tone={};
      for(const [key,type,hz,q]of [['bass','lowshelf',180,.707],['middle','peaking',750,.75],['treble','highshelf',2200,.707]]){
        tone[key]=filter(type,hz,q);tail.connect(tone[key]);tail=tone[key];
      }
      if(p.stages===2){
        const cut=filter('highpass',95),top=filter('lowpass',7400),boost=gain(1.25);
        tail.connect(cut).connect(top).connect(boost);tail=boost;stage(secondShape,true);
      }
      tone.presence=filter('highshelf',3800);tail.connect(tone.presence);tail=tone.presence;
      const fixedPresence=filter('peaking',1700,.75,p.presence),dip=filter('peaking',3600,1.1,id==='rock'?-2:-.8),top=filter('lowpass',p.high);
      const level=gain(.45),mix=gain(0);
      tail.connect(fixedPresence).connect(dip).connect(top).connect(level).connect(mix).connect(ampBus);
      branches[id]={pre,compensation,tone,mix};
    }
    const cabBus=gain(1),cabinets={};
    for(const id of ['british','modern']){
      const convolver=node(context.createConvolver());convolver.normalize=true;convolver.buffer=assets.cabinets[id];
      const cut=filter('highpass',55),mix=gain(0);ampBus.connect(convolver).connect(cut).connect(mix).connect(cabBus);cabinets[id]=mix;
    }
    // Match the bypass's typical level without adding any frequency filtering.
    const noCab=gain(0);ampBus.connect(noCab).connect(cabBus);cabinets.none=noCab;
    const chorusBus=gain(1),chorusDry=gain(1),chorusWet=gain(0),stereo=node(context.createChannelMerger(2));
    cabBus.connect(chorusDry).connect(chorusBus);stereo.connect(chorusWet).connect(chorusBus);
    const chorusDelays=[],modulations=[];
    const oscillator=node(context.createOscillator());oscillator.type='sine';oscillator.frequency.value=.8;oscillators.push(oscillator);
    for(let c=0;c<2;c++){
      const delay=node(context.createDelay(.1));delay.delayTime.value=c?.019:.015;
      const modulation=gain(c?-.002:.002);oscillator.connect(modulation).connect(delay.delayTime);
      cabBus.connect(delay);delay.connect(stereo,0,c);chorusDelays.push(delay);modulations.push(modulation);
    }
    oscillator.start();
    const processed=gain(1);chorusBus.connect(processed);
    const echo=node(context.createDelay(1));echo.delayTime.value=.31;
    const echoLow=filter('lowpass',4000),echoHigh=filter('highpass',170),feedback=gain(.24),echoMix=gain(0);
    chorusBus.connect(echo);echo.connect(echoLow).connect(echoHigh);echoHigh.connect(feedback).connect(echo);echoHigh.connect(echoMix).connect(processed);
    const reverb=node(context.createConvolver());reverb.normalize=true;reverb.buffer=room(context);
    const roomLow=filter('lowpass',5200),roomHigh=filter('highpass',220),roomMix=gain(0);
    chorusBus.connect(reverb);reverb.connect(roomLow).connect(roomHigh).connect(roomMix).connect(processed);
    const processedMix=gain(1),rawMix=gain(0),output=gain(1),master=gain(volume),gate=gain(1);
    // A common +6 dB listening reference, after all tone processing. It also
    // applies to raw/bypass playback, preserving every phrase's own dynamics.
    const listenLevel=gain(2);
    processed.connect(processedMix).connect(output);input.connect(rawMix).connect(output);output.connect(listenLevel).connect(master).connect(gate);
    const meter=node(context.createAnalyser());meter.fftSize=2048;gate.connect(meter);
    let tail=meter;
    if(protect){const guard=node(context.createWaveShaper());guard.curve=protection;guard.oversample='4x';tail.connect(guard);tail=guard;}
    tail.connect(destination);
    let state=validate(initial),raw=false,disposed=false;
    function set(value,seconds=.018) {
      state=validate(value);
      smooth(dryAmp.gain,state.ampEnabled?0:1,seconds);
      for(const [id,branch]of Object.entries(branches)){
        const p=styles[id];smoothGain(branch.pre.gain,p.input*10**((state.drive-50)*.36/20),seconds);
        smoothGain(branch.compensation.gain,10**(gainDb(assets.calibration,id,state.drive,state.cabinet)/20),seconds);
        for(const [key,band]of Object.entries(branch.tone))smooth(band.gain,(state[key]-5)*(key==='presence'?.8:1.6),seconds);
        smooth(branch.mix.gain,state.ampEnabled&&state.style===id?1:0,seconds);
      }
      for(const [id,mix]of Object.entries(cabinets))smooth(mix.gain,state.cabinet===id?(id==='none'&&state.ampEnabled?.3:1):0,seconds);
      const amount=state.chorusEnabled?state.chorusMix/100:0;
      smooth(chorusDry.gain,1-amount*.5,seconds);smooth(chorusWet.gain,amount,seconds);
      smooth(oscillator.frequency,state.chorusRate,seconds);
      modulations.forEach((mod,i)=>smooth(mod.gain,(i?-1:1)*state.chorusDepth/100*.004,seconds));
      smooth(echo.delayTime,state.delayTime/1000,seconds);
      smooth(feedback.gain,state.delayEnabled?state.delayFeedback/100:0,seconds);
      smooth(echoMix.gain,state.delayEnabled?state.delayMix/100:0,seconds);
      smooth(roomMix.gain,state.reverbEnabled?state.reverbMix/100:0,seconds);
      return {...state};
    }
    set(state,0);
    return {input,output,meter,master,gate,set,
      get state(){return {...state};},
      setVolume(value){smooth(master.gain,Math.max(0,Math.min(1,value)));},
      setRaw(value){raw=Boolean(value);smooth(rawMix.gain,raw?1:0);smooth(processedMix.gain,raw?0:1);},
      get raw(){return raw;},
      silence(){smooth(gate.gain,0,.008);},
      dispose(){if(disposed)return;disposed=true;for(const osc of oscillators)try{osc.stop()}catch{};for(const n of nodes)try{n.disconnect()}catch{};}
    };
  }
  globalThis.ToneLab={create,validate,defaults,styles,presets,factory};
})();
