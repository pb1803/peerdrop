import http from 'node:http';
import { randomInt, randomUUID, createHmac } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';
import {createGroupSignaling} from './group-signaling.js';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_TTL = 30 * 60 * 1000;
const MAX_MESSAGE = 32 * 1024;
const MAX_CONNECTIONS = 1500;
const MAX_NEW_CONNECTIONS_PER_MINUTE = 45;
const MAX_ROOM_ATTEMPTS_PER_MINUTE = 35;
const MAX_SDP_BYTES = 24000;
const MAX_ICE_BYTES = 3000;
const SECURE_HEADERS = { 'Cross-Origin-Opener-Policy':'same-origin', 'X-DNS-Prefetch-Control':'off' };
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../dist');
const contentTypes = { '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon',
  '.woff2':'font/woff2','.webmanifest':'application/manifest+json' };
const roomCode = () => Array.from({ length: 6 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
export const safeCode = value => typeof value === 'string' && /^[A-HJ-NP-Z2-9]{6}$/.test(value);
export const allowedOrigin = (request, publicOrigin = '') => {
  const origin = request.headers.origin;
  if (!origin) return false;
  try {
    const url = new URL(origin);
    return (url.host === request.headers.host && ['http:','https:'].includes(url.protocol)) ||
      !!(publicOrigin && origin === publicOrigin);
  } catch { return false; }
};
export function iceConfiguration(now = Date.now(), env = process.env) {
  const servers = [{ urls: 'stun:stun.l.google.com:19302' }];
  const urls = (env.TURN_URLS || '').split(',').map(s => s.trim()).filter(Boolean);
  // Coturn TURN REST API ephemeral credentials: username is expiration:identifier.
  if (urls.length && env.TURN_SHARED_SECRET) {
    const expires = Math.floor(now / 1000) + 3600;
    const username = expires + ':' + randomUUID().slice(0, 12);
    const credential = createHmac('sha1', env.TURN_SHARED_SECRET).update(username).digest('base64');
    servers.push({ urls, username, credential });
  }
  return { iceServers: servers, turnConfigured: servers.length > 1, expiresInSeconds: 3600 };
}
const send = (ws, body) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(body)); };
export function createApp({ port = 3001, publicOrigin = process.env.PUBLIC_ORIGIN || '', serveStatic = true } = {}) {
  const rooms = new Map();
  const ipCounters = new Map();
  let redis=null,redisReady=false;
  const redisKeySecret=process.env.REDIS_KEY_SECRET||randomUUID();
  const groupSignaling=createGroupSignaling({publish:async(code,peers,ttl)=>{
    if(!redisReady||!redis||!code)return;
    // Keep short invite codes out of Redis key names; Redis holds opaque presence IDs only.
    const key='peerdrop:group:'+createHmac('sha256',redisKeySecret).update(code).digest('hex').slice(0,24);
    if(peers===0) await redis.del(key);
    else await redis.set(key,JSON.stringify({peers,instance:process.env.RENDER_INSTANCE_ID||'local'}),{EX:Math.min(1800,Math.max(1,ttl))});
  }});
  const counters = { connections:0, rejectedConnections:0, rejectedSignals:0, roomsCreated:0, roomsJoined:0, roomMisses:0 };
  function ipLimit(ip, category, maximum, now=Date.now()) {
    // The remote address is provided by the actual TCP connection; never trust client X-Forwarded-For.
    const key = ip + ':' + category;
    const state = ipCounters.get(key);
    if (!state || now - state.since >= 60_000) { ipCounters.set(key,{since:now,count:1}); return true; }
    state.count++;
    return state.count <= maximum;
  }
  function log(event, properties={}) {
    // Never log IPs, session codes, peer IDs, SDP, ICE candidates, or file metadata.
    if (process.env.NODE_ENV === 'test') return;
    console.log(JSON.stringify({at:new Date().toISOString(),service:'peerdrop',event,...properties}));
  }
  const server = http.createServer(async (req, res) => {
    const pathname = new URL(req.url || '/', 'http://localhost').pathname;
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    for(const [key,value] of Object.entries(SECURE_HEADERS)) res.setHeader(key,value);
    if (pathname === '/ready') { res.setHeader('Cache-Control','no-store'); res.setHeader('Content-Type','application/json'); res.end(JSON.stringify({ready:true,protocolVersion:2,turnConfigured:iceConfiguration().turnConfigured,redisConfigured:!!process.env.REDIS_URL,redisConnected:redisReady,groupMaxPeers:5})); return; }
    if (pathname === '/health') {
      res.setHeader('Content-Type','application/json');
      res.setHeader('Cache-Control','no-store');
      res.end(JSON.stringify({ status:'ok', activeRooms:rooms.size, activeGroups:groupSignaling.groups.size, peers:wss.clients.size, uptimeSeconds:Math.floor(process.uptime()), counters }));
      return;
    }
    if (pathname === '/api/ice-config') {
      if (req.method !== 'GET') { res.writeHead(405); res.end(); return; }
      if (!allowedOrigin(req, publicOrigin) && req.headers.origin) {
        res.writeHead(403); res.end(); return;
      }
      res.setHeader('Content-Type','application/json');
      res.setHeader('Cache-Control','no-store');
      res.end(JSON.stringify(iceConfiguration()));
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405); res.end(); return; }
    if (!serveStatic) { res.writeHead(404); res.end(); return; }
    let resource = pathname;
    if (resource === '/' || !path.extname(resource)) resource = '/index.html';
    let decoded;
    try { decoded = decodeURIComponent(resource); } catch { res.writeHead(400); res.end(); return; }
    const absolute = path.resolve(ROOT, '.' + decoded);
    if (!absolute.startsWith(ROOT + path.sep)) { res.writeHead(403); res.end(); return; }
    try {
      const info = await stat(absolute);
      if (!info.isFile()) throw Error('Not a file');
      const buffer = await readFile(absolute);
      res.setHeader('Content-Type', contentTypes[path.extname(absolute)] || 'application/octet-stream');
      res.setHeader('Cache-Control', resource === '/index.html' ? 'no-cache' : 'public, max-age=3600');
      res.writeHead(200); res.end(req.method === 'HEAD' ? undefined : buffer);
    } catch { res.writeHead(404); res.end('Not found'); }
  });
  const wss = new WebSocketServer({ noServer:true, maxPayload:MAX_MESSAGE, perMessageDeflate:false });
  function leave(ws) {
    const code = ws.room; ws.room = null;
    if (!code) return;
    const room = rooms.get(code); if (!room) return;
    room.peers.delete(ws);
    for (const other of room.peers) send(other, { type:'peer-left' });
    if (!room.peers.size) rooms.delete(code);
  }
  server.on('upgrade', (req, socket, head) => {
    const pathname = new URL(req.url || '/', 'http://localhost').pathname;
    const remoteIp = req.socket.remoteAddress || 'unknown';
    if (pathname !== '/ws' || !allowedOrigin(req, publicOrigin) || wss.clients.size >= MAX_CONNECTIONS || !ipLimit(remoteIp,'connections',MAX_NEW_CONNECTIONS_PER_MINUTE)) {
      counters.rejectedConnections++;
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n'); socket.destroy(); return;
    }
    wss.handleUpgrade(req, socket, head, ws => { ws.remoteIp = remoteIp; wss.emit('connection', ws); });
  });
  wss.on('connection', ws => {
    counters.connections++;
    ws.id = randomUUID(); ws.room = null; ws.messages = 0; ws.joins = 0; ws.windowStart = Date.now(); ws.alive = true;
    ws.on('pong', () => { ws.alive = true; });
    send(ws, { type:'hello', id:ws.id, protocolVersion:2 });
    ws.on('message', (raw, binary) => {
      if (binary) return;
      const now = Date.now();
      if (now - ws.windowStart > 60000) { ws.windowStart = now; ws.messages = 0; ws.joins = 0; }
      if (++ws.messages > 240) { counters.rejectedSignals++; ws.close(1008, 'Message rate exceeded'); return; }
      let msg; try { msg = JSON.parse(raw.toString()); } catch { send(ws,{type:'error',message:'Malformed signal'}); return; }
      if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;
      if(msg.type.startsWith('group-')) {
        if(['group-create','group-join'].includes(msg.type) && (++ws.joins>12 || !ipLimit(ws.remoteIp,'rooms',MAX_ROOM_ATTEMPTS_PER_MINUTE))) {
          counters.rejectedSignals++;send(ws,{type:'group-error',message:'Room request limit reached'});return;
        }
        groupSignaling.handle(ws,msg);return;
      }
      if (msg.type === 'create') {
        if (++ws.joins > 12 || !ipLimit(ws.remoteIp,'rooms',MAX_ROOM_ATTEMPTS_PER_MINUTE)) { counters.rejectedSignals++; send(ws,{type:'error',message:'Room request limit reached'}); return; }
        leave(ws);
        let code; do { code = roomCode(); } while (rooms.has(code));
        rooms.set(code,{ created:now, peers:new Set([ws]) }); ws.room = code;
        counters.roomsCreated++; send(ws,{type:'created',code}); return;
      }
      if (msg.type === 'join') {
        if (++ws.joins > 12 || !ipLimit(ws.remoteIp,'rooms',MAX_ROOM_ATTEMPTS_PER_MINUTE)) { counters.rejectedSignals++; send(ws,{type:'error',message:'Too many room attempts. Try again in a minute.'}); return; }
        if (!safeCode(msg.code)) { send(ws,{type:'error',message:'Invalid room code'}); return; }
        const room = rooms.get(msg.code);
        if (!room || now - room.created > ROOM_TTL) { counters.roomMisses++; send(ws,{type:'error',message:'Room not found or expired'}); return; }
        if (room.peers.size >= 2 && !room.peers.has(ws)) { send(ws,{type:'error',message:'Room is full'}); return; }
        if (ws.room === msg.code) return;
        leave(ws); room.peers.add(ws); ws.room = msg.code;
        counters.roomsJoined++; send(ws,{type:'joined',code:msg.code});
        for (const other of room.peers) if (other !== ws) {
          send(other,{type:'peer-ready',initiator:true});
          send(ws,{type:'peer-ready',initiator:false});
        }
        return;
      }
      if (msg.type === 'leave') { leave(ws); send(ws,{type:'left'}); return; }
      if (['offer','answer','ice'].includes(msg.type)) {
        const room = rooms.get(ws.room); if (!room || room.peers.size !== 2) return;
        const data = msg.data;
        if (!data || typeof data !== 'object') return;
        if (msg.type === 'ice' && (typeof data.candidate !== 'string' || data.candidate.length > MAX_ICE_BYTES || !Number.isInteger(data.sdpMLineIndex) && data.sdpMLineIndex != null)) { counters.rejectedSignals++; return; }
        if ((msg.type === 'offer' || msg.type === 'answer') && (typeof data.sdp !== 'string' || data.sdp.length > MAX_SDP_BYTES || data.type !== msg.type)) { counters.rejectedSignals++; return; }
        const peers=[...room.peers];
        // Enforce the initiator/answerer roles established on join.
        if (msg.type === 'offer' && ws !== peers[0]) { counters.rejectedSignals++; return; }
        if (msg.type === 'answer' && ws !== peers[1]) { counters.rejectedSignals++; return; }
        for (const peer of room.peers) if (peer !== ws) send(peer,{type:msg.type,data});
      }
    });
    ws.on('close',() => {leave(ws);groupSignaling.leave(ws)});
    ws.on('error',() => {leave(ws);groupSignaling.leave(ws)});
  });
  const heartbeat = setInterval(() => {
    const now = Date.now();
    for (const [code, room] of rooms) if (now - room.created > ROOM_TTL) {
      for (const peer of room.peers) { peer.room = null; send(peer,{type:'error',message:'Room expired. Create a new room.'}); send(peer,{type:'peer-left'}); }
      rooms.delete(code);
    }
    groupSignaling.expire();
    for (const [key,value] of ipCounters) if(now-value.since > 120000) ipCounters.delete(key);
    for (const ws of wss.clients) {
      if (!ws.alive) { ws.terminate(); continue; }
      ws.alive = false; ws.ping();
    }
  }, 30000);
  heartbeat.unref();
  return {
    server, rooms,
    start: async () => {
      if(process.env.REDIS_URL) {
        try {
          const {createClient}=await import('redis');
          redis=createClient({url:process.env.REDIS_URL,socket:{connectTimeout:4000,reconnectStrategy:retries=>retries<3?Math.min(200*retries,1000):false}});
          redis.on('error',()=>{redisReady=false});
          redis.on('ready',()=>{redisReady=true});
          await redis.connect();redisReady=true;
        } catch(error) {redisReady=false;console.warn('Optional Redis unavailable: using local group presence');}
      }
      return new Promise(resolve => server.listen(port,'0.0.0.0',() => resolve(server.address())));
    },
    close: () => new Promise(resolve => {
      clearInterval(heartbeat); for (const ws of wss.clients) ws.terminate();
      wss.close(() => server.close(()=>{if(redis?.isOpen)redis.quit().catch(()=>{}).finally(resolve);else resolve()}));
    })
  };
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const app = createApp({ port:Number(process.env.PORT) || 3001 });
  app.start().then(address => console.log('PeerDrop listening on ' + address.port));
}
