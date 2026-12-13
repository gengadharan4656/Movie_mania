'use strict';

const express = require('express');
const { getDb, logAudit } = require('../database');
const { getLanAddresses, getPrimaryLanIp, PORT } = require('../config');
const {
  ADMIN_COOKIE,
  setSessionCookie,
  clearSessionCookie,
  authenticateAdmin,
  verifyAdminToken,
  revokeAdminToken,
  changeAdminPassword,
  requireAdmin,
  loginLimiter,
} = require('../auth');
const {
  uploadMiddleware,
  uploadQuestionImagesMiddleware,
  saveValidatedQuestionImage,
  deleteQuestionImage,
} = require('../uploads');
const gameService = require('../game');
const scoring = require('../scoring');
const timer = require('../timer');

function createAdminRouter(socketManager) {
  const router = express.Router();

  // Auth routes
  router.post('/login', loginLimiter, (req, res) => {
    const { username, password } = req.body || {};
    const session = authenticateAdmin(username, password);
    if (!session) {
      return res.status(401).json({ error: 'Invalid username or password' });
    }
    setSessionCookie(res, ADMIN_COOKIE, session.token);
    res.json({ admin: session.admin });
  });

  router.post('/logout', (req, res) => {
    const token = req.cookies && req.cookies[ADMIN_COOKIE];
    if (token) {
      const admin = verifyAdminToken(token);
      if (admin) {
        logAudit(getDb(), { adminId: admin.id, action: 'ADMIN_LOGOUT', details: `Admin "${admin.username}" signed out` });
      }
      revokeAdminToken(token);
    }
    clearSessionCookie(res, ADMIN_COOKIE);
    res.json({ ok: true });
  });

  router.get('/me', (req, res) => {
    const token = req.cookies && req.cookies[ADMIN_COOKIE];
    const admin = verifyAdminToken(token);
    if (!admin) {
      return res.status(401).json({ authenticated: false });
    }
    res.json({ authenticated: true, admin: { id: admin.id, username: admin.username } });
  });

  // Protected routes below
  router.use(requireAdmin);

  router.post('/change-password', (req, res, next) => {
    try {
      const { currentPassword, newPassword } = req.body || {};
      changeAdminPassword(req.admin.id, currentPassword, newPassword);
      res.json({ ok: true, message: 'Password updated successfully' });
    } catch (err) {
      next(err);
    }
  });

  router.get('/network-info', (_req, res) => {
    const addresses = getLanAddresses();
    const primaryIp = getPrimaryLanIp();
    res.json({
      port: PORT,
      primaryIp,
      primaryBaseUrl: `http://${primaryIp}:${PORT}`,
      addresses,
    });
  });

  // Games CRUD & QR
  router.get('/games', (_req, res) => {
    res.json({ games: gameService.listGames() });
  });

  router.post('/games', async (req, res, next) => {
    try {
      const { gameName, totalQuestions, timerDuration, pointsPerCorrect, maxTeams } = req.body || {};
      const game = gameService.createGame({
        gameName,
        totalQuestions,
        timerDuration,
        pointsPerCorrect,
        maxTeams,
        adminId: req.admin.id,
      });
      const qr = await gameService.generateJoinQr(game.game_pin);
      res.status(201).json({ game, ...qr });
    } catch (err) {
      next(err);
    }
  });

  router.get('/games/:gameId', async (req, res, next) => {
    try {
      const gameId = parseInt(req.params.gameId, 10);
      const game = gameService.getGameById(gameId);
      if (!game) return res.status(404).json({ error: 'Game not found' });

      const readiness = gameService.getGameReadiness(gameId);
      const snapshot = gameService.getLiveControlSnapshot(gameId);
      const leaderboard = scoring.computeLeaderboard(gameId);
      const hostHeader = req.get('host');
      const lanBase = `http://${getPrimaryLanIp()}:${PORT}`;
      const qr = await gameService.generateJoinQr(game.game_pin, lanBase);

      res.json({
        game,
        readiness,
        snapshot,
        leaderboard,
        lanIp: getPrimaryLanIp(),
        localUrl: hostHeader ? `${req.protocol}://${hostHeader}` : lanBase,
        ...qr,
      });
    } catch (err) {
      next(err);
    }
  });

  // Questions management
  router.get('/games/:gameId/questions', (req, res, next) => {
    try {
      const gameId = parseInt(req.params.gameId, 10);
      const game = gameService.getGameById(gameId);
      if (!game) return res.status(404).json({ error: 'Game not found' });
      const questions = gameService.listQuestionsForAdmin(gameId);
      const readiness = gameService.getGameReadiness(gameId);
      res.json({ game, questions, readiness });
    } catch (err) {
      next(err);
    }
  });

  function extractSlotUploads(req) {
    const filesObj = req.files || {};
    const newlySavedPaths = [];
    const slotFiles = {};
    let imagePaths = null;

    try {
      // Slot fields image1..image4
      for (let s = 1; s <= 4; s++) {
        const arr = filesObj[`image${s}`];
        if (arr && arr[0]) {
          const p = saveValidatedQuestionImage(arr[0]);
          newlySavedPaths.push(p);
          slotFiles[s] = p;
        }
      }

      // Support multi-file `images` field (up to 4) or single `image` field
      if (Array.isArray(filesObj.images) && filesObj.images.length > 0) {
        if (filesObj.images.length > 4) {
          throw Object.assign(new Error('Maximum 4 images allowed per question.'), { status: 400 });
        }
        imagePaths = [];
        for (const f of filesObj.images) {
          const p = saveValidatedQuestionImage(f);
          newlySavedPaths.push(p);
          imagePaths.push(p);
        }
      } else if (Array.isArray(filesObj.image) && filesObj.image[0]) {
        const p = saveValidatedQuestionImage(filesObj.image[0]);
        newlySavedPaths.push(p);
        if (!slotFiles[1]) slotFiles[1] = p;
        imagePaths = [p];
      }

      const slotStates = {};
      for (let s = 1; s <= 4; s++) {
        const rawState = req.body && req.body[`slotState${s}`];
        if (rawState) slotStates[s] = String(rawState);
      }

      const hasSlotFields =
        Object.keys(slotFiles).length > 0 || Object.keys(slotStates).length > 0;

      return {
        newlySavedPaths,
        slotFiles: hasSlotFields ? slotFiles : null,
        slotStates: hasSlotFields ? slotStates : null,
        imagePaths,
      };
    } catch (err) {
      for (const p of newlySavedPaths) deleteQuestionImage(p);
      throw err;
    }
  }

  router.post('/games/:gameId/questions', uploadQuestionImagesMiddleware, (req, res, next) => {
    let newlySaved = [];
    try {
      const gameId = parseInt(req.params.gameId, 10);
      const extracted = extractSlotUploads(req);
      newlySaved = extracted.newlySavedPaths;

      const saved = gameService.saveQuestion({
        gameId,
        questionId: null,
        questionNumber: req.body.questionNumber,
        imagePaths: extracted.imagePaths,
        slotFiles: extracted.slotFiles,
        slotStates: extracted.slotStates,
        correctAnswer: req.body.correctAnswer,
        alternatives: req.body.alternatives,
        hint: req.body.hint,
        adminId: req.admin.id,
      });
      res.status(201).json({ question: saved, readiness: gameService.getGameReadiness(gameId) });
    } catch (err) {
      for (const p of newlySaved) deleteQuestionImage(p);
      next(err);
    }
  });

  router.put('/games/:gameId/questions/:questionId', uploadQuestionImagesMiddleware, (req, res, next) => {
    let newlySaved = [];
    try {
      const gameId = parseInt(req.params.gameId, 10);
      const questionId = parseInt(req.params.questionId, 10);
      const extracted = extractSlotUploads(req);
      newlySaved = extracted.newlySavedPaths;

      const saved = gameService.saveQuestion({
        gameId,
        questionId,
        questionNumber: req.body.questionNumber,
        imagePaths: extracted.imagePaths,
        slotFiles: extracted.slotFiles,
        slotStates: extracted.slotStates,
        correctAnswer: req.body.correctAnswer,
        alternatives: req.body.alternatives,
        hint: req.body.hint,
        adminId: req.admin.id,
      });
      res.json({ question: saved, readiness: gameService.getGameReadiness(gameId) });
    } catch (err) {
      for (const p of newlySaved) deleteQuestionImage(p);
      next(err);
    }
  });

  router.put('/games/:gameId/questions/:questionId/images/:order', uploadMiddleware.single('image'), (req, res, next) => {
    let newPath = null;
    try {
      const gameId = parseInt(req.params.gameId, 10);
      const questionId = parseInt(req.params.questionId, 10);
      const order = parseInt(req.params.order, 10);
      if (!req.file) {
        return res.status(400).json({ error: 'Image file is required' });
      }
      newPath = saveValidatedQuestionImage(req.file);
      const question = gameService.replaceQuestionImageAtOrder(gameId, questionId, order, newPath, req.admin.id);
      res.json({ question, readiness: gameService.getGameReadiness(gameId) });
    } catch (err) {
      if (newPath) deleteQuestionImage(newPath);
      next(err);
    }
  });

  router.delete('/games/:gameId/questions/:questionId/images/:imageId', (req, res, next) => {
    try {
      const gameId = parseInt(req.params.gameId, 10);
      const questionId = parseInt(req.params.questionId, 10);
      const imageId = parseInt(req.params.imageId, 10);
      const question = gameService.deleteQuestionImageById(gameId, questionId, imageId, req.admin.id);
      res.json({ question, readiness: gameService.getGameReadiness(gameId) });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/games/:gameId/questions/:questionId', (req, res, next) => {
    try {
      const gameId = parseInt(req.params.gameId, 10);
      const questionId = parseInt(req.params.questionId, 10);
      gameService.deleteQuestion(gameId, questionId, req.admin.id);
      res.json({ ok: true, readiness: gameService.getGameReadiness(gameId) });
    } catch (err) {
      next(err);
    }
  });

  router.post('/games/:gameId/questions/reorder', (req, res, next) => {
    try {
      const gameId = parseInt(req.params.gameId, 10);
      const questions = gameService.reorderQuestions(gameId, req.body && req.body.orderedIds, req.admin.id);
      res.json({ questions, readiness: gameService.getGameReadiness(gameId) });
    } catch (err) {
      next(err);
    }
  });

  // Teams & Registration controls
  router.get('/games/:gameId/teams', (req, res, next) => {
    try {
      const gameId = parseInt(req.params.gameId, 10);
      const game = gameService.getGameById(gameId);
      if (!game) return res.status(404).json({ error: 'Game not found' });
      const teams = gameService.listTeamsForGame(gameId);
      res.json({ game, teams });
    } catch (err) {
      next(err);
    }
  });

  router.delete('/games/:gameId/teams/:teamId', (req, res, next) => {
    try {
      const gameId = parseInt(req.params.gameId, 10);
      const teamId = parseInt(req.params.teamId, 10);
      gameService.removeTeam(gameId, teamId, req.admin.id);
      socketManager.notifyTeamRemoved(gameId, teamId);
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.post('/games/:gameId/registration', (req, res, next) => {
    try {
      const gameId = parseInt(req.params.gameId, 10);
      const open = Boolean(req.body && req.body.open);
      const game = gameService.setRegistrationOpen(gameId, open, req.admin.id);
      socketManager.emitAdminSnapshot(gameId);
      res.json({ game });
    } catch (err) {
      next(err);
    }
  });

  // Live Game Control
  router.post('/games/:gameId/start', (req, res, next) => {
    try {
      const gameId = parseInt(req.params.gameId, 10);
      const payload = gameService.startGame(gameId, req.admin.id, socketManager.buildTimerCallbacks(gameId));
      socketManager.notifyGameStarted(gameId, payload);
      res.json(payload);
    } catch (err) {
      next(err);
    }
  });

  router.post('/games/:gameId/next-question', (req, res, next) => {
    try {
      const gameId = parseInt(req.params.gameId, 10);
      const payload = gameService.startNextQuestion(gameId, req.admin.id, socketManager.buildTimerCallbacks(gameId));
      socketManager.notifyQuestionStarted(gameId, payload);
      res.json(payload);
    } catch (err) {
      next(err);
    }
  });

  router.post('/games/:gameId/pause', (req, res, next) => {
    try {
      const gameId = parseInt(req.params.gameId, 10);
      const snap = timer.pauseQuestionTimer(gameId);
      logAudit(getDb(), { adminId: req.admin.id, gameId, action: 'GAME_PAUSED', details: `Paused Q${snap.questionNumber}` });
      socketManager.notifyGamePaused(gameId, snap);
      res.json({ timer: snap });
    } catch (err) {
      next(err);
    }
  });

  router.post('/games/:gameId/resume', (req, res, next) => {
    try {
      const gameId = parseInt(req.params.gameId, 10);
      const snap = timer.resumeQuestionTimer(gameId, socketManager.buildTimerCallbacks(gameId));
      logAudit(getDb(), { adminId: req.admin.id, gameId, action: 'GAME_RESUMED', details: `Resumed Q${snap.questionNumber}` });
      socketManager.notifyGameResumed(gameId, snap);
      res.json({ timer: snap });
    } catch (err) {
      next(err);
    }
  });

  router.post('/games/:gameId/lock-question', (req, res, next) => {
    try {
      const gameId = parseInt(req.params.gameId, 10);
      const snap = timer.lockQuestionTimer(gameId, 'admin_lock');
      logAudit(getDb(), { adminId: req.admin.id, gameId, action: 'QUESTION_LOCKED', details: `Locked Q${snap.questionNumber} early` });
      socketManager.notifyQuestionLocked(gameId, snap, 'admin');
      res.json({ timer: snap });
    } catch (err) {
      next(err);
    }
  });

  router.post('/games/:gameId/complete', (req, res, next) => {
    try {
      const gameId = parseInt(req.params.gameId, 10);
      const game = gameService.completeGame(gameId, req.admin.id);
      socketManager.notifyGameCompleted(gameId, game);
      res.json({ game });
    } catch (err) {
      next(err);
    }
  });

  // Scoring, Overrides, Reveal & Export
  router.post('/games/:gameId/override', (req, res, next) => {
    try {
      const gameId = parseInt(req.params.gameId, 10);
      const { teamId, questionId, newResult, reason } = req.body || {};
      const sub = scoring.overrideSubmissionScore({
        teamId: parseInt(teamId, 10),
        questionId: parseInt(questionId, 10),
        newResult,
        reason,
        adminId: req.admin.id,
      });
      const leaderboard = scoring.computeLeaderboard(gameId);
      socketManager.emitAdminSnapshot(gameId);
      res.json({ submission: sub, leaderboard });
    } catch (err) {
      next(err);
    }
  });

  router.post('/games/:gameId/recalculate', (req, res, next) => {
    try {
      const gameId = parseInt(req.params.gameId, 10);
      const leaderboard = scoring.recalculateGameScores(gameId, req.admin.id);
      socketManager.emitAdminSnapshot(gameId);
      res.json({ leaderboard });
    } catch (err) {
      next(err);
    }
  });

  router.post('/games/:gameId/reveal', (req, res, next) => {
    try {
      const gameId = parseInt(req.params.gameId, 10);
      const game = gameService.revealAnswers(gameId, req.admin.id);
      socketManager.notifyResultsRevealed(gameId, game);
      res.json({ game, leaderboard: scoring.computeLeaderboard(gameId) });
    } catch (err) {
      next(err);
    }
  });

  router.get('/games/:gameId/results', (req, res, next) => {
    try {
      const gameId = parseInt(req.params.gameId, 10);
      const game = gameService.getGameById(gameId);
      if (!game) return res.status(404).json({ error: 'Game not found' });
      const leaderboard = scoring.computeLeaderboard(gameId);
      const reviewRows = gameService.getAllSubmissionsForReview(gameId);
      const questions = gameService.listQuestionsForAdmin(gameId);
      res.json({ game, leaderboard, reviewRows, questions });
    } catch (err) {
      next(err);
    }
  });

  router.get('/games/:gameId/export.csv', (req, res, next) => {
    try {
      const gameId = parseInt(req.params.gameId, 10);
      const game = gameService.getGameById(gameId);
      if (!game) return res.status(404).json({ error: 'Game not found' });
      const csv = gameService.buildResultsCsv(gameId);
      const safeName = `pixel-challenge-${game.game_pin}.csv`;
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${safeName}"`);
      res.send(csv);
    } catch (err) {
      next(err);
    }
  });

  router.post('/games/:gameId/restart', (req, res, next) => {
    try {
      const gameId = parseInt(req.params.gameId, 10);
      const clearTeams = Boolean(req.body && req.body.clearTeams);
      const game = gameService.restartGame(gameId, req.admin.id, { clearTeams });
      socketManager.emitAdminSnapshot(gameId);
      res.json({ game });
    } catch (err) {
      next(err);
    }
  });

  router.get('/audit-logs', (req, res) => {
    const db = getDb();
    const gameId = req.query.gameId ? parseInt(req.query.gameId, 10) : null;
    const logs = gameId
      ? db.prepare('SELECT * FROM audit_logs WHERE game_id = ? ORDER BY id DESC LIMIT 150').all(gameId)
      : db.prepare('SELECT * FROM audit_logs ORDER BY id DESC LIMIT 150').all();
    res.json({ logs });
  });

  return router;
}

module.exports = {
  createAdminRouter,
};
