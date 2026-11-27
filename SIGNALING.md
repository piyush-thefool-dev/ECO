<div align="center">

# 🛰️ ECO Signaling & LAN Discovery Server

_The temporary zero-knowledge handshake broker — steps away the moment peers connect._

[![Node.js](https://img.shields.io/badge/Runtime-Node.js-green)](https://nodejs.org/)
[![Express](https://img.shields.io/badge/Framework-Express-black)](https://expressjs.com/)
[![Socket.io](https://img.shields.io/badge/Transport-Socket.io-white)](https://socket.io/)

</div>

---

## What is the Signaling Server?

WebRTC peers cannot discover each other without exchanging initial session metadata (SDP and ICE candidates). The ECO signaling server brokers this handshake using isolated 1-to-1 rooms, verifies optional room PIN hashes, advertises nearby LAN peers, and then **steps out of the data path completely**.

All file chunks, compression headers, clipboard snippets, and chat messages flow directly browser-to-browser over **DTLS-SRTP** encrypted WebRTC DataChannels.

---

## Endpoints

| Endpoint | Method | Purpose |
|---|---|---|
| `/` | `GET` | Serves `index.html`; client assets are explicitly mounted at `/public`, `/src/compression`, `/src/transport`, `/src/ui`, and `/assets` (repository root files are not exposed) |
| `/health` | `GET` | Health probe returning `{ ok, uptime, rooms }` for Render / Railway / Fly.io |
| `/get-local-ip` | `GET` | Dynamically resolves the host's physical LAN IPv4 address and port for QR pairing |
| `/api/peers` | `GET` | Returns currently discoverable LAN + mDNS peers |

---

## Socket.IO Room & Relay Protocol

1. **Room Isolation & Cleanup (`join-room`, `leave-room`)**
   - Room codes are normalized (`A-Z0-9-`, 4–32 chars) and strictly capped at **2 peers**.
   - Joining a new room automatically vacates any previous waiting room; duplicate joins by the same socket are ignored to prevent self-offer loops.
   - If a room is PIN-locked (`set-room-pin`), joining requires a matching client-computed SHA-256 hash (`crypto.timingSafeEqual`), emitting `pin-required` or `pin-invalid` otherwise. The server never receives plaintext PINs.
2. **Explicit Connection Consent & Handshake Trigger**
   - When a second peer requests to join an occupied room (after passing PIN check), the server emits `connection-pending` to the requester and `connection-request` (`{ code, requesterId, deviceName }`) to the room host.
   - The host chooses **Accept** or **Reject** (`connection-response`). On reject (or cancel via `cancel-connection-request`), `connection-rejected` notifies the requester and the room stays open. On accept, the server admits the requester, emits `ready` to the requester, and `peer-joined` to the host.
3. **Blind Signaling Relay (`offer`, `answer`, `ice-candidate`)**
   - Relayed strictly within `socket.currentRoom` so unauthenticated sockets cannot inject signals into another room.
4. **LAN Peer Discovery (`src/server/mdns.js`)**
   - Same-server discoverable peers announce via `register-lan-peer` / `unregister-lan-peer`.
   - Separate local ECO server instances discover each other via UDP multicast on `224.0.0.251:5353`.

---

## Connection Flow

```
Peer A                    Signaling Server                   Peer B
  │                              │                              │
  │── join-room (code, pinHash)─▶│ room.members = {A}           │
  │                              │                              │
  │                              │◀─ join-room (code, pinHash) ─│
  │                              │ room.members = {A, B}        │
  │◀────────────── "peer-joined"─│────────────── "ready" ──────▶│
  │                              │                              │
  │◀────────────── offer (SDP) ──│◀────────────── offer (SDP) ──│
  │── answer (SDP) ─────────────▶│────────────── answer (SDP) ─▶│
  │◀──────────── ICE candidates ─│──────────── ICE candidates ─▶│
  │                                                             │
  │◀════════════ Direct DTLS-SRTP DataChannel Open ════════════▶│
  │                    [Signaling server exited]                │
  │◀══════ EcoCodec Binary Frames + Chat + Resume ACKs ════════▶│
```

---

## Running & Testing

```bash
npm install
npm test
npm start
```

Server binds `0.0.0.0` on `process.env.PORT || 3000`.
