WINDOW_SIZE = 4096
MIN_MATCH = 3
MAX_MATCH = 18
HASH_SIZE = 4096
HASH_MASK = HASH_SIZE - 1
MAX_CHAIN = 12


class LZ77EncoderPy:
    """4KB sliding-window LZ77/LZSS codec wire-compatible with src/compression/lz77.js."""

    @staticmethod
    def _hash3(data: bytes, pos: int) -> int:
        return ((data[pos] << 8) ^ (data[pos + 1] << 4) ^ data[pos + 2]) & HASH_MASK

    @classmethod
    def encode(cls, data: bytes) -> bytes:
        if not data:
            return b""
        n = len(data)
        head = [-1] * HASH_SIZE
        prev = [-1] * n
        out = bytearray()
        pos = 0

        while pos < n:
            flag_pos = len(out)
            out.append(0)
            flags = 0

            for bit in range(8):
                if pos >= n:
                    break
                best_len = 0
                best_dist = 0

                if pos + MIN_MATCH <= n:
                    h = cls._hash3(data, pos)
                    match_pos = head[h]
                    steps = 0
                    min_allowed = pos - WINDOW_SIZE
                    while match_pos >= 0 and match_pos >= min_allowed and steps < MAX_CHAIN:
                        max_possible = min(MAX_MATCH, n - pos)
                        length = 0
                        while length < max_possible and data[match_pos + length] == data[pos + length]:
                            length += 1
                        if length >= MIN_MATCH and length > best_len:
                            best_len = length
                            best_dist = pos - match_pos
                            if best_len == MAX_MATCH:
                                break
                        match_pos = prev[match_pos]
                        steps += 1

                if best_len >= MIN_MATCH:
                    flags |= 1 << bit
                    d = best_dist - 1
                    l = best_len - MIN_MATCH
                    out.append((d >> 4) & 0xFF)
                    out.append(((d & 0x0F) << 4) | (l & 0x0F))

                    end = min(pos + best_len, n - MIN_MATCH + 1)
                    for p in range(pos, end):
                        h = cls._hash3(data, p)
                        prev[p] = head[h]
                        head[h] = p
                    pos += best_len
                else:
                    if pos + MIN_MATCH <= n:
                        h = cls._hash3(data, pos)
                        prev[pos] = head[h]
                        head[h] = pos
                    out.append(data[pos])
                    pos += 1

            out[flag_pos] = flags

        return bytes(out)

    @staticmethod
    def decode(encoded: bytes, expected_length: int) -> bytes:
        if expected_length == 0:
            return b""
        if not encoded:
            raise ValueError("Truncated LZ77 stream")

        out = bytearray(expected_length)
        in_idx = 0
        out_idx = 0
        n_in = len(encoded)

        while out_idx < expected_length:
            if in_idx >= n_in:
                raise ValueError("Truncated LZ77 stream")
            flags = encoded[in_idx]
            in_idx += 1

            for bit in range(8):
                if out_idx >= expected_length:
                    break
                if (flags & (1 << bit)) == 0:
                    if in_idx >= n_in:
                        raise ValueError("Truncated LZ77 literal byte")
                    out[out_idx] = encoded[in_idx]
                    in_idx += 1
                    out_idx += 1
                else:
                    if in_idx + 1 >= n_in:
                        raise ValueError("Truncated LZ77 match pair")
                    b0 = encoded[in_idx]
                    b1 = encoded[in_idx + 1]
                    in_idx += 2
                    dist = ((b0 << 4) | (b1 >> 4)) + 1
                    length = (b1 & 0x0F) + MIN_MATCH

                    if dist < 1 or dist > out_idx:
                        raise ValueError("Corrupt LZ77 back-reference distance")
                    if out_idx + length > expected_length:
                        raise ValueError("Corrupt LZ77 match exceeds expected output size")

                    for _ in range(length):
                        out[out_idx] = out[out_idx - dist]
                        out_idx += 1

        return bytes(out)
