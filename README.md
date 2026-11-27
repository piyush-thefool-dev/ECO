<div align="center">
<div align="center">
<img src="https://capsule-render.vercel.app/api?type=rect&color=0:0D1117,100:0D1117&height=160&text=ECO&fontSize=100&fontColor=14b8a6&fontAlignY=55&desc=Efficient%20Compressed%20Operations&descAlignY=78&descSize=18&descColor=ffffff&stroke=14B8A6&strokeWidth=2" width="100%"/>
</div>

<img src="src/assets/logo.jpeg" width="350" alt="BINARYBINDERS Logo">

*Private. Serverless. Blazing fast.*

[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)
[![Built with WebRTC](https://img.shields.io/badge/Transport-WebRTC-blue)](https://webrtc.org/)
[![Compression: Huffman](https://img.shields.io/badge/Compression-Huffman%20%2B%20RLE-teal)](https://en.wikipedia.org/wiki/Huffman_coding)

</div>

---

## What is ECO?

**ECO** is a browser-based, peer-to-peer file transfer and collaboration utility that never stores your files on a server. Files and clipboard snippets travel directly from one device to another — adaptively compressed in RAM, encrypted in transit with **DTLS-SRTP**, and gone once the session closes.

No accounts. No uploads. No cloud. Just two browsers and a direct pipe between them.

---

## Team

| Member | Role |
|---|---|
| 👑 **Nilesh Kumar Singh** | Project Lead & Integration — architecture, roadmap, and binding it all together |
| 🧠 **Raunak** | Compression Engineer — custom Huffman & RLE encoder/decoder |
| 🎨 **Saksham** | UI/UX Designer — responsive interface and user flow |
| 🛰️ **Piyush Kumar** | Network Engineer — WebRTC P2P data channel, mDNS LAN discovery & signaling server |

---

## Why ECO?

| Feature | ECO | Cloud Storage (Drive, Dropbox) |
|---|---|---|
| Server stores your file | ❌ Never | ✅ Always |
| Requires an account | ❌ No | ✅ Yes |
| Adaptive compression before transfer | ✅ Huffman + RLE (with raw bypass) | ❌ Varies |
| True P2P (server exits after handshake) | ✅ Yes | ❌ No |
| Nearby LAN peer discovery (mDNS) | ✅ Yes | ❌ No |
| Optional room PIN protection | ✅ Zero-knowledge SHA-256 hash | ✅ Varies |
| P2P encrypted chat & clipboard transfer | ✅ Built in | ❌ No |
| Works offline (LAN) | ✅ Yes | ❌ No |

---

## How It Works

```
SENDER                                    RECEIVER
  │                                           │
  │  1. Drop files or paste clipboard         │
  │  2. Pair via code, QR, or LAN (mDNS) ────▶│
  │  3. Optional PIN verification & SDP ─────▶│
  │                                           │  4. Direct DTLS-SRTP channel open
  │◀────────────────────── Channel ready ─────│
  │                                           │
  │       [Signaling server exits here]       │
  │                                           │
  │  5. Stream adaptive EcoCodec frames ─────▶│  6. Decompress in RAM / write to disk
  │  7. File-ACK verified (resumes on drop) ◀─│  8. Download / save complete
```

Once the WebRTC connection is established, the signaling server is **completely out of the picture**. Your file data and chat messages never pass through any backend server.

---

## Technical Stack

| Layer | Technology | Role |
|---|---|---|
| **Compression** | Unified RLE + LZ77 + Huffman (`EcoCodec` + `EcoStreamCompressor`) | 5-mode streaming chunk codec (no pre-storage) with automatic extraction |
| **Transport** | WebRTC Data Channels (`DTLS-SRTP`) | Direct encrypted P2P pipe with backpressure, file-ACK, and byte-exact resume |
| **Signaling & LAN** | Node.js + Express + Socket.IO + UDP mDNS (`224.0.0.251:5353`) | Zero-knowledge SDP/ICE relay, PIN hash check, and LAN discovery |
| **Frontend UI** | Tailwind CSS v4 + Vanilla HTML/JS (Mobile-First, Dark/Light) | App-style mobile bottom tabs, desktop 2-column command grid, QR pairing, clipboard & chat |
| **Offline Utility** | Python `OfflinePyCompression` (`HuffZip Pro`, `.hzip` v2) | Streaming CLI & Tkinter archiver using the exact same `EcoCodec` frame format |

---

## Getting Started

### Prerequisites
- Node.js `v18+`
- Python `3.10+` (optional, only for `OfflinePyCompression`)
- A modern browser (Chrome, Firefox, Edge, Safari — WebRTC required)

### Installation & Running

```bash
# Clone the repository
git clone https://github.com/piyush-thefool-dev/ECO.git
cd ECO

# Install dependencies
npm install

# Build Tailwind CSS bundle (optional — already included in public/style.css)
npm run build:css

# Run the automated test suite (also rebuilds Tailwind CSS)
npm test

# Start the signaling server
npm start
```

Open `http://localhost:3000` in **two separate browser tabs or devices** on the same network (or scan the dynamic LAN QR code with your phone).

### Features & Usage

1. **Select or Paste Payload:** Drop files or folders, click to browse, or press `Ctrl+V` / **Paste** to attach clipboard images or send compressed text snippets.
2. **Pair Securely with Accept/Reject Consent:** Share your session code, scan the dynamic LAN QR code, or tap a discovered peer under **Nearby on LAN (mDNS)** (optionally lock your room with a **PIN**). When someone clicks **Pair** / **Connect**, the receiving peer gets an **Accept / Reject** prompt before the WebRTC tunnel opens.
3. **Stream & Auto-Extract:** All files (text, code, documents, media, archives, binaries) stream incrementally via `ReadableStream` (`EcoStreamCompressor`) with zero pre-storage — compressed chunk-by-chunk using the unified **RLE + LZ77 + Huffman** 5-mode pipeline (`Raw`, `Huffman`, `RLE+Huffman`, `LZ77+Huffman`, and combined `RLE+LZ77+Huffman`) and **automatically extracted** on the receiver. Reconnecting in the same room resumes interrupted transfers from the exact received byte offset.
4. **Compressed P2P Chat & Clipboard Feed:** Exchange encrypted messages and copyable clipboard snippets compressed over the same direct WebRTC channel.

### Offline Python Archiver (`OfflinePyCompression`)

```bash
# Compress any text or binary file
python OfflinePyCompression/cli.py -c path/to/file.txt -o file.txt.hzip

# Decompress archive
python OfflinePyCompression/cli.py -d file.txt.hzip -o restored.txt

# Launch Tkinter GUI
python OfflinePyCompression/main.py

# Run Python tests
python -m unittest discover -s OfflinePyCompression/tests -v
```

---

## Project Structure

```
ECO/
├── src/
│   ├── assets/
│   │   └── logo.jpeg                      # BINARYBINDERS logo
│   ├── compression/
│   │   ├── rle.js                         # Run-Length Encoding module
│   │   ├── huffman.js                     # Bit-level Huffman coder & binary tree serializer
│   │   ├── lz77.js                        # 4KB sliding-window LZ77/LZSS compressor
│   │   ├── codec.js                       # Adaptive EcoCodec binary & text-envelope framing
│   │   └── stream.js                      # Zero-store EcoStreamCompressor & auto-extractor
│   ├── transport/
│   │   ├── protocol.js                    # Filename sanitization, MIME/ext filter & resume helpers
│   │   └── webrtc.js                      # WebRTC DataChannel, resume, clipboard & chat transport
│   ├── styles/
│   │   └── input.css                      # Tailwind CSS v4 entry & mobile-first theme tokens
│   ├── ui/
│   │   └── script.js                      # Mobile-first UI, theme, LAN list, PIN & transfer controller
│   └── server/
│       ├── mdns.js                        # Zero-dependency UDP multicast mDNS LAN discovery
│       └── server.js                      # Express + Socket.IO signaling & room/PIN broker
├── public/
│   └── style.css                          # Compiled minified Tailwind CSS bundle (offline-ready)
├── OfflinePyCompression/                  # Streaming Python HuffZip CLI & Tkinter GUI
│   ├── core/
│   │   ├── __init__.py
│   │   ├── bitstream.py                   # BitWriter / BitReader
│   │   ├── rle.py                         # 8-bit RLE codec matching rle.js
│   │   ├── lz77.py                        # 4KB sliding-window LZ77 matching lz77.js
│   │   ├── huffman_tree.py                # Huffman coder & preorder binary tree serializer
│   │   ├── codec.py                       # Unified 5-mode EcoCodec frame encoder/decoder
│   │   ├── compressor.py                  # Streaming .hzip v2 archive encoder
│   │   └── decompressor.py                # Streaming .hzip v2 archive decoder
│   ├── tests/
│   │   └── test_huffzip.py                # Python unittest suite
│   ├── app.py                             # Tkinter GUI
│   ├── cli.py                             # CLI (-c / -d / -o)
│   └── main.py                            # GUI entry point
├── tests/
│   ├── compression.test.js                # RLE, Huffman, LZ77, EcoCodec & stream tests
│   ├── protocol.test.js                   # Sanitization, compression filter & resume tests
│   └── server.test.js                     # HTTP, static scoping, PIN, room & LAN relay tests
├── index.html                             # Mobile-first web entry point
├── package.json
├── package-lock.json
├── SIGNALING.md                           # Signaling & LAN discovery protocol docs
├── LICENSE
└── README.md
```

---

## Implemented Roadmap

- [x] **LAN peer discovery (mDNS)** — UDP multicast (`224.0.0.251:5353`) + live same-LAN peer directory
- [x] **Transfer resume on disconnect** — byte-exact offset negotiation (`resumeOffset`) across reconnects
- [x] **Clipboard transfer** — paste images as files or send text snippets directly via `Ctrl+V`
- [x] **Optional password / PIN** — client-side SHA-256 hashed room PIN lock verified via `timingSafeEqual`
- [x] **P2P Chatting Option** — built-in encrypted chat & copyable snippet feed over WebRTC

---

## License

MIT License — see [LICENSE](LICENSE) for details.

---

<div align="center">

Built by **BINARYBINDERS** · No cloud. No compromise.

</div>
