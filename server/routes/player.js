'use strict';

const express = require('express');
const { getDb } = require('../database');
const {
  TEAM_COOKIE,
  setSessionCookie,
  clearSessionCookie,
  verifyTeamToken,
  requireTeam,
  joinLimiter,
} = require('../auth');
const gameService = require('../game');
const timer = require('../timer');

function createPlayerRouter(socketManager) {
  const router = express.Router();

  router.get('/validate-pin', joinLimiter, (req, res, next) => {
    try {
      const pin = String(req.query.pin || '').trim();
      if (!/^\d{6}$/.test(pin)) {
        return res.status(400).json({ error: 'Game PIN must be a 6-digit number' });
      }
      const game = gameService.getGameByPin(pin);
      if (!game) {
        return res.status(404).json({ error: 'No game found with that PIN' });
      }
      if (game.status !== 'lobby') {
        return res.status(400).json({ error: 'This game has already started' });
      }
      if (!game.registration_open) {
        return res.status(403).json({ error: 'Registration is currently closed by the administrator' });
      }
      const teams = gameService.listTeamsForGame(game.id);
      if (teams.length >= game.max_teams) {
        return res.status(403).json({ error: 'Maximum number of teams reached' });
      }
      res.json({
        valid: true,
        game: {
          game_name: game.game_name,
          game_pin: game.game_pin,
          total_questions: game.total_questions,
          timer_duration: game.timer_duration,
          max_teams: game.max_teams,
          team_count: teams.length,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/register', joinLimiter, (req, res, next) => {
    try {
      const { pin, teamName, captainName, icon } = req.body || {};
      const existingToken = req.cookies && req.cookies[TEAM_COOKIE];
      const result = gameService.registerTeam({
        pin,
        teamName,
        captainName,
        icon,
        existingTeamToken: existingToken,
      });

      setSessionCookie(res, TEAM_COOKIE, result.token);
      socketManager.notifyTeamJoined(result.game.id, result.team);

      res.status(201).json({
        team: result.team,
        game: {
          id: result.game.id,
          game_name: result.game.game_name,
          game_pin: result.game.game_pin,
          total_questions: result.game.total_questions,
          timer_duration: result.game.timer_duration,
          status: result.game.status,
        },
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/session', (req, res) => {
    const token = req.cookies && req.cookies[TEAM_COOKIE];
    const team = verifyTeamToken(token);
    if (!team) {
      return res.json({ authenticated: false });
    }
    const teams = gameService.listTeamsForGame(team.game_id);
    const timerSnap = timer.getTimerSnapshot(team.game_id);
    let question = null;
    let hasSubmitted = false;

    if (team.game_status === 'active' && team.current_question > 0) {
      question = gameService.getSafeQuestionForPlayer(team.game_id, team.current_question);
      if (question) {
        const sub = getDb()
          .prepare('SELECT id FROM submissions WHERE team_id = ? AND question_id = ?')
          .get(team.id, question.id);
        hasSubmitted = Boolean(sub);
      }
    }

    res.json({
      authenticated: true,
      team: {
        id: team.id,
        team_name: team.team_name,
        captain_name: team.captain_name,
        icon: team.icon,
      },
      game: {
        id: team.game_id,
        game_pin: team.game_pin,
        game_name: team.game_name,
        status: team.game_status,
        total_questions: team.total_questions,
        timer_duration: team.timer_duration,
        current_question: team.current_question,
        answers_revealed: Boolean(team.answers_revealed),
      },
      teamCount: teams.length,
      question,
      hasSubmitted,
      timer: timerSnap,
    });
  });

  router.post('/leave', (req, res) => {
    clearSessionCookie(res, TEAM_COOKIE);
    res.json({ ok: true });
  });

  router.post('/submit', requireTeam, (req, res, next) => {
    try {
      const qNum = parseInt(req.body && req.body.questionNumber, 10);
      const answer = req.body && req.body.answer;
      const result = gameService.submitTeamAnswer({
        teamId: req.team.id,
        gameId: req.team.game_id,
        questionNumber: qNum,
        answerText: answer,
      });
      socketManager.emitAdminSnapshot(req.team.game_id);
      res.json({ ok: true, ...result });
    } catch (err) {
      next(err);
    }
  });

  router.get('/results/:pin', (req, res, next) => {
    try {
      const pin = String(req.params.pin || '').trim();
      if (!/^\d{6}$/.test(pin)) {
        return res.status(400).json({ error: 'Invalid 6-digit Game PIN' });
      }
      const data = gameService.getPublicResultsByPin(pin);
      if (!data.revealed) {
        return res.status(403).json(data);
      }
      res.json(data);
    } catch (err) {
      next(err);
    }
  });

  return router;
}

module.exports = {
  createPlayerRouter,
};
