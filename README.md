# PeerDrop — private browser-to-browser file sharing

[![CI](https://github.com/pb1803/peerdrop/actions/workflows/ci.yml/badge.svg)](https://github.com/pb1803/peerdrop/actions)
**Live app:** https://peerdrop-pb1803.onrender.com

PeerDrop transfers files directly between browsers over **WebRTC DataChannels** with a Node.js WebSocket signaling server. **No file content goes through the signaling server.** A TURN server, when configured and needed, relays WebRTC-encrypted traffic.

## v2 features

- Room invites via six-character code, share link, or QR code
- Responsive UI with light/dark modes, mobile-first device pairing and device nickname
- **Multiple-file queue**: up to 100 entries, transferred sequentially
- **Verified streaming blocks**: 256 KiB block SHA-256 digests, 16 KiB transport frames and acknowledgement-driven flow control
- **Up to 2 GiB per file**, with important platform limitations: over 100 MiB requires the receiving browser to support `showSaveFilePicker()` and streamed filesystem writes
- Pause and resume **within an active connection**, cancel, status, progress and transfer speed
- WebRTC connection stats (direct/relay path, protocol, round-trip time, raw transport bytes)
- Browser-local transfer history (only metadata; never file content)
- Optional short-lived TURN REST API credentials (requires Coturn-compatible TURN shared secret)
- PWA manifest/service worker with offline shell; transfers themselves require connectivity
- Room TTL, rate limits, origin validation, basic schema checks, CI and automated tests

## Quick start

Requires Node.js 20+.

```bash
git clone https://github.com/pb1803/peerdrop.git
cd peerdrop
npm install
npm run dev
```

Open http://localhost:5173 on two browser tabs. Create a room, enter the code on the second, choose files, and accept/save on the receiving side.

Production build:

```bash
npm run check
npm start
```

After building, the server serves the UI and signaling at http://localhost:3001.

## Connection architecture

```text
 Browser A ==== WebSocket signaling ==== Node server ==== signaling ==== Browser B
     |                                                                  |
     +============= WebRTC SCTP/DTLS data channel ======================+
        Chunk metadata --> binary frames --> verified block --> ACK
```

ICE negotiates the peer path. STUN is configured by default. **STUN-only does not guarantee cross-network connectivity.**

### TURN deployment (recommended for reliability)

Provision a trusted TURN service compatible with Coturn REST shared-secret credentials. Set these environment variables **only on the server**:

```text
TURN_URLS=turn:relay.example.com:3478?transport=udp,turns:relay.example.com:5349?transport=tcp
TURN_SHARED_SECRET=<long random shared secret matching Coturn static-auth-secret>
PUBLIC_ORIGIN=https://peerdrop-pb1803.onrender.com
```

PeerDrop's `GET /api/ice-config` produces short-lived HMAC-based username/credential pairs. Never put the shared secret in the browser bundle. The Render web service does **not** itself provide a UDP TURN relay. You must provision one separately and allow necessary UDP/TCP ports. Check Network X-Ray to see whether a TURN relay is actually used.

## Transfer protocol v2

1. Sender offers metadata (name, size, random id), receiver explicitly accepts.
2. Sender reads one 256 KiB block via `File.slice().arrayBuffer()`, hashes it, and sends the block descriptor.
3. Sender transmits ordered 16 KiB binary frames with bounded WebRTC buffered amount.
4. Receiver checks the assembled block length and SHA-256. If valid, it writes the block and sends an offset acknowledgement.
5. Sender advances **only after** block ACK, then sends next block.
6. Receiver checks final byte length and closes the file; sender waits for the receiver's verified confirmation.
7. Next queued file starts.

Integrity hashes detect accidental corruption, but **do not authenticate the identity of an unknown peer**. Verify recipients out of band when confidentiality matters.

### Platform limitations and known follow-ups

- Streaming save requires File System Access API `showSaveFilePicker()` (commonly Chrome/Edge desktop); phones and Safari may use in-memory downloads up to **100 MiB** only.
- No full transfer persistence or resume across refresh/reconnect yet. Pause/resume works while the data channel stays connected. ICE restart is attempted after ICE failure; an interrupted transfer still requires retry.
- File batches are sequential; no folder hierarchy preservation or ZIP packaging.
- Same-Wi-Fi transfer was manually verified for v1. v2 requires new two-device manual validation across networks.
- Two devices per temporary room; room expires 30 minutes after creation, including during long transfers.
- History is local to browser and stores file names, size, timestamp and direction only.
- Room link is effectively an invitation credential. Peer identity is **not yet cryptographically authenticated**.
- Browser PWA shell can load offline, but neither signaling nor transfers work offline without a local signaling service.

## Testing

```bash
npm run check
```

For manual release verification test: laptop ↔ mobile over Wi-Fi; Wi-Fi ↔ 5G; two distant networks with TURN; zero-byte file; 1-byte file; multi-file queue; file above 100 MiB with streamed saving; pause/resume/cancel; network disconnect and reconnect; refresh during transfer; 30-min expiry; concurrent join rejection.

## Production

`render.yaml` configures a single Render Node service with an HTTP health endpoint. Production UI needs HTTPS for Web Crypto and File System Access. Room state stays in memory; scaling to more signaling instances requires shared room coordination.

## Engineering topics

Computer networks (WebRTC, ICE, NAT traversal, SCTP/DTLS), streaming I/O, backpressure, hashing, state machines, REST-style ephemeral TURN credentials, real-time metrics, responsive frontend, tests and CI/CD.

Do not claim measured speed improvements or universal NAT support until benchmarked on representative devices and networks.
