import os
import tkinter as tk
from tkinter import filedialog, messagebox, ttk

from core.compressor import Compressor
from core.decompressor import Decompressor


class App:
    def __init__(self, root: tk.Tk) -> None:
        self.root = root
        self.root.title("HuffZip Pro")
        self.root.geometry("440x320")
        self.root.resizable(False, False)

        title = tk.Label(root, text="HuffZip Compression Tool", font=("Arial", 18, "bold"))
        title.pack(pady=15)

        self.progress = ttk.Progressbar(root, length=320)
        self.progress.pack(pady=10)

        frame = tk.Frame(root)
        frame.pack(pady=10)

        compress_btn = tk.Button(
            frame,
            text="Compress File",
            width=18,
            bg="#0D9488",
            fg="white",
            command=self.compress,
        )
        compress_btn.grid(row=0, column=0, padx=10, pady=5)

        decompress_btn = tk.Button(
            frame,
            text="Decompress File",
            width=18,
            bg="#2563EB",
            fg="white",
            command=self.decompress,
        )
        decompress_btn.grid(row=0, column=1, padx=10, pady=5)

        self.result = tk.Label(root, text="", font=("Arial", 10), justify="left")
        self.result.pack(pady=15)

        exit_btn = tk.Button(root, text="Exit", width=10, command=root.quit)
        exit_btn.pack(pady=5)

    def compress(self) -> None:
        path = filedialog.askopenfilename()
        if not path:
            return
        try:
            self.progress["value"] = 25
            self.root.update()

            output = f"{path}.hzip"
            Compressor().compress_file(path, output)
            self.progress["value"] = 100

            original = os.path.getsize(path)
            compressed = os.path.getsize(output)
            saved = original - compressed
            ratio = (compressed / original) if original > 0 else 1.0

            self.result.config(
                text=(
                    f"Compression Complete\n\n"
                    f"Original Size   : {original} bytes\n"
                    f"Compressed Size : {compressed} bytes\n"
                    f"Saved           : {saved} bytes\n"
                    f"Ratio           : {ratio:.2f}"
                )
            )
            messagebox.showinfo("Success", "File compressed successfully")
        except Exception as exc:
            messagebox.showerror("Error", str(exc))
        finally:
            self.progress["value"] = 0

    def decompress(self) -> None:
        path = filedialog.askopenfilename(filetypes=[("HuffZip Archive", "*.hzip")])
        if not path:
            return
        try:
            self.progress["value"] = 30
            self.root.update()

            stem = path[:-5] if path.endswith(".hzip") else path
            base, ext = os.path.splitext(stem)
            output = f"{base}_decompressed{ext}"

            meta = Decompressor().decompress_file(path, output)
            self.progress["value"] = 100

            self.result.config(
                text=(
                    f"Decompression Complete ({meta['original_size']} bytes)\n\n"
                    f"Output File:\n{output}"
                )
            )
            messagebox.showinfo("Success", "File decompressed successfully")
        except Exception as exc:
            messagebox.showerror("Error", str(exc))
        finally:
            self.progress["value"] = 0
