import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,writeFile,mkdir,copyFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {dirname,resolve,join,sep,extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import createEngine from '../.runtime/nam-amps/engine/offline-engine.mjs';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const out=join(root,'experiments/.runtime/clean-amp-audition'),web=join(root,'app/web');
const previous=join(root,'experiments/.runtime/guitar-source-audition');
const nam=join(root,'experiments/.runtime/nam-amps');
await mkdir(out,{recursive:true});
const performance=JSON.parse(await readFile(join(previous,'sources.json'),'utf8'));
const sections=performance.sections.map(({id,title,rate,frames,lead})=>({id,title,rate,frames,lead}));
const readAudio=async path=>new Float32Array(new Uint8Array(await readFile(path)).buffer);
const mono=values=>Float32Array.from({length:values.length/2},(_,i)=>(values[i*2]+values[i*2+1])*.5);
const peak=values=>values.reduce((p,x)=>Math.max(p,Math.abs(x)),0);
const rms=values=>{
  const energies=[];
  for(let at=0;at<values.length;at+=4800){let energy=0,count=Math.min(4800,values.length-at);for(let i=0;i<count;i++)energy+=values[at+i]**2;energies.push(energy/count)}
  const gate=Math.max(Math.max(...energies)*.01,1e-12),selected=energies.filter(x=>x>gate);
  return Math.sqrt(selected.reduce((a,b)=>a+b,0)/selected.length);
};
const bankSources=[{id:'tele',title:'F · Telecaster 琴颈',previous:'tele-neck'},
  {id:'black',title:'C · Black / Hofner',previous:'black'}];
const versions=[{id:'reference',letter:'A',title:'原先喜欢的 A',detail:'原来的 FSBS 中等拨弦；作者已做好清音处理。'},
  {id:'dry',letter:'1',title:'原音',detail:'只播放所选音源，作为处理前的参照。'},
  {id:'current',letter:'2',title:'现有清音',detail:'现有清音音箱＋原来的英式 4×12 箱体。'},
  {id:'cab',letter:'3',title:'只换箱体',detail:'与 2 使用相同音箱，仅替换清音箱体候选。'},
  {id:'capture',letter:'4',title:'只换清音模型',detail:'换成 DRRI 清音采集，保留 2 的箱体和箱体后处理。'}];
const sourceData={};
// A repeatable digital input reference, not a physical voltage calibration.
// Loudness-matched listening exports must never become the amp input.
const inputReference=mono(await readAudio(join(nam,'dry-phrase.raw.f32')));
const targetInput=rms(inputReference),inputMetrics={targetRms:targetInput,reference:'previous unprocessed FSBS DI phrase',hardwareCalibrated:false};
for(const source of bankSources){
  sourceData[source.id]=[];
  for(const section of sections){
    const audio=await readAudio(join(previous,`${source.previous}-${section.id}.raw.f32`));
    assert.equal(audio.length,section.frames*2);
    sourceData[source.id].push({section,audio,dry:mono(audio)});
  }
  const joined=Float32Array.from(sourceData[source.id].flatMap(item=>Array.from(item.dry)));
  const gain=Math.min(targetInput/rms(joined),.25/peak(joined));
  inputMetrics[source.id]={gain,gainDb:20*Math.log10(gain),sourceRms:rms(joined),inputRms:rms(joined)*gain,inputPeak:peak(joined)*gain};
}
for(const section of sections)await copyFile(join(previous,`reference-${section.id}.raw.f32`),join(out,`reference-${section.id}.raw.f32`));
const modelBytes=await readFile(join(out,'assets/clean.nam')),model=JSON.parse(modelBytes);
assert.equal(model.architecture,'WaveNet');assert.equal(model.sample_rate,48000);
const engine=await createEngine({wasmBinary:await readFile(join(nam,'engine/nam-engine.wasm')),locateFile:p=>p});
const metrics=[];
function capture(dry){
  const id=engine._nam_createInstance(48000,128),text=modelBytes.toString('utf8');
  try{
    const size=engine.lengthBytesUTF8(text)+1,pointer=engine._malloc(size);engine.stringToUTF8(text,pointer,size);
    const loaded=engine._nam_loadModel(id,pointer,-1);engine._free(pointer);
    assert.equal(loaded,1,engine.UTF8ToString(engine._nam_getLastError()));
    assert.equal(engine._nam_getExpectedSampleRate(id),48000);
    const offset=engine._nam_getBuffer(id)>>2,processed=new Float32Array(dry.length),start=globalThis.performance.now();
    for(let at=0;at<dry.length;at+=128){
      const count=Math.min(128,dry.length-at),buffer=engine.HEAPF32.subarray(offset,offset+128);
      buffer.fill(0);buffer.set(dry.subarray(at,at+count));engine._nam_process(id,count);processed.set(buffer.subarray(0,count),at);
    }
    assert.ok(processed.every(Number.isFinite));assert.ok(peak(processed)>1e-6);
    return {processed,seconds:(globalThis.performance.now()-start)/1000};
  }finally{engine._nam_destroyInstance(id)}
}
const types={'.js':'text/javascript','.mjs':'text/javascript','.json':'application/json','.wav':'audio/wav','.f32':'application/octet-stream'};
const server=createServer(async(req,res)=>{
  try{
    res.setHeader('Cache-Control','no-store');
    const path=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
    if(path==='/'){res.setHeader('Content-Type','text/html');res.end('<title>Clean amp comparison</title>');return}
    const base=path.startsWith('/experiment/')?out:web;
    const file=resolve(base,'.'+(base===out?path.slice('/experiment'.length):path));
    if(!file.startsWith(base+sep))throw Error('Outside static root');
    const bytes=await readFile(file);res.setHeader('Content-Type',types[extname(file)]??'application/octet-stream');res.end(bytes);
  }catch{res.statusCode=404;res.end()}
});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));let browser;
try{
  browser=await chromium.launch({headless:true,args:['--mute-audio'],executablePath:process.env.TABLENS_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
  const page=await browser.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  for(const source of bankSources){
    for(const {section,audio,dry}of sourceData[source.id]){
      const calibrated=Float32Array.from(dry,x=>x*inputMetrics[source.id].gain);
      await writeFile(join(out,'input.raw.f32'),Buffer.from(calibrated.buffer));
      const modeled=capture(calibrated);
      await writeFile(join(out,'capture-input.raw.f32'),Buffer.from(modeled.processed.buffer));
      await writeFile(join(out,`${source.id}-dry-${section.id}.raw.f32`),Buffer.from(audio.buffer));
      for(const route of ['current','cab','capture']){
        const result=await page.evaluate(async({route,frames})=>{
          const {createAmp,compensationDb,PRESETS}=await import('/electric-amp.js');
          const ctx=new OfflineAudioContext(2,frames,48000),src=ctx.createBufferSource();
          const values=new Float32Array(await(await fetch('/experiment/'+(route==='capture'?'capture-input.raw.f32':'input.raw.f32'))).arrayBuffer());
          const buffer=ctx.createBuffer(1,frames,48000);buffer.copyToChannel(values,0);src.buffer=buffer;
          const cab=await ctx.decodeAudioData(await(await fetch(route==='cab'?'/experiment/assets/candidate-cab.wav':'/audio/instruments/electric-direct/cabinet.wav')).arrayBuffer());
          if(route!=='capture'){
            const table=await(await fetch('/audio/electric-amp-calibration.json')).json();
            const amp=createAmp(ctx,ctx.destination,'clean',cab);
            amp.setControls({drive:55,brightness:50,gainDb:compensationDb(table,'clean',55,50)},0);src.connect(amp.input);
          }else{
            // Preserve the original clean branch from its cabinet onward.
            // Only the pre-cab amp stage is replaced by the device capture.
            const convolver=ctx.createConvolver();convolver.normalize=true;convolver.buffer=cab;src.connect(convolver);let tail=convolver;
            for(const [type,hz,q,gain]of [['highpass',55,.707,0],['peaking',1700,.75,0],['peaking',3600,1.1,-.8],['highshelf',2200,.707,0],['lowpass',PRESETS.clean.high,.707,0]]){
              const node=ctx.createBiquadFilter();node.type=type;node.frequency.value=hz;node.Q.value=q;node.gain.value=gain;tail.connect(node);tail=node;
            }
            const output=ctx.createGain();output.gain.value=.45;tail.connect(output).connect(ctx.destination);
          }
          src.start();const rendered=await ctx.startRendering(),interleaved=new Float32Array(frames*2);let peak=0;
          for(let i=0;i<frames;i++)for(let c=0;c<2;c++){
            const value=rendered.getChannelData(c)[i];if(!Number.isFinite(value))throw Error('Nonfinite audio');
            interleaved[i*2+c]=value;peak=Math.max(peak,Math.abs(value));
          }
          if(peak<1e-7)throw Error('Silent output');
          const bytes=new Uint8Array(interleaved.buffer),chunks=[];
          for(let i=0;i<bytes.length;i+=16384)chunks.push(String.fromCharCode(...bytes.subarray(i,i+16384)));
          return {audio:btoa(chunks.join('')),peak,cabinetDuration:cab.duration};
        },{route,frames:section.frames});
        await writeFile(join(out,`${source.id}-${route}-${section.id}.raw.f32`),Buffer.from(result.audio,'base64'));
        metrics.push({source:source.id,section:section.id,route,peak:result.peak,cabinetDuration:result.cabinetDuration,captureSeconds:modeled.seconds});
      }
      console.log('Rendered',source.id,section.id,'NAM',modeled.seconds.toFixed(2),'s');
    }
  }
  assert.deepEqual(errors,[]);
  const manifest={sources:bankSources,versions,sections,inputMetrics,metrics,
    model:{name:model.metadata?.name,sha256:createHash('sha256').update(modelBytes).digest('hex'),source:'https://github.com/tondo-audio/timbro/blob/main/resources/profiles/clean.nam',inputLevelDbu:model.metadata?.input_level_dbu??null},
    protocol:'Native pre-normalization sources. One static input gain per bank matched to prior app DI, not hardware calibration. Same input for all processed routes. 2: original clean55/British cab; 3: replace only IR; 4: replace pre-cab amp with clean capture, keep original cabinet and post-cab filters. No added spatial effects, compression, gate, limiter or per-note normalization. One output gain per complete version follows.'};
  await writeFile(join(out,'render-metrics.json'),JSON.stringify(manifest,null,2));
}finally{await browser?.close();await new Promise(ok=>server.close(ok))}
