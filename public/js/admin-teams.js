(function () {
  'use strict';

  const tbody = document.getElementById('teams-tbody');
  const countEl = document.getElementById('teams-count');
  const maxEl = document.getElementById('teams-max');
  const regBadge = document.getElementById('reg-status-label');
  const toggleBtn = document.getElementById('toggle-reg-btn');

  let currentGameId = null;
  let currentGame = null;
  let socket = null;

  function renderTeams(data) {
    currentGame = data.game;
    const teams = data.teams || [];

    countEl.textContent = String(teams.length);
    maxEl.textContent = String(currentGame.max_teams);

    if (currentGame.status !== 'lobby') {
      regBadge.className = 'badge badge-muted';
      regBadge.textContent = 'Locked (Game Started)';
      toggleBtn.disabled = true;
      toggleBtn.textContent = 'Registration Locked';
    } else if (currentGame.registration_open) {
      regBadge.className = 'badge badge-success';
      regBadge.textContent = 'Open';
      toggleBtn.disabled = false;
      toggleBtn.textContent = 'Close Registration';
    } else {
      regBadge.className = 'badge badge-error';
      regBadge.textContent = 'Closed';
      toggleBtn.disabled = false;
      toggleBtn.textContent = 'Reopen Registration';
    }

    if (teams.length === 0) {
      tbody.innerHTML = '<tr><td colspan="6" class="text-center text-muted">No teams have registered yet.</td></tr>';
      return;
    }

    tbody.innerHTML = teams
      .map((t) => {
        const iconObj = PixelIcons.getIcon(t.icon);
        const conn = t.connected
          ? '<span class="badge badge-success"><span class="dot dot-success"></span> Connected</span>'
          : '<span class="badge badge-error"><span class="dot dot-error"></span> Disconnected</span>';
        return (
          '<tr>' +
          '<td><div class="flex items-center gap-1">' +
          PixelIcons.renderIconSvg(t.icon) +
          '<span class="text-muted" style="font-size:0.8rem;">' +
          PixelApp.escapeHtml(iconObj.label) +
          '</span></div></td>' +
          '<td><strong>' +
          PixelApp.escapeHtml(t.team_name) +
          '</strong></td>' +
          '<td class="text-muted">' +
          PixelApp.escapeHtml(t.captain_name) +
          '</td>' +
          '<td>' +
          conn +
          '</td>' +
          '<td class="text-muted mono" style="font-size:0.8rem;">' +
          PixelApp.escapeHtml(t.joined_at) +
          '</td>' +
          '<td><button type="button" class="btn btn-danger btn-sm" data-remove="' +
          t.id +
          '" data-name="' +
          PixelApp.escapeHtml(t.team_name) +
          '">Remove</button></td>' +
          '</tr>'
        );
      })
      .join('');
  }

  async function loadTeams(gameId) {
    currentGameId = gameId;
    if (!gameId) {
      tbody.innerHTML = '<tr><td colspan="6" class="text-center text-muted">No game selected.</td></tr>';
      toggleBtn.disabled = true;
      return;
    }
    const data = await PixelApp.apiFetch('/api/admin/games/' + gameId + '/teams');
    renderTeams(data);
    if (socket) socket.emit('admin:watch', { gameId });
  }

  toggleBtn.addEventListener('click', async () => {
    if (!currentGame) return;
    try {
      await PixelApp.apiFetch('/api/admin/games/' + currentGameId + '/registration', {
        method: 'POST',
        body: { open: !currentGame.registration_open },
      });
      await loadTeams(currentGameId);
      PixelApp.showToast('Registration updated', 'success');
    } catch (err) {
      PixelApp.showToast(err.message, 'error');
    }
  });

  tbody.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-remove]');
    if (!btn) return;
    const teamId = btn.getAttribute('data-remove');
    const name = btn.getAttribute('data-name');
    if (!confirm('Remove team "' + name + '" from this game?')) return;
    try {
      await PixelApp.apiFetch('/api/admin/games/' + currentGameId + '/teams/' + teamId, {
        method: 'DELETE',
      });
      PixelApp.showToast('Team removed', 'success');
      await loadTeams(currentGameId);
    } catch (err) {
      PixelApp.showToast(err.message, 'error');
    }
  });

  AdminApp.initAdminPage('teams', loadTeams).then((ctx) => {
    if (!ctx) return;
    socket = io({ auth: { role: 'admin' } });
    socket.on('admin:state', () => {
      if (currentGameId) loadTeams(currentGameId).catch(() => {});
    });
    loadTeams(ctx.activeGameId).catch((err) => PixelApp.showToast(err.message, 'error'));
  });
})();
