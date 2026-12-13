'use strict';

const { getDb } = require('./database');

// Active in-memory timer handles per gameId: { expireTimeout, tickInterval, onExpire, onTick }
const activeTimers = new Map();

function clearHandles(gameId) {
  const entry = activeTimers.get(gameId);
  if (!entry) return;
  if (entry.expireTimeout) clearTimeout(entry.expireTimeout);
  if (entry.tickInterval) clearInterval(entry.tickInterval);
  activeTimers.delete(gameId);
}

function clearAllTimers() {
  for (const gameId of Array.from(activeTimers.keys())) {
    clearHandles(gameId);
  }
}

function getRuntimeState(gameId) {
  const db = getDb();
  return db.prepare('SELECT * FROM game_runtime_state WHERE game_id = ?').get(gameId) || null;
}

function getTimerSnapshot(gameId) {
  const db = getDb();
  const game = db.prepare('SELECT id, status, current_question, timer_duration FROM games WHERE id = ?').get(gameId);
  if (!game) return null;

  const state = getRuntimeState(gameId);
  const now = Date.now();
  const durationSec = game.timer_duration || 30;

  if (!state) {
    return {
      gameId,
      questionNumber: game.current_question || 0,
      phase: 'idle',
      serverTime: now,
      startedAt: null,
      deadlineAt: null,
      remainingMs: 0,
      durationSec,
    };
  }

  let remainingMs = 0;
  if (state.phase === 'running' && state.question_deadline_at) {
    remainingMs = Math.max(0, state.question_deadline_at - now);
  } else if (state.phase === 'paused') {
    remainingMs = Math.max(0, state.paused_remaining_ms || 0);
  }

  return {
    gameId,
    questionNumber: state.question_number,
    phase: state.phase,
    serverTime: now,
    startedAt: state.question_started_at,
    deadlineAt: state.question_deadline_at,
    remainingMs,
    durationSec,
  };
}

function scheduleRuntimeTimers(gameId, deadlineAt, onExpire, onTick) {
  clearHandles(gameId);
  const remainingMs = Math.max(0, deadlineAt - Date.now());

  const expireTimeout = setTimeout(() => {
    lockQuestionTimer(gameId, 'expire');
    if (typeof onExpire === 'function') {
      onExpire(gameId);
    }
  }, remainingMs);

  const tickInterval = setInterval(() => {
    const snap = getTimerSnapshot(gameId);
    if (!snap || snap.phase !== 'running') {
      clearHandles(gameId);
      return;
    }
    if (typeof onTick === 'function') {
      onTick(snap);
    }
  }, 500);

  // Do not prevent process exit in unit tests if unref is helpful, though normal server keeps HTTP open
  if (typeof expireTimeout.unref === 'function') expireTimeout.unref();
  if (typeof tickInterval.unref === 'function') tickInterval.unref();

  activeTimers.set(gameId, { expireTimeout, tickInterval, onExpire, onTick });
}

function startQuestionTimer(gameId, questionNumber, durationSec, { onExpire, onTick } = {}) {
  const db = getDb();
  const now = Date.now();
  const ms = Math.max(1, Number(durationSec) || 30) * 1000;
  const deadlineAt = now + ms;

  db.prepare(
    `INSERT INTO game_runtime_state (game_id, question_number, phase, question_started_at, question_deadline_at, paused_remaining_ms, updated_at)
     VALUES (?, ?, 'running', ?, ?, NULL, ?)
     ON CONFLICT(game_id) DO UPDATE SET
       question_number = excluded.question_number,
       phase = 'running',
       question_started_at = excluded.question_started_at,
       question_deadline_at = excluded.question_deadline_at,
       paused_remaining_ms = NULL,
       updated_at = excluded.updated_at`
  ).run(gameId, questionNumber, now, deadlineAt, now);

  db.prepare(
    'INSERT INTO timer_history (game_id, question_number, event_type, remaining_ms) VALUES (?, ?, ?, ?)'
  ).run(gameId, questionNumber, 'start', ms);

  scheduleRuntimeTimers(gameId, deadlineAt, onExpire, onTick);
  return getTimerSnapshot(gameId);
}

function pauseQuestionTimer(gameId) {
  const db = getDb();
  const state = getRuntimeState(gameId);
  if (!state || state.phase !== 'running') {
    throw Object.assign(new Error('Timer is not currently running'), { status: 400 });
  }
  const now = Date.now();
  const remainingMs = Math.max(0, (state.question_deadline_at || now) - now);

  clearHandles(gameId);

  db.prepare(
    `UPDATE game_runtime_state
     SET phase = 'paused', question_deadline_at = NULL, paused_remaining_ms = ?, updated_at = ?
     WHERE game_id = ?`
  ).run(remainingMs, now, gameId);

  db.prepare(
    'INSERT INTO timer_history (game_id, question_number, event_type, remaining_ms) VALUES (?, ?, ?, ?)'
  ).run(gameId, state.question_number, 'pause', remainingMs);

  return getTimerSnapshot(gameId);
}

function resumeQuestionTimer(gameId, { onExpire, onTick } = {}) {
  const db = getDb();
  const state = getRuntimeState(gameId);
  if (!state || state.phase !== 'paused') {
    throw Object.assign(new Error('Timer is not currently paused'), { status: 400 });
  }
  const now = Date.now();
  const remainingMs = Math.max(0, state.paused_remaining_ms || 0);

  if (remainingMs <= 0) {
    return lockQuestionTimer(gameId, 'expire');
  }

  const deadlineAt = now + remainingMs;
  db.prepare(
    `UPDATE game_runtime_state
     SET phase = 'running', question_started_at = ?, question_deadline_at = ?, paused_remaining_ms = NULL, updated_at = ?
     WHERE game_id = ?`
  ).run(now, deadlineAt, now, gameId);

  db.prepare(
    'INSERT INTO timer_history (game_id, question_number, event_type, remaining_ms) VALUES (?, ?, ?, ?)'
  ).run(gameId, state.question_number, 'resume', remainingMs);

  scheduleRuntimeTimers(gameId, deadlineAt, onExpire, onTick);
  return getTimerSnapshot(gameId);
}

function lockQuestionTimer(gameId, eventType = 'lock') {
  const db = getDb();
  clearHandles(gameId);
  const now = Date.now();
  const state = getRuntimeState(gameId);
  const qNum = state ? state.question_number : 0;

  db.prepare(
    `INSERT INTO game_runtime_state (game_id, question_number, phase, question_started_at, question_deadline_at, paused_remaining_ms, updated_at)
     VALUES (?, ?, 'locked', NULL, NULL, 0, ?)
     ON CONFLICT(game_id) DO UPDATE SET
       phase = 'locked',
       question_deadline_at = NULL,
       paused_remaining_ms = 0,
       updated_at = excluded.updated_at`
  ).run(gameId, qNum, now);

  db.prepare(
    'INSERT INTO timer_history (game_id, question_number, event_type, remaining_ms) VALUES (?, ?, ?, 0)'
  ).run(gameId, qNum, eventType);

  return getTimerSnapshot(gameId);
}

function resetRuntimeState(gameId) {
  const db = getDb();
  clearHandles(gameId);
  const now = Date.now();
  db.prepare(
    `INSERT INTO game_runtime_state (game_id, question_number, phase, question_started_at, question_deadline_at, paused_remaining_ms, updated_at)
     VALUES (?, 0, 'idle', NULL, NULL, NULL, ?)
     ON CONFLICT(game_id) DO UPDATE SET
       question_number = 0,
       phase = 'idle',
       question_started_at = NULL,
       question_deadline_at = NULL,
       paused_remaining_ms = NULL,
       updated_at = excluded.updated_at`
  ).run(gameId, now);
}

function isSubmissionOpen(gameId, questionNumber) {
  const db = getDb();
  const game = db.prepare('SELECT status, current_question FROM games WHERE id = ?').get(gameId);
  if (!game || game.status !== 'active' || game.current_question !== questionNumber) {
    return { ok: false, reason: 'Question is not currently active' };
  }
  const state = getRuntimeState(gameId);
  if (!state || state.question_number !== questionNumber) {
    return { ok: false, reason: 'Question state mismatch' };
  }
  if (state.phase === 'paused') {
    return { ok: false, reason: 'Game is currently paused' };
  }
  if (state.phase !== 'running') {
    return { ok: false, reason: 'Submissions for this question are closed' };
  }
  if (!state.question_deadline_at || Date.now() > state.question_deadline_at) {
    return { ok: false, reason: 'Time has expired for this question' };
  }
  return { ok: true };
}

module.exports = {
  getRuntimeState,
  getTimerSnapshot,
  startQuestionTimer,
  pauseQuestionTimer,
  resumeQuestionTimer,
  lockQuestionTimer,
  resetRuntimeState,
  scheduleRuntimeTimers,
  isSubmissionOpen,
  clearHandles,
  clearAllTimers,
};
