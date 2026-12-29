import test from 'node:test';
import assert from 'node:assert/strict';
import { Blob } from 'node:buffer';
import { webcrypto } from 'node:crypto';
import { createTransferManager, BLOCK_SIZE } from '../src/transfer-v2.js';

globalThis.crypto ??= webcrypto;
globalThis.performance ??= { now: () => Date.now() };

class MockDataChannel extends EventTarget {
  readyState = 'open';
  bufferedAmount = 0;
  peer = null;
  onmessage = null;
  onopen = null;
  onclose = null;
  send(payload) {
    if (this.readyState !== 'open') throw Error('Channel closed');
    const copy = typeof payload === 'string' ? payload :
      payload.buffer.slice(payload.byteOffset, payload.byteOffset + payload.byteLength);
    queueMicrotask(() => {
      if (this.peer?.readyState === 'open') this.peer.onmessage?.({ data: copy });
    });
  }
  close() {
    this.readyState = 'closed';
    this.dispatchEvent(new Event('close'));
    this.onclose?.();
  }
}
const pair = () => {
  const a = new MockDataChannel(), b = new MockDataChannel();
  a.peer = b; b.peer = a; return [a, b];
};
function waitUntil(predicate, timeoutMs = 8000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const timer = setInterval(() => {
      if (predicate()) { clearInterval(timer); resolve(); }
      else if (Date.now() - start > timeoutMs) { clearInterval(timer); reject(new Error('Timed out waiting for transfer')); }
    }, 10);
    // Keep the event loop alive while assertions await transfer completion.
  });
}
const makeFile = (size, name='test.dat') =>
  Object.assign(new Blob([new Uint8Array(size).map((_,i) => i % 251)]), {name});

test('file stream crosses a mocked ordered data channel with all verified bytes', async () => {
  const complete = [];
  const received = [];
  let offerCount = 0;
  const receiver = createTransferManager(evt => {
    if (evt.kind === 'incoming') {
      offerCount++;
      receiver.accept({
        write: async buffer => received.push(new Uint8Array(buffer)),
        close: async () => {}, abort: async () => {}
      });
    }
    if (evt.kind === 'complete') complete.push('receiver');
    if (evt.kind === 'error' || evt.kind === 'cancelled') throw new Error(evt.message);
  });
  const sender = createTransferManager(evt => {
    if (evt.kind === 'complete') complete.push('sender');
    if (evt.kind === 'error' || evt.kind === 'cancelled' || evt.kind === 'interrupted') throw new Error(evt.message);
  });
  const [a,b] = pair();
  sender.attach(a); receiver.attach(b);
  const data = makeFile(BLOCK_SIZE * 2 + 33);
  sender.enqueue([data]);
  await waitUntil(() => complete.length === 2);
  const bytes = new Uint8Array(data.size);
  let offset = 0;
  for(const chunk of received) { bytes.set(chunk, offset); offset+=chunk.byteLength; }
  assert.equal(offerCount,1);
  assert.equal(offset,data.size);
  assert.deepEqual(bytes, new Uint8Array(await data.arrayBuffer()));
  sender.disconnect();receiver.disconnect();
});

test('zero-byte transfers and consecutive queued transfers finish correctly', async () => {
  const completed = {sender:0,receiver:0};
  const writes = [];
  const sender = createTransferManager(evt => {
    if(evt.kind==='complete') completed.sender++;
    if(['error','cancelled','interrupted'].includes(evt.kind)) throw Error(evt.message);
  });
  const receiver = createTransferManager(evt => {
    if(evt.kind==='incoming') receiver.accept({write:async x=>writes.push(x),close:async()=>{},abort:async()=>{}});
    if(evt.kind==='complete') completed.receiver++;
    if(['error','cancelled','interrupted'].includes(evt.kind)) throw Error(evt.message);
  });
  const [a,b]=pair();sender.attach(a);receiver.attach(b);
  sender.enqueue([makeFile(0,'empty.txt'),makeFile(53,'small.txt'),makeFile(400000,'medium.bin')]);
  await waitUntil(()=>completed.sender===3 && completed.receiver===3);
  assert.equal(writes.reduce((x,b)=>x+b.byteLength,0),400053);
  sender.disconnect();receiver.disconnect();
});

test('receiver rejects invalid block metadata and aborts the destination writer', async () => {
  const [a,b]=pair();
  let aborted=false, reason='';
  const receiver=createTransferManager(evt=>{
    if(evt.kind==='incoming') receiver.accept({
      write:async()=>{},close:async()=>{},abort:async()=>{aborted=true;}
    });
    if(evt.kind==='cancelled') reason=evt.message;
  });
  receiver.attach(b);
  const id='8ae78215-60c5-45f3-ab45-9a804cef2d4b';
  a.send(JSON.stringify({v:2,type:'file-offer',id,name:'bad.bin',size:4}));
  await waitUntil(()=>receiver.getState().active !== null);
  a.send(JSON.stringify({v:2,type:'block',id,index:0,length:BLOCK_SIZE+1,hash:'f'.repeat(64)}));
  await waitUntil(()=>aborted);
  assert.match(reason,/invalid block metadata/i);
  receiver.disconnect();
});

test('interrupted session resumes the original verified offset after DataChannel replacement',async()=>{
  const data=makeFile(BLOCK_SIZE*3+17,'resume.bin');
  const complete=[];
  const captured=[];
  let reconnects=0;
  let sender,receiver;
  sender=createTransferManager(event=>{
    if(event.kind==='progress' && event.offset>=BLOCK_SIZE && reconnects===0){
      reconnects++;
      sender.suspend();receiver.suspend();
      // New ICE channel after a transient disconnect, same browser tabs.
      queueMicrotask(()=>{
        const [c,d]=pair();receiver.attach(d);sender.attach(c);
      });
    }
    if(event.kind==='complete')complete.push('sender');
    if(event.kind==='cancelled'||event.kind==='error')throw Error(event.message);
  });
  receiver=createTransferManager(event=>{
    if(event.kind==='incoming')receiver.accept({
      write:async x=>captured.push(new Uint8Array(x)),close:async()=>{},abort:async()=>{}
    });
    if(event.kind==='complete')complete.push('receiver');
    if(event.kind==='cancelled'||event.kind==='error')throw Error(event.message);
  });
  const [a,b]=pair();
  receiver.attach(b);sender.attach(a);
  sender.enqueue([data]);
  await waitUntil(()=>complete.length===2,12000);
  assert.equal(reconnects,1);
  let offset=0;const result=new Uint8Array(data.size);
  for(const chunk of captured){result.set(chunk,offset);offset+=chunk.byteLength;}
  assert.equal(offset,data.size,'reconnection must not duplicate acknowledged blocks');
  assert.deepEqual(result,new Uint8Array(await data.arrayBuffer()));
  sender.disconnect();receiver.disconnect();
});
