'use strict';

const { getDb, withTransaction, logAudit } = require('./database');

/**
 * Deterministic, conservative answer normalization:
 * - Lowercase
 * - Trim leading/trailing whitespace
 * - Normalize curly quotes / hyphens to spaces or standard chars
 * - Strip basic punctuation (. , ! ? : ; ' " ( ) [ ] -)
 * - Collapse repeated whitespace into single space
 * Avoids fuzzy matching so wrong answers are never accidentally accepted.
 */
function normalizeAnswer(input) {
  if (input === null || input === undefined) return '';
  return String(input)
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\u2018\u2019\u201C\u201D]/g, "'")
    .replace(/[.,!?;:'"()\[\]{}\-_/\\]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function evaluateAnswer({ submittedAnswer, correctAnswer, acceptedAlternatives = [], pointsPerCorrect = 5 }) {
  const raw = String(submittedAnswer ?? '').trim();
  if (!raw) {
    return {
      result: 'empty',
      points: 0,
    };
  }

  const normalizedSubmitted = normalizeAnswer(raw);
  if (!normalizedSubmitted) {
    return {
      result: 'empty',
      points: 0,
    };
  }

  const candidates = [correctAnswer, ...acceptedAlternatives]
    .map(normalizeAnswer)
    .filter(Boolean);

  const isMatch = candidates.includes(normalizedSubmitted);
  return {
    result: isMatch ? 'correct' : 'incorrect',
    points: isMatch ? pointsPerCorrect : 0,
  };
}

function overrideSubmissionScore({ teamId, questionId, newResult, reason, adminId }) {
  const db = getDb();
  if (!['correct', 'incorrect'].includes(newResult)) {
    throw Object.assign(new Error('Override result must be "correct" or "incorrect"'), { status: 400 });
  }
  const cleanReason = String(reason || '').trim();
  if (!cleanReason) {
    throw Object.assign(new Error('Adjustment reason is required for audit trail'), { status: 400 });
  }

  return withTransaction(db, () => {
    const team = db.prepare('SELECT id, game_id, team_name FROM teams WHERE id = ?').get(teamId);
    if (!team) throw Object.assign(new Error('Team not found'), { status: 404 });

    const question = db
      .prepare('SELECT id, game_id, question_number FROM questions WHERE id = ? AND game_id = ?')
      .get(questionId, team.game_id);
    if (!question) throw Object.assign(new Error('Question not found for this game'), { status: 404 });

    const game = db.prepare('SELECT points_per_correct FROM games WHERE id = ?').get(team.game_id);
    const pointsPerCorrect = game ? game.points_per_correct : 5;
    const newPoints = newResult === 'correct' ? pointsPerCorrect : 0;

    let sub = db
      .prepare('SELECT * FROM submissions WHERE team_id = ? AND question_id = ?')
      .get(teamId, questionId);

    const prevResult = sub ? sub.final_result : 'empty';
    const prevPoints = sub ? sub.points : 0;

    if (!sub) {
      // Allow admin to override even if team had no submission record (creates overridden entry, preserving empty automatic_result)
      db.prepare(
        `INSERT INTO submissions (team_id, question_id, submitted_answer, automatic_result, final_result, points, admin_review_status)
         VALUES (?, ?, '', 'empty', ?, ?, 'overridden')`
      ).run(teamId, questionId, newResult, newPoints);
    } else {
      db.prepare(
        `UPDATE submissions
         SET final_result = ?, points = ?, admin_review_status = 'overridden'
         WHERE id = ?`
      ).run(newResult, newPoints, sub.id);
    }

    db.prepare(
      `INSERT INTO score_adjustments (team_id, question_id, previous_result, new_result, previous_points, new_points, reason, admin_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(teamId, questionId, prevResult, newResult, prevPoints, newPoints, cleanReason, adminId);

    logAudit(db, {
      adminId,
      gameId: team.game_id,
      action: 'SCORE_OVERRIDE',
      details: `Team "${team.team_name}" Q${question.question_number}: ${prevResult}(${prevPoints}) -> ${newResult}(${newPoints}). Reason: ${cleanReason}`,
    });

    return db.prepare('SELECT * FROM submissions WHERE team_id = ? AND question_id = ?').get(teamId, questionId);
  });
}

function recalculateGameScores(gameId, adminId = null) {
  const db = getDb();
  return withTransaction(db, () => {
    const game = db.prepare('SELECT id, points_per_correct FROM games WHERE id = ?').get(gameId);
    if (!game) throw Object.assign(new Error('Game not found'), { status: 404 });

    const subs = db
      .prepare(
        `SELECT s.id, s.final_result, s.points, s.admin_review_status, s.submitted_answer,
                q.correct_answer, q.id AS question_id
         FROM submissions s
         JOIN questions q ON q.id = s.question_id
         WHERE q.game_id = ?`
      )
      .all(gameId);

    const altsStmt = db.prepare('SELECT accepted_answer FROM accepted_answers WHERE question_id = ?');
    const updateStmt = db.prepare('UPDATE submissions SET automatic_result = ?, final_result = ?, points = ? WHERE id = ?');
    const updatePtsStmt = db.prepare('UPDATE submissions SET points = ? WHERE id = ?');

    for (const s of subs) {
      if (s.admin_review_status === 'overridden') {
        // Respect admin override decision while syncing points with game's points_per_correct
        const pts = s.final_result === 'correct' ? game.points_per_correct : 0;
        if (pts !== s.points) {
          updatePtsStmt.run(pts, s.id);
        }
      } else if (s.automatic_result === 'late') {
        updatePtsStmt.run(0, s.id);
      } else {
        const alts = altsStmt.all(s.question_id).map((r) => r.accepted_answer);
        const evalRes = evaluateAnswer({
          submittedAnswer: s.submitted_answer,
          correctAnswer: s.correct_answer,
          acceptedAlternatives: alts,
          pointsPerCorrect: game.points_per_correct,
        });
        updateStmt.run(evalRes.result, evalRes.result, evalRes.points, s.id);
      }
    }

    if (adminId) {
      logAudit(db, { adminId, gameId, action: 'SCORES_RECALCULATED', details: `Recalculated ${subs.length} submission(s)` });
    }
    return computeLeaderboard(gameId);
  });
}

/**
 * Compute ranked leaderboard with shared ranks for tied final scores (1, 1, 3).
 */
function computeLeaderboard(gameId) {
  const db = getDb();
  const game = db
    .prepare('SELECT id, total_questions, points_per_correct FROM games WHERE id = ?')
    .get(gameId);
  if (!game) return [];

  const teams = db
    .prepare('SELECT id, team_name, captain_name, icon, connected, joined_at FROM teams WHERE game_id = ?')
    .all(gameId);

  const subRows = db
    .prepare(
      `SELECT s.team_id, s.final_result, s.points
       FROM submissions s
       JOIN questions q ON q.id = s.question_id
       WHERE q.game_id = ?`
    )
    .all(gameId);

  const statsMap = new Map();
  for (const t of teams) {
    statsMap.set(t.id, {
      team_id: t.id,
      team_name: t.team_name,
      captain_name: t.captain_name,
      icon: t.icon,
      connected: Boolean(t.connected),
      correct_count: 0,
      wrong_count: 0,
      answered_count: 0,
      total_score: 0,
    });
  }

  for (const r of subRows) {
    const stat = statsMap.get(r.team_id);
    if (!stat) continue;
    if (r.final_result === 'correct') {
      stat.correct_count += 1;
      stat.answered_count += 1;
    } else if (r.final_result === 'incorrect' || r.final_result === 'late') {
      stat.wrong_count += 1;
      stat.answered_count += 1;
    } else if (r.final_result === 'empty') {
      // counted as unanswered
    }
    stat.total_score += Number(r.points) || 0;
  }

  const rows = Array.from(statsMap.values()).map((stat) => ({
    ...stat,
    unanswered_count: Math.max(0, game.total_questions - stat.correct_count - stat.wrong_count),
    max_score: game.total_questions * game.points_per_correct,
  }));

  rows.sort((a, b) => {
    if (b.total_score !== a.total_score) return b.total_score - a.total_score;
    if (b.correct_count !== a.correct_count) return b.correct_count - a.correct_count;
    return a.team_name.localeCompare(b.team_name);
  });

  // Assign shared ranking for tied scores
  let currentRank = 0;
  let lastScore = null;
  rows.forEach((row, index) => {
    if (lastScore === null || row.total_score !== lastScore) {
      currentRank = index + 1;
      lastScore = row.total_score;
    }
    row.rank = currentRank;
  });

  return rows;
}

module.exports = {
  normalizeAnswer,
  evaluateAnswer,
  overrideSubmissionScore,
  recalculateGameScores,
  computeLeaderboard,
};
