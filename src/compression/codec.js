/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
   ECO ADAPTIVE FRAME CODEC
   Packs chunks into self-describing Uint8Array frames, choosing the
   smallest among Raw (0), Huffman (1), RLE+Huffman (2), LZ77+Huffman (3),
   and combined RLE+LZ77+Huffman (4), plus text envelopes (0x10).
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */

const RLEncoderRef =
  typeof RLEncoder !== "undefined" ? RLEncoder : require("./rle.js");
const HuffmanCoderRef =
  typeof HuffmanCoder !== "undefined" ? HuffmanCoder : require("./huffman.js");
const LZ77EncoderRef =
  typeof LZ77Encoder !== "undefined" ? LZ77Encoder : require("./lz77.js");

const MODE_RAW = 0;
const MODE_HUFFMAN = 1;
const MODE_RLE_HUFFMAN = 2;
const MODE_LZ_HUFFMAN = 3;
const MODE_RLE_LZ_HUFFMAN = 4;
const ENVELOPE_TEXT = 0x10;
const HEADER_BYTES = 11; // 1 mode + 4 stageLen + 4 bitLen + 2 treeLen
const EXT_HEADER_BYTES = 15; // + 4 mid/origLen

class EcoCodec {
  static get MODE_RAW() {
    return MODE_RAW;
  }
  static get MODE_HUFFMAN() {
    return MODE_HUFFMAN;
  }
  static get MODE_RLE_HUFFMAN() {
    return MODE_RLE_HUFFMAN;
  }
  static get MODE_LZ_HUFFMAN() {
    return MODE_LZ_HUFFMAN;
  }
  static get MODE_RLE_LZ_HUFFMAN() {
    return MODE_RLE_LZ_HUFFMAN;
  }
  static get ENVELOPE_TEXT() {
    return ENVELOPE_TEXT;
  }

  static hasExtendedLength(mode) {
    return mode === MODE_LZ_HUFFMAN || mode === MODE_RLE_LZ_HUFFMAN;
  }

  static buildCompressedFrame(mode, encoded, stageByteLength, extraLen = 0) {
    const treeBytes = HuffmanCoderRef.serializeTree(encoded.tree);
    const hasExtra = this.hasExtendedLength(mode);
    const hdrSize = hasExtra ? EXT_HEADER_BYTES : HEADER_BYTES;
    const frame = new Uint8Array(
      hdrSize + treeBytes.byteLength + encoded.buffer.byteLength,
    );
    const view = new DataView(frame.buffer);

    frame[0] = mode;
    view.setUint32(1, stageByteLength, false);
    view.setUint32(5, encoded.bitLength, false);
    view.setUint16(9, treeBytes.byteLength, false);
    if (hasExtra) {
      view.setUint32(11, extraLen, false);
    }

    frame.set(treeBytes, hdrSize);
    frame.set(encoded.buffer, hdrSize + treeBytes.byteLength);
    return frame;
  }

  /**
   * Encodes a chunk into a compact self-describing Uint8Array frame.
   * Evaluates Huffman, RLE+Huffman, LZ77+Huffman, and combined RLE+LZ77+Huffman,
   * never expanding past raw (+1 byte tag).
   * @param {Uint8Array} rawBytes
   * @param {{ allowCompression?: boolean }} [options]
   * @returns {Uint8Array}
   */
  static compressFrame(rawBytes, options = {}) {
    const allowCompression = options.allowCompression !== false;
    const raw =
      rawBytes instanceof Uint8Array ? rawBytes : new Uint8Array(rawBytes || 0);

    const makeRawFrame = () => {
      const frame = new Uint8Array(1 + raw.byteLength);
      frame[0] = MODE_RAW;
      frame.set(raw, 1);
      return frame;
    };

    if (!allowCompression || raw.byteLength < 24) {
      return makeRawFrame();
    }

    let bestFrame = makeRawFrame();

    const huffOnly = HuffmanCoderRef.encode(raw);
    const huffFrame = this.buildCompressedFrame(
      MODE_HUFFMAN,
      huffOnly,
      huffOnly.byteLength,
    );
    if (huffFrame.byteLength < bestFrame.byteLength) {
      bestFrame = huffFrame;
    }

    const rleBytes = RLEncoderRef.encode(raw);
    if (rleBytes.byteLength <= raw.byteLength) {
      const rleHuff = HuffmanCoderRef.encode(rleBytes);
      const rleFrame = this.buildCompressedFrame(
        MODE_RLE_HUFFMAN,
        rleHuff,
        rleHuff.byteLength,
      );
      if (rleFrame.byteLength < bestFrame.byteLength) {
        bestFrame = rleFrame;
      }

      if (rleBytes.byteLength >= 32) {
        const rleLzBytes = LZ77EncoderRef.encode(rleBytes);
        if (rleLzBytes.byteLength < rleBytes.byteLength) {
          const rleLzHuff = HuffmanCoderRef.encode(rleLzBytes);
          const combinedFrame = this.buildCompressedFrame(
            MODE_RLE_LZ_HUFFMAN,
            rleLzHuff,
            rleLzHuff.byteLength,
            rleBytes.byteLength,
          );
          if (combinedFrame.byteLength < bestFrame.byteLength) {
            bestFrame = combinedFrame;
          }
        }
      }
    }

    if (raw.byteLength >= 32) {
      const lzBytes = LZ77EncoderRef.encode(raw);
      if (lzBytes.byteLength < raw.byteLength) {
        const lzHuff = HuffmanCoderRef.encode(lzBytes);
        const lzFrame = this.buildCompressedFrame(
          MODE_LZ_HUFFMAN,
          lzHuff,
          lzHuff.byteLength,
          raw.byteLength,
        );
        if (lzFrame.byteLength < bestFrame.byteLength) {
          bestFrame = lzFrame;
        }
      }
    }

    return bestFrame;
  }

  /**
   * Decodes any EcoCodec binary frame back into exact original bytes.
   * @param {Uint8Array | ArrayBuffer} frameInput
   * @returns {Uint8Array}
   */
  static decompressFrame(frameInput) {
    const frame =
      frameInput instanceof Uint8Array ? frameInput : new Uint8Array(frameInput);
    if (frame.byteLength === 0) {
      throw new Error("Empty EcoCodec frame");
    }

    const mode = frame[0];
    if (mode === MODE_RAW) {
      return frame.slice(1);
    }

    const hasExtra = this.hasExtendedLength(mode);
    const hdrSize = hasExtra ? EXT_HEADER_BYTES : HEADER_BYTES;
    if (frame.byteLength < hdrSize) {
      throw new Error("Truncated EcoCodec frame header");
    }

    const view = new DataView(frame.buffer, frame.byteOffset, frame.byteLength);
    const stageByteLength = view.getUint32(1, false);
    const bitLength = view.getUint32(5, false);
    const treeLen = view.getUint16(9, false);
    const extraLen = hasExtra ? view.getUint32(11, false) : stageByteLength;

    const payloadStart = hdrSize + treeLen;
    if (payloadStart > frame.byteLength) {
      throw new Error("Truncated EcoCodec tree payload");
    }

    const treeBytes = frame.subarray(hdrSize, payloadStart);
    const packedBytes = frame.subarray(payloadStart);
    const tree = HuffmanCoderRef.deserializeTree(treeBytes);
    const huffmanOut = HuffmanCoderRef.decode(
      packedBytes,
      bitLength,
      tree,
      stageByteLength,
    );

    if (mode === MODE_HUFFMAN) {
      return huffmanOut;
    }
    if (mode === MODE_RLE_HUFFMAN) {
      return RLEncoderRef.decode(huffmanOut);
    }
    if (mode === MODE_LZ_HUFFMAN) {
      return LZ77EncoderRef.decode(huffmanOut, extraLen);
    }
    if (mode === MODE_RLE_LZ_HUFFMAN) {
      return RLEncoderRef.decode(LZ77EncoderRef.decode(huffmanOut, extraLen));
    }

    throw new Error(`Unknown EcoCodec frame mode: ${mode}`);
  }

  /**
   * Compresses structured JSON payloads (chat, clipboard) into a binary envelope.
   * @param {object} obj
   * @returns {Uint8Array}
   */
  static encodeTextEnvelope(obj) {
    const raw = new TextEncoder().encode(JSON.stringify(obj));
    const compressed = this.compressFrame(raw, { allowCompression: true });
    const envelope = new Uint8Array(1 + compressed.byteLength);
    envelope[0] = ENVELOPE_TEXT;
    envelope.set(compressed, 1);
    return envelope;
  }

  static isTextEnvelope(bytes) {
    return (
      bytes instanceof Uint8Array &&
      bytes.byteLength >= 2 &&
      bytes[0] === ENVELOPE_TEXT
    );
  }

  static decodeTextEnvelope(envelope) {
    if (!this.isTextEnvelope(envelope)) {
      throw new Error("Invalid EcoCodec text envelope");
    }
    const raw = this.decompressFrame(envelope.subarray(1));
    return JSON.parse(new TextDecoder().decode(raw));
  }
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = EcoCodec;
} else if (typeof window !== "undefined") {
  window.EcoCodec = EcoCodec;
}
