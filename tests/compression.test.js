const test = require("node:test");
const assert = require("node:assert/strict");

const RLEncoder = require("../src/compression/rle.js");
const HuffmanCoder = require("../src/compression/huffman.js");
const LZ77Encoder = require("../src/compression/lz77.js");
const EcoCodec = require("../src/compression/codec.js");
const { EcoStreamCompressor, EcoStreamDecompressor } = require("../src/compression/stream.js");

test("RLEncoder roundtrips empty, single, repetitive (>255), and mixed bytes", () => {
  assert.deepEqual(RLEncoder.encode(new Uint8Array(0)), new Uint8Array(0));
  assert.deepEqual(RLEncoder.decode(new Uint8Array(0)), new Uint8Array(0));

  const samples = [
    new Uint8Array([42]),
    new Uint8Array(600).fill(65),
    new Uint8Array([1, 2, 3, 3, 3, 255, 0, 0, 0, 0, 99]),
  ];

  for (const sample of samples) {
    const encoded = RLEncoder.encode(sample);
    const decoded = RLEncoder.decode(encoded);
    assert.deepEqual(decoded, sample);
  }
});

test("RLEncoder rejects malformed streams", () => {
  assert.throws(() => RLEncoder.decode(new Uint8Array([3, 65, 2])), /odd/i);
  assert.throws(() => RLEncoder.decode(new Uint8Array([0, 65])), /zero/i);
});

test("HuffmanCoder handles single-byte and repeated-single-byte inputs without data loss", () => {
  const single = new Uint8Array([65]);
  const encSingle = HuffmanCoder.encode(single);
  assert.ok(encSingle.buffer instanceof Uint8Array);
  assert.deepEqual(
    HuffmanCoder.decode(encSingle.buffer, encSingle.bitLength, encSingle.tree, encSingle.byteLength),
    single,
  );

  // Classic RLE+Huffman failure case: 32 spaces -> RLE [32, 32] -> single unique symbol 32
  const thirtyTwoSpaces = new Uint8Array(32).fill(32);
  const rleSpaces = RLEncoder.encode(thirtyTwoSpaces);
  const encRle = HuffmanCoder.encode(rleSpaces);
  const decRle = HuffmanCoder.decode(
    encRle.buffer,
    encRle.bitLength,
    encRle.tree,
    encRle.byteLength,
  );
  assert.deepEqual(RLEncoder.decode(decRle), thirtyTwoSpaces);
});

test("HuffmanCoder roundtrips all 256 byte values and UTF-8 text", () => {
  const allBytes = new Uint8Array(256);
  for (let i = 0; i < 256; i++) allBytes[i] = i;

  const encAll = HuffmanCoder.encode(allBytes);
  assert.deepEqual(
    HuffmanCoder.decode(encAll.buffer, encAll.bitLength, encAll.tree, encAll.byteLength),
    allBytes,
  );

  const text = new TextEncoder().encode(
    "Efficient Compressed Operations — P2P WebRTC transfer test! ".repeat(20),
  );
  const encText = HuffmanCoder.encode(text);
  assert.ok(encText.buffer.byteLength < text.byteLength);
  assert.deepEqual(
    HuffmanCoder.decode(encText.buffer, encText.bitLength, encText.tree, encText.byteLength),
    text,
  );
});

test("EcoCodec adaptive frame compresses text without expanding incompressible data", () => {
  const text = new TextEncoder().encode(
    JSON.stringify({ message: "hello world", items: Array(40).fill("eco-p2p") }),
  );
  const compressedFrame = EcoCodec.compressFrame(text, { allowCompression: true });
  assert.ok(compressedFrame instanceof Uint8Array);
  assert.ok(compressedFrame.byteLength < text.byteLength);
  assert.deepEqual(EcoCodec.decompressFrame(compressedFrame), text);

  // Pseudo-random incompressible bytes must fall back to raw mode (+1 byte header max)
  const randomBytes = new Uint8Array(256);
  for (let i = 0; i < 256; i++) randomBytes[i] = (i * 73 + 41) & 0xff;
  const rawFrame = EcoCodec.compressFrame(randomBytes, { allowCompression: true });
  assert.ok(rawFrame.byteLength <= randomBytes.byteLength + 1);
  assert.deepEqual(EcoCodec.decompressFrame(rawFrame), randomBytes);

  // Highly repetitive buffer should pick RLE+Huffman and compress massively
  const sparse = new Uint8Array(4096).fill(0x20);
  const sparseFrame = EcoCodec.compressFrame(sparse, { allowCompression: true });
  assert.ok(sparseFrame.byteLength < 64);
  assert.deepEqual(EcoCodec.decompressFrame(sparseFrame), sparse);

  // Empty buffer roundtrip
  const emptyFrame = EcoCodec.compressFrame(new Uint8Array(0), { allowCompression: true });
  assert.deepEqual(EcoCodec.decompressFrame(emptyFrame), new Uint8Array(0));
});

test("LZ77Encoder achieves strong reduction on structured code/JSON and rejects corrupt input", () => {
  const sampleJson = new TextEncoder().encode(
    JSON.stringify({
      service: "eco-p2p-transfer",
      records: Array.from({ length: 40 }, (_, i) => ({
        id: i,
        status: "ready-for-direct-stream",
        algorithm: "lz77-rle-huffman",
      })),
    }),
  );

  const compressed = LZ77Encoder.encode(sampleJson);
  assert.ok(compressed.byteLength < sampleJson.byteLength * 0.45);
  assert.deepEqual(LZ77Encoder.decode(compressed, sampleJson.byteLength), sampleJson);

  // Overlapping run match (dist = 1)
  const overlap = new TextEncoder().encode("AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA");
  const encOverlap = LZ77Encoder.encode(overlap);
  assert.deepEqual(LZ77Encoder.decode(encOverlap, overlap.byteLength), overlap);

  // Corrupt match offset must throw
  assert.throws(
    () => LZ77Encoder.decode(new Uint8Array([0x01, 0x05, 0x00]), 10),
    /corrupt|invalid|truncated/i,
  );
});

test("EcoCodec compresses structured payloads >55% via LZ77+Huffman and roundtrips text envelopes", () => {
  const codeText = `
    export async function streamTransfer(file, channel) {
      const reader = file.stream().getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        channel.send(EcoCodec.compressFrame(value));
      }
    }
  `.repeat(12);
  const raw = new TextEncoder().encode(codeText);
  const frame = EcoCodec.compressFrame(raw, { allowCompression: true });

  assert.equal(frame[0], EcoCodec.MODE_LZ_HUFFMAN);
  assert.ok(frame.byteLength < raw.byteLength * 0.45);
  assert.deepEqual(EcoCodec.decompressFrame(frame), raw);

  // Text envelope compression & extraction for clipboard / chat
  const bigSnippet = {
    kind: "clipboard-text",
    id: "clip-1",
    text: "const route = '/api/v1/peers';\n".repeat(30),
    ts: 1700000000000,
  };
  const envelope = EcoCodec.encodeTextEnvelope(bigSnippet);
  assert.equal(EcoCodec.isTextEnvelope(envelope), true);
  assert.ok(envelope.byteLength < JSON.stringify(bigSnippet).length * 0.5);
  assert.deepEqual(EcoCodec.decodeTextEnvelope(envelope), bigSnippet);
});

test("EcoStreamCompressor & EcoStreamDecompressor stream on the fly without pre-storing full input", async () => {
  const sourceChunks = [
    new TextEncoder().encode("Header: ECO Stream Pipeline\n".repeat(30)),
    new TextEncoder().encode("Payload row alpha beta gamma\n".repeat(40)),
    new TextEncoder().encode("Footer: end of transfer\n".repeat(20)),
  ];

  const sourceStream = new ReadableStream({
    start(controller) {
      for (const chunk of sourceChunks) controller.enqueue(chunk);
      controller.close();
    },
  });

  const compressor = new EcoStreamCompressor({ chunkSize: 1024 });
  const decompressor = new EcoStreamDecompressor();

  const wireFrames = [];
  const extractedChunks = [];
  let maxSingleFrame = 0;

  for await (const frame of compressor.compressStream(sourceStream)) {
    wireFrames.push(frame);
    maxSingleFrame = Math.max(maxSingleFrame, frame.byteLength);
    // Receiver extracts immediately as each frame arrives (no whole-archive buffering)
    extractedChunks.push(decompressor.pushFrame(frame));
  }

  const totalOrig = sourceChunks.reduce((acc, c) => acc + c.byteLength, 0);
  const totalWire = wireFrames.reduce((acc, f) => acc + f.byteLength, 0);
  assert.ok(wireFrames.length >= 2);
  assert.ok(maxSingleFrame < totalOrig);
  assert.ok(totalWire < totalOrig * 0.4);

  const expected = Buffer.concat(sourceChunks);
  const actual = Buffer.concat(extractedChunks);
  assert.deepEqual(actual, expected);
});

test("EcoCodec supports combined RLE+LZ77+Huffman mode (mode 4) for mixed runs and repeated patterns", () => {
  const mixedBlock =
    "0".repeat(48) +
    '{"stream":"eco-p2p","codec":"rle-lz77-huffman","status":"active"}' +
    " ".repeat(32);
  const raw = new TextEncoder().encode(mixedBlock.repeat(12));

  const frame = EcoCodec.compressFrame(raw, { allowCompression: true });
  assert.equal(EcoCodec.MODE_RLE_LZ_HUFFMAN, 4);
  assert.equal(frame[0], EcoCodec.MODE_RLE_LZ_HUFFMAN);
  assert.ok(frame.byteLength < raw.byteLength * 0.2);
  assert.deepEqual(EcoCodec.decompressFrame(frame), raw);
});
