// Experimental processing only. No application module imports this file.
export function compressDI(input,rate){
  const result=input.map(channel=>new Float32Array(channel.length));
  const attack=Math.exp(-1/(rate*.010)),release=Math.exp(-1/(rate*.160));
  const threshold=-27,ratio=2.5,knee=8,makeup=10**(3/20);
  let envelope=0;
  for(let i=0;i<input[0].length;i++){
    let peak=0;for(const channel of input)peak=Math.max(peak,Math.abs(channel[i]));
    const coefficient=peak>envelope?attack:release;
    envelope=coefficient*envelope+(1-coefficient)*peak;
    const db=20*Math.log10(Math.max(1e-12,envelope)),distance=db-threshold;
    let reduction=0;
    if(distance>knee/2)reduction=(1/ratio-1)*distance;
    else if(distance>-knee/2)reduction=(1/ratio-1)*(distance+knee/2)**2/(2*knee);
    const gain=makeup*10**(reduction/20);
    for(let c=0;c<input.length;c++)result[c][i]=input[c][i]*gain;
  }
  return result;
}

export function vibratoCurve({depth,rate},duration){
  const size=Math.max(2,Math.ceil(duration*240)+1),values=new Float32Array(size);
  for(let i=0;i<size;i++){
    const time=i*duration/(size-1);
    const fadeIn=Math.min(1,time/.2),fadeOut=Math.min(1,(duration-time)/.07);
    const envelope=(.5-.5*Math.cos(Math.PI*fadeIn))*Math.max(0,fadeOut);
    values[i]=depth*envelope*Math.sin(2*Math.PI*rate*time);
  }
  return values;
}

export function addLeadEQ(context,input,destination){
  let tail=input;
  for(const [frequency,q,gain]of [[320,.8,-1.5],[950,.72,3.2],[2300,.8,1.0]]){
    const node=context.createBiquadFilter();node.type='peaking';node.frequency.value=frequency;
    node.Q.value=q;node.gain.value=gain;tail.connect(node);tail=node;
  }
  tail.connect(destination);
}

function roomImpulse(context){
  const length=Math.round(context.sampleRate*.72),buffer=context.createBuffer(2,length,context.sampleRate);
  let state=20261017;
  const random=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296*2-1};
  for(let c=0;c<2;c++){
    const samples=buffer.getChannelData(c);let low=0;
    for(let i=0;i<length;i++){
      const time=i/context.sampleRate;if(time<.018)continue;
      low=.68*low+.32*random();
      samples[i]=low*Math.exp(-time*10)*Math.min(1,(time-.018)/.02);
    }
  }
  return buffer;
}

export function addSpace(context,input,destination,{wet=1}={}){
  // Keep dry gain exactly one. Echo/reverb are low-level, filtered parallel sends.
  input.connect(destination);
  const echo=context.createDelay(1);echo.delayTime.value=.31;
  const echoLow=context.createBiquadFilter();echoLow.type='lowpass';echoLow.frequency.value=3400;
  const echoHigh=context.createBiquadFilter();echoHigh.type='highpass';echoHigh.frequency.value=220;
  const feedback=context.createGain();feedback.gain.value=.18;
  const echoMix=context.createGain();echoMix.gain.value=.105*wet;
  input.connect(echo);echo.connect(echoLow);echoLow.connect(echoHigh);
  echoHigh.connect(feedback);feedback.connect(echo);echoHigh.connect(echoMix);echoMix.connect(destination);
  const room=context.createConvolver();room.normalize=true;room.buffer=roomImpulse(context);
  const roomLow=context.createBiquadFilter();roomLow.type='lowpass';roomLow.frequency.value=4800;
  const roomHigh=context.createBiquadFilter();roomHigh.type='highpass';roomHigh.frequency.value=250;
  const roomMix=context.createGain();roomMix.gain.value=.065*wet;
  input.connect(room);room.connect(roomLow);roomLow.connect(roomHigh);roomHigh.connect(roomMix);roomMix.connect(destination);
}
