import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {dirname,extname,join,resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {soloSections,SOLO_VERSIONS} from './solo-score.mjs';
import {vibratoCurve,compressDI} from './solo-audio.mjs';

const here=dirname(fileURLToPath(import.meta.url)),root=resolve(here,'../..'),web=join(root,'app/web');
const out=join(root,'experiments/.runtime/electric-effects/solo');await mkdir(out,{recursive:true});
const argument=process.argv.indexOf('--reference'),reference=argument>=0?await readFile(process.argv[argument+1]):null;
const types={'.js':'text/javascript','.json':'application/json','.wav':'audio/wav','.flac':'audio/flac'};
const server=createServer(async(req,res)=>{
  try{
    const path=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
    if(path==='/'){res.writeHead(200,{'Content-Type':'text/html'});res.end('<title>Solo experiment</title>');return}
    if(path==='/reference.mp3'&&reference){res.writeHead(200,{'Content-Type':'audio/mpeg'});res.end(reference);return}
    const file=path==='/solo-audio.js'?join(here,'solo-audio.mjs'):resolve(web,'.'+path);
    if(path!=='/solo-audio.js'&&!file.startsWith(web+sep))throw Error('outside root');
    const bytes=await readFile(file);res.writeHead(200,{'Content-Type':path==='/solo-audio.js'?'text/javascript':types[extname(file)]??'application/octet-stream'});res.end(bytes);
  }catch{if(!res.headersSent)res.writeHead(404);res.end()}
});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
// These operations must not add sound to silence or exceed their declared pitch depth.
assert.ok(compressDI([new Float32Array(4410)],44100)[0].every(value=>value===0));
const check=vibratoCurve({depth:28,rate:5},3);
assert.ok(Math.max(...check)<=28&&Math.min(...check)>=-28);assert.equal(check[0],0);assert.ok(Math.abs(check.at(-1))<1e-8);
let browser;
try{
  browser=await chromium.launch({headless:true,args:['--mute-audio'],
    executablePath:process.env.TABLENS_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
  const page=await browser.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  const sections=soloSections();
  await page.evaluate(async sections=>{
    const {createGuitarInstrument}=await import('/guitar.js');
    const {DIRECT_PROFILE,electricAssets}=await import('/electric.js');
    const {timeline}=await import('/playback.js');
    const sampler=createGuitarInstrument(()=>{},DIRECT_PROFILE);
    await sampler.prepare(new OfflineAudioContext(2,1,44100),sections.flatMap(s=>timeline(s.score,96).events));
    const assets=await electricAssets();window.solo={sampler,assets};
  },sections);
  const metrics=[];
  for(const section of sections){
    const result=await page.evaluate(async({section,versions})=>{
      const {timeline,voicePlan}=await import('/playback.js'),{createAmp,compensationDb}=await import('/electric-amp.js');
      const {compressDI,vibratoCurve,addLeadEQ,addSpace}=await import('/solo-audio.js');
      const {sampler,assets}=window.solo,rate=44100,lead=.20;
      const data=timeline(section.score,96),options={sustain:'timed',endingSustain:'natural'};
      const plan=sampler.shapePlan(voicePlan(data,options,sampler.naturalDuration),data,options);
      const finish=Math.max(data.total,...plan.map(v=>v.end)),length=Math.ceil((lead+finish+2.5)*rate);
      const selected=section.vibrato.map(config=>{
        const event=data.events.find(e=>e.noteIds.includes(config.noteId)),index=event.noteIds.indexOf(config.noteId);
        return {...config,start:event.start+config.delay,string:event.strings[index]};
      });
      const encode=channels=>{
        const audio=new Float32Array(channels[0].length*2);
        for(let i=0;i<channels[0].length;i++)for(let c=0;c<2;c++)audio[i*2+c]=channels[c][i];
        const bytes=new Uint8Array(audio.buffer),chunks=[];
        for(let i=0;i<bytes.length;i+=16384)chunks.push(String.fromCharCode(...bytes.subarray(i,i+16384)));
        return btoa(chunks.join(''));
      };
      const dry={};
      for(const mode of ['steady','vibrato']){
        const context=new OfflineAudioContext(2,length,rate),modulations=[];
        await sampler.prepare(context,data.events);
        for(const voice of plan){
          const captured=[],original=context.createBufferSource;
          // detune multiplies the sampler's playbackRate, leaving its bend/slide
          // automation intact. Apply it to all body layers of this one string only.
          if(mode==='vibrato')context.createBufferSource=function(){
            const source=original.call(this),start=source.start.bind(source),stop=source.stop.bind(source);
            const item={source,start:0,end:Infinity};captured.push(item);
            source.start=(when,...args)=>{item.start=when;return start(when,...args)};
            source.stop=when=>{item.end=when;return stop(when)};return source;
          };
          try{sampler(context,voice.midi,lead+voice.start,voice.end-voice.start,voice.volume,voice.string,
            {natural:voice.natural,transitions:voice.transitions,velocity:voice.velocity,take:voice.take,
              attack:voice.attack,release:voice.release,destination:context.destination});}
          finally{context.createBufferSource=original}
          if(mode==='vibrato')for(const config of selected){
            if(config.string!==voice.string||config.start<voice.start||config.start>=voice.end-.1)continue;
            for(const item of captured){
              const begin=Math.max(lead+config.start,item.start),end=Math.min(lead+voice.end,item.end)-.01;
              if(end<=begin+.07)continue;
              const values=vibratoCurve(config,end-begin);
              item.source.detune.setValueCurveAtTime(values,begin,end-begin);
              modulations.push({noteId:config.noteId,begin:begin-lead,end:end-lead,depth:config.depth,rate:config.rate});
            }
          }
        }
        const buffer=await context.startRendering();dry[mode]=[buffer.getChannelData(0).slice(),buffer.getChannelData(1).slice()];
        if(mode==='vibrato')window.solo.modulations=modulations;
      }
      const renders=[];
      async function throughAmp(channels,version,{zeroWet=false}={}){
        const context=new OfflineAudioContext(2,length,rate),post=context.createGain();
        if(version.space)addSpace(context,post,context.destination,{wet:zeroWet?0:1});
        else post.connect(context.destination);
        const after=context.createGain();if(version.lead)addLeadEQ(context,after,post);else after.connect(post);
        const impulse=await context.decodeAudioData(assets.bytes.slice(0)),amp=createAmp(context,after,'overdrive',impulse);
        amp.setControls({drive:55,brightness:50,gainDb:compensationDb(assets.table,'overdrive',55,50)},0);
        const source=context.createBufferSource(),buffer=context.createBuffer(2,length,rate);
        channels.forEach((channel,c)=>buffer.copyToChannel(channel,c));source.buffer=buffer;source.connect(amp.input);source.start(0);
        const output=await context.startRendering();return [output.getChannelData(0).slice(),output.getChannelData(1).slice()];
      }
      for(const version of versions){
        const source=dry[version.vibrato?'vibrato':'steady'];
        const processed=version.lead?compressDI(source,rate):source;
        const channels=await throughAmp(processed,version);let peak=0;
        for(const channel of channels)for(const value of channel){if(!Number.isFinite(value))throw Error('Nonfinite solo output');peak=Math.max(peak,Math.abs(value));}
        if(peak<1e-5)throw Error('Silent solo output');
        renders.push({id:version.id,base64:encode(channels),peak});
        window.solo[version.id]=channels;
      }
      const difference=(a,b,from,to)=>{
        let peak=0;for(let c=0;c<2;c++)for(let i=Math.round(from*rate);i<Math.min(length,Math.round(to*rate));i++)peak=Math.max(peak,Math.abs(a[c][i]-b[c][i]));return peak;
      };
      const firstVibrato=selected.length?Math.min(...selected.map(v=>v.start)):Infinity;
      const earlyDifference=difference(window.solo.B,window.solo.C,0,Math.min(length/rate,lead+firstVibrato));
      if(earlyDifference>1e-6)throw Error('Vibrato changed the sound before its marked onset');
      const lateDifference=selected.length?difference(window.solo.B,window.solo.C,lead+firstVibrato+.3,finish):0;
      if(selected.length&&lateDifference<1e-4)throw Error('Vibrato did not alter the audio');
      const zeroWet=await throughAmp(compressDI(dry.vibrato,rate),versions.find(v=>v.id==='D'),{zeroWet:true});
      const dryDifference=difference(zeroWet,window.solo.C,0,length/rate);
      if(dryDifference>1e-6)throw Error('Spatial effects changed the dry path');
      let baselineDifference=null;
      if(section.id==='held'){
        const {createElectricInstrument}=await import('/electric.js');
        const context=new OfflineAudioContext(2,length,rate),production=createElectricInstrument();
        production.setAmp({style:'overdrive',drive:55,brightness:50});await production.prepare(context,data.events);
        for(const voice of plan)production(context,voice.midi,lead+voice.start,voice.end-voice.start,voice.volume,voice.string,
          {natural:voice.natural,transitions:voice.transitions,velocity:voice.velocity,take:voice.take,attack:voice.attack,release:voice.release});
        const buffer=await context.startRendering();
        baselineDifference=difference([buffer.getChannelData(0),buffer.getChannelData(1)],window.solo.A,0,length/rate);
        if(baselineDifference>1e-5)throw Error('A does not match the production instrument');
      }
      return {renders,seconds:length/rate,total:data.total,finish,lead,
        firstVibrato:Number.isFinite(firstVibrato)?firstVibrato:null,earlyDifference,lateDifference,dryDifference,baselineDifference,
        modulations:window.solo.modulations,
        plan:plan.map(v=>({start:v.start,end:v.end,midi:v.midi,string:v.string,volume:v.volume,velocity:v.velocity,take:v.take,transitions:v.transitions})),
        dry:section.id==='held'?{steady:encode(dry.steady),vibrato:encode(dry.vibrato)}:null};
    },{section,versions:SOLO_VERSIONS});
    for(const render of result.renders){
      await writeFile(join(out,`${render.id}-${section.id}.raw.f32`),Buffer.from(render.base64,'base64'));
      console.log(`${render.id}/${section.id}: ${result.seconds.toFixed(2)}s, peak ${render.peak.toFixed(3)}`);
    }
    if(result.dry)for(const [mode,bytes]of Object.entries(result.dry))await writeFile(join(out,`held-${mode}-di.raw.f32`),Buffer.from(bytes,'base64'));
    const {renders,dry,...info}=result;metrics.push({section:section.id,...info});
  }
  let referenceInfo=null;
  if(reference){
    const decoded=await page.evaluate(async()=>{
      const context=new OfflineAudioContext(2,1,44100),buffer=await context.decodeAudioData(await(await fetch('/reference.mp3')).arrayBuffer());
      const start=Math.max(0,buffer.duration-32),first=Math.floor(start*buffer.sampleRate),length=buffer.length-first;
      const samples=new Float32Array(length*2);
      for(let i=0;i<length;i++)for(let c=0;c<2;c++)samples[2*i+c]=buffer.getChannelData(Math.min(c,buffer.numberOfChannels-1))[first+i];
      const bytes=new Uint8Array(samples.buffer),chunks=[];
      for(let i=0;i<bytes.length;i+=16384)chunks.push(String.fromCharCode(...bytes.subarray(i,i+16384)));
      return {base64:btoa(chunks.join('')),start,duration:length/buffer.sampleRate,total:buffer.duration};
    });
    await writeFile(join(out,'reference-tail.raw.f32'),Buffer.from(decoded.base64,'base64'));
    const {base64,...info}=decoded;referenceInfo=info;
  }
  assert.deepEqual(errors,[]);
  await writeFile(join(out,'render-metrics.json'),JSON.stringify({versions:SOLO_VERSIONS,
    sections:sections.map(({id,title})=>({id,title})),metrics,reference:referenceInfo},null,2));
  console.log('PASS: identical score plans; delayed per-note vibrato; dry path preserved; silence stays silent; no app changes.');
}finally{await browser?.close();await new Promise(ok=>server.close(ok))}
