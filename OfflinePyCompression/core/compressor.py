import os
from typing import Dict

from .codec import EcoCodecPy

HZIP_MAGIC = b"HZIP"
HZIP_VERSION = 2
STREAM_CHUNK_SIZE = 16384


class Compressor:
    """Streaming .hzip v2 compressor using the unified RLE + LZ77 + Huffman codec."""

    def compress_file(self, input_path: str, output_path: str) -> Dict[str, int]:
        safe_name = os.path.basename(input_path).encode("utf-8")[:65535]
        original_size = os.path.getsize(input_path)
        wire_bytes = 0
        chunk_count = 0

        with open(input_path, "rb") as fin, open(output_path, "wb") as fout:
            fout.write(HZIP_MAGIC)
            fout.write(bytes([HZIP_VERSION, 0]))
            fout.write(len(safe_name).to_bytes(2, "big"))
            fout.write(safe_name)
            fout.write(original_size.to_bytes(8, "big"))

            while True:
                chunk = fin.read(STREAM_CHUNK_SIZE)
                if not chunk:
                    break
                frame = EcoCodecPy.compress_frame(chunk)
                fout.write(len(frame).to_bytes(4, "big"))
                fout.write(frame)
                wire_bytes += len(frame)
                chunk_count += 1

            # Zero-length sentinel marks end of stream without upfront chunk count buffering
            fout.write((0).to_bytes(4, "big"))

        return {
            "original_size": original_size,
            "wire_bytes": wire_bytes,
            "chunks": chunk_count,
        }
