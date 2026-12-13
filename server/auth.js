'use strict';

const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { rateLimit } = require('express-rate-limit');
const { getDb, logAudit } = require('./database');

const ADMIN_COOKIE = 'pixel_admin_token';
const TEAM_COOKIE = 'pixel_team_token';
const SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours

function hashToken(rawToken) {
  return crypto.createHash('sha256').update(String(rawToken)).digest('hex');
}

function generateToken() {
  return crypto.randomBytes(32).toString('hex');
}

function parseCookies(cookieHeader) {
  const result = Object.create(null);
  if (!cookieHeader || typeof cookieHeader !== 'string') return result;
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const idx = pair.indexOf('=');
    if (idx === -1) continue;
    const key = pair.slice(0, idx).trim();
    const val = pair.slice(idx + 1).trim();
    try {
      result[key] = decodeURIComponent(val);
    } catch (_) {
      result[key] = val;
    }
  }
  return result;
}

function setSessionCookie(res, name, token, maxAgeMs = SESSION_TTL_MS) {
  res.cookie(name, token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: maxAgeMs,
  });
}

function clearSessionCookie(res, name) {
  res.clearCookie(name, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
  });
}

function authenticateAdmin(username, password) {
  if (!username || !password) return null;
  const db = getDb();
  const cleanUser = String(username).trim().toLowerCase();
  const admin = db
    .prepare('SELECT id, username, password_hash FROM admins WHERE username = ?')
    .get(cleanUser);
  if (!admin) return null;

  const ok = bcrypt.compareSync(String(password), admin.password_hash);
  if (!ok) return null;

  const rawToken = generateToken();
  const tokenHash = hashToken(rawToken);
  const expiresAt = Date.now() + SESSION_TTL_MS;

  db.prepare(
    'INSERT INTO admin_sessions (admin_id, token_hash, expires_at) VALUES (?, ?, ?)'
  ).run(admin.id, tokenHash, expiresAt);

  // Clean up expired sessions opportunistically
  db.prepare('DELETE FROM admin_sessions WHERE expires_at < ?').run(Date.now());

  logAudit(db, { adminId: admin.id, action: 'ADMIN_LOGIN', details: `Admin "${admin.username}" signed in` });
  return {
    admin: { id: admin.id, username: admin.username },
    token: rawToken,
    expiresAt,
  };
}

function verifyAdminToken(rawToken) {
  if (!rawToken || typeof rawToken !== 'string') return null;
  const db = getDb();
  const tokenHash = hashToken(rawToken);
  const row = db
    .prepare(
      `SELECT s.id AS session_id, s.expires_at, a.id AS admin_id, a.username
       FROM admin_sessions s
       JOIN admins a ON a.id = s.admin_id
       WHERE s.token_hash = ?`
    )
    .get(tokenHash);
  if (!row) return null;
  if (Date.now() > row.expires_at) {
    db.prepare('DELETE FROM admin_sessions WHERE id = ?').run(row.session_id);
    return null;
  }
  return { id: row.admin_id, username: row.username, sessionId: row.session_id };
}

function revokeAdminToken(rawToken) {
  if (!rawToken) return;
  const db = getDb();
  const tokenHash = hashToken(rawToken);
  db.prepare('DELETE FROM admin_sessions WHERE token_hash = ?').run(tokenHash);
}

function changeAdminPassword(adminId, currentPassword, newPassword) {
  const db = getDb();
  const admin = db.prepare('SELECT id, username, password_hash FROM admins WHERE id = ?').get(adminId);
  if (!admin) {
    throw Object.assign(new Error('Admin not found'), { status: 404 });
  }
  if (!bcrypt.compareSync(String(currentPassword || ''), admin.password_hash)) {
    throw Object.assign(new Error('Current password is incorrect'), { status: 401 });
  }
  if (typeof newPassword !== 'string' || newPassword.length < 8 || newPassword.length > 128) {
    throw Object.assign(new Error('New password must be between 8 and 128 characters'), { status: 400 });
  }
  const newHash = bcrypt.hashSync(newPassword, 10);
  db.prepare('UPDATE admins SET password_hash = ? WHERE id = ?').run(newHash, adminId);
  logAudit(db, { adminId, action: 'ADMIN_PASSWORD_CHANGED', details: 'Password updated' });
}

function requireAdmin(req, res, next) {
  const token = req.cookies && req.cookies[ADMIN_COOKIE];
  const admin = verifyAdminToken(token);
  if (!admin) {
    return res.status(401).json({ error: 'Admin authentication required' });
  }
  req.admin = admin;
  next();
}

function verifyTeamToken(rawToken) {
  if (!rawToken || typeof rawToken !== 'string') return null;
  const db = getDb();
  const tokenHash = hashToken(rawToken);
  const team = db
    .prepare(
      `SELECT t.id, t.game_id, t.team_name, t.captain_name, t.icon, t.connected, t.joined_at,
              g.game_pin, g.game_name, g.status AS game_status, g.total_questions,
              g.timer_duration, g.points_per_correct, g.current_question, g.answers_revealed
       FROM teams t
       JOIN games g ON g.id = t.game_id
       WHERE t.session_token_hash = ?`
    )
    .get(tokenHash);
  return team || null;
}

function requireTeam(req, res, next) {
  const token = req.cookies && req.cookies[TEAM_COOKIE];
  const team = verifyTeamToken(token);
  if (!team) {
    return res.status(401).json({ error: 'Valid team session required' });
  }
  req.team = team;
  next();
}

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 25,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many login attempts. Please wait a few minutes and try again.' },
});

const joinLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many join requests from this device. Please slow down.' },
});

module.exports = {
  ADMIN_COOKIE,
  TEAM_COOKIE,
  hashToken,
  generateToken,
  parseCookies,
  setSessionCookie,
  clearSessionCookie,
  authenticateAdmin,
  verifyAdminToken,
  revokeAdminToken,
  changeAdminPassword,
  requireAdmin,
  verifyTeamToken,
  requireTeam,
  loginLimiter,
  joinLimiter,
};
