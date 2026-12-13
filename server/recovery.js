'use strict';

const { getDb, logAudit } = require('./database');
const timer = require('./timer');

/**
 * Recover persisted game and timer state cleanly after a server restart.
 * - Resets all team socket connection flags to 0 until devices reconnect.
 * - For active games with a running timer:
 *   - If deadline already passed or is missing/ambiguous -> lock submissions safely.
 *   - If deadline is still in the future -> resume countdown with exact persisted deadline.
 */
function recoverServerState(timerCallbacksFactory) {
  const db = getDb();

  // Clear stale connection flags from prior process
  db.prepare('UPDATE teams SET connected = 0').run();

  const activeGames = db.prepare("SELECT * FROM games WHERE status = 'active'").all();
  const recovered = [];

  for (const game of activeGames) {
    const state = timer.getRuntimeState(game.id);
    if (!state) {
      timer.resetRuntimeState(game.id);
      recovered.push({ gameId: game.id, action: 'reset_idle' });
      continue;
    }

    if (state.phase === 'running') {
      const now = Date.now();
      if (!state.question_deadline_at || now >= state.question_deadline_at) {
        // Deadline elapsed or cannot be verified -> lock safely until admin acts
        timer.lockQuestionTimer(game.id, 'recover_lock');
        logAudit(db, {
          gameId: game.id,
          action: 'RECOVERY_LOCKED_QUESTION',
          details: `Locked Q${state.question_number} on restart because deadline elapsed or could not be verified`,
        });
        recovered.push({ gameId: game.id, action: 'locked_elapsed', questionNumber: state.question_number });
      } else {
        const callbacks = typeof timerCallbacksFactory === 'function' ? timerCallbacksFactory(game.id) : {};
        timer.scheduleRuntimeTimers(game.id, state.question_deadline_at, callbacks.onExpire, callbacks.onTick);
        logAudit(db, {
          gameId: game.id,
          action: 'RECOVERY_RESUMED_TIMER',
          details: `Resumed Q${state.question_number} with ${state.question_deadline_at - now}ms remaining`,
        });
        recovered.push({
          gameId: game.id,
          action: 'resumed',
          questionNumber: state.question_number,
          remainingMs: state.question_deadline_at - now,
        });
      }
    } else {
      recovered.push({ gameId: game.id, action: `kept_${state.phase}`, questionNumber: state.question_number });
    }
  }

  return recovered;
}

module.exports = {
  recoverServerState,
};
