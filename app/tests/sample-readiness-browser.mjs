import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {dirname, extname, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';

// A missing semitone has two equally close recordings, both labelled take 0.
// Playback alternates between them even though max(manifest.take) is zero.
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../web');
const samples=['soft','normal','strong'].flatMap(layer=>[46,48,52].map(midi=>({
  string:6,midi,layer,take:0,frequency:440*2**((midi-69)/12),
  url:`/audio/instruments/steel/${layer}-${midi}.wav`
})));
const requested=[];
function wav(frequency){
  const rate=48000,frames=rate*2,bytes=Buffer.alloc(44+frames*2);
  bytes.write('RIFF');bytes.writeUInt32LE(bytes.length-8,4);bytes.write('WAVEfmt ',8);
  bytes.writeUInt32LE(16,16);bytes.writeUInt16LE(1,20);bytes.writeUInt16LE(1,22);
  bytes.writeUInt32LE(rate,24);bytes.writeUInt32LE(rate*2,28);
  bytes.writeUInt16LE(2,32);bytes.writeUInt16LE(16,34);bytes.write('data',36);bytes.writeUInt32LE(frames*2,40);
  for(let i=0;i<frames;i++)bytes.writeInt16LE(Math.round(6000*Math.min(1,i/192)*Math.exp(-i/rate)*Math.sin(2*Math.PI*frequency*i/rate)),44+i*2);
  return bytes;
}
const server=createServer(async(req,res)=>{
  try{
    const pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
    if(pathname==='/'){res.setHeader('Content-Type','text/html');res.end('<title>Sample readiness regression</title>');return;}
    if(pathname==='/audio/instruments/steel/manifest.json'){
      res.setHeader('Content-Type','application/json');res.end(JSON.stringify({schema:'tablens.instrument.v1',id:'steel',samples}));return;
    }
    const sample=samples.find(item=>item.url===pathname);
    if(sample){requested.push(pathname);res.setHeader('Content-Type','audio/wav');res.end(wav(sample.frequency));return;}
    const file=resolve(root,'.'+pathname);if(!file.startsWith(root+sep))throw Error('outside root');
    res.setHeader('Content-Type',extname(file)==='.js'?'text/javascript':'application/octet-stream');res.end(await readFile(file));
  }catch{res.statusCode=404;res.end();}
});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
let browser;
try{
  browser=await chromium.launch({headless:true,args:['--mute-audio'],executablePath:process.env.TABLENS_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
  const page=await browser.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  const result=await page.evaluate(async()=>{
    const {createGuitarInstrument}=await import('/guitar.js');
    const {INSTRUMENTS}=await import('/instrument-bank.js');
    const {Player}=await import('/playback.js');
    const instrument=createGuitarInstrument(()=>{},{...INSTRUMENTS.steel,id:'steel'});
    const data={bpm:120,total:2.4,events:Array.from({length:24},(_,i)=>({
      id:'event-'+i,start:i*.1,duration:.1,midi:[47],strings:[6],noteIds:['note-'+i],dynamics:[[40,70,100][Math.floor(i/8)]]
    }))};
    const context=new OfflineAudioContext(1,48000*3,48000);
    await instrument.prepare(context,data.events);
    const player=new Player(()=>{},instrument),plan=player.plannedVoices(data,{sustain:'timed'});
    for(const voice of plan)instrument(context,voice.midi,.05+voice.start,voice.end-voice.start,voice.volume,voice.string,
      {velocity:voice.velocity,take:voice.take});
    const signal=(await context.startRendering()).getChannelData(0);
    const rms=(values)=>Math.sqrt(values.reduce((sum,v)=>sum+v*v,0)/values.length);
    const levels=data.events.map(event=>rms(signal.subarray(Math.round((event.start+.065)*48000),Math.round((event.start+.11)*48000))));
    if(levels.some(level=>level<.001))throw Error('A repeated note became silent');
    // A resume (or late scheduler) inside a pitch ramp must reuse a prepared
    // note recording, rather than requesting a recording at the temporary pitch.
    const ramps=[];
    for(const type of ['slide','bend']){
      const sound=createGuitarInstrument(()=>{},{...INSTRUMENTS.steel,id:'steel'});
      const ctx=new OfflineAudioContext(1,48000,48000);
      const transition=type==='slide'?{type,at:1,gap:1,ratio:.8,midi:52,volume:.16}
        :{type,begin:0,at:.4,midi:48,volume:.16};
      const events=[{midi:[46],strings:[6],dynamics:[70]}];
      if(type==='slide')events.push({midi:[52],strings:[6],dynamics:[70],techniques:[{type,fromNoteId:'source'}]});
      await sound.prepare(ctx,events);
      const offset=type==='slide'?.5:.35,starts=[],create=ctx.createBufferSource.bind(ctx);
      ctx.createBufferSource=()=>{const source=create(),start=source.start.bind(source),set=source.playbackRate.setValueAtTime.bind(source.playbackRate);
        let initialRate;source.playbackRate.setValueAtTime=(value,...args)=>{initialRate??=value;return set(value,...args)};
        source.start=(...args)=>{starts.push({rate:initialRate,offset:args[1]});return start(...args)};return source};
      sound(ctx,46,.02,.7,.16,6,{velocity:70,offset,transitions:[transition]});
      const signal=(await ctx.startRendering()).getChannelData(0);
      const level=rms(signal.subarray(4800,14400));
      if(level<.001)throw Error(type+' resume became silent');
      ramps.push({type,level,starts});
      // Resuming after a bend reaches its target must also retain its source sample.
      if(type==='bend'){
        const after=new OfflineAudioContext(1,48000,48000);
        sound(after,46,.02,.4,.16,6,{velocity:70,offset:.6,transitions:[transition]});
        await after.startRendering();
      }
    }
    // Use the real scheduler for repeated notes, looping and resume offsets.
    const updates=[];player.update=view=>updates.push(view);
    const calls=[],playSample=player.instrument;
    player.instrument=Object.assign((...args)=>{
      calls.push({take:args[6].take,offset:args[6].offset});return playSample(...args);
    },playSample);
    const loop={...data,total:.4,events:data.events.slice(0,4)};
    const wait=ms=>new Promise(ok=>setTimeout(ok,ms));
    await player.play(loop,{sustain:'timed',loop:true});await wait(1450);
    const cycles=updates.at(-1).cycle;
    player.pause();const paused=player.offset;await wait(80);
    await player.play(loop,{sustain:'timed',loop:true});
    const resumed=player.offset;await wait(450);player.stop();
    await player.play(data,{sustain:'timed'});await wait(2600);
    const finished=player.state;player.stop();await player.context.close();
    return {levels,ramps,cycles,paused,resumed,finished,calls:calls.length};
  });
  assert.ok(result.cycles>=3);assert.equal(result.paused,result.resumed);
  assert.ok(result.ramps.every(item=>item.starts[0].rate>1.05),'Pitch ramps must continue from their prepared source recording');
  assert.equal(result.finished,'stopped');assert.ok(result.calls>40);assert.deepEqual(errors,[]);
  assert.deepEqual([...new Set(requested)].sort(),samples.map(s=>s.url).sort());
  console.log('PASS: all equally close recordings loaded; mixed-velocity repetitions, slide/bend resume, loops and completion.',JSON.stringify(result));
}finally{await browser?.close();await new Promise(ok=>server.close(ok));}
