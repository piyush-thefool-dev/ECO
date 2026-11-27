/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
   ECO ON-THE-FLY STREAMING COMPRESSOR & AUTO-EXTRACTOR
   Compresses any ReadableStream / chunk iterator incrementally in flight
   without pre-storing archives in RAM or on disk, and extracts chunks
   immediately on arrival.
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */

const EcoCodecRef =
  typeof EcoCodec !== "undefined" ? EcoCodec : require("./codec.js");

class EcoStreamCompressor {
  /**
   * @param {{ chunkSize?: number, allowCompression?: boolean, adaptiveProbe?: boolean }} [options]
   */
  constructor(options = {}) {
    this.chunkSize = options.chunkSize || 16384;
    this.allowCompression = options.allowCompression !== false;
    this.adaptiveProbe = Boolean(options.adaptiveProbe);
  }

  /**
   * Async generator yielding { frame, rawLength } pairs directly from a
   * ReadableStream or chunk iterable without pre-storing the full source.
   */
  async *compressStreamEntries(source) {
    let bypassRemaining = 0;
    let probeIncompressibleStreak = 0;
    let pending = new Uint8Array(0);

    const emitSlice = (slice) => {
      let tryCompress = this.allowCompression;
      if (tryCompress && this.adaptiveProbe && bypassRemaining > 0) {
        tryCompress = false;
        bypassRemaining--;
      }

      const frame = EcoCodecRef.compressFrame(slice, {
        allowCompression: tryCompress,
      });

      if (this.allowCompression && this.adaptiveProbe && tryCompress) {
        if (
          frame[0] === EcoCodecRef.MODE_RAW ||
          frame.byteLength > slice.byteLength * 0.98
        ) {
          probeIncompressibleStreak++;
          if (probeIncompressibleStreak >= 2) {
            bypassRemaining = 16;
          }
        } else {
          probeIncompressibleStreak = 0;
        }
      }

      return { frame, rawLength: slice.byteLength };
    };

    const appendBytes = (incoming) => {
      const chunk =
        incoming instanceof Uint8Array ? incoming : new Uint8Array(incoming);
      if (chunk.byteLength === 0) return;
      if (pending.byteLength === 0) {
        pending = chunk;
        return;
      }
      const combined = new Uint8Array(pending.byteLength + chunk.byteLength);
      combined.set(pending);
      combined.set(chunk, pending.byteLength);
      pending = combined;
    };

    if (source && typeof source.getReader === "function") {
      const reader = source.getReader();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          appendBytes(value);
          while (pending.byteLength >= this.chunkSize) {
            yield emitSlice(pending.subarray(0, this.chunkSize));
            pending = pending.subarray(this.chunkSize);
          }
        }
      } finally {
        reader.releaseLock();
      }
    } else if (source) {
      for await (const value of source) {
        appendBytes(value);
        while (pending.byteLength >= this.chunkSize) {
          yield emitSlice(pending.subarray(0, this.chunkSize));
          pending = pending.subarray(this.chunkSize);
        }
      }
    }

    if (pending.byteLength > 0) {
      yield emitSlice(pending);
    }
  }

  /**
   * Async generator yielding compressed EcoCodec Uint8Array frames directly
   * from a ReadableStream or iterable of byte chunks without buffering the full source.
   * @param {ReadableStream<Uint8Array> | AsyncIterable<Uint8Array> | Iterable<Uint8Array>} source
   */
  async *compressStream(source) {
    for await (const entry of this.compressStreamEntries(source)) {
      yield entry.frame;
    }
  }
}

class EcoStreamDecompressor {
  /**
   * Extracts a single compressed EcoCodec frame immediately back to original bytes.
   * @param {Uint8Array | ArrayBuffer} frame
   * @returns {Uint8Array}
   */
  pushFrame(frame) {
    return EcoCodecRef.decompressFrame(frame);
  }
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { EcoStreamCompressor, EcoStreamDecompressor };
} else if (typeof window !== "undefined") {
  window.EcoStreamCompressor = EcoStreamCompressor;
  window.EcoStreamDecompressor = EcoStreamDecompressor;
}
