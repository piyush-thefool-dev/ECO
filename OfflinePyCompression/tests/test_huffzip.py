import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from core.compressor import Compressor
from core.decompressor import Decompressor


class TestHuffZip(unittest.TestCase):
    def roundtrip(self, payload: bytes, filename: str = "sample.bin") -> bytes:
        with tempfile.TemporaryDirectory() as tmp:
            src = Path(tmp) / filename
            archive = Path(tmp) / f"{filename}.hzip"
            out = Path(tmp) / f"out_{filename}"
            src.write_bytes(payload)

            Compressor().compress_file(str(src), str(archive))
            meta = Decompressor().decompress_file(str(archive), str(out))

            self.assertEqual(out.read_bytes(), payload)
            return meta

    def test_utf8_text_roundtrip(self):
        data = ("ECO Efficient Compressed Operations — lossless test!\n" * 25).encode("utf-8")
        meta = self.roundtrip(data, "notes.txt")
        self.assertEqual(meta["filename"], "notes.txt")

    def test_binary_roundtrip_all_byte_values(self):
        data = bytes(range(256)) * 4 + b"\x00" * 300 + b"\xff" * 150
        self.roundtrip(data, "binary.dat")

    def test_single_unique_byte_and_empty_file(self):
        self.roundtrip(b"", "empty.txt")
        self.roundtrip(b"A", "one.txt")
        self.roundtrip(b"Z" * 128, "repeat.txt")

    def test_multi_chunk_streaming_and_combined_compression(self):
        block = (
            b"0" * 64
            + b'{"pipeline":"eco","mode":"rle-lz77-huffman","streaming":true}'
            + b" " * 40
        )
        payload = block * 350  # > 55KB across multiple 16KB streaming chunks
        with tempfile.TemporaryDirectory() as tmp:
            src = Path(tmp) / "stream.json"
            arc = Path(tmp) / "stream.json.hzip"
            out = Path(tmp) / "restored.json"
            src.write_bytes(payload)

            Compressor().compress_file(str(src), str(arc))
            self.assertLess(arc.stat().st_size, len(payload) * 0.15)

            meta = Decompressor().decompress_file(str(arc), str(out))
            self.assertEqual(out.read_bytes(), payload)
            self.assertEqual(meta["original_size"], len(payload))

    def test_cross_runtime_codec_compatibility_with_js(self):
        from core.codec import EcoCodecPy

        sample = (
            b"A" * 40
            + b'{"eco":"unified","rle":true,"lz77":true,"huffman":true}' * 6
            + b"\x00" * 25
        )
        py_frame = EcoCodecPy.compress_frame(sample)
        self.assertEqual(EcoCodecPy.decompress_frame(py_frame), sample)

        js_script = (
            "const EcoCodec = require('./src/compression/codec.js');"
            "const fs = require('fs');"
            "const pyFrame = new Uint8Array(fs.readFileSync(0));"
            "const dec = EcoCodec.decompressFrame(pyFrame);"
            "const jsFrame = EcoCodec.compressFrame(dec);"
            "process.stdout.write(Buffer.from(jsFrame));"
        )
        proc = subprocess.run(
            ["node", "-e", js_script],
            input=py_frame,
            cwd=str(ROOT.parent),
            capture_output=True,
            check=True,
        )
        self.assertEqual(EcoCodecPy.decompress_frame(proc.stdout), sample)

    def test_rejects_corrupt_archive(self):
        with tempfile.TemporaryDirectory() as tmp:
            bad = Path(tmp) / "bad.hzip"
            out = Path(tmp) / "out.bin"
            bad.write_bytes(b"NOT_HZIP_DATA")
            with self.assertRaises(ValueError):
                Decompressor().decompress_file(str(bad), str(out))

    def test_cli_compress_and_decompress(self):
        with tempfile.TemporaryDirectory() as tmp:
            src = Path(tmp) / "cli.txt"
            arc = Path(tmp) / "cli.txt.hzip"
            out = Path(tmp) / "cli_out.txt"
            payload = b"CLI compression roundtrip check " * 20
            src.write_bytes(payload)

            subprocess.run(
                [sys.executable, str(ROOT / "cli.py"), "-c", str(src), "-o", str(arc)],
                check=True,
            )
            subprocess.run(
                [sys.executable, str(ROOT / "cli.py"), "-d", str(arc), "-o", str(out)],
                check=True,
            )
            self.assertEqual(out.read_bytes(), payload)


if __name__ == "__main__":
    unittest.main()
