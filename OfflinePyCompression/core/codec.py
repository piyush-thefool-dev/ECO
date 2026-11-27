import struct
from typing import Optional

from .huffman_tree import HuffmanTree, Node
from .lz77 import LZ77EncoderPy
from .rle import RLEncoderPy

MODE_RAW = 0
MODE_HUFFMAN = 1
MODE_RLE_HUFFMAN = 2
MODE_LZ_HUFFMAN = 3
MODE_RLE_LZ_HUFFMAN = 4


class EcoCodecPy:
    """Unified 5-mode adaptive codec wire-compatible with src/compression/codec.js."""

    @staticmethod
    def _has_extended_len(mode: int) -> bool:
        return mode in (MODE_LZ_HUFFMAN, MODE_RLE_LZ_HUFFMAN)

    @classmethod
    def _build_frame(
        cls,
        mode: int,
        packed: bytes,
        tree: Optional[Node],
        bit_length: int,
        stage_len: int,
        extra_len: int = 0,
    ) -> bytes:
        tree_bytes = HuffmanTree.serialize_tree(tree)
        if cls._has_extended_len(mode):
            hdr = struct.pack(">BIIHI", mode, stage_len, bit_length, len(tree_bytes), extra_len)
        else:
            hdr = struct.pack(">BIIH", mode, stage_len, bit_length, len(tree_bytes))
        return hdr + tree_bytes + packed

    @classmethod
    def compress_frame(cls, raw: bytes) -> bytes:
        best = bytes([MODE_RAW]) + raw
        if len(raw) < 24:
            return best

        huff = HuffmanTree()

        packed, tree, bit_len, _ = huff.encode_bytes(raw)
        cand = cls._build_frame(MODE_HUFFMAN, packed, tree, bit_len, len(raw))
        if len(cand) < len(best):
            best = cand

        rle_bytes = RLEncoderPy.encode(raw)
        if len(rle_bytes) <= len(raw):
            r_packed, r_tree, r_bits, _ = huff.encode_bytes(rle_bytes)
            cand = cls._build_frame(MODE_RLE_HUFFMAN, r_packed, r_tree, r_bits, len(rle_bytes))
            if len(cand) < len(best):
                best = cand

            if len(rle_bytes) >= 32:
                rle_lz = LZ77EncoderPy.encode(rle_bytes)
                if len(rle_lz) < len(rle_bytes):
                    rl_packed, rl_tree, rl_bits, _ = huff.encode_bytes(rle_lz)
                    cand = cls._build_frame(
                        MODE_RLE_LZ_HUFFMAN,
                        rl_packed,
                        rl_tree,
                        rl_bits,
                        len(rle_lz),
                        len(rle_bytes),
                    )
                    if len(cand) < len(best):
                        best = cand

        if len(raw) >= 32:
            lz_bytes = LZ77EncoderPy.encode(raw)
            if len(lz_bytes) < len(raw):
                l_packed, l_tree, l_bits, _ = huff.encode_bytes(lz_bytes)
                cand = cls._build_frame(
                    MODE_LZ_HUFFMAN,
                    l_packed,
                    l_tree,
                    l_bits,
                    len(lz_bytes),
                    len(raw),
                )
                if len(cand) < len(best):
                    best = cand

        return best

    @classmethod
    def decompress_frame(cls, frame: bytes) -> bytes:
        if not frame:
            raise ValueError("Empty EcoCodec frame")
        mode = frame[0]
        if mode == MODE_RAW:
            return frame[1:]

        has_extra = cls._has_extended_len(mode)
        hdr_size = 15 if has_extra else 11
        if len(frame) < hdr_size:
            raise ValueError("Truncated EcoCodec frame header")

        if has_extra:
            _, stage_len, bit_len, tree_len, extra_len = struct.unpack(
                ">BIIHI", frame[:hdr_size]
            )
        else:
            _, stage_len, bit_len, tree_len = struct.unpack(">BIIH", frame[:hdr_size])
            extra_len = stage_len

        payload_start = hdr_size + tree_len
        if payload_start > len(frame):
            raise ValueError("Truncated EcoCodec tree payload")

        tree = HuffmanTree.deserialize_tree(frame[hdr_size:payload_start])
        huff_out = HuffmanTree.decode_bytes(
            frame[payload_start:], bit_len, tree, stage_len
        )

        if mode == MODE_HUFFMAN:
            return huff_out
        if mode == MODE_RLE_HUFFMAN:
            return RLEncoderPy.decode(huff_out)
        if mode == MODE_LZ_HUFFMAN:
            return LZ77EncoderPy.decode(huff_out, extra_len)
        if mode == MODE_RLE_LZ_HUFFMAN:
            return RLEncoderPy.decode(LZ77EncoderPy.decode(huff_out, extra_len))

        raise ValueError(f"Unknown EcoCodec frame mode: {mode}")
