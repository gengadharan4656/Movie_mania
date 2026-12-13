'use strict';

const { DatabaseSync } = require('node:sqlite');
const bcrypt = require('bcryptjs');
const path = require('path');
const fs = require('fs');
const { DB_PATH, DEFAULT_ADMIN_USERNAME, DEFAULT_ADMIN_PASSWORD } = require('./config');

let dbInstance = null;

const SCHEMA_SQL = `
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;
PRAGMA busy_timeout = 5000;

CREATE TABLE IF NOT EXISTS admins (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS admin_sessions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  admin_id INTEGER NOT NULL,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (admin_id) REFERENCES admins(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS games (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game_pin TEXT NOT NULL UNIQUE,
  game_name TEXT NOT NULL DEFAULT 'PIXEL CHALLENGE',
  status TEXT NOT NULL DEFAULT 'lobby' CHECK (status IN ('lobby', 'active', 'completed')),
  current_question INTEGER NOT NULL DEFAULT 0,
  total_questions INTEGER NOT NULL DEFAULT 20,
  timer_duration INTEGER NOT NULL DEFAULT 30,
  points_per_correct INTEGER NOT NULL DEFAULT 5,
  max_teams INTEGER NOT NULL DEFAULT 50,
  registration_open INTEGER NOT NULL DEFAULT 1,
  answers_revealed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  started_at TEXT,
  completed_at TEXT,
  revealed_at TEXT
);

CREATE TABLE IF NOT EXISTS questions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game_id INTEGER NOT NULL,
  question_number INTEGER NOT NULL,
  image_path TEXT NOT NULL DEFAULT '',
  correct_answer TEXT NOT NULL,
  hint TEXT DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (game_id) REFERENCES games(id) ON DELETE CASCADE,
  UNIQUE (game_id, question_number)
);

CREATE TABLE IF NOT EXISTS question_images (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  question_id INTEGER NOT NULL,
  image_path TEXT NOT NULL,
  image_order INTEGER NOT NULL CHECK (image_order BETWEEN 1 AND 4),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE,
  UNIQUE (question_id, image_order)
);

CREATE TABLE IF NOT EXISTS accepted_answers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  question_id INTEGER NOT NULL,
  accepted_answer TEXT NOT NULL,
  FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE,
  UNIQUE (question_id, accepted_answer)
);

CREATE TABLE IF NOT EXISTS teams (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game_id INTEGER NOT NULL,
  team_name TEXT NOT NULL,
  team_name_normalized TEXT NOT NULL,
  captain_name TEXT NOT NULL,
  icon TEXT NOT NULL,
  session_token_hash TEXT NOT NULL UNIQUE,
  connected INTEGER NOT NULL DEFAULT 0,
  joined_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (game_id) REFERENCES games(id) ON DELETE CASCADE,
  UNIQUE (game_id, team_name_normalized)
);

CREATE TABLE IF NOT EXISTS submissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  team_id INTEGER NOT NULL,
  question_id INTEGER NOT NULL,
  submitted_answer TEXT NOT NULL DEFAULT '',
  automatic_result TEXT NOT NULL CHECK (automatic_result IN ('correct', 'incorrect', 'empty', 'late')),
  final_result TEXT NOT NULL CHECK (final_result IN ('correct', 'incorrect', 'empty', 'late')),
  points INTEGER NOT NULL DEFAULT 0,
  submitted_at TEXT NOT NULL DEFAULT (datetime('now')),
  admin_review_status TEXT NOT NULL DEFAULT 'auto' CHECK (admin_review_status IN ('auto', 'overridden')),
  FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE CASCADE,
  FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE,
  UNIQUE (team_id, question_id)
);

CREATE TABLE IF NOT EXISTS score_adjustments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  team_id INTEGER NOT NULL,
  question_id INTEGER NOT NULL,
  previous_result TEXT NOT NULL,
  new_result TEXT NOT NULL,
  previous_points INTEGER NOT NULL,
  new_points INTEGER NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  admin_id INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (team_id) REFERENCES teams(id) ON DELETE CASCADE,
  FOREIGN KEY (question_id) REFERENCES questions(id) ON DELETE CASCADE,
  FOREIGN KEY (admin_id) REFERENCES admins(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS game_runtime_state (
  game_id INTEGER PRIMARY KEY,
  question_number INTEGER NOT NULL DEFAULT 0,
  phase TEXT NOT NULL DEFAULT 'idle' CHECK (phase IN ('idle', 'running', 'paused', 'locked')),
  question_started_at INTEGER,
  question_deadline_at INTEGER,
  paused_remaining_ms INTEGER,
  updated_at INTEGER NOT NULL DEFAULT 0,
  FOREIGN KEY (game_id) REFERENCES games(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS timer_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  game_id INTEGER NOT NULL,
  question_number INTEGER NOT NULL,
  event_type TEXT NOT NULL,
  remaining_ms INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (game_id) REFERENCES games(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  admin_id INTEGER,
  game_id INTEGER,
  action TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (admin_id) REFERENCES admins(id) ON DELETE SET NULL,
  FOREIGN KEY (game_id) REFERENCES games(id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS idx_games_pin ON games(game_pin);
CREATE INDEX IF NOT EXISTS idx_games_status ON games(status);
CREATE INDEX IF NOT EXISTS idx_questions_game_num ON questions(game_id, question_number);
CREATE INDEX IF NOT EXISTS idx_question_images_q ON question_images(question_id, image_order);
CREATE INDEX IF NOT EXISTS idx_accepted_answers_q ON accepted_answers(question_id);
CREATE INDEX IF NOT EXISTS idx_teams_game ON teams(game_id);
CREATE INDEX IF NOT EXISTS idx_teams_token ON teams(session_token_hash);
CREATE INDEX IF NOT EXISTS idx_submissions_team ON submissions(team_id);
CREATE INDEX IF NOT EXISTS idx_submissions_question ON submissions(question_id);
CREATE INDEX IF NOT EXISTS idx_score_adjustments_team_q ON score_adjustments(team_id, question_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_game ON audit_logs(game_id, created_at);
`;

function migrateQuestionImages(db) {
  db.exec(`
    INSERT OR IGNORE INTO question_images (question_id, image_path, image_order)
    SELECT q.id, q.image_path, 1
    FROM questions q
    WHERE q.image_path IS NOT NULL
      AND TRIM(q.image_path) != ''
      AND NOT EXISTS (
        SELECT 1 FROM question_images qi WHERE qi.question_id = q.id
      );
  `);
}

function initDatabase(customPath) {
  const targetPath = customPath || DB_PATH;
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  const db = new DatabaseSync(targetPath);
  db.exec(SCHEMA_SQL);
  migrateQuestionImages(db);
  seedDefaultAdmin(db);
  dbInstance = db;
  return db;
}

function getDb() {
  if (!dbInstance) {
    return initDatabase();
  }
  return dbInstance;
}

function closeDb() {
  if (dbInstance) {
    try {
      dbInstance.close();
    } catch (_) {
      // ignore close errors
    }
    dbInstance = null;
  }
}

function seedDefaultAdmin(db) {
  const row = db.prepare('SELECT COUNT(*) AS cnt FROM admins').get();
  if (row && row.cnt === 0) {
    const hash = bcrypt.hashSync(DEFAULT_ADMIN_PASSWORD, 10);
    db.prepare('INSERT INTO admins (username, password_hash) VALUES (?, ?)').run(
      DEFAULT_ADMIN_USERNAME.trim().toLowerCase(),
      hash
    );
  }
}

function withTransaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch (_) {
      // ignore rollback error
    }
    throw err;
  }
}

function logAudit(db, { adminId = null, gameId = null, action, details = '' }) {
  db.prepare(
    'INSERT INTO audit_logs (admin_id, game_id, action, details) VALUES (?, ?, ?, ?)'
  ).run(adminId, gameId, action, typeof details === 'string' ? details : JSON.stringify(details));
}

module.exports = {
  initDatabase,
  getDb,
  closeDb,
  migrateQuestionImages,
  withTransaction,
  logAudit,
};
