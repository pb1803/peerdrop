import { nextWindow, validateAck, MIN_WINDOW, MAX_WINDOW } from './window-scheduler.js';
// PeerDrop protocol v2. Bounded 256 KiB blocks, verified before acknowledgement.
// Binary frames are limited to 16 KiB for WebRTC interoperability.
export const BLOCK_SIZE = 256 * 1024;
export const FRAME_SIZE = 16 * 1024;
export const MAX_FILE_SIZE = 2 * 1024 * 1024 * 1024;
export const MEMORY_LIMIT = 100 * 1024 * 1024;
export const MAX_QUEUE = 100;
export const bytes = value => {
  if (value < 1024) return value + ' B';
  const units = ['KB', 'MB', 'GB', 'TB'];
  let n = value / 1024, i = 0;
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
  return n.toFixed(n < 10 ? 1 : 0) + ' ' + units[i];
};
export async function hashBuffer(buffer) {
  const hash = await crypto.subtle.digest('SHA-256', buffer);
  return [...new Uint8Array(hash)].map(x => x.toString(16).padStart(2, '0')).join('');
}
export const safeFileName = name => typeof name === 'string' && name.length > 0 && name.length <= 255 &&
  !/[\\/\x00-\x1f]/.test(name) && name !== '.' && name !== '..';
export const validOffer = m => m?.v === 2 && typeof m.id === 'string' && /^[0-9a-f-]{20,40}$/i.test(m.id) &&
  safeFileName(m.name) && Number.isSafeInteger(m.size) && m.size >= 0 && m.size <= MAX_FILE_SIZE;
export const validBlock = m => m?.type === 'block' && Number.isSafeInteger(m.index) && m.index >= 0 &&
  Number.isSafeInteger(m.length) && m.length > 0 && m.length <= BLOCK_SIZE && /^[a-f0-9]{64}$/.test(m.hash);
export const canReceiveInMemory = size => size <= MEMORY_LIMIT;
export const nowMs = () => performance.now();
export async function pairingCode(first, second) {
  if (!/^[a-f0-9]{32}$/.test(first) || !/^[a-f0-9]{32}$/.test(second)) throw Error('Invalid pairing nonce');
  const digest = await hashBuffer(new TextEncoder().encode([first,second].sort().join(':')));
  return digest.slice(0,4).toUpperCase() + '-' + digest.slice(4,8).toUpperCase();
}

export function createTransferManager(emit = () => {}, options = {}) {
  let windowMode = options.windowMode === 'stop-and-wait' ? 'stop-and-wait' : 'adaptive';
  let observedRttMs = 100;
  let channel = null, active = null, queue = [], incoming = null, receivingChain = Promise.resolve(), pumping = false, sentAt = 0;
  let paused = false;
  let ackTimer = null;
  let channelGeneration = 0;
  let localPairingNonce = null, sawPairingNonce = false;
  const connected = () => channel?.readyState === 'open';
  const clearAckTimer = () => { if (ackTimer) clearTimeout(ackTimer); ackTimer = null; };
  const notify = (kind, extra = {}) => emit({ kind, ...extra });
  const control = m => {
    if (channel?.readyState !== 'open') return false;
    channel.send(JSON.stringify({ v: 2, ...m }));
    return true;
  };
  const progress = () => {
    if (!active) return;
    const offset = active.role === 'sender' ? active.offset : active.received;
    const elapsed = Math.max(.1, (nowMs() - (active.startedAt || nowMs())) / 1000);
    notify('progress', { id: active.id, name: active.name, role: active.role,
      size: active.size, offset, percent: active.size ? Math.round(100 * offset / active.size) : 100,
      speed: Math.round(offset / elapsed), paused, status: active.status,
      window: active.role === 'sender' ? active.window : undefined,
      inflight: active.role === 'sender' ? active.inflight?.size : undefined,
      scheduling: windowMode });
  };
  const clearActive = () => { clearAckTimer(); active = null; incoming = null; paused = false; pumping = false; };
  const offerNext = () => {
    if (active || !queue.length || !connected()) return;
    const file = queue.shift();
    notify('queue', { entries: queue.map(f => ({ name:f.name, size:f.size })) });
    active = { role: 'sender', file, id: crypto.randomUUID(), name: file.name, size: file.size,
      offset: 0, nextOffset:0, inflight:new Map(), window:windowMode === 'stop-and-wait'?1:2,
      status: 'awaiting', startedAt: nowMs(), awaitingAck: false };
    if (!control({ type: 'file-offer', id: active.id, name: file.name, size: file.size })) return;
    notify('offer-sent', { id: active.id, name: file.name, size: file.size, remaining: queue.length });
    progress();
  };
  async function waitForBackpressure() {
    while (channel?.readyState === 'open' && channel.bufferedAmount > 512 * 1024) {
      await new Promise((resolve, reject) => {
        const ch = channel;
        const timeout = setTimeout(() => { cleanup(); resolve(); }, 100);
        const onClose = () => { cleanup(); reject(Error('Data channel closed')); };
        const cleanup = () => { clearTimeout(timeout); ch.removeEventListener('close', onClose); };
        ch.addEventListener('close', onClose, { once: true });
      });
    }
    if (channel?.readyState !== 'open') throw Error('Peer connection lost');
  }
  async function pump() {
    if (pumping || paused || !active || active.role !== 'sender' ||
        active.status !== 'sending' || !connected()) return;
    pumping = true;
    const a=active, generation=channelGeneration;
    try {
      while (active===a && generation===channelGeneration && !paused && connected() &&
             a.status==='sending' && a.inflight.size < a.window && a.nextOffset < a.size) {
        const index=a.nextOffset;
        const segment=await a.file.slice(index,Math.min(index+BLOCK_SIZE,a.size)).arrayBuffer();
        if(active!==a || paused || generation!==channelGeneration) return;
        const hash=await hashBuffer(segment);
        if(active!==a || paused || generation!==channelGeneration) return;
        const data=new Uint8Array(segment);
        if(!control({type:'block',id:a.id,index,length:data.length,hash})) throw Error('Connection closed');
        a.inflight.set(index,{sentAt:nowMs(),length:data.length});
        a.nextOffset+=data.length;
        for(let i=0;i<data.length;i+=FRAME_SIZE){
          if(active!==a || generation!==channelGeneration) return;
          await waitForBackpressure();
          if(active!==a || generation!==channelGeneration) return;
          channel.send(data.subarray(i,Math.min(i+FRAME_SIZE,data.length)));
        }
        sentAt=nowMs();
        progress();
      }
      if(active===a && generation===channelGeneration && a.nextOffset===a.size &&
         a.inflight.size===0 && a.status==='sending') {
        control({type:'done',id:a.id,size:a.size});
        a.status='verifying';progress();
      }
      if(active===a && a.inflight.size>0 && generation===channelGeneration){
        clearAckTimer();
        ackTimer=setTimeout(()=>{
          if(active===a && generation===channelGeneration && a.inflight.size>0) {
            a.status='interrupted';notify('interrupted',{id:a.id,message:'Verified block acknowledgement timed out; reconnect the peer to retry.'});
          }
        },45000);
      }
    } catch(e){
      if(active===a && generation===channelGeneration){
        clearAckTimer();a.status='interrupted';
        notify('interrupted',{id:a.id,message:e.message});
      }
    } finally {
      pumping=false;
      if(active===a && generation===channelGeneration && !paused && a.status==='sending' &&
         a.inflight.size<a.window && (a.nextOffset<a.size || a.inflight.size===0)) queueMicrotask(()=>pump());
    }
  }
  async function consume(raw, epoch = channelGeneration) {
    if(epoch!==channelGeneration) return;
    let m;
    if (typeof raw === 'string') {
      try { m = JSON.parse(raw); } catch { return; }
      if (!m || m.v !== 2 || typeof m.type !== 'string') return;
      if (m.type === 'pairing-hello') {
        if (typeof m.nonce !== 'string' || !/^[a-f0-9]{32}$/.test(m.nonce) || !localPairingNonce) return;
        if (!sawPairingNonce) {
          sawPairingNonce = true;
          // Retransmit once to support channels that open before the other peer attaches listeners.
          control({type:'pairing-hello',nonce:localPairingNonce});
        }
        const code=await pairingCode(localPairingNonce,m.nonce);
        if(epoch!==channelGeneration) return;
        notify('pairing-code',{code});
        return;
      }
      if (m.type === 'file-offer') {
        // A reconnecting sender repeats the same offer. Receiver only resumes the original ID and metadata.
        if (validOffer(m) && active?.role === 'receiver' && active.id === m.id && active.name === m.name && active.size === m.size && active.status === 'interrupted') {
          active.block = null; active.status = 'receiving';
          control({ type:'accept', id:active.id, offset:active.received });
          notify('resumed', {id:active.id,offset:active.received,size:active.size}); progress(); return;
        }
        if (!validOffer(m) || active || incoming) { control({ type: 'decline', id: m.id }); return; }
        incoming = { id: m.id, name: m.name, size: m.size };
        notify('incoming', { ...incoming, canMemory: canReceiveInMemory(m.size) });
        return;
      }
      const a = active;
      if (!a || m.id !== a.id) return;
      if (m.type === 'accept' && a.role === 'sender' && (a.status === 'awaiting' || a.status === 'resuming')) {
        const offset = m.offset ?? 0;
        if (!Number.isSafeInteger(offset) || offset < 0 || offset > a.size || (offset % BLOCK_SIZE !== 0 && offset !== a.size)) { cancel('Invalid resume offset'); return; }
        a.offset = offset; a.nextOffset=offset; a.inflight.clear(); a.awaitingAck = false;
        a.status = 'sending'; a.startedAt = nowMs(); notify('accepted', { id: a.id, offset }); progress(); pump();
      } else if (m.type === 'decline' || m.type === 'cancel') {
        if (a.role === 'receiver' && a.writer) await a.writer.abort().catch(() => {});
        if(epoch!==channelGeneration) return;
        notify('cancelled', { id: a.id, message: m.type === 'decline' ? 'Recipient declined' : 'Transfer cancelled' });
        clearActive(); offerNext();
      } else if (m.type === 'pause' && a.role === 'receiver') {
        a.status = 'paused'; notify('peer-paused', { id: a.id }); progress();
      } else if (m.type === 'resume' && a.role === 'receiver') {
        a.status = 'receiving'; notify('peer-resumed', { id: a.id }); progress();
      } else if(m.type==='ack' && a.role==='sender') {
        if(!validateAck(m.offset,a.offset,a.size,BLOCK_SIZE) || m.offset>a.nextOffset) return;
        // WebRTC delivers ordered messages. Only acknowledge the next fully written block.
        const block=a.inflight.get(a.offset);
        if(!block || m.offset!==a.offset+block.length) return;
        const latency=nowMs()-block.sentAt;
        observedRttMs=0.8*observedRttMs+0.2*latency;
        a.inflight.delete(a.offset);a.offset=m.offset;clearAckTimer();
        if(windowMode==='adaptive') a.window=nextWindow({
          window:a.window,rttMs:observedRttMs,ackLatencyMs:latency,bufferedBytes:channel?.bufferedAmount||0
        });
        progress();
        if(!paused) pump();
      } else if (m.type === 'block' && a.role === 'receiver') {
        if (!validBlock(m) || a.block || m.index !== a.received ||
            m.length > a.size - a.received) { cancel('Invalid block metadata'); return; }
        a.block = { expected: m.length, hash: m.hash, chunks: [], length: 0 };
      } else if (m.type === 'done' && a.role === 'receiver') {
        if (a.block || a.received !== a.size) { cancel('Incomplete transfer'); return; }
        try {
          if(epoch!==channelGeneration) return;
          if (a.writer) await a.writer.close();
          if(epoch!==channelGeneration) return;
          if (!a.writer) {
            const blob = new Blob(a.chunks);
            const url = URL.createObjectURL(blob);
            const anchor = document.createElement('a'); anchor.href = url; anchor.download = a.name;
            document.body.append(anchor); anchor.click(); anchor.remove();
            setTimeout(() => URL.revokeObjectURL(url), 60000);
          }
          control({ type: 'verified', id: a.id });
          notify('complete', { id: a.id, name: a.name, size: a.size, role: 'receiver' });
          clearActive(); offerNext();
        } catch (e) { cancel(e.message); }
      } else if (m.type === 'verified' && a.role === 'sender' && a.status === 'verifying') {
        notify('complete', { id: a.id, name: a.name, size: a.size, role: 'sender' });
        clearActive(); offerNext();
      }
      return;
    }
    const a = active;
    if (!a || a.role !== 'receiver') return;
    if (!a.block) { cancel('Unexpected binary frame without block metadata'); return; }
    const chunk = raw instanceof ArrayBuffer ? raw : await raw.arrayBuffer();
    if(epoch!==channelGeneration || active!==a || !a.block) return;
    const b = a.block;
    if (!chunk.byteLength || chunk.byteLength > FRAME_SIZE || b.length + chunk.byteLength > b.expected) {
      cancel('Unexpected binary payload'); return;
    }
    b.chunks.push(chunk); b.length += chunk.byteLength;
    if (b.length === b.expected) {
      const buffer = await new Blob(b.chunks).arrayBuffer();
      const digest=await hashBuffer(buffer);
      if(epoch!==channelGeneration || active!==a || a.block!==b) return;
      if (digest !== b.hash) { cancel('File integrity check failed'); return; }
      try {
        if (a.writer) await a.writer.write(buffer);
        else a.chunks.push(buffer);
        if(epoch!==channelGeneration || active!==a || a.block!==b) return;
        a.received += b.expected; a.block = null;
        control({ type: 'ack', id: a.id, offset: a.received });
        progress();
      } catch (e) { cancel('Could not write received file: ' + e.message); }
    }
  }
  function cancel(reason = 'Transfer cancelled') {
    const a = active;
    if (a) {
      control({ type: 'cancel', id: a.id });
      if (a.writer) Promise.resolve(a.writer.abort()).catch(() => {});
      notify('cancelled', { id: a.id, message: reason });
      clearActive(); offerNext();
    } else if (incoming) {
      control({ type: 'decline', id: incoming.id }); incoming = null; notify('declined');
    }
  }
  return {
    attach(ch) {
      channelGeneration++;
      channel = ch;
      localPairingNonce = Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
      sawPairingNonce = false;
      receivingChain = Promise.resolve();
      const generation = channelGeneration;
      const reoffer = () => {
        control({type:'pairing-hello',nonce:localPairingNonce});
        if (active?.role === 'sender' && (active.status === 'interrupted' || active.status === 'resuming' || active.status === 'sending' || active.status === 'verifying')) {
          clearAckTimer(); active.awaitingAck = false; active.inflight?.clear(); active.nextOffset=active.offset; active.status = 'resuming';
          control({type:'file-offer',id:active.id,name:active.name,size:active.size});
          notify('resuming', {id:active.id,offset:active.offset});
        }
        notify('connected'); offerNext();
      };
      ch.binaryType = 'arraybuffer';
      ch.onmessage = ev => { if (generation !== channelGeneration) return; receivingChain = receivingChain.then(() => consume(ev.data,generation)).catch(e => {if(generation===channelGeneration)notify('error', { message: e.message })}); };
      ch.onopen = () => { if(generation === channelGeneration) reoffer(); };
      ch.onclose = () => {
        if(generation !== channelGeneration) return;
        clearAckTimer();
        if (active) { active.status='interrupted'; active.awaitingAck=false; active.inflight?.clear(); if(active.role==='sender') active.nextOffset=active.offset; active.block=null; notify('interrupted', { id: active.id, message: 'Peer disconnected. Reconnect to resume from the last verified block.' }); }
        notify('disconnected');
      };
      if (ch.readyState === 'open') reoffer();
    },
    enqueue(files) {
      const accepted = Array.from(files).filter(f => safeFileName(f.name) && f.size <= MAX_FILE_SIZE);
      const slots = Math.max(0, MAX_QUEUE - queue.length);
      queue.push(...accepted.slice(0, slots));
      notify('queue', { entries: queue.map(x => ({ name: x.name, size: x.size })) });
      offerNext();
      return { added: Math.min(accepted.length, slots), rejected: files.length - Math.min(accepted.length, slots) };
    },
    async accept(writer = null) {
      if (!incoming || active) return;
      if (incoming.size > MEMORY_LIMIT && !writer) {
        notify('error', { message: 'Files above 100 MB require a browser with Save File support.' }); return;
      }
      active = { ...incoming, role: 'receiver', writer, chunks: writer ? null : [], received: 0,
        block: null, status: 'receiving', startedAt: nowMs() };
      incoming = null;
      control({ type: 'accept', id: active.id, offset:0 });
      progress();
    },
    decline() { if (incoming) { control({ type: 'decline', id: incoming.id }); incoming = null; notify('declined'); } },
    pause() {
      if (!active || active.role !== 'sender' || paused) return;
      paused = true; active.status = 'paused'; progress();
    },
    resume() {
      if (!active || active.role !== 'sender' || !paused) return;
      paused = false; active.status = 'sending'; progress(); pump();
    },
    cancel,
    setWindowMode(mode) {
      windowMode=mode==='stop-and-wait'?'stop-and-wait':'adaptive';
      if(active?.role==='sender') {active.window=windowMode==='stop-and-wait'?1:Math.max(2,active.window);progress();pump();}
    },
    suspend() {
      channelGeneration++;
      clearAckTimer();
      if (active) { active.status='interrupted'; active.awaitingAck=false; active.inflight?.clear(); if(active.role==='sender') active.nextOffset=active.offset; active.block=null; notify('interrupted', { id: active.id, message:'Connection interrupted; waiting to resume.' }); }
      channel=null; pumping=false; localPairingNonce=null; sawPairingNonce=false;
    },
    disconnect() {
      if (active?.writer) active.writer.abort().catch(() => {});
      channelGeneration++; clearAckTimer(); channel = null; localPairingNonce=null; sawPairingNonce=false; active = null; queue = []; incoming = null; paused = false; pumping = false;
    },
    getState() { return { active: active && { id: active.id, name: active.name, status: active.status, window: active.window, offset:active.offset }, waiting: !!incoming, queued: queue.length, mode: windowMode }; }
  };
}
