# PeerDrop 2.2 release readiness

## Deployment
Render service: `peerdrop-pb1803` (Singapore), one Node.js service, GitHub main auto-deploy.
Public app: https://peerdrop-pb1803.onrender.com

## Release verification gates
1. Node unit + integration tests pass.
2. Production Vite build completes.
3. Protocol simulation benchmark passes; its speed is NOT real network speed.
4. Chromium browser E2E: create/join, WebRTC transfer and verified download.
5. Security tests and runtime dependency audit pass.
6. Render confirms the new commit is live.
7. Physical mobile/desktop tests on real networks still require user-operated devices.

## TURN deployment
A TURN relay is **not included** in Render and is **not automatically provisioned**.
Configure `TURN_URLS` and `TURN_SHARED_SECRET` only after provisioning a Coturn-compatible
relay and securing its ports and billing. Verify `GET /ready` reports `turnConfigured:true`.
Verify `Network X-Ray` reports **TURN relayed** from a restricted network. Existing
STUN-only peers may connect over mobile data, but cross-network reliability is not guaranteed.

## Transfer recovery
Protocol v2.2 retains the active File and receiver's stream writer **while the browser
tabs remain open**, allowing a new peer DataChannel to renegotiate the last verified
256 KiB offset. Sender never trusts a resume offset outside its file or off the
verified block boundary. It does **not** survive closing/reloading either browser
tab. A transfer interrupted by a complete browser close must be started again.

## Rollback
Use Render's existing deployment history to redeploy last known-good commit
`dd72ec2`, or `4ed893a` if needed. Always retest a browser transfer after rollback.

## Release blockers for an externally audited production grade release
- Dedicated externally hosted TURN relay and measured cross-network validation.
- Physical iOS Safari / Android Chrome / desktop browser matrix.
- Recovering sender file access and receiver bytes across browser reloads.
- Cryptographic peer-identity verification (room codes alone are bearer credentials).
- Independent security audit and sustained performance telemetry.

## v2.3 engineering improvements (candidate)
- Adaptive 1–8 in-flight verified-block application scheduling, versus selectable stop-and-wait. SCTP itself remains the transport reliability implementation.
- Live benchmark comparison based on real sender-side transfer timings on the same pair of browsers; no measured speedup may be claimed before reproducible runs on the same file and network.
- Locally assembled ZIP for folder selection; preserves nested relative paths but currently limited to 50 MiB of input and requires browser directory-picker support. Folder contents never pass through signaling.
- Interactive architecture guide at `/how-it-works` with clickable step-through and protocol tab.
- Transient reconnect recovery still requires both tabs to remain open. Browser-refresh persistent recovery is not production ready.
- TURN infrastructure remains external and unprovisioned; iOS/Android physical browser matrix remains unverified.

## v2.4 — group mode candidate

- Independent WebRTC mesh group mode, maximum 5 devices. No change to the legacy two-peer path.
- Hash-addressed 64 KiB verified pieces, request-from-any-peer scheduling, peer-to-peer piece redistribution.
- IndexedDB cache for persistent verified chunks, cross-transfer dedup, browser reload recovery while group seeders remain available.
- Optional Redis group-presence TTL, configured only with actual REDIS_URL (not configured on the public Render instance).
- Browser test suite includes actual 3-browser group sharing and IndexedDB resume.
- Security: room-code bearer credentials. No end-user identity verification for group recipients.
- Not provided: public/global DHT, multi-host distributed signaling, always-available remote persistence, guaranteed restrictive-NAT traversal without TURN, mobile cross-network validation.
