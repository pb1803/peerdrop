import test from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { createApp, safeCode } from '../server/index.js';
import { readableBytes, validOffer } from '../src/transfer.js';

test('room code and metadata validation',()=>{
 assert.equal(safeCode('ABCDEFG'),false);
 assert.equal(safeCode('ABC234'),true);
 assert.equal(safeCode('abc234'),false);
 assert.equal(readableBytes(1024),'1.0 KB');
 assert.equal(validOffer({id:'1234567890',name:'a',size:1,hash:'a'.repeat(64)}),true);
 assert.equal(validOffer({id:'1234567890',name:'a',size:101*1024*1024,hash:'a'.repeat(64)}),false);
});
test('create, join, relay, capacity and cleanup',async()=>{
 const app=createApp({port:0,serveStatic:false});const addr=await app.start();
 const clients=[];
 const connect=()=>new Promise((resolve,reject)=>{
  const ws=new WebSocket('ws://127.0.0.1:'+addr.port+'/ws',{headers:{Origin:'http://127.0.0.1:'+addr.port}});
  ws.once('open',()=>resolve(ws));ws.once('error',reject);clients.push(ws);
 });
 const next=(ws,type)=>new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>{ws.off('message',onMessage);reject(Error('Timed out: '+type));},3000);
  function onMessage(raw){const m=JSON.parse(raw);if(m.type!==type)return;clearTimeout(timer);ws.off('message',onMessage);resolve(m);}
  ws.on('message',onMessage);
 });
 try{
  const a=await connect(),b=await connect(),c=await connect();
  const created=next(a,'created');a.send(JSON.stringify({type:'create'}));const {code}=await created;
  assert.equal(safeCode(code),true);
  const joined=next(b,'joined'),ready=next(a,'peer-ready');
  b.send(JSON.stringify({type:'join',code}));await joined;await ready;
  const offer=next(b,'offer');a.send(JSON.stringify({type:'offer',data:{type:'offer',sdp:'test'}}));assert.equal((await offer).data.sdp,'test');
  const rejected=next(c,'error');c.send(JSON.stringify({type:'join',code}));assert.match((await rejected).message,/full/);
  const left=next(a,'peer-left');b.close();await left;
 }finally{for(const ws of clients)ws.terminate();await app.close();}
});
test('cross-origin websocket requests are rejected',async()=>{
 const app=createApp({port:0,serveStatic:false});const addr=await app.start();
 try{
  await assert.rejects(new Promise((resolve,reject)=>{
   const ws=new WebSocket('ws://127.0.0.1:'+addr.port+'/ws',{headers:{Origin:'https://attacker.example'}});
   ws.once('open',resolve);ws.once('error',reject);
  }),/403/);
 }finally{await app.close();}
});
