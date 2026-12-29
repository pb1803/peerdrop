# Verification and benchmark methodology

## CI matrix
GitHub Actions runs Node.js tests on Node 22, a Vite production build, and an automated protocol loopback benchmark. Test artifacts should be treated as automated checks, not proof that real WebRTC paths and mobile browsers work.

```bash
npm install
npm run check
npm run benchmark -- 8
```

Benchmark CLI outputs JSON with an explicit `in-process-protocol-only` label. It exercises file block slicing, SHA-256, framing and ACKs in one JS process. **Do not quote it as real-world throughput.**

## Real browser acceptance matrix

| Case | Steps | Expected |
|---|---|---|
| Same Wi-Fi | laptop Chrome to phone browser, 3 photos | all downloaded, SHA-256 blocks accepted |
| Different networks | laptop Wi-Fi / mobile 5G | path established or documented STUN limitation |
| TURN | temporarily force relay via ICE transport policy (test deployment) | Network X-Ray reports TURN relayed |
| Zero byte | send empty file | completes and downloads |
| Multiple files | queue 5 files | sequential offers, all accepted |
| Large file | 300 MB to Chrome/Edge desktop | streamed to disk, memory remains bounded |
| Mobile large file | 300 MB to unsupported browser | explicit limitation, no crash |
| Pause | pause during 20 MB transfer | finishes current block, waits before next |
| Cancel | cancel before and after first block | no completed file is reported |
| Disconnect | switch off mobile connectivity | interrupted status, no false completion |
| Expiry | wait >30 min | room expires and new code required |
| Abuse | >12 join/create attempts over WebSocket | rate-limit errors; counters increased |
| UI | phone portrait, tablet, laptop | controls usable with keyboard, light/dark legible |

Log each manual result with device/browser versions, file size, network, route (direct/TURN), elapsed time, peak memory if measurable, and failure reproduction. Do not put personal IPs or sensitive filenames into public bug reports.

### Example local benchmark record

```text
Date:
Sender device/browser:
Receiver device/browser:
Connection topology:
ICE route:
File size / type:
Duration:
Rate (MiB/s):
Peak receiver memory (if available):
Result / errors:
```

### Regression gate
CI success + successful physical-device transfer + no unexpected behavior in Network X-Ray before tagging a stable release.
