# PeerDrop technical architecture (v2.1)

## Trust boundaries

```mermaid
flowchart LR
    A[Sender browser] <-->|WebSocket: SDP / ICE only| S[Node.js signaling server]
    B[Receiver browser] <-->|WebSocket: SDP / ICE only| S
    A <-->|WebRTC SCTP / DTLS file blocks| B
    A -.->|ICE candidate discovery| STUN[STUN service]
    B -.->|ICE candidate discovery| STUN
    A -.->|Optional encrypted relay| TURN[External TURN server]
    B -.->|Optional encrypted relay| TURN
```

The signaling server keeps at most 2 peers per room, in memory, and does not see file bytes. It cannot assert a peer's human identity. Possession of an invite is currently sufficient to join.

## Signaling room state machine

```mermaid
stateDiagram-v2
    [*] --> RoomCreated: create
    RoomCreated --> Negotiating: second peer joins
    Negotiating --> Connected: ICE / DTLS ready
    Connected --> RoomCreated: peer leaves
    Connected --> Negotiating: ICE restart
    RoomCreated --> Expired: TTL 30 minutes
    Negotiating --> Expired: TTL 30 minutes
    Connected --> Expired: TTL 30 minutes
    Expired --> [*]
```

A join is limited to 2 peers. Wrong-role SDP is dropped. ICE candidates are size-limited. Network transport failures may require a new room.

## File transfer flow

```mermaid
sequenceDiagram
    participant A as Sender
    participant B as Receiver
    A->>B: file-offer (id, name, size)
    B->>A: accept or decline
    loop Each 256 KiB block
        A->>B: block (offset, size, SHA-256 digest)
        A->>B: 16 KiB binary frames with backpressure
        B->>B: Verify block hash and persist bytes
        B->>A: ack (next verified offset)
    end
    A->>B: done
    B->>B: Close filesystem writer
    B->>A: verified
```

**Safety properties:** Sender does not advance before a block acknowledgement; receiver checks block hashes and exact file length; in-memory download capped at 100 MiB, larger files require browser File System Access API. SHA-256 checks accidental or in-transit corruption, not the sender's identity.

**Limitations:** No persistent resume between browsers/reloads; no cryptographic peer authentication; TURN must be provisioned independently; file expiry may interrupt long sessions; WebRTC requires browser APIs and an appropriate security context.

## Scaling discussion

One Render process is appropriate for the present scope. Rooms are process-local and rely on both WebSocket connections landing on the same instance. Multi-instance deployment requires shared presence/room membership and distributed signaling with coordination; Redis is not provisioned simply for resume-bullet claims.
