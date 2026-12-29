# PeerDrop security policy

Report security issues privately via GitHub's Security tab if enabled.
Never publish room codes, file contents or private network candidates.

WebRTC encrypts file data in transit with DTLS. The Node.js signaling server
only relays SDP/ICE messages and maintains ephemeral room membership.
The optional TURN relay carries encrypted WebRTC traffic but can observe metadata.

SHA-256 per block detects accidental content corruption, not malicious peers.
Room codes are bearer credentials, not cryptographic identity authentication.\nThe optional pairing verification code is a short hash of both devices' random nonces, exchanged on the WebRTC DataChannel. It is only useful when the users compare the displayed codes using a different trusted communication channel. The UI does not enforce confirmation and this is not a formally audited authentication protocol.
An attacker with a room link can join an available room. Users should verify
the intended recipient out of band for confidential files.

The server has origin checks, limits on room size/messages/SDP and ICE,
connection admission controls, and timed rooms. Rate limits are in-memory,
not distributed, and shared reverse proxies may cause multiple real clients
to share the same source-IP bucket. Do not claim resistance to distributed abuse.

Streaming can exceed 100 MiB only when the receiving browser supports direct
filesystem saving. Keep file names and history on your local browser private.
Temporary receiver writes may be aborted on cancellation. Resumption after
new DataChannel negotiation exists while tabs remain open; browser reload
recovery is not implemented.

TURN_SHARED_SECRET is strictly server-side. TURN_URLS must point to a real
relay you administer or trust; exposing a fake relay is worse than documenting
the missing infrastructure.

No independent penetration test or formal audit has been conducted.
