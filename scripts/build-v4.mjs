#!/usr/bin/env node
// Pure Node build: no Python server, browser automation or third-party packages.
import {createReadStream,createWriteStream} from 'node:fs';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {createHash,randomUUID} from 'node:crypto';
import {Readable,Transform} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {createInflateRaw} from 'node:zlib';

const ROOT=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const PACK_IDS=['steel','electric','electric-direct','electric-nam','electric-tele','electric-tele-bridge','electric-lespaul-neck','electric-lespaul-bridge'];
const PUBLIC_EXT=new Set(['.js','.mjs','.css','.svg','.ico','.png','.jpg','.jpeg','.webp','.woff','.woff2','.ttf','.otf','.wasm','.json','.txt']);
const MARKER='.tablens-build.json',MAX_UNPACKED=4*1024**3;
const inside=(parent,child)=>{const relative=path.relative(parent,child);return relative===''||!relative.startsWith('..'+path.sep)&&relative!=='..'&&!path.isAbsolute(relative);};
const exists=async value=>{try{await fs.access(value);return true;}catch{return false;}};
const json=async file=>JSON.parse(await fs.readFile(file,'utf8'));
const posix=value=>value.split(path.sep).join('/');

function relativeName(value){
  if(typeof value!=='string'||!value||value.includes('\\')||/[\x00-\x1f<>:"|?*]/.test(value)||value.startsWith('/')||value.split('/').some(part=>part==='..'||part==='.'||!part||/[. ]$/.test(part)||/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part)))throw Error('Unsafe relative path: '+value);
  return value;
}
async function filesUnder(root){
  const result=[];
  async function walk(directory){
    for(const entry of await fs.readdir(directory,{withFileTypes:true})){
      const file=path.join(directory,entry.name);if(entry.isSymbolicLink())throw Error('Symbolic links are not allowed in public assets: '+file);
      if(entry.isDirectory())await walk(file);else if(entry.isFile())result.push({file,name:posix(path.relative(root,file))});
      else throw Error('Unsupported asset type: '+file);
    }
  }
  await walk(root);return result.sort((a,b)=>a.name.localeCompare(b.name,'en'));
}
async function copy(file,destination){await fs.mkdir(path.dirname(destination),{recursive:true});await fs.copyFile(file,destination);}
async function copyTree(source,destination){for(const entry of await filesUnder(source))await copy(entry.file,path.join(destination,entry.name));}

// Validate playable references, not just directory existence. This also catches
// partially installed local packs before a complete deployment is advertised.
async function validatePack(audioRoot,pack){
  const directory=path.join(audioRoot,pack.target),manifestFile=path.join(directory,'manifest.json');
  if(!await exists(manifestFile))throw Error('Missing manifest: '+pack.target+'/manifest.json');
  for(const name of pack.requiredFiles??['manifest.json'])if(!await exists(path.join(directory,relativeName(name))))throw Error('Missing required pack file: '+pack.target+'/'+name);
  const manifest=await json(manifestFile);
  if(pack.id==='electric-nam'){
    if(manifest.schema!=='tablens.neural-amp.v1')throw Error('Invalid neural pack manifest');
    for(const name of [manifest.model,manifest.cabinet,'engine/index.js'])if(!await exists(path.join(directory,relativeName(name))))throw Error('Missing neural runtime asset: '+name);
    const runtime=await filesUnder(path.join(directory,'engine'));if(!runtime.some(file=>file.name.endsWith('.wasm')))throw Error('Neural engine WASM is missing');
  }else{
    if(pack.id!=='guitar'&&(manifest.schema!=='tablens.instrument.v1'||manifest.id!==pack.id))throw Error('Wrong instrument manifest: '+pack.id);
    if(!Array.isArray(manifest.samples)||!manifest.samples.length)throw Error('No samples in '+pack.id);
    for(const sample of manifest.samples){
      const prefix='/audio/'+pack.target+'/';
      if(typeof sample.url!=='string'||!sample.url.startsWith(prefix))throw Error('Sample outside its pack: '+sample.url);
      const name=relativeName(sample.url.slice('/audio/'.length));
      if(!await exists(path.join(audioRoot,name)))throw Error('Missing sample: '+name);
    }
  }
  await filesUnder(directory); // Reject symlinks even in non-referenced license/runtime files.
}

const CRC_TABLE=Uint32Array.from({length:256},(_,value)=>{for(let i=0;i<8;i++)value=value&1?0xedb88320^(value>>>1):value>>>1;return value>>>0;});
function crcUpdate(crc,chunk){for(const byte of chunk)crc=CRC_TABLE[(crc^byte)&255]^(crc>>>8);return crc>>>0;}
async function downloadZip(asset,destination,fetcher=fetch){
  if(!/^[a-f0-9]{64}$/i.test(asset.sha256??''))throw Error(`No SHA256 locked for ${asset.id}; publish its ZIP and update audio/web-audio-lock.json`);
  const url=new URL(asset.url??'https://invalid.local');
  if(url.protocol!=='https:'||url.hostname!=='github.com'||!/^\/[^/]+\/[^/]+\/releases\/download\/[^/]+\/[^/]+\.zip$/.test(url.pathname))throw Error('Expected a versioned GitHub Release ZIP URL for '+asset.id);
  const response=await fetcher(url,{redirect:'follow',signal:AbortSignal.timeout(20*60*1000)});
  if(!response.ok||!response.body)throw Error(`Could not download ${asset.id}: HTTP ${response.status}`);
  const hash=createHash('sha256');let bytes=0;
  const digest=new Transform({transform(chunk,encoding,done){bytes+=chunk.length;if(bytes>MAX_UNPACKED)return done(Error('ZIP is too large'));hash.update(chunk);done(null,chunk);}});
  await pipeline(Readable.fromWeb(response.body),digest,createWriteStream(destination,{flags:'wx'}));
  if(hash.digest('hex').toLowerCase()!==asset.sha256.toLowerCase())throw Error('SHA256 mismatch for '+asset.id);
}

// ZIPs from pack-web-audio.py are ordinary stored/deflated archives. Read their
// directory first; enforce a single pack prefix and stream each checked entry.
export async function extractPackZip(zipFile,audioRoot,pack){
  const handle=await fs.open(zipFile,'r');const stat=await handle.stat();
  const tailSize=Math.min(stat.size,65557),tail=Buffer.alloc(tailSize);await handle.read(tail,0,tailSize,stat.size-tailSize);
  let end=-1;for(let i=tail.length-22;i>=0;i--)if(tail.readUInt32LE(i)===0x06054b50&&i+22+tail.readUInt16LE(i+20)===tail.length){end=i;break;}
  if(end<0){await handle.close();throw Error('ZIP end record is missing');}
  const count=tail.readUInt16LE(end+10),size=tail.readUInt32LE(end+12),offset=tail.readUInt32LE(end+16),endOffset=stat.size-tailSize+end;
  if(tail.readUInt16LE(end+4)||tail.readUInt16LE(end+6)||count===65535||size===0xffffffff||offset===0xffffffff||offset+size>endOffset||size>32*1024*1024){await handle.close();throw Error('Unsupported ZIP64, multi-disk or oversized ZIP directory');}
  const directory=Buffer.alloc(size);await handle.read(directory,0,size,offset);const entries=[],seen=new Set();let cursor=0,total=0;
  try{
    for(let index=0;index<count;index++){
      if(cursor+46>size||directory.readUInt32LE(cursor)!==0x02014b50)throw Error('Invalid ZIP directory');
      const flags=directory.readUInt16LE(cursor+8),method=directory.readUInt16LE(cursor+10),crc=directory.readUInt32LE(cursor+16),packed=directory.readUInt32LE(cursor+20),length=directory.readUInt32LE(cursor+24),nameLength=directory.readUInt16LE(cursor+28),extra=directory.readUInt16LE(cursor+30),comment=directory.readUInt16LE(cursor+32),attributes=directory.readUInt32LE(cursor+38),local=directory.readUInt32LE(cursor+42);
      if(cursor+46+nameLength+extra+comment>size||flags&1||![0,8].includes(method)||[packed,length,local].includes(0xffffffff)||(attributes>>>16&0xf000)===0xa000)throw Error('Encrypted, symbolic, ZIP64 or unsupported ZIP entry');
      const original=directory.subarray(cursor+46,cursor+46+nameLength).toString('utf8'),isDirectory=original.endsWith('/'),name=relativeName(isDirectory?original.slice(0,-1):original);
      if(name.includes('\ufffd')||name!==pack.target&&!name.startsWith(pack.target+'/'))throw Error('ZIP entry is outside pack '+pack.id+': '+name);
      const canonical=name.toLowerCase();if(seen.has(canonical))throw Error('Duplicate ZIP path: '+name);seen.add(canonical);
      total+=length;if(total>MAX_UNPACKED)throw Error('Unpacked audio exceeds the build limit');
      entries.push({name,isDirectory,flags,method,crc,packed,length,local});cursor+=46+nameLength+extra+comment;
    }
    if(cursor!==size)throw Error('Unexpected trailing ZIP directory data');
    for(const entry of entries){
      const destination=path.resolve(audioRoot,entry.name);if(!inside(path.resolve(audioRoot),destination))throw Error('ZIP path traversal');
      if(entry.isDirectory){await fs.mkdir(destination,{recursive:true});continue;}
      const header=Buffer.alloc(30);await handle.read(header,0,30,entry.local);
      if(header.readUInt32LE(0)!==0x04034b50||header.readUInt16LE(8)!==entry.method||header.readUInt16LE(6)!==entry.flags)throw Error('ZIP local header mismatch');
      const nameSize=header.readUInt16LE(26),extraSize=header.readUInt16LE(28),localName=Buffer.alloc(nameSize);await handle.read(localName,0,nameSize,entry.local+30);
      if(localName.toString('utf8')!==entry.name)throw Error('ZIP local filename mismatch');
      const start=entry.local+30+nameSize+extraSize;if(start+entry.packed>offset)throw Error('ZIP data overlaps its directory');
      await fs.mkdir(path.dirname(destination),{recursive:true});let actual=0,crc=0xffffffff;
      const check=new Transform({transform(chunk,encoding,done){actual+=chunk.length;if(actual>entry.length)return done(Error('ZIP length overflow'));crc=crcUpdate(crc,chunk);done(null,chunk);}});
      const source=entry.packed?createReadStream(zipFile,{start,end:start+entry.packed-1}):Readable.from([]);
      await pipeline(source,...(entry.method===8?[createInflateRaw()]:[]),check,createWriteStream(destination,{flags:'wx'}));
      if(actual!==entry.length||((crc^0xffffffff)>>>0)!==entry.crc)throw Error('ZIP size/CRC mismatch: '+entry.name);
    }
  }finally{await handle.close();}
}

function outputPath(repoRoot,source,value){
  const output=path.resolve(repoRoot,value??'dist');
  if(inside(output,repoRoot)||inside(source,output)||inside(output,source)||inside(path.join(repoRoot,'.git'),output)||inside(path.join(repoRoot,'node_modules'),output))throw Error('Unsafe output directory: '+output);
  return output;
}
export async function buildV4({repoRoot=ROOT,source=path.join(repoRoot,'app','web'),output:requestedOutput='dist',audio='full',lockFile=path.join(repoRoot,'audio','web-audio-lock.json'),fetcher=fetch}={}){
  repoRoot=path.resolve(repoRoot);source=path.resolve(source);const output=outputPath(repoRoot,source,requestedOutput);
  if(!['none','base','full'].includes(audio))throw Error('--audio must be none, base or full');
  if(!await exists(path.join(source,'v4','index.html')))throw Error('Missing app/web/v4/index.html');
  const template=path.join(repoRoot,'AGENT_IMPORT_TEMPLATE.md');if(!await exists(template))throw Error('Missing AGENT_IMPORT_TEMPLATE.md');
  if(await exists(output)){
    const old=await json(path.join(output,MARKER)).catch(()=>null);
    if(old?.tool!=='tablens-v4')throw Error('Refusing to replace an output directory without a TabLens build marker: '+output);
  }
  let packlist;
  try{packlist=await json(path.join(repoRoot,'audio','web-audio-packlist.json'));}
  catch(error){if(audio==='full')throw Error('Full audio requires audio/web-audio-packlist.json, including license requirements: '+error.message);packlist={schema:'tablens.web-audio-packlist.v1',packs:PACK_IDS.map(id=>({id,target:'instruments/'+id,requiredFiles:['manifest.json']}))};}
  if(packlist.schema!=='tablens.web-audio-packlist.v1'||!Array.isArray(packlist.packs))throw Error('Invalid public audio packlist');
  const packs=PACK_IDS.map(id=>{const pack=packlist.packs.find(pack=>pack.id===id);if(!pack||pack.target!=='instruments/'+id)throw Error('Invalid audio packlist entry: '+id);return pack;});
  let lock={packs:[]};if(audio==='full')lock=await json(lockFile).catch(()=>({packs:[]}));
  const plan=[];
  if(audio==='full')for(const pack of packs){
    const local=await exists(path.join(source,'audio',pack.target));
    if(local){await validatePack(path.join(source,'audio'),pack);plan.push({...pack,origin:'local'});}
    else{const asset=lock.packs?.find(value=>value.id===pack.id);if(lock.schema!=='tablens.web-audio-lock.v1'||!asset?.url||!/^[a-f0-9]{64}$/i.test(asset.sha256??''))throw Error(`Full audio is missing ${pack.id}. Install it locally or publish its versioned Release ZIP and fill audio/web-audio-lock.json; refusing a silent partial deployment.`);plan.push({...pack,asset,origin:'release'});}
  }
  await fs.mkdir(path.dirname(output),{recursive:true});const temporary=path.join(path.dirname(output),'.'+path.basename(output)+'.tablens-'+randomUUID());await fs.mkdir(temporary);
  try{
    for(const entry of await filesUnder(source)){
      if(entry.name.startsWith('audio/'))continue;
      if(entry.name.split('/').some(part=>part.startsWith('.')||['node_modules','tests','__pycache__'].includes(part)))continue;
      const parts=entry.name.split('/');if(parts.length>1&&!['next','studio','v4'].includes(parts[0]))continue;
      if(path.extname(entry.name)==='.html'){if(entry.name!=='v4/index.html')continue;}
      else if(!PUBLIC_EXT.has(path.extname(entry.name).toLowerCase()))continue;
      await copy(entry.file,path.join(temporary,entry.name));
    }
    await copy(template,path.join(temporary,'AGENT_IMPORT_TEMPLATE.md'));
    await fs.writeFile(path.join(temporary,'index.html'),'<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta http-equiv="refresh" content="0;url=/v4/"><title>TabLens</title><link rel="canonical" href="/v4/"><a href="/v4/">打开 TabLens V4</a></html>\n');
    if(audio!=='none'){
      const base={id:'guitar',target:'guitar',requiredFiles:['manifest.json']};await validatePack(path.join(source,'audio'),base);
      await copyTree(path.join(source,'audio','guitar'),path.join(temporary,'audio','guitar'));
      for(const name of ['electric-amp-calibration.json','neural-amp-calibration.json'])await copy(path.join(source,'audio',name),path.join(temporary,'audio',name));
      for(const pack of plan){
        if(pack.origin==='local')await copyTree(path.join(source,'audio',pack.target),path.join(temporary,'audio',pack.target));
        else{
          const archive=path.join(temporary,'.'+pack.id+'.zip');await downloadZip(pack.asset,archive,fetcher);
          await extractPackZip(archive,path.join(temporary,'audio'),pack);await fs.unlink(archive);
          await validatePack(path.join(temporary,'audio'),pack);
        }
      }
    }
    const published=await filesUnder(temporary);let bytes=0;for(const file of published)bytes+=(await fs.stat(file.file)).size;
    const report={tool:'tablens-v4',version:1,audioMode:audio,files:published.length,bytes,packs:plan.map(({id,origin,asset})=>({id,origin,...(asset?{url:asset.url,sha256:asset.sha256}:{})}))};
    await fs.writeFile(path.join(temporary,MARKER),JSON.stringify(report,null,2)+'\n');
    if(await exists(output))await fs.rm(output,{recursive:true,force:true});
    await fs.rename(temporary,output);console.log(`TabLens V4: ${report.files} files, ${(bytes/1024**2).toFixed(2)} MiB; audio=${audio}; output=${output}`);return report;
  }catch(error){if(inside(path.dirname(output),temporary)&&path.basename(temporary).startsWith('.'+path.basename(output)+'.tablens-'))await fs.rm(temporary,{recursive:true,force:true});throw error;}
}

if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url){
  const options={};const args=process.argv.slice(2);
  for(let index=0;index<args.length;index++){
    const [flag,inline]=args[index].split('=',2);if(flag==='--help'){console.log('node scripts/build-v4.mjs [--output dist] [--audio full|base|none] [--source app/web] [--lock audio/web-audio-lock.json]');process.exit(0);}
    const key={'--output':'output','--audio':'audio','--source':'source','--lock':'lockFile'}[flag];if(!key)throw Error('Unknown option: '+flag);
    const value=inline??args[++index];if(!value||value.startsWith('--'))throw Error('Missing value for '+flag);options[key]=key==='source'||key==='lockFile'?path.resolve(ROOT,value):value;
  }
  buildV4(options).catch(error=>{console.error('V4 build failed: '+error.message);process.exitCode=1;});
}
