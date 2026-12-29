import test from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { createApp } from '../server/index.js';

test('health and readiness do not expose room credentials or file names',async()=>{
 const app=createApp({port:0,serveStatic:false});
 const {port}=await app.start();
 try {
  const h=await fetch('http://127.0.0.1:'+port+'/health');
  assert.equal(h.status,200);
  const info=await h.json();
  assert.equal(info.status,'ok');
  assert.equal(info.activeRooms,0);
  assert.ok(Number.isInteger(info.counters.connections));
  assert.ok(!('rooms' in info));
  assert.equal(h.headers.get('x-content-type-options'),'nosniff');
  const r=await fetch('http://127.0.0.1:'+port+'/ready');
  assert.equal((await r.json()).protocolVersion,2);
  const ice=await fetch('http://127.0.0.1:'+port+'/api/ice-config',{headers:{Origin:'https://evil.invalid'}});
  assert.equal(ice.status,403);
 } finally {await app.close();}
});
test('cross-origin websocket upgrade rejected; legitimate room attempts are throttled',async()=>{
 const app=createApp({port:0,serveStatic:false});
 const {port}=await app.start();
 const endpoint='ws://127.0.0.1:'+port+'/ws',origin='http://127.0.0.1:'+port;
 const clients=[];
 const connect=()=>new Promise((resolve,reject)=>{
  const ws=new WebSocket(endpoint,{headers:{Origin:origin}});
  ws.once('open',()=>resolve(ws));ws.once('error',reject);clients.push(ws);
 });
 try {
  await assert.rejects(new Promise((resolve,reject)=>{
   const bad=new WebSocket(endpoint,{headers:{Origin:'https://untrusted.invalid'}});
   bad.once('open',()=>{bad.close();resolve();});bad.once('error',reject);
  }),/403/);
  const a=await connect(), b=await connect();
  // Attempt across multiple connections; server denies excessive room creation.
  for(let i=0;i<20;i++)a.send(JSON.stringify({type:'create'}));
  for(let i=0;i<20;i++)b.send(JSON.stringify({type:'create'}));
  let counts={};
  for(let i=0;i<60;i++){
   const response=await fetch('http://127.0.0.1:'+port+'/health');
   counts=(await response.json()).counters;
   if(counts.rejectedSignals>0) break;
   await new Promise(resolve=>setTimeout(resolve,10));
  }
  assert.ok(counts.rejectedSignals>0,'Rate limit should reject repeated room creation');
 } finally {
   for(const ws of clients) ws.terminate();
   await app.close();
 }
});
