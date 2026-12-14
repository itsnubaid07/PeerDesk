# Peer Desk

A private, zero-server study table for two built with pure HTML, CSS, and vanilla ES6 JavaScript. No accounts, no databases, no tracking, and no central backend storing your conversations or files.

Everything runs directly between two browsers using native WebRTC, `CompressionStream`, and `sessionStorage`, laid out in a single-screen, zero-scroll split desk.

## What's New in v2.0.0

* **Zero-Scroll Split Study Table:** Keeps **Chat, Clean Links & Files** locked on the left while switching the right workspace cleanly between **Sketchpad**, **Code & Notes**, **Watch**, and **Call** tabs.
* **Auto-Collapsing Connection Drawer:** Once connected, the **Host / Join** handshake collapses out of the way and switches to a live `• ONLINE • ms` latency pill with quick media toggles.
* **3-Color Sketchpad + Undo:** Draw in **Flag Green**, **Warm Slate**, or **Crimson Red** on a dot-grid canvas with step-by-step undo and PNG export.
* **Warm Paper & Dark Charcoal Themes:** Switch smoothly between warm paper (`#f5f4ef`) and layered dark charcoal (`#121212`), with unread indicator dots on inactive tabs.

## How It Works

* **2-Way Auto-Magic Invite Links:** Click **Create Invite** to generate and auto-copy a Gzip-compressed `#invite=` link. When your friend opens it, Peer Desk automatically prepares an auto-copied `#reply=` link—pasting it back connects both desks immediately.
* **3 Isolated WebRTC Data Channels:**
  * `chat` (reliable, ordered): Instant messaging, automatic tracker-stripping (`utm_*`, `fbclid`, `si`, `gclid`, `igshid`), voice notes, synchronized local video playback, and in-band media renegotiation.
  * `sketch` (low-latency, unordered): Real-time multi-color canvas drawing with automatic full-board snapshot sync on connect, touch support, undo, and PNG export.
  * `files` (16KB chunked pipe with backpressure): Transfer PDFs, code archives, and study notes up to 25MB directly in browser memory without blocking chat or sketch strokes.
* **Live Voice, Video & Screen Share:** Arm **+ Voice**, **+ Video**, or **+ Screen** before connecting—or toggle them mid-session with automatic WebRTC renegotiation.
* **Live Shared Code & Note Pad:** Collaborative scratchpad with `Tab` key indentation, cursor-preserving live sync, one-click copy, and `.txt` export.
* **Built-In Chat Commands:** Type `/help`, `/clear`, `/export` (downloads chat log as JSON), or `/ping` (checks direct P2P latency in milliseconds).
* **True Ephemeral Rooms:** Chat logs live strictly inside `sessionStorage` and vanish the moment you close the browser tab.

## Quick Start

1. Open [Peer Desk](https://itsnubaid07.github.io/PeerDesk/).
2. Click **Create Invite** (optionally arm **+ Voice**, **+ Video**, or **+ Screen** first) and send the auto-copied link to your friend.
3. Have your friend open the link and send their auto-generated reply link back.
4. Paste the reply link into **Join a Desk**—your desks connect automatically.

## Tech Stack

* **Structure:** Semantic HTML5
* **Styling:** Flat typewriter CSS3 (`#005a36` flag green, Warm Paper & Dark Charcoal themes)
* **Engine:** Vanilla ES6+ JavaScript (WebRTC DataChannels, `CompressionStream`, `MediaRecorder`, HTML5 Canvas)

---

*Handcrafted out of personal necessity by Nubaid.*
