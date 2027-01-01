import React,{useEffect,useRef,useState} from 'react';
import {ArrowLeft,ArrowRight,Copy,Download,Files,Globe2,HardDrive,Network,Plus,RefreshCw,ShieldCheck,Smartphone,Users,Wifi} from 'lucide-react';
import {createSwarmEngine} from './swarm-engine.js';
import {listFileRecords,clearCache} from './swarm-cache.js';
import './group-share.css';
const formatSize=n=>n<1024?n+' B':n<1024*1024?(n/1024).toFixed(1)+' KiB':(n/1024/1024).toFixed(1)+' MiB';
const normalize=x=>typeof x==='string'?x.trim().toUpperCase():'';
const endpoint=()=>location.protocol==='https:'?'wss://'+location.host+'/ws':'ws://'+location.host+'/ws';

export default function GroupShare({onBack}){
 const [code,setCode]=useState('');
 const [invite,setInvite]=useState(new URLSearchParams(location.search).get('code')||'');
 const [online,setOnline]=useState(false);
 const [peers,setPeers]=useState(0);
 const [progress,setProgress]=useState(null);
 const [notice,setNotice]=useState('');
 const [records,setRecords]=useState([]);
 const [busy,setBusy]=useState(false);
 const [download,setDownload]=useState(null);
 const ws=useRef(null),pcs=useRef(new Map()),ice=useRef(new Map()),engine=useRef(null);
 const room=useRef('');
 if(!engine.current)engine.current=createSwarmEngine(e=>{
  if(e.type==='error'||e.type==='notice')setNotice(e.message);
  if(e.type==='peer-connected'||e.type==='peer-left')setPeers(engine.current.state().peers.length);
  if(e.type==='manifest'||e.type==='progress'||e.type==='complete')setProgress(engine.current.state());
  if(e.type==='complete'){setDownload({blob:e.blob,name:e.name});setNotice('All pieces verified. File ready to save.');}
 });
 const send=(m)=>{if(ws.current?.readyState===WebSocket.OPEN)ws.current.send(JSON.stringify(m))};
 const clearConnections=()=>{
  for(const pc of pcs.current.values())pc.close();
  pcs.current.clear();ice.current.clear();setPeers(0);
 };
 const rtc=async(peerId,initiator=false)=>{
  if(pcs.current.has(peerId))return pcs.current.get(peerId);
  let iceServers=[{urls:'stun:stun.l.google.com:19302'}];
  try{const r=await fetch('/api/ice-config');const cfg=await r.json();if(Array.isArray(cfg.iceServers)&&cfg.iceServers.length)iceServers=cfg.iceServers}catch{}
  if(pcs.current.has(peerId))return pcs.current.get(peerId);
  const pc=new RTCPeerConnection({iceServers});pcs.current.set(peerId,pc);
  pc.onicecandidate=e=>{if(e.candidate)send({type:'group-signal',to:peerId,data:{type:'ice',candidate:e.candidate.candidate,sdpMid:e.candidate.sdpMid,sdpMLineIndex:e.candidate.sdpMLineIndex}})};
  pc.ondatachannel=e=>engine.current.attach(peerId,e.channel);
  pc.onconnectionstatechange=()=>{
   if(pc.connectionState==='failed')setNotice('A peer connection failed. Check whether your networks require TURN.');
   if(pc.connectionState==='closed'){engine.current.detach(peerId);pcs.current.delete(peerId)}
  };
  if(initiator){
   const dc=pc.createDataChannel('peerdrop-swarm',{ordered:true});
   engine.current.attach(peerId,dc);
   const offer=await pc.createOffer();await pc.setLocalDescription(offer);
   send({type:'group-signal',to:peerId,data:{type:'offer',sdp:pc.localDescription.sdp}});
  }
  return pc;
 };
 const handle=async(m)=>{
  if(['group-created','group-joined'].includes(m.type)){
   room.current=m.code;setCode(m.code);setInvite(m.code);
   history.replaceState(null,'','/group?code='+m.code);
   setNotice('Room ready. Invite up to four other devices.');
   // Existing members initiate offers to this joiner; no glare.
  } else if(m.type==='group-peer-joined'){
   try{await rtc(m.peerId,true)}catch(e){setNotice(e.message)}
  } else if(m.type==='group-peer-left'){
   const pc=pcs.current.get(m.peerId);pc?.close();pcs.current.delete(m.peerId);
   engine.current.detach(m.peerId);setPeers(engine.current.state().peers.length);
  } else if(m.type==='group-signal'){
   const {from,data}=m;
   if(!data||!from)return;
   const pc=await rtc(from,false);
   if(data.type==='offer'){
    if(pc.signalingState!=='stable')return;
    await pc.setRemoteDescription({type:'offer',sdp:data.sdp});
    for(const candidate of ice.current.get(from)||[])await pc.addIceCandidate(candidate).catch(()=>{});
    ice.current.delete(from);
    await pc.setLocalDescription(await pc.createAnswer());
    send({type:'group-signal',to:from,data:{type:'answer',sdp:pc.localDescription.sdp}});
   } else if(data.type==='answer'){
    if(pc.signalingState==='have-local-offer')await pc.setRemoteDescription({type:'answer',sdp:data.sdp});
    for(const candidate of ice.current.get(from)||[])await pc.addIceCandidate(candidate).catch(()=>{});
    ice.current.delete(from);
   } else if(data.type==='ice'){
    const candidate={candidate:data.candidate,sdpMid:data.sdpMid,sdpMLineIndex:data.sdpMLineIndex};
    if(pc.remoteDescription)await pc.addIceCandidate(candidate).catch(()=>{});
    else ice.current.set(from,[...(ice.current.get(from)||[]),candidate]);
   }
  }else if(m.type==='group-error')setNotice(m.message);
 };
 const handler=useRef(handle);handler.current=handle;
 useEffect(()=>{
  const socket=new WebSocket(endpoint());ws.current=socket;
  socket.onopen=()=>{setOnline(true);
   const requested=normalize(new URLSearchParams(location.search).get('code'));
   if(/^[A-HJ-NP-Z2-9]{6}$/.test(requested))socket.send(JSON.stringify({type:'group-join',code:requested}));
  };
  socket.onmessage=e=>{try{Promise.resolve(handler.current(JSON.parse(e.data))).catch(err=>setNotice(err.message))}catch{}};
  socket.onclose=()=>{setOnline(false);setNotice('Signaling disconnected. Reload to reconnect.');clearConnections()};
  listFileRecords().then(setRecords).catch(()=>{});
  engine.current.purgeExpired().catch(()=>{});
  return ()=>{socket.close();clearConnections();engine.current.dispose()};
 },[]);
 const create=()=>send({type:'group-create'});
 const join=()=>{const requested=normalize(invite);if(!/^[A-HJ-NP-Z2-9]{6}$/.test(requested)){setNotice('Enter a valid six-character group code.');return}send({type:'group-join',code:requested})};
 const seed=async(file)=>{
  if(!file)return;
  setBusy(true);setDownload(null);
  try{
   const m=await engine.current.seed(file);
   setProgress(engine.current.state());
   setNotice('File available to group members. Each peer can redistribute verified pieces.');
   listFileRecords().then(setRecords).catch(()=>{});
  }catch(e){setNotice(e.message)}finally{setBusy(false)}
 };
 const purge=async()=>{
  if(!window.confirm('Delete all locally cached group file chunks and saved sources from this browser?'))return;
  try{await clearCache();setRecords([]);setNotice('Local chunk and source-file cache cleared. Current in-memory transfer is unaffected.');}
  catch(e){setNotice('Unable to clear the local cache: '+e.message)}
 };
 const restore=async(id)=>{setBusy(true);try{await engine.current.restore(id);setNotice('Resumed seeding previously stored file.')}catch(e){setNotice(e.message)}finally{setBusy(false)}};
 const save=async()=>{
  try{const blob=download?.blob||await engine.current.download();const name=download?.name||progress?.manifest?.name||'shared-file';
   const href=URL.createObjectURL(blob),a=document.createElement('a');a.href=href;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(href),60000);
  }catch(e){setNotice(e.message)}
 };
 const percentage=progress?.total?Math.round(progress.received/progress.total*100):0;
 return <div className="group-page">
  <div className="group-heading"><button className="group-back" onClick={onBack}><ArrowLeft size={17}/> Back to PeerDrop</button><span className="group-kicker"><Users size={16}/> DISTRIBUTED GROUP SHARING</span></div>
  <div className="group-hero"><div><h1>One file. <em>Many peers.</em></h1><p>Share with up to 4 other devices. Every browser can redistribute verified chunks—directly over encrypted WebRTC channels, without server file uploads.</p></div><div className="group-summary"><Network/><strong>5 devices</strong><small>Maximum per group</small></div></div>
  {!code?<div className="group-connect"><div className="group-pane"><h2>Start a swarm</h2><p>Create a temporary group and invite your devices.</p><button className="group-primary" disabled={!online} onClick={create}><Plus size={18}/> Create group</button></div><div className="group-pane"><h2>Join a swarm</h2><p>Enter the room code or open a shared invite link.</p><div className="group-input"><input aria-label="Group room code" maxLength={6} placeholder="Group code" value={invite} onChange={e=>setInvite(normalize(e.target.value))}/><button className="group-primary" disabled={!online} onClick={join}>Join <ArrowRight size={17}/></button></div></div></div>:
   <div className="group-connect"><div className="group-pane"><span className="group-label">ACTIVE ROOM</span><h2>{code}</h2><button onClick={()=>navigator.clipboard?.writeText(location.origin+'/group?code='+code).then(()=>setNotice('Invite link copied'))} className="group-secondary"><Copy size={16}/> Copy invite</button></div><div className="group-pane"><span className="group-label">DIRECT CONNECTIONS</span><h2>{peers} / 4</h2><p>Each participant connects to other peers with WebRTC. Leave the browser open to keep serving chunks.</p></div></div>}
  <div className="group-connect">
   <div className="group-pane">
    <div className="group-icon"><Files/></div><h2>Share a file</h2><p>24 MiB limit in group mode. SHA-256 verifies each 64 KiB chunk and the whole file.</p>
    <label className={'group-primary group-upload '+(!code||busy?'group-disabled':'')}><input type="file" disabled={!code||busy} onChange={e=>{seed(e.target.files?.[0]);e.target.value=''}}/>{busy?'Preparing verified chunks…':'Select a file to distribute'}<ArrowRight size={16}/></label>
    {records.filter(r=>r.canSeed).slice(0,4).map(r=><button key={r.id} className="group-restore" disabled={!code||busy} onClick={()=>restore(r.id)}><RefreshCw size={13}/> Re-share cached source: {r.name} ({formatSize(r.size)})</button>)}
    <button className="group-restore" onClick={purge}>Clear local chunk and source cache</button>
   </div>
   <div className="group-pane"><div className="group-icon"><HardDrive/></div><h2>Verified file</h2>
    {progress?.manifest?<><strong>{progress.manifest.name}</strong><p>{formatSize(progress.manifest.size)} · {percentage}% complete · {progress.received} / {progress.total} chunks</p><div className="group-progress"><span style={{width:percentage+'%'}}/></div><p>{formatSize(progress.reusedBytes||0)} reused from local verified cache</p>
    <button className="group-primary" disabled={!progress.completed} onClick={save}><Download size={17}/> Download verified file</button></>:<p>Once a peer shares a file, its manifest appears here. Cached chunks are reused automatically on rejoin.</p>}
   </div>
  </div>
  <div className="group-features"><div><ShieldCheck size={21}/><strong>Content-addressed</strong><small>SHA-256 chunks detect corruption and duplicates</small></div><div><Network size={21}/><strong>Multi-source</strong><small>Pull missing chunks from available peers</small></div><div><HardDrive size={21}/><strong>Persistent cache</strong><small>IndexedDB resumes verified chunks after reload</small></div><div><Globe2 size={21}/><strong>Optional Redis</strong><small>Ephemeral room presence when provisioned</small></div></div>
  {notice&&<div className="group-notice" role="status">{notice}</div>}
  <p className="group-caveat">Group transfer requires the sender or another complete seeder to remain online. IndexedDB may be cleared by the browser. Redis is optional and does not store file bytes. External TURN is still required for some restrictive networks.</p>
 </div>
}
