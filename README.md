# PIXEL CHALLENGE — Guess It. Prove It. Win It.

**PIXEL CHALLENGE** (Project: `Movie_Mania`) is a complete, offline-ready, real-time LAN-based multiplayer image guessing quiz platform built for college events. One host laptop runs the Node.js server while participating teams join from mobile phones or laptops over the same local Wi-Fi network using a 6-digit Game PIN or QR code.

---

## Key Features

- **Zero Internet Required**: Runs 100% locally with bundled frontend assets, local SVG team icons, and persistent SQLite (`node:sqlite`) storage.
- **Admin Console**:
  - Secure bcrypt-hashed login with HTTP-only session cookies and rate limiting.
  - Create & configure games (default 20 questions, 30s per question, 5 points per correct answer, max 100 points, configurable max teams).
  - Automatic unique 6-digit Game PIN + LAN IP detection + QR code generation + copyable join URL.
  - Full 20-question manager: upload 1–4 images per question (JPG/JPEG/PNG/WEBP) with magic-byte MIME validation, individual previews, replacement/deletion, alternative accepted answers, optional hints, reordering, and lock-on-start.
  - Live Control panel: start/pause/resume timer, lock question early, advance questions, monitor real-time team connection & submission status, view submitted answers, and apply audited score overrides.
  - Final Answer Reveal & Leaderboard: top-3 podium, shared tie rankings, question-wise review, CSV export, and print-friendly results.
- **Player Experience (Mobile-First)**:
  - Join via 6-digit PIN or scanning the QR code.
  - Team Customization: Team Name (unique case-insensitively per game), Captain Name, and **42 local vector team icons** across Animals, Birds, and Other categories with live identity preview.
  - Synchronized server-controlled countdown timer (clock-skew compensated).
  - Single submission per question, automatic confirmation, strict secrecy (no premature answers or rankings before reveal), and seamless page-refresh/disconnect recovery.
- **Server Restart Recovery**: Persisted runtime state (`game_runtime_state`, `timer_history`, `submissions`, `teams`) recovers active games safely across server restarts.

---

## Requirements

- **Windows 10 / 11** (or macOS / Linux)
- **Node.js v22.5+ or v24+** (uses built-in `node:sqlite`)
- **Local Wi-Fi network or Mobile Hotspot** (no internet needed once dependencies are installed)

---

## Quick Start (Windows)

### Option 1: Double-click `start.bat`
1. Ensure Node.js (`v24+`) is installed.
2. Double-click `start.bat` in `d:\Movie_Mania`.
3. On first launch, it installs dependencies, copies `.env.example` to `.env`, and starts the server.

### Option 2: Terminal (`PowerShell` or `cmd`)
```powershell
npm install
npm start
```

When the server starts, it prints both URLs:
- **Admin Console**: `http://localhost:3000/admin/login.html`
- **Player LAN URL**: `http://<YOUR_LAN_IP>:3000` (e.g. `http://192.168.1.42:3000`)

---

## Default Admin Credentials

If no admin account exists in `database/game.db`, the server automatically seeds one on first boot using `.env` (or built-in defaults):

- **Username**: `admin`
- **Password**: `admin@sit`

> **Important:** Change the default password immediately after logging in via **Admin → Settings → Change Admin Password**, or set `ADMIN_USERNAME` and `ADMIN_PASSWORD` in `.env` before the first run.

---

## LAN Deployment & Windows Firewall Guide

1. **Same Wi-Fi Network**: Connect the host laptop and all team phones to the same Wi-Fi network.
2. **Allow Node.js Through Windows Firewall**:
   - On first run, Windows Defender Firewall may prompt to allow `Node.js JavaScript Runtime` on **Private** and/or **Public** networks. Allow access on the network profile your Wi-Fi uses.
   - Or add an inbound firewall rule manually in an elevated PowerShell:
     ```powershell
     New-NetFirewallRule -DisplayName "PIXEL CHALLENGE Port 3000" -Direction Inbound -Protocol TCP -LocalPort 3000 -Action Allow
     ```
3. **College Wi-Fi Client Isolation Warning**:
   - Many campus/college Wi-Fi networks enable **AP/Client Isolation**, which blocks phones from reaching a laptop on the same Wi-Fi.
   - **Recommended Event Setup**: Turn on **Windows Mobile Hotspot** on the host laptop (or use a dedicated portable Wi-Fi router without client isolation) and connect team devices to it.

---

## Running Automated Tests

```powershell
npm test
```

The test suite verifies answer normalization, automatic/override scoring, shared tie ranking, server-authoritative timers, pause/resume/deadline locking, restart recovery, bcrypt auth, magic-byte upload validation, premature answer secrecy, and a full **20-question, 12-team real-time Socket.IO end-to-end simulation**.

---

## Project Structure

```
d:\Movie_Mania\
├── public/
│   ├── index.html                  # Landing page
│   ├── admin/                      # Admin login, dashboard, create-game, questions, teams, live-control, results, settings
│   ├── player/                     # Player join, register-team, lobby, game
│   ├── results/                    # Public final podium & leaderboard (locked until revealed)
│   ├── css/                        # Dark esports design system (design-system.css, admin.css, player.css)
│   ├── js/                         # Vanilla JS modules + 42 local SVG icons (icons.js)
│   └── assets/                     # Local logo.svg
├── server/
│   ├── config.js                   # Env, defaults, LAN IPv4 detection
│   ├── database.js                 # SQLite schema, transactions, audit logs
│   ├── auth.js                     # Bcrypt admin auth, HTTP-only cookies, rate limiters
│   ├── uploads.js                  # Multer + magic-byte validation + path traversal guard
│   ├── scoring.js                  # Normalization, evaluation, overrides, leaderboard
│   ├── timer.js                    # Server-authoritative timer & pause/resume history
│   ├── game.js                     # Game lifecycle, PIN/QR generation, question & team management
│   ├── recovery.js                 # Startup game/timer recovery
│   ├── socket.js                   # Authenticated Socket.IO rooms & real-time events
│   └── routes/                     # REST endpoints (admin.js, player.js)
├── uploads/questions/              # Uploaded question images
├── database/game.db                # Persistent SQLite database
├── tests/                          # Automated unit, security & 12-team E2E tests
├── .env.example
├── package.json
├── server.js
└── start.bat
```

---

## Known Limitations

- **Single-process SQLite & in-memory timers**: Designed for one host laptop running a single Node.js process (`npm start`), easily supporting 30+ concurrent LAN teams. Horizontal multi-process clustering is not used.
- **Browser Cookie Sessions**: A single browser profile shares one team cookie across tabs. When testing multiple teams from the same laptop, use separate browser profiles/incognito windows or different browsers.
- **Campus Wi-Fi Isolation**: If the venue Wi-Fi enforces client isolation, use a dedicated Wi-Fi router or Windows Mobile Hotspot.
