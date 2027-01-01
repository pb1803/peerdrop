import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {Blob} from 'node:buffer';
import {createGroupSignaling, GROUP_MAX_PEERS} from '../server/group-signaling.js';
import {createSwarmEngine,pickSource,validManifest,manifestForFile} from '../src/swarm-engine.js';
import {sha256} from '../src/swarm-cache.js';
globalThis.crypto ??= webcrypto;
globalThis.performance ??= {now:()=>Date.now()};
const tick=(predicate,ms=10000)=>new Promise((resolve,reject)=>{const start=Date.now();const t=setInterval(()=>{if(predicate()){clearInterval(t);resolve()}else if(Date.now()-start>ms){clearInterval(t);reject(Error('Timed out'))}},15)});

test('group signaling handles 5 peers, targeted offers, and capacity without affecting old rooms',()=>{
 const g=createGroupSignaling({publish:()=>{}});
 const client=()=>({readyState:1,messages:[],send(raw){this.messages.push(JSON.parse(raw))}});
 const a=client();g.handle(a,{type:'group-create'});
 const create=a.messages.find(m=>m.type==='group-created');assert.ok(create.code);
 const receivers=[];
 for(let i=0;i<4;i++){const c=client();g.handle(c,{type:'group-join',code:create.code});receivers.push(c)}
 assert.equal(g.groups.get(create.code).peers.size,GROUP_MAX_PEERS);
 const blocked=client();g.handle(blocked,{type:'group-join',code:create.code});
 assert.equal(blocked.messages.at(-1).type,'group-error');
 const recipient=receivers[0];const peerId=recipient.messages.find(m=>m.type==='group-joined').peerId;
 g.handle(a,{type:'group-signal',to:peerId,data:{type:'offer',sdp:'v=0\r\n'}});
 assert.equal(recipient.messages.at(-1).from,create.peerId);
 assert.equal(recipient.messages.at(-1).type,'group-signal');
 assert.equal(receivers[1].messages.at(-1).type,'group-peer-joined');
 g.leave(recipient);assert.equal(g.groups.get(create.code).peers.size,4);
});

class Channel {
 constructor(){this.readyState='open';this.bufferedAmount=0;this.onmessage=null;this.onopen=null;this.onclose=null;this.peer=null;this.sent=[]}
 send(data){
  this.sent.push(typeof data==='string'?JSON.parse(data):'binary');
  const payload=typeof data==='string'?data:data.slice().buffer;
  queueMicrotask(()=>{if(this.peer.readyState==='open')this.peer.onmessage?.({data:payload})});
 }
 close(){if(this.readyState==='closed')return;this.readyState='closed';this.onclose?.()}
}
function pair(){const a=new Channel(),b=new Channel();a.peer=b;b.peer=a;return [a,b]}
function cache(){
 const pieces=new Map(),files=new Map();
 return {
  cachePiece:async(hash,data)=>{assert.equal(await sha256(data),hash);pieces.set(hash,new Uint8Array(data))},
  loadPiece:async hash=>pieces.get(hash)||null,
  saveFileRecord:async(manifest,blob)=>files.set(manifest.id,{manifest,blob}),
  getFileRecord:async id=>files.get(id)||null,
  pruneCache:async()=>({pruned:0})
 };
}
test('chunk swarm exchanges a verified file among three peers and uses a second provider',async()=>{
 const received=[];
 const a=createSwarmEngine(e=>{if(e.type==='error')throw Error(e.message)},cache());
 const b=createSwarmEngine(e=>{if(e.type==='error')throw Error(e.message)},cache());
 const c=createSwarmEngine(e=>{if(e.type==='error')throw Error(e.message);if(e.type==='complete')received.push(e)},cache());
 const [ab,ba]=pair();a.attach('B',ab);b.attach('A',ba);
 const file=Object.assign(new Blob([new Uint8Array(65536*6+17).map((_,i)=>i%251)]),{name:'shared.bin'});
 const manifest=await a.seed(file);
 await tick(()=>b.state().completed);
 const [ac,ca]=pair(),[bc,cb]=pair();
 a.attach('C',ac);c.attach('A',ca);
 b.attach('C',bc);c.attach('B',cb);
 await tick(()=>c.state().completed);
 assert.equal(c.state().received,7);
 assert.equal(await sha256(new Uint8Array(await (await c.download()).arrayBuffer())),manifest.id);
 const fromB=cb.sent.filter(m=>m?.type==='want').length;
 assert.ok(fromB>0,'new recipient should request verified pieces from another receiving peer');
 a.dispose();b.dispose();c.dispose();
});
test('cache is content-addressed and manifest guards enforce file limits',async()=>{
 const file=Object.assign(new Blob(['same content']),{name:'same.txt'});
 const {manifest}=await manifestForFile(file);
 assert.equal(validManifest(manifest),true);
 assert.equal(manifest.id,await sha256(new TextEncoder().encode('same content')));
 assert.equal(validManifest({...manifest,hashes:['bad']}),false);
 assert.equal(pickSource(2,new Map([['a',new Set([2])],['b',new Set([2])]]),new Set(['a'])),'b');
});
