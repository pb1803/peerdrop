/* Deterministic in-process transfer-protocol benchmark.
   This is NOT network throughput. Run physical-device benchmarks separately. */
import { performance } from 'node:perf_hooks';
import { randomBytes, webcrypto } from 'node:crypto';
import { Blob } from 'node:buffer';
import { createTransferManager } from '../src/transfer-v2.js';
globalThis.crypto ??= webcrypto;
class LoopbackChannel extends EventTarget {
  readyState='open';bufferedAmount=0;peer=null;onmessage=null;onclose=null;
  send(message) {
    if(this.readyState!=='open')throw Error('Closed channel');
    const value=typeof message==='string'?message:message.buffer.slice(message.byteOffset,message.byteOffset+message.byteLength);
    queueMicrotask(()=>{if(this.peer.readyState==='open')this.peer.onmessage?.({data:value});});
  }
}
const size=Math.max(1,Math.min(64,Number(process.argv[2]||8)))*1024*1024;
const file=Object.assign(new Blob([randomBytes(size)]),{name:'benchmark.bin'});
const a=new LoopbackChannel(),b=new LoopbackChannel();a.peer=b;b.peer=a;
let started=0,received=0,completed=0;let timer;
const timeout=new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Timed out')),30000)});
const result=new Promise((resolve,reject)=>{
 const writer={write:async buffer=>{received+=buffer.byteLength;},close:async()=>{},abort:async()=>{}};
 const receiver=createTransferManager(event=>{
  if(event.kind==='incoming')receiver.accept(writer);
  if(event.kind==='complete')completed++;
  if(event.kind==='error'||event.kind==='cancelled')reject(Error(event.message));
  if(completed===2)resolve();
 });
 const sender=createTransferManager(event=>{
  if(event.kind==='complete')completed++;
  if(event.kind==='error'||event.kind==='cancelled'||event.kind==='interrupted')reject(Error(event.message));
  if(completed===2)resolve();
 });
 receiver.attach(b);sender.attach(a);started=performance.now();sender.enqueue([file]);
});
try {
 await Promise.race([result,timeout]);
 const elapsed=(performance.now()-started)/1000;
 if(received!==size)throw Error('Incorrect byte count');
 console.log(JSON.stringify({kind:'in-process-protocol-only',warning:'Not real network performance; no NAT/TURN/latency modeled',
  bytes:size,seconds:Number(elapsed.toFixed(3)),effectiveMiBps:Number((size/1024/1024/elapsed).toFixed(2)),
  complete:true},null,2));
} finally {clearTimeout(timer);}
