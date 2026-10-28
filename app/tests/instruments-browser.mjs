import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {dirname, extname, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {control} from './controls.mjs';

const web=resolve(dirname(fileURLToPath(import.meta.url)),'../web');
const installed=['steel','electric'].filter(id=>existsSync(resolve(web,`audio/instruments/${id}/manifest.json`)));
const server=createServer(async(request,response)=>{
  try{
    const path=new URL(request.url,'http://localhost').pathname;
    if(path==='/'){response.writeHead(200,{'Content-Type':'text/html'});response.end('<title>Instrument test</title>');return;}
    const file=resolve(web,'.'+decodeURIComponent(path));
    if(!file.startsWith(web+sep))throw Error('outside root');
    response.writeHead(200,{'Content-Type':{'.js':'text/javascript','.json':'application/json','.wav':'audio/wav','.flac':'audio/flac'}[extname(file)]??'application/octet-stream'});
    response.end(await readFile(file));
  }catch{if(!response.headersSent)response.writeHead(404);response.end();}
});
await new Promise((ok,fail)=>server.once('error',fail).listen(0,'127.0.0.1',ok));
let browser;
try{
  browser=await chromium.launch({headless:true,executablePath:process.env.TABLENS_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
  const page=await browser.newPage();
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  if(process.argv.includes('--audit')){
    await page.exposeFunction('auditProgress',message=>console.log(message));
    const audit=await page.evaluate(async installed=>{
      const {decodeBankSample}=await import('/sample-decode.js');
      const context=new OfflineAudioContext(2,44100,44100),summary=[];
      for(const id of installed){
        const manifest=await(await fetch(`/audio/instruments/${id}/manifest.json`)).json();
        const samples=[...new Map(manifest.samples.map(sample=>[sample.url,sample])).values()];
        let minimum=Infinity,maximum=0,completed=0;
        for(let start=0;start<samples.length;start+=4)await Promise.all(samples.slice(start,start+4).map(async sample=>{
          const response=await fetch(sample.url);if(!response.ok)throw Error(sample.url);
          const decoded=await decodeBankSample(context,await response.arrayBuffer(),sample.frequency);
          minimum=Math.min(minimum,decoded.buffer.duration);maximum=Math.max(maximum,decoded.buffer.duration);
          if(++completed%100===0)await window.auditProgress(id+': decoded '+completed);
        }));
        summary.push({id,decoded:samples.length,minSeconds:minimum,maxSeconds:maximum});
      }
      return summary;
    },installed);
    console.log('Full pack audit:',JSON.stringify(audit));
  }
  const audio=await page.evaluate(async installed=>{
    const {createGuitarInstrument}=await import('/guitar.js');
    const {INSTRUMENTS}=await import('/instrument-bank.js');
    const {Player}=await import('/playback.js');
    const results=[];
    for(const id of installed){
      const instrument=createGuitarInstrument(()=>{},{...INSTRUMENTS[id],id});
      const context=new OfflineAudioContext(2,44100*3,44100);
      const data={bpm:120,total:1,events:[0,1,2,3].map(index=>({id:'e'+index,start:index*.25,duration:.25,
        midi:[60,64],strings:[2,1],noteIds:['n'+index+'b','n'+index+'e'],dynamics:[40,40],
        strum:{direction:index%2?'up':'down',spreadBeats:.08}}))};
      await instrument.prepare(context,data.events);
      const player=new Player(()=>{},instrument),plan=player.plannedVoices(data,{sustain:'natural'});
      for(const voice of plan)instrument(context,voice.midi,voice.start+.05,voice.end-voice.start,
        voice.volume,voice.string,{velocity:voice.velocity,take:voice.take,release:voice.release,
          bodyBoost:voice.bodyBoost,attack:voice.attack,strumDirection:voice.strumDirection});
      const output=await context.startRendering(),values=output.getChannelData(0);
      const rms=Math.sqrt(values.reduce((sum,v)=>sum+v*v,0)/values.length);
      const peak=values.reduce((max,v)=>Math.max(max,Math.abs(v)),0);
      const resumed=new OfflineAudioContext(2,22050,44100);
      const first=plan[0];
      instrument(resumed,first.midi,.02,.22,first.volume,first.string,
        {offset:.18,velocity:first.velocity,take:first.take,bodyBoost:first.bodyBoost});
      const resumedValues=(await resumed.startRendering()).getChannelData(0);
      const resumeRms=Math.sqrt(resumedValues.reduce((sum,v)=>sum+v*v,0)/resumedValues.length);
      const techniqueContext=new OfflineAudioContext(2,44100*2,44100);
      const techniques={bpm:100,total:1.8,events:[
        {id:'a',start:0,duration:.6,midi:[64],strings:[3],noteIds:['a1'],dynamics:[40]},
        {id:'b',start:.6,duration:.6,midi:[66],strings:[3],noteIds:['b1'],dynamics:[100],
          techniques:[{type:'hammer',fromNoteId:'a1'}]},
        {id:'c',start:1.2,duration:.6,midi:[64],strings:[3],noteIds:['c1'],dynamics:[70],
          techniques:[{type:'pull',fromNoteId:'b1'}]}
      ]};
      await instrument.prepare(techniqueContext,techniques.events);
      for(const voice of player.plannedVoices(techniques,{sustain:'natural'}))
        instrument(techniqueContext,voice.midi,.03+voice.start,voice.end-voice.start,
          voice.volume,voice.string,{velocity:voice.velocity,take:voice.take,transitions:voice.transitions});
      await techniqueContext.startRendering();
      results.push({id,rms,peak,resumeRms,joined:plan.filter(v=>v.release).length});
    }
    return results;
  },installed);
  for(const item of audio){assert.ok(item.rms>.001);assert.ok(item.resumeRms>.001);assert.ok(item.peak<.98);if(item.id==='steel')assert.ok(item.joined>0);}
  console.log('Offline:',JSON.stringify(audio));

  const ui=await browser.newPage({viewport:{width:1440,height:900}}),errors=[];
  ui.on('pageerror',error=>errors.push(error.message));
  await ui.route('**/api/samples',route=>route.fulfill({contentType:'application/json',body:'[]'}));
  await ui.goto(process.env.TABLENS_TEST_URL||'http://127.0.0.1:8765');
  await ui.waitForFunction(()=>document.querySelector('#score-title').value.length>0);
  const fixture={format:'tablens.agent.v1',metadata:{title:'Instrument Persistence',tempo_bpm:96,time_signature:[4,4],capo:0},
    measures:[{number:1,events:[{duration:'1/4',notes:[{string:2,fret:1},{string:1,fret:0}],strum:{direction:'down'}}]}]};
  await ui.locator('#file-input').setInputFiles({name:'instrument.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(fixture))});
  await ui.waitForFunction(()=>document.querySelector('#score-title').value==='Instrument Persistence');
  for(const id of installed){
    await control(ui,'#instrument').selectOption(id);
    assert.equal(await ui.evaluate(()=>JSON.parse(localStorage.getItem('tablens.workspace.v1')).instrument),id);
    await control(ui,'#preview').click();
    await ui.waitForFunction(()=>document.querySelector('#sound-status').textContent.includes('已就绪'));
  }
  if(installed.includes('steel')){
    await control(ui,'#instrument').selectOption('steel');
    await ui.reload();await ui.waitForFunction(()=>document.querySelector('#score-title').value==='Instrument Persistence');
    assert.equal(await ui.locator('#instrument').inputValue(),'steel');
    await ui.route('**/audio/instruments/steel/manifest.json',route=>route.fulfill({status:404,body:'missing'}));
    await ui.reload();await ui.waitForFunction(()=>document.querySelector('#score-title').value==='Instrument Persistence');
    assert.equal(await ui.locator('#instrument').inputValue(),'guitar');
    assert.equal(await ui.evaluate(()=>JSON.parse(localStorage.getItem('tablens.workspace.v1')).instrument),'steel');
  }
  assert.deepEqual(errors,[]);
  console.log('PASS: layered playback, pause offsets, mixed-velocity legato, saved tone and missing-pack fallback.');
}finally{await browser?.close();await new Promise(ok=>server.close(ok));}
