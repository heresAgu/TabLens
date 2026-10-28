import assert from 'node:assert/strict';
import {mkdir,readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {control} from './controls.mjs';
import {VIBRATO_PRESETS} from '../web/vibrato.js';

const browser=await chromium.launch({headless:true,args:['--mute-audio'],
  executablePath:process.env.TABLENS_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
try {
  const page=await browser.newPage({viewport:{width:1440,height:950}}),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/api/samples',route=>route.fulfill({contentType:'application/json',body:'[]'}));
  await page.goto(process.env.TABLENS_TEST_URL||'http://127.0.0.1:8765');
  const fixture={schema:'tablens.score',version:1,id:'vibrato-ui',title:'Vibrato check',sources:[],
    tempo:120,timeSignature:[4,4],capo:0,tuningMidi:[64,59,55,50,45,40],instrument:'electric',
    sustain:'timed',endingSustain:'timed',measures:[{id:'bar',number:1,events:[
      {id:'a',kind:'notes',duration:'1',notes:[{id:'a1',string:2,fret:10},{id:'a2',string:6,fret:0}]}
    ]}]};
  const open=async value=>{
    await page.locator('#file-input').setInputFiles({name:'vibrato.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(value))});
    await page.waitForFunction(title=>document.querySelector('#score-title').value===title,value.title);
  };
  await open(fixture);
  const stored=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('tablens.workspace.v1')));
  await page.locator('.tab-cell[data-note="a1"]').click();
  await control(page,'#vibrato-preset').selectOption('standard');
  assert.deepEqual((await stored()).measures[0].events[0].notes[0].vibrato,VIBRATO_PRESETS.standard);
  assert.equal(await page.locator('.vibrato-marker[data-vibrato="a1"]').count(),1);
  assert.equal(await page.locator('.vibrato-marker[data-vibrato="a2"]').count(),0);
  assert.match(await page.locator('[data-effect-section="vibrato"] .effect-state').textContent(),/标准/);
  await control(page,'#undo').click();assert.equal(await page.locator('.vibrato-marker').count(),0);
  await control(page,'#redo').click();assert.equal(await page.locator('.vibrato-marker').count(),1);
  await control(page,'#vibrato-depth').fill('32');await page.locator('#vibrato-depth').press('Tab');
  assert.equal((await stored()).measures[0].events[0].notes[0].vibrato.depth,32);
  assert.equal(await control(page,'#vibrato-preset').inputValue(),'custom');
  await control(page,'#vibrato-preset').selectOption('standard');
  await control(page,'#bend-semitones').selectOption('2');
  await control(page,'#preview').click();await page.waitForTimeout(180);await control(page,'#stop').click();
  await control(page,'#play').click();await page.waitForFunction(()=>document.querySelector('#play').textContent.includes('暂停'));
  await page.waitForTimeout(800);await control(page,'#play').click();
  await control(page,'#play').click();await page.waitForTimeout(150);await control(page,'#stop').click();
  assert.ok((await stored()).measures[0].events[0].notes[0].bend);
  await page.locator('.tab-cell[data-note="a2"]').click();
  assert.equal(await control(page,'#vibrato-preset').isDisabled(),true);
  await page.locator('.tab-cell[data-note="a1"]').click();
  const download=page.waitForEvent('download');await control(page,'#export-file').click();
  const saved=JSON.parse(await readFile(await(await download).path(),'utf8'));
  assert.deepEqual(saved.measures[0].events[0].notes[0].vibrato,VIBRATO_PRESETS.standard);
  assert.equal(saved.measures[0].events[0].notes[1].vibrato,undefined);
  await open({...saved,id:'vibrato-reopened',title:'Vibrato reopened'});
  assert.equal(await page.locator('.vibrato-marker').count(),1);
  await page.locator('.tab-cell[data-note="a1"]').click();
  await control(page,'#vibrato-preset').selectOption('');assert.equal(await page.locator('.vibrato-marker').count(),0);
  assert.ok((await stored()).measures[0].events[0].notes[0].bend,'Removing vibrato preserves the bend');
  await control(page,'#undo').click();
  await page.reload();await page.waitForFunction(()=>document.querySelector('#score-title').value==='Vibrato reopened');
  assert.equal(await page.locator('.vibrato-marker').count(),1);
  await page.locator('.tab-cell[data-note="a1"]').click();await control(page,'#vibrato-preset').selectOption('standard');

  const audio=await page.evaluate(async fixture=>{
    const {timeline,voicePlan}=await import('/playback.js');
    const {createGuitarInstrument}=await import('/guitar.js');
    const {DIRECT_PROFILE}=await import('/electric.js');
    const {VIBRATO_PRESETS,vibratoCurve}=await import('/vibrato.js');
    const rate=48000,lead=.1,metrics=[];const signals=[];
    for(const enabled of [false,true]) {
      const value=structuredClone(fixture);if(enabled)value.measures[0].events[0].notes[0].vibrato=VIBRATO_PRESETS.standard;
      const context=new OfflineAudioContext(2,rate*3,rate),sampler=createGuitarInstrument(()=>{},DIRECT_PROFILE);
      const data=timeline(value,120);await sampler.prepare(context,data.events);
      const plan=sampler.shapePlan(voicePlan(data,value,sampler.naturalDuration),data,value);
      const merger=context.createChannelMerger(2),buses=[context.createGain(),context.createGain()];
      buses.forEach((bus,index)=>{bus.channelCount=1;bus.channelCountMode='explicit';bus.connect(merger,0,index)});
      merger.connect(context.destination);
      for(const voice of plan)sampler(context,voice.midi,lead+voice.start,voice.end-voice.start,voice.volume,voice.string,
        {transitions:voice.transitions,vibratos:voice.vibratos,velocity:voice.velocity,take:voice.take,
          destination:buses[voice.noteId==='a1'?0:1]});
      const output=await context.startRendering();signals.push([output.getChannelData(0),output.getChannelData(1)]);
      metrics.push({enabled,voices:plan.length,peak:Math.max(...output.getChannelData(0).subarray(0,100000).map(Math.abs))});
    }
    const difference=(a,b,begin,end)=>{
      let peak=0;for(let i=Math.round(begin*rate);i<Math.round(end*rate);i++)peak=Math.max(peak,Math.abs(a[i]-b[i]));return peak;
    };
    function pitch(samples,time) {
      const start=Math.round(time*rate),size=1536,low=Math.floor(rate/(440*1.06)),high=Math.ceil(rate/(440*.94)),scores=[];
      for(let lag=low;lag<=high;lag++) {
        let dot=0,a=0,b=0;
        for(let i=0;i<size;i++){const x=samples[start+i],y=samples[start+i+lag];dot+=x*y;a+=x*x;b+=y*y;}
        scores.push(dot/Math.sqrt(a*b));
      }
      const index=scores.indexOf(Math.max(...scores));if(index===0||index===scores.length-1)throw Error('Pitch outside expected band');
      const [a,b,c]=scores.slice(index-1,index+2),lag=low+index+.5*(a-c)/(a-2*b+c);
      return rate/lag;
    }
    const cents=[];
    for(let time=.9;time<1.4;time+=.01)cents.push(1200*Math.log2(pitch(signals[1][0],time)/pitch(signals[0][0],time)));
    // A late-started body or a resumed note must join the current vibrato phase.
    const context=new OfflineAudioContext(2,rate,rate),sampler=createGuitarInstrument(()=>{},DIRECT_PROFILE);
    await sampler.prepare(context,[{midi:[69],strings:[2]}]);
    const captured=[],create=context.createBufferSource.bind(context);
    context.createBufferSource=()=>{
      const source=create(),set=source.detune.setValueCurveAtTime.bind(source.detune);
      source.detune.setValueCurveAtTime=(curve,when,duration)=>{captured.push({first:curve[0],when,duration});return set(curve,when,duration)};
      return source;
    };
    const window={...VIBRATO_PRESETS.standard,begin:.28,end:2.28},offset=.917;
    sampler(context,69,.1,.8,.1,2,{offset,vibratos:[window]});await context.startRendering();
    const expected=vibratoCurve(window,.8,offset-window.begin,window.end-window.begin)[0];
    return {metrics,pitchSpan:Math.max(...cents)-Math.min(...cents),
      earlyDifference:difference(signals[0][0],signals[1][0],0,lead+.28),
      partnerDifference:difference(signals[0][1],signals[1][1],0,3),
      lateDifference:difference(signals[0][0],signals[1][0],.8,1.5),phase:captured[0],expected};
  },fixture);
  assert.equal(audio.earlyDifference,0);assert.equal(audio.partnerDifference,0);
  assert.ok(audio.lateDifference>1e-4);assert.ok(audio.pitchSpan>25&&audio.pitchSpan<85);
  assert.ok(audio.metrics.every(item=>item.voices===2&&item.peak>0&&item.peak<1));
  assert.ok(Math.abs(audio.phase.first-audio.expected)<1e-5);assert.ok(Math.abs(audio.phase.when-.1)<1e-10);
  await mkdir('app/.runtime/vibrato-check',{recursive:true});
  for(const theme of ['light','dark']){
    await page.evaluate(theme=>window.TabLensTheme.setTheme(theme),theme);
    await control(page,'#vibrato-preset').click();await page.keyboard.press('Escape');
    await page.screenshot({path:`app/.runtime/vibrato-check/${theme}.png`});
  }
  assert.deepEqual(errors,[]);
  console.log('PASS: per-note vibrato UI/undo/custom/removal/reopen, bend and transport, accepted curve, actual pitch modulation, untouched attack/chord partner and resumed phase.');
  console.log(JSON.stringify(audio));
} finally {await browser.close()}
