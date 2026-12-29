# Changelog

## 2.1.0 — December 29, 2026

### Added
- In-process per-source-IP connection admission and room-attempt limits.
- Aggregate, privacy-conscious health/ready operational endpoints.
- Signaling message-size and initiator/answerer-role checks.
- Transfer acknowledgement timeout and guarded post-cancellation writes.
- Loopback protocol regression tests for multi-block, zero-byte, queue and corruption handling.
- Repeatable local protocol benchmark and browser acceptance matrix.
- Architecture, threat model and production release notes.

### Known limits
- TURN relay infrastructure is not provisioned by this release.
- Full interrupted-transfer persistence and peer identity authentication remain outstanding.
- Public production deployment and CI do not substitute for physical-device compatibility testing.

## 2.0.0 — December 29, 2026
- Streaming WebRTC DataChannel transfer engine, 256 KiB SHA-256 verified blocks, file queues, browser-local history.
- QR pairing, Network X-Ray, redesigned light/dark interface, PWA shell.
