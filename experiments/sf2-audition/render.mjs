import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {dirname,resolve,join,extname,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {makeSections} from '../guitar-banks/score.mjs';
import {soloSections} from '../electric-effects/solo-score.mjs';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..'),web=join(root,'app/web');
const out=join(root,'experiments/.runtime/sf2-audition');await mkdir(out,{recursive:true});
const source=makeSections(),single=source.find(s=>s.id==='single');
single.score.measures[0].events.forEach((event,index)=>{event.duration=index===8?'1/2':'1/4';delete event.sustain;});
const arpeggio=source.find(s=>s.id==='arpeggio'),strum=source.find(s=>s.id==='strum');
strum.score.measures=strum.score.measures.slice(0,2);
const solo=soloSections().find(s=>s.id==='phrase');solo.id='solo';solo.title='独奏与揉弦';
for(const config of solo.vibrato){
  const note=solo.score.measures.flatMap(m=>m.events).flatMap(e=>e.notes).find(n=>n.id===config.noteId);
  note.vibrato={depth:config.depth,rate:config.rate,delay:config.delay};
}
const sections=[single,arpeggio,strum,solo];
for(const section of sections){
  section.score.sustain=section.id==='arpeggio'||section.id==='strum'?'natural':'adaptive';
  section.score.endingSustain='natural';
}
const server=createServer(async(req,res)=>{
  try{
    const pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
    if(pathname==='/'){res.setHeader('Content-Type','text/html');res.end('<title>SF2 audition preparation</title>');return;}
    const path=resolve(web,'.'+pathname);if(!path.startsWith(web+sep))throw Error('outside static root');
    const bytes=await readFile(path);res.setHeader('Content-Type',{'.js':'text/javascript','.json':'application/json','.wav':'audio/wav','.flac':'audio/flac'}[extname(path)]??'application/octet-stream');res.end(bytes);
  }catch{res.statusCode=404;res.end();}
});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));let browser;
try{
  browser=await chromium.launch({headless:true,args:['--mute-audio'],executablePath:process.env.TABLENS_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
  const page=await browser.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  const requests=[];
  for(const section of sections){
    const rendered=await page.evaluate(async section=>{
      const {timeline,voicePlan}=await import('/playback.js'),{createElectricInstrument}=await import('/electric.js');
      const rate=48000,lead=.15,data=timeline(section.score,96),settings={sustain:section.score.sustain,endingSustain:'natural'};
      const plan=voicePlan(data,settings,()=>4.5);
      const finish=Math.max(data.total,...plan.map(v=>v.end)),seconds=lead+finish+3;
      const context=new OfflineAudioContext(2,Math.ceil(seconds*rate),rate),instrument=createElectricInstrument();
      instrument.setAmp({style:'clean',drive:55,brightness:50,delay:{enabled:false,timeMs:310,feedback:18,mix:0},reverb:{enabled:false,mix:0}});
      await instrument.prepare(context,data.events);
      const shaped=instrument.shapePlan(plan,data,settings);
      for(const voice of shaped)instrument(context,voice.midi,lead+voice.start,voice.end-voice.start,voice.volume,voice.string,
        {natural:voice.natural,transitions:voice.transitions,vibratos:voice.vibratos,velocity:voice.velocity,take:voice.take,
          attack:voice.attack,release:voice.release,strumDirection:voice.strumDirection,bodyBoost:voice.bodyBoost});
      const buffer=await context.startRendering(),values=new Float32Array(buffer.length*2);let peak=0;
      for(let i=0;i<buffer.length;i++)for(let channel=0;channel<2;channel++){
        const value=buffer.getChannelData(channel)[i];if(!Number.isFinite(value))throw Error('Nonfinite output');
        values[i*2+channel]=value;peak=Math.max(peak,Math.abs(value));
      }
      const bytes=new Uint8Array(values.buffer),chunks=[];
      for(let i=0;i<bytes.length;i+=16384)chunks.push(String.fromCharCode(...bytes.subarray(i,i+16384)));
      return {rate,lead,finish,frames:buffer.length,plan,peak,audio:btoa(chunks.join(''))};
    },section);
    await writeFile(join(out,`current-${section.id}.raw.f32`),Buffer.from(rendered.audio,'base64'));
    delete rendered.audio;
    requests.push({id:section.id,title:section.title,...rendered});
    console.log(`Prepared ${section.id}: ${rendered.plan.length} voices, ${(rendered.frames/rendered.rate).toFixed(1)} seconds`);
  }
  assert.deepEqual(errors,[]);
  await writeFile(join(out,'performance.json'),JSON.stringify({sections:requests,protocol:'Identical onsets, fingering, strums, 4.5-second ending allowance and per-note pitch curves. Current app clean amp: drive 55, brightness 50; effects disabled. Native SF2 rendering keeps the SoundFont velocity mapping and note-off envelope.'},null,2));
}finally{await browser?.close();await new Promise(ok=>server.close(ok));}
