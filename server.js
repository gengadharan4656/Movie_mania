'use strict';

const http = require('http');
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const { Server } = require('socket.io');

const { PORT, HOST, PUBLIC_DIR, UPLOADS_DIR, DB_PATH, getPrimaryLanIp, getLanAddresses } = require('./server/config');
const { initDatabase, closeDb } = require('./server/database');
const { createSocketManager } = require('./server/socket');
const { createAdminRouter } = require('./server/routes/admin');
const { createPlayerRouter } = require('./server/routes/player');
const { recoverServerState } = require('./server/recovery');
const timer = require('./server/timer');

function createApp(options = {}) {
  const dbPath = options.dbPath || DB_PATH;
  initDatabase(dbPath);

  const app = express();
  const server = http.createServer(app);
  const io = new Server(server, {
    cors: false,
  });

  // Security headers tuned for local HTTP LAN usage (no HTTPS upgrade forcing on LAN IP!)
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", "'unsafe-inline'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'blob:'],
          connectSrc: ["'self'", 'ws:', 'wss:'],
          upgradeInsecureRequests: null,
        },
      },
      crossOriginOpenerPolicy: false,
      originAgentCluster: false,
    })
  );

  app.use(cookieParser());
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));

  // Static assets & uploaded images
  app.use('/uploads/questions', express.static(UPLOADS_DIR, { fallthrough: false }));
  app.use(express.static(PUBLIC_DIR));

  // Friendly route shortcuts
  app.get('/admin', (_req, res) => res.redirect('/admin/dashboard.html'));
  app.get('/join', (req, res) => {
    const qs = req.query.pin ? `?pin=${encodeURIComponent(req.query.pin)}` : '';
    res.redirect('/player/join.html' + qs);
  });

  const socketManager = createSocketManager(io);

  // Recover active game / timer state from SQLite on startup
  const recovered = recoverServerState((gameId) => socketManager.buildTimerCallbacks(gameId));

  app.use('/api/admin', createAdminRouter(socketManager));
  app.use('/api/player', createPlayerRouter(socketManager));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'PIXEL CHALLENGE' });
  });

  // Centralized error handler (never leaks internal paths or stack traces)
  app.use((err, _req, res, _next) => {
    if (err && err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ error: 'Image file exceeds the maximum allowed size limit (8 MB).' });
    }
    if (err && (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE')) {
      return res.status(400).json({ error: 'Maximum 4 images allowed per question.' });
    }
    const status = err && err.status ? err.status : 500;
    const message = status < 500 ? err.message : 'Internal server error';
    if (status >= 500 && process.env.NODE_ENV !== 'test') {
      console.error('[Server Error]', err);
    }
    res.status(status).json({ error: message });
  });

  return { app, server, io, socketManager, recovered };
}

if (require.main === module) {
  const { server, recovered } = createApp();
  server.listen(PORT, HOST, () => {
    const lanIp = getPrimaryLanIp();
    const allAddrs = getLanAddresses();
    console.log('==========================================================');
    console.log('  PIXEL CHALLENGE — Guess It. Prove It. Win It.');
    console.log('==========================================================');
    console.log(`  Admin Console : http://localhost:${PORT}/admin/login.html`);
    console.log(`  Player LAN URL: http://${lanIp}:${PORT}`);
    if (allAddrs.length > 1) {
      console.log('  Other LAN IPs :');
      allAddrs.slice(1, 4).forEach((a) => {
        console.log(`    - http://${a.address}:${PORT} (${a.interface})`);
      });
    }
    if (recovered.length > 0) {
      console.log('  Recovered State:', JSON.stringify(recovered));
    }
    console.log('==========================================================');
  });

  const shutdown = () => {
    timer.clearAllTimers();
    server.close(() => {
      closeDb();
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

module.exports = {
  createApp,
};
