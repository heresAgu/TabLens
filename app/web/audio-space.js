import {ampEffects} from './amp-settings.js';
// Parallel ambience: the direct path stays at unity, matching the audition.
function roomImpulse(context) {
  const length=Math.round(context.sampleRate*.72),buffer=context.createBuffer(2,length,context.sampleRate);
  let state=20261017;
  const random=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296*2-1;};
  for(let c=0;c<2;c++){
    const samples=buffer.getChannelData(c);let low=0;
    for(let i=0;i<length;i++){
      const time=i/context.sampleRate;if(time<.018)continue;
      low=.68*low+.32*random();samples[i]=low*Math.exp(-time*10)*Math.min(1,(time-.018)/.02);
    }
  }
  return buffer;
}

export function createAudioSpace(context,input,destination) {
  input.connect(destination);
  let wet=null,cleanup=null;
  const discard=()=>{
    if(!wet)return;
    for(const node of wet.sends)try{input.disconnect(node)}catch{}
    for(const node of wet.nodes)node.disconnect();wet=null;
  };
  const construct=()=>{
    const nodes=[],node=value=>{nodes.push(value);return value;};
    const filter=(type,hz)=>{const f=node(context.createBiquadFilter());f.type=type;f.frequency.value=hz;return f;};
    const echo=node(context.createDelay(1));echo.delayTime.value=.31;
    const low=filter('lowpass',3400),high=filter('highpass',220),feedback=node(context.createGain());feedback.gain.value=.18;
    const echoMix=node(context.createGain());echoMix.gain.value=0;
    input.connect(echo);echo.connect(low).connect(high);high.connect(feedback).connect(echo);high.connect(echoMix).connect(destination);
    const room=node(context.createConvolver());room.normalize=true;room.buffer=roomImpulse(context);
    const roomLow=filter('lowpass',4800),roomHigh=filter('highpass',250),roomMix=node(context.createGain());roomMix.gain.value=0;
    input.connect(room);room.connect(roomLow).connect(roomHigh).connect(roomMix).connect(destination);
    return {nodes,sends:[echo,room],echo,feedback,echoMix,roomMix};
  };
  return {
    set(value,smooth=.018){
      const {delay,reverb}=value.delay?value:ampEffects({space:value});
      const enabled=delay.enabled||reverb.enabled;
      clearTimeout(cleanup);cleanup=null;
      if(enabled&&!wet)wet=construct();
      if(!wet)return;
      const now=context.currentTime;
      for(const [param,target]of [[wet.echo.delayTime,delay.timeMs/1000],[wet.feedback.gain,delay.feedback/100],
        [wet.echoMix.gain,delay.enabled?delay.mix/100:0],[wet.roomMix.gain,reverb.enabled?reverb.mix/100:0]]){
        param.cancelAndHoldAtTime(now);
        if(smooth>0)param.setTargetAtTime(target,now,smooth);else param.setValueAtTime(target,now);
      }
      if(!enabled)cleanup=setTimeout(discard,180);
    },
    dispose(){clearTimeout(cleanup);discard();try{input.disconnect(destination)}catch{}},
  };
}

export const spaceTail=value=>{
  if(!value.delay)return value.enabled&&value.amount>0?2:0;
  const {delay,reverb}=value;
  if(value.legacy)return delay.enabled&&delay.mix>0||reverb.enabled&&reverb.mix>0?2:0;
  const repeats=delay.feedback>0?Math.max(1,Math.ceil(Math.log(.001/Math.max(.001,delay.mix/100))/Math.log(delay.feedback/100))):1;
  return Math.max(delay.enabled&&delay.mix>0?(repeats+1)*delay.timeMs/1000:0,reverb.enabled&&reverb.mix>0?.8:0);
};
