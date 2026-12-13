'use strict';

const crypto = require('crypto');
const QRCode = require('qrcode');
const { getDb, withTransaction, logAudit } = require('./database');
const { GAME_DEFAULTS, getPrimaryLanIp, PORT } = require('./config');
const { hashToken, generateToken } = require('./auth');
const { deleteQuestionImage } = require('./uploads');
const { evaluateAnswer, recalculateGameScores, computeLeaderboard } = require('./scoring');
const timer = require('./timer');

const VALID_ICONS = new Set([
  'lion', 'tiger', 'elephant', 'wolf', 'fox', 'bear', 'panda', 'cat', 'dog', 'deer',
  'horse', 'rabbit', 'monkey', 'leopard', 'snake',
  'eagle', 'owl', 'peacock', 'parrot', 'falcon', 'penguin', 'crow', 'swan', 'flamingo',
  'duck', 'kingfisher', 'dove',
  'dragon', 'phoenix', 'crown', 'rocket', 'lightning', 'star', 'shield', 'skull', 'robot',
  'alien', 'trophy', 'diamond', 'fire', 'sword', 'controller',
]);

function sanitizeText(val, maxLen = 120) {
  return String(val ?? '').trim().slice(0, maxLen);
}

function normalizeTeamName(name) {
  return String(name ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function generateUniqueGamePin(db) {
  const checkStmt = db.prepare('SELECT id FROM games WHERE game_pin = ?');
  for (let i = 0; i < 50; i++) {
    const pin = String(crypto.randomInt(100000, 1000000));
    if (!checkStmt.get(pin)) return pin;
  }
  throw new Error('Unable to generate a unique 6-digit Game PIN');
}

async function generateJoinQr(pin, baseUrlOverride) {
  const baseUrl = baseUrlOverride || `http://${getPrimaryLanIp()}:${PORT}`;
  const joinUrl = `${baseUrl}/player/register-team.html?pin=${encodeURIComponent(pin)}`;
  const qrDataUrl = await QRCode.toDataURL(joinUrl, {
    width: 320,
    margin: 2,
    color: {
      dark: '#0B0F14',
      light: '#FFFFFF',
    },
  });
  return { joinUrl, qrDataUrl };
}

function createGame({ gameName, totalQuestions, timerDuration, pointsPerCorrect, maxTeams, adminId }) {
  const db = getDb();
  const cleanName = sanitizeText(gameName, 60) || GAME_DEFAULTS.GAME_NAME;
  const totalQ = Math.min(50, Math.max(1, parseInt(totalQuestions, 10) || GAME_DEFAULTS.TOTAL_QUESTIONS));
  const timerSec = Math.min(300, Math.max(5, parseInt(timerDuration, 10) || GAME_DEFAULTS.TIMER_DURATION));
  const points = Math.min(100, Math.max(1, parseInt(pointsPerCorrect, 10) || GAME_DEFAULTS.POINTS_PER_CORRECT));
  const maxT = Math.min(200, Math.max(2, parseInt(maxTeams, 10) || GAME_DEFAULTS.MAX_TEAMS));

  return withTransaction(db, () => {
    const pin = generateUniqueGamePin(db);
    const info = db
      .prepare(
        `INSERT INTO games (game_pin, game_name, status, current_question, total_questions, timer_duration, points_per_correct, max_teams, registration_open)
         VALUES (?, ?, 'lobby', 0, ?, ?, ?, ?, 1)`
      )
      .run(pin, cleanName, totalQ, timerSec, points, maxT);

    const gameId = Number(info.lastInsertRowid);
    timer.resetRuntimeState(gameId);
    logAudit(db, {
      adminId,
      gameId,
      action: 'GAME_CREATED',
      details: `Created "${cleanName}" (PIN: ${pin}, Qs: ${totalQ}, Timer: ${timerSec}s, MaxTeams: ${maxT})`,
    });

    return db.prepare('SELECT * FROM games WHERE id = ?').get(gameId);
  });
}

function listGames() {
  const db = getDb();
  return db
    .prepare(
      `SELECT g.*,
        (SELECT COUNT(*) FROM questions q WHERE q.game_id = g.id) AS question_count,
        (SELECT COUNT(*) FROM teams t WHERE t.game_id = g.id) AS team_count,
        (SELECT COUNT(*) FROM teams t WHERE t.game_id = g.id AND t.connected = 1) AS connected_count
       FROM games g
       ORDER BY g.id DESC`
    )
    .all();
}

function getGameById(gameId) {
  const db = getDb();
  return db.prepare('SELECT * FROM games WHERE id = ?').get(gameId) || null;
}

function getGameByPin(pin) {
  const db = getDb();
  return db.prepare('SELECT * FROM games WHERE game_pin = ?').get(String(pin || '').trim()) || null;
}

function getQuestionImages(db, questionId, fallbackPath = '') {
  const rows = db
    .prepare('SELECT id, image_path, image_order FROM question_images WHERE question_id = ? ORDER BY image_order ASC')
    .all(questionId);
  if (rows.length > 0) {
    return rows.map((r) => ({ id: r.id, image_path: r.image_path, image_order: r.image_order }));
  }
  if (fallbackPath && String(fallbackPath).trim()) {
    return [{ id: null, image_path: fallbackPath, image_order: 1 }];
  }
  return [];
}

function listQuestionsForAdmin(gameId) {
  const db = getDb();
  const questions = db
    .prepare('SELECT * FROM questions WHERE game_id = ? ORDER BY question_number ASC')
    .all(gameId);
  const altsStmt = db.prepare('SELECT id, accepted_answer FROM accepted_answers WHERE question_id = ? ORDER BY id ASC');
  return questions.map((q) => {
    const images = getQuestionImages(db, q.id, q.image_path);
    return {
      ...q,
      image_path: images[0] ? images[0].image_path : q.image_path,
      images,
      accepted_answers: altsStmt.all(q.id).map((a) => a.accepted_answer),
    };
  });
}

function parseAlternativesInput(input) {
  if (!input) return [];
  const rawList = Array.isArray(input)
    ? input
    : String(input).split(/[\n,]+/);
  const seen = new Set();
  const out = [];
  for (const item of rawList) {
    const clean = sanitizeText(item, 140);
    if (clean && !seen.has(clean.toLowerCase())) {
      seen.add(clean.toLowerCase());
      out.push(clean);
    }
  }
  return out;
}

function saveQuestion({
  gameId,
  questionId = null,
  questionNumber,
  imagePath = null,
  imagePaths = null,
  slotFiles = null,
  slotStates = null,
  correctAnswer,
  alternatives,
  hint,
  adminId,
}) {
  const db = getDb();
  const game = getGameById(gameId);
  if (!game) throw Object.assign(new Error('Game not found'), { status: 404 });
  if (game.status !== 'lobby') {
    throw Object.assign(new Error('Questions are locked once the game has started'), { status: 400 });
  }

  const qNum = parseInt(questionNumber, 10);
  if (!Number.isInteger(qNum) || qNum < 1 || qNum > game.total_questions) {
    throw Object.assign(new Error(`Question number must be between 1 and ${game.total_questions}`), { status: 400 });
  }
  const cleanAnswer = sanitizeText(correctAnswer, 140);
  if (!cleanAnswer) {
    throw Object.assign(new Error('Correct answer is required'), { status: 400 });
  }
  const cleanHint = sanitizeText(hint, 160);
  const altList = parseAlternativesInput(alternatives);

  const oldImagesToDelete = [];

  const saved = withTransaction(db, () => {
    let targetId = questionId ? parseInt(questionId, 10) : null;

    const existingByNum = db
      .prepare('SELECT * FROM questions WHERE game_id = ? AND question_number = ?')
      .get(gameId, qNum);

    let existingImages = [];
    let existingRow = null;

    if (targetId) {
      existingRow = db.prepare('SELECT * FROM questions WHERE id = ? AND game_id = ?').get(targetId, gameId);
      if (!existingRow) throw Object.assign(new Error('Question not found'), { status: 404 });
      if (existingByNum && existingByNum.id !== targetId) {
        throw Object.assign(new Error(`Question #${qNum} already exists`), { status: 409 });
      }
      existingImages = getQuestionImages(db, targetId, existingRow.image_path);
    } else if (existingByNum) {
      throw Object.assign(new Error(`Question #${qNum} already exists. Edit it instead.`), { status: 409 });
    }

    // Resolve final ordered list of 1..4 image paths
    let finalPaths = [];

    if (slotFiles && typeof slotFiles === 'object') {
      const existingByOrder = new Map(existingImages.map((img) => [img.image_order, img.image_path]));
      for (let slot = 1; slot <= 4; slot++) {
        const uploadedPath = slotFiles[slot] || null;
        const prevPath = existingByOrder.get(slot) || null;
        const state = slotStates && slotStates[slot] ? String(slotStates[slot]) : (uploadedPath ? 'replace' : (prevPath ? 'keep' : 'empty'));

        if (uploadedPath) {
          finalPaths.push(uploadedPath);
          if (prevPath && prevPath !== uploadedPath) {
            oldImagesToDelete.push(prevPath);
          }
        } else if (state === 'keep' && prevPath) {
          finalPaths.push(prevPath);
        } else if (prevPath) {
          oldImagesToDelete.push(prevPath);
        }
      }
    } else if (Array.isArray(imagePaths) && imagePaths.length > 0) {
      if (imagePaths.length > 4) {
        throw Object.assign(new Error('Maximum 4 images allowed per question'), { status: 400 });
      }
      finalPaths = imagePaths.filter(Boolean).slice(0, 4);
      for (const prev of existingImages) {
        if (!finalPaths.includes(prev.image_path)) {
          oldImagesToDelete.push(prev.image_path);
        }
      }
    } else if (imagePath) {
      finalPaths = [imagePath];
      for (const prev of existingImages) {
        if (prev.image_path !== imagePath) {
          oldImagesToDelete.push(prev.image_path);
        }
      }
    } else if (targetId) {
      finalPaths = existingImages.map((img) => img.image_path);
    }

    if (finalPaths.length === 0) {
      throw Object.assign(new Error('At least one question image (Image 1) is required'), { status: 400 });
    }
    if (finalPaths.length > 4) {
      throw Object.assign(new Error('Maximum 4 images allowed per question'), { status: 400 });
    }

    const primaryImagePath = finalPaths[0];

    if (targetId) {
      db.prepare(
        'UPDATE questions SET question_number = ?, image_path = ?, correct_answer = ?, hint = ? WHERE id = ?'
      ).run(qNum, primaryImagePath, cleanAnswer, cleanHint, targetId);
    } else {
      const info = db
        .prepare(
          'INSERT INTO questions (game_id, question_number, image_path, correct_answer, hint) VALUES (?, ?, ?, ?, ?)'
        )
        .run(gameId, qNum, primaryImagePath, cleanAnswer, cleanHint);
      targetId = Number(info.lastInsertRowid);
    }

    db.prepare('DELETE FROM question_images WHERE question_id = ?').run(targetId);
    const insImg = db.prepare('INSERT INTO question_images (question_id, image_path, image_order) VALUES (?, ?, ?)');
    finalPaths.forEach((p, idx) => {
      insImg.run(targetId, p, idx + 1);
    });

    db.prepare('DELETE FROM accepted_answers WHERE question_id = ?').run(targetId);
    const insAlt = db.prepare('INSERT INTO accepted_answers (question_id, accepted_answer) VALUES (?, ?)');
    for (const alt of altList) {
      insAlt.run(targetId, alt);
    }

    logAudit(db, {
      adminId,
      gameId,
      action: questionId ? 'QUESTION_UPDATED' : 'QUESTION_ADDED',
      details: `Question #${qNum} saved (${finalPaths.length} image${finalPaths.length > 1 ? 's' : ''})`,
    });

    const row = db.prepare('SELECT * FROM questions WHERE id = ?').get(targetId);
    const savedImages = getQuestionImages(db, targetId, row.image_path);
    const savedAlts = db
      .prepare('SELECT accepted_answer FROM accepted_answers WHERE question_id = ? ORDER BY id ASC')
      .all(targetId)
      .map((r) => r.accepted_answer);
    return { ...row, images: savedImages, accepted_answers: savedAlts };
  });

  for (const oldPath of oldImagesToDelete) {
    deleteQuestionImage(oldPath);
  }
  return saved;
}

function deleteQuestionImageById(gameId, questionId, imageId, adminId) {
  const db = getDb();
  const game = getGameById(gameId);
  if (!game) throw Object.assign(new Error('Game not found'), { status: 404 });
  if (game.status !== 'lobby') {
    throw Object.assign(new Error('Questions are locked once the game has started'), { status: 400 });
  }
  const question = db.prepare('SELECT * FROM questions WHERE id = ? AND game_id = ?').get(questionId, gameId);
  if (!question) throw Object.assign(new Error('Question not found'), { status: 404 });

  let removedPath = null;

  const updated = withTransaction(db, () => {
    const imgs = getQuestionImages(db, questionId, question.image_path);
    if (imgs.length <= 1) {
      throw Object.assign(new Error('Cannot delete the last remaining image. At least one image is required.'), { status: 400 });
    }
    const target = imgs.find((i) => i.id === Number(imageId));
    if (!target) {
      throw Object.assign(new Error('Question image not found'), { status: 404 });
    }
    removedPath = target.image_path;

    const remaining = imgs.filter((i) => i.id !== Number(imageId));
    db.prepare('DELETE FROM question_images WHERE question_id = ?').run(questionId);
    const insImg = db.prepare('INSERT INTO question_images (question_id, image_path, image_order) VALUES (?, ?, ?)');
    remaining.forEach((img, idx) => {
      insImg.run(questionId, img.image_path, idx + 1);
    });
    db.prepare('UPDATE questions SET image_path = ? WHERE id = ?').run(remaining[0].image_path, questionId);

    logAudit(db, {
      adminId,
      gameId,
      action: 'QUESTION_IMAGE_DELETED',
      details: `Removed image from Question #${question.question_number}`,
    });

    const row = db.prepare('SELECT * FROM questions WHERE id = ?').get(questionId);
    return { ...row, images: getQuestionImages(db, questionId, row.image_path) };
  });

  if (removedPath) {
    deleteQuestionImage(removedPath);
  }
  return updated;
}

function replaceQuestionImageAtOrder(gameId, questionId, order, newImagePath, adminId) {
  const db = getDb();
  const game = getGameById(gameId);
  if (!game) throw Object.assign(new Error('Game not found'), { status: 404 });
  if (game.status !== 'lobby') {
    throw Object.assign(new Error('Questions are locked once the game has started'), { status: 400 });
  }
  const qImgOrder = parseInt(order, 10);
  if (!Number.isInteger(qImgOrder) || qImgOrder < 1 || qImgOrder > 4) {
    throw Object.assign(new Error('Image slot order must be between 1 and 4'), { status: 400 });
  }
  const question = db.prepare('SELECT * FROM questions WHERE id = ? AND game_id = ?').get(questionId, gameId);
  if (!question) throw Object.assign(new Error('Question not found'), { status: 404 });

  let oldPathToDelete = null;

  const updated = withTransaction(db, () => {
    const imgs = getQuestionImages(db, questionId, question.image_path);
    const existing = imgs.find((i) => i.image_order === qImgOrder);
    if (existing) {
      oldPathToDelete = existing.image_path;
      db.prepare('UPDATE question_images SET image_path = ? WHERE id = ?').run(newImagePath, existing.id);
    } else {
      const nextOrder = Math.min(4, imgs.length + 1);
      if (imgs.length >= 4) {
        throw Object.assign(new Error('Maximum 4 images allowed per question'), { status: 400 });
      }
      db.prepare('INSERT INTO question_images (question_id, image_path, image_order) VALUES (?, ?, ?)').run(
        questionId,
        newImagePath,
        nextOrder
      );
    }

    const refreshed = getQuestionImages(db, questionId, newImagePath);
    db.prepare('UPDATE questions SET image_path = ? WHERE id = ?').run(refreshed[0].image_path, questionId);

    logAudit(db, {
      adminId,
      gameId,
      action: 'QUESTION_IMAGE_UPDATED',
      details: `Updated slot ${qImgOrder} image for Question #${question.question_number}`,
    });

    const row = db.prepare('SELECT * FROM questions WHERE id = ?').get(questionId);
    return { ...row, images: refreshed };
  });

  if (oldPathToDelete && oldPathToDelete !== newImagePath) {
    deleteQuestionImage(oldPathToDelete);
  }
  return updated;
}

function deleteQuestion(gameId, questionId, adminId) {
  const db = getDb();
  const game = getGameById(gameId);
  if (!game) throw Object.assign(new Error('Game not found'), { status: 404 });
  if (game.status !== 'lobby') {
    throw Object.assign(new Error('Questions are locked once the game has started'), { status: 400 });
  }
  const existing = db.prepare('SELECT * FROM questions WHERE id = ? AND game_id = ?').get(questionId, gameId);
  if (!existing) throw Object.assign(new Error('Question not found'), { status: 404 });

  const imgs = getQuestionImages(db, questionId, existing.image_path);
  db.prepare('DELETE FROM questions WHERE id = ?').run(questionId);
  for (const img of imgs) {
    deleteQuestionImage(img.image_path);
  }
  logAudit(db, { adminId, gameId, action: 'QUESTION_DELETED', details: `Deleted Question #${existing.question_number}` });
}

function reorderQuestions(gameId, orderedQuestionIds, adminId) {
  const db = getDb();
  const game = getGameById(gameId);
  if (!game) throw Object.assign(new Error('Game not found'), { status: 404 });
  if (game.status !== 'lobby') {
    throw Object.assign(new Error('Questions are locked once the game has started'), { status: 400 });
  }
  const existing = db.prepare('SELECT id FROM questions WHERE game_id = ? ORDER BY question_number ASC').all(gameId);
  const existingIds = new Set(existing.map((r) => r.id));
  if (!Array.isArray(orderedQuestionIds) || orderedQuestionIds.length !== existing.length) {
    throw Object.assign(new Error('Invalid question order payload'), { status: 400 });
  }
  for (const qid of orderedQuestionIds) {
    if (!existingIds.has(Number(qid))) {
      throw Object.assign(new Error('Invalid question ID in order payload'), { status: 400 });
    }
  }

  withTransaction(db, () => {
    const tempStmt = db.prepare('UPDATE questions SET question_number = ? WHERE id = ?');
    orderedQuestionIds.forEach((qid, idx) => {
      tempStmt.run(-(idx + 1), Number(qid));
    });
    orderedQuestionIds.forEach((qid, idx) => {
      tempStmt.run(idx + 1, Number(qid));
    });
    logAudit(db, { adminId, gameId, action: 'QUESTIONS_REORDERED', details: `Reordered ${orderedQuestionIds.length} questions` });
  });
  return listQuestionsForAdmin(gameId);
}

function getGameReadiness(gameId) {
  const db = getDb();
  const game = getGameById(gameId);
  if (!game) throw Object.assign(new Error('Game not found'), { status: 404 });
  const questions = db
    .prepare('SELECT id, question_number, image_path, correct_answer FROM questions WHERE game_id = ? ORDER BY question_number ASC')
    .all(gameId);

  const byNum = new Map();
  for (const q of questions) {
    const imgs = getQuestionImages(db, q.id, q.image_path);
    if (imgs.length > 0 && String(q.correct_answer || '').trim()) {
      byNum.set(q.question_number, q);
    }
  }

  const missing = [];
  for (let i = 1; i <= game.total_questions; i++) {
    if (!byNum.has(i)) missing.push(i);
  }
  return {
    ready: missing.length === 0,
    readyCount: game.total_questions - missing.length,
    totalRequired: game.total_questions,
    missingNumbers: missing,
  };
}

function registerTeam({ pin, teamName, captainName, icon, existingTeamToken = null }) {
  const db = getDb();
  const cleanPin = String(pin || '').trim();
  const game = getGameByPin(cleanPin);
  if (!game) {
    throw Object.assign(new Error('Invalid 6-digit Game PIN'), { status: 404 });
  }
  if (game.status !== 'lobby') {
    throw Object.assign(new Error('This game has already started and is no longer accepting new teams'), { status: 400 });
  }
  if (!game.registration_open) {
    throw Object.assign(new Error('Team registration is currently closed by the administrator'), { status: 403 });
  }

  const cleanTeam = sanitizeText(teamName, 32).replace(/\s+/g, ' ');
  const cleanCaptain = sanitizeText(captainName, 32).replace(/\s+/g, ' ');
  if (cleanTeam.length < 2) {
    throw Object.assign(new Error('Team name must be at least 2 characters'), { status: 400 });
  }
  if (cleanCaptain.length < 2) {
    throw Object.assign(new Error('Captain name must be at least 2 characters'), { status: 400 });
  }
  if (!VALID_ICONS.has(icon)) {
    throw Object.assign(new Error('Please select a valid team icon'), { status: 400 });
  }

  // Prevent joining a second time under another active session in the same game
  if (existingTeamToken) {
    const existingHash = hashToken(existingTeamToken);
    const activeTeam = db
      .prepare('SELECT id, game_id, team_name FROM teams WHERE session_token_hash = ?')
      .get(existingHash);
    if (activeTeam && activeTeam.game_id === game.id) {
      throw Object.assign(
        new Error(`This device is already registered as "${activeTeam.team_name}".`),
        { status: 409 }
      );
    }
  }

  const normalized = normalizeTeamName(cleanTeam);

  return withTransaction(db, () => {
    const countRow = db.prepare('SELECT COUNT(*) AS cnt FROM teams WHERE game_id = ?').get(game.id);
    if (countRow.cnt >= game.max_teams) {
      throw Object.assign(new Error(`Maximum team limit (${game.max_teams}) reached for this game`), { status: 403 });
    }

    const dup = db
      .prepare('SELECT id FROM teams WHERE game_id = ? AND team_name_normalized = ?')
      .get(game.id, normalized);
    if (dup) {
      throw Object.assign(new Error('That team name is already taken in this game. Please choose another name.'), { status: 409 });
    }

    const rawToken = generateToken();
    const tokenHash = hashToken(rawToken);
    const info = db
      .prepare(
        `INSERT INTO teams (game_id, team_name, team_name_normalized, captain_name, icon, session_token_hash, connected)
         VALUES (?, ?, ?, ?, ?, ?, 0)`
      )
      .run(game.id, cleanTeam, normalized, cleanCaptain, icon, tokenHash);

    const team = db
      .prepare('SELECT id, game_id, team_name, captain_name, icon, connected, joined_at FROM teams WHERE id = ?')
      .get(Number(info.lastInsertRowid));

    return { team, game, token: rawToken };
  });
}

function listTeamsForGame(gameId) {
  const db = getDb();
  return db
    .prepare(
      'SELECT id, game_id, team_name, captain_name, icon, connected, joined_at, last_seen_at FROM teams WHERE game_id = ? ORDER BY joined_at ASC'
    )
    .all(gameId);
}

function removeTeam(gameId, teamId, adminId) {
  const db = getDb();
  const team = db.prepare('SELECT id, team_name FROM teams WHERE id = ? AND game_id = ?').get(teamId, gameId);
  if (!team) throw Object.assign(new Error('Team not found'), { status: 404 });
  db.prepare('DELETE FROM teams WHERE id = ?').run(teamId);
  logAudit(db, { adminId, gameId, action: 'TEAM_REMOVED', details: `Removed team "${team.team_name}"` });
  return team;
}

function setRegistrationOpen(gameId, open, adminId) {
  const db = getDb();
  const game = getGameById(gameId);
  if (!game) throw Object.assign(new Error('Game not found'), { status: 404 });
  if (game.status !== 'lobby') {
    throw Object.assign(new Error('Cannot change registration after game has started'), { status: 400 });
  }
  const flag = open ? 1 : 0;
  db.prepare('UPDATE games SET registration_open = ? WHERE id = ?').run(flag, gameId);
  logAudit(db, { adminId, gameId, action: flag ? 'REGISTRATION_OPENED' : 'REGISTRATION_CLOSED', details: '' });
  return getGameById(gameId);
}

/**
 * NEVER selects correct_answer or accepted_answers. Safe for player clients.
 */
function getSafeQuestionForPlayer(gameId, questionNumber) {
  const db = getDb();
  const q =
    db
      .prepare('SELECT id, game_id, question_number, image_path, hint FROM questions WHERE game_id = ? AND question_number = ?')
      .get(gameId, questionNumber) || null;
  if (!q) return null;
  const images = getQuestionImages(db, q.id, q.image_path).map((img) => ({
    image_path: img.image_path,
    image_order: img.image_order,
  }));
  return {
    ...q,
    image_path: images[0] ? images[0].image_path : q.image_path,
    images,
  };
}

function submitTeamAnswer({ teamId, gameId, questionNumber, answerText }) {
  const db = getDb();
  const openCheck = timer.isSubmissionOpen(gameId, questionNumber);
  if (!openCheck.ok) {
    throw Object.assign(new Error(openCheck.reason), { status: 400 });
  }

  const question = db
    .prepare('SELECT id, correct_answer FROM questions WHERE game_id = ? AND question_number = ?')
    .get(gameId, questionNumber);
  if (!question) {
    throw Object.assign(new Error('Question not found'), { status: 404 });
  }

  const cleanAnswer = sanitizeText(answerText, 140);
  if (!cleanAnswer) {
    throw Object.assign(new Error('Please enter an answer before submitting'), { status: 400 });
  }

  const game = db.prepare('SELECT points_per_correct FROM games WHERE id = ?').get(gameId);
  const alts = db
    .prepare('SELECT accepted_answer FROM accepted_answers WHERE question_id = ?')
    .all(question.id)
    .map((r) => r.accepted_answer);

  const evalRes = evaluateAnswer({
    submittedAnswer: cleanAnswer,
    correctAnswer: question.correct_answer,
    acceptedAlternatives: alts,
    pointsPerCorrect: game ? game.points_per_correct : 5,
  });

  try {
    db.prepare(
      `INSERT INTO submissions (team_id, question_id, submitted_answer, automatic_result, final_result, points, admin_review_status)
       VALUES (?, ?, ?, ?, ?, ?, 'auto')`
    ).run(teamId, question.id, cleanAnswer, evalRes.result, evalRes.result, evalRes.points);
  } catch (err) {
    if (String(err.message || '').includes('UNIQUE')) {
      throw Object.assign(new Error('Your team has already submitted an answer for this question'), { status: 409 });
    }
    throw err;
  }

  return {
    questionNumber,
    submitted: true,
    submittedAt: new Date().toISOString(),
  };
}

function startGame(gameId, adminId, timerCallbacks) {
  const db = getDb();
  const game = getGameById(gameId);
  if (!game) throw Object.assign(new Error('Game not found'), { status: 404 });
  if (game.status !== 'lobby') {
    throw Object.assign(new Error('Game has already started'), { status: 400 });
  }
  const readiness = getGameReadiness(gameId);
  if (!readiness.ready) {
    throw Object.assign(
      new Error(`Cannot start: ${readiness.readyCount}/${readiness.totalRequired} questions ready. Missing: #${readiness.missingNumbers.join(', #')}`),
      { status: 400 }
    );
  }

  withTransaction(db, () => {
    db.prepare(
      `UPDATE games
       SET status = 'active', registration_open = 0, current_question = 1, started_at = datetime('now')
       WHERE id = ?`
    ).run(gameId);
    logAudit(db, { adminId, gameId, action: 'GAME_STARTED', details: `Started game with Q1/${game.total_questions}` });
  });

  const snap = timer.startQuestionTimer(gameId, 1, game.timer_duration, timerCallbacks);
  return { game: getGameById(gameId), timer: snap, question: getSafeQuestionForPlayer(gameId, 1) };
}

function startNextQuestion(gameId, adminId, timerCallbacks) {
  const db = getDb();
  const game = getGameById(gameId);
  if (!game) throw Object.assign(new Error('Game not found'), { status: 404 });
  if (game.status !== 'active') {
    throw Object.assign(new Error('Game is not active'), { status: 400 });
  }
  const state = timer.getRuntimeState(gameId);
  if (state && (state.phase === 'running' || state.phase === 'paused')) {
    throw Object.assign(new Error('Lock or finish the current question before advancing'), { status: 400 });
  }
  const nextNum = (game.current_question || 0) + 1;
  if (nextNum > game.total_questions) {
    throw Object.assign(new Error('All questions have been completed. Click Complete Game instead.'), { status: 400 });
  }

  db.prepare('UPDATE games SET current_question = ? WHERE id = ?').run(nextNum, gameId);
  logAudit(db, { adminId, gameId, action: 'QUESTION_STARTED', details: `Started Question #${nextNum}` });

  const snap = timer.startQuestionTimer(gameId, nextNum, game.timer_duration, timerCallbacks);
  return { game: getGameById(gameId), timer: snap, question: getSafeQuestionForPlayer(gameId, nextNum) };
}

function completeGame(gameId, adminId) {
  const db = getDb();
  const game = getGameById(gameId);
  if (!game) throw Object.assign(new Error('Game not found'), { status: 404 });
  if (game.status === 'completed') return game;
  if (game.status !== 'active') {
    throw Object.assign(new Error('Only an active game can be completed'), { status: 400 });
  }
  if (game.current_question < game.total_questions) {
    throw Object.assign(
      new Error(`Cannot complete yet: only on question ${game.current_question} of ${game.total_questions}`),
      { status: 400 }
    );
  }
  const state = timer.getRuntimeState(gameId);
  if (state && (state.phase === 'running' || state.phase === 'paused')) {
    timer.lockQuestionTimer(gameId, 'complete');
  }

  db.prepare("UPDATE games SET status = 'completed', completed_at = datetime('now') WHERE id = ?").run(gameId);
  recalculateGameScores(gameId, adminId);
  logAudit(db, { adminId, gameId, action: 'GAME_COMPLETED', details: 'All questions completed' });
  return getGameById(gameId);
}

function revealAnswers(gameId, adminId) {
  const db = getDb();
  const game = getGameById(gameId);
  if (!game) throw Object.assign(new Error('Game not found'), { status: 404 });
  if (game.status !== 'completed') {
    throw Object.assign(new Error('Complete all questions before revealing answers'), { status: 400 });
  }
  recalculateGameScores(gameId, adminId);
  db.prepare("UPDATE games SET answers_revealed = 1, revealed_at = datetime('now') WHERE id = ?").run(gameId);
  logAudit(db, { adminId, gameId, action: 'ANSWERS_REVEALED', details: 'Official answers and final leaderboard published' });
  return getGameById(gameId);
}

function restartGame(gameId, adminId, { clearTeams = false } = {}) {
  const db = getDb();
  const game = getGameById(gameId);
  if (!game) throw Object.assign(new Error('Game not found'), { status: 404 });

  withTransaction(db, () => {
    db.prepare(
      `DELETE FROM score_adjustments WHERE team_id IN (SELECT id FROM teams WHERE game_id = ?)`
    ).run(gameId);
    db.prepare(
      `DELETE FROM submissions WHERE team_id IN (SELECT id FROM teams WHERE game_id = ?)`
    ).run(gameId);
    db.prepare('DELETE FROM timer_history WHERE game_id = ?').run(gameId);
    if (clearTeams) {
      db.prepare('DELETE FROM teams WHERE game_id = ?').run(gameId);
    }
    db.prepare(
      `UPDATE games
       SET status = 'lobby', current_question = 0, registration_open = 1, answers_revealed = 0,
           started_at = NULL, completed_at = NULL, revealed_at = NULL
       WHERE id = ?`
    ).run(gameId);
    timer.resetRuntimeState(gameId);
    logAudit(db, {
      adminId,
      gameId,
      action: 'GAME_RESTARTED',
      details: clearTeams ? 'Game reset to lobby (teams cleared)' : 'Game reset to lobby (teams retained)',
    });
  });

  return getGameById(gameId);
}

function getLiveControlSnapshot(gameId) {
  const db = getDb();
  const game = getGameById(gameId);
  if (!game) return null;

  const teams = listTeamsForGame(gameId);
  const timerSnap = timer.getTimerSnapshot(gameId);
  const leaderboard = computeLeaderboard(gameId);
  const scoreMap = new Map(leaderboard.map((l) => [l.team_id, l.total_score]));

  let currentQuestion = null;
  let submissionsByTeam = new Map();

  if (game.current_question > 0) {
    currentQuestion = db
      .prepare('SELECT * FROM questions WHERE game_id = ? AND question_number = ?')
      .get(gameId, game.current_question);
    if (currentQuestion) {
      const alts = db
        .prepare('SELECT accepted_answer FROM accepted_answers WHERE question_id = ? ORDER BY id ASC')
        .all(currentQuestion.id)
        .map((r) => r.accepted_answer);
      const images = getQuestionImages(db, currentQuestion.id, currentQuestion.image_path);
      currentQuestion = {
        ...currentQuestion,
        image_path: images[0] ? images[0].image_path : currentQuestion.image_path,
        images,
        accepted_answers: alts,
      };

      const subs = db
        .prepare('SELECT * FROM submissions WHERE question_id = ?')
        .all(currentQuestion.id);
      submissionsByTeam = new Map(subs.map((s) => [s.team_id, s]));
    }
  }

  const teamRows = teams.map((t) => {
    const sub = submissionsByTeam.get(t.id) || null;
    return {
      ...t,
      connected: Boolean(t.connected),
      total_score: scoreMap.get(t.id) || 0,
      submission: sub
        ? {
            id: sub.id,
            submitted_answer: sub.submitted_answer,
            automatic_result: sub.automatic_result,
            final_result: sub.final_result,
            points: sub.points,
            submitted_at: sub.submitted_at,
            admin_review_status: sub.admin_review_status,
          }
        : null,
    };
  });

  return {
    game,
    timer: timerSnap,
    currentQuestion,
    teams: teamRows,
    submittedCount: submissionsByTeam.size,
  };
}

function getAllSubmissionsForReview(gameId) {
  const db = getDb();
  const questions = listQuestionsForAdmin(gameId);
  const teams = listTeamsForGame(gameId);
  const subs = db
    .prepare(
      `SELECT s.*, q.question_number
       FROM submissions s
       JOIN questions q ON q.id = s.question_id
       WHERE q.game_id = ?`
    )
    .all(gameId);

  const subLookup = new Map();
  for (const s of subs) {
    subLookup.set(`${s.team_id}:${s.question_id}`, s);
  }

  const rows = [];
  for (const q of questions) {
    for (const t of teams) {
      const s = subLookup.get(`${t.id}:${q.id}`) || null;
      rows.push({
        question_id: q.id,
        question_number: q.question_number,
        correct_answer: q.correct_answer,
        team_id: t.id,
        team_name: t.team_name,
        icon: t.icon,
        submitted_answer: s ? s.submitted_answer : '',
        automatic_result: s ? s.automatic_result : 'empty',
        final_result: s ? s.final_result : 'empty',
        points: s ? s.points : 0,
        admin_review_status: s ? s.admin_review_status : 'auto',
        submitted_at: s ? s.submitted_at : null,
      });
    }
  }
  return rows;
}

function getPublicResultsByPin(pin) {
  const game = getGameByPin(pin);
  if (!game) {
    throw Object.assign(new Error('Game not found'), { status: 404 });
  }
  if (!game.answers_revealed) {
    return {
      revealed: false,
      game: {
        game_name: game.game_name,
        game_pin: game.game_pin,
        status: game.status,
        answers_revealed: false,
      },
    };
  }

  const leaderboard = computeLeaderboard(game.id);
  const answers = listQuestionsForAdmin(game.id).map((q) => ({
    question_number: q.question_number,
    image_path: q.image_path,
    images: q.images,
    correct_answer: q.correct_answer,
    accepted_answers: q.accepted_answers,
    hint: q.hint,
  }));

  return {
    revealed: true,
    game: {
      game_name: game.game_name,
      game_pin: game.game_pin,
      status: game.status,
      total_questions: game.total_questions,
      points_per_correct: game.points_per_correct,
      max_score: game.total_questions * game.points_per_correct,
      answers_revealed: true,
      revealed_at: game.revealed_at,
    },
    leaderboard,
    answers,
  };
}

function buildResultsCsv(gameId) {
  const game = getGameById(gameId);
  if (!game) throw Object.assign(new Error('Game not found'), { status: 404 });
  const leaderboard = computeLeaderboard(gameId);

  const escapeCsv = (val) => {
    const s = String(val ?? '');
    if (/[",\n\r]/.test(s)) return '"' + s.replace(/"/g, '""') + '"';
    return s;
  };

  const lines = [
    ['Rank', 'Team Name', 'Captain', 'Icon', 'Correct', 'Wrong', 'Unanswered', 'Final Score', 'Max Score'].join(','),
  ];
  for (const row of leaderboard) {
    lines.push(
      [
        row.rank,
        escapeCsv(row.team_name),
        escapeCsv(row.captain_name),
        escapeCsv(row.icon),
        row.correct_count,
        row.wrong_count,
        row.unanswered_count,
        row.total_score,
        row.max_score,
      ].join(',')
    );
  }
  return lines.join('\r\n');
}

module.exports = {
  VALID_ICONS,
  sanitizeText,
  normalizeTeamName,
  generateUniqueGamePin,
  generateJoinQr,
  createGame,
  listGames,
  getGameById,
  getGameByPin,
  listQuestionsForAdmin,
  getQuestionImages,
  saveQuestion,
  deleteQuestion,
  deleteQuestionImageById,
  replaceQuestionImageAtOrder,
  reorderQuestions,
  getGameReadiness,
  registerTeam,
  listTeamsForGame,
  removeTeam,
  setRegistrationOpen,
  getSafeQuestionForPlayer,
  submitTeamAnswer,
  startGame,
  startNextQuestion,
  completeGame,
  revealAnswers,
  restartGame,
  getLiveControlSnapshot,
  getAllSubmissionsForReview,
  getPublicResultsByPin,
  buildResultsCsv,
};
