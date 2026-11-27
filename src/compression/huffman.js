/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
   HUFFMAN CODER
   Custom bit-level Huffman coder with compact preorder binary tree
   serialization and safe handling of single-symbol inputs.
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */

class HuffmanNode {
  constructor(value, freq) {
    this.value = value;
    this.freq = freq;
    this.left = null;
    this.right = null;
  }
}

class HuffmanCoder {
  /**
   * Phase 1: Count occurrences for each byte value (0-255).
   * @param {Uint8Array} uint8Array
   * @returns {Uint32Array}
   */
  static getFrequencies(uint8Array) {
    const freqs = new Uint32Array(256);
    for (let i = 0; i < uint8Array.length; i++) {
      freqs[uint8Array[i]]++;
    }
    return freqs;
  }

  /**
   * Phase 2: Build deterministic Huffman tree from byte frequencies.
   * @param {Uint8Array} uint8Array
   * @returns {HuffmanNode | null}
   */
  static buildTree(uint8Array) {
    if (!uint8Array || uint8Array.length === 0) return null;

    const freqs = this.getFrequencies(uint8Array);
    const nodes = [];
    for (let val = 0; val < 256; val++) {
      if (freqs[val] > 0) {
        nodes.push(new HuffmanNode(val, freqs[val]));
      }
    }

    if (nodes.length === 0) return null;

    while (nodes.length > 1) {
      nodes.sort((a, b) => a.freq - b.freq);
      const left = nodes.shift();
      const right = nodes.shift();
      const parent = new HuffmanNode(null, left.freq + right.freq);
      parent.left = left;
      parent.right = right;
      nodes.push(parent);
    }

    return nodes[0];
  }

  /**
   * Phase 3: Generate binary code strings. Single-symbol trees map to "0".
   * @param {HuffmanNode | null} node
   * @param {string} currentCode
   * @param {Record<number, string>} codes
   * @returns {Record<number, string>}
   */
  static generateCodes(node, currentCode = "", codes = {}) {
    if (!node) return codes;
    if (node.value !== null) {
      codes[node.value] = currentCode || "0";
      return codes;
    }
    this.generateCodes(node.left, currentCode + "0", codes);
    this.generateCodes(node.right, currentCode + "1", codes);
    return codes;
  }

  /**
   * Phase 4: Pack bytes into a bitwise Uint8Array.
   * @param {Uint8Array} uint8Array
   * @returns {{ buffer: Uint8Array, tree: HuffmanNode | null, bitLength: number, byteLength: number }}
   */
  static encode(uint8Array) {
    if (!uint8Array || uint8Array.length === 0) {
      return {
        buffer: new Uint8Array(0),
        tree: null,
        bitLength: 0,
        byteLength: 0,
      };
    }

    const tree = this.buildTree(uint8Array);
    const codes = this.generateCodes(tree);

    let totalBits = 0;
    for (let i = 0; i < uint8Array.length; i++) {
      totalBits += codes[uint8Array[i]].length;
    }

    const packedBytes = new Uint8Array(Math.ceil(totalBits / 8));
    let bitIndex = 0;

    for (let i = 0; i < uint8Array.length; i++) {
      const code = codes[uint8Array[i]];
      for (let j = 0; j < code.length; j++) {
        if (code.charCodeAt(j) === 49) {
          packedBytes[bitIndex >> 3] |= 1 << (7 - (bitIndex & 7));
        }
        bitIndex++;
      }
    }

    return {
      buffer: packedBytes,
      tree,
      bitLength: totalBits,
      byteLength: uint8Array.length,
    };
  }

  /**
   * Compactly serialize the Huffman tree using preorder bit-packing
   * (0 = internal node, 1 + 8-bit value = leaf node). Max ~320 bytes.
   * @param {HuffmanNode | null} root
   * @returns {Uint8Array}
   */
  static serializeTree(root) {
    if (!root) return new Uint8Array(0);
    const bits = [];

    const walk = (node) => {
      if (node.value !== null) {
        bits.push(1);
        for (let b = 7; b >= 0; b--) {
          bits.push((node.value >> b) & 1);
        }
        return;
      }
      bits.push(0);
      walk(node.left);
      walk(node.right);
    };

    walk(root);
    const out = new Uint8Array(Math.ceil(bits.length / 8));
    for (let i = 0; i < bits.length; i++) {
      if (bits[i]) {
        out[i >> 3] |= 1 << (7 - (i & 7));
      }
    }
    return out;
  }

  /**
   * Reconstruct a Huffman tree from preorder bit-packed bytes.
   * @param {Uint8Array} bytes
   * @returns {HuffmanNode | null}
   */
  static deserializeTree(bytes) {
    if (!bytes || bytes.length === 0) return null;
    const totalBits = bytes.length * 8;
    let bitPos = 0;

    const readBit = () => {
      if (bitPos >= totalBits) {
        throw new Error("Unexpected end of serialized Huffman tree");
      }
      const bit = (bytes[bitPos >> 3] >> (7 - (bitPos & 7))) & 1;
      bitPos++;
      return bit;
    };

    const readNode = () => {
      const marker = readBit();
      if (marker === 1) {
        let value = 0;
        for (let b = 0; b < 8; b++) {
          value = (value << 1) | readBit();
        }
        return new HuffmanNode(value, 0);
      }
      const parent = new HuffmanNode(null, 0);
      parent.left = readNode();
      parent.right = readNode();
      return parent;
    };

    return readNode();
  }

  /**
   * Phase 5: Decode bit-packed Huffman data back into original Uint8Array.
   * @param {Uint8Array | ArrayBuffer | number[]} packedArray
   * @param {number} bitLength
   * @param {HuffmanNode | null} rootNode
   * @param {number} [expectedBytes]
   * @returns {Uint8Array}
   */
  static decode(packedArray, bitLength, rootNode, expectedBytes) {
    if (!rootNode || bitLength === 0) return new Uint8Array(0);

    const root = rootNode;

    // Single-unique-byte tree: every bit represents the sole symbol
    if (root.value !== null) {
      const outLen = typeof expectedBytes === "number" ? expectedBytes : bitLength;
      return new Uint8Array(outLen).fill(root.value);
    }

    const packedBytes =
      packedArray instanceof Uint8Array
        ? packedArray
        : new Uint8Array(packedArray);
    const outCapacity =
      typeof expectedBytes === "number" ? expectedBytes : bitLength;
    const decoded = new Uint8Array(outCapacity);

    let outIdx = 0;
    let current = root;

    for (let i = 0; i < bitLength; i++) {
      const bit = (packedBytes[i >> 3] >> (7 - (i & 7))) & 1;
      current = bit === 0 ? current.left : current.right;
      if (!current) {
        throw new Error("Corrupt Huffman bitstream");
      }

      if (current.value !== null) {
        decoded[outIdx++] = current.value;
        current = root;
        if (typeof expectedBytes === "number" && outIdx >= expectedBytes) {
          break;
        }
      }
    }

    return outIdx === decoded.length ? decoded : decoded.slice(0, outIdx);
  }
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = HuffmanCoder;
} else if (typeof window !== "undefined") {
  window.HuffmanCoder = HuffmanCoder;
}
