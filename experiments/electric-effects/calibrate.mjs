import {chromium} from 'playwright';
import {writeFile} from 'node:fs/promises';
import {dirname,resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createExperimentServer} from './server.mjs';
import {compensationDb} from './amp.mjs';

const out=resolve(dirname(fileURLToPath(import.meta.url)),'../.runtime/electric-effects');
const server=createExperimentServer();
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
let browser;
try {
  browser=await chromium.launch({headless:true,executablePath:process.env.TABLENS_CHROME||
    'C:/Program Files/Google/Chrome/Application/chrome.exe'});
  const page=await browser.newPage();
  await page.goto(`http://127.0.0.1:${server.address().port}/blank`);
  await page.evaluate(async()=>{
    const context=new OfflineAudioContext(1,44100,44100),buffers=[];
    const clips=await (await fetch('/data/clips.json')).json();
    for(const clip of clips)buffers.push(await context.decodeAudioData(await (await fetch(clip.url)).arrayBuffer()));
    const gap=round(.55*44100);
    function round(value){return Math.round(value);}
    const size=buffers.reduce((sum,buffer)=>sum+buffer.length+gap,0)-gap;
    const mix=context.createBuffer(1,size,44100);let cursor=0;
    for(const buffer of buffers){mix.getChannelData(0).set(buffer.getChannelData(0),cursor);cursor+=buffer.length+gap;}
    const impulse=await context.decodeAudioData(await (await fetch('/data/ir.wav')).arrayBuffer());
    window.material={mix,impulse};
    window.measure=async({preset,drive,brightness,gainDb=0})=>{
      const {createAmp}=await import('/amp.mjs'),{mix,impulse}=window.material;
      const context=new OfflineAudioContext(2,mix.length,mix.sampleRate);
      const sink=context.createGain(),amp=createAmp(context,sink,preset,impulse);
      amp.setControls({drive,brightness,gainDb},0);
      const raw=context.createChannelSplitter(2),weighted=context.createChannelSplitter(2);
      const merge=context.createChannelMerger(2);
      sink.connect(raw);raw.connect(merge,0,0);
      const a=10**(4/40),w=2*Math.PI*1681.974/44100,alpha=Math.sin(w)/(2*Math.SQRT1_2),c=Math.cos(w);
      const shelf=context.createIIRFilter([
        a*((a+1)+(a-1)*c+2*Math.sqrt(a)*alpha),-2*a*((a-1)+(a+1)*c),
        a*((a+1)+(a-1)*c-2*Math.sqrt(a)*alpha)], [
        (a+1)-(a-1)*c+2*Math.sqrt(a)*alpha,2*((a-1)-(a+1)*c),
        (a+1)-(a-1)*c-2*Math.sqrt(a)*alpha]);
      const h=2*Math.PI*38.135/44100,ha=Math.sin(h)/(2*.5003),hc=Math.cos(h);
      const high=context.createIIRFilter([(1+hc)/2,-(1+hc),(1+hc)/2],[1+ha,-2*hc,1-ha]);
      sink.connect(shelf);shelf.connect(high);high.connect(weighted);weighted.connect(merge,0,1);
      merge.connect(context.destination);
      const source=context.createBufferSource();source.buffer=mix;source.connect(amp.input);source.start();
      const rendered=await context.startRendering(),signal=rendered.getChannelData(0),k=rendered.getChannelData(1);
      let peak=0;for(const value of signal){if(!Number.isFinite(value))throw Error('Nonfinite signal');peak=Math.max(peak,Math.abs(value));}
      const powers=[],block=round(.4*44100),hop=round(.1*44100);
      for(let start=0;start+block<=k.length;start+=hop){
        let power=0;for(let i=start;i<start+block;i++)power+=2*k[i]*k[i];powers.push(power/block);
      }
      const absolute=powers.filter(value=>value>10**((-70+.691)/10));
      const mean=absolute.reduce((a,b)=>a+b,0)/absolute.length;
      const selected=absolute.filter(value=>value>mean*.1);
      const level=-.691+10*Math.log10(selected.reduce((a,b)=>a+b,0)/selected.length);
      return {preset,drive,brightness,level,peak};
    };
  });
  const measured=[];
  for(const preset of ['clean','overdrive','rock'])for(const drive of [0,25,50,75,100]) {
    for(const brightness of [0,50,100])measured.push(await page.evaluate(settings=>window.measure(settings),{preset,drive,brightness}));
    console.log(`Measured ${preset} drive ${drive}`);
  }
  const target=Math.min(-21,...measured.map(point=>point.level+20*Math.log10(.85/point.peak)));
  const table={version:1,target,method:'K-like gated audition comparison; fixed control-dependent compensation',presets:{}};
  for(const preset of ['clean','overdrive','rock'])table.presets[preset]=measured.filter(p=>p.preset===preset)
    .map(({drive,brightness,level,peak})=>({drive,brightness,gainDb:target-level,peakAfter:peak*10**((target-level)/20)}));
  const verification=[];
  for(const preset of ['clean','overdrive','rock'])for(const [drive,brightness] of [[12.5,25],[37.5,75],[62.5,25],[87.5,75]]) {
    const gainDb=compensationDb(table,preset,drive,brightness);
    const result=await page.evaluate(settings=>window.measure(settings),{preset,drive,brightness,gainDb});
    if(Math.abs(result.level-target)>1.5||result.peak>=.95)throw Error('Compensation/headroom outside tolerance: '+JSON.stringify(result));
    verification.push({...result,errorDb:result.level-target});
  }
  await writeFile(join(out,'calibration.json'),JSON.stringify(table,null,2));
  await writeFile(join(out,'calibration-check.json'),JSON.stringify({measured,verification},null,2));
  console.log(JSON.stringify({target,gridPoints:measured.length,midpointChecks:verification.length,
    maximumErrorDb:Math.max(...verification.map(p=>Math.abs(p.errorDb))),peak:Math.max(...verification.map(p=>p.peak))}));
}finally {
  await browser?.close();await new Promise(ok=>server.close(ok));
}
