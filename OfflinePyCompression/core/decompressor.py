import os
from typing import Any, Dict

from .codec import EcoCodecPy
from .compressor import HZIP_MAGIC, HZIP_VERSION


class Decompressor:
    """Streaming .hzip v2 decompressor mirroring EcoStreamDecompressor."""

    def decompress_file(self, input_path: str, output_path: str) -> Dict[str, Any]:
        with open(input_path, "rb") as fin:
            magic = fin.read(4)
            if magic != HZIP_MAGIC:
                raise ValueError("Invalid archive format: missing HZIP header")

            header_flags = fin.read(2)
            if len(header_flags) < 2 or header_flags[0] != HZIP_VERSION:
                raise ValueError("Unsupported HZIP archive version")

            name_length_bytes = fin.read(2)
            if len(name_length_bytes) < 2:
                raise ValueError("Corrupt HZIP filename length")
            name_length = int.from_bytes(name_length_bytes, "big")
            raw_name = fin.read(name_length).decode("utf-8", errors="replace")
            filename = os.path.basename(raw_name) or "decompressed_file"

            orig_size_bytes = fin.read(8)
            if len(orig_size_bytes) < 8:
                raise ValueError("Corrupt HZIP size header")
            original_size = int.from_bytes(orig_size_bytes, "big")

            decoded_total = 0
            with open(output_path, "wb") as fout:
                while True:
                    len_bytes = fin.read(4)
                    if len(len_bytes) < 4:
                        raise ValueError("Truncated HZIP stream frame header")
                    frame_len = int.from_bytes(len_bytes, "big")
                    if frame_len == 0:
                        break
                    frame = fin.read(frame_len)
                    if len(frame) < frame_len:
                        raise ValueError("Truncated HZIP frame payload")
                    extracted = EcoCodecPy.decompress_frame(frame)
                    fout.write(extracted)
                    decoded_total += len(extracted)

        if decoded_total != original_size:
            raise ValueError("Corrupt HZIP stream: decoded byte count mismatch")

        return {"filename": filename, "original_size": original_size}
