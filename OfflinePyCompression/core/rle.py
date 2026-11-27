class RLEncoderPy:
    """8-bit [count (1..255), byte] run-length encoder matching src/compression/rle.js."""

    @staticmethod
    def encode(data: bytes) -> bytes:
        if not data:
            return b""
        out = bytearray()
        count = 1
        current = data[0]
        for b in data[1:]:
            if b == current and count < 255:
                count += 1
            else:
                out.append(count)
                out.append(current)
                current = b
                count = 1
        out.append(count)
        out.append(current)
        return bytes(out)

    @staticmethod
    def decode(encoded: bytes) -> bytes:
        if not encoded:
            return b""
        if len(encoded) % 2 != 0:
            raise ValueError("Invalid RLE stream: odd byte length")
        out = bytearray()
        for i in range(0, len(encoded), 2):
            count = encoded[i]
            if count == 0:
                raise ValueError("Invalid RLE stream: zero run count")
            out.extend([encoded[i + 1]] * count)
        return bytes(out)
