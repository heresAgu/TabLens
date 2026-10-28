import {ELECTRIC_SOURCE_INFO} from './electric-sources.js';
import {createGuitarInstrument} from './guitar.js';
import {createAmp,PRESETS,compensationDb} from './electric-amp.js';
import {ampSettings,ampDefaults,AMP_STYLES,isNeuralAmp,isStudioAmp,ampSource,ampCabinet,ampEffects,ampLevel} from './amp-settings.js';
import {createStudioAmp} from './electric-studio.js';
import {neuralAssets,createNeuralAmp} from './neural-amp.js';
import {createAudioSpace,spaceTail} from './audio-space.js';
import {toneHeadroom} from './amp-tone.js';

export const DIRECT_PROFILE=Object.freeze({id:'electric-direct',name:'电吉他',layered:true,outputGain:1,
  manifestUrl:'/audio/instruments/electric-direct/manifest.json'});
export const ELECTRIC_SOURCES=Object.freeze(Object.fromEntries(Object.entries(ELECTRIC_SOURCE_INFO).map(([id,info])=>
  [id,id==='electric-direct'?DIRECT_PROFILE:{id,name:info.name,layered:true,outputGain:info.outputGain,
    manifestUrl:'/audio/instruments/'+id+'/manifest.json'}])));
const CABINET='/audio/instruments/electric-direct/cabinet.wav';
let assetsPromise;
export function electricAssets() {
  assetsPromise??=Promise.all([fetch(CABINET),fetch('/audio/electric-amp-calibration.json'),(async()=>{
    for(const url of ['/audio/instruments/electric-direct/cabinet-modern.wav','/audio/instruments/electric-nam/modern.wav']){
      try{const response=await fetch(url);if(response.ok)return await response.arrayBuffer()}catch{ /* Optional cabinet; keep the installed British cabinet usable. */ }
    }
    return null;
  })()])
    .then(async([cabinet,calibration,modern])=>{
      if(!cabinet.ok||!calibration.ok)throw Error('电吉他效果音源未安装，请运行“安装吉他音源.cmd”');
      const table=await calibration.json();
      for(const id of Object.keys(PRESETS))compensationDb(table,id,55,50);
      return {bytes:await cabinet.arrayBuffer(),modern,table};
    }).catch(error=>{assetsPromise=null;throw error;});
  return assetsPromise;
}

export function createElectricInstrument(status=()=>{},{neuralAvailable=true,sourceAvailable=()=>true,onSourceReady=()=>{}}={}) {
  const samplers=new Map(),impulses=new WeakMap();
  const samplerFor=id=>{
    if(!samplers.has(id))samplers.set(id,createGuitarInstrument(status,ELECTRIC_SOURCES[id]));
    return samplers.get(id);
  };
  let actualSource='electric-direct';
  let sourceNotice='',sourceRevision=0;
  const requestedSource=()=>sourceAvailable(ampSource(settings))?ampSource(settings):'electric-direct';
  const neuralImpulses=new WeakMap(),modernImpulses=new WeakMap();
  const byContext=new WeakMap(),graphs=new Set();
  let settings=ampSettings(),table;
  const smooth=(param,value,context,immediate=false)=>{
    const now=context.currentTime;
    if(immediate){param.cancelScheduledValues(now);param.setValueAtTime(value,now);}
    else{param.cancelAndHoldAtTime(now);param.setTargetAtTime(value,now,.014);}
  };
  const apply=(graph,immediate=false)=>{
    if(graph.retired)return;
    const studio=isStudioAmp(settings),neural=isNeuralAmp(settings),effective=neural?ampDefaults('overdrive'):settings;
    for(const [id,branch] of Object.entries(graph.branches)) {
      const cabinet=ampCabinet(effective)==='modern'&&modernImpulses.has(graph.context)?'modern':'british';
      const key=cabinet==='modern'&&table.presets[id+':modern']?id+':modern':id;
      branch.amp.setControls({drive:effective.drive,brightness:effective.brightness,tone:effective.tone,cabinet,
        gainDb:compensationDb(table,key,effective.drive,effective.brightness)},immediate?0:.018);
      smooth(branch.mix.gain,(!neural||!graph.neural||graph.failed)&&id===effective.style?1:0,graph.context,immediate);
    }
    if(graph.neural){
      if(neural)graph.neural.set(settings,immediate?0:.018);
      smooth(graph.neural.mix.gain,neural&&!graph.failed?1:0,graph.context,immediate);
    }
    graph.space.set(ampEffects(settings),immediate?0:.018);
    if(studio&&!graph.studio){
      graph.studio=createStudioAmp(graph.context,graph.studioMix,{
        cabinets:{british:impulses.get(graph.context),modern:modernImpulses.get(graph.context)??impulses.get(graph.context)},
        modernAvailable:modernImpulses.has(graph.context),calibration:table
      },settings);
      graph.input.connect(graph.studio.input);
    }
    if(studio)graph.studio.set(settings,immediate?0:.018);
    smooth(graph.legacyMix.gain,studio?0:1,graph.context,immediate);
    smooth(graph.studioMix.gain,studio?1:0,graph.context,immediate);
    smooth(graph.level.gain,ampLevel(settings)/100*toneHeadroom(graph.context,settings.tone),graph.context,immediate);
  };
  const prepareSource=async graph=>{
    const id=requestedSource(),generation=++graph.sourceGeneration,revision=++sourceRevision;
    if(graph.source!==id)sourceNotice=`正在准备 ${ELECTRIC_SOURCES[id].name}…`;
    try{
      await samplerFor(id).prepare(graph.context,graph.events);
      if(graph.retired||generation!==graph.sourceGeneration)return;
      graph.source=id;actualSource=id;onSourceReady();
      if(revision===sourceRevision)sourceNotice=ampSource(settings)!==id?'此谱音源未安装，暂用原版 Direct。':'';
      if(ampSource(settings)!==id)status('此谱的电吉他音源未安装，暂用原版 Direct 音源');
    }catch(error){
      if(!graph.retired&&generation===graph.sourceGeneration){
        if(revision===sourceRevision)sourceNotice=`所选音源准备失败：${error.message}`;
        status(`${error.message}；当前已准备好的音源继续播放`);
      }
      if(!graph.source)throw error;
    }finally{
      if(graph.retired&&revision===sourceRevision)sourceNotice='';
    }
  };
  const prepareNeural=graph=>{
    if(graph.neural||graph.failed||!neuralAvailable)return Promise.resolve();
    graph.pending??=(async()=>{
      try{
        const assets=await neuralAssets(),context=graph.context;
        if(graph.retired||context.state==='closed')return;
        if(!neuralImpulses.has(context))neuralImpulses.set(context,{
          british:impulses.get(context),modern:await context.decodeAudioData(assets.modern.slice(0))});
        const sound=await createNeuralAmp(context,graph.bus,assets,neuralImpulses.get(context),()=>{
          if(!graph.retired){graph.failed=true;apply(graph);status('新音色处理失败，暂用现有轻过载；已保存的设置保留');}
        });
        if(graph.retired||context.state==='closed'){sound.dispose();return;}
        graph.neural=sound;graph.input.connect(sound.input);
        // Set all tone controls before opening the new branch.
        sound.set(isNeuralAmp(settings)?settings:ampDefaults('lead-soft'),0);apply(graph,!graph.enabled);
        if(isNeuralAmp(settings))status(`电吉他 · ${AMP_STYLES[settings.style]}已就绪`);
      }catch(error){
        if(!graph.retired){graph.failed=true;apply(graph);status(`${error.message}；暂用现有轻过载，已保存的设置保留`);}
      }
    })();
    return graph.pending;
  };
  const dispose=graph=>{
    graph.input.disconnect();graph.space.dispose();graph.bus.disconnect();graph.level.disconnect();graph.gate.disconnect();
    graph.legacyMix.disconnect();graph.studioMix.disconnect();graph.meter.disconnect();graph.studio?.dispose();
    for(const branch of Object.values(graph.branches)){branch.amp.disconnect();branch.mix.disconnect();}
    graph.neural?.dispose();graphs.delete(graph);
  };
  const retire=graph=>{
    if(graph.retired)return;
    graph.retired=true;graph.destinations.delete(graph.destination);
    // A fresh graph on resume clears cabinet, delay, room and neural history.
    // Fade the old graph first so stopping does not create a discontinuity.
    smooth(graph.gate.gain,0,graph.context);
    if(graph.context.state==='closed')dispose(graph);
    else setTimeout(()=>dispose(graph),100);
  };
  const graphFor=(context,destination)=>{
    let destinations=byContext.get(context);
    if(!destinations){destinations=new WeakMap();byContext.set(context,destinations);}
    if(!destinations.has(destination)) {
      const impulse=impulses.get(context);if(!impulse)throw Error('电吉他效果尚未准备好');
      const input=context.createGain(),gate=context.createGain(),bus=context.createGain(),level=context.createGain();
      const legacyMix=context.createGain(),studioMix=context.createGain(),meter=context.createAnalyser();meter.fftSize=1024;
      legacyMix.connect(level);studioMix.gain.value=0;studioMix.connect(level);
      gate.gain.value=0;level.connect(meter).connect(gate).connect(destination);
      const graph={context,input,gate,bus,level,legacyMix,studioMix,meter,destination,destinations,branches:{},enabled:false,
        source:null,events:[],sourceGeneration:0,space:createAudioSpace(context,bus,legacyMix),retired:false};
      // Keeping the branches warm allows continuous style changes without
      // restarting samples, losing sustained notes, or distorting the metronome.
      for(const id of Object.keys(PRESETS)) {
        const mix=context.createGain();mix.gain.value=0;mix.connect(bus);
        const amp=createAmp(context,mix,id,impulse,modernImpulses.get(context)??impulse);input.connect(amp.input);
        graph.branches[id]={amp,mix};
      }
      apply(graph,true);destinations.set(destination,graph);graphs.add(graph);
    }
    return destinations.get(destination);
  };
  const instrument=(context,midi,when,duration,volume,string,options={})=>{
    const graph=graphFor(context,options.destination??context.destination);
    if(!graph.enabled){smooth(graph.gate.gain,1,context);graph.enabled=true;}
    return samplerFor(graph.source??actualSource)(context,midi,when,duration,volume,string,{...options,destination:graph.input});
  };
  instrument.prepare=async(context,events,destination=context.destination)=>{
    const assets=await electricAssets();
    table=assets.table;
    if(!impulses.has(context))impulses.set(context,await context.decodeAudioData(assets.bytes.slice(0)));
    if(assets.modern&&!modernImpulses.has(context))modernImpulses.set(context,await context.decodeAudioData(assets.modern.slice(0)));
    const graph=graphFor(context,destination);
    graph.events=events;await prepareSource(graph);
    if(isNeuralAmp(settings)){
      await prepareNeural(graph);
      if(!neuralAvailable)status('新音色资源未安装，暂用现有轻过载；运行“安装吉他音源.cmd”后刷新');
      else if(!graph.failed)status(`电吉他 · ${AMP_STYLES[settings.style]}已就绪`);
    }else status(`电吉他 · ${AMP_STYLES[settings.style]}已就绪${ampCabinet(settings)==='modern'&&!assets.modern?'（现代箱体未安装，暂用英式箱体）':''}`);
  };
  instrument.naturalDuration=(...args)=>samplerFor(actualSource).naturalDuration(...args);
  instrument.shapePlan=(...args)=>samplerFor(actualSource).shapePlan?.(...args)??args[0];
  instrument.setAmp=value=>{
    const next=ampSettings(value);if(JSON.stringify(next)===JSON.stringify(settings))return;
    const sourceChanged=ampSource(next)!==ampSource(settings);settings=next;
    for(const graph of graphs) {
      if(graph.context.state==='closed') {retire(graph);}
      else if(!graph.retired){
        apply(graph);
        if(sourceChanged&&graph.events.length)void prepareSource(graph).catch(()=>{});
        if(isNeuralAmp(settings)&&!graph.neural&&!graph.failed)void prepareNeural(graph);
      }
    }
  };
  instrument.silence=context=>{
    for(const graph of graphs)if(graph.context===context)retire(graph);
  };
  instrument.tailDuration=()=>{
    const effects=ampEffects(settings);
    const effectTail=Math.max(spaceTail(effects),isStudioAmp(settings)&&effects.reverb.enabled?1.6:0);
    let tail=effectTail;
    for(const graph of graphs)if(!graph.retired){
      const cabinet=isNeuralAmp(settings)&&graph.neural&&!graph.failed
        ?neuralImpulses.get(graph.context)?.[ampCabinet(settings)]
        :ampCabinet(settings)==='modern'&&modernImpulses.has(graph.context)?modernImpulses.get(graph.context):impulses.get(graph.context);
      tail=Math.max(tail,effectTail+(ampCabinet(settings)==='none'?0:cabinet?.duration??0)+.1);
    }
    return tail;
  };
  const meterValues=new Float32Array(1024);
  instrument.sourceStatus=()=>sourceNotice;
  instrument.peak=()=>{
    let peak=0;
    for(const graph of graphs)if(!graph.retired){graph.meter.getFloatTimeDomainData(meterValues);for(const value of meterValues)peak=Math.max(peak,Math.abs(value));}
    return peak;
  };
  return instrument;
}
