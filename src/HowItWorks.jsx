import React,{useState} from 'react';
import {ArrowLeft,ArrowRight,Play,Pause,RotateCcw,Network,ShieldCheck,HardDrive,Activity,Globe2,Server,Monitor,Smartphone,Files,Info} from 'lucide-react';
import './how-it-works.css';

const steps=[
  {title:'Create & join',subtitle:'Room discovery',description:'Both browser clients connect to the Render-hosted Node.js signaling service using WSS over TCP/TLS. A temporary six-character room code introduces the peers.',path:'signaling',stack:['WebSocket','TCP + TLS','Node.js']},
  {title:'Negotiate a route',subtitle:'ICE + NAT traversal',description:'The browsers exchange SDP offers, answers and ICE candidates through the signaling service. STUN helps discover network paths; configured TURN can relay encrypted traffic where needed.',path:'signaling',stack:['SDP','ICE','STUN / TURN']},
  {title:'Connect peers',subtitle:'Encrypted WebRTC DataChannel',description:'WebRTC establishes an encrypted transport between the browsers. File bytes travel over a DataChannel using SCTP over DTLS, typically on UDP. The Render signaling server does not forward file content.',path:'data',stack:['WebRTC','DTLS','SCTP / UDP']},
  {title:'Stream file blocks',subtitle:'Custom application-layer protocol',description:'PeerDrop sends a file offer. After the receiver accepts, the sender slices the file into 256 KiB SHA-256 verified blocks and streams 16 KiB frames with a bounded adaptive in-flight window.',path:'data',stack:['Block pipeline','Backpressure','SHA-256']},
  {title:'Verify & acknowledge',subtitle:'Integrity and flow control',description:'The receiver verifies each block digest and writes the bytes. It sends the next verified offset; PeerDrop adjusts its application-level window using acknowledgement latency and buffer pressure.',path:'data',stack:['ACK offsets','Adaptive window','Filesystem API']},
  {title:'Recover or finish',subtitle:'Reliable delivery',description:'On a transient disconnect the tabs retain verified offsets and retry after a new DataChannel forms. Once the receiver completes the file it sends a final verified message. Refresh recovery requires extra browser storage permissions.',path:'data',stack:['Resume','Final verification','PWA']}
];
export default function HowItWorks({onBack}){
  const [step,setStep]=useState(0);
  const [mode,setMode]=useState('architecture');
  const [swarmStep,setSwarmStep]=useState(0);
  const swarmSteps=[
   {title:'Create a group',detail:'Five browsers maximum. Render forwards SDP and ICE candidate messages; file bytes never travel through Render.',stack:'WebSocket / TCP / group room'},
   {title:'Negotiate a mesh',detail:'Existing participants establish individual WebRTC connections with the newcomer. Peers can share data with multiple receivers.',stack:'ICE / STUN / WebRTC / DTLS'},
   {title:'Advertise content hashes',detail:'The sender divides its file into 64 KiB chunks and shares a SHA-256 manifest. Each peer advertises which pieces it has.',stack:'SHA-256 / content-addressed chunks'},
   {title:'Request missing pieces',detail:'Each receiver requests pieces from available sources. Verified recipients also advertise pieces and can redistribute them to later peers.',stack:'Multi-source scheduling / HAVE / WANT'},
   {title:'Resume and deduplicate',detail:'IndexedDB saves verified chunks under their hashes. After a reload and reconnect, peers reuse cached bytes and request only missing pieces.',stack:'IndexedDB / persistent checkpoints'},
   {title:'Optional Redis presence',detail:'When REDIS_URL is configured, the signaling process mirrors expiring group counts to Redis. In this release it does not distribute WebRTC signaling across backend replicas.',stack:'Redis / TTL / ephemeral state'}
  ];
  const current=steps[step];
  const n=(id,x,y,title,caption,active)=> <g key={id} transform={`translate(${x},${y})`}>
    <rect width="190" height="83" rx="14" fill={active?'#eaf2ff':'#fff'} stroke={active?'#4079f2':'#cfd9e8'} strokeWidth={active?2.5:1.3}/>
    <circle cx="27" cy="27" r="11" fill={active?'#4079f2':'#8ca3c9'}/><text x="27" y="31" textAnchor="middle" fill="white" fontSize="11">{id}</text>
    <text x="46" y="31" fill="#1b3053" fontWeight="700" fontSize="14">{title}</text>
    <text x="17" y="58" fill="#61728e" fontSize="11">{caption}</text>
  </g>;
  return <div className="how-shell">
    <div className="how-top"><button className="how-back" onClick={onBack}><ArrowLeft size={17}/> Back to PeerDrop</button><span>PROJECT ENGINEERING / v2.4</span></div>
    <div className="how-hero"><span className="how-eyebrow">BEHIND THE CONNECTION</span><h1>Multiple devices. <em>Direct connections.</em></h1><p>Follow a real file transfer from pairing to verified delivery. Explore the network architecture, protocol stack and reliability design.</p></div>
    <div className="how-tabs" role="tablist" aria-label="Architecture view">
      <button role="tab" aria-selected={mode==='architecture'} className={mode==='architecture'?'chosen':''} onClick={()=>setMode('architecture')}><Network size={16}/> Architecture</button>
      <button role="tab" aria-selected={mode==='protocol'} className={mode==='protocol'?'chosen':''} onClick={()=>setMode('protocol')}><Activity size={16}/> Transfer protocol</button>
      <button role="tab" aria-selected={mode==='swarm'} className={mode==='swarm'?'chosen':''} onClick={()=>setMode('swarm')}><Network size={16}/> Distributed group sharing</button>
    </div>
    {mode==='architecture'?<div className="how-card">
      <div className="how-cardtop"><div><strong>Interactive network architecture</strong><small>Step {step+1} of {steps.length} · {current.subtitle}</small></div><span className="how-counter">0{step+1} / 0{steps.length}</span></div>
      <svg viewBox="0 0 740 345" role="img" aria-label="PeerDrop architecture showing both clients connected to Render for signaling and directly to one another for file data">
        <defs><marker id="howArrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 10 5 0 10Z" fill="#437bf2"/></marker><marker id="howGreen" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 10 5 0 10Z" fill="#20a385"/></marker></defs>
        {n('A',15,27,'Sender browser','React · File API',true)}
        {n('S',275,27,'Render signaling','Node.js · WebSocket',current.path==='signaling')}
        {n('B',535,27,'Receiver browser','React · File API',true)}
        <path d="M205 65H275 M465 65H535" fill="none" stroke="#437bf2" strokeWidth={current.path==='signaling'?4:2} strokeDasharray="8 6" markerEnd="url(#howArrow)" opacity={current.path==='signaling'?1:.5}/>
        <text x="240" y="52" fill="#406699" textAnchor="middle" fontSize="11">WSS</text><text x="500" y="52" fill="#406699" textAnchor="middle" fontSize="11">WSS</text>
        <path d="M110 110 V252 H630 V110" stroke="#20a385" strokeWidth={current.path==='data'?5:2} fill="none" strokeLinecap="round" markerEnd="url(#howGreen)" opacity={current.path==='data'?1:.4}/>
        <rect x="242" y="204" width="256" height="85" rx="16" fill="#edfcf6" stroke="#8ed7bb"/>
        <text x="370" y="232" textAnchor="middle" fontWeight="700" fill="#197c66" fontSize="15">Encrypted WebRTC path</text>
        <text x="370" y="250" textAnchor="middle" fill="#3d806f" fontSize="12">SCTP → DTLS → UDP*</text>
        <text x="370" y="268" textAnchor="middle" fill="#3d806f" fontSize="10">File bytes never pass through Render</text>
        <rect x="279" y="125" width="182" height="40" rx="10" fill="#f3f5f9" stroke="#d9dfeb"/>
        <text x="370" y="142" textAnchor="middle" fontSize="11" fill="#50647f">STUN · network discovery</text>
        <text x="370" y="155" textAnchor="middle" fontSize="10" fill="#77879e">TURN optional, not provisioned</text>
        <text x="370" y="327" textAnchor="middle" fill="#7c8ba1" fontSize="11">Dashed blue = connection setup   ·   Green = encrypted file transfer</text>
      </svg>
      <div className="how-stepbody"><div><span className="how-eyebrow">STAGE 0{step+1}</span><h2>{current.title}</h2><p>{current.description}</p><div className="how-pills">{current.stack.map(t=><span key={t}>{t}</span>)}</div></div><div className="how-controls"><button onClick={()=>setStep(Math.max(0,step-1))} disabled={step===0} aria-label="Previous step"><ArrowLeft size={18}/></button><button className="how-next" onClick={()=>setStep(step===steps.length-1?0:step+1)}>{step===steps.length-1?'Replay':'Next stage'}<ArrowRight size={16}/></button></div></div>
    </div>:mode==='swarm'?<div className="how-card">
      <div className="how-cardtop"><div><strong>Interactive distributed group architecture</strong><small>Step {swarmStep+1} of 6 · WebRTC mesh + content-addressed chunks</small></div><span className="how-counter">0{swarmStep+1} / 06</span></div>
      <svg viewBox="0 0 740 340" role="img" aria-label="Group sharing architecture with four peers linked by WebRTC and a signaling server and IndexedDB per browser">
       <defs><marker id="meshArrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0 L10 5 L0 10 Z" fill="#19a381"/></marker></defs>
       <rect x="263" y="12" width="214" height="64" rx="14" fill="#edf2ff" stroke="#88a7f1"/><text x="370" y="38" fontSize="15" textAnchor="middle" fill="#234878" fontWeight="700">Render · signaling</text><text x="370" y="56" fontSize="11" textAnchor="middle" fill="#48678e">WSS / SDP / ICE only</text>
       {[{x:40,y:129,n:'Peer A',d:'Source + IndexedDB'},{x:480,y:129,n:'Peer B',d:'Verified chunks'},{x:40,y:256,n:'Peer C',d:'Seeding chunks'},{x:480,y:256,n:'Peer D',d:'Resume + dedup'}].map((p,i)=><g key={i}><rect x={p.x} y={p.y} width="220" height="66" rx="14" fill={swarmStep>=2?'#eafaf3':'#f3f6fc'} stroke={swarmStep>=2?'#76cbaa':'#a8b9d2'}/><text x={p.x+110} y={p.y+27} fontSize="14" fontWeight="700" fill="#23436b" textAnchor="middle">{p.n}</text><text x={p.x+110} y={p.y+47} fontSize="11" fill="#627d94" textAnchor="middle">{p.d}</text></g>)}
       <path d="M370 76 V100 H150 V129 M370 100 H590 V129 M370 100 V225 H150 V256 M370 225 H590 V256" fill="none" stroke="#6386d6" strokeDasharray="5 5" strokeWidth="2" opacity={swarmStep<2?1:.28}/>
       <path d="M260 162 H480 M260 282 H480 M150 195 V256 M590 195 V256 M260 189 L480 256 M480 189 L260 256" fill="none" stroke="#19a381" strokeWidth={swarmStep>=2?3:1} strokeDasharray={swarmStep>=3?'0':'5 5'} markerEnd="url(#meshArrow)" opacity={swarmStep>=1?1:.18}/>
       <text x="370" y="319" fontSize="12" textAnchor="middle" fill="#6686a4">Blue dashed = signaling · Green = encrypted peer-to-peer chunk exchange</text>
      </svg>
      <div className="how-stepbody"><div><span className="how-eyebrow">SWARM STAGE 0{swarmStep+1}</span><h2>{swarmSteps[swarmStep].title}</h2><p>{swarmSteps[swarmStep].detail}</p><div className="how-pills"><span>{swarmSteps[swarmStep].stack}</span></div></div><div className="how-controls"><button aria-label="Previous group step" disabled={!swarmStep} onClick={()=>setSwarmStep(Math.max(0,swarmStep-1))}><ArrowLeft/></button><button className="how-next" onClick={()=>setSwarmStep((swarmStep+1)%swarmSteps.length)}>{swarmStep===5?'Replay':'Next stage'} <ArrowRight size={16}/></button></div></div>
     </div>:<div className="how-card"><div className="how-cardtop"><div><strong>Application-level file transfer</strong><small>WebRTC reliably orders and retransmits transport packets; PeerDrop schedules verified file blocks.</small></div></div>
      <div className="how-blockflow"><div><Files size={26}/><strong>File offer</strong><small>name + size</small></div><ArrowRight/><div><Network size={26}/><strong>Window scheduler</strong><small>1–8 in-flight blocks</small></div><ArrowRight/><div><ShieldCheck size={26}/><strong>SHA-256 check</strong><small>256 KiB blocks</small></div><ArrowRight/><div><HardDrive size={26}/><strong>Verified write</strong><small>ACK next offset</small></div></div>
      <p className="how-copy">The receiver verifies and acknowledges each block; the sender controls its application-level pipeline. The adaptive window grows when acknowledgements are timely and buffers are healthy, and shrinks under buffer pressure. This is <strong>not a custom TCP implementation</strong>; WebRTC/SCTP already handles network-level reliability.</p>
      <div className="how-detail-grid"><div><strong>256 KiB</strong><span>Integrity block size</span></div><div><strong>16 KiB</strong><span>DataChannel frame</span></div><div><strong>1–8</strong><span>Adaptive in-flight window</span></div><div><strong>SHA-256</strong><span>Per-block corruption check</span></div></div>
    </div>}
    <div className="how-info-grid"><article><Globe2/><h3>Different cities?</h3><p>Yes, when ICE finds a direct route. Restrictive networks need a configured TURN service; PeerDrop currently has STUN only.</p></article><article><Server/><h3>What does Render do?</h3><p>Room codes, WebSocket signaling, SDP and ICE exchange. It does not store or forward file contents.</p></article><article><ShieldCheck/><h3>What is the USP?</h3><p>Verified streaming protocol, bounded adaptive scheduling, reconnect checkpoints, network diagnostics and automated WebRTC tests.</p></article></div>
    <p className="how-disclaimer">This diagram is conceptual. Actual network routing varies by ICE candidate selection; peer identity is not independently audited. TURN may relay encrypted traffic when configured.</p>
  </div>
}
