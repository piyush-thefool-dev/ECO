import heapq
from collections import Counter
from typing import Dict, Optional, Tuple

from .bitstream import BitReader, BitWriter


class Node:
    def __init__(self, symbol: Optional[int] = None, freq: int = 0, order: int = 0):
        self.char = symbol
        self.freq = freq
        self.order = order
        self.left: Optional["Node"] = None
        self.right: Optional["Node"] = None

    def __lt__(self, other: "Node") -> bool:
        if self.freq != other.freq:
            return self.freq < other.freq
        return self.order < other.order


class HuffmanTree:
    def build_from_frequencies(self, freq: Dict[int, int]) -> Optional[Node]:
        if not freq:
            return None

        heap: list[Node] = []
        order = 0
        for symbol in sorted(freq.keys()):
            count = freq[symbol]
            if count > 0:
                heapq.heappush(heap, Node(symbol, count, order))
                order += 1

        if not heap:
            return None

        while len(heap) > 1:
            n1 = heapq.heappop(heap)
            n2 = heapq.heappop(heap)
            merged = Node(None, n1.freq + n2.freq, order)
            order += 1
            merged.left = n1
            merged.right = n2
            heapq.heappush(heap, merged)

        return heap[0]

    def build(self, data: bytes) -> Optional[Node]:
        if not data:
            return None
        return self.build_from_frequencies(dict(Counter(data)))

    def generate_codes(self, root: Optional[Node]) -> Dict[int, str]:
        if root is None:
            return {}

        codes: Dict[int, str] = {}

        def traverse(node: Optional[Node], code: str) -> None:
            if node is None:
                return
            if node.char is not None:
                codes[node.char] = code or "0"
                return
            traverse(node.left, code + "0")
            traverse(node.right, code + "1")

        traverse(root, "")
        return codes

    @staticmethod
    def serialize_tree(root: Optional[Node]) -> bytes:
        if root is None:
            return b""
        writer = BitWriter()

        def walk(node: Node) -> None:
            if node.char is not None:
                writer.write_bit(1)
                for b in range(7, -1, -1):
                    writer.write_bit((node.char >> b) & 1)
                return
            writer.write_bit(0)
            walk(node.left)  # type: ignore[arg-type]
            walk(node.right)  # type: ignore[arg-type]

        walk(root)
        return bytes(writer.flush())

    @staticmethod
    def deserialize_tree(tree_bytes: bytes) -> Optional[Node]:
        if not tree_bytes:
            return None
        reader = BitReader(tree_bytes, len(tree_bytes) * 8)

        def read_node() -> Node:
            marker = reader.read_bit()
            if marker == 1:
                value = 0
                for _ in range(8):
                    value = (value << 1) | reader.read_bit()
                return Node(value, 0)
            parent = Node(None, 0)
            parent.left = read_node()
            parent.right = read_node()
            return parent

        return read_node()

    def encode_bytes(self, data: bytes) -> Tuple[bytes, Optional[Node], int, Dict[int, str]]:
        if not data:
            return b"", None, 0, {}
        root = self.build(data)
        codes = self.generate_codes(root)
        writer = BitWriter()
        for b in data:
            writer.write_bits(codes[b])
        bit_length = writer.total_bits
        return bytes(writer.flush()), root, bit_length, codes

    @staticmethod
    def decode_bytes(
        packed: bytes,
        bit_length: int,
        root: Optional[Node],
        expected_bytes: int,
    ) -> bytes:
        if root is None or bit_length == 0 or expected_bytes == 0:
            return b""
        if root.char is not None:
            return bytes([root.char]) * expected_bytes

        reader = BitReader(packed, bit_length)
        out = bytearray(expected_bytes)
        out_idx = 0
        current = root

        while out_idx < expected_bytes:
            bit = reader.read_bit()
            current = current.left if bit == 0 else current.right  # type: ignore[assignment]
            if current is None:
                raise ValueError("Corrupt Huffman bitstream")
            if current.char is not None:
                out[out_idx] = current.char
                out_idx += 1
                current = root

        return bytes(out)
