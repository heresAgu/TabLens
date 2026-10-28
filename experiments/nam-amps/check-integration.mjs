// Compare the complete app instrument against the audition selected by the user.
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {dirname,resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {soloSections} from '../electric-effects/solo-score.mjs';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..'),base=join(root,'experiments/.runtime/nam-amps/refined');
const browser=await chromium.launch({headless:true,args:['--mute-audio'],executablePath:process.env.TABLENS_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
try{
  const page=await browser.newPage();await page.route('**/api/samples',r=>r.fulfill({contentType:'application/json',body:'[]'}));
  await page.goto(process.env.TABLENS_TEST_URL||'http://127.0.0.1:8765');
  const result=[];
  for(const [style,key]of [['lead-soft','D-gentle'],['lead-modern','D-cabinet']]){
    const reference=await readFile(join(base,key+'-space-phrase.raw.f32'));
    const measurement=await page.evaluate(async({style,reference,section})=>{
      const {createElectricInstrument}=await import('/electric.js'),{ampDefaults}=await import('/amp-settings.js');
      const {timeline,voicePlan}=await import('/playback.js'),{neuralAssets}=await import('/neural-amp.js');
      const {compensationDb}=await import('/electric-amp.js');
      const bytes=Uint8Array.from(atob(reference),c=>c.charCodeAt(0)),ref=new Float32Array(bytes.buffer),length=ref.length/2;
      const context=new OfflineAudioContext(2,length,48000),sound=createElectricInstrument(),settings=ampDefaults(style);sound.setAmp(settings);
      const data=timeline(section.score,96),options={sustain:'timed',endingSustain:'natural'};await sound.prepare(context,data.events);
      const plan=sound.shapePlan(voicePlan(data,options,sound.naturalDuration),data,options);
      for(const v of plan)sound(context,v.midi,.2+v.start,v.end-v.start,v.volume,v.string,
        {natural:v.natural,transitions:v.transitions,velocity:v.velocity,take:v.take,attack:v.attack,release:v.release,bodyBoost:v.bodyBoost});
      const output=await context.startRendering(),assets=await neuralAssets();
      const gain=10**(compensationDb(assets.table,style+':'+settings.cabinet,50,50)/20);
      let max=0,power=0,referencePower=0;
      // Ignore the graph's inaudible startup settling, not any musical note.
      for(let i=Math.round(.5*48000);i<length;i++)for(let c=0;c<2;c++){
        const a=output.getChannelData(c)[i]/gain,b=ref[i*2+c],delta=a-b;
        max=Math.max(max,Math.abs(delta));power+=delta*delta;referencePower+=b*b;
      }
      return {style,maximumDifference:max,relativeRmsError:Math.sqrt(power/referencePower),compensationDb:20*Math.log10(gain)};
    },{style,reference:reference.toString('base64'),section:soloSections().find(s=>s.id==='phrase')});
    assert.ok(measurement.relativeRmsError<.001&&measurement.maximumDifference<.0001,JSON.stringify(measurement));
    result.push(measurement);
  }
  await mkdir(join(root,'app/.runtime/neural-amp-check'),{recursive:true});
  await writeFile(join(root,'app/.runtime/neural-amp-check/fidelity.json'),JSON.stringify(result,null,2));
  console.log('PASS: complete app instrument matches selected audition after fixed loudness compensation.',JSON.stringify(result));
}finally{await browser.close()}
