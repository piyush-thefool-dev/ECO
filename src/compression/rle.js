/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
   RUN-LENGTH ENCODER
   Pre-processes byte streams by collapsing consecutive repeated bytes
   into [count (1-255), value] pairs.
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */

class RLEncoder {
  /**
   * Encodes a Uint8Array using 8-bit run-length pairs [count, byte].
   * @param {Uint8Array} uint8Array
   * @returns {Uint8Array}
   */
  static encode(uint8Array) {
    if (!uint8Array || uint8Array.length === 0) return new Uint8Array(0);

    const encoded = new Uint8Array(uint8Array.length * 2);
    let outIdx = 0;
    let count = 1;
    let currentByte = uint8Array[0];

    for (let i = 1; i < uint8Array.length; i++) {
      if (uint8Array[i] === currentByte && count < 255) {
        count++;
      } else {
        encoded[outIdx++] = count;
        encoded[outIdx++] = currentByte;
        currentByte = uint8Array[i];
        count = 1;
      }
    }
    encoded[outIdx++] = count;
    encoded[outIdx++] = currentByte;

    return encoded.slice(0, outIdx);
  }

  /**
   * Decodes an RLE-encoded byte stream back to original bytes.
   * @param {Uint8Array} encodedArray
   * @returns {Uint8Array}
   */
  static decode(encodedArray) {
    if (!encodedArray || encodedArray.length === 0) return new Uint8Array(0);
    if (encodedArray.length % 2 !== 0) {
      throw new Error("Invalid RLE stream: odd byte length");
    }

    let totalLen = 0;
    for (let i = 0; i < encodedArray.length; i += 2) {
      const count = encodedArray[i];
      if (count === 0) {
        throw new Error("Invalid RLE stream: zero run count");
      }
      totalLen += count;
    }

    const decoded = new Uint8Array(totalLen);
    let outIdx = 0;

    for (let i = 0; i < encodedArray.length; i += 2) {
      const count = encodedArray[i];
      const byte = encodedArray[i + 1];
      decoded.fill(byte, outIdx, outIdx + count);
      outIdx += count;
    }
    return decoded;
  }
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = RLEncoder;
} else if (typeof window !== "undefined") {
  window.RLEncoder = RLEncoder;
}
