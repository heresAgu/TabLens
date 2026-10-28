// Measure fixed control-dependent output compensation, never per-note leveling.
import {createServer} from 'node:http';
import {readFile,writeFile} from 'node:fs/promises';
import {dirname,resolve,join,extname,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..'),web=join(root,'app/web'),samples=join(root,'experiments/.runtime/nam-amps');
const server=createServer(async(req,res)=>{
  try{
    const path=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
    if(path==='/'){res.setHeader('Content-Type','text/html');res.end('<title>NAM calibration</title>');return}
    const base=path.startsWith('/fixture/')?samples:web,file=resolve(base,'.'+(base===samples?path.slice(8):path));
    if(!file.startsWith(base+sep))throw Error('outside root');
    const bytes=await readFile(file);res.setHeader('Content-Type',['.js','.mjs'].includes(extname(file))?'text/javascript':'application/octet-stream');res.end(bytes);
  }catch{res.statusCode=404;res.end()}
});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
let browser;
try{
  browser=await chromium.launch({headless:true,args:['--mute-audio'],executablePath:process.env.TABLENS_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
  const page=await browser.newPage();await page.goto(`http://127.0.0.1:${server.address().port}`);
  page.on('console',message=>{if(message.type()==='log')console.log(message.text())});
  const table=await page.evaluate(async()=>{
    const rate=48000,{default:createEngine}=await import('/fixture/engine/offline-engine.mjs');
    const {createNeuralTone}=await import('/neural-amp.js');
    const engine=await createEngine({wasmBinary:await(await fetch('/fixture/engine/nam-engine.wasm')).arrayBuffer(),locateFile:p=>p});
    const names=['phrase','dynamics','riff'],gaps=rate*.4;
    async function combine(prefix){
      const clips=await Promise.all(names.map(async id=>new Float32Array(await(await fetch(`/fixture/${prefix}-${id}.raw.f32`)).arrayBuffer())));
      const length=clips.reduce((n,clip)=>n+clip.length/2,0)+gaps*(clips.length-1),out=new Float32Array(length);let at=0;
      for(const clip of clips){for(let i=0;i<clip.length/2;i++)out[at+i]=clip[i*2];at+=clip.length/2+gaps}return out;
    }
    const dry=await combine('dry'),reference=await combine('A'),length=dry.length;
    const json=await(await fetch('/audio/instruments/electric-nam/jvm-od1.nam')).text(),impulses={};
    const decoder=new OfflineAudioContext(1,1,rate);
    for(const [id,url]of [['british','/audio/instruments/electric-direct/cabinet.wav'],['modern','/audio/instruments/electric-nam/modern.wav']])
      impulses[id]=await decoder.decodeAudioData(await(await fetch(url)).arrayBuffer());
    function loudness(buffer){
      const a=buffer.getChannelData(2),b=buffer.getChannelData(3),block=Math.round(rate*.4),hop=Math.round(rate*.1),powers=[];
      let sum=0;for(let i=0;i<block;i++)sum+=a[i]*a[i]+b[i]*b[i];powers.push(sum/block);
      for(let end=block+hop;end<=length;end+=hop){
        for(let i=end-hop;i<end;i++)sum+=a[i]*a[i]+b[i]*b[i];
        for(let i=end-block-hop;i<end-block;i++)sum-=a[i]*a[i]+b[i]*b[i];
        powers.push(Math.max(0,sum/block));
      }
      const absolute=powers.filter(p=>p>10**((-70+.691)/10));
      const mean=absolute.reduce((a,b)=>a+b,0)/absolute.length,gated=absolute.filter(p=>p>mean*.1);
      if(!gated.length)throw Error('Silent calibration');return -.691+10*Math.log10(gated.reduce((a,b)=>a+b,0)/gated.length);
    }
    async function measure(signal,brightness=50,cabinet='british',bypass=false){
      const context=new OfflineAudioContext(4,length,rate),source=context.createBufferSource(),bus=context.createGain();
      const buffer=context.createBuffer(1,length,rate);buffer.copyToChannel(signal,0);source.buffer=buffer;
      let tone;if(bypass)source.connect(bus);else{tone=createNeuralTone(context,source,bus,impulses);tone.set({brightness,cabinet},()=>0,0)}
      const splitter=context.createChannelSplitter(2),merger=context.createChannelMerger(4);
      // Duplicate mono to two explicit channels before measuring, like the player.
      const dual=context.createChannelMerger(2);bus.connect(dual,0,0);bus.connect(dual,0,1);dual.connect(splitter);
      splitter.connect(merger,0,0);splitter.connect(merger,1,1);
      const high=context.createBiquadFilter();high.type='highpass';high.frequency.value=38.135;high.Q.value=.5003;
      const shelf=context.createBiquadFilter();shelf.type='highshelf';shelf.frequency.value=1681.974;shelf.gain.value=4;
      const weighted=context.createChannelSplitter(2);dual.connect(high).connect(shelf).connect(weighted);weighted.connect(merger,0,2);weighted.connect(merger,1,3);
      merger.connect(context.destination);source.start();const rendered=await context.startRendering();
      let peak=0;for(const value of rendered.getChannelData(0))peak=Math.max(peak,Math.abs(value));
      const level=loudness(rendered);tone?.dispose();return {level,peak};
    }
    const baseline=await measure(reference,50,'british',true),measurements={};
    for(const db of [-18,-12,-6,0,6,12]){
      const id=engine._nam_createInstance(rate,128),size=engine.lengthBytesUTF8(json)+1,ptr=engine._malloc(size);engine.stringToUTF8(json,ptr,size);
      const ok=engine._nam_loadModel(id,ptr,-1);engine._free(ptr);if(!ok)throw Error(engine.UTF8ToString(engine._nam_getLastError()));
      const offset=engine._nam_getBuffer(id)>>2,signal=new Float32Array(length),gain=10**(db/20);
      for(let at=0;at<length;at+=128){const count=Math.min(128,length-at),buffer=engine.HEAPF32.subarray(offset,offset+128);
        for(let i=0;i<count;i++)buffer[i]=dry[at+i]*gain;engine._nam_process(id,count);signal.set(buffer.subarray(0,count),at)}
      engine._nam_destroyInstance(id);
      for(const cabinet of ['british','modern'])for(const brightness of [0,50,100]){
        const info=await measure(signal,brightness,cabinet);
        const gainDb=Math.min(baseline.level-info.level,20*Math.log10(.72/info.peak));
        measurements[`${db}:${cabinet}:${brightness}`]={gainDb,...info};
      }
      console.log('Measured NAM input '+db+' dB');
    }
    const presets={};
    for(const style of ['lead-soft','lead-modern'])for(const cabinet of ['british','modern']){
      const rows=[];
      for(const drive of [0,25,50,75,100])for(const brightness of [0,50,100]){
        const db=(style==='lead-soft'?-6:0)+(drive-50)*.24;
        rows.push({drive,brightness,gainDb:measurements[`${db}:${cabinet}:${brightness}`].gainDb});
      }
      presets[style+':'+cabinet]=rows;
    }
    return {version:1,sampleRate:rate,reference:{style:'overdrive',drive:55,brightness:50,level:baseline.level},
      method:'K-like gated level on one shared melody/dynamics/riff fixture; fixed control-dependent gains; no per-note leveling.',presets};
  });
  await writeFile(join(web,'audio/neural-amp-calibration.json'),JSON.stringify(table,null,2)+'\n');
  console.log('PASS: 60 calibrated control positions; fixed output compensation written.');
}finally{await browser?.close();await new Promise(ok=>server.close(ok))}
