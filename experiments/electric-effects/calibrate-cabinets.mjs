// Add fixed modern-cabinet compensation; never normalize individual notes.
import {createServer} from 'node:http';
import {readFile,writeFile} from 'node:fs/promises';
import {dirname,resolve,sep,extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..'),web=resolve(root,'app/web');
const server=createServer(async(req,res)=>{try{
  const path=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
  if(path==='/'){res.setHeader('Content-Type','text/html');res.end('<title>Cabinet calibration</title>');return;}
  const base=path.startsWith('/fixture/')?resolve(root,'experiments/.runtime/nam-amps'):web;
  const file=resolve(base,'.'+(base===web?path:path.slice(8)));if(!file.startsWith(base+sep))throw Error('outside root');
  res.setHeader('Content-Type',extname(file)==='.js'?'text/javascript':'application/octet-stream');res.end(await readFile(file));
}catch{res.statusCode=404;res.end();}});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));let browser;
try{
  browser=await chromium.launch({headless:true,args:['--mute-audio'],executablePath:process.env.TABLENS_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
  const page=await browser.newPage();await page.goto('http://127.0.0.1:'+server.address().port);
  await page.exposeFunction('progress',message=>console.log(message));
  const table=await page.evaluate(async()=>{
    const {createAmp}=await import('/electric-amp.js'),rate=48000;
    const table=await(await fetch('/audio/electric-amp-calibration.json')).json();
    const clips=await Promise.all(['phrase','dynamics','riff'].map(async name=>new Float32Array(await(await fetch('/fixture/dry-'+name+'.raw.f32')).arrayBuffer())));
    const frames=clips.reduce((n,c)=>n+c.length/2,0),dry=new Float32Array(frames);let at=0;
    for(const clip of clips){for(let i=0;i<clip.length/2;i++)dry[at+i]=clip[i*2];at+=clip.length/2;}
    const decoder=new OfflineAudioContext(1,1,rate),cabinet={};
    for(const [name,url]of [['british','/audio/instruments/electric-direct/cabinet.wav'],['modern','/audio/instruments/electric-nam/modern.wav']])
      cabinet[name]=await decoder.decodeAudioData(await(await fetch(url)).arrayBuffer());
    async function measure(style,row,name,gainDb){
      const context=new OfflineAudioContext(2,frames,rate),source=context.createBufferSource();
      source.buffer=context.createBuffer(1,frames,rate);source.buffer.copyToChannel(dry,0);
      const amp=createAmp(context,context.destination,style,cabinet.british,cabinet.modern);
      amp.setControls({...row,cabinet:name,gainDb},0);source.connect(amp.input);source.start();
      const buffer=await context.startRendering();let power=0,peak=0;
      for(let c=0;c<2;c++)for(const value of buffer.getChannelData(c)){power+=value*value;peak=Math.max(peak,Math.abs(value));}
      amp.disconnect();return {rms:Math.sqrt(power/(frames*2)),peak};
    }
    for(const style of ['clean','overdrive','rock']){
      const rows=[];
      for(const row of table.presets[style]){
        const ref=await measure(style,row,'british',row.gainDb),other=await measure(style,row,'modern',0);
        const gainDb=Math.min(20*Math.log10(ref.rms/other.rms),20*Math.log10(.65/other.peak));
        rows.push({drive:row.drive,brightness:row.brightness,gainDb,peakAfter:other.peak*10**(gainDb/20)});
      }
      table.presets[style+':modern']=rows;await window.progress('Calibrated '+style+' modern cabinet ('+rows.length+' positions)');
    }
    table.modernCabinetMethod='Fixed full-phrase RMS match to the calibrated British cabinet, with 0.65 peak headroom; no per-note normalization.';
    return table;
  });
  await writeFile(resolve(web,'audio/electric-amp-calibration.json'),JSON.stringify(table,null,2)+'\n');
  console.log('PASS: original British calibration preserved; modern cabinet table written.');
}finally{await browser?.close();await new Promise(ok=>server.close(ok));}
