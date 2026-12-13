(function () {
  'use strict';

  const form = document.getElementById('create-game-form');
  const errBox = document.getElementById('create-error');
  const btn = document.getElementById('create-submit-btn');
  const tbody = document.getElementById('games-list-tbody');

  let adminCtx = null;

  function renderGamesTable(games) {
    if (!games || games.length === 0) {
      tbody.innerHTML = '<tr><td colspan="5" class="text-center text-muted">No games yet.</td></tr>';
      return;
    }
    tbody.innerHTML = games
      .map(
        (g) =>
          '<tr>' +
          '<td class="mono text-accent" style="font-weight:800;">' +
          PixelApp.escapeHtml(g.game_pin) +
          '</td>' +
          '<td>' +
          PixelApp.escapeHtml(g.game_name) +
          '<div class="text-muted" style="font-size:0.78rem;">' +
          g.question_count +
          '/' +
          g.total_questions +
          ' Qs</div></td>' +
          '<td>' +
          PixelApp.formatStatusBadge(g.status) +
          '</td>' +
          '<td class="mono">' +
          g.team_count +
          '/' +
          g.max_teams +
          '</td>' +
          '<td><a href="/admin/questions.html?gameId=' +
          g.id +
          '" class="btn btn-secondary btn-sm">Open</a></td>' +
          '</tr>'
      )
      .join('');
  }

  AdminApp.initAdminPage('create-game').then((ctx) => {
    if (!ctx) return;
    adminCtx = ctx;
    renderGamesTable(ctx.games);
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errBox.classList.add('hidden');
    btn.disabled = true;
    btn.textContent = 'Creating...';

    try {
      const res = await PixelApp.apiFetch('/api/admin/games', {
        method: 'POST',
        body: {
          gameName: document.getElementById('game-name').value.trim(),
          totalQuestions: Number(document.getElementById('total-questions').value),
          timerDuration: Number(document.getElementById('timer-duration').value),
          pointsPerCorrect: Number(document.getElementById('points-correct').value),
          maxTeams: Number(document.getElementById('max-teams').value),
        },
      });
      if (adminCtx) {
        adminCtx.setActiveGameId(res.game.id);
      }
      PixelApp.showToast('Game created! PIN: ' + res.game.game_pin, 'success');
      window.location.href = '/admin/questions.html?gameId=' + res.game.id;
    } catch (err) {
      errBox.textContent = err.message || 'Could not create game';
      errBox.classList.remove('hidden');
      btn.disabled = false;
      btn.textContent = 'Generate Game PIN & QR';
    }
  });
})();
