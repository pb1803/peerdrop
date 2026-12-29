// Window scheduler: application-level pipeline over reliable ordered WebRTC/SCTP.
// SCTP handles packet loss/retransmission. This controls verified application blocks.
export const MIN_WINDOW=1, MAX_WINDOW=8;
export const clampWindow=n=>Math.max(MIN_WINDOW,Math.min(MAX_WINDOW,Math.floor(n)||1));
export function nextWindow({window=1, rttMs=100, bufferedBytes=0, ackLatencyMs=0}={}) {
  const w=clampWindow(window);
  // Additive increase, multiplicative decrease. Never claim this is TCP congestion control.
  if(bufferedBytes>1024*1024 || ackLatencyMs>Math.max(800,3*rttMs)) return Math.max(1,Math.floor(w/2));
  if(bufferedBytes<256*1024 && ackLatencyMs<Math.max(400,2*rttMs)) return Math.min(MAX_WINDOW,w+1);
  return w;
}
export function validateAck(offset,lastAck,size,blockSize){
  return Number.isSafeInteger(offset)&&offset>lastAck&&offset<=size&&
    (offset%blockSize===0||offset===size);
}
export function confirmedPrefix(acks,start,size,blockSize){
  let pos=start;
  while(acks.has(pos)) {
    const end=Math.min(pos+blockSize,size);
    acks.delete(pos);pos=end;
  }
  return pos;
}
