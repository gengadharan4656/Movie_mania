(function () {
  'use strict';

  let currentGameId = null;
  let socket = null;

  const noGameBanner = document.getElementById('no-game-banner');
  const dashContent = document.getElementById('dashboard-content');

  const mTotalTeams = document.getElementById('m-total-teams');
  const mConnected = document.getElementById('m-connected-teams');
  const mCurrentQ = document.getElementById('m-current-q');
  const mGameStatus = document.getElementById('m-game-status');
  const mSubmissions = document.getElementById('m-submissions');
  const mLeading = document.getElementById('m-leading-team');
  const qReadyCount = document.getElementById('q-ready-count');

  const dashPin = document.getElementById('dash-pin');
  const dashQr = document.getElementById('dash-qr');
  const dashJoinUrl = document.getElementById('dash-join-url');
  const dashLanNote = document.getElementById('dash-lan-note');
  const copyBtn = document.getElementById('copy-join-url-btn');
  const teamsTbody = document.getElementById('dash-teams-tbody');

  copyBtn.addEventListener('click', () => {
    navigator.clipboard.writeText(dashJoinUrl.value).then(
      () => PixelApp.showToast('Joining URL copied to clipboard!', 'success'),
      () => {
        dashJoinUrl.select();
        document.execCommand('copy');
        PixelApp.showToast('Joining URL copied!', 'success');
      }
    );
  });

  function renderDashboard(data) {
    const game = data.game;
    const teams = (data.snapshot && data.snapshot.teams) || [];
    const leaderboard = data.leaderboard || [];
    const readiness = data.readiness || { readyCount: 0, totalRequired: game.total_questions };

    const connectedCount = teams.filter((t) => t.connected).length;
    const submittedNow = (data.snapshot && data.snapshot.submittedCount) || 0;

    mTotalTeams.textContent = teams.length + ' / ' + game.max_teams;
    mConnected.textContent = String(connectedCount);
    mCurrentQ.textContent =
      String(game.current_question || 0).padStart(2, '0') + ' / ' + String(game.total_questions).padStart(2, '0');
    mGameStatus.innerHTML = PixelApp.formatStatusBadge(game.status);
    mSubmissions.textContent = String(submittedNow);
    qReadyCount.textContent = readiness.readyCount + '/' + readiness.totalRequired;

    if (leaderboard.length > 0 && leaderboard[0].total_score > 0) {
      mLeading.textContent = leaderboard[0].team_name + ' (' + leaderboard[0].total_score + ' pts)';
    } else if (leaderboard.length > 0) {
      mLeading.textContent = leaderboard[0].team_name + ' (0 pts)';
    } else {
      mLeading.textContent = 'No teams yet';
    }

    dashPin.textContent = game.game_pin;
    dashQr.src = data.qrDataUrl;
    dashJoinUrl.value = data.joinUrl;
    dashLanNote.textContent =
      'Host LAN IP: ' +
      data.lanIp +
      ' — Players on the same Wi-Fi can scan the QR code or open the URL above.';

    if (teams.length === 0) {
      teamsTbody.innerHTML =
        '<tr><td colspan="4" class="text-center text-muted">No teams have joined yet. Share the PIN or QR code!</td></tr>';
    } else {
      teamsTbody.innerHTML = teams
        .map((t) => {
          const conn = t.connected
            ? '<span class="badge badge-success"><span class="dot dot-success"></span> Connected</span>'
            : '<span class="badge badge-error"><span class="dot dot-error"></span> Disconnected</span>';
          return (
            '<tr>' +
            '<td><div class="flex items-center gap-2">' +
            PixelIcons.renderIconSvg(t.icon) +
            '<strong>' +
            PixelApp.escapeHtml(t.team_name) +
            '</strong></div></td>' +
            '<td class="text-muted">' +
            PixelApp.escapeHtml(t.captain_name) +
            '</td>' +
            '<td>' +
            conn +
            '</td>' +
            '<td class="mono text-gold" style="font-weight:700;">' +
            (t.total_score || 0) +
            '</td>' +
            '</tr>'
          );
        })
        .join('');
    }
  }

  async function loadGame(gameId) {
    currentGameId = gameId;
    if (!gameId) {
      noGameBanner.classList.remove('hidden');
      dashContent.classList.add('hidden');
      return;
    }
    noGameBanner.classList.add('hidden');
    dashContent.classList.remove('hidden');

    const data = await PixelApp.apiFetch('/api/admin/games/' + gameId);
    renderDashboard(data);

    if (socket) {
      socket.emit('admin:watch', { gameId });
    }
  }

  AdminApp.initAdminPage('dashboard', loadGame).then((ctx) => {
    if (!ctx) return;
    socket = io({ auth: { role: 'admin' } });
    socket.on('admin:state', () => {
      if (currentGameId) {
        loadGame(currentGameId).catch(() => {});
      }
    });
    if (ctx.activeGameId) {
      loadGame(ctx.activeGameId).catch((err) => PixelApp.showToast(err.message, 'error'));
    } else {
      loadGame(null);
    }
  });
})();
