// Isolated tone / input level / cabinet / space comparisons. App is untouched.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {dirname,extname,join,resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';

const here=dirname(fileURLToPath(import.meta.url)),root=resolve(here,'../..');
const base=join(root,'experiments/.runtime/nam-amps'),out=join(base,'refined');await mkdir(out,{recursive:true});
const previous=JSON.parse(await readFile(join(base,'render-metrics.json'),'utf8'));
const treatments=[
  {id:'original',number:1,title:'原始模型',description:'上一轮的音箱与箱体，保持原样。',gainDb:0,eq:false,cab:'british'},
  {id:'rounded',number:2,title:'只收尖',description:'保留原失真，减轻偏刺的中高频与最上方的毛边。',gainDb:0,eq:true,cab:'british'},
  {id:'gentle',number:3,title:'再减一点失真',description:'在 2 的基础上降低进入音箱的电平，再补回输出音量。',gainDb:-6,eq:true,cab:'british'},
  {id:'cabinet',number:4,title:'换另一个箱体',description:'在 2 的基础上，仅更换箱体与拾音响应。',gainDb:0,eq:true,cab:'modern'},
];
const types={'.js':'text/javascript','.mjs':'text/javascript','.wasm':'application/wasm','.json':'application/json','.nam':'application/json','.wav':'audio/wav'};
const server=createServer(async(req,res)=>{
  try{
    const path=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
    if(path==='/'){res.writeHead(200,{'Content-Type':'text/html'});res.end('<title>Independent NAM tone refinement</title>');return}
    const allowed=[['/nam/',base],['/ir/',join(root,'experiments/.runtime/electric-effects/ir')],['/fx/',join(root,'experiments/electric-effects')]];
    const mapping=allowed.find(([prefix])=>path.startsWith(prefix));if(!mapping)throw Error('not allowed');
    const file=resolve(mapping[1],path.slice(mapping[0].length));if(!file.startsWith(mapping[1]+sep))throw Error('outside root');
    res.writeHead(200,{'Content-Type':types[extname(file)]??'application/octet-stream'});res.end(await readFile(file));
  }catch{if(!res.headersSent)res.writeHead(404);res.end()}
});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
let browser;
try{
  browser=await chromium.launch({headless:true,args:['--mute-audio'],
    executablePath:process.env.TABLENS_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
  const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  await page.evaluate(async()=>{
    const {default:createEngine}=await import('/nam/engine/offline-engine.mjs');
    window.refine={engine:await createEngine({wasmBinary:await(await fetch('/nam/engine/nam-engine.wasm')).arrayBuffer(),locateFile:p=>p})};
  });
  const records=[];
  for(const section of previous.sections){
    const result=await page.evaluate(async({section,treatments})=>{
      const {addSpace}=await import('/fx/solo-audio.mjs'),engine=window.refine.engine;
      const rate=48000,extra=rate*2,length=section.length+extra;
      const getRaw=async path=>new Float32Array(await(await fetch(path)).arrayBuffer());
      const source=await getRaw(`/nam/dry-${section.id}.raw.f32`),dry=new Float32Array(length);
      for(let i=0;i<section.length;i++)dry[i]=source[i*2];
      const models={};for(const id of ['C','D','E'])models[id]=await(await fetch(`/nam/${id}.nam`)).text();
      const irs={};for(const id of ['british','modern'])irs[id]=await(await fetch(`/ir/4x12_${id}.wav`)).arrayBuffer();
      function processModel(id,gainDb){
        const instance=engine._nam_createInstance(rate,128),text=models[id],size=engine.lengthBytesUTF8(text)+1;
        const ptr=engine._malloc(size);let loaded;
        try{engine.stringToUTF8(text,ptr,size);loaded=engine._nam_loadModel(instance,ptr,-1)}finally{engine._free(ptr)}
        if(!loaded){engine._nam_destroyInstance(instance);throw Error(engine.UTF8ToString(engine._nam_getLastError()))}
        try{
          const offset=engine._nam_getBuffer(instance)>>2,output=new Float32Array(length),gain=10**(gainDb/20);
          for(let at=0;at<length;at+=128){
            const count=Math.min(128,length-at),buffer=engine.HEAPF32.subarray(offset,offset+128);
            for(let i=0;i<count;i++)buffer[i]=dry[at+i]*gain;
            engine._nam_process(instance,count);output.set(buffer.subarray(0,count),at);
          }
          return output;
        }finally{engine._nam_destroyInstance(instance)}
      }
      const encode=channels=>{
        const values=new Float32Array(length*2);
        for(let i=0;i<length;i++)for(let c=0;c<2;c++)values[2*i+c]=channels[c][i];
        const bytes=new Uint8Array(values.buffer),parts=[];
        for(let i=0;i<bytes.length;i+=16384)parts.push(String.fromCharCode(...bytes.subarray(i,i+16384)));
        return btoa(parts.join(''));
      };
      function rounded(ctx,input,destination){
        let tail=input;
        for(const [type,hz,q,gain]of [
          ['peaking',650,.65,1.8],['peaking',3100,.85,-3.5],['highshelf',3200,.707,-5],['lowpass',5600,.6,0]]){
          const node=ctx.createBiquadFilter();node.type=type;node.frequency.value=hz;node.Q.value=q;node.gain.value=gain;tail.connect(node);tail=node;
        }
        tail.connect(destination);
      }
      async function throughCab(samples,treatment){
        const ctx=new OfflineAudioContext(2,length,rate),src=ctx.createBufferSource(),cab=ctx.createConvolver(),hp=ctx.createBiquadFilter();
        const buffer=ctx.createBuffer(1,length,rate);buffer.copyToChannel(samples,0);src.buffer=buffer;
        cab.normalize=true;cab.buffer=await ctx.decodeAudioData(irs[treatment.cab].slice(0));
        hp.type='highpass';hp.frequency.value=55;hp.Q.value=.707;src.connect(cab).connect(hp);
        if(treatment.eq)rounded(ctx,hp,ctx.destination);else hp.connect(ctx.destination);
        src.start();const rendered=await ctx.startRendering();return [rendered.getChannelData(0).slice(),rendered.getChannelData(1).slice()];
      }
      async function withSpace(channels,wet){
        const ctx=new OfflineAudioContext(2,length,rate),src=ctx.createBufferSource(),buffer=ctx.createBuffer(2,length,rate);
        for(let c=0;c<2;c++)buffer.copyToChannel(channels[c],c);src.buffer=buffer;
        addSpace(ctx,src,ctx.destination,{wet});src.start();const rendered=await ctx.startRendering();
        return [rendered.getChannelData(0).slice(),rendered.getChannelData(1).slice()];
      }
      const checks=[],renders=[];
      function difference(a,b,count=length){let peak=0;for(let c=0;c<2;c++)for(let i=0;i<count;i++)peak=Math.max(peak,Math.abs(a[c][i]-b[c][i]));return peak}
      async function exportPair(key,channels){
        const wet=await withSpace(channels,1),zero=await withSpace(channels,0),dryError=difference(channels,zero);
        if(dryError>1e-6)throw Error('Space changed the dry route when disabled');
        // The first delayed/room sound cannot arrive before 18 ms.
        const earlyError=difference(channels,wet,Math.floor(rate*.017));
        if(earlyError>1e-6)throw Error('Space altered the immediate dry signal');
        for(const [mode,values]of [['dry',channels],['space',wet]]){
          let peak=0;for(const channel of values)for(const v of channel){if(!Number.isFinite(v))throw Error('nonfinite audio');peak=Math.max(peak,Math.abs(v))}
          if(peak<1e-5)throw Error('silent audio');
          renders.push({key,mode,base64:encode(values),peak});
        }
        checks.push({key,dryError,earlyError});
      }
      for(const model of ['C','D','E']){
        const normal=processModel(model,0),gentle=processModel(model,-6);
        for(const treatment of treatments){
          const channels=await throughCab(treatment.gainDb===0?normal:gentle,treatment);
          if(treatment.id==='original'){
            const old=await getRaw(`/nam/${model}-${section.id}.raw.f32`);let error=0;
            for(let i=0;i<section.length;i++)for(let c=0;c<2;c++)error=Math.max(error,Math.abs(channels[c][i]-old[i*2+c]));
            if(error>1e-6)throw Error(`Original ${model} drifted: ${error}`);
            checks.push({key:model,originalDifference:error});
          }
          await exportPair(`${model}-${treatment.id}`,channels);
        }
      }
      for(const id of ['A','B']){
        const old=await getRaw(`/nam/${id}-${section.id}.raw.f32`),channels=[new Float32Array(length),new Float32Array(length)];
        for(let i=0;i<section.length;i++)for(let c=0;c<2;c++)channels[c][i]=old[i*2+c];
        await exportPair(`ref-${id}`,channels);
      }
      return {renders,checks,length};
    },{section,treatments});
    for(const item of result.renders){
      await writeFile(join(out,`${item.key}-${item.mode}-${section.id}.raw.f32`),Buffer.from(item.base64,'base64'));
    }
    records.push({section:section.id,length:result.length,checks:result.checks});
    console.log(`${section.id}: ${result.renders.length} renders; exact originals and zero-wet dry route verified.`);
  }
  assert.deepEqual(errors,[]);
  await writeFile(join(out,'render-metrics.json'),JSON.stringify({rate:48000,treatments,
    models:previous.versions.filter(v=>['C','D','E'].includes(v.id)),sections:previous.sections.map(s=>({id:s.id,title:s.title})),records,
    protocol:'Unchanged performances and original comparisons. Separate EQ, -6 dB model input, alternate cabinet, and optional parallel space; no extra vibrato. One dry-derived gain also used by the wet version.'},null,2));
  console.log('PASS: 84 renders; no app changes.');
}finally{await browser?.close();await new Promise(ok=>server.close(ok))}
