# PeerDrop

**Send files, not worries.** PeerDrop is a responsive, room-based, browser-to-browser file sharing application powered by WebRTC DataChannels. The signaling server **never receives file contents**.

## Features

- One-click room creation and 6-character invite codes
- Direct peer-to-peer file transfer and live progress
- Explicit accept/decline before sending a file
- SHA-256 verification after receipt
- 16 KiB chunk streaming with backpressure, 100 MiB file cap
- No accounts, no server-side file storage, rooms automatically expire
- Shareable room links, responsive drag-and-drop interface
- Room capacity, rate limiting, heartbeat, WebSocket origin checks
- Built-in health endpoint, tests, GitHub Actions CI and Render blueprint

## Local development

Requires Node.js 20+.

```bash
git clone https://github.com/pb1803/peerdrop.git
cd peerdrop
npm install
npm run dev
```

Open **http://localhost:5173** in two browsers or tabs. Create a room in one, join from the other, then select a file to transfer. For production: `npm run build && npm start`, then open **http://localhost:3001**.

```bash
npm test
npm run build
```

## Architecture

```text
 Browser A ---- WebSocket signaling ----> Node.js server <---- signaling ---- Browser B
     |                                                                  |
     +---------------------- WebRTC DataChannel ------------------------+
               File metadata, chunks, acknowledgments and SHA-256
```

The server stores only two WebSocket connections per temporary room, and relays SDP/ICE messages; data moves between browser peers. WebRTC uses DTLS encryption in transit. The final SHA-256 is used for corruption detection, **not to authenticate an untrusted peer**; share codes only with intended recipients. Sender hashes the file before sending, and receiver hashes after download.

## Production deployment

The repository contains `render.yaml` for a single Render Node web service. Deploy with Render's Blueprint workflow, and set `PUBLIC_ORIGIN=https://YOUR-DOMAIN` if proxying or changing host headers. Production requires HTTPS (and WSS) for WebRTC APIs.

**Network caveat:** This project includes Google's public STUN server for ICE discovery. STUN alone does *not* guarantee connectivity across symmetric NAT, restrictive corporate networks, or certain cellular networks. For reliable connections across all networks, configure a TURN service in `src/main.jsx` using credentials issued by a trusted TURN provider. TURN relays encrypted WebRTC traffic, which means it is not always a strictly direct path; the signaling server still does not store file contents.

**Hosting caveat:** Free instances can sleep; the first connection may be delayed after inactivity. Use always-on hosting for production availability. One process keeps rooms in memory: scaling to multiple signaling instances requires shared room state and sticky connections or a distributed signaling layer.

## Limits and security notes

- **One peer pair per room**, one active transfer at a time.
- **100 MiB max file size**, enforced by sender and receiver; the receiving browser holds file chunks in memory. Do not use for large-scale or archival storage.
- No file content on the server; no account or long-term identity system.
- Join codes are access tokens: anyone possessing a code can join while a slot remains.
- No persistent transfer history or resumable transfer after a disconnected peer.
- Verify a remote peer's identity out of band when confidentiality is critical.
- Never treat SHA-256 alone as end-to-end peer authentication.
- Rooms expire 30 minutes after creation; create a new room for a fresh session.

## Technical stack

React, Vite, Lucide icons, Node.js, ws, WebRTC DataChannels, Web Crypto SHA-256, GitHub Actions.

## Resume direction

Demonstrable browser networking and signaling, ICE/SDP exchange, congestion/backpressure handling, integrity verification, UI state machines, event-driven server cleanup and integration tests. Benchmark transfer speeds and reliability on multiple network types before claiming measured performance.
