/* ━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
   ECO UI CONTROLLER
   Manages Tailwind dark/light theme, mobile-first tab navigation,
   file queue, clipboard paste, QR code / LAN peer discovery,
   optional PIN protection, transfer state, and P2P chat.
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━ */

const S = {
  files: [],
  currentFileIndex: 0,
  connected: false,
  peerCode: null,
  myCode: null,
  pinEnabled: false,
  lanVisible: true,
  deviceName: "",
  batchOrig: 0,
  batchComp: 0,
  chatUnread: 0,
  activeMobileTab: "transfer",
  pendingClipboardText: "",
  pendingIncomingRequest: null,
};

const $ = (id) => document.getElementById(id);

const ICONS = {
  check: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>',
  alert: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>',
  lock: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>',
  link: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>',
  download: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>',
  file: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>',
  refresh: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10"/></svg>',
  clipboard: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="2" width="6" height="4" rx="1"/><path d="M8 4H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2"/></svg>',
  chat: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>',
};

function show(id) {
  const el = $(id);
  if (el) el.style.display = "";
}

function hide(id) {
  const el = $(id);
  if (el) el.style.display = "none";
}

function fmtBytes(b) {
  if (!b || b <= 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB"];
  const i = Math.min(sizes.length - 1, Math.floor(Math.log(b) / Math.log(k)));
  const val = b / Math.pow(k, i);
  return `${i === 0 ? val : val.toFixed(1)} ${sizes[i]}`;
}

function wordCode() {
  const words = [
    "PINE", "MINT", "SAGE", "OPAL", "DUSK",
    "TIDE", "FERN", "DOVE", "WREN", "REEF",
    "COVE", "MIST", "GLOW", "LARK", "ARCH",
  ];
  return (
    words[Math.floor(Math.random() * words.length)] +
    "-" +
    (Math.floor(Math.random() * 9000) + 1000)
  );
}

function defaultDeviceName() {
  const ua = navigator.userAgent || "";
  const browser = /Edg/i.test(ua)
    ? "Edge"
    : /Chrome/i.test(ua)
      ? "Chrome"
      : /Firefox/i.test(ua)
        ? "Firefox"
        : /Safari/i.test(ua)
          ? "Safari"
          : "Browser";
  const os = /Android/i.test(ua)
    ? "Android"
    : /iPhone|iPad/i.test(ua)
      ? "iOS"
      : /Windows/i.test(ua)
        ? "Windows"
        : /Mac/i.test(ua)
          ? "macOS"
          : /Linux/i.test(ua)
            ? "Linux"
            : "Device";
  return `${browser} · ${os}`;
}

function toast(iconKey, title, sub = "") {
  $("toast-icon").innerHTML = ICONS[iconKey] || ICONS.check;
  $("toast-title").textContent = title;
  $("toast-sub").textContent = sub;
  const t = $("toast");
  t.classList.add("show");
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.remove("show"), 3600);
}

// THEME MANAGEMENT (Matches Emergency_Path_Finder .dark class pattern)
function initTheme() {
  const saved = localStorage.getItem("eco_color_theme");
  const prefersDark =
    window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
  const theme = saved || (prefersDark ? "dark" : "light");
  applyTheme(theme);
}

function applyTheme(theme) {
  const isDark = theme === "dark";
  document.documentElement.classList.toggle("dark", isDark);
  document.documentElement.style.colorScheme = isDark ? "dark" : "light";
  const btn = $("theme-toggle");
  if (btn) {
    btn.setAttribute("aria-label", isDark ? "Switch to light mode" : "Switch to dark mode");
    btn.setAttribute("title", isDark ? "Light mode" : "Dark mode");
    $("theme-sun").style.display = isDark ? "" : "none";
    $("theme-moon").style.display = isDark ? "none" : "";
  }
}

function toggleTheme() {
  const isDark = document.documentElement.classList.contains("dark");
  const next = isDark ? "light" : "dark";
  localStorage.setItem("eco_color_theme", next);
  applyTheme(next);
}

// MOBILE-FIRST BOTTOM TAB NAVIGATION (< lg)
function switchMobileTab(tab) {
  S.activeMobileTab = tab;

  const transferWrap = $("panel-tab-transfer");
  const connectSec = $("sec-connect");
  const chatSec = $("sec-chat");

  if (transferWrap) {
    transferWrap.classList.toggle("hidden", tab !== "transfer");
    transferWrap.classList.add("lg:block");
  }
  if (connectSec) {
    connectSec.classList.toggle("hidden", tab !== "pair");
    connectSec.classList.add("lg:block");
  }
  if (chatSec) {
    chatSec.classList.toggle("hidden", tab !== "chat");
    chatSec.classList.add("lg:block");
  }

  const tabs = ["transfer", "pair", "chat"];
  tabs.forEach((t) => {
    const btn = $("mob-tab-" + t);
    if (!btn) return;
    const active = t === tab;
    btn.className = active
      ? "relative flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl text-xs font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-500/10 cursor-pointer"
      : "relative flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-400 cursor-pointer";
  });

  if (tab === "chat") {
    S.chatUnread = 0;
    const badge = $("mobile-chat-badge");
    if (badge) badge.style.display = "none";
  }
}

// STEPPER
function setStep(n) {
  for (let i = 1; i <= 3; i++) {
    const el = $("s" + i);
    if (!el) continue;
    el.classList.remove("active", "done");
    if (i < n) el.classList.add("done");
    else if (i === n) el.classList.add("active");
  }
  const sc1 = $("sc1");
  const sc2 = $("sc2");
  if (sc1) sc1.className = "step-connector" + (n > 1 ? " done" : n === 1 ? " active" : "");
  if (sc2) sc2.className = "step-connector" + (n > 2 ? " done" : n === 2 ? " active" : "");
}

// DRAG & DROP + FILE SELECTION
function onDropzoneClick(e) {
  if (e && e.target.closest("button, .queue-remove, input")) return;
  $("file-input").click();
}

function onDragOver(e) {
  e.preventDefault();
  $("dropzone").classList.add("drag-over");
}

function onDragLeave() {
  $("dropzone").classList.remove("drag-over");
}

async function collectEntryFiles(entry) {
  if (!entry) return [];
  if (entry.isFile) {
    return new Promise((resolve) => {
      entry.file(
        (file) => resolve([file]),
        () => resolve([]),
      );
    });
  }
  if (entry.isDirectory) {
    const reader = entry.createReader();
    const collected = [];
    const readAllEntries = () =>
      new Promise((resolve) => {
        reader.readEntries(
          async (batch) => {
            if (!batch || batch.length === 0) {
              resolve(collected);
              return;
            }
            for (const child of batch) {
              const nested = await collectEntryFiles(child);
              collected.push(...nested);
            }
            resolve(await readAllEntries());
          },
          () => resolve(collected),
        );
      });
    return readAllEntries();
  }
  return [];
}

async function onDrop(e) {
  e.preventDefault();
  $("dropzone").classList.remove("drag-over");

  const items = e.dataTransfer?.items;
  if (items && items.length > 0 && typeof items[0].webkitGetAsEntry === "function") {
    const allFiles = [];
    for (const item of Array.from(items)) {
      const entry = item.webkitGetAsEntry();
      if (entry) {
        const files = await collectEntryFiles(entry);
        allFiles.push(...files);
      }
    }
    if (allFiles.length > 0) {
      processFiles(allFiles);
      return;
    }
  }

  if (e.dataTransfer?.files?.length > 0) {
    processFiles(e.dataTransfer.files);
  }
}

function onFileSelect(e) {
  if (e.target.files?.length > 0) {
    processFiles(e.target.files);
    e.target.value = "";
  }
}

function processFiles(fileList) {
  $("sec-success").style.display = "none";
  hide("send-active");
  show("send-idle");

  const newFiles = Array.from(fileList);
  S.files = [...S.files, ...newFiles];
  S.currentFileIndex = 0;
  S.batchOrig = 0;
  S.batchComp = 0;

  renderFileQueue();

  if (S.connected) {
    updateSendSection();
  } else {
    setStep(2);
  }
  toast("file", "Queued for transfer", `${S.files.length} file(s) ready.`);
}

function renderFileQueue() {
  const hasFiles = S.files.length > 0;
  const filesBadge = $("mobile-files-badge");
  if (filesBadge) {
    filesBadge.textContent = String(S.files.length);
    filesBadge.style.display = hasFiles ? "flex" : "none";
  }

  const pairCta = $("mobile-pair-cta");
  if (pairCta) {
    const showCta = hasFiles && !S.connected;
    pairCta.classList.toggle("hidden", !showCta);
    pairCta.classList.toggle("flex", showCta);
  }

  if (!hasFiles) {
    $("dropzone").classList.remove("loaded");
    show("empty-state");
    hide("file-loaded");
    hide("sec-compression");
    hide("sec-send");
    setStep(S.connected ? 3 : 1);
    return;
  }

  $("dropzone").classList.add("loaded");
  hide("empty-state");
  show("file-loaded");

  const totalSize = S.files.reduce((acc, f) => acc + f.size, 0);

  $("queue-summary-title").textContent =
    S.files.length === 1 ? S.files[0].name : `${S.files.length} files queued`;
  $("queue-summary-meta").textContent =
    `${fmtBytes(totalSize)} total · All files compressed on the fly (LZ77 + RLE + Huffman)`;

  const list = $("queue-list");
  list.innerHTML = "";
  S.files.forEach((file, idx) => {
    const row = document.createElement("div");
    row.className =
      "flex items-center justify-between gap-2.5 p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/[0.08]";

    const info = document.createElement("div");
    info.className = "min-w-0";

    const nameEl = document.createElement("div");
    nameEl.className = "text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 truncate";
    nameEl.textContent = file.name;

    const metaEl = document.createElement("div");
    metaEl.className = "text-xs text-slate-600 dark:text-slate-400";
    metaEl.textContent = `${fmtBytes(file.size)} · Stream compress`;

    info.append(nameEl, metaEl);

    const rmBtn = document.createElement("button");
    rmBtn.type = "button";
    rmBtn.dataCompact = "true";
    rmBtn.setAttribute("data-compact", "true");
    rmBtn.className =
      "queue-remove w-7 h-7 rounded-lg flex items-center justify-center text-base font-bold text-slate-600 dark:text-slate-300 hover:bg-red-500/15 hover:text-red-700 dark:hover:text-red-400 shrink-0 cursor-pointer";
    rmBtn.setAttribute("aria-label", `Remove ${file.name}`);
    rmBtn.textContent = "×";
    rmBtn.onclick = (ev) => {
      ev.stopPropagation();
      S.files.splice(idx, 1);
      renderFileQueue();
    };

    row.append(info, rmBtn);
    list.appendChild(row);
  });

  show("sec-compression");
  $("c-pct").innerHTML = "Ready";
  $("c-detail").textContent =
    "All files stream through LZ77 + RLE + Huffman on the fly (zero pre-storage) & auto-extract.";
  $("s-orig").textContent = fmtBytes(totalSize);
  $("s-comp").textContent = "Streaming";
  $("s-time").textContent = "Ready";
  $("s-saved").textContent = "0 B";

  const sendBtn = $("send-btn");
  if (sendBtn) {
    sendBtn.disabled = false;
    sendBtn.textContent = S.files.length > 1 ? `Send ${S.files.length} files` : "Send file";
  }
}

function clearFile() {
  S.files = [];
  S.currentFileIndex = 0;
  S.batchOrig = 0;
  S.batchComp = 0;
  $("file-input").value = "";
  renderFileQueue();
}

// CLIPBOARD TRANSFER (Text & Images)
async function handlePasteButton() {
  if (!navigator.clipboard) {
    toast("alert", "Clipboard unavailable", "Press Ctrl+V / Cmd+V anywhere on the page.");
    return;
  }
  try {
    if (navigator.clipboard.read) {
      const items = await navigator.clipboard.read();
      const pastedFiles = [];
      let pastedText = "";
      for (const item of items) {
        const imgType = item.types.find((t) => t.startsWith("image/"));
        if (imgType) {
          const blob = await item.getType(imgType);
          const ext = imgType.split("/")[1] || "png";
          pastedFiles.push(
            new File([blob], `clipboard-${Date.now()}.${ext}`, { type: imgType }),
          );
        } else if (item.types.includes("text/plain") && !pastedText) {
          const blob = await item.getType("text/plain");
          pastedText = await blob.text();
        }
      }
      if (pastedFiles.length > 0) {
        processFiles(pastedFiles);
        return;
      }
      if (pastedText) {
        handlePastedText(pastedText);
        return;
      }
    }
    const text = await navigator.clipboard.readText();
    if (text) handlePastedText(text);
    else toast("clipboard", "Clipboard is empty", "Copy text or an image first.");
  } catch {
    toast("clipboard", "Use Ctrl+V", "Press Ctrl+V (or Cmd+V) directly to paste.");
  }
}

function handlePastedText(text) {
  if (!text) return;
  if (S.connected) {
    S.pendingClipboardText = text;
    $("clip-preview-text").textContent =
      text.length > 180 ? `${text.slice(0, 180)}…` : text;
    show("clipboard-prompt");
  } else {
    queueTextAsFile(text);
  }
}

function sendPendingClipboardAsSnippet() {
  if (!S.pendingClipboardText) return;
  const payload = window.sendClipboardSnippet(S.pendingClipboardText);
  if (payload) {
    appendFeedItem({
      kind: "clipboard",
      sender: "me",
      text: payload.text,
      ts: payload.ts,
      rawBytes: payload.rawBytes,
      wireBytes: payload.wireBytes,
    });
    toast("clipboard", "Clipboard sent", "Compressed & delivered to peer's feed.");
  }
  S.pendingClipboardText = "";
  hide("clipboard-prompt");
}

function queuePendingClipboardAsFile() {
  if (S.pendingClipboardText) {
    queueTextAsFile(S.pendingClipboardText);
    S.pendingClipboardText = "";
  }
  hide("clipboard-prompt");
}

function dismissClipboardPrompt() {
  S.pendingClipboardText = "";
  hide("clipboard-prompt");
}

function queueTextAsFile(text) {
  const file = new File([text], `clipboard-note-${Date.now()}.txt`, {
    type: "text/plain",
  });
  processFiles([file]);
}

document.addEventListener("paste", (e) => {
  const activeTag = document.activeElement?.tagName;
  if (activeTag === "INPUT" || activeTag === "TEXTAREA") return;

  const dt = e.clipboardData;
  if (!dt) return;

  if (dt.files && dt.files.length > 0) {
    e.preventDefault();
    processFiles(dt.files);
    return;
  }

  const text = dt.getData("text/plain");
  if (text) {
    e.preventDefault();
    handlePastedText(text);
  }
});

// SIGNALING, QR CODE, PIN LOCK & LAN DISCOVERY
function updateConnBadge(state, label) {
  $("connDot").className = `conn-dot ${state}`;
  $("connText").textContent = label;
  const mobDot = $("mobile-pair-dot");
  if (mobDot) {
    mobDot.className =
      state === "live"
        ? "absolute top-1.5 right-6 w-2 h-2 rounded-full bg-green-600"
        : "absolute top-1.5 right-6 w-2 h-2 rounded-full bg-amber-500";
  }
}

window.onSignalingConnected = () => {
  if (!S.connected) {
    updateConnBadge("searching", "Waiting");
  }
};

window.onSignalingDisconnected = () => {
  if (!S.connected) {
    updateConnBadge("", "Reconnecting");
  }
};

window.syncLanRegistration = () => {
  if (!S.myCode || S.connected) return;
  if (S.lanVisible) {
    window.announceOnLan(S.myCode, S.deviceName, S.pinEnabled);
  } else {
    window.hideFromLan();
  }
};

function toggleLanVisibility() {
  S.lanVisible = $("lan-visible-toggle").checked;
  window.syncLanRegistration();
}

function updateDeviceName(val) {
  S.deviceName = String(val || "").trim().slice(0, 48) || defaultDeviceName();
  localStorage.setItem("eco-device-name", S.deviceName);
  window.syncLanRegistration();
}

window.renderLanPeers = (peers) => {
  const list = $("lan-peer-list");
  if (!list) return;
  list.innerHTML = "";

  const filtered = peers.filter((p) => p.code !== S.myCode);
  if (filtered.length === 0) {
    const empty = document.createElement("div");
    empty.className =
      "text-xs text-slate-600 dark:text-slate-400 p-2.5 rounded-xl bg-slate-100/80 dark:bg-slate-950/50 border border-dashed border-slate-300 dark:border-white/[0.1]";
    empty.textContent = "No nearby devices announcing right now.";
    list.appendChild(empty);
    return;
  }

  filtered.forEach((peer) => {
    const row = document.createElement("div");
    row.className =
      "flex items-center justify-between gap-2.5 p-2.5 rounded-xl bg-slate-100/90 dark:bg-slate-950/60 border border-slate-200 dark:border-white/[0.08]";

    const left = document.createElement("div");
    left.className = "min-w-0";

    const name = document.createElement("div");
    name.className = "text-xs sm:text-sm font-semibold text-slate-900 dark:text-slate-100 truncate";
    name.textContent = peer.deviceName;

    const sub = document.createElement("div");
    sub.className = "font-mono text-xs text-slate-600 dark:text-slate-400";
    sub.textContent = `${peer.code}${peer.locked ? " · PIN locked" : ""}${peer.source === "mdns" ? " · mDNS" : ""}`;

    left.append(name, sub);

    const btn = document.createElement("button");
    btn.type = "button";
    btn.className =
      "h-8 px-3 rounded-lg border border-slate-300 dark:border-white/[0.12] bg-white dark:bg-slate-900 text-xs font-bold text-slate-800 dark:text-slate-100 shrink-0 cursor-pointer";
    btn.textContent = peer.locked ? "Unlock" : "Pair";
    btn.onclick = () => {
      if (peer.source === "mdns" && peer.url) {
        window.location.href = peer.url;
        return;
      }
      $("peer-input").value = peer.code;
      doConnect();
    };

    row.append(left, btn);
    list.appendChild(row);
  });
};

async function applyOwnPin() {
  const pinInput = $("own-pin-input");
  const pin = (pinInput?.value || "").trim();
  if (pin && pin.length < 4) {
    toast("alert", "PIN too short", "Use at least 4 characters or digits.");
    pinInput.focus();
    return;
  }
  S.pinEnabled = Boolean(pin);
  await window.setOwnRoomPin(S.myCode, pin);
  window.syncLanRegistration();
}

window.onRoomPinUpdated = (locked) => {
  S.pinEnabled = locked;
  const statusEl = $("own-pin-status");
  if (statusEl) {
    statusEl.textContent = locked ? "PIN active" : "Open room";
    statusEl.className =
      "pill-tag px-2.5 py-1 rounded-full text-xs font-bold border " +
      (locked
        ? "pill-locked"
        : "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-white/[0.08]");
  }
  toast(
    "lock",
    locked ? "Room PIN set" : "Room unlocked",
    locked ? "Peers must enter your PIN to join." : "Anyone with your code can connect.",
  );
};

function resetConnectControls(clearPeerCode = false) {
  hide("cancel-connect-btn");
  $("bridge").classList.remove("visible");
  $("connect-btn").textContent = "Connect with peer";
  $("connect-btn").disabled = false;
  if (clearPeerCode) S.peerCode = null;
}

window.onPinRequired = (code) => {
  resetConnectControls(false);
  show("peer-pin-wrap");
  $("peer-pin-error").textContent = `Room ${code} is protected by a PIN.`;
  $("peer-pin-input").focus();
};

window.onPinInvalid = () => {
  resetConnectControls(false);
  show("peer-pin-wrap");
  $("peer-pin-error").textContent = "Incorrect PIN — please try again.";
  const inp = $("peer-pin-input");
  inp.classList.add("shake");
  inp.addEventListener("animationend", () => inp.classList.remove("shake"), { once: true });
  inp.select();
};

window.onPeerNegotiating = (caption) => {
  hide("cancel-connect-btn");
  $("bridge").classList.add("visible");
  $("bridge-caption").textContent = caption;
};

window.onConnectionPending = (code) => {
  $("bridge").classList.add("visible");
  $("bridge-caption").textContent = `Waiting for peer in ${code} to accept…`;
  $("connect-btn").textContent = "Waiting…";
  $("connect-btn").disabled = true;
  show("cancel-connect-btn");
};

window.onConnectionRequest = (req) => {
  if (!req || !req.requesterId) return;
  S.pendingIncomingRequest = req;
  $("incoming-request-text").textContent = `${req.deviceName || "A peer"} wants to connect to room ${req.code}.`;
  show("incoming-request-banner");
  toast("link", "Connection request", `${req.deviceName || "Peer"} wants to pair.`);
};

window.onConnectionRequestCancelled = (info) => {
  if (S.pendingIncomingRequest?.requesterId === info?.requesterId) {
    S.pendingIncomingRequest = null;
    hide("incoming-request-banner");
    toast("alert", "Request cancelled", "The peer withdrew their connection request.");
  }
};

window.onConnectionRejected = (reason) => {
  resetConnectControls(true);
  toast("alert", "Connection declined", reason || "Peer rejected the connection request.");
};

function acceptIncomingRequest() {
  const req = S.pendingIncomingRequest;
  if (!req) return;
  S.pendingIncomingRequest = null;
  hide("incoming-request-banner");
  $("bridge").classList.add("visible");
  $("bridge-caption").textContent = `Accepted ${req.deviceName || "peer"} — opening tunnel…`;
  window.respondToConnectionRequest(req.code, req.requesterId, true);
}

function rejectIncomingRequest() {
  const req = S.pendingIncomingRequest;
  if (!req) return;
  S.pendingIncomingRequest = null;
  hide("incoming-request-banner");
  window.respondToConnectionRequest(req.code, req.requesterId, false);
  toast("alert", "Rejected", `Declined ${req.deviceName || "peer"}.`);
}

function cancelPendingConnect() {
  window.cancelConnectionRequest();
  resetConnectControls(true);
  toast("alert", "Cancelled", "Connection request withdrawn.");
}

function jumpToConnect() {
  if (window.innerWidth < 1024) {
    switchMobileTab("pair");
  }
  $("sec-connect").scrollIntoView({ behavior: "smooth", block: "center" });
  setTimeout(() => $("peer-input").focus(), 250);
}

async function doConnect() {
  const code = EcoProtocol.normalizeRoomCode($("peer-input").value);
  const inp = $("peer-input");
  if (!code) {
    inp.classList.add("shake");
    inp.addEventListener("animationend", () => inp.classList.remove("shake"), { once: true });
    inp.focus();
    return;
  }
  if (code === S.myCode) {
    toast("alert", "Same session code", "Enter your friend's code, not your own.");
    inp.focus();
    return;
  }

  S.peerCode = code;
  const pin = $("peer-pin-input")?.value.trim() || "";
  $("peer-pin-error").textContent = "";
  $("bridge").classList.add("visible");
  $("bridge-caption").textContent = "Sending connection request…";
  $("connect-btn").textContent = "Requesting…";
  $("connect-btn").disabled = true;

  await window.joinSignalingRoom(code, pin, S.deviceName);
}

window.onRoomFull = function () {
  resetConnectControls(true);
  $("peer-input").focus();
  toast("alert", "Room full", "That code already has 2 peers connected.");
};

window.onPeerConnected = function () {
  hide("cancel-connect-btn");
  hide("incoming-request-banner");
  S.pendingIncomingRequest = null;
  updateConnBadge("live", "Connected");
  $("bt-line").classList.add("drawn");
  $("bn-friend").classList.add("lit");
  $("bridge").classList.add("visible");
  $("bridge-caption").textContent = "Direct DTLS-SRTP tunnel active";
  $("bridge-caption").classList.add("live");

  hide("pairing-controls");
  hide("peer-pin-wrap");
  show("connected-bar");
  $("connected-room-label").textContent = S.peerCode || S.myCode;
  $("peer-input").disabled = true;

  const pairCta = $("mobile-pair-cta");
  if (pairCta) {
    pairCta.classList.add("hidden");
    pairCta.classList.remove("flex");
  }

  $("chat-input").disabled = false;
  $("chat-send-btn").disabled = false;
  $("chat-status-pill").textContent = "Encrypted";
  $("chat-status-pill").classList.add("live");

  toast("link", "Connected", "Direct encrypted WebRTC link established.");

  if (S.files.length > 0) {
    updateSendSection();
    if (window.innerWidth < 1024) switchMobileTab("transfer");
  } else {
    setStep(2);
  }
};

window.onPeerDisconnected = function (reason, hasPausedResume) {
  updateConnBadge("searching", hasPausedResume ? "Paused" : "Waiting");
  $("bt-line").classList.remove("drawn");
  $("bn-friend").classList.remove("lit");
  $("bridge-caption").classList.remove("live");
  $("bridge-caption").textContent = hasPausedResume
    ? "Connection paused — rejoin room to resume transfer"
    : "Peer disconnected";

  show("pairing-controls");
  hide("connected-bar");
  hide("cancel-connect-btn");
  hide("incoming-request-banner");
  S.pendingIncomingRequest = null;
  $("peer-input").disabled = false;
  $("connect-btn").disabled = false;
  $("connect-btn").textContent = "Connect with peer";

  $("chat-input").disabled = true;
  $("chat-send-btn").disabled = true;
  $("chat-status-pill").textContent = "Offline";
  $("chat-status-pill").classList.remove("live");

  if (hasPausedResume) {
    $("prog-sub").textContent = "Paused — waiting for peer to reconnect…";
  }

  toast("alert", hasPausedResume ? "Transfer paused" : "Disconnected", reason);
};

window.onSessionReset = function () {
  S.peerCode = null;
  S.pendingIncomingRequest = null;
  hide("incoming-request-banner");
  hide("cancel-connect-btn");
  S.myCode = wordCode();
  $("my-code").textContent = S.myCode;
  if ($("hdr-code-pill")) $("hdr-code-pill").textContent = S.myCode;

  S.pinEnabled = false;
  if ($("own-pin-input")) $("own-pin-input").value = "";
  if ($("own-pin-status")) {
    $("own-pin-status").textContent = "Open room";
    $("own-pin-status").className =
      "pill-tag px-2.5 py-1 rounded-full text-xs font-bold bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-white/[0.08]";
  }
  updateQRCode(S.myCode);
  window.joinSignalingRoom(S.myCode, "", S.deviceName);
  window.syncLanRegistration();

  updateConnBadge("searching", "Waiting");
  $("bridge").classList.remove("visible");
  $("bt-line").classList.remove("drawn");
  $("bn-friend").classList.remove("lit");
  $("bridge-caption").classList.remove("live");
  show("pairing-controls");
  hide("connected-bar");
  $("peer-input").value = "";
  $("peer-input").disabled = false;
  $("connect-btn").disabled = false;
  $("connect-btn").textContent = "Connect with peer";
  $("chat-input").disabled = true;
  $("chat-send-btn").disabled = true;
  $("chat-status-pill").textContent = "Offline";
  $("chat-status-pill").classList.remove("live");
  hide("sec-send");
  setStep(S.files.length > 0 ? 2 : 1);
  toast("refresh", "Session reset", "Generated a fresh private room code.");
};

function showExitModal() {
  $("exit-modal").style.display = "grid";
}
function closeExitModal() {
  $("exit-modal").style.display = "none";
}
function confirmExit() {
  closeExitModal();
  window.disconnectSession();
}

// TRANSFER QUEUE & PROGRESS
function updateSendSection() {
  if (S.files.length === 0 || !S.connected) return;
  const totalSize = S.files.reduce((acc, f) => acc + f.size, 0);
  const title = S.files.length > 1 ? `${S.files.length} files` : S.files[0].name;

  $("send-file-desc").textContent = `${title} · ${fmtBytes(totalSize)} ready`;
  $("send-peer-desc").textContent = `Room ${S.peerCode || S.myCode} encrypted`;

  show("sec-send");
  show("send-idle");
  hide("send-active");
  setStep(3);
}

function doSend() {
  if (S.files.length === 0 || !S.connected) return;
  show("sec-send");
  hide("send-idle");
  show("send-active");

  S.currentFileIndex = 0;
  S.batchOrig = 0;
  S.batchComp = 0;
  sendNextInQueue();
}

function sendNextInQueue() {
  if (S.currentFileIndex >= S.files.length) {
    onBatchComplete();
    return;
  }

  const currentFile = S.files[S.currentFileIndex];
  $("prog-title").textContent = `Sending ${S.currentFileIndex + 1} of ${S.files.length}`;
  $("prog-bar").style.width = "0%";
  $("prog-pct").textContent = "0%";
  $("prog-sub").textContent = currentFile.name;
  $("speedo-val").textContent = "0.0 MB/s";
  $("speedo-sub").textContent = `0 B of ${fmtBytes(currentFile.size)}`;
  $("speedo-bar").style.width = "0%";

  const ok = sendFileOverChannel(currentFile);
  if (!ok) {
    show("send-idle");
    hide("send-active");
  }
}

window.prepareNextTransfer = function () {
  const saveBtn = $("accept-save-btn");
  if (saveBtn) saveBtn.remove();
  $("prog-track-wrap").style.display = "";
  $("speedo-card").style.display = "";

  clearFile();
  $("sec-success").style.display = "none";
  $("prog-bar").style.width = "0%";
  $("prog-pct").textContent = "0%";
  $("speedo-bar").style.width = "0%";
  $("peak-spd").textContent = "0";
};

window.onRemoteAbort = function () {
  window.prepareNextTransfer();
  toast("alert", "Transfer stopped", "The peer cancelled the transfer.");
};

function doAbort() {
  window.notifyAbort();
  setTimeout(() => {
    window.prepareNextTransfer();
    toast("alert", "Transfer stopped", "You cancelled the transfer.");
  }, 60);
}

function onTransferComplete(role = "sender", origSize = 0, compSize = 0) {
  if (role === "sender") {
    S.batchOrig += origSize;
    S.batchComp += compSize;
    S.currentFileIndex++;
    sendNextInQueue();
  } else {
    $("prog-sub").textContent = "File saved — waiting for batch summary…";
    $("prog-bar").style.width = "100%";
    $("prog-pct").textContent = "100%";
  }
}

window.showSuccessScreen = function (orig, comp, count, role) {
  hide("send-active");
  if (S.files.length > 0 && role === "sender") {
    show("send-idle");
  } else {
    hide("sec-send");
  }
  $("prog-bar").style.width = "0%";
  $("prog-pct").textContent = "0%";
  $("speedo-bar").style.width = "0%";

  const el = $("sec-success");
  el.style.display = "block";

  if (role === "sender") {
    $("success-title").textContent = "Delivered";
    $("success-sub").textContent =
      count > 1 ? `All ${count} files delivered directly.` : "File delivered directly.";
    toast("check", "Delivered", "Transfer complete.");
  } else {
    $("success-title").textContent = "Received";
    $("success-sub").textContent =
      count > 1 ? `All ${count} files saved on device.` : "File saved on device.";
    toast("download", "Received", "Transfer complete.");
  }

  const savedBytes = Math.max(0, orig - comp);
  const pct = orig > 0 ? Math.round((savedBytes / orig) * 100) : 0;
  $("success-saved").textContent =
    savedBytes > 0
      ? `Adaptive codec saved ${fmtBytes(savedBytes)} (${pct}% bandwidth reduction)`
      : `Transferred ${fmtBytes(orig)} uncompressed (optimal for binary data)`;
};

function onBatchComplete() {
  if (EcoNet.dataChannel && EcoNet.dataChannel.readyState === "open") {
    EcoNet.dataChannel.send(
      JSON.stringify({
        type: "batch-done",
        orig: S.batchOrig,
        comp: S.batchComp,
        count: S.files.length,
      }),
    );
  }
  window.showSuccessScreen(S.batchOrig, S.batchComp, S.files.length, "sender");
}

// P2P CHAT & CLIPBOARD FEED
function appendFeedItem({ kind, sender, text, ts, rawBytes, wireBytes }) {
  const feed = $("chat-feed");
  const empty = $("chat-empty");
  if (empty) empty.style.display = "none";

  const item = document.createElement("div");
  item.className = `feed-msg ${sender === "me" ? "mine" : "theirs"} ${kind === "clipboard" ? "is-clip" : ""}`;

  const header = document.createElement("div");
  header.className = "feed-msg-head";
  const timeStr = new Date(ts || Date.now()).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
  let savedTag = "";
  if (rawBytes && wireBytes && wireBytes < rawBytes) {
    const pct = Math.round(((rawBytes - wireBytes) / rawBytes) * 100);
    if (pct > 0) savedTag = ` · -${pct}%`;
  }
  header.textContent =
    (sender === "me" ? "You" : "Peer") +
    (kind === "clipboard" ? " · Clipboard" : "") +
    ` · ${timeStr}${savedTag}`;

  const body = document.createElement("div");
  body.className = "feed-msg-body";
  body.textContent = text;

  item.append(header, body);

  if (kind === "clipboard" || text.length > 0) {
    const actions = document.createElement("div");
    actions.className = "feed-msg-actions";

    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "feed-copy-btn cursor-pointer";
    copyBtn.textContent = "Copy";
    copyBtn.onclick = () => {
      navigator.clipboard?.writeText(text).then(
        () => {
          copyBtn.textContent = "Copied";
          setTimeout(() => (copyBtn.textContent = "Copy"), 1500);
        },
        () => {},
      );
    };
    actions.appendChild(copyBtn);

    if (kind === "clipboard") {
      const saveBtn = document.createElement("button");
      saveBtn.type = "button";
      saveBtn.className = "feed-copy-btn cursor-pointer";
      saveBtn.textContent = "Save .txt";
      saveBtn.onclick = () => {
        triggerBlobDownload(
          new Blob([text], { type: "text/plain" }),
          `eco-clipboard-${Date.now()}.txt`,
        );
      };
      actions.appendChild(saveBtn);
    }

    item.appendChild(actions);
  }

  feed.appendChild(item);
  feed.scrollTop = feed.scrollHeight;

  if (sender === "peer" && window.innerWidth < 1024 && S.activeMobileTab !== "chat") {
    S.chatUnread++;
    const badge = $("mobile-chat-badge");
    if (badge) {
      badge.textContent = String(S.chatUnread);
      badge.style.display = "flex";
    }
  }
}

function sendChatFromInput() {
  const inp = $("chat-input");
  const text = inp.value.trim();
  if (!text) return;
  const payload = window.sendChatMessage(text);
  if (payload) {
    appendFeedItem({
      kind: "chat",
      sender: "me",
      text: payload.text,
      ts: payload.ts,
      rawBytes: payload.rawBytes,
      wireBytes: payload.wireBytes,
    });
    inp.value = "";
  }
}

window.onIncomingChat = (msg) => {
  appendFeedItem({
    kind: "chat",
    sender: "peer",
    text: msg.text,
    ts: msg.ts,
    rawBytes: msg.rawBytes,
    wireBytes: msg.wireBytes,
  });
  toast("chat", "New message", msg.text.slice(0, 60));
};

window.onIncomingClipboard = (msg) => {
  appendFeedItem({
    kind: "clipboard",
    sender: "peer",
    text: msg.text,
    ts: msg.ts,
    rawBytes: msg.rawBytes,
    wireBytes: msg.wireBytes,
  });
  toast("clipboard", "Clipboard extracted", "Ready to copy in P2P Feed.");
};

// DYNAMIC QR CODE ENGINE (Zero hardcoded IP)
async function resolveShareOrigin() {
  const host = window.location.hostname;
  if (host === "localhost" || host === "127.0.0.1") {
    try {
      const res = await fetch("/get-local-ip");
      if (res.ok) {
        const data = await res.json();
        if (data.ip && data.port) {
          return `${window.location.protocol}//${data.ip}:${data.port}`;
        }
      }
    } catch {
      // Fall back to current origin
    }
  }
  return window.location.origin;
}

async function updateQRCode(code) {
  const baseOrigin = await resolveShareOrigin();
  const scanUrl = `${baseOrigin}/?room=${encodeURIComponent(code)}`;
  const qrContainer = $("qrcode");
  if (!qrContainer) return;

  if (typeof QRCode === "undefined") {
    qrContainer.innerHTML = '<span class="text-xs text-slate-900">Offline QR</span>';
    return;
  }

  qrContainer.innerHTML = "";
  new QRCode(qrContainer, {
    text: scanUrl,
    width: 68,
    height: 68,
    colorDark: "#0f172a",
    colorLight: "#ffffff",
    correctLevel: QRCode.CorrectLevel.L,
  });
}

function copyCode() {
  const code = $("my-code").textContent;
  navigator.clipboard?.writeText(code).catch(() => {});
  const btn = $("copy-btn");
  btn.textContent = "Copied";
  setTimeout(() => {
    btn.textContent = "Copy";
  }, 1800);
}

// INITIALIZATION
document.addEventListener("DOMContentLoaded", async () => {
  initTheme();
  switchMobileTab("transfer");

  if (window.isSecureContext && typeof window.showSaveFilePicker === "function") {
    const diskWrap = $("disk-stream-wrap");
    if (diskWrap) diskWrap.style.display = "";
  }

  S.deviceName = localStorage.getItem("eco-device-name") || defaultDeviceName();
  if ($("device-name-input")) $("device-name-input").value = S.deviceName;

  const initialCode = wordCode();
  S.myCode = initialCode;
  $("my-code").textContent = initialCode;
  if ($("hdr-code-pill")) $("hdr-code-pill").textContent = initialCode;
  updateQRCode(initialCode);

  const params = new URLSearchParams(window.location.search);
  const scannedRoom = EcoProtocol.normalizeRoomCode(params.get("room"));

  if (scannedRoom && scannedRoom !== initialCode) {
    $("peer-input").value = scannedRoom;
    window.history.replaceState({}, document.title, window.location.pathname);
    S.peerCode = scannedRoom;
    await window.joinSignalingRoom(scannedRoom, "", S.deviceName);
  } else {
    await window.joinSignalingRoom(initialCode, "", S.deviceName);
    window.syncLanRegistration();
  }

  setStep(1);
});
