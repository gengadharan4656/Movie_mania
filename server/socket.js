'use strict';

const { getDb } = require('./database');
const {
  ADMIN_COOKIE,
  TEAM_COOKIE,
  parseCookies,
  verifyAdminToken,
  verifyTeamToken,
} = require('./auth');
const gameService = require('./game');
const timer = require('./timer');

function createSocketManager(io) {
  const pendingDisconnectTimers = new Set();

  if (io && io.httpServer) {
    io.httpServer.once('close', () => {
      for (const t of pendingDisconnectTimers) {
        clearTimeout(t);
      }
      pendingDisconnectTimers.clear();
    });
  }

  function countConnectedTeamSockets(teamId) {
    let count = 0;
    for (const s of io.sockets.sockets.values()) {
      if (s.role === 'team' && s.team && s.team.id === teamId) {
        count += 1;
      }
    }
    return count;
  }

  function buildTimerCallbacks(gameId) {
    return {
      onTick: (snap) => {
        io.to(`game:${gameId}`).emit('question:timer', snap);
        io.to(`admin:game:${gameId}`).emit('question:timer', snap);
      },
      onExpire: (expiredGameId) => {
        const snap = timer.getTimerSnapshot(expiredGameId);
        io.to(`game:${expiredGameId}`).emit('question:locked', {
          gameId: expiredGameId,
          questionNumber: snap ? snap.questionNumber : 0,
          reason: 'timeout',
          timer: snap,
        });
        io.to(`game:${expiredGameId}`).emit('question:completed', {
          gameId: expiredGameId,
          questionNumber: snap ? snap.questionNumber : 0,
          timer: snap,
        });
        emitAdminSnapshot(expiredGameId);
      },
    };
  }

  function emitAdminSnapshot(gameId) {
    const snapshot = gameService.getLiveControlSnapshot(gameId);
    if (snapshot) {
      io.to(`admin:game:${gameId}`).emit('admin:state', snapshot);
    }
  }

  function emitLobbyCount(gameId) {
    const teams = gameService.listTeamsForGame(gameId);
    io.to(`game:${gameId}`).emit('lobby:updated', {
      gameId,
      teamCount: teams.length,
    });
  }

  function notifyTeamJoined(gameId, team) {
    emitLobbyCount(gameId);
    io.to(`admin:game:${gameId}`).emit('team:joined', { gameId, team });
    emitAdminSnapshot(gameId);
  }

  function notifyTeamRemoved(gameId, teamId) {
    for (const s of io.sockets.sockets.values()) {
      if (s.role === 'team' && s.team && s.team.id === teamId) {
        s.emit('team:removed', { message: 'Your team was removed by the administrator.' });
        s.disconnect(true);
      }
    }
    emitLobbyCount(gameId);
    emitAdminSnapshot(gameId);
  }

  function notifyGameStarted(gameId, payload) {
    io.to(`game:${gameId}`).emit('game:started', {
      gameId,
      totalQuestions: payload.game.total_questions,
      currentQuestion: payload.game.current_question,
      question: payload.question,
      timer: payload.timer,
    });
    io.to(`game:${gameId}`).emit('question:started', {
      gameId,
      totalQuestions: payload.game.total_questions,
      question: payload.question,
      timer: payload.timer,
    });
    emitAdminSnapshot(gameId);
  }

  function notifyQuestionStarted(gameId, payload) {
    io.to(`game:${gameId}`).emit('question:started', {
      gameId,
      totalQuestions: payload.game.total_questions,
      question: payload.question,
      timer: payload.timer,
    });
    emitAdminSnapshot(gameId);
  }

  function notifyGamePaused(gameId, snap) {
    io.to(`game:${gameId}`).emit('game:paused', { gameId, timer: snap });
    emitAdminSnapshot(gameId);
  }

  function notifyGameResumed(gameId, snap) {
    io.to(`game:${gameId}`).emit('game:resumed', { gameId, timer: snap });
    emitAdminSnapshot(gameId);
  }

  function notifyQuestionLocked(gameId, snap, reason = 'admin') {
    io.to(`game:${gameId}`).emit('question:locked', {
      gameId,
      questionNumber: snap ? snap.questionNumber : 0,
      reason,
      timer: snap,
    });
    io.to(`game:${gameId}`).emit('question:completed', {
      gameId,
      questionNumber: snap ? snap.questionNumber : 0,
      timer: snap,
    });
    emitAdminSnapshot(gameId);
  }

  function notifyGameCompleted(gameId, game) {
    io.to(`game:${gameId}`).emit('game:completed', {
      gameId,
      gamePin: game.game_pin,
      answersRevealed: Boolean(game.answers_revealed),
    });
    emitAdminSnapshot(gameId);
  }

  function notifyResultsRevealed(gameId, game) {
    const publicResults = gameService.getPublicResultsByPin(game.game_pin);
    io.to(`game:${gameId}`).emit('results:revealed', publicResults);
    io.to(`public:${game.game_pin}`).emit('results:revealed', publicResults);
    io.to(`public:${game.game_pin}`).emit('leaderboard:updated', publicResults.leaderboard);
    emitAdminSnapshot(gameId);
  }

  // Socket Authentication Middleware
  io.use((socket, next) => {
    const cookies = parseCookies(socket.handshake.headers && socket.handshake.headers.cookie);
    const adminToken = cookies[ADMIN_COOKIE];
    const teamToken = cookies[TEAM_COOKIE];

    const queryRole = socket.handshake.auth && socket.handshake.auth.role;

    if (queryRole === 'admin' && adminToken) {
      const admin = verifyAdminToken(adminToken);
      if (!admin) return next(new Error('Unauthorized admin socket'));
      socket.role = 'admin';
      socket.admin = admin;
      return next();
    }

    if (queryRole === 'team' && teamToken) {
      const team = verifyTeamToken(teamToken);
      if (!team) return next(new Error('Unauthorized team socket'));
      socket.role = 'team';
      socket.team = team;
      return next();
    }

    // Auto-detect when role wasn't explicitly pinned
    if (!queryRole) {
      if (adminToken) {
        const admin = verifyAdminToken(adminToken);
        if (admin) {
          socket.role = 'admin';
          socket.admin = admin;
          return next();
        }
      }
      if (teamToken) {
        const team = verifyTeamToken(teamToken);
        if (team) {
          socket.role = 'team';
          socket.team = team;
          return next();
        }
      }
    }

    // Read-only viewer (for public leaderboard waiting to reveal)
    socket.role = 'viewer';
    next();
  });

  io.on('connection', (socket) => {
    const db = getDb();

    if (socket.role === 'admin') {
      socket.on('admin:watch', ({ gameId } = {}) => {
        const gid = parseInt(gameId, 10);
        if (!gid) return;
        // Leave old admin:game:* rooms
        for (const r of socket.rooms) {
          if (r.startsWith('admin:game:')) socket.leave(r);
        }
        socket.join(`admin:game:${gid}`);
        const snap = gameService.getLiveControlSnapshot(gid);
        if (snap) {
          socket.emit('admin:state', snap);
        }
      });
      return;
    }

    if (socket.role === 'team') {
      const team = socket.team;
      socket.join(`game:${team.game_id}`);
      socket.join(`public:${team.game_pin}`);

      db.prepare("UPDATE teams SET connected = 1, last_seen_at = datetime('now') WHERE id = ?").run(team.id);

      io.to(`admin:game:${team.game_id}`).emit('team:connected', {
        gameId: team.game_id,
        teamId: team.id,
        teamName: team.team_name,
      });
      emitAdminSnapshot(team.game_id);

      // Send authoritative current state on connect/reconnect
      const freshGame = gameService.getGameById(team.game_id);
      const timerSnap = timer.getTimerSnapshot(team.game_id);
      let safeQuestion = null;
      let hasSubmitted = false;

      if (freshGame && freshGame.status === 'active' && freshGame.current_question > 0) {
        safeQuestion = gameService.getSafeQuestionForPlayer(team.game_id, freshGame.current_question);
        if (safeQuestion) {
          const existingSub = db
            .prepare('SELECT id FROM submissions WHERE team_id = ? AND question_id = ?')
            .get(team.id, safeQuestion.id);
          hasSubmitted = Boolean(existingSub);
        }
      }

      socket.emit('team:state', {
        game: freshGame
          ? {
              id: freshGame.id,
              game_pin: freshGame.game_pin,
              game_name: freshGame.game_name,
              status: freshGame.status,
              current_question: freshGame.current_question,
              total_questions: freshGame.total_questions,
              timer_duration: freshGame.timer_duration,
              answers_revealed: Boolean(freshGame.answers_revealed),
            }
          : null,
        team: {
          id: team.id,
          team_name: team.team_name,
          captain_name: team.captain_name,
          icon: team.icon,
        },
        teamCount: gameService.listTeamsForGame(team.game_id).length,
        question: safeQuestion,
        hasSubmitted,
        timer: timerSnap,
      });

      socket.on('answer:submit', (payload, ack) => {
        try {
          const freshTeam = db.prepare('SELECT id, game_id, team_name FROM teams WHERE id = ?').get(team.id);
          if (!freshTeam) {
            throw Object.assign(new Error('Team no longer exists in this game'), { status: 403 });
          }
          const qNum = parseInt(payload && payload.questionNumber, 10);
          const answer = payload && payload.answer;
          const result = gameService.submitTeamAnswer({
            teamId: freshTeam.id,
            gameId: freshTeam.game_id,
            questionNumber: qNum,
            answerText: answer,
          });
          socket.emit('answer:confirmed', result);
          io.to(`admin:game:${freshTeam.game_id}`).emit('answer:submitted', {
            gameId: freshTeam.game_id,
            teamId: freshTeam.id,
            teamName: freshTeam.team_name,
            questionNumber: qNum,
          });
          emitAdminSnapshot(freshTeam.game_id);
          if (typeof ack === 'function') ack({ ok: true, ...result });
        } catch (err) {
          if (typeof ack === 'function') ack({ ok: false, error: err.message });
        }
      });

      socket.on('disconnect', () => {
        // Defer slightly to check if another tab/reconnect socket is still alive for this team
        const t = setTimeout(() => {
          pendingDisconnectTimers.delete(t);
          if (!db.isOpen) return;
          try {
            const remaining = countConnectedTeamSockets(team.id);
            if (remaining === 0) {
              const exists = db.prepare('SELECT id FROM teams WHERE id = ?').get(team.id);
              if (exists) {
                db.prepare("UPDATE teams SET connected = 0, last_seen_at = datetime('now') WHERE id = ?").run(team.id);
                io.to(`admin:game:${team.game_id}`).emit('team:disconnected', {
                  gameId: team.game_id,
                  teamId: team.id,
                  teamName: team.team_name,
                });
                emitAdminSnapshot(team.game_id);
              }
            }
          } catch (_) {
            // ignore if server/db is shutting down
          }
        }, 250);
        if (typeof t.unref === 'function') t.unref();
        pendingDisconnectTimers.add(t);
      });
      return;
    }

    // Viewer socket (public leaderboard)
    socket.on('public:watch', ({ pin } = {}) => {
      if (typeof pin === 'string' && /^\d{6}$/.test(pin.trim())) {
        socket.join(`public:${pin.trim()}`);
      }
    });
  });

  return {
    buildTimerCallbacks,
    emitAdminSnapshot,
    emitLobbyCount,
    notifyTeamJoined,
    notifyTeamRemoved,
    notifyGameStarted,
    notifyQuestionStarted,
    notifyGamePaused,
    notifyGameResumed,
    notifyQuestionLocked,
    notifyGameCompleted,
    notifyResultsRevealed,
  };
}

module.exports = {
  createSocketManager,
};
