import {ampCabinet,neuralDriveDb} from './amp-settings.js';
import {compensationDb} from './electric-amp.js';
import {createToneSection} from './amp-tone.js';

const ROOT='/audio/instruments/electric-nam/';
let packPromise,assetsPromise;
export function neuralPackAvailable() {
  packPromise??=fetch(ROOT+'manifest.json').then(async response=>{
    if(!response.ok)return false;
    const value=await response.json();return value.schema==='tablens.neural-amp.v1'&&value.sampleRate===48000&&value.engineVersion==='2.0.1';
  }).catch(()=>false);
  return packPromise;
}

export function neuralAssets() {
  assetsPromise??=(async()=>{
    if(!await neuralPackAvailable())throw Error('新音色资源未安装，请运行“安装吉他音源.cmd”后刷新');
    const responses=await Promise.all(['jvm-od1.nam','modern.wav'].map(file=>fetch(ROOT+file)));
    const calibration=await fetch('/audio/neural-amp-calibration.json');
    if(responses.some(response=>!response.ok)||!calibration.ok)throw Error('新音色资源不完整，请重新安装吉他音源');
    const [model,modern,table]=await Promise.all([responses[0].text(),responses[1].arrayBuffer(),calibration.json()]);
    for(const style of ['lead-soft','lead-modern'])for(const cabinet of ['british','modern'])
      compensationDb(table,style+':'+cabinet,50,50);
    return {model,modern,table};
  })().catch(error=>{assetsPromise=null;throw error});
  return assetsPromise;
}

const setParam=(param,value,context,smooth,exponential=false)=>{
  const now=context.currentTime;
  if(smooth>0){
    param.cancelAndHoldAtTime(now);
    if(exponential){param.setValueAtTime(param.value,now);param.exponentialRampToValueAtTime(value,now+smooth*3)}
    else param.setTargetAtTime(value,now,smooth);
  }else{param.cancelScheduledValues(now);param.setValueAtTime(value,now)}
};

// Shared with calibration: two cabinet branches receive the same NAM signal.
// Each is level compensated before its filters, so changing cabinet cannot
// amplify the previous cabinet's stored tail or change the nonlinear input.
export function createNeuralTone(context,source,destination,impulses) {
  const nodes=[],branches={};
  const tone=createToneSection(context,['bass','middle','treble','presence']);source.connect(tone.input);
  for(const cabinet of ['british','modern']){
    const compensation=context.createGain();compensation.gain.value=1;nodes.push(compensation);tone.output.connect(compensation);
    const cab=context.createConvolver();cab.normalize=true;cab.buffer=impulses[cabinet];nodes.push(cab);compensation.connect(cab);
    let tail=cab;
    const filter=(type,hz,q,gain=0)=>{
      const f=context.createBiquadFilter();f.type=type;f.frequency.value=hz;f.Q.value=q;f.gain.value=gain;
      tail.connect(f);nodes.push(f);tail=f;return f;
    };
    filter('highpass',55,.707);filter('peaking',650,.65,1.8);filter('peaking',3100,.85,-3.5);
    const shelf=filter('highshelf',3200,.707,-5),high=filter('lowpass',5600,.6);
    const mix=context.createGain();mix.gain.value=0;nodes.push(mix);tail.connect(mix).connect(destination);
    branches[cabinet]={compensation,shelf,high,mix};
  }
  return {
    set(value,gainFor=()=>0,smooth=.018){
      tone.set(value.tone,smooth);
      for(const [cabinet,branch]of Object.entries(branches)){
        setParam(branch.compensation.gain,10**(gainFor(cabinet)/20),context,smooth,true);
        setParam(branch.shelf.gain,-5+(value.brightness-50)*.12,context,smooth);
        setParam(branch.high.frequency,5600*2**((value.brightness-50)/100),context,smooth,true);
        const now=context.currentTime;branch.mix.gain.cancelAndHoldAtTime(now);
        if(smooth>0)branch.mix.gain.linearRampToValueAtTime(cabinet===ampCabinet(value)?1:0,now+smooth*3);
        else branch.mix.gain.setValueAtTime(cabinet===ampCabinet(value)?1:0,now);
      }
    },
    dispose(){try{source.disconnect(tone.input)}catch{};tone.disconnect();nodes.forEach(node=>node.disconnect())},
  };
}

export async function createNeuralAmp(context,destination,assets,impulses,onError=()=>{}) {
  if(context.sampleRate!==48000)throw Error('新电吉他音色需要48 kHz播放，请刷新页面后重试');
  const {NamEngine}=await import(ROOT+'engine/index.js');
  const engine=await NamEngine.attach(context),node=await engine.createNode();
  try{await node.loadModel(assets.model)}catch(error){void node.dispose().catch(()=>{});throw error}
  const input=context.createGain(),mix=context.createGain();mix.gain.value=0;
  input.connect(node);const tone=createNeuralTone(context,node,mix,impulses);mix.connect(destination);
  node.onprocessorerror=()=>{mix.gain.value=0;onError();};
  return {
    input,mix,
    set(value,smooth=.018){
      setParam(input.gain,10**(neuralDriveDb(value)/20),context,smooth,true);
      tone.set(value,cabinet=>compensationDb(assets.table,value.style+':'+cabinet,value.drive,value.brightness),smooth);
    },
    dispose(){
      input.disconnect();tone.dispose();mix.disconnect();node.disconnect();
      if(context.state!=='closed')void node.dispose().catch(()=>{});
    },
  };
}
