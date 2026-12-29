# Security policy and threat model

## Reporting

Please report sensitive issues privately using GitHub's **Report a vulnerability** feature (Security tab) when available. Do not publish private room codes, file contents or peer addresses in public issues.

## What PeerDrop protects

- WebRTC DataChannels use DTLS in transit.
- Server does not receive file contents; STUN and TURN configuration are limited to connectivity.
- Receiving a file requires explicit user acceptance.
- Receiver validates per-block SHA-256 and file length before acknowledging.
- Signaling uses WebSocket origin checks, room caps, per-connection and per-source-IP admission/rate limits, message size limits and role validation.
- Short-lived Coturn REST credentials are generated server-side when a shared secret is supplied.
- No persistent remote file database. Client history stores only file metadata in localStorage.

## What PeerDrop does NOT protect yet

- A six-character room code is a bearer invitation; an attacker who knows it may race the intended recipient. Out-of-band verification is required.
- Per-block SHA-256 is **not peer authentication** and should not be marketed as such.
- Traffic through TURN is encrypted end to end by WebRTC, but TURN operator can observe traffic metadata.
- File names, transfer history and timestamps are visible to users of the local browser profile.
- Browser memory consumption for downloads is bounded by the in-memory 100 MiB cap, but hardware/back-end behavior varies.
- Rate limiting is **in-process and keyed to socket remote address**; users behind shared proxies may share a bucket. At internet scale use a trusted reverse proxy or shared rate limiter.
- No cryptographically authenticated pairing, no resumable transfer after refresh, no file malware scanning and no multi-instance room coordination.

## Deployment and secrets

Use HTTPS/WSS. Store `TURN_SHARED_SECRET` in your hosting provider's encrypted environment settings, never source control. Rotate leaked secrets. Restrict TURN relay ports and monitor resource consumption. Do not put TURN shared secrets in `VITE_*` environment variables. Never expose raw ICE candidates, private IP addresses, session codes or peer identifiers in logs.

## Operational recommendation

Treat PeerDrop as a privacy-focused open-source application, not a formally audited secure messenger. Avoid claiming regulatory compliance or independently audited end-to-end identity authentication.
