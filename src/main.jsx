import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { QRCodeSVG } from 'qrcode.react';
import {
  Activity, ArrowLeft, ArrowRight, Check, CheckCircle2, ChevronDown,
  CircleHelp, Clipboard, Copy, Download, FileArchive, FileImage, FileText,
  Files, FolderOpen, Gauge, Globe2, HardDrive, Info, Link2, LockKeyhole,
  Menu, Monitor, Moon, Network, Pause, Play, Plus, RefreshCw, Send, Settings2,
  ShieldCheck, Smartphone, Sun, UploadCloud, Users, Wifi, WifiOff, X
} from 'lucide-react';
import { bytes, createTransferManager, MAX_FILE_SIZE, MEMORY_LIMIT } from './transfer-v2.js';
import './styles.css';
import './v2.css';
import HowItWorks from './HowItWorks.jsx';
import GroupShare from './GroupShare.jsx';
import { packageFolder } from './folder-pack.js';

const STORAGE_KEY = 'peerdrop:prefs-v2';
const HISTORY_KEY = 'peerdrop:history-v2';
const defaultSettings = { name: 'My device', theme: 'light', notifications: true };
function saved(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) || fallback; } catch { return fallback; } }
const wsEndpoint = () => (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws';
const roomUrl = code => location.origin + location.pathname + '?room=' + code;
const iconFor = name => /\.(png|jpe?g|gif|webp|svg)$/i.test(name) ? FileImage :
  /\.(zip|rar|7z|gz)$/i.test(name) ? FileArchive : FileText;
function App() {
  const [prefs, setPrefs] = useState(() => saved(STORAGE_KEY, defaultSettings));
  const [historyItems, setHistoryItems] = useState(() => saved(HISTORY_KEY, []));
  const [room, setRoom] = useState('');
  const [joinCode, setJoinCode] = useState(new URLSearchParams(location.search).get('room')?.toUpperCase() || '');
  const [server, setServer] = useState('connecting');
  const [peer, setPeer] = useState('waiting');
  const [notice, setNotice] = useState('');
  const [incoming, setIncoming] = useState(null);
  const [activity, setActivity] = useState(null);
  const [queue, setQueue] = useState([]);
  const [diagnostics, setDiagnostics] = useState(null);
  const [verificationCode, setVerificationCode] = useState(null);
  const [view, setView] = useState('transfer');
  const [showArchitecture,setShowArchitecture] = useState(()=>location.pathname === '/how-it-works');
  const [showGroup,setShowGroup] = useState(()=>location.pathname === '/group');
  const [folderBusy,setFolderBusy] = useState(false);
  const [windowMode,setWindowMode] = useState('adaptive');
  const [benchmarks,setBenchmarks] = useState(()=>saved('peerdrop:benchmarks-v1',{}));
  const trialRef=useRef(null);
  useEffect(()=>{localStorage.setItem('peerdrop:benchmarks-v1',JSON.stringify(benchmarks))},[benchmarks]);
  const [showQR, setShowQR] = useState(true);
  const [hoverDrop, setHoverDrop] = useState(false);
  const [busySaving, setBusySaving] = useState(false);
  const ws = useRef(null), rtc = useRef(null), dataChannel = useRef(null), pendingIce = useRef([]),
    makingOffer = useRef(false), isInitiator = useRef(false), fileInput = useRef(null),
    transfer = useRef(null), handler = useRef(null), roomRef = useRef(''), reconnectTimer = useRef(null);
  const notify = message => setNotice(message);
  useEffect(() => { localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs)); document.documentElement.dataset.theme = prefs.theme; }, [prefs]);
  useEffect(() => { localStorage.setItem(HISTORY_KEY, JSON.stringify(historyItems)); }, [historyItems]);
  const track = result => {
    if (result.kind === 'incoming') { setIncoming(result); setActivity(null); }
    if (result.kind === 'queue') setQueue(result.entries);
    if (result.kind === 'offer-sent') {
      trialRef.current={id:result.id,start:performance.now(),mode:transfer.current.getState().mode,size:result.size};
      setActivity({ ...result, role: 'sender', status: 'awaiting', percent: 0, speed: 0, offset: 0 });
      setQueue(q => q.slice(1));
    }
    if (result.kind === 'progress') setActivity(result);
    if (result.kind === 'complete') {
      if(result.role==='sender' && trialRef.current?.id===result.id) {
        const trial=trialRef.current;
        const seconds=Math.max(.001,(performance.now()-trial.start)/1000);
        setBenchmarks(previous=>({...previous,[trial.mode]:{seconds,bytes:trial.size,rate:Math.round(trial.size/seconds),at:new Date().toISOString()}}));
        trialRef.current=null;
      }
      setActivity(old => old?.id === result.id ? { ...old, status: 'complete', percent: 100 } : old);
      setIncoming(null);
      setHistoryItems(prev => [{ id: result.id, name: result.name, size: result.size, role: result.role,
        at: new Date().toISOString() }, ...prev].slice(0, 30));
      notify('File verified and delivered successfully.');
    }
    if (result.kind === 'cancelled' || result.kind === 'declined') {
      setActivity(null); setIncoming(null); notify(result.message || 'Transfer declined');
    }
    if (result.kind === 'error' || result.kind === 'interrupted') notify(result.message || 'Transfer interrupted');
    if (result.kind === 'resuming') setActivity(old => old ? {...old,status:'resuming'} : old);
    if (result.kind === 'pairing-code') setVerificationCode(result.code);
    if (result.kind === 'resumed') { setActivity(old => old ? {...old,status:'receiving'} : old); notify('Resuming from last verified block'); }
    if (result.kind === 'connected') { setPeer('connected'); notify('Peer connected. Ready to transfer.'); }
    if (result.kind === 'disconnected') setPeer('disconnected');
  };
  const trackRef = useRef(track); trackRef.current = track;
  if (!transfer.current) transfer.current = createTransferManager(evt => trackRef.current(evt));
  useEffect(()=>{transfer.current.setWindowMode(windowMode)},[windowMode]);
  useEffect(()=>{const back=()=>{setShowArchitecture(location.pathname === '/how-it-works');setShowGroup(location.pathname === '/group')};window.addEventListener('popstate',back);return()=>window.removeEventListener('popstate',back)},[]);
  const openArchitecture=()=>{history.pushState(null,'','/how-it-works');setShowGroup(false);setShowArchitecture(true)};
  const openGroup=()=>{history.pushState(null,'','/group');setShowArchitecture(false);setShowGroup(true)};
  const closeGroup=()=>{history.pushState(null,'','/');setShowGroup(false)};
  const closeArchitecture=()=>{history.pushState(null,'',room?'/?room='+room:'/');setShowArchitecture(false)};
  const signal = body => { if (ws.current?.readyState === WebSocket.OPEN) ws.current.send(JSON.stringify(body)); };
  const clearPeer = (preserveTransfer = false) => {
    if(preserveTransfer) transfer.current.suspend(); else transfer.current.disconnect();
    try { dataChannel.current?.close(); rtc.current?.close(); } catch {}
    dataChannel.current = null; rtc.current = null; pendingIce.current = [];
    if(!preserveTransfer) { setIncoming(null); setActivity(null); setQueue([]); }
    setPeer('waiting'); setDiagnostics(null); setVerificationCode(null);
  };
  const attachChannel = channel => {
    dataChannel.current = channel;
    transfer.current.attach(channel);
  };
  const makeOffer = async (iceRestart = false) => {
    const p = rtc.current;
    if (!p || makingOffer.current || p.signalingState !== 'stable') return;
    makingOffer.current = true;
    try {
      const description = await p.createOffer({ iceRestart });
      await p.setLocalDescription(description);
      signal({ type: 'offer', data: p.localDescription.toJSON() });
    } finally { makingOffer.current = false; }
  };
  const initRTC = async initiator => {
    clearPeer(true); isInitiator.current = initiator;
    setPeer('connecting');
    let iceServers = [{ urls: 'stun:stun.l.google.com:19302' }];
    try {
      const response = await fetch('/api/ice-config', { cache: 'no-store' });
      if (response.ok) { const cfg = await response.json(); if (Array.isArray(cfg.iceServers) && cfg.iceServers.length) iceServers = cfg.iceServers; }
    } catch { /* local fallback STUN */ }
    const pc = new RTCPeerConnection({ iceServers }); rtc.current = pc;
    pc.onicecandidate = ({ candidate }) => { if (candidate) signal({ type: 'ice', data: candidate.toJSON() }); };
    pc.ondatachannel = event => attachChannel(event.channel);
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'connected') setPeer('connected');
      if (pc.connectionState === 'disconnected') setPeer('reconnecting');
      if (pc.connectionState === 'failed') {
        setPeer('reconnecting');
        if (isInitiator.current) makeOffer(true).catch(() => setPeer('disconnected'));
        else notify('Connection interrupted; asking the initiating device to reconnect.');
      }
      if (pc.connectionState === 'closed') setPeer('disconnected');
    };
    if (initiator) { attachChannel(pc.createDataChannel('peerdrop-v2', { ordered: true })); await makeOffer(); }
  };
  const flushIce = async () => {
    const pc = rtc.current;
    if (!pc?.remoteDescription) return;
    const all = pendingIce.current.splice(0);
    for (const candidate of all) { try { await pc.addIceCandidate(candidate); } catch (e) { console.warn('ICE candidate rejected', e); } }
  };
  const handleSignal = async msg => {
    if (msg.type === 'created' || msg.type === 'joined') {
      roomRef.current = msg.code; setRoom(msg.code); setPeer('waiting');
      history.replaceState(null, '', location.pathname + '?room=' + msg.code);
    } else if (msg.type === 'peer-ready') await initRTC(!!msg.initiator);
    else if (msg.type === 'offer') {
      if (!rtc.current) await initRTC(false);
      const pc = rtc.current;
      if (pc.signalingState !== 'stable') {
        // Only the server-designated initiator creates offers, so glare is unexpected.
        notify('Negotiation was interrupted. Recreate the room if this persists.'); return;
      }
      await pc.setRemoteDescription(msg.data); await flushIce();
      await pc.setLocalDescription(await pc.createAnswer());
      signal({ type: 'answer', data: pc.localDescription.toJSON() });
    } else if (msg.type === 'answer') {
      if (rtc.current?.signalingState === 'have-local-offer') {
        await rtc.current.setRemoteDescription(msg.data); await flushIce();
      }
    } else if (msg.type === 'ice') {
      if (rtc.current?.remoteDescription) {
        try { await rtc.current.addIceCandidate(msg.data); } catch (e) { console.warn('ICE candidate rejected', e); }
      } else pendingIce.current.push(msg.data);
    } else if (msg.type === 'peer-left') { clearPeer(true); notify('The other device left. A new connection can resume a pending transfer.'); }
    else if (msg.type === 'error') notify(msg.message);
  };
  handler.current = handleSignal;
  useEffect(() => {
    let mounted = true, socket, retry;
    const connect = () => {
      if (!mounted) return;
      socket = new WebSocket(wsEndpoint()); ws.current = socket;
      setServer('connecting');
      socket.onopen = () => {
        setServer('online'); notify('');
        // Recover signaling without losing browser-held File references and transfer checkpoints.
        if(roomRef.current) socket.send(JSON.stringify({type:'join',code:roomRef.current}));
      };
      socket.onmessage = event => {
        try { Promise.resolve(handler.current(JSON.parse(event.data))).catch(e => notify(e.message)); } catch {}
      };
      socket.onclose = () => {
        if (!mounted) return;
        setServer('offline'); clearPeer(true);
        notify('Signaling interrupted. Reconnecting to the same room…');
        retry = setTimeout(connect, 2500);
      };
    };
    connect();
    return () => { mounted = false; clearTimeout(retry); socket?.close(); transfer.current.disconnect(); rtc.current?.close(); };
  }, []);
  useEffect(() => {
    if (!room) return;
    let lastBytes = null, lastAt = null;
    const id = setInterval(async () => {
      const pc = rtc.current;
      if (!pc || pc.connectionState !== 'connected') return;
      try {
        const stats = await pc.getStats();
        let pair, local, remote;
        stats.forEach(s => { if (s.type === 'transport' && s.selectedCandidatePairId) pair = stats.get(s.selectedCandidatePairId); });
        if (!pair) stats.forEach(s => { if (s.type === 'candidate-pair' && s.nominated && s.state === 'succeeded') pair = s; });
        if (!pair) return;
        local = stats.get(pair.localCandidateId); remote = stats.get(pair.remoteCandidateId);
        const total = (pair.bytesSent || 0) + (pair.bytesReceived || 0);
        const instant = lastBytes !== null ? Math.round((total - lastBytes) / Math.max(.1, (Date.now() - lastAt) / 1000)) : 0;
        lastBytes = total; lastAt = Date.now();
        setDiagnostics({ route: local?.candidateType === 'relay' || remote?.candidateType === 'relay' ? 'TURN relayed' :
          local?.candidateType === 'host' && remote?.candidateType === 'host' ? 'Direct (host)' : 'Direct (NAT traversed)',
          protocol: local?.protocol?.toUpperCase() || 'Unknown', rtt: pair.currentRoundTripTime != null ? Math.round(pair.currentRoundTripTime * 1000) : null,
          bytesSent: pair.bytesSent || 0, bytesReceived: pair.bytesReceived || 0, throughput: Math.max(0, instant) });
      } catch {}
    }, 1500);
    return () => clearInterval(id);
  }, [room]);
  const createRoom = () => { if (server !== 'online') return notify('Signaling server unavailable'); signal({ type: 'create' }); };
  const join = () => {
    const code = joinCode.trim().toUpperCase();
    if (!/^[A-HJ-NP-Z2-9]{6}$/.test(code)) return notify('Enter a valid 6-character room code');
    if (server !== 'online') return notify('Signaling server unavailable');
    signal({ type: 'join', code });
  };
  const leave = () => {
    signal({ type: 'leave' }); clearPeer(); setRoom(''); roomRef.current = '';
    history.replaceState(null, '', location.pathname);
  };
  const copy = async string => { try { await navigator.clipboard.writeText(string); notify('Copied to clipboard'); } catch { notify(string); } };
  const addFiles = list => {
    const files = Array.from(list || []);
    if (!files.length) return;
    const result = transfer.current.enqueue(files);
    if (result.rejected) notify(result.rejected + ' files not queued (file limit, invalid name, or queue full).');
    else notify(result.added + ' file(s) added to transfer queue');
  };
  const addFolder = async list => {
    setFolderBusy(true);
    try {
      const zip = await packageFolder(Array.from(list||[]));
      addFiles([zip]);
      notify('Folder packaged with its directory structure as a ZIP archive.');
    } catch(e){notify(e.message)} finally{setFolderBusy(false)}
  };
  const accept = async () => {
    if (!incoming) return;
    setBusySaving(true);
    try {
      let writer = null;
      if (window.showSaveFilePicker) {
        // User gesture comes directly from the Accept button.
        const handle = await window.showSaveFilePicker({ suggestedName: incoming.name });
        writer = await handle.createWritable();
      } else if (incoming.size > MEMORY_LIMIT) {
        notify('Your browser cannot stream large downloads. Use a desktop browser supporting Save File.');
        return;
      }
      await transfer.current.accept(writer);
      setIncoming(null);
    } catch (e) {
      if (e.name !== 'AbortError') notify('Cannot open save location: ' + e.message);
    } finally { setBusySaving(false); }
  };
  const decline = () => { transfer.current.decline(); setIncoming(null); };
  const setPref = (key, val) => setPrefs(prev => ({ ...prev, [key]: val }));
  const peerLabel = peer === 'connected' ? 'Securely connected' : peer === 'connecting' ? 'Connecting peers…' :
    peer === 'reconnecting' ? 'Reconnecting…' : peer === 'disconnected' ? 'Disconnected' : 'Waiting for device';
  const invite = room ? roomUrl(room) : '';
  return <div className="app v2-app">
    <header className="topbar shell v2-header">
      <button className="brand" onClick={leave} aria-label="PeerDrop home">
        <span className="brandmark"><Send size={19}/></span><span>peer<span className="brand-accent">drop</span><i>.</i></span>
      </button>
      <div className="topright"><span className={'server-status ' + (server === 'online' ? 'online' : '')}>
        <span className="statusdot"/> {server === 'online' ? 'Signaling online' : 'Connecting…'}
      </span><button className="icon-button" title="Toggle theme" onClick={() => setPref('theme', prefs.theme === 'light' ? 'dark' : 'light')}>
        {prefs.theme === 'light' ? <Moon size={18}/> : <Sun size={18}/>}</button>
        <button type="button" className="how-header-link" onClick={openGroup}><Users size={14}/> Group sharing</button>
        <button type="button" className="how-header-link" onClick={openArchitecture}>How it works <ArrowRight size={14}/></button>
        <a className="github-link" href="https://github.com/pb1803/peerdrop" target="_blank" rel="noopener noreferrer">GitHub ↗</a></div>
    </header>
    <main className={showArchitecture||showGroup?'v2-main':'shell v2-main'}>
      {showGroup ? <GroupShare onBack={closeGroup}/> : showArchitecture ? <HowItWorks onBack={closeArchitecture}/> : !room ? <div className="v2-landing">
        <section className="v2-hero">
          <span className="v2-kicker"><span/> SIMPLE. DIRECT. PRIVATE.</span>
          <h1>Your files.<br/><em>Your connection.</em></h1>
          <p>Share photos, documents and large files directly between devices. No accounts, no cloud uploads, and no unnecessary steps.</p>
          <div className="v2-hero-tags"><span><ShieldCheck size={17}/> Encrypted WebRTC</span><span><Globe2 size={17}/> Across networks*</span><span><Files size={17}/> Multi-file queue</span></div>
          <button className="how-hero-link" onClick={openGroup}><Users size={17}/> Share to up to 5 devices <ArrowRight size={17}/></button>
          <button className="how-hero-link" onClick={openArchitecture}><Network size={17}/> Explore the architecture <ArrowRight size={17}/></button>
          <div className="v2-proof"><div className="v2-proof-icon"><LockKeyhole size={21}/></div><div><strong>Built for privacy</strong><small>Your files never pass through our signaling server. Some networks require an encrypted TURN relay.</small></div></div>
        </section>
        <section className="connect-card v2-connect">
          <span className="v2-card-icon"><Monitor size={25}/></span>
          <h2>Connect your devices</h2><p>Start a private session in seconds.</p>
          <button className="primary action" disabled={server !== 'online'} onClick={createRoom}><span><Plus size={20}/> Create a new room</span><ArrowRight size={19}/></button>
          <div className="or"><span/>OR JOIN A ROOM<span/></div>
          <label className="field-label" htmlFor="joinCode">6-CHARACTER ROOM CODE</label>
          <div className="join-row"><input id="joinCode" value={joinCode} maxLength={6} placeholder="e.g. K7MP2A" onKeyDown={e => { if (e.key === 'Enter') join(); }}
            onChange={e => setJoinCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}/>
            <button className="join-button" disabled={server !== 'online'} onClick={join} aria-label="Join room"><ArrowRight size={21}/></button></div>
          <div className="card-foot"><ShieldCheck size={16}/> No accounts. No permanent file storage.</div>
        </section>
      </div> : <>
        <div className="v2-room-heading"><div><button className="v2-back" onClick={leave}><ArrowLeft size={15}/> Leave room</button>
          <h1>Share with another device<span>.</span></h1><p>Connect, select files, and watch them arrive securely.</p></div>
          <span className={'v2-status ' + (peer === 'connected' ? 'connected' : '')}><span className="statusdot"/>{peerLabel}</span>
        </div>
        <div className="v2-workspace">
          <aside className="v2-sidebar">
            <section className="pane v2-room-card"><div className="pane-label">YOUR ROOM CODE</div>
              <button className="v2-code" title="Copy room code" onClick={() => copy(room)}>{room}<Copy size={15}/></button>
              <p>Scan to join from another device</p>
              <button className="v2-qr-toggle" onClick={() => setShowQR(v => !v)}>{showQR ? 'Hide QR code' : 'Show QR code'} <ChevronDown size={15}/></button>
              {showQR && <div className="v2-qr"><QRCodeSVG value={invite} size={150} bgColor="#ffffff" fgColor="#183054" includeMargin/></div>}
              <button className="subtle-button" onClick={() => copy(invite)}><Link2 size={16}/> Copy invite link</button>
              <small className="v2-expiry">Rooms expire after 30 minutes. Maximum 2 peers.</small>
            </section>
            <section className="pane v2-device-card"><span className="pane-label">DEVICES</span>
              <div className="v2-device-row"><span><Monitor size={18}/></span><div><strong>{prefs.name || 'My device'}</strong><small>This device</small></div><CheckCircle2 className="green-icon" size={18}/></div>
              <div className="v2-device-row"><span><Smartphone size={18}/></span><div><strong>Remote device</strong><small>{peerLabel}</small></div><span className={peer === 'connected' ? 'v2-live-dot' : 'v2-wait-dot'}/></div>
              {verificationCode && <div className="v2-pair-code"><small>VERIFY THE OTHER DEVICE</small><strong>{verificationCode}</strong><p>Compare this code on both devices using a separate trusted channel before sending confidential files.</p></div>}
            </section>
            <section className="pane v2-nav-card">
              <button className={view === 'transfer' ? 'selected' : ''} onClick={() => setView('transfer')}><UploadCloud size={17}/> Transfer files</button>
              <button className={view === 'network' ? 'selected' : ''} onClick={() => setView('network')}><Activity size={17}/> Network X-Ray</button>
              <button className={view === 'history' ? 'selected' : ''} onClick={() => setView('history')}><Files size={17}/> History</button>
              <button className={view === 'settings' ? 'selected' : ''} onClick={() => setView('settings')}><Settings2 size={17}/> Settings</button>
            </section>
          </aside>
          <section className="pane v2-content">
            {view === 'transfer' && <>
              <div className="v2-content-title"><div><span className="pane-label">SECURE FILE TRANSFER</span><h2>Send something great.</h2><p>Choose up to 100 files. Each file is verified block by block.</p></div><span className="secure-icon"><ShieldCheck size={22}/></span></div>
              {incoming && <div className="v2-incoming"><Download size={28}/><h3>Incoming file</h3><strong>{incoming.name}</strong><p>{bytes(incoming.size)} · {incoming.size > MEMORY_LIMIT ? 'Save-to-disk required' : 'Choose where to save or download'}</p>
                <div className="v2-button-row"><button disabled={busySaving} className="primary" onClick={accept}>Accept & save</button><button className="secondary" onClick={decline}>Decline</button></div></div>}
              {activity && <div className="v2-active">
                <div className="v2-active-top"><span className="v2-file-icon">{React.createElement(iconFor(activity.name || ''))}</span><div><strong>{activity.name}</strong><small>{bytes(activity.size || 0)} · {activity.role === 'sender' ? 'Sending' : 'Receiving'}</small></div><b>{activity.percent || 0}%</b></div>
                <div className="progress-track"><span style={{ width: (activity.percent || 0) + '%' }}/></div>
                <div className="v2-active-info"><span>{({awaiting:'Waiting for acceptance',sending:'Transferring',receiving:'Receiving',paused:'Paused',resuming:'Resuming verified blocks',verifying:'Verifying delivery',complete:'Verified & complete',interrupted:'Connection interrupted'})[activity.status] || 'Preparing'}</span><span>{activity.speed ? bytes(activity.speed) + '/s' : '—'}</span></div>
                {activity.status === 'sending' && <button className="subtle-button" onClick={() => transfer.current.pause()}><Pause size={16}/> Pause</button>}
                {activity.status === 'paused' && activity.role === 'sender' && <button className="subtle-button" onClick={() => transfer.current.resume()}><Play size={16}/> Resume</button>}
                {activity.status === 'complete' ? <button className="subtle-button" onClick={() => setActivity(null)}><Check size={16}/> Done</button> :
                  <button className="v2-cancel" onClick={() => transfer.current.cancel()}>Cancel transfer</button>}
              </div>}
              <div className={'v2-drop ' + (hoverDrop ? 'over' : '')} onClick={() => fileInput.current?.click()}
                onDragOver={e => { e.preventDefault(); setHoverDrop(true); }}
                onDragLeave={e => { e.preventDefault(); setHoverDrop(false); }}
                onDrop={e => { e.preventDefault(); setHoverDrop(false); addFiles(e.dataTransfer.files); }}
                onKeyDown={e => { if (e.key === 'Enter') fileInput.current?.click(); }}
                tabIndex={0} role="button" aria-label="Choose files">
                <input hidden type="file" multiple ref={fileInput} onChange={e => { addFiles(e.target.files); e.target.value = ''; }}/>
                <span className="v2-upload"><UploadCloud size={30}/></span>
                <strong>Drag files here, or click to browse</strong>
                <p>Queue multiple files and send them one by one</p>
                <small>Up to 2 GB per file. Above 100 MB requires Save File support on receiver.</small>
              </div>
              <div className="folder-actions"><label className="subtle-button folder-pick"><FolderOpen size={17}/>{folderBusy?'Packaging folder…':'Share a folder as ZIP'}<input type="file" webkitdirectory="" directory="" multiple disabled={folderBusy} onChange={e=>{addFolder(e.target.files);e.target.value=''}}/></label><small>Preserves nested paths inside the archive. Folder ZIPs limited to 50 MiB of input.</small></div>
              <div className="v2-queue-title"><strong>Up next</strong><span>{queue.length} queued</span></div>
              {queue.length ? queue.map((item, index) => <div className="v2-queue-item" key={index}><Files size={18}/><span>{item.name}</span><small>{bytes(item.size)}</small></div>) :
                <div className="v2-empty-queue">No files in queue. Add a file to get started.</div>}
              <div className="v2-transfer-foot"><span><LockKeyhole size={15}/> WebRTC encrypted</span><span><ShieldCheck size={15}/> SHA-256 blocks</span><span><HardDrive size={15}/> No server uploads</span></div>
            </>}
            {view === 'network' && <>
              <div className="v2-content-title"><div><span className="pane-label">NETWORK DIAGNOSTICS</span><h2>Network X-Ray</h2><p>Real ICE connection statistics from your browser.</p></div><Activity size={25}/></div>
              <div className="how-benchmark"><div><strong>Transfer scheduling mode</strong><small>Compare stop-and-wait against adaptive pipelining on the same devices and file.</small></div><select aria-label="Transfer scheduling mode" value={windowMode} onChange={e=>setWindowMode(e.target.value)}><option value="adaptive">Adaptive window (1–8 blocks)</option><option value="stop-and-wait">Stop-and-wait (1 block)</option></select><div className="how-current-stats"><span>Current window <b>{activity?.window??'—'}</b></span><span>In flight <b>{activity?.inflight??'—'}</b></span><span>Verified rate <b>{activity?.speed?bytes(activity.speed)+'/s':'—'}</b></span></div></div>
              <div className="how-compare"><h3>Real transfer comparison</h3><p>Run the same file once in each mode on the same network. These are locally measured sender-side timings, not simulated benchmark scores.</p><div className="how-compare-grid">{['stop-and-wait','adaptive'].map(mode=><div key={mode}><small>{mode==='adaptive'?'Adaptive (1–8 blocks)':'Stop-and-wait (1 block)'}</small><strong>{benchmarks[mode]?bytes(benchmarks[mode].rate)+'/s':'No run recorded'}</strong><span>{benchmarks[mode]?bytes(benchmarks[mode].bytes)+' in '+benchmarks[mode].seconds.toFixed(2)+'s':'Complete a file transfer to measure'}</span></div>)}</div>{benchmarks['stop-and-wait']&&benchmarks.adaptive&&<p>Observed speed ratio: {(benchmarks.adaptive.rate/Math.max(1,benchmarks['stop-and-wait'].rate)).toFixed(2)}×. Results vary with file size and network.</p>}</div>
              <div className="v2-metrics">
                <div><small>Connection path</small><strong>{diagnostics?.route || 'Not connected'}</strong></div>
                <div><small>Transport</small><strong>{diagnostics?.protocol || '—'}</strong></div>
                <div><small>Round-trip time</small><strong>{diagnostics?.rtt != null ? diagnostics.rtt + ' ms' : '—'}</strong></div>
                <div><small>Combined transport rate</small><strong>{diagnostics ? bytes(diagnostics.throughput) + '/s' : '—'}</strong></div>
                <div><small>Bytes transmitted</small><strong>{diagnostics ? bytes(diagnostics.bytesSent) : '—'}</strong></div>
                <div><small>Bytes received</small><strong>{diagnostics ? bytes(diagnostics.bytesReceived) : '—'}</strong></div>
              </div>
              <div className="v2-info"><Info size={17}/><p>Direct (host) usually indicates nearby/local routing, but does not prove devices share Wi-Fi. A TURN relay indicates the connection is encrypted through a relay server. Metrics include WebRTC overhead, so they are not equal to application file throughput.</p></div>
            </>}
            {view === 'history' && <>
              <div className="v2-content-title"><div><span className="pane-label">THIS BROWSER</span><h2>Transfer history</h2><p>Only file metadata is remembered locally. No file contents are stored here.</p></div><Files size={25}/></div>
              {historyItems.length ? historyItems.map(h => <div className="v2-history" key={h.id}><span className="v2-file-icon">{React.createElement(iconFor(h.name))}</span>
                <div><strong>{h.name}</strong><small>{h.role === 'sender' ? 'Sent' : 'Received'} · {bytes(h.size)} · {new Date(h.at).toLocaleString()}</small></div><CheckCircle2 size={19} className="green-icon"/></div>) : <div className="v2-empty">Your verified transfers will appear here.</div>}
              {!!historyItems.length && <button className="secondary" onClick={() => setHistoryItems([])}>Clear local history</button>}
            </>}
            {view === 'settings' && <>
              <div className="v2-content-title"><div><span className="pane-label">PERSONALIZE</span><h2>Preferences</h2><p>Settings are stored in your current browser.</p></div><Settings2 size={25}/></div>
              <label className="v2-setting">Device nickname<input maxLength={32} value={prefs.name} onChange={e => setPref('name', e.target.value)}/></label>
              <label className="v2-setting">Appearance<select value={prefs.theme} onChange={e => setPref('theme', e.target.value)}><option value="light">Light</option><option value="dark">Dark</option></select></label>
              <div className="v2-info"><Info size={17}/><p>Device names are displayed only on this browser in this version. File contents are transmitted over WebRTC; neither the signaling server nor transfer history stores the files.</p></div>
            </>}
          </section>
        </div>
      </>}
    </main>
    <div className="shell v2-bottom-features"><div><LockKeyhole size={20}/><span><strong>Private transfers</strong><small>Files remain off our signaling server</small></span></div>
      <div><Gauge size={20}/><span><strong>Smart flow control</strong><small>256 KiB verified blocks</small></span></div>
      <div><CheckCircle2 size={20}/><span><strong>Integrity first</strong><small>Every block SHA-256 checked</small></span></div></div>
    <footer className="shell footer v2-footer"><span>© PeerDrop · Secure device-to-device sharing</span><a href="https://github.com/pb1803/peerdrop" target="_blank" rel="noopener noreferrer">Open source on GitHub ↗</a></footer>
    {notice && <div className="v2-notice" role="status"><span>{notice}</span><button onClick={() => setNotice('')} aria-label="Dismiss"><X size={16}/></button></div>}
  </div>;
}
createRoot(document.getElementById('root')).render(<App/>);
