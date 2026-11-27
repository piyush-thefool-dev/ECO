const test = require("node:test");
const assert = require("node:assert/strict");
const { io: Client } = require("socket.io-client");
const crypto = require("node:crypto");

const { createEcoServer } = require("../src/server/server.js");

function sha256Hex(text) {
  return crypto.createHash("sha256").update(text).digest("hex");
}

function connectClient(url) {
  return new Promise((resolve, reject) => {
    const client = Client(url, {
      transports: ["websocket"],
      forceNew: true,
    });
    client.once("connect", () => resolve(client));
    client.once("connect_error", reject);
  });
}

function onceEvent(socket, event, timeoutMs = 2000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Timed out waiting for "${event}"`)),
      timeoutMs,
    );
    socket.once(event, (data) => {
      clearTimeout(timer);
      resolve(data);
    });
  });
}

test("Signaling server endpoints, room isolation, PIN lock, and LAN peers", async () => {
  const srv = createEcoServer({ port: 0, enableMdns: false });
  await srv.start();
  const port = srv.getPort();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // Health and local IP endpoints
    const healthRes = await fetch(`${baseUrl}/health`);
    assert.equal(healthRes.status, 200);
    const health = await healthRes.json();
    assert.equal(health.ok, true);

    const ipRes = await fetch(`${baseUrl}/get-local-ip`);
    assert.equal(ipRes.status, 200);
    const ipData = await ipRes.json();
    assert.ok(typeof ipData.ip === "string" && ipData.ip.length > 0);
    assert.equal(ipData.port, port);

    const staticAssets = [
      "/",
      "/public/style.css",
      "/src/compression/rle.js",
      "/src/compression/huffman.js",
      "/src/compression/lz77.js",
      "/src/compression/codec.js",
      "/src/compression/stream.js",
      "/src/transport/protocol.js",
      "/src/transport/webrtc.js",
      "/src/ui/script.js",
      "/api/peers",
    ];
    for (const assetPath of staticAssets) {
      const res = await fetch(`${baseUrl}${assetPath}`);
      assert.equal(res.status, 200, `Expected 200 for ${assetPath}`);
    }

    // Internal project/server files must NOT be exposed over HTTP
    for (const privatePath of ["/package.json", "/src/server/server.js", "/tests/server.test.js"]) {
      const res = await fetch(`${baseUrl}${privatePath}`);
      assert.equal(res.status, 404, `Expected 404 for ${privatePath}`);
    }

    const peerA = await connectClient(baseUrl);
    const peerB = await connectClient(baseUrl);
    const peerC = await connectClient(baseUrl);

    try {
      // Peer A joins their own code and updates PIN
      const pinHash = sha256Hex("PINE-1234:4242");
      peerA.emit("join-room", { code: "PINE-1234", pinHash });
      await new Promise((r) => setTimeout(r, 50));

      // Duplicate join by Peer A must NOT trigger ready or self-offer
      let selfReady = false;
      peerA.once("ready", () => {
        selfReady = true;
      });
      peerA.emit("join-room", { code: "PINE-1234", pinHash });
      await new Promise((r) => setTimeout(r, 50));
      assert.equal(selfReady, false);

      // Peer B first creates their own room MINT-5678 and announces on LAN
      peerB.emit("join-room", { code: "MINT-5678" });
      const lanListPromise = onceEvent(peerA, "lan-peers");
      peerB.emit("register-lan-peer", {
        code: "MINT-5678",
        deviceName: "Pixel Phone",
        locked: false,
      });
      const lanList = await lanListPromise;
      assert.ok(lanList.some((p) => p.code === "MINT-5678" && p.deviceName === "Pixel Phone"));

      // Peer B tries joining locked room without PIN -> pin-required
      const pinReqPromise = onceEvent(peerB, "pin-required");
      peerB.emit("join-room", { code: "PINE-1234" });
      await pinReqPromise;

      // Peer B tries wrong PIN -> pin-invalid
      const pinBadPromise = onceEvent(peerB, "pin-invalid");
      peerB.emit("join-room", { code: "PINE-1234", pinHash: sha256Hex("PINE-1234:0000") });
      await pinBadPromise;

      // Peer B tries correct PIN -> enters pending state and Peer A receives connection-request
      const reqPromise1 = onceEvent(peerA, "connection-request");
      const pendingPromise1 = onceEvent(peerB, "connection-pending");
      peerB.emit("join-room", {
        code: "PINE-1234",
        pinHash,
        deviceName: "Pixel Phone",
      });
      const [req1] = await Promise.all([reqPromise1, pendingPromise1]);
      assert.equal(req1.code, "PINE-1234");
      assert.equal(req1.deviceName, "Pixel Phone");

      // Peer A rejects the request -> Peer B receives connection-rejected
      const rejectedPromise = onceEvent(peerB, "connection-rejected");
      peerA.emit("connection-response", {
        code: "PINE-1234",
        requesterId: req1.requesterId,
        accepted: false,
      });
      await rejectedPromise;

      // Peer B requests again -> Peer A accepts -> ready & peer-joined fire, and MINT-5678 is vacated
      const reqPromise2 = onceEvent(peerA, "connection-request");
      const pendingPromise2 = onceEvent(peerB, "connection-pending");
      peerB.emit("join-room", {
        code: "PINE-1234",
        pinHash,
        deviceName: "Pixel Phone",
      });
      const [req2] = await Promise.all([reqPromise2, pendingPromise2]);

      const readyPromise = onceEvent(peerB, "ready");
      const joinedPromise = onceEvent(peerA, "peer-joined");
      peerA.emit("connection-response", {
        code: "PINE-1234",
        requesterId: req2.requesterId,
        accepted: true,
      });
      await Promise.all([readyPromise, joinedPromise]);

      // Peer C tries joining full room -> room-full
      const fullPromise = onceEvent(peerC, "room-full");
      peerC.emit("join-room", { code: "PINE-1234", pinHash });
      await fullPromise;

      // Peer C cannot spoof an offer into PINE-1234
      let spoofReceived = false;
      peerA.once("offer", () => {
        spoofReceived = true;
      });
      peerC.emit("offer", { code: "PINE-1234", data: { sdp: "evil" } });
      await new Promise((r) => setTimeout(r, 50));
      assert.equal(spoofReceived, false);
    } finally {
      peerA.close();
      peerB.close();
      peerC.close();
    }
  } finally {
    await srv.stop();
  }
});
