import assert from 'node:assert/strict';
import {mkdir,readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {STUDIO_PRESETS} from '../web/amp-settings.js';
const url=process.env.TABLENS_TEST_URL||'http://127.0.0.1:8765';
const browser=await chromium.launch({headless:true,args:['--mute-audio'],executablePath:process.env.TABLENS_CHROME||'C:/Program Files/Google/Chrome/Application/chrome.exe'});
try{
  const page=await browser.newPage({viewport:{width:1440,height:950},acceptDownloads:true}),errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/api/samples',route=>route.fulfill({contentType:'application/json',body:'[]'}));
  await page.goto(url);await page.waitForFunction(()=>document.querySelector('#score-title').value.length);
  const audio=await page.evaluate(async()=>{
    const {createElectricInstrument,ELECTRIC_SOURCES}=await import('/electric.js'),{STUDIO_PRESETS}=await import('/amp-settings.js');
    const rows=[];
    for(const source of Object.keys(ELECTRIC_SOURCES))for(const id of Object.keys(STUDIO_PRESETS)){
      const state={...structuredClone(STUDIO_PRESETS[id].settings),source};
      const rate=source==='electric-tele'&&id==='studio-clear'?44100:48000;
      const context=new OfflineAudioContext(2,rate*4,rate),sound=createElectricInstrument();sound.setAmp(state);
      const midi=[40,52,64,66,71,84,88],strings=[6,4,1,1,2,1,1],dynamics=[40,70,100,70,100,70,40];
      await sound.prepare(context,[{midi,strings,dynamics}]);
      for(let i=0;i<midi.length;i++)sound(context,midi[i],.1+i*.35,.65,.16,strings[i],{velocity:dynamics[i]});
      const data=(await context.startRendering()).getChannelData(0);let peak=0,power=0;
      for(const value of data){if(!Number.isFinite(value))throw Error('Nonfinite sound');peak=Math.max(peak,Math.abs(value));power+=value*value;}
      rows.push({source,id,rate,peak,rms:Math.sqrt(power/data.length),tail:sound.tailDuration()});
      if(peak<1e-5||peak>=.98)throw Error('Silent or clipping '+source+'/'+id+': '+peak);
      console.log('Tone audio checked',source,id);
    }
    return rows;
  });
  console.log('Audio:',JSON.stringify(audio));assert.equal(audio.length,30);assert.deepEqual(errors,[]);
}finally{await browser.close();}
