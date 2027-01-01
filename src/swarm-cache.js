// Content-addressed verified piece cache. IndexedDB is origin-local, never on Render.
export const STORE_DB='peerdrop-pieces-v1';
export const PIECE_SIZE=64*1024;
export const MAX_SWARM_FILE=24*1024*1024;
export const CACHE_TTL=7*24*60*60*1000;
export const MAX_CACHE_BYTES=96*1024*1024;
export async function sha256(bytes){
 const dig=await crypto.subtle.digest('SHA-256',bytes);
 return [...new Uint8Array(dig)].map(n=>n.toString(16).padStart(2,'0')).join('');
}
export function openCache(){
 return new Promise((resolve,reject)=>{
  if(typeof indexedDB==='undefined')return reject(Error('IndexedDB unavailable'));
  const req=indexedDB.open(STORE_DB,1);
  req.onupgradeneeded=()=>{
   const db=req.result;
   if(!db.objectStoreNames.contains('pieces'))db.createObjectStore('pieces',{keyPath:'hash'});
   if(!db.objectStoreNames.contains('files'))db.createObjectStore('files',{keyPath:'id'});
  };
  req.onsuccess=()=>resolve(req.result);
  req.onerror=()=>reject(req.error);
 });
}
async function operation(store,mode,call){
 const db=await openCache();
 try {
  return await new Promise((resolve,reject)=>{
   const tx=db.transaction(store,mode);
   const req=call(tx.objectStore(store));
   req.onsuccess=()=>resolve(req.result);
   req.onerror=()=>reject(req.error);
   tx.onerror=()=>reject(tx.error);
  });
 } finally {db.close()}
}
export async function cachePiece(hash,bytes){
 if(!/^[a-f0-9]{64}$/.test(hash))throw Error('Invalid piece digest');
 const value=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes);
 if(value.byteLength>PIECE_SIZE || await sha256(value)!==hash)throw Error('Piece integrity failure');
 await operation('pieces','readwrite',s=>s.put({hash,data:value,at:Date.now()}));
}
export async function loadPiece(hash){
 if(!/^[a-f0-9]{64}$/.test(hash))return null;
 const entry=await operation('pieces','readonly',s=>s.get(hash));
 if(!entry||Date.now()-entry.at>CACHE_TTL)return null;
 const value=new Uint8Array(entry.data);
 return await sha256(value)===hash?value:null;
}
export async function saveFileRecord(manifest,file){
 if(!manifest||!Array.isArray(manifest.hashes)||manifest.size>MAX_SWARM_FILE)throw Error('Unsafe manifest');
 await operation('files','readwrite',s=>s.put({id:manifest.id,manifest,blob:file||null,at:Date.now()}));
 // Avoid unbounded local accumulation of saved source File blobs.
 const records=await operation('files','readonly',s=>s.getAll());
 const candidates=records.filter(r=>r.blob).sort((a,b)=>b.at-a.at);
 let savedBytes=0;
 for(let i=0;i<candidates.length;i++) {
  const item=candidates[i];savedBytes+=item.blob.size;
  if(i>=3 || savedBytes>72*1024*1024 || Date.now()-item.at>CACHE_TTL)
   await operation('files','readwrite',s=>s.delete(item.id));
 }
}
export async function getFileRecord(id){
 if(!/^[a-f0-9]{64}$/.test(id))return null;
 const record=await operation('files','readonly',s=>s.get(id));
 return record && Date.now()-record.at<=CACHE_TTL?record:null;
}
export async function listFileRecords(){
 const records=await operation('files','readonly',s=>s.getAll());
 return records.filter(r=>Date.now()-r.at<=CACHE_TTL).map(({id,manifest,blob})=>({id,name:manifest.name,size:manifest.size,canSeed:!!blob,manifest}));
}
export async function pruneCache(){
 const db=await openCache();
 try {
  const entries=await new Promise((resolve,reject)=>{
   const tx=db.transaction('pieces','readonly');
   const req=tx.objectStore('pieces').getAll();
   req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
  });
  let total=entries.reduce((n,e)=>n+e.data.byteLength,0);
  const sorted=entries.sort((a,b)=>a.at-b.at);
  const discard=[];
  for(const e of sorted){
   if(Date.now()-e.at>CACHE_TTL||total>MAX_CACHE_BYTES){discard.push(e.hash);total-=e.data.byteLength}
  }
  for(const key of discard)await operation('pieces','readwrite',s=>s.delete(key));
  return {retainedBytes:total,pruned:discard.length};
 }finally{db.close()}
}

export async function clearCache(){
 const db=await openCache();
 try{
  await new Promise((resolve,reject)=>{
   const tx=db.transaction(['pieces','files'],'readwrite');
   tx.objectStore('pieces').clear();tx.objectStore('files').clear();
   tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||Error('Cache purge cancelled'));
  });
 }finally{db.close()}
}
