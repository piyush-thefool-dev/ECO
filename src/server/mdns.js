/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
   LAN mDNS DISCOVERY SERVICE
   Uses UDP multicast (224.0.0.251:5353) with zero external dependencies
   to announce and discover local ECO servers on the same Wi-Fi/LAN.
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */

const dgram = require("node:dgram");
const crypto = require("node:crypto");
const os = require("node:os");

const MDNS_ADDR = "224.0.0.251";
const MDNS_PORT = 5353;
const BEACON_MAGIC = "ECO-MDNS-V1:";

class LanMdnsDiscovery {
  /**
   * @param {{ getAnnouncement: () => { ip: string, port: number, peers: Array }, onChange?: () => void }} opts
   */
  constructor(opts) {
    this.instanceId = crypto.randomUUID();
    this.hostname = os.hostname();
    this.getAnnouncement = opts.getAnnouncement;
    this.onChange = opts.onChange || (() => {});
    this.remoteInstances = new Map();
    this.socket = null;
    this.interval = null;
  }

  start() {
    if (this.socket) return;
    try {
      const sock = dgram.createSocket({ type: "udp4", reuseAddr: true });
      this.socket = sock;

      sock.on("error", () => {
        this.stop();
      });

      sock.on("message", (msg) => {
        const text = msg.toString("utf8");
        if (!text.startsWith(BEACON_MAGIC)) return;
        try {
          const payload = JSON.parse(text.slice(BEACON_MAGIC.length));
          if (!payload || payload.instanceId === this.instanceId) return;
          if (typeof payload.ip !== "string" || !Number.isInteger(payload.port)) return;

          this.remoteInstances.set(payload.instanceId, {
            instanceId: payload.instanceId,
            hostname: String(payload.hostname || "LAN Device").slice(0, 64),
            ip: payload.ip,
            port: payload.port,
            peers: Array.isArray(payload.peers) ? payload.peers.slice(0, 20) : [],
            lastSeen: Date.now(),
          });
          this.onChange();
        } catch {
          // Ignore malformed or unrelated packets on port 5353
        }
      });

      sock.bind(MDNS_PORT, () => {
        try {
          sock.addMembership(MDNS_ADDR);
          sock.setMulticastTTL(255);
          sock.setMulticastLoopback(false);
          this.broadcast();
        } catch {
          this.stop();
        }
      });

      this.interval = setInterval(() => {
        this.pruneStale();
        this.broadcast();
      }, 4000);
      this.interval.unref();
    } catch {
      this.stop();
    }
  }

  broadcast() {
    if (!this.socket) return;
    try {
      const info = this.getAnnouncement();
      const payload = JSON.stringify({
        instanceId: this.instanceId,
        hostname: this.hostname,
        ip: info.ip,
        port: info.port,
        peers: info.peers || [],
      });
      const buf = Buffer.from(BEACON_MAGIC + payload, "utf8");
      this.socket.send(buf, 0, buf.length, MDNS_PORT, MDNS_ADDR);
    } catch {
      // Non-fatal in restricted network environments
    }
  }

  pruneStale() {
    const cutoff = Date.now() - 15000;
    let changed = false;
    for (const [id, entry] of this.remoteInstances.entries()) {
      if (entry.lastSeen < cutoff) {
        this.remoteInstances.delete(id);
        changed = true;
      }
    }
    if (changed) this.onChange();
  }

  getDiscoveredPeers() {
    this.pruneStale();
    const result = [];
    for (const inst of this.remoteInstances.values()) {
      for (const peer of inst.peers) {
        result.push({
          id: `mdns:${inst.instanceId}:${peer.code}`,
          code: peer.code,
          deviceName: peer.deviceName || inst.hostname,
          locked: Boolean(peer.locked),
          url: `http://${inst.ip}:${inst.port}/?room=${encodeURIComponent(peer.code)}`,
          source: "mdns",
        });
      }
    }
    return result;
  }

  stop() {
    if (this.interval) {
      clearInterval(this.interval);
      this.interval = null;
    }
    if (this.socket) {
      try {
        this.socket.close();
      } catch {
        // Ignore close errors
      }
      this.socket = null;
    }
    this.remoteInstances.clear();
  }
}

module.exports = { LanMdnsDiscovery };
