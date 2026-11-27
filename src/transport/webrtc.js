/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
   ECO WEBRTC P2P TRANSPORT
   Handles room signaling, PIN hashing (with insecure-LAN fallback),
   ICE candidate queuing, adaptive EcoCodec framing, Direct-to-Disk
   streaming, transfer resume on disconnect, clipboard snippets, and P2P chat.
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */

const socket = io();

const STUN_CONFIG = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
    { urls: "stun:stun.cloudflare.com:3478" },
  ],
};

const COMP_CHUNK_SIZE = 16384;
const BUFFER_MAX = 4 * 1024 * 1024;
const BUFFER_LOW = 2 * 1024 * 1024;
const streamExtractor = new EcoStreamDecompressor();

const EcoNet = {
  pc: null,
  dataChannel: null,
  myRoom: null,
  myPinHash: null,
  activeRoomPinHash: null,
  pendingIceCandidates: [],
  socketConnected: false,

  // Sender state
  activeSendFile: null,
  activeTransferId: null,
  pausedSendState: null, // { file, transferId, offset }
  pendingAckResolver: null,
  sendAborted: false,

  // Receiver state
  isReceiving: false,
  incomingMeta: null,
  incomingTransferId: null,
  fileStream: null,
  writeQueue: Promise.resolve(),
  receiveBuffer: [],
  receivedSize: 0,
  pausedReceive: null, // { transferId, meta, receivedSize, fileStream, receiveBuffer }

  // Receiver telemetry
  rxLastReportTime: 0,
  rxBytesSinceLastReport: 0,
  rxPeakSpeed: 0,
  rxCompressedBytes: 0,
  rxLastMode: "Adaptive",
};

/**
 * Pure-JS SHA-256 fallback so room PIN hashing works even on non-HTTPS LAN origins
 * (e.g. http://192.168.1.5:3000) where browser crypto.subtle is unavailable.
 */
function sha256HexSync(str) {
  const bytes = new TextEncoder().encode(str);
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1,
    0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
    0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786,
    0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147,
    0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
    0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b,
    0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a,
    0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
    0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);

  const W = new Uint32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));

  for (let i = 0; i < paddedLen; i += 64) {
    for (let t = 0; t < 16; t++) W[t] = view.getUint32(i + t * 4, false);
    for (let t = 16; t < 64; t++) {
      const s0 = rotr(W[t - 15], 7) ^ rotr(W[t - 15], 18) ^ (W[t - 15] >>> 3);
      const s1 = rotr(W[t - 2], 17) ^ rotr(W[t - 2], 19) ^ (W[t - 2] >>> 10);
      W[t] = (W[t - 16] + s0 + W[t - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, h] = H;
    for (let t = 0; t < 64; t++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[t] + W[t]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
  }
  return Array.from(H)
    .map((x) => x.toString(16).padStart(8, "0"))
    .join("");
}

async function hashRoomPin(code, pin) {
  const cleanCode = EcoProtocol.normalizeRoomCode(code) || "";
  const cleanPin = String(pin || "").trim();
  if (!cleanPin) return null;
  const input = `${cleanCode}:${cleanPin}`;
  if (window.crypto && window.crypto.subtle) {
    const buf = await window.crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(input),
    );
    return Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  return sha256HexSync(input);
}

// SIGNALING EVENTS
socket.on("connect", () => {
  EcoNet.socketConnected = true;
  if (typeof window.onSignalingConnected === "function") {
    window.onSignalingConnected();
  }
  if (EcoNet.myRoom && !S.connected) {
    socket.emit("join-room", {
      code: EcoNet.myRoom,
      pinHash: EcoNet.activeRoomPinHash ?? EcoNet.myPinHash,
    });
    if (typeof window.syncLanRegistration === "function") {
      window.syncLanRegistration();
    }
  }
});

socket.on("disconnect", () => {
  EcoNet.socketConnected = false;
  if (!S.connected && typeof window.onSignalingDisconnected === "function") {
    window.onSignalingDisconnected();
  }
});

socket.on("lan-peers", (peers) => {
  if (typeof window.renderLanPeers === "function") {
    window.renderLanPeers(Array.isArray(peers) ? peers : []);
  }
});

socket.on("room-joined", (info) => {
  if (info && info.code) {
    EcoNet.myRoom = info.code;
    window.myRoom = info.code;
  }
});

socket.on("connection-pending", (info) => {
  if (typeof window.onConnectionPending === "function") {
    window.onConnectionPending(info?.code);
  }
});

socket.on("connection-request", (req) => {
  if (typeof window.onConnectionRequest === "function") {
    window.onConnectionRequest(req);
  }
});

socket.on("connection-request-cancelled", (info) => {
  if (typeof window.onConnectionRequestCancelled === "function") {
    window.onConnectionRequestCancelled(info);
  }
});

socket.on("connection-rejected", (info) => {
  EcoNet.activeRoomPinHash = EcoNet.myPinHash;
  if (typeof window.onConnectionRejected === "function") {
    window.onConnectionRejected(info?.reason || "Connection declined by peer.");
  }
});

socket.on("room-pin-updated", (info) => {
  if (typeof window.onRoomPinUpdated === "function") {
    window.onRoomPinUpdated(Boolean(info?.locked));
  }
});

socket.on("pin-required", (info) => {
  if (typeof window.onPinRequired === "function") {
    window.onPinRequired(info?.code);
  }
});

socket.on("pin-invalid", (info) => {
  if (typeof window.onPinInvalid === "function") {
    window.onPinInvalid(info?.code);
  }
});

socket.on("room-full", () => {
  if (typeof window.onRoomFull === "function") window.onRoomFull();
});

socket.on("room-error", (err) => {
  toast("alert", "Room error", err?.message || "Invalid room code.");
});

socket.on("peer-joined", () => {
  if (typeof window.onPeerNegotiating === "function") {
    window.onPeerNegotiating("Peer found — establishing encrypted link…");
  }
});

socket.on("ready", async () => {
  try {
    closePeerObjects();
    EcoNet.pc = createPC();
    EcoNet.dataChannel = EcoNet.pc.createDataChannel("eco-transfer", {
      ordered: true,
    });
    setupDataChannel(EcoNet.dataChannel);
    const offer = await EcoNet.pc.createOffer();
    await EcoNet.pc.setLocalDescription(offer);
    socket.emit("offer", { code: EcoNet.myRoom, data: offer });
  } catch (err) {
    console.error("Offer creation error:", err);
  }
});

socket.on("offer", async (offer) => {
  try {
    closePeerObjects();
    EcoNet.pc = createPC();
    EcoNet.pc.ondatachannel = (e) => {
      EcoNet.dataChannel = e.channel;
      setupDataChannel(EcoNet.dataChannel);
    };
    await EcoNet.pc.setRemoteDescription(new RTCSessionDescription(offer));
    await flushPendingIce();
    const answer = await EcoNet.pc.createAnswer();
    await EcoNet.pc.setLocalDescription(answer);
    socket.emit("answer", { code: EcoNet.myRoom, data: answer });
  } catch (err) {
    console.error("Offer handling error:", err);
  }
});

socket.on("answer", async (answer) => {
  if (EcoNet.pc && EcoNet.pc.signalingState === "have-local-offer") {
    try {
      await EcoNet.pc.setRemoteDescription(new RTCSessionDescription(answer));
      await flushPendingIce();
    } catch (err) {
      console.error("Answer handling error:", err);
    }
  }
});

socket.on("ice-candidate", async (candidate) => {
  if (!candidate) return;
  if (EcoNet.pc && EcoNet.pc.remoteDescription) {
    try {
      await EcoNet.pc.addIceCandidate(new RTCIceCandidate(candidate));
    } catch (e) {
      console.warn("ICE candidate error:", e);
    }
  } else {
    EcoNet.pendingIceCandidates.push(candidate);
  }
});

socket.on("peer-left", () => {
  handleTransportDisconnect("Peer disconnected from session.");
});

async function flushPendingIce() {
  if (!EcoNet.pc || !EcoNet.pc.remoteDescription) return;
  while (EcoNet.pendingIceCandidates.length > 0) {
    const candidate = EcoNet.pendingIceCandidates.shift();
    try {
      await EcoNet.pc.addIceCandidate(new RTCIceCandidate(candidate));
    } catch (e) {
      console.warn("Buffered ICE error:", e);
    }
  }
}

function createPC() {
  const peer = new RTCPeerConnection(STUN_CONFIG);
  peer.onicecandidate = ({ candidate }) => {
    if (candidate && EcoNet.myRoom) {
      socket.emit("ice-candidate", { code: EcoNet.myRoom, data: candidate });
    }
  };
  peer.onconnectionstatechange = () => {
    if (peer !== EcoNet.pc) return;
    if (
      peer.connectionState === "disconnected" ||
      peer.connectionState === "failed" ||
      peer.connectionState === "closed"
    ) {
      handleTransportDisconnect("Peer connection interrupted.");
    }
  };
  return peer;
}

function closePeerObjects() {
  EcoNet.pendingIceCandidates = [];
  if (EcoNet.dataChannel) {
    EcoNet.dataChannel.onopen = null;
    EcoNet.dataChannel.onclose = null;
    EcoNet.dataChannel.onmessage = null;
    EcoNet.dataChannel.onbufferedamountlow = null;
    try {
      EcoNet.dataChannel.close();
    } catch {
      // ignore
    }
    EcoNet.dataChannel = null;
  }
  if (EcoNet.pc) {
    EcoNet.pc.onicecandidate = null;
    EcoNet.pc.onconnectionstatechange = null;
    EcoNet.pc.ondatachannel = null;
    try {
      EcoNet.pc.close();
    } catch {
      // ignore
    }
    EcoNet.pc = null;
  }
}

function handleTransportDisconnect(reason) {
  if (!S.connected && !EcoNet.pc) return;

  // Preserve partial send or receive progress for automatic resume on reconnect
  if (EcoNet.activeSendFile) {
    EcoNet.pausedSendState = {
      file: EcoNet.activeSendFile,
      transferId: EcoNet.activeTransferId,
      offset: EcoNet.lastConfirmedOffset || 0,
    };
    EcoNet.activeSendFile = null;
    EcoNet.sendAborted = true;
  }

  if (
    EcoNet.isReceiving &&
    EcoNet.incomingMeta &&
    EcoNet.receivedSize > 0 &&
    EcoNet.receivedSize < EcoNet.incomingMeta.size
  ) {
    EcoNet.pausedReceive = {
      transferId: EcoNet.incomingTransferId,
      meta: EcoNet.incomingMeta,
      size: EcoNet.incomingMeta.size,
      receivedSize: EcoNet.receivedSize,
      fileStream: EcoNet.fileStream,
      receiveBuffer: EcoNet.receiveBuffer,
    };
    EcoNet.isReceiving = false;
    EcoNet.fileStream = null;
    EcoNet.receiveBuffer = [];
  } else if (EcoNet.fileStream) {
    EcoNet.fileStream.abort().catch(() => {});
    EcoNet.fileStream = null;
  }

  if (EcoNet.pendingAckResolver) {
    EcoNet.pendingAckResolver(false);
    EcoNet.pendingAckResolver = null;
  }

  closePeerObjects();
  S.connected = false;

  if (typeof window.onPeerDisconnected === "function") {
    window.onPeerDisconnected(reason, Boolean(EcoNet.pausedSendState || EcoNet.pausedReceive));
  }
}

function setupDataChannel(channel) {
  channel.binaryType = "arraybuffer";
  channel.onmessage = handleMessage;
  channel.onopen = () => {
    S.connected = true;
    if (typeof window.onPeerConnected === "function") {
      window.onPeerConnected();
    }

    // Automatically resume paused send transfer when peer reconnects in same room
    if (EcoNet.pausedSendState && EcoNet.pausedSendState.file) {
      const resumeFile = EcoNet.pausedSendState.file;
      EcoNet.pausedSendState = null;
      toast("refresh", "Reconnected", `Resuming ${resumeFile.name}…`);
      sendFileOverChannel(resumeFile);
    }
  };
  channel.onclose = () => {
    handleTransportDisconnect("Direct channel closed.");
  };
}

// PUBLIC API CALLED BY UI CONTROLLER
window.joinSignalingRoom = async function (code, pin = "", deviceName = "") {
  const cleanCode = EcoProtocol.normalizeRoomCode(code);
  if (!cleanCode) return false;
  const pinHash = pin ? await hashRoomPin(cleanCode, pin) : null;
  EcoNet.activeRoomPinHash = pinHash;
  socket.emit("join-room", {
    code: cleanCode,
    pinHash,
    deviceName: deviceName || "Peer",
  });
  return true;
};

window.respondToConnectionRequest = function (code, requesterId, accepted) {
  socket.emit("connection-response", {
    code,
    requesterId,
    accepted: Boolean(accepted),
  });
};

window.cancelConnectionRequest = function () {
  socket.emit("cancel-connection-request");
};

window.setOwnRoomPin = async function (code, pin = "") {
  const cleanCode = EcoProtocol.normalizeRoomCode(code);
  if (!cleanCode) return;
  const pinHash = pin ? await hashRoomPin(cleanCode, pin) : null;
  EcoNet.myPinHash = pinHash;
  EcoNet.activeRoomPinHash = pinHash;
  socket.emit("set-room-pin", { pinHash });
};

window.announceOnLan = function (code, deviceName, locked) {
  if (!EcoNet.socketConnected) return;
  socket.emit("register-lan-peer", { code, deviceName, locked });
};

window.hideFromLan = function () {
  if (!EcoNet.socketConnected) return;
  socket.emit("unregister-lan-peer");
};

window.disconnectSession = function () {
  EcoNet.pausedSendState = null;
  if (EcoNet.pausedReceive?.fileStream) {
    EcoNet.pausedReceive.fileStream.abort().catch(() => {});
  }
  EcoNet.pausedReceive = null;
  window.notifyAbort(true);
  closePeerObjects();
  socket.emit("leave-room");
  S.connected = false;
  if (typeof window.onSessionReset === "function") {
    window.onSessionReset();
  }
};

window.notifyAbort = function (silent = false) {
  EcoNet.sendAborted = true;
  if (!silent && EcoNet.dataChannel && EcoNet.dataChannel.readyState === "open") {
    try {
      EcoNet.dataChannel.send(JSON.stringify({ type: "abort" }));
    } catch {
      // ignore
    }
  }
  EcoNet.activeSendFile = null;
  EcoNet.pausedSendState = null;
  EcoNet.isReceiving = false;
  EcoNet.receiveBuffer = [];

  if (EcoNet.pendingAckResolver) {
    EcoNet.pendingAckResolver(false);
    EcoNet.pendingAckResolver = null;
  }

  if (EcoNet.fileStream) {
    EcoNet.fileStream.abort().catch(() => {});
    EcoNet.fileStream = null;
  }
  if (EcoNet.pausedReceive?.fileStream) {
    EcoNet.pausedReceive.fileStream.abort().catch(() => {});
  }
  EcoNet.pausedReceive = null;
};

function sendTextPayload(type, text, maxLen, trimInput) {
  if (!EcoNet.dataChannel || EcoNet.dataChannel.readyState !== "open") return false;
  const raw = String(text || "");
  const normalized = trimInput ? raw.trim() : raw;
  if (!normalized) return false;
  const payload = {
    type,
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    text: normalized.slice(0, maxLen),
    ts: Date.now(),
  };
  const rawBytes = new TextEncoder().encode(JSON.stringify(payload)).byteLength;
  const envelope = EcoCodec.encodeTextEnvelope(payload);
  EcoNet.dataChannel.send(envelope);
  return { ...payload, rawBytes, wireBytes: envelope.byteLength };
}

window.sendChatMessage = function (text) {
  return sendTextPayload("chat", text, 4000, true);
};

window.sendClipboardSnippet = function (text) {
  return sendTextPayload("clipboard-text", text, 100000, false);
};

// INCOMING MESSAGE ROUTER
async function handleMessage(e) {
  if (typeof e.data === "string") {
    let msg;
    try {
      msg = JSON.parse(e.data);
    } catch {
      return;
    }

    if (msg.type === "start") {
      const safeMeta = EcoProtocol.validateMeta(msg.meta);
      if (!safeMeta) return;
      const transferId = String(msg.transferId || EcoProtocol.computeTransferId(safeMeta));

      // Check if this is resuming a paused transfer
      const resumeOffset = EcoProtocol.getResumeOffset(
        EcoNet.pausedReceive,
        transferId,
        safeMeta.size,
      );

      if (resumeOffset > 0 && EcoNet.pausedReceive) {
        EcoNet.isReceiving = true;
        EcoNet.incomingMeta = safeMeta;
        EcoNet.incomingTransferId = transferId;
        EcoNet.receivedSize = resumeOffset;
        EcoNet.fileStream = EcoNet.pausedReceive.fileStream;
        EcoNet.receiveBuffer = EcoNet.pausedReceive.receiveBuffer || [];
        EcoNet.pausedReceive = null;
        EcoNet.rxLastReportTime = performance.now();
        EcoNet.rxBytesSinceLastReport = 0;

        showReceiveUI(safeMeta, true);
        updateReceiveProgress(
          Math.floor((resumeOffset / safeMeta.size) * 100),
          resumeOffset,
          safeMeta.size,
        );
        $("prog-sub").textContent = `Resuming from ${fmtBytes(resumeOffset)}…`;
        EcoNet.dataChannel.send(
          JSON.stringify({ type: "ready", transferId, resumeOffset }),
        );
        return;
      }

      // Discard any unrelated stale paused transfer
      if (EcoNet.pausedReceive?.fileStream) {
        EcoNet.pausedReceive.fileStream.abort().catch(() => {});
      }
      EcoNet.pausedReceive = null;

      EcoNet.isReceiving = true;
      EcoNet.incomingMeta = safeMeta;
      EcoNet.incomingTransferId = transferId;
      EcoNet.receivedSize = 0;
      EcoNet.receiveBuffer = [];
      EcoNet.rxCompressedBytes = 0;
      EcoNet.rxLastReportTime = performance.now();
      EcoNet.rxBytesSinceLastReport = 0;
      EcoNet.rxPeakSpeed = 0;
      $("peak-spd").textContent = "0";

      showReceiveUI(safeMeta, false);

      const preferDiskStream = Boolean($("disk-stream-toggle")?.checked);
      const canPickFile =
        preferDiskStream &&
        window.isSecureContext &&
        typeof window.showSaveFilePicker === "function";

      if (canPickFile) {
        $("prog-sub").textContent = "Choose where to stream directly to disk…";
        $("prog-track-wrap").style.display = "none";
        $("speedo-card").style.display = "none";

        const acceptBtn = document.createElement("button");
        acceptBtn.className =
          "w-full h-11 mt-3 rounded-xl bg-emerald-700 hover:bg-emerald-800 dark:bg-emerald-400 dark:hover:bg-emerald-300 text-white dark:text-slate-950 text-sm font-bold cursor-pointer";
        acceptBtn.id = "accept-save-btn";
        acceptBtn.textContent = "Choose save location";

        acceptBtn.onclick = async () => {
          try {
            const handle = await window.showSaveFilePicker({
              suggestedName: safeMeta.name,
            });
            EcoNet.fileStream = await handle.createWritable();
            acceptBtn.remove();
            $("prog-track-wrap").style.display = "";
            $("speedo-card").style.display = "";
            $("prog-sub").textContent = "Streaming & auto-extracting to disk…";
            EcoNet.dataChannel.send(
              JSON.stringify({ type: "ready", transferId, resumeOffset: 0 }),
            );
          } catch {
            EcoNet.isReceiving = false;
            EcoNet.dataChannel.send(JSON.stringify({ type: "abort" }));
            if (typeof window.onRemoteAbort === "function") window.onRemoteAbort();
          }
        };
        $("send-active").insertBefore(acceptBtn, $("prog-sub").nextSibling);
      } else {
        $("prog-sub").textContent = "Receiving & auto-extracting…";
        EcoNet.dataChannel.send(
          JSON.stringify({ type: "ready", transferId, resumeOffset: 0 }),
        );
      }
      return;
    }

    if (msg.type === "ready") {
      const resumeOffset = Number.isInteger(msg.resumeOffset) ? msg.resumeOffset : 0;
      startSendingChunks(resumeOffset);
      return;
    }

    if (msg.type === "file-ack") {
      if (EcoNet.pendingAckResolver) {
        const resolve = EcoNet.pendingAckResolver;
        EcoNet.pendingAckResolver = null;
        resolve(true);
      }
      return;
    }

    if (msg.type === "abort") {
      EcoNet.sendAborted = true;
      EcoNet.activeSendFile = null;
      EcoNet.pausedSendState = null;
      EcoNet.isReceiving = false;
      EcoNet.receiveBuffer = [];
      if (EcoNet.pendingAckResolver) {
        EcoNet.pendingAckResolver(false);
        EcoNet.pendingAckResolver = null;
      }
      if (EcoNet.fileStream) {
        EcoNet.fileStream.abort().catch(() => {});
        EcoNet.fileStream = null;
      }
      if (EcoNet.pausedReceive?.fileStream) {
        EcoNet.pausedReceive.fileStream.abort().catch(() => {});
      }
      EcoNet.pausedReceive = null;
      if (typeof window.onRemoteAbort === "function") window.onRemoteAbort();
      return;
    }

    if (msg.type === "batch-done") {
      if (typeof window.showSuccessScreen === "function") {
        window.showSuccessScreen(msg.orig, msg.comp, msg.count, "receiver");
      }
      return;
    }

    if (msg.type === "chat") {
      if (typeof window.onIncomingChat === "function") {
        window.onIncomingChat(msg, "peer");
      }
      return;
    }

    if (msg.type === "clipboard-text") {
      if (typeof window.onIncomingClipboard === "function") {
        window.onIncomingClipboard(msg, "peer");
      }
      return;
    }
    return;
  }

  // BINARY STREAM LANE: handles both compressed text envelopes (0x10) and file frames
  const rawFrame = new Uint8Array(e.data);

  if (EcoCodec.isTextEnvelope(rawFrame)) {
    try {
      const extracted = EcoCodec.decodeTextEnvelope(rawFrame);
      const rawBytes = new TextEncoder().encode(JSON.stringify(extracted)).byteLength;
      const meta = { ...extracted, rawBytes, wireBytes: rawFrame.byteLength };
      if (extracted.type === "chat" && typeof window.onIncomingChat === "function") {
        window.onIncomingChat(meta, "peer");
      } else if (
        extracted.type === "clipboard-text" &&
        typeof window.onIncomingClipboard === "function"
      ) {
        window.onIncomingClipboard(meta, "peer");
      }
    } catch (err) {
      console.warn("Compressed text envelope error:", err);
    }
    return;
  }

  if (!EcoNet.isReceiving || !EcoNet.incomingMeta) return;

  try {
    EcoNet.rxCompressedBytes += rawFrame.byteLength;
    EcoNet.rxLastMode = EcoProtocol.formatModeLabel(rawFrame[0]);

    const decodedBytes = streamExtractor.pushFrame(rawFrame);
    saveReceivedData(decodedBytes);
  } catch (err) {
    console.error("Frame decode error:", err);
    toast("alert", "Decode error", "Corrupted chunk received; aborting transfer.");
    window.notifyAbort();
    window.prepareNextTransfer();
  }
}

function saveReceivedData(bytes) {
  const meta = EcoNet.incomingMeta;
  const transferId = EcoNet.incomingTransferId;
  if (!meta) return;

  if (meta.size === 0) {
    const finishEmpty = async () => {
      if (EcoNet.fileStream) {
        try {
          await EcoNet.fileStream.close();
        } catch {
          // ignore
        }
        EcoNet.fileStream = null;
      } else {
        triggerBlobDownload(new Blob([], { type: meta.type }), meta.name);
      }
      EcoNet.isReceiving = false;
      updateReceiveProgress(100, 0, 0);
      sendFileAck(transferId);
      onTransferComplete("receiver");
    };
    finishEmpty();
    return;
  }

  EcoNet.rxBytesSinceLastReport += bytes.byteLength;
  const now = performance.now();
  const timeDiff = now - EcoNet.rxLastReportTime;

  if (timeDiff > 220 || EcoNet.receivedSize + bytes.byteLength >= meta.size) {
    const safeMs = timeDiff > 0 ? timeDiff : 1;
    const speedBps = EcoNet.rxBytesSinceLastReport / (safeMs / 1000);
    const speedMbps = speedBps / (1024 * 1024);

    if (
      EcoNet.receivedSize + bytes.byteLength >= meta.size &&
      timeDiff < 50 &&
      speedMbps > 100
    ) {
      $("speedo-val").textContent = "Instant";
    } else {
      $("speedo-val").textContent = `${speedMbps.toFixed(1)} MB/s`;
    }

    if (speedMbps > EcoNet.rxPeakSpeed && speedMbps < 10000) {
      EcoNet.rxPeakSpeed = speedMbps;
      $("peak-spd").textContent = speedMbps.toFixed(1);
    }

    const barPct = Math.min(100, Math.max(4, (speedMbps / 25) * 100));
    $("speedo-bar").style.width = `${barPct}%`;

    const remaining = Math.max(0, meta.size - (EcoNet.receivedSize + bytes.byteLength));
    const secs = speedBps > 0 ? remaining / speedBps : 0;
    $("s-time").textContent = secs < 2 ? "< 2s" : `~${Math.ceil(secs)}s`;

    EcoNet.rxLastReportTime = now;
    EcoNet.rxBytesSinceLastReport = 0;
  }

  if (EcoNet.fileStream) {
    const activeStream = EcoNet.fileStream;
    EcoNet.writeQueue = EcoNet.writeQueue
      .then(async () => {
        if (!EcoNet.isReceiving || EcoNet.fileStream !== activeStream) return;
        await activeStream.write(bytes);
        EcoNet.receivedSize += bytes.byteLength;
        updateLiveCompressionStats(
          EcoNet.receivedSize,
          EcoNet.rxCompressedBytes,
          EcoNet.rxLastMode,
        );
        updateReceiveProgress(
          Math.min(100, Math.floor((EcoNet.receivedSize / meta.size) * 100)),
          EcoNet.receivedSize,
          meta.size,
        );
        if (EcoNet.receivedSize >= meta.size) {
          EcoNet.isReceiving = false;
          await activeStream.close();
          if (EcoNet.fileStream === activeStream) EcoNet.fileStream = null;
          sendFileAck(transferId);
          onTransferComplete("receiver");
        }
      })
      .catch((err) => {
        console.warn("Disk write stream error:", err);
      });
  } else {
    EcoNet.receiveBuffer.push(bytes);
    EcoNet.receivedSize += bytes.byteLength;
    updateLiveCompressionStats(
      EcoNet.receivedSize,
      EcoNet.rxCompressedBytes,
      EcoNet.rxLastMode,
    );
    updateReceiveProgress(
      Math.min(100, Math.floor((EcoNet.receivedSize / meta.size) * 100)),
      EcoNet.receivedSize,
      meta.size,
    );
    if (EcoNet.receivedSize >= meta.size) {
      EcoNet.isReceiving = false;
      const blob = new Blob(EcoNet.receiveBuffer, { type: meta.type });
      EcoNet.receiveBuffer = [];
      triggerBlobDownload(blob, meta.name);
      sendFileAck(transferId);
      onTransferComplete("receiver");
    }
  }
}

function sendFileAck(transferId) {
  if (EcoNet.dataChannel && EcoNet.dataChannel.readyState === "open") {
    EcoNet.dataChannel.send(JSON.stringify({ type: "file-ack", transferId }));
  }
}

function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// SENDER PIPELINE
function sendFileOverChannel(file) {
  if (!EcoNet.pc || !EcoNet.dataChannel || EcoNet.dataChannel.readyState !== "open") {
    return false;
  }

  const transferId = EcoProtocol.computeTransferId(file);
  EcoNet.activeSendFile = file;
  EcoNet.activeTransferId = transferId;
  EcoNet.lastConfirmedOffset = 0;
  EcoNet.sendAborted = false;

  EcoNet.dataChannel.send(
    JSON.stringify({
      type: "start",
      transferId,
      meta: {
        name: file.name,
        size: file.size,
        type: file.type,
        lastModified: file.lastModified || 0,
      },
    }),
  );
  $("prog-sub").textContent = "Waiting for peer to accept…";
  return true;
}

function waitForChannelDrain() {
  return new Promise((resolve) => {
    if (
      !EcoNet.dataChannel ||
      EcoNet.dataChannel.readyState !== "open" ||
      EcoNet.sendAborted
    ) {
      resolve(false);
      return;
    }
    if (EcoNet.dataChannel.bufferedAmount === 0) {
      resolve(true);
      return;
    }
    const timer = setInterval(() => {
      if (
        !EcoNet.dataChannel ||
        EcoNet.dataChannel.readyState !== "open" ||
        EcoNet.sendAborted
      ) {
        clearInterval(timer);
        resolve(false);
      } else if (EcoNet.dataChannel.bufferedAmount === 0) {
        clearInterval(timer);
        resolve(true);
      }
    }, 20);
  });
}

function waitForFileAck(timeoutMs = 30000) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      EcoNet.pendingAckResolver = null;
      resolve(true);
    }, timeoutMs);
    EcoNet.pendingAckResolver = (ok) => {
      clearTimeout(timer);
      resolve(ok);
    };
  });
}

async function* createSourceStream(file, startOffset, chunkSize) {
  const sliced = startOffset > 0 ? file.slice(startOffset) : file;
  if (typeof sliced.stream === "function") {
    const reader = sliced.stream().getReader();
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        yield value;
      }
    } finally {
      reader.releaseLock();
    }
    return;
  }
  let pos = startOffset;
  while (pos < file.size) {
    const buf = await file.slice(pos, pos + chunkSize).arrayBuffer();
    yield new Uint8Array(buf);
    pos += buf.byteLength;
  }
}

async function startSendingChunks(resumeOffset = 0) {
  const file = EcoNet.activeSendFile;
  const transferId = EcoNet.activeTransferId;
  if (!file || !EcoNet.dataChannel) return;

  let offset = Math.max(0, Math.min(resumeOffset, file.size));
  let totalCompressedSent = 0;
  const startTime = performance.now();
  let lastReportTime = startTime;
  let bytesSinceLastReport = 0;
  let peakSpeed = 0;
  let lastModeLabel = "LZ77 + RLE + Huffman";
  let framesSent = 0;

  const netChunkSize = COMP_CHUNK_SIZE;

  EcoNet.dataChannel.bufferedAmountLowThreshold = BUFFER_LOW;

  $("prog-sub").textContent =
    offset > 0
      ? `Resuming compressed stream from ${fmtBytes(offset)}…`
      : "Compressing on the fly & streaming…";

  if (file.size === 0) {
    const ackPromise = waitForFileAck();
    EcoNet.dataChannel.send(
      EcoCodec.compressFrame(new Uint8Array(0), { allowCompression: true }),
    );
    await waitForChannelDrain();
    await ackPromise;
    EcoNet.activeSendFile = null;
    $("prog-bar").style.width = "100%";
    $("prog-pct").textContent = "100%";
    $("speedo-val").textContent = "Instant";
    $("s-time").textContent = "< 1s";
    onTransferComplete("sender", 0, 0);
    return;
  }

  const streamCompressor = new EcoStreamCompressor({
    chunkSize: netChunkSize,
    allowCompression: true,
    adaptiveProbe: false,
  });

  const source = createSourceStream(file, offset, netChunkSize);

  for await (const { frame, rawLength } of streamCompressor.compressStreamEntries(source)) {
    if (EcoNet.sendAborted || EcoNet.activeSendFile !== file) return;
    if (!EcoNet.dataChannel || EcoNet.dataChannel.readyState !== "open") return;

    if (EcoNet.dataChannel.bufferedAmount > BUFFER_MAX) {
      await new Promise((resolve) => {
        const checkClosed = setInterval(() => {
          if (
            !EcoNet.dataChannel ||
            EcoNet.dataChannel.readyState !== "open" ||
            EcoNet.sendAborted
          ) {
            clearInterval(checkClosed);
            resolve();
          }
        }, 100);
        EcoNet.dataChannel.onbufferedamountlow = () => {
          EcoNet.dataChannel.onbufferedamountlow = null;
          clearInterval(checkClosed);
          resolve();
        };
      });
    }

    if (EcoNet.sendAborted || EcoNet.activeSendFile !== file) return;
    if (!EcoNet.dataChannel || EcoNet.dataChannel.readyState !== "open") return;

    lastModeLabel = EcoProtocol.formatModeLabel(frame[0]);
    EcoNet.dataChannel.send(frame);

    totalCompressedSent += frame.byteLength;
    offset += rawLength;
    EcoNet.lastConfirmedOffset = offset;
    bytesSinceLastReport += rawLength;
    framesSent++;

    if (framesSent % 4 === 0) {
      await new Promise((r) => setTimeout(r, 0));
    }

    const now = performance.now();
    const timeDiff = now - lastReportTime;
    const isLast = offset >= file.size;

    if (timeDiff > 200 || isLast) {
      const safeMs = timeDiff > 0 ? timeDiff : 1;
      const speedBps = bytesSinceLastReport / (safeMs / 1000);
      const speedMbps = speedBps / (1024 * 1024);

      $("speedo-val").textContent =
        isLast && timeDiff < 50 && speedMbps > 100
          ? "Instant"
          : `${speedMbps.toFixed(1)} MB/s`;

      if (speedMbps > peakSpeed && speedMbps < 10000) {
        peakSpeed = speedMbps;
        $("peak-spd").textContent = speedMbps.toFixed(1);
      }

      $("speedo-bar").style.width = `${Math.min(100, Math.max(4, (speedMbps / 25) * 100))}%`;
      updateLiveCompressionStats(offset, totalCompressedSent, lastModeLabel);

      const remaining = Math.max(0, file.size - offset);
      const secs = speedBps > 0 ? remaining / speedBps : 0;
      $("s-time").textContent = secs < 2 ? "< 2s" : `~${Math.ceil(secs)}s`;

      updateSendProgress(
        Math.min(100, Math.floor((offset / file.size) * 100)),
        offset,
        file.size,
      );

      lastReportTime = now;
      bytesSinceLastReport = 0;
    }
  }

  if (EcoNet.sendAborted || EcoNet.activeSendFile !== file) return;

  $("prog-sub").textContent = "Verifying auto-extraction…";
  const ackPromise = waitForFileAck();
  const drained = await waitForChannelDrain();
  if (!drained || EcoNet.sendAborted) return;

  await ackPromise;
  if (EcoNet.sendAborted) return;

  EcoNet.activeSendFile = null;
  EcoNet.pausedSendState = null;
  if (EcoNet.dataChannel) EcoNet.dataChannel.onbufferedamountlow = null;

  onTransferComplete("sender", file.size - resumeOffset, totalCompressedSent, transferId);
}

function updateLiveCompressionStats(origBytes, compBytes, modeLabel) {
  if (origBytes <= 0) return;
  const saved = origBytes - compBytes;
  const pct = Math.max(0, Math.round((saved / origBytes) * 100));

  if ($("s-comp")) $("s-comp").textContent = fmtBytes(compBytes);
  if ($("s-saved")) $("s-saved").textContent = saved > 0 ? fmtBytes(saved) : "0 B";
  if ($("c-pct")) $("c-pct").innerHTML = `${pct}<sup>%</sup>`;
  if ($("c-detail")) {
    $("c-detail").innerHTML = `Mode: <strong>${modeLabel}</strong> · ${fmtBytes(compBytes)} sent of ${fmtBytes(origBytes)} processed.`;
  }
}

function updateSendProgress(pct, transferred, total) {
  $("prog-bar").style.width = `${pct}%`;
  $("prog-pct").textContent = `${pct}%`;
  $("speedo-sub").textContent = `${fmtBytes(transferred)} of ${fmtBytes(total)}`;
}

function updateReceiveProgress(pct, received, total) {
  $("prog-bar").style.width = `${pct}%`;
  $("prog-pct").textContent = `${pct}%`;
  $("speedo-sub").textContent = `${fmtBytes(received)} of ${fmtBytes(total)}`;
  $("prog-sub").textContent = pct < 100 ? "Receiving stream…" : "File saved";
}

function showReceiveUI(meta, isResume = false) {
  if (typeof window.switchMobileTab === "function" && window.innerWidth < 1024) {
    window.switchMobileTab("transfer");
  }
  $("sec-success").style.display = "none";
  $("send-file-desc").textContent = `${meta.name} · ${fmtBytes(meta.size)}`;
  $("send-peer-desc").textContent = isResume ? "Resuming incoming stream" : "Incoming from connected peer";

  show("sec-compression");
  $("s-orig").textContent = fmtBytes(meta.size);
  $("s-comp").textContent = "—";
  $("s-saved").textContent = "—";
  $("s-time").textContent = "Measuring";

  show("sec-send", "reveal");
  setStep(3);
  hide("send-idle");
  show("send-active");

  const oldBtn = $("accept-save-btn");
  if (oldBtn) oldBtn.remove();
  $("prog-track-wrap").style.display = "";
  $("speedo-card").style.display = "";

  $("prog-title").textContent = isResume ? "Resuming file…" : "Receiving file…";
  if (!isResume) {
    $("prog-bar").style.width = "0%";
    $("prog-pct").textContent = "0%";
    $("speedo-val").textContent = "0.0 MB/s";
    $("speedo-bar").style.width = "0%";
    $("speedo-sub").textContent = `0 B of ${fmtBytes(meta.size)}`;
  }
  $("prog-sub").textContent = `${meta.name}`;
  toast("download", isResume ? "Resuming file" : "Incoming file", `${meta.name} · ${fmtBytes(meta.size)}`);
}
