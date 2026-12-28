export const MAX_SIZE=100*1024*1024;
export const CHUNK_SIZE=16*1024;
export const sha256=async buffer=>{
  const result=await crypto.subtle.digest('SHA-256',buffer);
  return Array.from(new Uint8Array(result),b=>b.toString(16).padStart(2,'0')).join('');
};
export function readableBytes(bytes) {
  if(bytes<1024)return bytes+' B';
  if(bytes<1024*1024)return (bytes/1024).toFixed(1)+' KB';
  return (bytes/1024/1024).toFixed(1)+' MB';
}
export function validOffer(m) {
  return m && typeof m.name==='string' && m.name.length>0 && m.name.length<=255 &&
    Number.isSafeInteger(m.size) && m.size>=0 && m.size<=MAX_SIZE &&
    typeof m.hash==='string' && /^[a-f0-9]{64}$/.test(m.hash) &&
    typeof m.id==='string' && /^[a-f0-9-]{10,64}$/i.test(m.id);
}
export function transferSender(channel,buffer,onProgress,signal) {
  return new Promise((resolve,reject)=>{
    const bytes=new Uint8Array(buffer);let offset=0;
    const cleanup=()=>{channel.removeEventListener('bufferedamountlow',pump);signal?.removeEventListener('abort',abort);};
    const abort=()=>{cleanup();reject(new Error('Transfer cancelled'));};
    const pump=()=>{
      try {
        if(signal?.aborted)return abort();
        if(channel.readyState!=='open')throw Error('Peer disconnected');
        while(offset<bytes.length && channel.bufferedAmount<256*1024){
          const end=Math.min(bytes.length,offset+CHUNK_SIZE);
          channel.send(bytes.subarray(offset,end));offset=end;onProgress?.(offset/Math.max(1,bytes.length));
        }
        if(offset===bytes.length){cleanup();resolve();return;}
        channel.bufferedAmountLowThreshold=64*1024;
      }catch(e){cleanup();reject(e);}
    };
    channel.addEventListener('bufferedamountlow',pump);
    signal?.addEventListener('abort',abort,{once:true});
    pump();
  });
}
