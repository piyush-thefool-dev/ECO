const test = require("node:test");
const assert = require("node:assert/strict");

const EcoProtocol = require("../src/transport/protocol.js");

test("sanitizeFilename prevents path traversal and handles edge names", () => {
  assert.equal(EcoProtocol.sanitizeFilename("../../etc/passwd"), "passwd");
  assert.equal(EcoProtocol.sanitizeFilename("C:\\Users\\evil\\shell.bat"), "shell.bat");
  assert.equal(EcoProtocol.sanitizeFilename("notes\u0000.txt"), "notes.txt");
  assert.equal(EcoProtocol.sanitizeFilename("   "), "received-file");
  assert.equal(EcoProtocol.sanitizeFilename("report final (v2).pdf"), "report final (v2).pdf");
});

test("shouldSkipCompression never skips any file format so all files enter the compressor", () => {
  const files = [
    ["README.md", ""],
    ["main.py", ""],
    ["app.ts", ""],
    ["data.json", "application/json"],
    ["server.log", "text/plain"],
    ["photo.jpg", "image/jpeg"],
    ["movie.mp4", "video/mp4"],
    ["archive.7z", ""],
    ["sheet.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
    ["deck.pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation"],
    ["report.pdf", "application/pdf"],
    ["firmware.bin", "application/octet-stream"],
  ];

  for (const [name, mime] of files) {
    assert.equal(EcoProtocol.shouldSkipCompression(name, mime), false, `Expected ${name} to be compressed`);
  }
});

test("validateMeta rejects invalid sizes and sanitizes metadata", () => {
  assert.equal(EcoProtocol.validateMeta(null), null);
  assert.equal(EcoProtocol.validateMeta({ name: "a.txt", size: -1 }), null);
  assert.equal(EcoProtocol.validateMeta({ name: "a.txt", size: 1.5 }), null);

  const valid = EcoProtocol.validateMeta({
    name: "../secret.txt",
    size: 1024,
    type: "text/plain",
  });
  assert.deepEqual(valid, {
    name: "secret.txt",
    size: 1024,
    type: "text/plain",
  });
});

test("computeTransferId and getResumeOffset behave deterministically", () => {
  const id1 = EcoProtocol.computeTransferId({
    name: "logs.txt",
    size: 50000,
    lastModified: 1700000000,
  });
  const id2 = EcoProtocol.computeTransferId({
    name: "logs.txt",
    size: 50000,
    lastModified: 1700000000,
  });
  assert.equal(id1, id2);

  assert.equal(
    EcoProtocol.getResumeOffset(
      { transferId: id1, size: 50000, receivedSize: 16384 },
      id1,
      50000,
    ),
    16384,
  );
  assert.equal(
    EcoProtocol.getResumeOffset(
      { transferId: id1, size: 50000, receivedSize: 50000 },
      id1,
      50000,
    ),
    0,
  );
  assert.equal(
    EcoProtocol.getResumeOffset(
      { transferId: "other", size: 50000, receivedSize: 16384 },
      id1,
      50000,
    ),
    0,
  );
});
