class BitWriter:
    def __init__(self) -> None:
        self.buffer = 0
        self.bits = 0
        self.data = bytearray()
        self.total_bits = 0

    def write_bit(self, bit: int) -> None:
        self.buffer = (self.buffer << 1) | (bit & 1)
        self.bits += 1
        self.total_bits += 1

        if self.bits == 8:
            self.data.append(self.buffer)
            self.buffer = 0
            self.bits = 0

    def write_bits(self, bit_string: str) -> None:
        for b in bit_string:
            self.write_bit(1 if b == "1" else 0)

    def flush(self) -> bytearray:
        if self.bits > 0:
            self.buffer <<= 8 - self.bits
            self.data.append(self.buffer)
            self.buffer = 0
            self.bits = 0
        return self.data


class BitReader:
    def __init__(self, data: bytes, total_bits: int) -> None:
        self.data = data
        self.total_bits = total_bits
        self.pos = 0

    def read_bit(self) -> int:
        if self.pos >= self.total_bits:
            raise ValueError("Unexpected end of bitstream")
        byte_idx = self.pos >> 3
        bit_offset = 7 - (self.pos & 7)
        self.pos += 1
        return (self.data[byte_idx] >> bit_offset) & 1
