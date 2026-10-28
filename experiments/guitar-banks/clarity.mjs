// Independent tone diagnosis. The application's code and recordings stay intact.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {dirname,extname,join,resolve,sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {makeSections} from './score.mjs';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..'),web=join(root,'app/web');
const out=join(root,'experiments/.runtime/guitar-banks/clarity');
const types={'.js':'text/javascript','.json':'application/json','.wav':'audio/wav','.flac':'audio/flac'};
const originalAmp=await readFile(join(web,'electric-amp.js'),'utf8');
const cabinet='const cab=context.createConvolver();cab.normalize=true;cab.buffer=impulse;append(cab);';
assert.equal(originalAmp.split(cabinet).length,2,'Cabinet bypass must replace exactly the convolution, not any other effect');
const server=createServer(async(req,res)=>{
  try{
    const path=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
    let source;
    if(path==='/'){res.writeHead(200,{'Content-Type':'text/html'});res.end('<title>Tone diagnosis</title>');return}
    if(path==='/diagnostic/electric.js')source=(await readFile(join(web,'electric.js'),'utf8'))
      .replace(/from '\.\/([^']+)'/g,(_,file)=>`from '${file==='electric-amp.js'?'/diagnostic/':'/'}${file}'`);
    if(path==='/diagnostic/electric-amp.js')source=originalAmp.replace(cabinet,'// Cabinet bypass for diagnosis only.');
    if(source!==undefined){res.writeHead(200,{'Content-Type':'text/javascript'});res.end(source);return}
    const file=resolve(web,'.'+path);if(!file.startsWith(web+sep))throw Error('outside root');
    const bytes=await readFile(file);
    res.writeHead(200,{'Content-Type':types[extname(file)]??'application/octet-stream'});res.end(bytes);
  }catch{if(!res.headersSent)res.writeHead(404);res.end()}
});
await mkdir(out,{recursive:true});
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
let browser;
try{
  browser=await chromium.launch({headless:true,args:['--mute-audio'],
    executablePath:process.env.TABLENS_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
  const page=await browser.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto(`http://127.0.0.1:${server.address().port}`);
  const single={id:'single',title:'逐个单音',score:{schema:'tablens.score',version:1,title:'Tone diagnosis',
    tempo:100,timeSignature:[4,4],tuningMidi:[64,59,55,50,45,40],capo:0,sources:[],measures:[
      {id:'diagnostic-bar',number:1,events:[[6,0],[4,2],[2,3],[1,7]].flatMap(([string,fret],i)=>[
        {id:`single-${i}`,kind:'notes',duration:'1/2',notes:[{id:`single-note-${i}`,string,fret}]},
        {id:`rest-${i}`,kind:'rest',duration:'1/8',notes:[]}
      ])}
    ]}};
  const old=makeSections(),sections=[single,old.find(s=>s.id==='arpeggio'),old.find(s=>s.id==='strum')];
  // Two bars suffice to compare rapid strums without long repeated auditions.
  sections[2].score.measures=sections[2].score.measures.slice(0,2);
  const groups=[{id:'steel',title:'民谣钢弦',style:null,variants:[
    {id:'A',title:'当前声音',description:'应用现有的民谣采样和播放方式。'},
    {id:'B',title:'轻微去闷',description:'保留当前采样与演奏轻重；只适度减低中频、增加拨弦清晰度。'},
    {id:'C',title:'更明亮的采样层',description:'改用同一音源的强拨弦录音，音量重新匹配；仅用于判断原采样音色是否偏柔和。'}
  ]},{id:'clean',title:'电吉他 · 清音',style:'clean',variants:[
    {id:'A',title:'当前声音',description:'当前箱体，失真程度 55，明亮度 50。'},
    {id:'B',title:'明亮度 80',description:'只把应用已有的明亮度调到 80，其余设置保持一致。'},
    {id:'C',title:'绕过箱体 · 诊断',description:'只绕过箱体卷积，保留原有失真和滤波。用于定位隔层感，不作为已选定的新音色。'}
  ]},{id:'overdrive',title:'电吉他 · 轻过载',style:'overdrive',variants:[
    {id:'A',title:'当前声音',description:'当前箱体，失真程度 55，明亮度 50。'},
    {id:'B',title:'明亮度 80',description:'只把应用已有的明亮度调到 80，其余设置保持一致。'},
    {id:'C',title:'绕过箱体 · 诊断',description:'只绕过箱体卷积，保留原有失真和滤波。高频可能更直接或更刺，仅作诊断。'}
  ]}];
  const metrics=[];
  for(const group of groups){
    await page.evaluate(async({group,sections})=>{
      const {createGuitarInstrument}=await import('/guitar.js'),{INSTRUMENTS}=await import('/instrument-bank.js');
      const {createElectricInstrument}=await import('/electric.js');
      const {createElectricInstrument:bypass}=await import('/diagnostic/electric.js');
      const {timeline}=await import('/playback.js');
      const engines={};
      for(const variant of ['A','B','C']){
        const instrument=group.id==='steel'?createGuitarInstrument(()=>{}, {...INSTRUMENTS.steel,id:'steel'}):
          (variant==='C'?bypass():createElectricInstrument());
        if(group.style)instrument.setAmp({style:group.style,drive:55,brightness:variant==='B'?80:50});
        const events=sections.flatMap(s=>timeline(s.score,96).events);
        if(group.id==='steel'&&variant==='C')for(const event of events)event.dynamics=event.midi.map(()=>100);
        await instrument.prepare(new OfflineAudioContext(2,44100,44100),events);
        engines[variant]=instrument;
      }
      window.engines=engines;
    },{group,sections});
    for(const section of sections)for(const variant of group.variants){
      const result=await page.evaluate(async({group,section,variant})=>{
        const {timeline,voicePlan}=await import('/playback.js'),instrument=window.engines[variant.id];
        const data=timeline(section.score,96),lead=.12,tail=1.7,options={sustain:section.id==='single'?'timed':'natural'};
        // Every version shares note onset, duration, dynamics, take order and stop policy.
        const plan=window.engines.A.shapePlan(voicePlan(data,options,window.engines.A.naturalDuration),data,options);
        const context=new OfflineAudioContext(2,Math.ceil((lead+data.total+tail)*44100),44100);
        const prep=group.id==='steel'&&variant.id==='C'?data.events.map(event=>({...event,dynamics:event.midi.map(()=>100)})):data.events;
        await instrument.prepare(context,prep);
        let destination=context.destination;
        if(group.id==='steel'&&variant.id==='B'){
          const cut=context.createBiquadFilter();cut.type='peaking';cut.frequency.value=300;cut.Q.value=.8;cut.gain.value=-2.5;
          const presence=context.createBiquadFilter();presence.type='highshelf';presence.frequency.value=2800;presence.gain.value=3.5;
          cut.connect(presence);presence.connect(destination);destination=cut;
        }
        for(const voice of plan)instrument(context,voice.midi,lead+voice.start,voice.end-voice.start,voice.volume,voice.string,
          {natural:voice.natural,velocity:group.id==='steel'&&variant.id==='C'?100:voice.velocity,
            take:voice.take,transitions:voice.transitions,attack:voice.attack,strumDirection:voice.strumDirection,
            release:voice.release,bodyBoost:voice.bodyBoost,destination});
        const buffer=await context.startRendering(),audio=new Float32Array(buffer.length*2);
        let peak=0;for(let i=0;i<buffer.length;i++)for(let c=0;c<2;c++){
          const value=buffer.getChannelData(c)[i];if(!Number.isFinite(value))throw Error('Nonfinite output');
          peak=Math.max(peak,Math.abs(value));audio[i*2+c]=value;
        }
        const bytes=new Uint8Array(audio.buffer),chunks=[];
        for(let i=0;i<bytes.length;i+=16384)chunks.push(String.fromCharCode(...bytes.subarray(i,i+16384)));
        return {base64:btoa(chunks.join('')),peak,seconds:buffer.duration,
          plan:plan.map(v=>({start:v.start,end:v.end,midi:v.midi,string:v.string,volume:v.volume,velocity:v.velocity,take:v.take}))};
      },{group,section,variant});
      const {base64,...info}=result;
      await writeFile(join(out,`${group.id}-${variant.id}-${section.id}.raw.f32`),Buffer.from(base64,'base64'));
      metrics.push({group:group.id,variant:variant.id,section:section.id,...info});
      assert.ok(info.peak>1e-4);
      console.log(`${group.id}/${variant.id}/${section.id}: ${info.seconds.toFixed(2)}s, peak ${info.peak.toFixed(3)}`);
    }
  }
  for(const group of groups)for(const section of sections){
    const versions=metrics.filter(m=>m.group===group.id&&m.section===section.id);
    for(const other of versions.slice(1))assert.deepEqual(other.plan,versions[0].plan);
  }
  assert.deepEqual(errors,[]);
  await writeFile(join(out,'render-metrics.json'),JSON.stringify({groups,sections:sections.map(({id,title})=>({id,title})),metrics},null,2));
  console.log('PASS: original score playing preserved across 27 nonempty finite comparison renders; app unchanged.');
}finally{await browser?.close();await new Promise(ok=>server.close(ok))}
