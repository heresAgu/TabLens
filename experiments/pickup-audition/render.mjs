import {createServer} from 'node:http';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve,relative,extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';

const root=fileURLToPath(new URL('../../',import.meta.url)),out=resolve(root,'experiments/.runtime/pickup-audition'),web=resolve(root,'app/web');
const manifest=JSON.parse(await readFile(resolve(out,'sources.json'),'utf8'));
const server=createServer(async(req,res)=>{
  try{
    const path=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
    if(path==='/'){res.setHeader('Content-Type','text/html');res.end('<!doctype html><title>Pickup render</title>');return;}
    const base=path.startsWith('/modules/')?web:out,name=path.replace(/^\/(?:modules|media)\//,''),target=resolve(base,name);
    if(relative(base,target).startsWith('..'))throw Error('Invalid path');
    res.setHeader('Content-Type',extname(target)==='.js'?'text/javascript':extname(target)==='.json'?'application/json':'audio/wav');res.end(await readFile(target));
  }catch{res.writeHead(404);res.end();}
});
await new Promise(done=>server.listen(0,'127.0.0.1',done));const address=`http://127.0.0.1:${server.address().port}`;
const browser=await chromium.launch({headless:true,args:['--mute-audio'],executablePath:process.env.TABLENS_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
try{
  const page=await browser.newPage();await page.goto(address);
  // Use the real app module and IR, not a second implementation of its amp.
  await page.route('**/media/calibration.json',async route=>route.fulfill({contentType:'application/json',body:await readFile(resolve(web,'audio/electric-amp-calibration.json'))}));
  await page.route('**/media/cabinet.wav',async route=>route.fulfill({contentType:'audio/wav',body:await readFile(resolve(web,'audio/instruments/electric-direct/cabinet.wav'))}));
  for(const version of manifest.versions)for(const section of manifest.sections)for(const mode of manifest.modes){
    const result=await page.evaluate(async({source,clip,mode})=>{
      const rate=48000,ctx=new OfflineAudioContext(1,clip.frames+rate*1.5,rate);
      const decode=async path=>ctx.decodeAudioData(await(await fetch(path)).arrayBuffer());
      const input=await decode(`/media/input-${source}-${clip.id}.wav`),voice=ctx.createBufferSource();voice.buffer=input;
      let graph;
      if(mode==='dry')voice.connect(ctx.destination);
      else{
        const {createStudioAmp}=await import('/modules/electric-studio.js');
        const cabinet=await decode('/media/cabinet.wav'),calibration=await(await fetch('/media/calibration.json')).json();
        const settings={engine:'studio-v1',style:mode,drive:mode==='clean'?32:38,brightness:50,ampEnabled:true,cabinet:'british',
          tone:{bass:50,middle:50,treble:50,presence:50},level:100,chorus:{enabled:false,mix:16,rateHz:.8,depth:45},
          delay:{enabled:false,timeMs:310,feedback:24,mix:12},reverb:{enabled:false,mix:5}};
        graph=createStudioAmp(ctx,ctx.destination,{calibration,cabinets:{british:cabinet,modern:cabinet},modernAvailable:false},settings);voice.connect(graph.input);
      }
      voice.start();const rendered=await ctx.startRendering(),data=rendered.getChannelData(0);let peak=0;
      for(const value of data){if(!Number.isFinite(value))throw Error('Nonfinite output');peak=Math.max(peak,Math.abs(value));}
      if(peak<1e-7||peak>=.98)throw Error('Silent or clipping output '+peak);
      const bytes=new Uint8Array(data.buffer);let binary='';for(let i=0;i<bytes.length;i+=8192)binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
      graph?.dispose();return {base64:btoa(binary),peak};
    },{source:version.id,clip:section,mode:mode.id});
    await writeFile(resolve(out,`render-${version.id}-${mode.id}-${section.id}.f32`),Buffer.from(result.base64,'base64'));
    console.log('Amp rendered',version.id,section.id,mode.id,'peak',result.peak.toFixed(4));
  }
}finally{await browser.close();await new Promise(done=>server.close(done));}
