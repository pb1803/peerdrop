# PeerDrop v2.4 — WebRTC and browser-distributed chunk sharing

## Two paths; no regression to legacy two-device mode

**Direct session (original):** Two participants, code/QR, 256 KiB verified streaming blocks,
adaptive application-layer window, WebRTC SCTP/DTLS. Can resume when both browser tabs stay open.

**Group swarm (new):** Up to five devices in a temporary group, independent WebRTC DataChannels
between group members, 64 KiB SHA-256 content-addressed pieces and a full-file SHA-256.
The source offers a bounded manifest; every peer announces which verified pieces it owns
and requests missing pieces from any connected available source. Verified receivers
can seed pieces to later group members; this is a genuine multi-source distributed exchange,
but **not a global BitTorrent network, WAN DHT or guaranteed availability after every seeder disconnects**.

```mermaid
flowchart TB
    S[Node.js + Render signaling] <-. WSS SDP ICE .-> A[Peer A - source]
    S <-. WSS SDP ICE .-> B[Peer B - recipient/seeder]
    S <-. WSS SDP ICE .-> C[Peer C - recipient]
    A <-->|Encrypted WebRTC chunks| B
    A <-->|Encrypted WebRTC chunks| C
    B <-->|Encrypted WebRTC chunks| C
    A --> IA[(IndexedDB verified chunk cache)]
    B --> IB[(IndexedDB verified chunk cache)]
    C --> IC[(IndexedDB verified chunk cache)]
    S -.-> R[(Optional Redis group-presence TTL)]
```

No actual file content is forwarded or stored by Node.js, Redis or Render. Room membership
is an unverified bearer credential: anyone with a code can join a non-full group and
receive the currently shared file. Users should only invite trusted recipients.

## Wire protocol (group mode)

- `group-create`, `group-join`, `group-leave` on WSS, `group-signal` targeted by peer ID.
- SDP and ICE forwarded to the correct room peer, with size and type restrictions.
- Mesh WebRTC DataChannels use ordered SCTP/DTLS transport; each sender serializes
  one piece's metadata and 16 KiB binary frames per connection.
- `manifest-start`, `manifest-hashes` (32 hashes at a time), `manifest-end` partition
  large control metadata into safe frames; SHA-256 full-file digest is manifest ID.
- `have` advertises available verified piece offsets. `want` requests missing pieces
  from an available source, prioritizing underloaded peers.
- `piece` announces the index, hash and binary length followed by 16 KiB frames.
- Receivers validate both per-piece and assembled full-file SHA-256 values.
- Missing requests are retried after a timeout or a peer disconnect, using another
  available peer. UDP/packet retransmission remains WebRTC/SCTP's responsibility.

## Persistent resume, deduplication, and limits

- Group chunks are cached on the **recipient's own browser** in IndexedDB, keyed
  by SHA-256 digest, not file name. Cached entries are checked before reuse.
- A rejoining browser receives the same manifest and only requests missing pieces,
  so a refresh can recover already-verified chunks if at least one complete or
  partial seeder still provides missing pieces in the group. Source files may also
  be stored by the browser for re-seeding, subject to IndexedDB quota/eviction.
- Cache target: 96 MiB for chunks, at most three saved source blobs, maximum age seven
  days, best-effort cleanup. Users can clear this data in the group-sharing page.
  The browser
  may evict local storage at any time; this is not durable server storage.
- Group mode limits files to 24 MiB and groups to five members. The legacy two-device
  path retains its existing 2 GiB declared limit with platform-specific constraints.
- Only one active group file manifest at a time. New file offers while one is in
  progress are intentionally ignored, to prevent corrupt mixed streams.

## Redis and deployment

`REDIS_URL` enables a Redis client to mirror ephemeral group presence into HMAC-derived opaque group keys with TTL. The room code never appears in a Redis key.
It is optional, absent on the current Render service, and never receives file bytes,
filenames, SDP, ICE or chunk hashes. An optional `REDIS_KEY_SECRET` keeps key identities
stable across service restarts.

**The Redis presence mirroring does not yet enable multi-instance room routing.**
The actual WebSockets and signaling membership remain local to the existing single
Node.js instance. Never scale the Node.js app horizontally without adding sticky
routing or a real cross-instance membership/message broker.

`TURN_URLS` + `TURN_SHARED_SECRET` remain optional for an externally provisioned
TURN relay. No TURN relay is bundled or provisioned by this application.

## Test approach

Unit: group capacity, signaling target isolation, hash validation, distributed
chunk replication and multi-source re-seeding (mock ordered DataChannels).
Browser E2E: three Chromium contexts establish real WebRTC connections, share,
download, refresh, and reuse verified cached pieces. Physical Android/iOS and
restricted-WAN network tests remain necessary before a production-grade claim.
