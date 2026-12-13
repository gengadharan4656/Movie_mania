(function () {
  'use strict';

  const connBadge = document.getElementById('conn-badge');
  const gameNameEl = document.getElementById('lobby-game-name');
  const avatarEl = document.getElementById('lobby-team-avatar');
  const welcomeEl = document.getElementById('lobby-welcome');
  const captainEl = document.getElementById('lobby-captain-line');
  const pinEl = document.getElementById('lobby-pin');
  const countEl = document.getElementById('lobby-team-count');
  const totalQEl = document.getElementById('lobby-total-q');

  function applySessionState(data) {
    if (!data || !data.authenticated) {
      window.location.href = '/player/join.html';
      return;
    }
    if (data.game.status === 'active') {
      window.location.href = '/player/game.html';
      return;
    }
    if (data.game.status === 'completed') {
      if (data.game.answers_revealed) {
        window.location.href = '/results/leaderboard.html?pin=' + encodeURIComponent(data.game.game_pin);
      } else {
        window.location.href = '/player/game.html';
      }
      return;
    }
    gameNameEl.textContent = data.game.game_name;
    avatarEl.innerHTML = PixelIcons.renderIconSvg(data.team.icon, 'team-avatar-lg');
    welcomeEl.textContent = 'WELCOME, TEAM ' + data.team.team_name.toUpperCase() + '!';
    captainEl.textContent = 'Captain: ' + data.team.captain_name;
    pinEl.textContent = data.game.game_pin;
    countEl.textContent = String(data.teamCount || 0);
    totalQEl.textContent = String(data.game.total_questions || 20);
  }

  PixelApp.apiFetch('/api/player/session')
    .then(applySessionState)
    .catch(() => {
      window.location.href = '/player/join.html';
    });

  const socket = io({ auth: { role: 'team' } });

  socket.on('connect', () => {
    connBadge.className = 'badge badge-success';
    connBadge.innerHTML = '<span class="dot dot-success"></span> Connected';
  });

  socket.on('disconnect', () => {
    connBadge.className = 'badge badge-error';
    connBadge.innerHTML = '<span class="dot dot-error"></span> Reconnecting...';
  });

  socket.on('team:state', (state) => {
    if (state && state.game) {
      applySessionState({ authenticated: true, ...state });
    }
  });

  socket.on('lobby:updated', (payload) => {
    if (payload && typeof payload.teamCount === 'number') {
      countEl.textContent = String(payload.teamCount);
    }
  });

  socket.on('game:started', () => {
    window.location.href = '/player/game.html';
  });

  socket.on('question:started', () => {
    window.location.href = '/player/game.html';
  });

  socket.on('team:removed', (payload) => {
    alert((payload && payload.message) || 'Your team was removed from the game.');
    PixelApp.apiFetch('/api/player/leave', { method: 'POST' }).finally(() => {
      window.location.href = '/player/join.html';
    });
  });
})();
