import {createToneSection} from './amp-tone.js';
// Shared electric-guitar amp, verified in experiments/electric-effects.
export const PRESETS = Object.freeze({
  clean:{title:'清音', input:1.4, cut:65, bass:-1.5, drive:0.8,
    bias:.02, stages:1, presence:0, high:7400, cabinet:'4x12_british.wav'},
  overdrive:{title:'轻过载', input:3.1, cut:85, bass:-3, drive:2.1,
    bias:.12, stages:1, presence:1.3, high:6900, cabinet:'4x12_british.wav'},
  rock:{title:'摇滚失真', input:5.2, cut:115, bass:-4.5, drive:3.0,
    bias:.08, stages:2, presence:1.7, high:6300, cabinet:'4x12_british.wav'}
});

function curve(drive,bias) {
  const values=new Float32Array(65537), zero=Math.tanh(bias);
  for(let i=0;i<values.length;i++) {
    const x=2*i/(values.length-1)-1;
    values[i]=Math.tanh(drive*x+bias)-zero;
  }
  return values;
}

export const controlValue=value=>Number.isFinite(Number(value)) ? Math.max(0,Math.min(100,Number(value))) : 50;
export const driveFactor=value=>10**((controlValue(value)-50)*.36/20);

// Interpolate measured output compensation, not the playing dynamics.
export function compensationDb(table,preset,drive,brightness) {
  const rows=table?.presets?.[preset];
  if(!rows?.length)throw Error('电吉他响度标定缺失');
  const bracket=(values,value)=>{
    const sorted=[...new Set(values)].sort((a,b)=>a-b);
    const low=[...sorted].reverse().find(x=>x<=value)??sorted[0];
    const high=sorted.find(x=>x>=value)??sorted.at(-1);
    return [low,high,high===low ? 0:(value-low)/(high-low)];
  };
  const [d0,d1,dt]=bracket(rows.map(r=>r.drive),controlValue(drive));
  const [b0,b1,bt]=bracket(rows.map(r=>r.brightness),controlValue(brightness));
  const at=(d,b)=>rows.find(row=>row.drive===d&&row.brightness===b)?.gainDb;
  const a=at(d0,b0)*(1-dt)+at(d1,b0)*dt;
  const b=at(d0,b1)*(1-dt)+at(d1,b1)*dt;
  const result=a*(1-bt)+b*bt;
  if(!Number.isFinite(result))throw Error('电吉他响度标定无效');
  return result;
}

export function createAmp(context,destination,id,impulse,modernImpulse=impulse) {
  const p=PRESETS[id];
  if(!p || !impulse) throw Error('Amp preset or cabinet missing');
  const nodes=[], input=context.createGain(); nodes.push(input);
  // All strings enter this one bus; never apply separate nonlinearities to notes.
  input.channelCount=1; input.channelCountMode='explicit';
  let tail=input;
  const append=node=>{tail.connect(node);nodes.push(node);tail=node;return node;};
  const filter=(type,hz,q,gain)=>{
    const node=context.createBiquadFilter();node.type=type;node.frequency.value=hz;
    if(q!==undefined)node.Q.value=q;
    if(gain!==undefined)node.gain.value=gain;
    return append(node);
  };
  filter('highpass',p.cut,.707);
  filter('lowshelf',230,undefined,p.bass);
  const pre=append(context.createGain());pre.gain.value=p.input;
  filter('lowpass',8800,.707);
  let compensation;
  const saturate=(drive,bias,final=false)=>{
    const shaper=context.createWaveShaper();
    shaper.curve=curve(drive,bias);shaper.oversample='4x';append(shaper);
    if(final){compensation=append(context.createGain());compensation.gain.value=1;}
    filter('highpass',25,.707); // Remove DC from the asymmetric stage.
  };
  saturate(p.drive,p.bias,p.stages===1);
  const tone=createToneSection(context);tail.connect(tone.input);tail=tone.output;
  if(p.stages===2) {
    filter('highpass',95,.707);
    filter('lowpass',7400,.707);
    const gain=append(context.createGain());gain.gain.value=1.25;
    saturate(2.0,-.06,true);
  }
  const presence=createToneSection(context,['presence']);tail.connect(presence.input);tail=presence.output;
  const cabInput=tail,cabOutput=context.createGain(),cabinets={};nodes.push(cabOutput);
  for(const [name,buffer]of [['british',impulse],['modern',modernImpulse]]){
    const cab=context.createConvolver(),mix=context.createGain();cab.normalize=true;cab.buffer=buffer;
    mix.gain.value=name==='british'?1:0;cabInput.connect(cab).connect(mix).connect(cabOutput);
    nodes.push(cab,mix);cabinets[name]=mix;
  }
  tail=cabOutput;
  filter('highpass',55,.707);
  filter('peaking',1700,.75,p.presence);
  filter('peaking',3600,1.1,id==='rock' ? -2:-.8);
  const brightnessShelf=filter('highshelf',2200,undefined,0);
  const highcut=filter('lowpass',p.high,.707);
  const output=append(context.createGain());output.gain.value=.45;
  output.connect(destination);
  let settings={drive:50,brightness:50,gainDb:0};
  const setControls=(changes={},smooth=.018)=>{
    settings={...settings,...changes};
    settings.drive=controlValue(settings.drive);
    settings.brightness=controlValue(settings.brightness);
    if(!Number.isFinite(settings.gainDb))throw Error('Invalid output compensation');
    const now=context.currentTime;
    const set=(param,value,exponential=false)=>{
      if(smooth>0) {
        param.cancelAndHoldAtTime(now);
        // Input gain and its inverse compensation move together in decibels.
        // Opposing linear-amplitude approaches can overshoot during a large cut.
        // Give the ramp an explicit current-time anchor, even when the previous
        // automation was only a constant set at the beginning of playback.
        if(exponential){param.setValueAtTime(param.value,now);param.exponentialRampToValueAtTime(value,now+smooth*3);}
        else param.setTargetAtTime(value,now,smooth);
      }else {param.cancelScheduledValues(now);param.setValueAtTime(value,now);}
    };
    set(pre.gain,p.input*driveFactor(settings.drive),true);
    set(brightnessShelf.gain,(settings.brightness-50)*.12);
    set(highcut.frequency,p.high*2**((settings.brightness-50)/100),true);
    // Compensate before the DC blocker and cabinet: increasing this gain after
    // them would also amplify their previous high-drive transient/tail state.
    set(compensation.gain,10**(settings.gainDb/20),true);
    tone.set(settings.tone,smooth);presence.set(settings.tone,smooth);
    for(const [name,mix]of Object.entries(cabinets)){
      mix.gain.cancelAndHoldAtTime(now);const target=name===(settings.cabinet??'british')?1:0;
      if(smooth>0)mix.gain.linearRampToValueAtTime(target,now+smooth*3);else mix.gain.setValueAtTime(target,now);
    }
    return {...settings};
  };
  return {input,output,setControls,get settings(){return {...settings};},
    disconnect:()=>{tone.disconnect();presence.disconnect();nodes.forEach(node=>node.disconnect())}};
}
