// Peer Desk v2.0.0 — Private, Zero-Server Study Table for Two
// Handcrafted out of personal necessity using native browser APIs

let pc = null, dcChat = null, dcSketch = null, dcFiles = null;
let recorder = null, audioChunks = [], localStream = null;
let syncing = false, padSyncing = false, padTimer = null, pingTimer = null;
let incomingFiles = {}, connectTimer = null, sdpVersion = 0, activeTab = "sketch";

let logs = JSON.parse(sessionStorage.getItem("pedesk_logs") || "[]");
const $ = (id) => document.getElementById(id);
const chat = $("chat"), watchVideo = $("watchVideo"), sharedPad = $("sharedPad");

// --- THEME & TABS ---
if (localStorage.getItem("pedesk_theme") === "dark") {
  document.documentElement.setAttribute("data-theme", "dark");
}

function toggleTheme() {
  const isDark = document.documentElement.getAttribute("data-theme") === "dark";
  document.documentElement.toggleAttribute("data-theme", false);
  if (!isDark) document.documentElement.setAttribute("data-theme", "dark");
  localStorage.setItem("pedesk_theme", isDark ? "light" : "dark");
}

function switchTab(name) {
  activeTab = name;
  document.querySelectorAll(".tab-btn").forEach(b => b.classList.toggle("active", b.dataset.tab === name));
  document.querySelectorAll(".tab-panel").forEach(p => p.classList.toggle("hidden", p.id !== "tab-" + name));
  $("dot-" + name)?.classList.add("hidden");
}

const markUnread = (name) => activeTab !== name && $("dot-" + name)?.classList.remove("hidden");

// --- CHAT FEED ---
function escapeHTML(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

function appendRow(who, el, breakLine) {
  const row = document.createElement("div");
  row.innerHTML = `<b>[${escapeHTML(who)}]</b>${breakLine ? "<br>" : " "}`;
  row.appendChild(el);
  chat.appendChild(row);
  chat.scrollTop = chat.scrollHeight;
}

function addLine(who, html, save) {
  const row = document.createElement("div");
  row.innerHTML = `<b>[${escapeHTML(who)}]</b> ${html}`;
  chat.appendChild(row);
  chat.scrollTop = chat.scrollHeight;
  if (save) {
    logs.push({ who, html });
    sessionStorage.setItem("pedesk_logs", JSON.stringify(logs));
  }
}

function addAudioLine(who, dataUrl) {
  if (typeof dataUrl === "string" && dataUrl.startsWith("data:audio/")) {
    appendRow(who, Object.assign(document.createElement("audio"), { controls: true, src: dataUrl }), true);
  }
}

function addFileLine(who, fileName, dataUrl) {
  if (typeof dataUrl !== "string" || !dataUrl.startsWith("data:")) return;
  if (dataUrl.startsWith("data:text/html") || dataUrl.startsWith("data:image/svg")) return;
  appendRow(who, Object.assign(document.createElement("a"), { href: dataUrl, download: fileName, textContent: "📎 " + fileName }), false);
}

logs.forEach(item => addLine(item.who, item.html, false));

// --- MAGIC LINK COMPRESSION ---
async function encodeSDP(desc) {
  const json = JSON.stringify(desc);
  if (!window.CompressionStream) return btoa(json);
  const stream = new Blob([json]).stream().pipeThrough(new CompressionStream("gzip"));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return "PD1_" + btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function decodeSDP(str) {
  let clean = str.trim().split(/#(?:invite|reply)=/).pop();
  if (!clean.startsWith("PD1_") && !clean.startsWith("PD1:")) {
    return JSON.parse(clean.startsWith("{") ? clean : atob(clean));
  }
  let b64 = clean.slice(4).replace(/-/g, "+").replace(/_/g, "/");
  while (b64.length % 4) b64 += "=";
  const bin = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
  const stream = new Blob([bin]).stream().pipeThrough(new DecompressionStream("gzip"));
  return JSON.parse(await new Response(stream).text());
}

const makeLink = (type, code) => `${location.href.split("#")[0]}#${type}=${code}`;
const send = (pkt, pipe = dcChat) => pipe?.readyState === "open" && pipe.send(JSON.stringify(pkt));

// --- WEBRTC PEER & CONNECTION UI ---
function getPeer() {
  if (pc) return pc;
  pc = new RTCPeerConnection({
    iceServers: [
      { urls: "stun:" + ["stun", "l", "google", "com"].join(".") + ":19302" },
      { urls: "stun:" + ["stun1", "l", "google", "com"].join(".") + ":19302" },
      { urls: "stun:" + ["stun", "cloudflare", "com"].join(".") + ":3478" }
    ]
  });

  pc.onicecandidate = async () => {
    if (!pc.localDescription) return;
    const ver = ++sdpVersion;
    const code = await encodeSDP(pc.localDescription);
    if (ver === sdpVersion) {
      $("myCode").value = makeLink(pc.localDescription.type === "offer" ? "invite" : "reply", code);
    }
  };

  pc.oniceconnectionstatechange = () => {
    const s = pc.iceConnectionState;
    if (s === "checking") {
      addLine("SYS", "Punching through network...", false);
      clearTimeout(connectTimer);
      connectTimer = setTimeout(() => {
        if (pc?.iceConnectionState === "checking") {
          addLine("SYS", "Firewall slowing direct P2P. Try switching Wi-Fi or mobile data.", false);
        }
      }, 15000);
    } else if (s === "connected" || s === "completed") {
      clearTimeout(connectTimer);
    } else if (s === "failed") {
      clearTimeout(connectTimer);
      addLine("SYS", "Direct P2P blocked by strict router NAT.", false);
    }
  };

  pc.ondatachannel = (e) => {
    if (e.channel.label === "sketch") setupSketchChannel(e.channel);
    else if (e.channel.label === "files") setupFileChannel(e.channel);
    else setupChatChannel(e.channel);
  };

  pc.ontrack = (e) => {
    $("remoteVideo").srcObject = e.streams[0];
    switchTab("call");
  };

  return pc;
}

function setOnlineUI(online) {
  const badge = $("status");
  badge.innerText = online ? "• ONLINE" : "[OFFLINE]";
  badge.className = online ? "status-on" : "status-off";
  $("connectDrawer").classList.toggle("hidden", online);
  $("liveControls").classList.toggle("hidden", !online);
  $("toggleDrawerBtn").classList.toggle("hidden", online);

  clearInterval(pingTimer);
  if (online) {
    const ping = () => send({ type: "ping", ts: Date.now(), silent: true });
    ping();
    pingTimer = setInterval(ping, 5000);
  }
}

function disconnectDesk() {
  stopMedia(false);
  pc?.close();
  pc = dcChat = dcSketch = dcFiles = null;
  setOnlineUI(false);
  addLine("SYS", "Session ended.", false);
}

const toggleConnect = () => $("connectDrawer").classList.toggle("hidden");

// --- VOICE, VIDEO & SCREEN SHARE ---
async function startStream(getStreamFn, readyMsg) {
  try {
    localStream?.getTracks().forEach(t => t.stop());
    const peer = getPeer();
    localStream = await getStreamFn();
    $("localVideo").srcObject = localStream;
    switchTab("call");

    peer.getSenders().forEach(s => s.track && peer.removeTrack(s));
    localStream.getTracks().forEach(t => {
      peer.addTrack(t, localStream);
      t.onended = () => stopMedia(true);
    });

    if (dcChat?.readyState === "open") {
      await peer.setLocalDescription(await peer.createOffer());
      send({ type: "renegotiate", sdp: peer.localDescription });
    }
    addLine("SYS", readyMsg, false);
  } catch (err) {
    addLine("SYS", "Media error: " + escapeHTML(err.name), false);
  }
}

const armMedia = (audio, video) => startStream(() => navigator.mediaDevices.getUserMedia({ audio, video }), "Mic/Cam ready.");
const armScreen = () => startStream(() => navigator.mediaDevices.getDisplayMedia({ video: true, audio: true }), "Screen ready.");

function stopMedia(emit) {
  localStream?.getTracks().forEach(t => { t.onended = null; t.stop(); });
  localStream = null;
  pc?.getSenders().forEach(s => s.track && pc.removeTrack(s));
  $("localVideo").srcObject = $("remoteVideo").srcObject = null;

  const btn = $("muteBtn");
  btn.innerText = "🎤 Mute";
  btn.classList.remove("recording");

  if (emit) {
    send({ type: "endcall" });
    addLine("SYS", "Call ended.", false);
  }
}


function toggleMute() {
  const track = localStream?.getAudioTracks()[0];
  if (!track) return;
  track.enabled = !track.enabled;
  const btn = $("muteBtn");
  btn.innerText = track.enabled ? "🎤 Mute" : "🔇 Unmute";
  btn.classList.toggle("recording", !track.enabled);
}

// --- DATA CHANNELS ---
function setupChatChannel(channel) {
  dcChat = channel;
  dcChat.onopen = () => {
    setOnlineUI(true);
    if (location.hash) history.replaceState(null, "", location.pathname);
    addLine("SYS", "Connected (3 isolated channels active).", false);
    if (sharedPad?.value) send({ type: "pad", text: sharedPad.value });
    if (hasDrawn) send({ type: "board-snap", img: canvas.toDataURL("image/png") });
  };
  dcChat.onclose = () => {
    setOnlineUI(false);
    stopMedia(false);
    addLine("SYS", "Disconnected.", false);
  };
  dcChat.onmessage = async (e) => {
    try {
      const pkt = JSON.parse(e.data);
      if (pkt.type === "renegotiate" && pc) {
        await pc.setRemoteDescription(pkt.sdp);
        if (pkt.sdp.type === "offer") {
          await pc.setLocalDescription(await pc.createAnswer());
          send({ type: "renegotiate", sdp: pc.localDescription });
        }
      } else if (pkt.type === "msg") {
        addLine("FRIEND", cleanLink(pkt.text), true);
      } else if (pkt.type === "voice") {
        addAudioLine("FRIEND", pkt.data);
      } else if (pkt.type === "wipe") {
        wipeBoard(false);
      } else if (pkt.type === "undo") {
        undoBoard(false);
      } else if (pkt.type === "board-snap" && pkt.img?.startsWith("data:image/png")) {
        const img = new Image();
        img.onload = () => { ctx.drawImage(img, 0, 0); hasDrawn = true; markUnread("sketch"); };
        img.src = pkt.img;
      } else if (pkt.type === "endcall") {
        stopMedia(false);
      } else if (pkt.type === "video") {
        syncWatch(pkt);
      } else if (pkt.type === "pad" && sharedPad) {
        const { selectionStart: s, selectionEnd: end } = sharedPad;
        padSyncing = true;
        sharedPad.value = pkt.text;
        sharedPad.setSelectionRange(s, end);
        markUnread("notes");
        setTimeout(() => { padSyncing = false; }, 50);
      } else if (pkt.type === "ping") {
        send({ type: "pong", ts: pkt.ts, silent: pkt.silent });
      } else if (pkt.type === "pong") {
        const rtt = Date.now() - pkt.ts;
        if ($("status").className === "status-on") $("status").innerText = `• ONLINE • ${rtt}ms`;
        if (!pkt.silent) addLine("SYS", `${rtt}ms`, false);
      }
    } catch {}
  };
}

function setupSketchChannel(channel) {
  dcSketch = channel;
  dcSketch.onmessage = (e) => {
    try {
      const pkt = JSON.parse(e.data);
      if (pkt.type === "draw") {
        drawLine(pkt.x1, pkt.y1, pkt.x2, pkt.y2, false, pkt.color || "#005a36");
        markUnread("sketch");
      }
    } catch {}
  };
}

function setupFileChannel(channel) {
  dcFiles = channel;
  dcFiles.onmessage = (e) => {
    try {
      const pkt = JSON.parse(e.data);
      if (pkt.type === "file-meta") {
        incomingFiles[pkt.id] = { name: pkt.name, total: pkt.total, received: 0, parts: new Array(pkt.total) };
        addLine("SYS", `Receiving ${escapeHTML(pkt.name)}...`, false);
      } else if (pkt.type === "file-chunk") {
        const f = incomingFiles[pkt.id];
        if (!f || pkt.index < 0 || pkt.index >= f.total) return;
        if (!f.parts[pkt.index]) f.received++;
        f.parts[pkt.index] = pkt.data;
        if (f.received === f.total) {
          addFileLine("FRIEND", f.name, f.parts.join(""));
          delete incomingFiles[pkt.id];
        }
      }
    } catch {}
  };
}

// --- SIGNALING HANDSHAKE ---
function waitForICE(peer) {
  return new Promise((resolve) => {
    if (peer.iceGatheringState === "complete") return resolve();
    const check = () => peer.iceGatheringState === "complete" && (peer.removeEventListener("icegatheringstatechange", check), resolve());
    peer.addEventListener("icegatheringstatechange", check);
    setTimeout(resolve, 1500);
  });
}

async function handleHandshake(isHost) {
  try {
    const peer = getPeer();
    if (isHost) {
      setupChatChannel(peer.createDataChannel("chat"));
      setupSketchChannel(peer.createDataChannel("sketch", { ordered: false, maxRetransmits: 0 }));
      setupFileChannel(peer.createDataChannel("files"));
      await peer.setLocalDescription(await peer.createOffer());
    } else {
      const raw = $("friendCode").value.trim();
      if (!raw) return;
      await peer.setRemoteDescription(await decodeSDP(raw));
      await peer.setLocalDescription(await peer.createAnswer());
    }
    await waitForICE(peer);
    const link = makeLink(isHost ? "invite" : "reply", await encodeSDP(peer.localDescription));
    $("myCode").value = link;
    navigator.clipboard?.writeText(link).catch(() => {});
    addLine("SYS", isHost ? "Magic Invite Link created & auto-copied!" : "Magic Reply Link ready & auto-copied!", false);
  } catch (err) {
    addLine("SYS", (isHost ? "Error: " : "Invite error: ") + escapeHTML(err.message), false);
  }
}

const createInvite = () => handleHandshake(true);
const joinDesk = () => handleHandshake(false);

async function finishLink() {
  const raw = $("friendCode").value.trim();
  if (!raw || getPeer().signalingState !== "have-local-offer") return;
  try {
    await getPeer().setRemoteDescription(await decodeSDP(raw));
  } catch (err) {
    addLine("SYS", "Reply error: " + escapeHTML(err.message), false);
  }
}

const smartConnect = () => {
  if (pc?.signalingState !== "stable") pc?.signalingState === "have-local-offer" ? finishLink() : joinDesk();
};

function copyCode() {
  const box = $("myCode");
  if (!box.value) return;
  box.select();
  navigator.clipboard?.writeText(box.value).catch(() => {});
  addLine("SYS", "Full link copied to clipboard.", false);
}

$("friendCode").addEventListener("input", () => {
  setTimeout(() => {
    const val = $("friendCode").value.trim();
    if (!val.includes("PD1_") && !val.startsWith("{")) return;
    if (pc?.signalingState === "have-local-offer") {
      if (val.includes("#invite=")) return addLine("SYS", "That is your own Invite link! Paste your friend's Reply link instead.", false);
      addLine("SYS", "Reply detected! Connecting automatically...", false);
      finishLink();
    } else if (!pc) {
      addLine("SYS", "Invite detected! Generating reply automatically...", false);
      joinDesk();
    }
  }, 50);
});

window.addEventListener("DOMContentLoaded", () => {
  if (location.hash.startsWith("#invite=")) {
    $("connectDrawer").classList.remove("hidden");
    $("friendCode").value = location.href;
    addLine("SYS", "Magic Invite opened! Generating your reply link...", false);
    joinDesk();
  }
});

// --- CODE & NOTE PAD ---
sharedPad?.addEventListener("input", () => {
  if (padSyncing || dcChat?.readyState !== "open") return;
  clearTimeout(padTimer);
  padTimer = setTimeout(() => send({ type: "pad", text: sharedPad.value }), 120);
});

sharedPad?.addEventListener("keydown", (e) => {
  if (e.key !== "Tab") return;
  e.preventDefault();
  const s = sharedPad.selectionStart;
  sharedPad.value = sharedPad.value.slice(0, s) + "  " + sharedPad.value.slice(sharedPad.selectionEnd);
  sharedPad.selectionStart = sharedPad.selectionEnd = s + 2;
  sharedPad.dispatchEvent(new Event("input"));
});

function copyPad() {
  if (!sharedPad?.value) return;
  sharedPad.select();
  navigator.clipboard?.writeText(sharedPad.value).catch(() => {});
  addLine("SYS", "Code/Notes copied.", false);
}

function savePad() {
  if (!sharedPad) return;
  const url = URL.createObjectURL(new Blob([sharedPad.value], { type: "text/plain" }));
  Object.assign(document.createElement("a"), { href: url, download: "pedesk_notes.txt" }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// --- CHAT, LINKS, FILES & VOICE ---
function cleanLink(text) {
  const safe = escapeHTML(text);
  if (!text.startsWith("http://") && !text.startsWith("https://")) return safe;
  try {
    const u = new URL(text);
    ["utm_source", "utm_medium", "utm_campaign", "utm_term", "fbclid", "si", "gclid", "igshid"].forEach(k => u.searchParams.delete(k));
    const href = escapeHTML(u.href);
    return `<a href="${href}" target="_blank" rel="noopener noreferrer">${href}</a>`;
  } catch {
    return safe;
  }
}
function sendMsg() {
  const input = $("msgInput");
  const text = input.value.trim();
  if (!text) return;
  input.value = "";

  if (text === "/help") return addLine("SYS", "/clear = wipe chat | /export = save JSON | /ping = check speed", false);
  if (text === "/clear") return void (sessionStorage.removeItem("pedesk_logs"), logs = [], chat.innerHTML = "");
  if (text === "/export") {
    const url = URL.createObjectURL(new Blob([JSON.stringify(logs, null, 2)], { type: "application/json" }));
    Object.assign(document.createElement("a"), { href: url, download: "pedesk_notes.json" }).click();
    return void setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  if (text === "/ping") return send({ type: "ping", ts: Date.now(), silent: false });

  addLine("ME", cleanLink(text), true);
  send({ type: "msg", text });
}

$("msgInput").addEventListener("keypress", (e) => e.key === "Enter" && sendMsg());

function sendFile() {
  const input = $("fileSend");
  const file = input.files.item(0);
  if (!file) return;

  const reader = new FileReader();
  reader.onload = async (e) => {
    const dataUrl = e.target.result;
    addFileLine("ME", file.name, dataUrl);
    const pipe = dcFiles?.readyState === "open" ? dcFiles : dcChat;
    if (pipe?.readyState === "open") {
      const CHUNK = 16000, total = Math.ceil(dataUrl.length / CHUNK), id = Date.now().toString(36);
      send({ type: "file-meta", id, name: file.name, total }, pipe);
      for (let i = 0; i < total; i++) {
        while (pipe.bufferedAmount > 65536) await new Promise(r => setTimeout(r, 20));
        send({ type: "file-chunk", id, index: i, data: dataUrl.slice(i * CHUNK, (i + 1) * CHUNK) }, pipe);
      }
    }
    input.value = "";
  };
  reader.readAsDataURL(file);
}

async function toggleVoice() {
  const btn = $("recBtn");
  if (!recorder || recorder.state === "inactive") {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recorder = new MediaRecorder(stream);
      audioChunks = [];
      recorder.ondataavailable = (e) => audioChunks.push(e.data);
      recorder.onstop = () => {
        const reader = new FileReader();
        reader.onload = (ev) => {
          addAudioLine("ME", ev.target.result);
          send({ type: "voice", data: ev.target.result });
        };
        reader.readAsDataURL(new Blob(audioChunks, { type: "audio/webm" }));
        stream.getTracks().forEach(t => t.stop());
      };
      recorder.start();
      btn.innerText = "⏹ Stop";
      btn.classList.add("recording");
    } catch (err) {
      addLine("SYS", "Mic error: " + escapeHTML(err.name), false);
    }
  } else {
    recorder.stop();
    btn.innerText = "🎤 Voice Note";
    btn.classList.remove("recording");
  }
}

// --- LOCAL WATCH TOGETHER ---
function loadWatchVideo() {
  const file = $("videoFile").files.item(0);
  if (!file) return;
  if (watchVideo.src.startsWith("blob:")) URL.revokeObjectURL(watchVideo.src);
  watchVideo.src = URL.createObjectURL(file);
  switchTab("watch");
  addLine("SYS", "Loaded video: " + escapeHTML(file.name), false);
}

const sendWatch = (state) => !syncing && send({ type: "video", state, time: watchVideo.currentTime });

function syncWatch(pkt) {
  switchTab("watch");
  syncing = true;
  if (Math.abs(watchVideo.currentTime - pkt.time) > 0.5) watchVideo.currentTime = pkt.time;
  pkt.state === "play" ? watchVideo.play().catch(() => {}) : watchVideo.pause();
  setTimeout(() => { syncing = false; }, 250);
}

watchVideo.onplay = () => sendWatch("play");
watchVideo.onpause = () => sendWatch("pause");
watchVideo.onseeked = () => sendWatch(watchVideo.paused ? "pause" : "play");

// --- MULTI-INK SKETCHPAD ---
const canvas = $("board"), ctx = canvas.getContext("2d");
let currentInk = "#005a36", drawing = false, hasDrawn = false, undoStack = [], lx = 0, ly = 0;
ctx.lineWidth = 2;
ctx.lineCap = "round";

function saveSnapshot() {
  if (undoStack.length >= 15) undoStack.shift();
  undoStack.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
}

function undoBoard(emit) {
  if (!undoStack.length) return;
  ctx.putImageData(undoStack.pop(), 0, 0);
  if (emit) send({ type: "undo" });
}

function setInk(color, el) {
  currentInk = color;
  document.querySelectorAll(".swatch").forEach(s => s.classList.remove("active"));
  el?.classList.add("active");
}

function drawLine(x1, y1, x2, y2, emit, color = currentInk) {
  hasDrawn = true;
  ctx.strokeStyle = color;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x2, y2);
  ctx.stroke();
  if (emit) send({ type: "draw", x1, y1, x2, y2, color }, dcSketch?.readyState === "open" ? dcSketch : dcChat);
}

function wipeBoard(emit) {
  saveSnapshot();
  hasDrawn = false;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  if (emit) send({ type: "wipe" });
}

const saveBoard = () => Object.assign(document.createElement("a"), { href: canvas.toDataURL("image/png"), download: "pedesk_sketch.png" }).click();

function getCanvasPos(cx, cy) {
  const r = canvas.getBoundingClientRect();
  return { x: (cx - r.left) * (canvas.width / r.width), y: (cy - r.top) * (canvas.height / r.height) };
}

function startDraw(cx, cy) {
  saveSnapshot();
  ({ x: lx, y: ly } = getCanvasPos(cx, cy));
  drawing = true;
}

function moveDraw(cx, cy) {
  if (!drawing) return;
  const { x, y } = getCanvasPos(cx, cy);
  drawLine(lx, ly, x, y, true);
  lx = x; ly = y;
}

canvas.onmousedown = (e) => startDraw(e.clientX, e.clientY);
canvas.onmouseup = canvas.onmouseleave = () => (drawing = false);
canvas.onmousemove = (e) => moveDraw(e.clientX, e.clientY);

canvas.ontouchstart = (e) => { e.preventDefault(); startDraw(e.touches[0].clientX, e.touches[0].clientY); };
canvas.ontouchend = () => (drawing = false);
canvas.ontouchmove = (e) => { e.preventDefault(); moveDraw(e.touches[0].clientX, e.touches[0].clientY); };
