// PeerDrop Swarm v1: content-addressed chunk exchange over encrypted WebRTC data channels.
// Each recipient fetches missing pieces from any connected peer advertising that hash.
// Group messages never carry file bytes through the Node.js signaling server.
import {PIECE_SIZE,MAX_SWARM_FILE,sha256,cachePiece,loadPiece,saveFileRecord,getFileRecord,pruneCache} from './swarm-cache.js';
export const SWARM_MAX_PEERS=5;
export const SWARM_FRAMESIZE=16*1024;
export const SWARM_MAX_PENDING=4;
const HASH=/^[a-f0-9]{64}$/;
const safeName=n=>typeof n==='string' && n.length>0 && n.length<=255 && !/[\\/\x00-\x1f]/.test(n);
export function validManifest(m){
 return !!m && HASH.test(m.id) && safeName(m.name) &&
   Number.isSafeInteger(m.size) && m.size>=0 && m.size<=MAX_SWARM_FILE &&
   Array.isArray(m.hashes) && m.hashes.length===Math.ceil(m.size/PIECE_SIZE) &&
   m.hashes.every(x=>typeof x==='string'&&HASH.test(x));
}
export function pickSource(index, availability, excluded=new Set(), loads=new Map()){
 const choices=[...availability].filter(([id,indices])=>!excluded.has(id) && indices.has(index));
 choices.sort((a,b)=>(loads.get(a[0])||0)-(loads.get(b[0])||0)||a[0].localeCompare(b[0]));
 return choices[0]?.[0]||null;
}
export async function manifestForFile(file){
 if(!file || typeof file.slice!=='function'||file.size>MAX_SWARM_FILE || !safeName(file.name))throw Error('Files in group mode must be named and 24 MiB or smaller');
 const hashes=[],parts=[];
 for(let i=0;i<file.size;i+=PIECE_SIZE) {
  const data=new Uint8Array(await file.slice(i,Math.min(i+PIECE_SIZE,file.size)).arrayBuffer());
  hashes.push(await sha256(data));parts.push(data);
 }
 // The id is the file content SHA-256, independent of its name.
 const id=await sha256(await file.arrayBuffer());
 return {manifest:{id,name:file.name,size:file.size,hashes},parts};
}
function emitMessage(peer,message){
 if(peer.channel?.readyState!=='open')return false;
 peer.channel.send(JSON.stringify({v:1,...message}));return true;
}
export function createSwarmEngine(onEvent=()=>{},storage={loadPiece,cachePiece,saveFileRecord,getFileRecord,pruneCache}){
 const peers=new Map(), pieces=new Map(),availability=new Map(),requests=new Map(),assembly=new Map();
 let manifest=null,owner=false,storageReady=true,cachedBytes=0,reusedBytes=0,completed=false,disposed=false,concurrency=SWARM_MAX_PENDING;
 const emit=(type,extra={})=>onEvent({type,...extra});
 const state=()=>({manifest,owner,peers:[...peers.keys()],received:pieces.size,total:manifest?.hashes.length||0,cachedBytes,reusedBytes,completed,requests:requests.size});
 const myIndices=()=>[...pieces.keys()].sort((a,b)=>a-b);
 async function sendPiece(peerId,index){
  const peer=peers.get(peerId);
  if(!peer||!manifest||!Number.isSafeInteger(index)||!pieces.has(index))return;
  const serial=peer.outgoing.then(async()=>{
   if(disposed || peer.channel.readyState!=='open')return;
   const payload=pieces.get(index);
   if(!payload||await sha256(payload)!==manifest.hashes[index])return;
   if(!emitMessage(peer,{type:'piece',id:manifest.id,index,length:payload.byteLength,hash:manifest.hashes[index]}))return;
   for(let p=0;p<payload.byteLength;p+=SWARM_FRAMESIZE){
    while(peer.channel.readyState==='open'&&peer.channel.bufferedAmount>512*1024){
     await new Promise(resolve=>setTimeout(resolve,40));
    }
    if(disposed||peer.channel.readyState!=='open')return;
    peer.channel.send(payload.subarray(p,Math.min(payload.byteLength,p+SWARM_FRAMESIZE)));
   }
  }).catch(e=>emit('error',{message:e.message}));
  peer.outgoing=serial;await serial;
 }
 function sendManifest(peerId){
  const peer=peers.get(peerId);if(!manifest||!peer)return;
  emitMessage(peer,{type:'manifest-start',id:manifest.id,name:manifest.name,size:manifest.size,count:manifest.hashes.length});
  for(let i=0;i<manifest.hashes.length;i+=32)emitMessage(peer,{type:'manifest-hashes',id:manifest.id,index:i,hashes:manifest.hashes.slice(i,i+32)});
  emitMessage(peer,{type:'manifest-end',id:manifest.id});
  emitMessage(peer,{type:'have',id:manifest.id,indices:myIndices()});
 }
 function notifyHave(indices){
  if(!manifest||!indices.length)return;
  for(const peer of peers.values())emitMessage(peer,{type:'have',id:manifest.id,indices});
 }
 function updateProgress(){emit('progress',state());}
 async function finish(){
  if(!manifest||completed||pieces.size!==manifest.hashes.length)return;
  const result=new Uint8Array(manifest.size);let offset=0;
  for(let i=0;i<manifest.hashes.length;i++){
   const bytes=pieces.get(i);
   if(!bytes||await sha256(bytes)!==manifest.hashes[i])return;
   result.set(bytes,offset);offset+=bytes.byteLength;
  }
  if(await sha256(result)!==manifest.id){emit('error',{message:'Full-file integrity verification failed'});return;}
  completed=true;emit('complete',{...state(),blob:new Blob([result]),name:manifest.name});
 }
 function schedule(){
  if(!manifest||completed||disposed)return;
  const loads=new Map();
  for(const request of requests.values())loads.set(request.peer,(loads.get(request.peer)||0)+1);
  for(let i=0;i<manifest.hashes.length&&requests.size<concurrency;i++){
   if(pieces.has(i)||requests.has(i))continue;
   const peerId=pickSource(i,availability,new Set(),loads);
   if(!peerId)continue;
   const peer=peers.get(peerId);
   if(!peer||!emitMessage(peer,{type:'want',id:manifest.id,index:i}))continue;
   requests.set(i,{peer:peerId,at:Date.now()});
   loads.set(peerId,(loads.get(peerId)||0)+1);
  }
 }
 async function setManifest(m,{isOwner=false,seedParts=null,file=null}={}){
  if(!validManifest(m))throw Error('Invalid manifest');
  if(manifest?.id===m.id)return;
  manifest=m;owner=isOwner;completed=false;cachedBytes=0;reusedBytes=0;
  pieces.clear();requests.clear();availability.clear();assembly.clear();
  if(isOwner&&seedParts){
   for(let i=0;i<seedParts.length;i++){
    pieces.set(i,seedParts[i]);
    // Do not require storage permission for successful peer-to-peer sending.
    await storage.cachePiece(m.hashes[i],seedParts[i]).catch(()=>{storageReady=false});
   }
  } else {
   // IndexedDB is optional: privacy-preserving transfer still works when it is denied.
   const loaded=await Promise.all(m.hashes.map(async(hash,i)=>{
    try {const value=await storage.loadPiece(hash);return value&&value.byteLength===Math.min(PIECE_SIZE,m.size-i*PIECE_SIZE)?value:null}
    catch{return null}
   }));
   loaded.forEach((data,i)=>{if(data){pieces.set(i,data);cachedBytes+=data.byteLength;reusedBytes+=data.byteLength}});
  }
  await storage.saveFileRecord(m,isOwner?file:null).catch(()=>{storageReady=false});
  emit('manifest',{...state(),storageReady});
  for(const id of peers.keys())sendManifest(id);
  updateProgress();schedule();await finish();
 }
 async function handleControl(peerId,m){
  if(!m||m.v!==1||typeof m.type!=='string')return;
  const peer=peers.get(peerId);if(!peer)return;
  if(m.type==='manifest-start'){
   if(!HASH.test(m.id)||!safeName(m.name)||!Number.isSafeInteger(m.size)||m.size<0||m.size>MAX_SWARM_FILE||
      m.count!==Math.ceil(m.size/PIECE_SIZE))return;
   peer.receivingManifest={id:m.id,name:m.name,size:m.size,hashes:Array(m.count).fill(null)};
   return;
  }
  if(m.type==='manifest-hashes'){
   const draft=peer.receivingManifest;
   if(!draft||m.id!==draft.id||!Number.isSafeInteger(m.index)||m.index<0||
      m.index%32!==0||!Array.isArray(m.hashes)||m.hashes.length>32||m.index+m.hashes.length>draft.hashes.length||
      !m.hashes.every(h=>typeof h==='string'&&HASH.test(h)))return;
   m.hashes.forEach((hash,j)=>{draft.hashes[m.index+j]=hash});return;
  }
  if(m.type==='manifest-end'){
   const draft=peer.receivingManifest;peer.receivingManifest=null;
   if(!draft||draft.id!==m.id||!validManifest(draft))return;
   if(!manifest){
    await setManifest(draft);
   }else if(manifest.id!==draft.id){
    emit('notice',{message:'A second file offer was ignored while one share is active.'});
   }
   return;
  }
  if(!manifest||m.id!==manifest.id)return;
  if(m.type==='have'){
   if(!Array.isArray(m.indices)||m.indices.length>manifest.hashes.length||!m.indices.every(i=>Number.isSafeInteger(i)&&i>=0&&i<manifest.hashes.length))return;
   availability.set(peerId,new Set([...(availability.get(peerId)||[]),...m.indices]));schedule();return;
  }
  if(m.type==='want'){
   if(Number.isSafeInteger(m.index)&&m.index>=0&&m.index<manifest.hashes.length&&pieces.has(m.index))sendPiece(peerId,m.index);
   return;
  }
  if(m.type==='piece'){
   if(!Number.isSafeInteger(m.index)||m.index<0||m.index>=manifest.hashes.length||
      m.hash!==manifest.hashes[m.index]||m.length!==Math.min(PIECE_SIZE,manifest.size-m.index*PIECE_SIZE))return;
   peer.assembly={index:m.index,hash:m.hash,length:m.length,chunks:[],received:0};return;
  }
 }
 async function handleBinary(peerId,bytes){
  const peer=peers.get(peerId);
  if(!peer?.assembly||!manifest)return;
  const a=peer.assembly;const chunk=bytes instanceof ArrayBuffer?new Uint8Array(bytes):new Uint8Array(await bytes.arrayBuffer());
  if(chunk.length===0||chunk.length>SWARM_FRAMESIZE||a.received+chunk.length>a.length){peer.assembly=null;emit('error',{message:'Invalid frame received'});return;}
  a.chunks.push(chunk);a.received+=chunk.length;
  if(a.received!==a.length)return;
  peer.assembly=null;
  const data=new Uint8Array(a.length);let pos=0;
  for(const part of a.chunks){data.set(part,pos);pos+=part.length}
  if(await sha256(data)!==a.hash){requests.delete(a.index);emit('error',{message:'Chunk integrity failed'});schedule();return;}
  if(pieces.has(a.index)){requests.delete(a.index);schedule();return}
  pieces.set(a.index,data);requests.delete(a.index);
  await storage.cachePiece(a.hash,data).catch(()=>{storageReady=false});
  notifyHave([a.index]);updateProgress();schedule();await finish();
 }
 function attach(peerId,ch){
  if(typeof peerId!=='string'||!peerId||peers.has(peerId))return;
  const peer={channel:ch,outgoing:Promise.resolve(),assembly:null,receivingManifest:null,chain:Promise.resolve()};
  peers.set(peerId,peer);ch.binaryType='arraybuffer';
  ch.onmessage=e=>{
   peer.chain=peer.chain.then(()=>typeof e.data==='string'?handleControl(peerId,JSON.parse(e.data)):handleBinary(peerId,e.data))
    .catch(err=>emit('error',{message:err.message}));
  };
  const connected=()=>{emit('peer-connected',{peerId,peerCount:peers.size});sendManifest(peerId);schedule()};
  ch.onopen=connected;
  ch.onclose=()=>detach(peerId);
  if(ch.readyState==='open')connected();
 }
 function detach(peerId){
  const peer=peers.get(peerId);if(!peer)return;
  peer.channel.onmessage=null;peer.channel.onopen=null;peer.channel.onclose=null;
  peers.delete(peerId);availability.delete(peerId);
  for(const [i,request] of requests)if(request.peer===peerId)requests.delete(i);
  emit('peer-left',{peerId,peerCount:peers.size});schedule();
 }
 const ticker=setInterval(()=>{
  if(disposed)return;
  for(const [i,req] of requests)if(Date.now()-req.at>10000){requests.delete(i);emit('retry',{index:i})}
  schedule();
 },2000);
 ticker.unref?.();
 return {
  state,attach,detach,
  async seed(file){const {manifest:m,parts}=await manifestForFile(file);await setManifest(m,{isOwner:true,seedParts:parts,file});return m},
  async restore(id){const record=await storage.getFileRecord(id);if(!record?.blob)throw Error('No saved source file; select it again');return this.seed(record.blob)},
  async download(){
   if(!manifest||!completed)throw Error('Transfer not yet verified');
   const result=new Uint8Array(manifest.size);let pos=0;
   for(let i=0;i<manifest.hashes.length;i++){const bytes=pieces.get(i);result.set(bytes,pos);pos+=bytes.length}
   if(await sha256(result)!==manifest.id)throw Error('File digest mismatch');
   return new Blob([result]);
  },
  async purgeExpired(){return storage.pruneCache()},
  dispose(){disposed=true;clearInterval(ticker);for(const peer of peers.values())peer.channel.close();peers.clear();requests.clear();availability.clear();}
 };
}
