import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {dirname,extname,join,resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {soloSections} from '../electric-effects/solo-score.mjs';
import {makeSections} from '../electric-effects/score.mjs';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..'),web=join(root,'app/web');
const out=join(root,'experiments/.runtime/nam-amps');await mkdir(out,{recursive:true});
const assets=JSON.parse(await readFile(join(out,'assets.json'),'utf8'));
const types={'.js':'text/javascript','.mjs':'text/javascript','.json':'application/json','.nam':'application/json','.wasm':'application/wasm','.wav':'audio/wav','.flac':'audio/flac'};
const server=createServer(async(req,res)=>{
  try{
    const path=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
    if(path==='/'){res.writeHead(200,{'Content-Type':'text/html'});res.end('<title>NAM isolation test</title>');return}
    const base=path.startsWith('/nam/')?out:web;
    const file=resolve(base,'.'+(base===out?path.slice(4):path));
    if(!file.startsWith(base+sep))throw Error('outside root');
    const bytes=await readFile(file);res.writeHead(200,{'Content-Type':types[extname(file)]??'application/octet-stream'});res.end(bytes);
  }catch{if(!res.headersSent)res.writeHead(404);res.end()}
});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
let browser;
try{
  browser=await chromium.launch({headless:true,args:['--mute-audio','--autoplay-policy=no-user-gesture-required'],
    executablePath:process.env.TABLENS_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
  const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(25000);
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  // This is an actual browser AudioWorklet, not an offline-only JS emulation.
  const worklet=await page.evaluate(async()=>{
    const {NamEngine}=await import('/nam/engine/index.js');
    const ctx=new AudioContext({sampleRate:48000});await ctx.resume();
    try{
      const engine=await NamEngine.attach(ctx),node=await engine.createNode();
      node.onprocessorerror=()=>{throw Error('NAM processor failed')};
      const info=await node.loadModel(await(await fetch('/nam/D.nam')).text());
      const osc=ctx.createOscillator(),gain=ctx.createGain(),analyser=ctx.createAnalyser(),mute=ctx.createGain();
      gain.gain.value=.04;mute.gain.value=0;analyser.fftSize=2048;
      osc.frequency.value=220;osc.connect(gain).connect(node).connect(analyser).connect(mute).connect(ctx.destination);
      osc.start();await new Promise(ok=>setTimeout(ok,350));
      const values=new Float32Array(analyser.fftSize);analyser.getFloatTimeDomainData(values);
      const peak=values.reduce((m,v)=>Math.max(m,Math.abs(v)),0);
      if(peak<1e-5||!values.every(Number.isFinite))throw Error('Worklet returned no finite signal');
      osc.stop();await node.dispose();return {sampleRate:ctx.sampleRate,peak,info,crossOriginIsolated};
    }finally{await ctx.close()}
  });
  console.log('Browser worklet PASS',JSON.stringify(worklet));
  const phrase=soloSections().find(s=>s.id==='phrase');phrase.title='独奏短句 · 先听这一段';
  const extras=makeSections();const riff=extras.find(s=>s.id==='riff');riff.score.measures=riff.score.measures.slice(0,2);
  const sections=[phrase,extras.find(s=>s.id==='dynamics'),riff];
  const versions=[{id:'A',title:'现有轻过载',description:'应用当前的轻过载 55／明亮度 50。'},
    ...assets.models.map(m=>({id:m.id,title:m.title,description:'社区设备采集模型；共用相同外部箱体，不加揉弦、回音或混响。'}))];
  const metrics=[];
  for(const section of sections){
    const result=await page.evaluate(async({section,versions})=>{
      const {timeline,voicePlan}=await import('/playback.js'),{createGuitarInstrument}=await import('/guitar.js');
      const {DIRECT_PROFILE,electricAssets}=await import('/electric.js');
      const {createAmp,compensationDb}=await import('/electric-amp.js');
      const {default:createEngine}=await import('/nam/engine/offline-engine.mjs');
      const rate=48000,lead=.2,data=timeline(section.score,96),sampler=createGuitarInstrument(()=>{},DIRECT_PROFILE);
      await sampler.prepare(new OfflineAudioContext(2,1,rate),data.events);
      const options={sustain:'timed',endingSustain:'natural'},plan=sampler.shapePlan(voicePlan(data,options,sampler.naturalDuration),data,options);
      const finish=Math.max(data.total,...plan.map(v=>v.end)),length=Math.ceil((lead+finish+2)*rate);
      const context=new OfflineAudioContext(1,length,rate);await sampler.prepare(context,data.events);
      for(const voice of plan)sampler(context,voice.midi,lead+voice.start,voice.end-voice.start,voice.volume,voice.string,
        {natural:voice.natural,transitions:voice.transitions,velocity:voice.velocity,take:voice.take,
          attack:voice.attack,release:voice.release,bodyBoost:voice.bodyBoost,destination:context.destination});
      const dry=(await context.startRendering()).getChannelData(0).slice();
      const assets=await electricAssets();
      const engine=await createEngine({wasmBinary:await(await fetch('/nam/engine/nam-engine.wasm')).arrayBuffer(),locateFile:p=>p});
      const encode=channels=>{
        const interleaved=new Float32Array(channels[0].length*2);
        for(let i=0;i<channels[0].length;i++)for(let c=0;c<2;c++)interleaved[i*2+c]=channels[c][i];
        const bytes=new Uint8Array(interleaved.buffer),chunks=[];
        for(let i=0;i<bytes.length;i+=16384)chunks.push(String.fromCharCode(...bytes.subarray(i,i+16384)));
        return btoa(chunks.join(''));
      };
      const renders=[];
      for(const version of versions){
        const ctx=new OfflineAudioContext(2,length,rate),src=ctx.createBufferSource();
        let processed=dry,loadMs=null,processingMs=null,expectedSampleRate=null;
        if(version.id==='A'){
          const cab=await ctx.decodeAudioData(assets.bytes.slice(0)),amp=createAmp(ctx,ctx.destination,'overdrive',cab);
          amp.setControls({drive:55,brightness:50,gainDb:compensationDb(assets.table,'overdrive',55,50)},0);src.connect(amp.input);
        }else{
          const model=await(await fetch(`/nam/${version.id}.nam`)).text(),instance=engine._nam_createInstance(rate,128);
          const size=engine.lengthBytesUTF8(model)+1,ptr=engine._malloc(size);engine.stringToUTF8(model,ptr,size);
          const loadStart=performance.now(),ok=engine._nam_loadModel(instance,ptr,-1);engine._free(ptr);loadMs=performance.now()-loadStart;
          if(!ok)throw Error(engine.UTF8ToString(engine._nam_getLastError()));
          expectedSampleRate=engine._nam_getExpectedSampleRate(instance);
          // Old captures omit calibration metadata. Use unity input for all models;
          // report this choice rather than claiming calibrated hardware drive.
          processed=new Float32Array(length);const offset=engine._nam_getBuffer(instance)>>2,start=performance.now();
          for(let at=0;at<length;at+=128){
            const count=Math.min(128,length-at),buffer=engine.HEAPF32.subarray(offset,offset+128);
            buffer.set(dry.subarray(at,at+count));engine._nam_process(instance,count);processed.set(buffer.subarray(0,count),at);
          }
          processingMs=performance.now()-start;engine._nam_destroyInstance(instance);
          const cab=ctx.createConvolver();cab.normalize=true;cab.buffer=await ctx.decodeAudioData(assets.bytes.slice(0));
          const highpass=ctx.createBiquadFilter();highpass.type='highpass';highpass.frequency.value=55;highpass.Q.value=.707;
          src.connect(cab).connect(highpass).connect(ctx.destination);
        }
        const buffer=ctx.createBuffer(1,length,rate);buffer.copyToChannel(processed,0);src.buffer=buffer;src.start();
        const rendered=await ctx.startRendering(),channels=[rendered.getChannelData(0),rendered.getChannelData(1)];
        let peak=0;for(const channel of channels)for(const x of channel){if(!Number.isFinite(x))throw Error('nonfinite output');peak=Math.max(peak,Math.abs(x))}
        if(peak<1e-5)throw Error('silent output');
        renders.push({id:version.id,base64:encode(channels),peak,loadMs,processingMs,expectedSampleRate});
      }
      return {renders,length,rate,finish,total:data.total,lead,dryPeak:dry.reduce((a,x)=>Math.max(a,Math.abs(x)),0),
        dry:encode([dry,dry]),plan:plan.map(v=>({start:v.start,end:v.end,midi:v.midi,string:v.string,velocity:v.velocity,take:v.take}))};
    },{section,versions});
    for(const render of result.renders){
      await writeFile(join(out,`${render.id}-${section.id}.raw.f32`),Buffer.from(render.base64,'base64'));
      const {base64,...info}=render;metrics.push({section:section.id,...info});
      console.log(`${render.id}/${section.id}: peak ${render.peak.toFixed(3)}, NAM processing ${render.processingMs?.toFixed(0)??'-'} ms`);
    }
    await writeFile(join(out,`dry-${section.id}.raw.f32`),Buffer.from(result.dry,'base64'));
    const {renders,dry,...info}=result;section.render=info;
  }
  assert.deepEqual(errors,[]);
  await writeFile(join(out,'render-metrics.json'),JSON.stringify({rate:48000,versions,
    sections:sections.map(({id,title,render})=>({id,title,...render})),metrics,worklet,
    protocol:'One identical mono DI, unity input to four models lacking calibration metadata; same British cabinet. No added vibrato, delay, reverb, gate, limiter or per-note normalization.'},null,2));
  console.log('PASS: actual browser worklet; identical dry performance for every amp; app unchanged.');
}finally{await browser?.close();await new Promise(ok=>server.close(ok))}
