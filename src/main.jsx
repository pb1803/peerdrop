import React,{useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {ArrowRight,ArrowUpRight,Check,CheckCircle2,ChevronRight,Copy,Download,File,FileArchive,FileImage,FileText,FolderOpen,Globe2,HardDrive,Hash,Info,Link2,LockKeyhole,MonitorSmartphone,Plus,RefreshCw,Send,ShieldCheck,Signal,UploadCloud,Users,Wifi,WifiOff,X} from 'lucide-react';
import {CHUNK_SIZE,MAX_SIZE,readableBytes,sha256,transferSender,validOffer} from './transfer.js';
import './styles.css';

const rtcConfig={iceServers:[{urls:'stun:stun.l.google.com:19302'},...(import.meta.env.VITE_TURN_URL?[{urls:import.meta.env.VITE_TURN_URL,username:import.meta.env.VITE_TURN_USERNAME||'',credential:import.meta.env.VITE_TURN_CREDENTIAL||''}]:[])]};
const wsAddress=()=>((location.protocol==='https:'?'wss://':'ws://')+location.host+'/ws');
const formatName=s=>s.length>34?s.slice(0,31)+'…':s;
const fileIcon=name=>/\.(png|jpg|jpeg|webp|gif|svg)$/i.test(name)?FileImage:/\.(zip|rar|7z|tar|gz)$/i.test(name)?FileArchive:/\.(pdf|txt|docx|md|csv)$/i.test(name)?FileText:File;

function App(){
 const [screen,setScreen]=useState('home');
 const [code,setCode]=useState('');
 const [joinCode,setJoinCode]=useState(new URLSearchParams(location.search).get('room')?.toUpperCase()||'');
 const [socketStatus,setSocketStatus]=useState('connecting');
 const [peerStatus,setPeerStatus]=useState('idle');
 const [error,setError]=useState('');
 const [toast,setToast]=useState('');
 const [picked,setPicked]=useState(null);
 const [offer,setOffer]=useState(null);
 const [transfer,setTransfer]=useState(null);
 const [drag,setDrag]=useState(false);
 const socket=useRef(null),pc=useRef(null),channel=useRef(null),pendingIce=useRef([]),active=useRef(null),fileRef=useRef(null),aborter=useRef(null),roomCode=useRef(''),currentPeer=useRef(false);
 const toastTimer=useRef(null);
 const note=(s)=>{setToast(s);clearTimeout(toastTimer.current);toastTimer.current=setTimeout(()=>setToast(''),3400);};
 const sendSignal=(data)=>{if(socket.current?.readyState===WebSocket.OPEN)socket.current.send(JSON.stringify(data));else setError('Signaling disconnected. Refresh to reconnect.');};
 const sendData=(data)=>{if(channel.current?.readyState==='open'){channel.current.send(JSON.stringify(data));return true;}setError('Peer connection is not ready');return false;};
 const resetPeer=()=>{
   aborter.current?.abort();aborter.current=null;
   try{channel.current?.close();}catch{}
   try{pc.current?.close();}catch{}
   channel.current=null;pc.current=null;pendingIce.current=[];active.current=null;fileRef.current=null;
   currentPeer.current=false;setPeerStatus('waiting');setPicked(null);setOffer(null);setTransfer(null);
 };
 const leave=()=>{
   sendSignal({type:'leave'});resetPeer();roomCode.current='';setCode('');setError('');setScreen('home');
   history.replaceState({},'',location.pathname);
 };
 const setupChannel=(ch)=>{
   channel.current=ch;ch.binaryType='arraybuffer';ch.bufferedAmountLowThreshold=64*1024;
   ch.onopen=()=>{setPeerStatus('connected');note('Secure connection established');};
   ch.onclose=()=>{if(currentPeer.current){setPeerStatus('disconnected');aborter.current?.abort();setError('Peer connection closed.');}};
   ch.onerror=()=>setError('Peer data channel error');
   ch.onmessage=async e=>{
     if(typeof e.data!=='string'){
       const a=active.current;
       if(!a||a.kind!=='receiving'||!a.accepted)return;
       const bytes=e.data instanceof ArrayBuffer?e.data:await e.data.arrayBuffer();
       a.chunks.push(bytes);a.received+=bytes.byteLength;
       if(a.received>a.size){setError('Received more data than declared. Transfer stopped.');resetPeer();return;}
       setTransfer(t=>t?{...t,progress:Math.round(a.received/Math.max(1,a.size)*100)}:t);
       return;
     }
     let m;try{m=JSON.parse(e.data);}catch{return;}
     if(m.type==='file-offer'){
       if(!validOffer(m)||active.current){sendData({type:'decline',id:m.id});return;}
       active.current={kind:'receiving',id:m.id,name:m.name,size:m.size,hash:m.hash,chunks:[],received:0,accepted:false};
       setOffer({id:m.id,name:m.name,size:m.size});setTransfer(null);note('Incoming file request');
     }else if(m.type==='accept'){
       const a=active.current;if(!a||a.kind!=='sending'||a.id!==m.id)return;
       const controller=new AbortController();aborter.current=controller;
       setTransfer({kind:'sending',name:a.name,size:a.size,progress:0,status:'sending'});
       try{
         await transferSender(ch,a.buffer,p=>setTransfer(t=>t?{...t,progress:Math.round(p*100)}:t),controller.signal);
         sendData({type:'done',id:a.id});
         setTransfer(t=>t?{...t,status:'verifying',progress:100}:t);
       }catch(err){setError(err.message);sendData({type:'cancel',id:a.id});active.current=null;setTransfer(null);}
     }else if(m.type==='decline'||m.type==='cancel'){
       const a=active.current;if(a?.id!==m.id)return;
       aborter.current?.abort();active.current=null;setOffer(null);setTransfer(null);note(m.type==='decline'?'Recipient declined transfer':'Transfer cancelled');
     }else if(m.type==='done'){
       const a=active.current;if(!a||a.kind!=='receiving'||a.id!==m.id)return;
       if(a.received!==a.size){setError('Incomplete file received');sendData({type:'cancel',id:a.id});active.current=null;setTransfer(null);return;}
       setTransfer(t=>t?{...t,status:'verifying',progress:100}:t);
       try{
         const blob=new Blob(a.chunks);const computed=await sha256(await blob.arrayBuffer());
         if(computed!==a.hash)throw new Error('Integrity check failed: file was modified or corrupted.');
         const url=URL.createObjectURL(blob);
         const anchor=document.createElement('a');anchor.href=url;anchor.download=a.name;document.body.appendChild(anchor);anchor.click();anchor.remove();
         setTimeout(()=>URL.revokeObjectURL(url),60000);
         sendData({type:'verified',id:a.id});
         setTransfer({kind:'receiving',name:a.name,size:a.size,progress:100,status:'complete'});
         note('File verified and downloaded');
       }catch(err){setError(err.message);sendData({type:'cancel',id:a.id});setTransfer(null);}
       active.current=null;setOffer(null);
     }else if(m.type==='verified'){
       const a=active.current;if(a?.id!==m.id)return;
       setTransfer(t=>t?{...t,status:'complete',progress:100}:t);active.current=null;fileRef.current=null;setPicked(null);note('File delivered and verified');
     }
   };
 };
 const initializePeer=async(initiator)=>{
   resetPeer();currentPeer.current=true;setPeerStatus('connecting');setError('');
   const connection=new RTCPeerConnection(rtcConfig);pc.current=connection;
   connection.onicecandidate=({candidate})=>{if(candidate)sendSignal({type:'ice',data:candidate.toJSON()});};
   connection.onconnectionstatechange=()=>{
     if(connection.connectionState==='failed'||connection.connectionState==='closed'){setPeerStatus('disconnected');setError('Peer connection failed. Try a new room or use a TURN relay on restrictive networks.');}
   };
   connection.ondatachannel=e=>setupChannel(e.channel);
   if(initiator){
     setupChannel(connection.createDataChannel('peerdrop',{ordered:true}));
     const offer=await connection.createOffer();await connection.setLocalDescription(offer);sendSignal({type:'offer',data:connection.localDescription.toJSON()});
   }
 };
 const processIce=async()=>{
   const conn=pc.current;if(!conn?.remoteDescription)return;
   const items=pendingIce.current.splice(0);
   for(const candidate of items){try{await conn.addIceCandidate(candidate);}catch(e){console.warn('ICE candidate rejected',e);}}
 };
 const handleSignal=async(m)=>{
   if(m.type==='created'||m.type==='joined'){
     roomCode.current=m.code;setCode(m.code);setScreen('room');setPeerStatus('waiting');setError('');
     history.replaceState({},'',location.pathname+'?room='+encodeURIComponent(m.code));
   }else if(m.type==='peer-ready')await initializePeer(Boolean(m.initiator));
   else if(m.type==='offer'){
     if(!pc.current)await initializePeer(false);
     await pc.current.setRemoteDescription(m.data);await processIce();
     const answer=await pc.current.createAnswer();await pc.current.setLocalDescription(answer);
     sendSignal({type:'answer',data:pc.current.localDescription.toJSON()});
   }else if(m.type==='answer'){
     if(pc.current){await pc.current.setRemoteDescription(m.data);await processIce();}
   }else if(m.type==='ice'){
     if(pc.current?.remoteDescription){try{await pc.current.addIceCandidate(m.data);}catch(e){console.warn('ICE candidate rejected',e);}}
     else pendingIce.current.push(m.data);
   }else if(m.type==='peer-left'){resetPeer();note('Other device left the room');}
   else if(m.type==='error')setError(m.message);
 };
 const handlerRef=useRef(null);handlerRef.current=handleSignal;
 useEffect(()=>{
   let mounted=true;let ws;let retry;
   const connect=()=>{
     if(!mounted)return;
     setSocketStatus('connecting');ws=new WebSocket(wsAddress());socket.current=ws;
     ws.onopen=()=>{if(!mounted)return;setSocketStatus('online');};
     ws.onclose=()=>{
       if(!mounted)return;
       socket.current=null;setSocketStatus('offline');resetPeer();roomCode.current='';setCode('');setScreen('home');
       setError('Connection to signaling server lost. Reconnecting…');retry=setTimeout(connect,2500);
     };
     ws.onerror=()=>{};
     ws.onmessage=e=>{try{const data=JSON.parse(e.data);Promise.resolve(handlerRef.current?.(data)).catch(err=>setError(err.message));}catch{}};
   };
   connect();
   return()=>{mounted=false;clearTimeout(retry);clearTimeout(toastTimer.current);ws?.close();};
 },[]);
 const createRoom=()=>{if(socketStatus!=='online')return setError('Server not connected');setError('');sendSignal({type:'create'});};
 const joinRoom=()=>{const value=joinCode.trim().toUpperCase();if(!/^[A-HJ-NP-Z2-9]{6}$/.test(value))return setError('Enter a valid 6-character room code');setError('');sendSignal({type:'join',code:value});};
 const choose=(file)=>{
   if(!file)return;
   if(file.size>MAX_SIZE)return setError('Maximum file size is 100 MB.');
   if(active.current)return setError('Finish the current transfer first.');
   setError('');setPicked(file);setTransfer(null);
 };
 const startSend=async()=>{
   if(peerStatus!=='connected'||!picked||active.current)return;
   setError('');setTransfer({kind:'sending',name:picked.name,size:picked.size,progress:0,status:'preparing'});
   try {
     const buffer=await picked.arrayBuffer();
     if(channel.current?.readyState!=='open')throw new Error('Peer disconnected');
     const hash=await sha256(buffer),id=crypto.randomUUID();
     active.current={kind:'sending',id,name:picked.name,size:picked.size,buffer};
     sendData({type:'file-offer',id,name:picked.name,size:picked.size,hash});
     setTransfer({kind:'sending',name:picked.name,size:picked.size,progress:0,status:'awaiting'});
   }catch(e){setError(e.message);setTransfer(null);}
 };
 const respond=(accept)=>{
   const a=active.current;if(!a||a.kind!=='receiving')return;
   if(!accept){sendData({type:'decline',id:a.id});active.current=null;setOffer(null);return;}
   a.accepted=true;setOffer(null);
   setTransfer({kind:'receiving',name:a.name,size:a.size,progress:0,status:'receiving'});
   sendData({type:'accept',id:a.id});
 };
 const cancel=()=>{const a=active.current;if(!a)return;aborter.current?.abort();sendData({type:'cancel',id:a.id});active.current=null;setOffer(null);setTransfer(null);setPicked(null);};
 const share=async()=>{
   const url=location.origin+location.pathname+'?room='+encodeURIComponent(code);
   try{await navigator.clipboard.writeText(url);note('Invite link copied');}catch{note('Copy this link: '+url);}
 };
 const copyCode=async()=>{try{await navigator.clipboard.writeText(code);note('Room code copied');}catch{note('Code: '+code);}};
 const statusText=peerStatus==='connected'?'Peer connected':peerStatus==='connecting'?'Connecting peers…':peerStatus==='disconnected'?'Peer disconnected':'Waiting for peer';
 const browse=useRef(null);
 return <div className="app">
   <header className="topbar shell">
     <button className="brand" onClick={leave} aria-label="PeerDrop home"><span className="brandmark"><Send size={19}/></span><span>peer<span className="brand-accent">drop</span><i>.</i></span></button>
     <div className="topright"><span className={'server-status '+(socketStatus==='online'?'online':'')}><span className="statusdot"/> {socketStatus==='online'?'Network online':'Connecting…'}</span><span className="top-divider"/><a href="https://github.com/pb1803/peerdrop" target="_blank" rel="noreferrer" className="github-link">GitHub <ArrowUpRight size={15}/></a></div>
   </header>
   <main>
   {screen==='home'?<div className="shell hero-layout">
     <section className="hero">
       <div className="eyebrow"><span className="tiny-circle"/> THE SIMPLE WAY TO SHARE</div>
       <h1>Big files.<br/><span>Small effort.</span></h1>
       <p className="intro">Transfer files directly between your devices. No sign-ups, no cloud uploads, no complicated setup. Just connect and send.</p>
       <div className="hero-points"><span><ShieldCheck size={17}/> Private by design</span><span><Globe2 size={17}/> Works across devices</span></div>
       <div className="how-it-works"><div className="how-heading">HOW IT WORKS</div><div className="steps"><div><b>01</b><span>Create a room</span></div><ChevronRight size={15}/><div><b>02</b><span>Connect a device</span></div><ChevronRight size={15}/><div><b>03</b><span>Drop your file</span></div></div></div>
     </section>
     <section className="connect-card">
       <div className="card-header"><div className="round-icon"><MonitorSmartphone size={24}/></div><span className="pill"><span className="green-dot"/> END-TO-END TRANSFER</span></div>
       <h2>Start sharing</h2><p>Choose how you'd like to connect your devices.</p>
       <button className="primary action" onClick={createRoom} disabled={socketStatus!=='online'}><span><Plus size={21}/> Create a room</span><ArrowRight size={19}/></button>
       <div className="or"><span/>OR JOIN AN EXISTING ROOM<span/></div>
       <label className="field-label" htmlFor="room-code">ENTER ROOM CODE</label>
       <div className="join-row"><input id="room-code" placeholder="e.g. K7MP2A" maxLength={6} value={joinCode} onChange={e=>setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g,''))} onKeyDown={e=>{if(e.key==='Enter')joinRoom();}}/><button onClick={joinRoom} className="join-button" disabled={socketStatus!=='online'} aria-label="Join room"><ArrowRight size={21}/></button></div>
       <div className="card-foot"><LockKeyhole size={16}/> Your files are never stored on our servers.</div>
     </section>
   </div>:<div className="shell room-layout">
      <div className="room-title"><div><button className="back" onClick={leave}>← Back to home</button><h1>Your sharing room<span className="blue-period">.</span></h1><p>Share your room code with another device to connect.</p></div><span className={'peer-badge '+(peerStatus==='connected'?'ready':'')}><span className="statusdot"/>{statusText}</span></div>
      <div className="room-grid">
        <aside className="room-aside">
          <div className="pane room-code-pane"><span className="pane-label"><Hash size={15}/> YOUR ROOM CODE</span><div className="code">{code}</div><button className="subtle-button" onClick={copyCode}><Copy size={17}/> Copy code</button><button className="subtle-button" onClick={share}><Link2 size={17}/> Copy invite link</button><div className="hint"><Info size={16}/> Rooms hold up to 2 devices and expire after 30 minutes.</div></div>
          <div className="pane connection-pane"><div className="pane-label"><Users size={16}/> CONNECTED DEVICES</div><div className="device"><span className="device-icon"><MonitorSmartphone size={19}/></span><div><strong>This device</strong><small>You're here</small></div><CheckCircle2 size={18} className="active-check"/></div><div className="device"><span className="device-icon"><MonitorSmartphone size={19}/></span><div><strong>Other device</strong><small>{statusText}</small></div>{peerStatus==='connected'?<CheckCircle2 size={18} className="active-check"/>:<span className="waiting-orb"/>}</div></div>
        </aside>
        <section className="transfer-pane pane">
           <div className="transfer-head"><div><div className="pane-label">FILE TRANSFER</div><h2>Send something great.</h2><p>Drop a file below to send it securely to your connected device.</p></div><span className="secure-icon"><ShieldCheck size={21}/></span></div>
           {offer?<div className="incoming"><div className="incoming-symbol"><Download size={26}/></div><h3>Incoming file request</h3><div className="incoming-name">{formatName(offer.name)}</div><p>{readableBytes(offer.size)} · Accept this file from the other device?</p><div className="offer-actions"><button className="primary" onClick={()=>respond(true)}>Accept & download</button><button className="secondary" onClick={()=>respond(false)}>Decline</button></div></div>:null}
           {transfer?<div className="transfer-state"><div className="file-row"><span className="file-symbol"><File size={24}/></span><div className="file-info"><strong>{formatName(transfer.name)}</strong><small>{readableBytes(transfer.size)} · {transfer.kind==='sending'?'Sending':'Receiving'}</small></div>{transfer.status==='complete'?<CheckCircle2 size={23} className="active-check"/>:null}</div><div className="progress-track"><span style={{width:transfer.progress+'%'}}/></div><div className="progress-caption"><span>{({preparing:'Preparing and hashing…',awaiting:'Waiting for recipient approval…',sending:'Sending securely…',receiving:'Receiving file…',verifying:'Verifying SHA-256 integrity…',complete:'Transfer complete · Integrity verified'})[transfer.status]}</span><b>{transfer.progress}%</b></div>{transfer.status==='complete'?<button className="subtle-button" onClick={()=>{setTransfer(null);setPicked(null);}}>Transfer another file <ArrowRight size={16}/></button>:<button className="cancel-button" onClick={cancel}>Cancel transfer</button>}</div>:null}
           {!transfer&&!offer?<><div className={'dropzone '+(drag?'dragging':'')+(peerStatus!=='connected'?' inactive':'')} onDragOver={e=>{e.preventDefault();setDrag(true);}} onDragLeave={e=>{e.preventDefault();setDrag(false);}} onDrop={e=>{e.preventDefault();setDrag(false);choose(e.dataTransfer.files[0]);}} onClick={()=>browse.current?.click()} role="button" tabIndex={0} onKeyDown={e=>{if(e.key==='Enter'||e.key===' ')browse.current?.click();}}>
             <input ref={browse} type="file" hidden onChange={e=>{choose(e.target.files[0]);e.target.value='';}}/>
             <span className="upload-symbol"><UploadCloud size={31}/></span>
             {picked?<><strong>{formatName(picked.name)}</strong><p>{readableBytes(picked.size)} · Ready to share</p></>:<><strong>Drag & drop your file here</strong><p>or <span>browse files</span> from your device</p></>}
             <small>Maximum file size: 100 MB</small>
           </div><button className="primary send-button" onClick={startSend} disabled={!picked||peerStatus!=='connected'}><Send size={18}/> Send file <ArrowRight size={17}/></button></>:null}
           <div className="transfer-footer"><span><LockKeyhole size={16}/> WebRTC encrypted</span><span><ShieldCheck size={16}/> SHA-256 integrity</span><span><HardDrive size={16}/> No cloud storage</span></div>
        </section>
      </div>
    </div>}
   </main>
   <div className="shell feature-strip"><div><span className="feature-symbol"><LockKeyhole size={20}/></span><span><strong>Private by default</strong><small>Direct device-to-device transfers</small></span></div><div><span className="feature-symbol"><Signal size={20}/></span><span><strong>No accounts needed</strong><small>Get connected in seconds</small></span></div><div><span className="feature-symbol"><ShieldCheck size={20}/></span><span><strong>Verified delivery</strong><small>SHA-256 integrity checking</small></span></div></div>
   <footer className="footer shell"><span>© 2026 PeerDrop. Built for a more open web.</span><span>Made to make sharing easier <span className="heart">♥</span></span></footer>
   {error?<div className="alert" role="alert"><WifiOff size={17}/><span>{error}</span><button onClick={()=>setError('')} aria-label="Dismiss error"><X size={17}/></button></div>:null}
   {toast?<div className="toast"><Check size={16}/>{toast}</div>:null}
 </div>;
}
createRoot(document.getElementById('root')).render(<App/>);
