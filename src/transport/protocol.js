/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
   ECO TRANSFER PROTOCOL HELPERS
   Pure helpers shared between the browser transport layer and Node tests.
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */

class EcoProtocol {
  /**
   * Sanitizes a peer-supplied filename to strip traversal paths and unsafe characters.
   * @param {unknown} rawName
   * @returns {string}
   */
  static sanitizeFilename(rawName) {
    if (typeof rawName !== "string") return "received-file";
    const base = rawName.split(/[\\/]/).pop() || "";
    const cleaned = base
      .replace(/[\u0000-\u001f\u007f<>:"|?*]/g, "")
      .trim();
    if (!cleaned || cleaned === "." || cleaned === "..") {
      return "received-file";
    }
    return cleaned.slice(0, 200);
  }

  /**
   * All files are routed through the streaming compressor (no file type is skipped).
   * EcoCodec handles lossless non-expansion per chunk automatically.
   * @returns {boolean}
   */
  static shouldSkipCompression() {
    return false;
  }

  /**
   * Validates and sanitizes incoming file metadata received over WebRTC.
   * @param {unknown} meta
   * @returns {{ name: string, size: number, type: string } | null}
   */
  static validateMeta(meta) {
    if (!meta || typeof meta !== "object") return null;
    if (!Number.isInteger(meta.size) || meta.size < 0) return null;

    return {
      name: this.sanitizeFilename(meta.name),
      size: meta.size,
      type: typeof meta.type === "string" ? meta.type.slice(0, 128) : "",
    };
  }

  /**
   * Builds a deterministic identifier for a file to support mid-transfer resume.
   * @param {{ name?: string, size?: number, lastModified?: number }} meta
   * @returns {string}
   */
  static computeTransferId(meta = {}) {
    const name = this.sanitizeFilename(meta.name || "file");
    const size = Number.isInteger(meta.size) ? meta.size : 0;
    const mtime = Number.isFinite(meta.lastModified) ? meta.lastModified : 0;
    return `${name}:${size}:${mtime}`;
  }

  /**
   * Determines valid resume byte offset if a paused partial transfer matches.
   * @param {{ transferId?: string, size?: number, receivedSize?: number } | null} partial
   * @param {string} transferId
   * @param {number} totalSize
   * @returns {number}
   */
  static getResumeOffset(partial, transferId, totalSize) {
    if (!partial || !transferId) return 0;
    if (partial.transferId !== transferId) return 0;
    if (partial.size !== totalSize) return 0;
    if (
      !Number.isInteger(partial.receivedSize) ||
      partial.receivedSize <= 0 ||
      partial.receivedSize >= totalSize
    ) {
      return 0;
    }
    return partial.receivedSize;
  }

  /**
   * Normalizes and validates a room share code.
   * @param {unknown} code
   * @returns {string | null}
   */
  static normalizeRoomCode(code) {
    if (typeof code !== "string") return null;
    const normalized = code.trim().toUpperCase();
    if (!/^[A-Z0-9-]{4,32}$/.test(normalized)) return null;
    return normalized;
  }

  /**
   * Human-readable compression mode label for telemetry UI.
   * @param {number} modeByte
   * @returns {string}
   */
  static formatModeLabel(modeByte) {
    if (modeByte === 4) return "RLE + LZ77 + Huffman";
    if (modeByte === 3) return "LZ77 + Huffman";
    if (modeByte === 2) return "RLE + Huffman";
    if (modeByte === 1) return "Huffman";
    return "Non-expandable Pass";
  }
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = EcoProtocol;
} else if (typeof window !== "undefined") {
  window.EcoProtocol = EcoProtocol;
}
