import http from 'node:http';
import { randomInt, randomUUID } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';

const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const roomTTL = 30 * 60 * 1000;
const maxMessage = 32 * 1024;
const here = path.dirname(fileURLToPath(import.meta.url));
const dist = path.resolve(here,'../dist');
const contentTypes = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon','.woff2':'font/woff2'};
const randomCode = () => Array.from({length:6},()=>alphabet[randomInt(alphabet.length)]).join('');
export const safeCode = v => typeof v==='string' && /^[A-HJ-NP-Z2-9]{6}$/.test(v);
const send = (ws, body) => { if(ws.readyState===WebSocket.OPEN) ws.send(JSON.stringify(body)); };
function isAllowedOrigin(req, publicOrigin) {
  const origin=req.headers.origin;
  if(!origin) return false;
  try {
    const u=new URL(origin), h=new URL('http://'+req.headers.host);
    return (u.host===h.host && ['http:','https:'].includes(u.protocol)) || (publicOrigin && origin===publicOrigin);
  } catch{return false;}
}
export function createApp({port=3001,publicOrigin=process.env.PUBLIC_ORIGIN||'',serveStatic=true}={}) {
  const rooms = new Map();
  const server=http.createServer(async(req,res)=>{
    const url=new URL(req.url||'/', 'http://localhost');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Frame-Options','DENY');
    if(url.pathname==='/health'){
      res.setHeader('Content-Type','application/json');
      res.end(JSON.stringify({status:'ok',rooms:rooms.size}));
      return;
    }
    if(req.method!=='GET' && req.method!=='HEAD'){res.writeHead(405);res.end();return;}
    if(!serveStatic){res.writeHead(404);res.end();return;}
    let resource=url.pathname;
    if(resource==='/' || !path.extname(resource)) resource='/index.html';
    const abs=path.resolve(dist,'.'+decodeURIComponent(resource));
    if(abs!==dist && !abs.startsWith(dist+path.sep)){res.writeHead(403);res.end();return;}
    try{
      const st=await stat(abs); if(!st.isFile())throw Error('not a file');
      const bytes=await readFile(abs);
      res.setHeader('Content-Type',contentTypes[path.extname(abs)]||'application/octet-stream');
      res.setHeader('Cache-Control',resource==='/index.html'?'no-cache':'public, max-age=3600');
      res.writeHead(200); res.end(req.method==='HEAD'?undefined:bytes);
    }catch{res.writeHead(404);res.end('Not found');}
  });
  const wss=new WebSocketServer({noServer:true,maxPayload:maxMessage,perMessageDeflate:false});
  function leave(ws){
    const code=ws.room; ws.room=null;
    if(!code)return;
    const room=rooms.get(code); if(!room)return;
    room.peers.delete(ws);
    for(const other of room.peers)send(other,{type:'peer-left'});
    if(!room.peers.size)rooms.delete(code);
  }
  server.on('upgrade',(req,socket,head)=>{
    const url=new URL(req.url||'/', 'http://localhost');
    if(url.pathname!=='/ws'||!isAllowedOrigin(req,publicOrigin)){socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');socket.destroy();return;}
    wss.handleUpgrade(req,socket,head,ws=>wss.emit('connection',ws));
  });
  wss.on('connection',ws=>{
    ws.id=randomUUID();ws.room=null;ws.messageCount=0;ws.windowStart=Date.now();ws.alive=true;
    ws.on('pong',()=>ws.alive=true);
    send(ws,{type:'hello',id:ws.id});
    ws.on('message',(raw,isBinary)=>{
      if(isBinary)return;
      const now=Date.now();
      if(now-ws.windowStart>10000){ws.windowStart=now;ws.messageCount=0;}
      if(++ws.messageCount>100){ws.close(1008,'Rate limit exceeded');return;}
      let m;try{m=JSON.parse(raw.toString());}catch{send(ws,{type:'error',message:'Invalid message'});return;}
      if(!m||typeof m!=='object')return;
      if(m.type==='create'){
        leave(ws);let code;do{code=randomCode();}while(rooms.has(code));
        rooms.set(code,{created:now,peers:new Set([ws])});ws.room=code;
        send(ws,{type:'created',code});return;
      }
      if(m.type==='join'){
        if(!safeCode(m.code)){send(ws,{type:'error',message:'Invalid room code'});return;}
        const room=rooms.get(m.code);
        if(!room || now-room.created>roomTTL){send(ws,{type:'error',message:'Room not found or expired'});return;}
        if(room.peers.size>=2&&!room.peers.has(ws)){send(ws,{type:'error',message:'Room is full'});return;}
        if(ws.room===m.code)return;
        leave(ws);room.peers.add(ws);ws.room=m.code;
        send(ws,{type:'joined',code:m.code});
        for(const peer of room.peers)if(peer!==ws){send(peer,{type:'peer-ready',initiator:true});send(ws,{type:'peer-ready',initiator:false});}
        return;
      }
      if(m.type==='leave'){leave(ws);send(ws,{type:'left'});return;}
      if(['offer','answer','ice'].includes(m.type)){
        const room=rooms.get(ws.room);if(!room||room.peers.size!==2)return;
        const data=m.data;
        if(!data||typeof data!=='object')return;
        if(m.type==='ice' && typeof data.candidate!=='string')return;
        if((m.type==='offer'||m.type==='answer') && typeof data.sdp!=='string')return;
        for(const peer of room.peers)if(peer!==ws)send(peer,{type:m.type,data});
      }
    });
    ws.on('close',()=>leave(ws));ws.on('error',()=>leave(ws));
  });
  const interval=setInterval(()=>{
    const now=Date.now();
    for(const [code,room] of rooms)if(now-room.created>roomTTL){
      for(const ws of room.peers){ws.room=null;send(ws,{type:'error',message:'Room expired. Create a new room.'});send(ws,{type:'peer-left'});}
      rooms.delete(code);
    }
    for(const ws of wss.clients){if(!ws.alive){ws.terminate();continue;}ws.alive=false;ws.ping();}
  },30000);
  interval.unref();
  return {server,rooms,start:()=>new Promise(resolve=>server.listen(port,'0.0.0.0',()=>resolve(server.address()))),close:()=>new Promise(resolve=>{clearInterval(interval);for(const ws of wss.clients)ws.terminate();wss.close(()=>server.close(resolve));})};
}
if(process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const app=createApp({port:Number(process.env.PORT)||3001});
  app.start().then(addr=>console.log('PeerDrop listening on '+addr.port));
}
