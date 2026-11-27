/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
   LZ77 SLIDING-WINDOW ENCODER (LZSS 12-bit/4-bit)
   Collapses repeated substrings (JSON keys, code, HTML, logs) across a
   4KB sliding window before bit-level Huffman packing.
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */

const WINDOW_SIZE = 4096;
const MIN_MATCH = 3;
const MAX_MATCH = 18;
const HASH_BITS = 12;
const HASH_SIZE = 1 << HASH_BITS;
const HASH_MASK = HASH_SIZE - 1;
const MAX_CHAIN = 12;

class LZ77Encoder {
  static hash3(data, pos) {
    return (
      ((data[pos] << 8) ^ (data[pos + 1] << 4) ^ data[pos + 2]) & HASH_MASK
    );
  }

  /**
   * Encodes bytes into LZSS flag-grouped literal/back-reference blocks.
   * Each group has 1 flag byte (bits 0..7) followed by up to 8 tokens:
   *   bit = 0 -> 1 literal byte
   *   bit = 1 -> 2-byte match [((dist-1)>>4), (((dist-1)&0xF)<<4)|(len-3)]
   * @param {Uint8Array} uint8Array
   * @returns {Uint8Array}
   */
  static encode(uint8Array) {
    if (!uint8Array || uint8Array.length === 0) return new Uint8Array(0);

    const n = uint8Array.length;
    const head = new Int32Array(HASH_SIZE).fill(-1);
    const prev = new Int32Array(n).fill(-1);

    // Worst-case expansion is ~9/8x input size
    const out = new Uint8Array(Math.ceil(n * 1.15) + 16);
    let outIdx = 0;
    let pos = 0;

    while (pos < n) {
      const flagPos = outIdx++;
      let flags = 0;

      for (let bit = 0; bit < 8 && pos < n; bit++) {
        let bestLen = 0;
        let bestDist = 0;

        if (pos + MIN_MATCH <= n) {
          const h = this.hash3(uint8Array, pos);
          let matchPos = head[h];
          let steps = 0;
          const minAllowed = pos - WINDOW_SIZE;

          while (matchPos >= 0 && matchPos >= minAllowed && steps < MAX_CHAIN) {
            const maxPossible = Math.min(MAX_MATCH, n - pos);
            let len = 0;
            while (
              len < maxPossible &&
              uint8Array[matchPos + len] === uint8Array[pos + len]
            ) {
              len++;
            }
            if (len >= MIN_MATCH && len > bestLen) {
              bestLen = len;
              bestDist = pos - matchPos;
              if (bestLen === MAX_MATCH) break;
            }
            matchPos = prev[matchPos];
            steps++;
          }
        }

        if (bestLen >= MIN_MATCH) {
          flags |= 1 << bit;
          const d = bestDist - 1;
          const l = bestLen - MIN_MATCH;
          out[outIdx++] = (d >> 4) & 0xff;
          out[outIdx++] = ((d & 0x0f) << 4) | (l & 0x0f);

          const end = Math.min(pos + bestLen, n - MIN_MATCH + 1);
          for (let p = pos; p < end; p++) {
            const h = this.hash3(uint8Array, p);
            prev[p] = head[h];
            head[h] = p;
          }
          pos += bestLen;
        } else {
          if (pos + MIN_MATCH <= n) {
            const h = this.hash3(uint8Array, pos);
            prev[pos] = head[h];
            head[h] = pos;
          }
          out[outIdx++] = uint8Array[pos++];
        }
      }

      out[flagPos] = flags;
    }

    return out.slice(0, outIdx);
  }

  /**
   * Decodes LZSS token blocks back into the exact original byte array.
   * @param {Uint8Array} encodedArray
   * @param {number} expectedLength
   * @returns {Uint8Array}
   */
  static decode(encodedArray, expectedLength) {
    if (expectedLength === 0) return new Uint8Array(0);
    if (!encodedArray || encodedArray.length === 0) {
      throw new Error("Truncated LZ77 stream");
    }

    const out = new Uint8Array(expectedLength);
    let inIdx = 0;
    let outIdx = 0;

    while (outIdx < expectedLength) {
      if (inIdx >= encodedArray.length) {
        throw new Error("Truncated LZ77 stream");
      }
      const flags = encodedArray[inIdx++];

      for (let bit = 0; bit < 8 && outIdx < expectedLength; bit++) {
        if ((flags & (1 << bit)) === 0) {
          if (inIdx >= encodedArray.length) {
            throw new Error("Truncated LZ77 literal byte");
          }
          out[outIdx++] = encodedArray[inIdx++];
        } else {
          if (inIdx + 1 >= encodedArray.length) {
            throw new Error("Truncated LZ77 match pair");
          }
          const b0 = encodedArray[inIdx++];
          const b1 = encodedArray[inIdx++];
          const dist = ((b0 << 4) | (b1 >> 4)) + 1;
          const len = (b1 & 0x0f) + MIN_MATCH;

          if (dist < 1 || dist > outIdx) {
            throw new Error("Corrupt LZ77 back-reference distance");
          }
          if (outIdx + len > expectedLength) {
            throw new Error("Corrupt LZ77 match exceeds expected output size");
          }

          for (let k = 0; k < len; k++) {
            out[outIdx] = out[outIdx - dist];
            outIdx++;
          }
        }
      }
    }

    return out;
  }
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = LZ77Encoder;
} else if (typeof window !== "undefined") {
  window.LZ77Encoder = LZ77Encoder;
}
