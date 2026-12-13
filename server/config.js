'use strict';

const os = require('os');
const path = require('path');
const crypto = require('crypto');
const fs = require('fs');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });

const ROOT_DIR = path.join(__dirname, '..');
const DB_DIR = path.join(ROOT_DIR, 'database');
const DB_PATH = process.env.DB_PATH || path.join(DB_DIR, 'game.db');
const UPLOADS_DIR = path.join(ROOT_DIR, 'uploads', 'questions');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');

// Ensure required directories exist
fs.mkdirSync(DB_DIR, { recursive: true });
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const PORT = parseInt(process.env.PORT, 10) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const MAX_IMAGE_SIZE_BYTES = (parseInt(process.env.MAX_IMAGE_SIZE_MB, 10) || 8) * 1024 * 1024;

// Use env SESSION_SECRET or ephemeral strong secret (sessions are stored in SQLite, secret signs/salts if needed)
const SESSION_SECRET = process.env.SESSION_SECRET && process.env.SESSION_SECRET !== 'change-this-to-a-long-random-secret-key'
  ? process.env.SESSION_SECRET
  : crypto.randomBytes(32).toString('hex');

const DEFAULT_ADMIN_USERNAME = process.env.ADMIN_USERNAME || 'admin';
const DEFAULT_ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin@sit';

const GAME_DEFAULTS = Object.freeze({
  GAME_NAME: 'PIXEL CHALLENGE',
  TOTAL_QUESTIONS: 20,
  TIMER_DURATION: 30,
  POINTS_PER_CORRECT: 5,
  MAX_TEAMS: 50,
});

/**
 * Detect non-internal IPv4 addresses on this machine for LAN QR & URL display.
 * Prioritizes common private Wi-Fi/LAN subnets (192.168.x.x, 10.x.x.x, 172.16-31.x.x).
 */
function getLanAddresses() {
  const interfaces = os.networkInterfaces();
  const candidates = [];

  for (const [name, addrs] of Object.entries(interfaces)) {
    if (!addrs) continue;
    const lowerName = name.toLowerCase();
    // Deprioritize virtual adapters (vEthernet, VMware, VirtualBox, WSL)
    const isVirtual = /vethernet|virtual|vmware|vbox|wsl|hyper-v|loopback|tailscale|zerotier/.test(lowerName);

    for (const addr of addrs) {
      if (addr.family === 'IPv4' && !addr.internal) {
        const ip = addr.address;
        const isPrivate =
          ip.startsWith('192.168.') ||
          ip.startsWith('10.') ||
          /^172\.(1[6-9]|2\d|3[01])\./.test(ip);
        const isWifi = /wi-fi|wifi|wlan|wireless/.test(lowerName);
        let score = 0;
        if (!isVirtual) score += 100;
        if (isPrivate) score += 50;
        if (isWifi) score += 30;
        if (ip.startsWith('192.168.')) score += 20;
        candidates.push({ interface: name, address: ip, isVirtual, score });
      }
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates;
}

function getPrimaryLanIp() {
  const addrs = getLanAddresses();
  return addrs.length > 0 ? addrs[0].address : '127.0.0.1';
}

module.exports = {
  ROOT_DIR,
  DB_DIR,
  DB_PATH,
  UPLOADS_DIR,
  PUBLIC_DIR,
  PORT,
  HOST,
  MAX_IMAGE_SIZE_BYTES,
  SESSION_SECRET,
  DEFAULT_ADMIN_USERNAME,
  DEFAULT_ADMIN_PASSWORD,
  GAME_DEFAULTS,
  getLanAddresses,
  getPrimaryLanIp,
};
