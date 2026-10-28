import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {dirname,extname,join,resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {makeSections,VARIANTS,ENDING_VARIANTS} from './score.mjs';

const here=dirname(fileURLToPath(import.meta.url)),root=resolve(here,'../..');
const ending=process.argv.includes('--ending'),variantsByName=ending?ENDING_VARIANTS:VARIANTS;
const web=join(root,'app/web'),out=join(root,'experiments/.runtime/electric-articulation',ending?'ending':'');
await mkdir(out,{recursive:true});
const mime={'.js':'text/javascript','.json':'application/json','.wav':'audio/wav','.flac':'audio/flac'};
const server=createServer(async(req,res)=>{
  try {
    const path=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
    if(path==='/'){res.writeHead(200,{'Content-Type':'text/html'});res.end('<title>Articulation audition</title>');return;}
    const file=resolve(web,'.'+path);if(!file.startsWith(web+sep))throw Error('outside root');
    const bytes=await readFile(file);res.writeHead(200,{'Content-Type':mime[extname(file)]??'application/octet-stream'});res.end(bytes);
  }catch{res.writeHead(404);res.end();}
});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
let browser;
try {
  browser=await chromium.launch({headless:true,args:['--mute-audio'],executablePath:process.env.TABLENS_CHROME||
    'C:/Program Files/Google/Chrome/Application/chrome.exe'});
  const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  const sections=makeSections();
  await page.evaluate(async sections=>{
    const {createElectricInstrument}=await import('/electric.js');
    const {timeline}=await import('/playback.js');
    const instrument=createElectricInstrument();instrument.setAmp({style:'overdrive',drive:55,brightness:50});
    await instrument.prepare(new OfflineAudioContext(2,44100,44100),sections.flatMap(section=>timeline(section.score,96).events));
    window.material={instrument};
  },sections);
  const metrics=[];
  for(const section of sections) {
    const variants=[];
    for(const [variant,settings] of Object.entries(variantsByName)) {
      const result=await page.evaluate(async({section,variant,settings,ending})=>{
        const {timeline,voicePlan}=await import('/playback.js');
        const {instrument}=window.material,data=timeline(section.score,96),lead=.12,tail=.9,rate=44100;
        const lastEvent=data.events.findLast(event=>event.midi.length);
        // Allocate the full recorded tail, including the cabinet response. The
        // earlier short excerpts intentionally did not render the full ending.
        const finish=ending?Math.max(data.total,...voicePlan(data,{sustain:'natural'},instrument.naturalDuration).map(v=>v.end)):data.total;
        if(settings.releaseLast)lastEvent.sustain='natural';
        const options={sustain:settings.sustain??variant};
        const context=new OfflineAudioContext(2,Math.ceil((lead+finish+tail)*rate),rate);
        await instrument.prepare(context,data.events);
        const plan=instrument.shapePlan(voicePlan(data,options,instrument.naturalDuration),data,options);
        for(const voice of plan)instrument(context,voice.midi,lead+voice.start,voice.end-voice.start,
          voice.volume,voice.string,{attack:voice.attack,transitions:voice.transitions,
            velocity:voice.velocity,take:voice.take,release:voice.release,destination:context.destination});
        const rendered=await context.startRendering(),audio=new Float32Array(rendered.length*2);
        for(let i=0;i<rendered.length;i++)for(let c=0;c<2;c++)audio[2*i+c]=rendered.getChannelData(c)[i];
        const chunks=[],bytes=new Uint8Array(audio.buffer);
        for(let i=0;i<bytes.length;i+=16384)chunks.push(String.fromCharCode(...bytes.subarray(i,i+16384)));
        return {base64:btoa(chunks.join('')),variant,section:section.id,seconds:rendered.duration,
          total:data.total,lead,lastNoteIds:lastEvent.noteIds,lastStart:lastEvent.start,
          lastWrittenEnd:lastEvent.start+lastEvent.duration,
          plan:plan.map(v=>({start:v.start,end:v.end,midi:v.midi,string:v.string,
            noteId:v.noteId,volume:v.volume,velocity:v.velocity,take:v.take,transitions:v.transitions})),
          rests:data.events.filter(e=>!e.midi.length).map(e=>({start:e.start,end:e.start+e.duration})),
          written:data.events.map(e=>({start:e.start,duration:e.duration,midi:e.midi,noteIds:e.noteIds}))};
      },{section,variant,settings,ending});
      await writeFile(join(out,`${variant}-${section.id}.raw.f32`),Buffer.from(result.base64,'base64'));
      const {base64,...info}=result;metrics.push(info);variants.push(info);
      console.log(`${variant}/${section.id}: ${result.seconds.toFixed(2)}s, ${result.plan.length} voices`);
    }
    // Sound policy must not change pitch, onset, velocity, takes or ornaments.
    const signature=info=>info.plan.map(({end,...voice})=>voice);
    for(const other of variants.slice(1))assert.deepEqual(signature(variants[0]),signature(other));
    const timed=variants[1];
    for(const rest of timed.rests)assert.ok(timed.plan.every(v=>v.start>=rest.end-1e-8||v.end<=rest.start+1e-8),
      'Timed main voice must stop for a written rest');
    if(ending) {
      const released=variants[2],lastIds=new Set(released.lastNoteIds);
      for(const [index,voice] of released.plan.entries()) {
        const reachesLast=lastIds.has(voice.noteId)||voice.transitions.some(t=>Math.abs(voice.start+t.at-released.lastStart)<1e-8);
        if(!reachesLast)assert.deepEqual(voice,timed.plan[index],'Intermediate voices must stay identical to B');
        else assert.ok(voice.end>timed.plan[index].end,'Final voice must retain the recorded decay');
      }
      // A manual natural-tail exception is still capped at a loop boundary.
      const loopCheck=await page.evaluate(async section=>{
        const {timeline,voicePlan}=await import('/playback.js'),{instrument}=window.material;
        const data=timeline(section.score,96);data.events.findLast(event=>event.midi.length).sustain='natural';
        return voicePlan(data,{sustain:'timed',loop:true},instrument.naturalDuration).every(v=>v.end<=data.total);
      },section);
      assert.ok(loopCheck,'Loop boundary must not accumulate the final decay');
    }
    if(section.id==='rests-long') {
      const whole=timed.written.find(e=>Math.abs(e.duration-2.5)<1e-8);
      const held=timed.plan.find(v=>v.noteId===whole.noteIds[0]);
      assert.ok(Math.abs(held.end-held.start-2.5)<1e-8,'The held bend must retain all four beats');
    }
    if(section.id==='techniques') {
      assert.ok(timed.plan.some(v=>v.transitions.some(t=>t.type==='hammer')&&v.transitions.some(t=>t.type==='pull')));
      assert.ok(timed.plan.some(v=>v.transitions.some(t=>t.type==='slide')));
      assert.ok(timed.plan.some((v,i)=>timed.plan.some((w,j)=>i!==j&&Math.abs(v.start-w.start)<1e-8)),
        'The double stop remains simultaneous');
    }
  }
  assert.deepEqual(errors,[]);
  await writeFile(join(out,'render-metrics.json'),JSON.stringify({amp:{style:'overdrive',drive:55,brightness:50},sections,metrics},null,2));
  console.log('PASS: identical playing; written rests clear; full-length bend, legato, slide and double stop preserved.');
  if(ending)console.log('PASS: C changes only the final voice lifetime; full recorded endings rendered; loop boundary stays capped.');
}finally{await browser?.close();await new Promise(ok=>server.close(ok));}
