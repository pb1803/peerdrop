// Isolated group signaling. Legacy two-person rooms remain untouched.
// WebSocket connections are local to one Node instance; Redis mirrors only ephemeral
// group presence for observability, NOT cross-instance RTC signaling.
import {randomInt,randomUUID} from 'node:crypto';
import {WebSocket} from 'ws';
const ALPHABET='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const code=()=>Array.from({length:6},()=>ALPHABET[randomInt(ALPHABET.length)]).join('');
export const GROUP_MAX_PEERS=5;
export const GROUP_TTL_MS=30*60*1000;
export const safeGroupCode=x=>typeof x==='string'&&/^[A-HJ-NP-Z2-9]{6}$/.test(x);
const send=(ws,obj)=>{if(ws.readyState===WebSocket.OPEN) ws.send(JSON.stringify(obj))};
export function createGroupSignaling({publish=()=>{},now=()=>Date.now()}={}){
 const groups=new Map();
 const membership=new WeakMap();
 const notify=(room)=>Promise.resolve(publish(room?.code||'',room?room.peers.size:0,room?Math.max(1,Math.ceil((room.created+GROUP_TTL_MS-now())/1000)):0)).catch(()=>{});
 function leave(ws) {
  const room=membership.get(ws);if(!room)return;
  membership.delete(ws);room.peers.delete(ws.groupPeerId); const id=ws.groupPeerId;ws.groupPeerId=null;
  for(const peer of room.peers.values())send(peer,{type:'group-peer-left',peerId:id});
  if(room.peers.size===0)groups.delete(room.code);
  notify(room);
 }
 function handle(ws,msg){
  if(msg.type==='group-create'){
   leave(ws);
   let id;do{id=code()}while(groups.has(id));
   const room={code:id,created:now(),peers:new Map()};
   groups.set(id,room);ws.groupPeerId=randomUUID();
   room.peers.set(ws.groupPeerId,ws);membership.set(ws,room);
   send(ws,{type:'group-created',code:id,peerId:ws.groupPeerId,peers:[]});notify(room);return true;
  }
  if(msg.type==='group-join'){
   if(!safeGroupCode(msg.code)){send(ws,{type:'group-error',message:'Invalid group code'});return true;}
   const room=groups.get(msg.code);
   if(!room||now()-room.created>GROUP_TTL_MS){send(ws,{type:'group-error',message:'Group expired or not found'});return true;}
   if(membership.get(ws)===room) {send(ws,{type:'group-joined',code:room.code,peerId:ws.groupPeerId,peers:[...room.peers.keys()].filter(x=>x!==ws.groupPeerId)});return true;}
   if(room.peers.size>=GROUP_MAX_PEERS){send(ws,{type:'group-error',message:'Group is full (5 devices maximum)'});return true;}
   leave(ws);
   const peers=[...room.peers.keys()];
   ws.groupPeerId=randomUUID();room.peers.set(ws.groupPeerId,ws);membership.set(ws,room);
   send(ws,{type:'group-joined',code:room.code,peerId:ws.groupPeerId,peers});
   for(const other of room.peers.values()) if(other!==ws)send(other,{type:'group-peer-joined',peerId:ws.groupPeerId});
   notify(room);return true;
  }
  if(msg.type==='group-leave'){leave(ws);send(ws,{type:'group-left'});return true;}
  if(msg.type==='group-signal'){
   const room=membership.get(ws),recipient=room?.peers.get(msg.to);
   if(!recipient||typeof msg.to!=='string'||!msg.data||typeof msg.data!=='object')return true;
   const d=msg.data;
   if(!['offer','answer','ice'].includes(d.type))return true;
   if(d.type==='ice'){
    if(typeof d.candidate!=='string'||d.candidate.length>3000)return true;
   }else if(typeof d.sdp!=='string'||d.sdp.length>24000)return true;
   send(recipient,{type:'group-signal',from:ws.groupPeerId,data:d});
   return true;
  }
  return false;
 }
 function expire(){
  for(const [id,room] of groups)if(now()-room.created>GROUP_TTL_MS){
   for(const peer of room.peers.values()){membership.delete(peer);peer.groupPeerId=null;send(peer,{type:'group-error',message:'Group expired'});}
   groups.delete(id);notify(room);
  }
 }
 return {groups,handle,leave,expire};
}
