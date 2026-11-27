import argparse
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from core.compressor import Compressor
from core.decompressor import Decompressor


def main() -> None:
    parser = argparse.ArgumentParser(description="HuffZip Pro — Offline Huffman Archiver")
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("-c", "--compress", help="Path to file to compress")
    group.add_argument("-d", "--decompress", help="Path to .hzip archive to decompress")
    parser.add_argument("-o", "--output", help="Output file path")

    args = parser.parse_args()

    if args.compress:
        out_path = args.output or f"{args.compress}.hzip"
        Compressor().compress_file(args.compress, out_path)
        print(f"Compressed -> {out_path}")
    else:
        default_out = (
            args.decompress[:-5]
            if args.decompress.endswith(".hzip")
            else f"{args.decompress}.out"
        )
        out_path = args.output or default_out
        meta = Decompressor().decompress_file(args.decompress, out_path)
        print(f"Decompressed ({meta['original_size']} bytes) -> {out_path}")


if __name__ == "__main__":
    main()
