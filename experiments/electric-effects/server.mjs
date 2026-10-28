import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawn} from 'node:child_process';

const here=dirname(fileURLToPath(import.meta.url)),out=resolve(here,'../.runtime/electric-effects');
const files=new Map([
  ['/',[join(here,'index.html'),'text/html; charset=utf-8']],
  ['/player.mjs',[join(here,'player.mjs'),'text/javascript']],
  ['/amp.mjs',[join(here,'amp.mjs'),'text/javascript']],
  ['/data/clips.json',[join(out,'clips.json'),'application/json']],
  ['/data/calibration.json',[join(out,'calibration.json'),'application/json']],
  ['/data/ir.wav',[join(out,'ir/4x12_british.wav'),'audio/wav']]
]);
for(const id of ['lead','riff','strum','dynamics'])
  files.set(`/data/dry-${id}.wav`,[join(out,`dry-${id}.wav`),'audio/wav']);

export function createExperimentServer() {
  return createServer(async(req,res)=>{
    const send=(status,body,type)=>{
      res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store',
        'X-Content-Type-Options':'nosniff'});res.end(body);
    };
    try {
      if(req.method!=='GET'&&req.method!=='HEAD')return send(405,'Method not allowed','text/plain');
      const path=new URL(req.url,'http://localhost').pathname;
      if(path==='/health')return send(200,JSON.stringify({app:'tablens-electric-effects',version:1}),'application/json');
      if(path==='/blank')return send(200,'<!doctype html><title>Audio check</title>','text/html');
      const entry=files.get(path);
      if(!entry)return send(404,'Not found','text/plain');
      const bytes=await readFile(entry[0]);
      send(200,req.method==='HEAD' ? '' : bytes,entry[1]);
    }catch(error){send(404,'试听文件尚未准备好。请先完成音频准备步骤。','text/plain; charset=utf-8');}
  });
}

function openBrowser(url) {
  if(process.platform==='win32')spawn('powershell.exe',['-NoProfile','-Command',`Start-Process '${url}'`],
    {windowsHide:true,stdio:'ignore'}).unref();
}

if(resolve(process.argv[1]??'')===fileURLToPath(import.meta.url)) {
  const index=process.argv.indexOf('--port'),port=index<0 ? 8766:Number(process.argv[index+1]);
  if(!Number.isInteger(port)||port<1024||port>65535)throw Error('Invalid local port');
  const url=`http://127.0.0.1:${port}`;
  let existing=false;
  try {existing=(await (await fetch(url+'/health',{signal:AbortSignal.timeout(600)})).json()).app==='tablens-electric-effects';}catch{}
  if(existing) {
    console.log('试听已经运行：'+url);
    if(process.argv.includes('--open'))openBrowser(url);
  }else {
    const server=createExperimentServer();
    server.on('error',error=>{console.error('无法启动试听：'+error.message);process.exitCode=1;});
    server.listen(port,'127.0.0.1',()=>{
      console.log('电吉他效果试听：'+url);
      console.log('只在本机提供试听，不修改 TabLens 乐谱和设置。');
      if(process.argv.includes('--open'))openBrowser(url);
    });
  }
}
