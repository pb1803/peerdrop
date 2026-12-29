# PeerDrop testing

## Automated gates
```bash
npm install
npm run test:coverage
npm run build
npm run benchmark -- 8
npx playwright install chromium
npm run test:e2e
```

The Playwright test launches the built app locally and runs two Chromium browser
contexts: (1) room join and WebRTC handshake, (2) a real DataChannel small-file transfer
that produces a downloaded file. Browser tests use local loopback, not mobile data,
TURN, real phones, or high-latency networks.

The in-process benchmark is only a protocol performance regression test.
Its MiB/s number must NOT be used as an actual throughput marketing claim.

Node integration tests exercise verified blocks, a multi-file queue, zero-byte
files, invalid block rejection, and new-channel resume at a verified offset.

## Real device test matrix — operator verification required
- [ ] Desktop Chrome ↔ Android Chrome, same Wi-Fi
- [ ] Desktop Chrome Wi-Fi ↔ Android Chrome 5G
- [ ] iOS Safari ↔ desktop Chrome
- [ ] Restrictive network with dedicated TURN relay
- [ ] 50 MB, 100 MB and 300 MB received file
- [ ] 3 files queued with individual confirmations
- [ ] Pause, resume, cancel and interrupted network
- [ ] Resume after ICE renegotiation without browser refresh
- [ ] Browser reload: clear indication that transfer must restart
- [ ] Theme, keyboard navigation, contrast, mobile viewport usability

Record browser versions, device, route, file size, elapsed seconds and results.
No sensitive room codes, file names or private IPs in public reports.

## Quality thresholds
Automatic CI passing is necessary, not sufficient. Do not claim cross-browser
or cross-network reliability until physical tests are completed.
