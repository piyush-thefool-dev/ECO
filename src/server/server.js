/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
   ECO SIGNALING SERVER
   Lightweight zero-knowledge handshake broker: relays SDP/ICE signaling,
   verifies optional room PIN hashes, and provides LAN mDNS peer discovery.
   File bytes travel strictly peer-to-peer over WebRTC DataChannels.
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */

const express = require("express");
const http = require("node:http");
const path = require("node:path");
const os = require("node:os");
const crypto = require("node:crypto");
const { Server } = require("socket.io");
const { LanMdnsDiscovery } = require("./mdns");
const EcoProtocol = require("../transport/protocol");

const VIRTUAL_IFACE_PATTERN =
  /(veth|vmware|virtual|vbox|hyper-v|wsl|docker|tailscale|loopback|isatap|teredo)/i;

function getLocalIP() {
  const interfaces = os.networkInterfaces();
  let fallbackIP = "127.0.0.1";
  let preferredIP = null;

  for (const name of Object.keys(interfaces)) {
    if (VIRTUAL_IFACE_PATTERN.test(name)) continue;

    for (const iface of interfaces[name] || []) {
      if (iface.family !== "IPv4" || iface.internal) continue;
      if (
        iface.address.startsWith("192.168.56.") ||
        iface.address.startsWith("169.254.")
      ) {
        continue;
      }

      if (/(wi-?fi|wlan)/i.test(name)) {
        preferredIP = iface.address;
      }
      if (fallbackIP === "127.0.0.1") {
        fallbackIP = iface.address;
      }
    }
  }

  return preferredIP || fallbackIP;
}

function isValidPinHash(pinHash) {
  return typeof pinHash === "string" && /^[a-f0-9]{64}$/i.test(pinHash);
}

function pinHashesMatch(expectedHex, providedHex) {
  if (!isValidPinHash(expectedHex) || !isValidPinHash(providedHex)) return false;
  const a = Buffer.from(expectedHex.toLowerCase(), "hex");
  const b = Buffer.from(providedHex.toLowerCase(), "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function createEcoServer(options = {}) {
  const configuredPort =
    options.port !== undefined ? options.port : Number(process.env.PORT) || 3000;
  const enableMdns = options.enableMdns !== false;

  const app = express();
  const server = http.createServer(app);
  const io = new Server(server, { cors: { origin: "*" } });

  const root = path.join(__dirname, "../../");
  app.get("/", (_req, res) => {
    res.sendFile(path.join(root, "index.html"));
  });
  app.use("/public", express.static(path.join(root, "public")));
  app.use("/src/compression", express.static(path.join(root, "src/compression")));
  app.use("/src/transport", express.static(path.join(root, "src/transport")));
  app.use("/src/ui", express.static(path.join(root, "src/ui")));
  app.use("/assets", express.static(path.join(root, "src/assets")));

  /** @type {Map<string, { pinHash: string | null, members: Set<string>, pendingRequester: string | null }>} */
  const rooms = new Map();
  /** @type {Map<string, { id: string, code: string, deviceName: string, locked: boolean }>} */
  const localLanPeers = new Map();

  let activePort = configuredPort;
  const mdns = enableMdns
    ? new LanMdnsDiscovery({
        getAnnouncement: () => ({
          ip: getLocalIP(),
          port: activePort,
          peers: Array.from(localLanPeers.values()).map((p) => ({
            code: p.code,
            deviceName: p.deviceName,
            locked: p.locked,
          })),
        }),
        onChange: () => broadcastLanPeers(),
      })
    : null;

  function buildLanPeerList(excludeSocketId = null) {
    const local = [];
    for (const peer of localLanPeers.values()) {
      if (peer.id !== excludeSocketId) {
        local.push({ ...peer, source: "lan" });
      }
    }
    const remote = mdns ? mdns.getDiscoveredPeers() : [];
    return [...local, ...remote];
  }

  function broadcastLanPeers() {
    for (const [id, sock] of io.sockets.sockets.entries()) {
      sock.emit("lan-peers", buildLanPeerList(id));
    }
  }

  function clearPendingRequest(code, notifyRequester = false, reason = "") {
    const room = rooms.get(code);
    if (!room || !room.pendingRequester) return;
    const reqId = room.pendingRequester;
    room.pendingRequester = null;
    const reqSock = io.sockets.sockets.get(reqId);
    if (reqSock) {
      if (reqSock.pendingRoom === code) reqSock.pendingRoom = null;
      if (notifyRequester) {
        reqSock.emit("connection-rejected", { code, reason: reason || "Peer left the room." });
      }
    }
  }

  function cancelPendingOnSocket(socket) {
    const pendingCode = socket.pendingRoom;
    if (!pendingCode) return;
    socket.pendingRoom = null;
    const room = rooms.get(pendingCode);
    if (room && room.pendingRequester === socket.id) {
      room.pendingRequester = null;
      socket.to(pendingCode).emit("connection-request-cancelled", {
        code: pendingCode,
        requesterId: socket.id,
      });
    }
  }

  function leaveCurrentRoom(socket, notifyPeer = true) {
    const prevCode = socket.currentRoom;
    if (!prevCode) return;

    socket.leave(prevCode);
    socket.currentRoom = null;

    const room = rooms.get(prevCode);
    if (room) {
      room.members.delete(socket.id);
      if (room.members.size === 0) {
        clearPendingRequest(prevCode, true, "Peer went offline.");
        rooms.delete(prevCode);
      } else if (notifyPeer) {
        socket.to(prevCode).emit("peer-left");
      }
    }
  }

  app.get("/health", (_req, res) => {
    res.json({
      ok: true,
      uptime: Math.floor(process.uptime()),
      rooms: rooms.size,
    });
  });

  app.get("/get-local-ip", (_req, res) => {
    const addr = server.address();
    const port = addr && typeof addr === "object" ? addr.port : activePort;
    res.json({ ip: getLocalIP(), port });
  });

  app.get("/api/peers", (_req, res) => {
    res.json({ peers: buildLanPeerList() });
  });

  io.on("connection", (socket) => {
    socket.emit("lan-peers", buildLanPeerList(socket.id));

    socket.on("join-room", (payload) => {
      const rawCode = typeof payload === "string" ? payload : payload?.code;
      const pinHash = typeof payload === "object" && payload ? payload.pinHash : null;
      const deviceName =
        String((typeof payload === "object" && payload?.deviceName) || "Peer")
          .trim()
          .slice(0, 48) || "Peer";
      const code = EcoProtocol.normalizeRoomCode(rawCode);

      if (!code) {
        socket.emit("room-error", { message: "Invalid session code." });
        return;
      }

      const existingRoom = rooms.get(code);

      // Ignore duplicate join in the exact same room (prevents self-offer loops)
      if (socket.currentRoom === code && existingRoom?.members.has(socket.id)) {
        socket.emit("room-joined", {
          code,
          locked: Boolean(existingRoom.pinHash),
          peerCount: existingRoom.members.size,
        });
        return;
      }

      if (
        existingRoom &&
        (existingRoom.members.size >= 2 ||
          (existingRoom.pendingRequester && existingRoom.pendingRequester !== socket.id))
      ) {
        socket.emit("room-full");
        return;
      }

      if (existingRoom && existingRoom.pinHash) {
        if (!pinHash) {
          socket.emit("pin-required", { code });
          return;
        }
        if (!pinHashesMatch(existingRoom.pinHash, pinHash)) {
          socket.emit("pin-invalid", { code });
          return;
        }
      }

      // If another peer is waiting in the room, require explicit Accept/Reject consent
      if (existingRoom && existingRoom.members.size === 1) {
        cancelPendingOnSocket(socket);
        existingRoom.pendingRequester = socket.id;
        socket.pendingRoom = code;
        socket.emit("connection-pending", { code });
        socket.to(code).emit("connection-request", {
          code,
          requesterId: socket.id,
          deviceName,
        });
        return;
      }

      // Cleanly vacate any previous room before entering an empty target room
      cancelPendingOnSocket(socket);
      leaveCurrentRoom(socket, true);

      const room = existingRoom || {
        pinHash: isValidPinHash(pinHash) ? pinHash.toLowerCase() : null,
        members: new Set(),
        pendingRequester: null,
      };
      rooms.set(code, room);

      room.members.add(socket.id);
      socket.join(code);
      socket.currentRoom = code;

      socket.emit("room-joined", {
        code,
        locked: Boolean(room.pinHash),
        peerCount: room.members.size,
      });
    });

    socket.on("connection-response", (payload) => {
      const code = EcoProtocol.normalizeRoomCode(payload?.code);
      const requesterId = payload?.requesterId;
      const accepted = Boolean(payload?.accepted);
      if (!code || !requesterId) return;

      const room = rooms.get(code);
      if (!room || !room.members.has(socket.id) || room.pendingRequester !== requesterId) {
        return;
      }

      room.pendingRequester = null;
      const reqSock = io.sockets.sockets.get(requesterId);
      if (reqSock && reqSock.pendingRoom === code) {
        reqSock.pendingRoom = null;
      }

      if (!reqSock) {
        socket.emit("connection-request-cancelled", { code, requesterId });
        return;
      }

      if (!accepted) {
        reqSock.emit("connection-rejected", {
          code,
          reason: "Peer declined the connection request.",
        });
        return;
      }

      leaveCurrentRoom(reqSock, true);
      room.members.add(reqSock.id);
      reqSock.join(code);
      reqSock.currentRoom = code;

      for (const memberId of room.members) {
        localLanPeers.delete(memberId);
      }
      broadcastLanPeers();

      reqSock.emit("room-joined", {
        code,
        locked: Boolean(room.pinHash),
        peerCount: room.members.size,
      });
      reqSock.emit("ready");
      socket.emit("peer-joined");
    });

    socket.on("cancel-connection-request", () => {
      cancelPendingOnSocket(socket);
    });

    socket.on("set-room-pin", (payload) => {
      const code = socket.currentRoom;
      if (!code) return;
      const room = rooms.get(code);
      if (!room || room.members.size > 1) return;

      const pinHash = payload?.pinHash || null;
      room.pinHash = isValidPinHash(pinHash) ? pinHash.toLowerCase() : null;

      const peerEntry = localLanPeers.get(socket.id);
      if (peerEntry) {
        peerEntry.locked = Boolean(room.pinHash);
        broadcastLanPeers();
      }
      socket.emit("room-pin-updated", { code, locked: Boolean(room.pinHash) });
    });

    socket.on("register-lan-peer", (payload) => {
      const code = EcoProtocol.normalizeRoomCode(payload?.code);
      if (!code) return;
      const deviceName =
        String(payload?.deviceName || "ECO Device")
          .trim()
          .slice(0, 48) || "ECO Device";
      const room = rooms.get(code);
      const locked = Boolean(payload?.locked || room?.pinHash);

      localLanPeers.set(socket.id, {
        id: socket.id,
        code,
        deviceName,
        locked,
      });
      broadcastLanPeers();
    });

    socket.on("unregister-lan-peer", () => {
      if (localLanPeers.delete(socket.id)) {
        broadcastLanPeers();
      }
    });

    socket.on("leave-room", () => {
      cancelPendingOnSocket(socket);
      leaveCurrentRoom(socket, true);
    });

    const relayIfMember = (event, payload) => {
      const code = EcoProtocol.normalizeRoomCode(payload?.code);
      if (!code || socket.currentRoom !== code) return;
      socket.to(code).emit(event, payload.data);
    };

    socket.on("offer", (payload) => relayIfMember("offer", payload));
    socket.on("answer", (payload) => relayIfMember("answer", payload));
    socket.on("ice-candidate", (payload) => relayIfMember("ice-candidate", payload));

    socket.on("disconnect", () => {
      if (localLanPeers.delete(socket.id)) {
        broadcastLanPeers();
      }
      cancelPendingOnSocket(socket);
      leaveCurrentRoom(socket, true);
    });
  });

  function start() {
    return new Promise((resolve) => {
      server.listen(configuredPort, "0.0.0.0", () => {
        const addr = server.address();
        activePort = addr && typeof addr === "object" ? addr.port : configuredPort;
        if (mdns) mdns.start();
        resolve(server);
      });
    });
  }

  function stop() {
    if (mdns) mdns.stop();
    return new Promise((resolve) => {
      io.close(() => {
        server.close(() => resolve());
      });
    });
  }

  function getPort() {
    return activePort;
  }

  return { app, server, io, start, stop, getPort };
}

if (require.main === module) {
  const PORT = Number(process.env.PORT) || 3000;
  const instance = createEcoServer({ port: PORT, enableMdns: true });
  instance.start().then(() => {
    const localIP = getLocalIP();
    console.log(`\n=========================================`);
    console.log(`ECO Signaling Server is Live`);
    console.log(`=========================================`);
    console.log(`Local:   http://localhost:${PORT}`);
    console.log(`Network: http://${localIP}:${PORT}`);
    console.log(`=========================================\n`);
  });

  const shutdown = () => {
    instance.stop().then(() => process.exit(0));
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

module.exports = {
  createEcoServer,
  getLocalIP,
  normalizeRoomCode: EcoProtocol.normalizeRoomCode,
};
