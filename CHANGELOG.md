# Changelog

## 2.2.0 — December 29, 2026
- Retain active transfer checkpoints while the tab stays open across peer reconnection.
- Negotiate verified receiver byte offset on a newly established data channel.
- Guard asynchronous sender work against stale channel generations.
- Add browser end-to-end tests using Chromium / real WebRTC DataChannels.
- Display an out-of-band comparison code derived from fresh peer nonce exchange; users must compare it independently.\n- Document the distinct limitations of transient recovery and browser reload.
- Add updated browser testing and operational release checklists.

## 2.1.0 — December 29, 2026
- Signaling and transfer validation, basic metrics and logging.
- Protocol integration tests and deterministic in-process benchmark.
- Architecture, security documentation, deployment checklist.

## 2.0.0 — December 29, 2026
- Streaming verified blocks, queue, QR device pairing, network diagnostics, theme/PWA.
