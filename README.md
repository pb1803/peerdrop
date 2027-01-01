# PeerDrop — Verified P2P Transfers

[![CI](https://github.com/pb1803/peerdrop/actions/workflows/ci.yml/badge.svg)](https://github.com/pb1803/peerdrop/actions)

**Live application:** https://peerdrop-pb1803.onrender.com

PeerDrop transfers files between two browser devices using encrypted WebRTC DataChannels.
The Node.js WebSocket signaling server does not receive file bytes.

## New: distributed group sharing (v2.4)

Choose **Group sharing** from the homepage to create/join a temporary group of
up to five browsers. Files up to **24 MiB** are split into **64 KiB SHA-256 chunks**.
Any peer holding a verified chunk can send it to another member over encrypted
WebRTC. **IndexedDB** caches those chunks for deduplication and browser-reload
recovery when a seeder remains available.

Optional `REDIS_URL` mirrors TTL-based group presence; Redis is **not provisioned
in the current Render deployment** and does not provide multi-instance signaling.
The original two-device transfer remains unchanged.

See [distributed architecture](docs/ARCHITECTURE.md) and the live interactive
[How It Works guide](https://peerdrop-pb1803.onrender.com/how-it-works).

## What you can do
- Open **How it works** from the header to explore the interactive system architecture and protocol lifecycle
- Enable **Adaptive window (1–8 blocks)** or **Stop-and-wait (1 block)** in Network X-Ray and compare measured sender throughput for a real file
- Share a folder as a locally generated ZIP (nested paths preserved, 50 MiB input cap); the receiver extracts it after download
- Pair devices using a room link, short code or QR code
- Send multiple files sequentially with acceptance required by recipient
- Transfer using bounded 256 KiB SHA-256 verified blocks and 16 KiB WebRTC frames
- Receive files in memory up to 100 MiB; larger files require browser support for streamed saving
- Pause and resume a connected transfer, cancel transfers, inspect Network X-Ray stats\n- Compare the short peer verification code on both devices over a separate trusted channel before confidential transfers
- Reconnect and resume from last verified block **if both tabs remain open**
- View local transfer history and switch light/dark theme
- Install the PWA shell (requires internet/signaling for actual transfers)

## Quick start
Requires Node.js 20+.

```bash
git clone https://github.com/pb1803/peerdrop.git
cd peerdrop
npm install
npm run dev
```

Open http://localhost:5173. In another tab, create a room on one and join from the other.

## Tests
```bash
npm run test:coverage
npm run build
npm run benchmark -- 8
npx playwright install chromium
npm run test:e2e
```

The Chromium tests exercise two real browser tabs and a WebRTC download.
The protocol benchmark runs in-process and is **not real-network throughput**.

## Design and security
- Browser ↔ Node.js signaling: WebSocket over TCP/TLS
- Browser ↔ browser: WebRTC SCTP over DTLS, typically UDP
- ICE and STUN for direct paths; optional TURN relay for restrictive networks
- Room TTL: 30 minutes, 2 peers maximum, basic rate limits
- No permanent file storage or user accounts on server
- Per-block hash checks are not peer identity authentication

## Production networking caveat
A production TURN relay is **not currently provisioned**.
To enable Coturn-compatible TURN REST credentials, configure
`TURN_URLS` and `TURN_SHARED_SECRET` on the server's environment and
provision the actual relay with matching shared secret. Without this,
some internet/cellular/corporate network pairs will fail.

## Resume caveat
New-channel recovery is supported with both browser tabs still open, keeping
the sender's file object and receiver stream writer in memory. **Closing or
reloading either browser loses that state and the transfer must restart.**

Large file streaming depends on File System Access support on the receiving browser.
Phones may only receive smaller files in memory. The app has not been
independently audited or validated on all combinations of networks and browsers.

## Project documentation
- [Architecture](docs/ARCHITECTURE.md)
- [Testing and browser matrix](docs/TESTING.md)
- [Release operations](docs/RELEASE.md)
- [Security](SECURITY.md)
- [Changelog](CHANGELOG.md)
