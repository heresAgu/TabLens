import {createServer} from 'node:http';
import {createReadStream} from 'node:fs';
import {stat} from 'node:fs/promises';
import {resolve,sep,extname} from 'node:path';
const args=process.argv.slice(2),option=(name,fallback)=>args.find(x=>x.startsWith(`--${name}=`))?.slice(name.length+3)||fallback;
const root=resolve(option('root','dist')),port=Number(option('port','8766'));
const audioRoot=option('audio-root','');
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.svg':'image/svg+xml','.ico':'image/x-icon','.md':'text/markdown; charset=utf-8','.wav':'audio/wav','.flac':'audio/flac','.wasm':'application/wasm','.nam':'application/json'};
const server=createServer(async(req,res)=>{
  try{
    const url=new URL(req.url,'http://localhost');let pathname=decodeURIComponent(url.pathname);
    if(pathname==='/')pathname='/v4/';
    const audio=audioRoot&&pathname.startsWith('/audio/');
    const base=audio?resolve(audioRoot):root;
    let file=resolve(base,'.'+(audio?pathname.slice(6):pathname));
    if(file!==base&&!file.startsWith(base+sep)){res.writeHead(403).end();return;}
    let meta=await stat(file);if(meta.isDirectory()){file=resolve(file,'index.html');meta=await stat(file);}
    res.writeHead(200,{'Content-Type':mime[extname(file)]||'application/octet-stream','Content-Length':meta.size,'Cache-Control':'no-store'});
    if(req.method==='HEAD')res.end();else createReadStream(file).pipe(res);
  }catch{res.writeHead(404,{'Content-Type':'text/plain'}).end('Not found');}
});
server.listen(port,'127.0.0.1',()=>console.log(`TabLens static preview: http://127.0.0.1:${port}/v4/`));
