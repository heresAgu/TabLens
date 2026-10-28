import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import createEngine from '../.runtime/nam-amps/engine/offline-engine.mjs';

const directory=new URL('../.runtime/nam-amps/',import.meta.url);
const assets=JSON.parse(await readFile(new URL('assets.json',directory),'utf8'));
const engine=await createEngine({wasmBinary:await readFile(new URL('engine/nam-engine.wasm',directory)),locateFile:path=>path});
const rate=48000,block=128,results=[];
for(const capture of assets.models){
  const id=engine._nam_createInstance(rate,block),json=await readFile(new URL(`${capture.id}.nam`,directory),'utf8');
  const size=engine.lengthBytesUTF8(json)+1,ptr=engine._malloc(size);
  engine.stringToUTF8(json,ptr,size);
  const started=performance.now(),ok=engine._nam_loadModel(id,ptr,-1);engine._free(ptr);
  assert.equal(ok,1,engine.UTF8ToString(engine._nam_getLastError()));
  const loadMs=performance.now()-started;
  const offset=engine._nam_getBuffer(id)>>2;
  const frames=rate*2,output=new Float32Array(frames),times=[];
  for(let at=0;at<frames;at+=block){
    const count=Math.min(block,frames-at),buffer=engine.HEAPF32.subarray(offset,offset+block);
    for(let i=0;i<count;i++)buffer[i]=.04*Math.sin(2*Math.PI*220*(at+i)/rate);
    const before=performance.now();engine._nam_process(id,count);times.push(performance.now()-before);
    output.set(buffer.subarray(0,count),at);
  }
  const seconds=times.reduce((a,b)=>a+b,0)/1000,sorted=[...times].sort((a,b)=>a-b);
  assert.ok(output.every(Number.isFinite));
  const peak=output.reduce((max,x)=>Math.max(max,Math.abs(x)),0);assert.ok(peak>1e-5);
  results.push({id:capture.id,title:capture.title,loadMs,expectedSampleRate:engine._nam_getExpectedSampleRate(id),
    audioSeconds:frames/rate,processingSeconds:seconds,realtimeFactor:2/seconds,
    blockP99Ms:sorted[Math.floor(sorted.length*.99)],blockBudgetMs:block/rate*1000,peak});
  engine._nam_destroyInstance(id);
  console.log(JSON.stringify(results.at(-1)));
}
await writeFile(new URL('benchmark.json',directory),JSON.stringify({engineVersion:engine.UTF8ToString(engine._nam_getVersion()),
  environment:'Node WASM processing only; not a guarantee of browser realtime stability',results},null,2));
