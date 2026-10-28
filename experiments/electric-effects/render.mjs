import {createServer} from 'node:http';
import {readFile,writeFile} from 'node:fs/promises';
import {dirname,extname,join,resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {makeSections} from './score.mjs';

const here=dirname(fileURLToPath(import.meta.url)),root=resolve(here,'../..');
const out=join(root,'experiments/.runtime/electric-effects'),web=join(root,'app/web');
const mime={'.js':'text/javascript','.mjs':'text/javascript','.json':'application/json',
  '.wav':'audio/wav','.flac':'audio/flac'};
const dryOnly=process.argv.includes('--dry-only');
function floatWave(bytes,rate=44100) {
  const header=Buffer.alloc(44);
  header.write('RIFF');header.writeUInt32LE(36+bytes.length,4);header.write('WAVEfmt ',8);
  header.writeUInt32LE(16,16);header.writeUInt16LE(3,20);header.writeUInt16LE(2,22);
  header.writeUInt32LE(rate,24);header.writeUInt32LE(rate*8,28);
  header.writeUInt16LE(8,32);header.writeUInt16LE(32,34);header.write('data',36);
  header.writeUInt32LE(bytes.length,40);
  return Buffer.concat([header,bytes]);
}
const server=createServer(async(req,res)=>{
  try {
    const pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
    const send=(body,type)=>{res.writeHead(200,{'Content-Type':type});res.end(body);};
    if(pathname==='/') return send('<meta charset="utf-8"><title>Electric amp trial</title>','text/html');
    if(pathname==='/amp.mjs')return send(await readFile(join(here,'amp.mjs')),'text/javascript');
    if(pathname==='/direct-manifest.json')return send(await readFile(join(out,'manifest.json')),'application/json');
    let base=web,relative=pathname;
    if(pathname.startsWith('/audio/instruments/electric/')) {
      base=join(out,'direct');relative='/'+pathname.split('/').at(-1);
    }else if(pathname.startsWith('/ir/')) {base=out;}
    const path=resolve(base,'.'+relative);
    if(!path.startsWith(base+sep))throw Error('Path outside assets');
    send(await readFile(path),mime[extname(path)]??'application/octet-stream');
  }catch(error){if(!res.headersSent)res.writeHead(404);res.end(error.message);}
});
await new Promise((ok,fail)=>server.once('error',fail).listen(0,'127.0.0.1',ok));
let browser;
try {
  browser=await chromium.launch({headless:true,executablePath:process.env.TABLENS_CHROME||
    'C:/Program Files/Google/Chrome/Application/chrome.exe'});
  const page=await browser.newPage();
  page.on('pageerror',error=>console.error('Browser:',error.message));
  await page.goto('http://127.0.0.1:'+server.address().port+'/');
  const sections=makeSections();
  await page.evaluate(async sections=>{
    const {createGuitarInstrument}=await import('/guitar.js');
    const {timeline}=await import('/playback.js');
    const instrument=createGuitarInstrument(()=>{},{id:'electric',layered:true,
      manifestUrl:'/direct-manifest.json',outputGain:1});
    const context=new OfflineAudioContext(2,44100,44100);
    const events=sections.flatMap(section=>timeline(section.score,96).events);
    await instrument.prepare(context,events);
    const impulses={};
    for(const name of ['4x12_british.wav','4x12_modern.wav']) {
      const response=await fetch('/ir/'+name);
      if(!response.ok)throw Error('Cabinet missing');
      impulses[name]=await context.decodeAudioData(await response.arrayBuffer());
    }
    window.trial={instrument,impulses};
  },sections);
  const metrics=[];
  for(const section of sections) {
    // Render the DI mix once: all presets receive precisely the same waveforms,
    // takes, velocities, ornaments and timing, not just the same list of notes.
    await page.evaluate(async section=>{
      const {timeline,voicePlan}=await import('/playback.js');
      const {instrument}=window.trial;
      const data=timeline(section.score,96),lead=.12,rate=44100;
      const voices=instrument.shapePlan(voicePlan(data,{sustain:'natural'},instrument.naturalDuration),data,{});
      const context=new OfflineAudioContext(2,Math.ceil((lead+data.total+2)*rate),rate);
      for(const voice of voices)instrument(context,voice.midi,lead+voice.start,voice.end-voice.start,
        voice.volume,voice.string,{attack:voice.attack,transitions:voice.transitions,
          velocity:voice.velocity,take:voice.take,release:voice.release,destination:context.destination});
      window.trial.mix=await context.startRendering();
      window.trial.sectionInfo={id:section.id,seconds:window.trial.mix.duration,voices:voices.length,
        events:data.events.length,musicalDuration:data.total};
    },section);
    const dry=await page.evaluate(()=>{
      const mix=window.trial.mix,a=new Float32Array(mix.length*2);
      for(let i=0;i<mix.length;i++)for(let c=0;c<2;c++) {
        const remaining=(mix.length-i)/mix.sampleRate;
        const fade=remaining<.18 ? .5-.5*Math.cos(Math.PI*remaining/.18):1;
        a[2*i+c]=mix.getChannelData(c)[i]*fade;
      }
      const bytes=new Uint8Array(a.buffer),chunks=[];
      for(let i=0;i<bytes.length;i+=16384)chunks.push(String.fromCharCode(...bytes.subarray(i,i+16384)));
      return {base64:btoa(chunks.join('')),seconds:mix.duration};
    });
    await writeFile(join(out,`dry-${section.id}.wav`),floatWave(Buffer.from(dry.base64,'base64')));
    console.log(`DI / ${section.id}: ${dry.seconds.toFixed(2)}s`);
    if(dryOnly)continue;
    for(const preset of ['clean','overdrive','rock']) {
      const result=await page.evaluate(async preset=>{
        const {createAmp,PRESETS}=await import('/amp.mjs');
        const {mix,impulses,sectionInfo}=window.trial;
        const context=new OfflineAudioContext(2,mix.length,mix.sampleRate);
        const amp=createAmp(context,context.destination,preset,impulses[PRESETS[preset].cabinet]);
        const source=context.createBufferSource();source.buffer=mix;source.connect(amp.input);source.start();
        const rendered=await context.startRendering();
        const left=rendered.getChannelData(0),right=rendered.getChannelData(1);
        const audio=new Float32Array(left.length*2);
        for(let i=0;i<left.length;i++){audio[2*i]=left[i];audio[2*i+1]=right[i];}
        const bytes=new Uint8Array(audio.buffer),chunks=[];
        for(let i=0;i<bytes.length;i+=16384)chunks.push(String.fromCharCode(...bytes.subarray(i,i+16384)));
        return {base64:btoa(chunks.join('')),preset,...sectionInfo};
      },preset);
      await writeFile(join(out,`${preset}-${section.id}.raw.f32`),Buffer.from(result.base64,'base64'));
      const {base64,...info}=result;metrics.push(info);
      console.log(`${preset} / ${section.id}: ${result.seconds.toFixed(2)}s, ${result.voices} voices`);
    }
  }
  await writeFile(join(out,'clips.json'),JSON.stringify(sections.map(section=>
    ({id:section.id,title:section.title,url:`/data/dry-${section.id}.wav`})),null,2));
  if(!dryOnly)await writeFile(join(out,'render-metrics.json'),JSON.stringify(metrics,null,2));
}finally {
  await browser?.close();await new Promise(ok=>server.close(ok));
}
