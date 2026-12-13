(function () {
  'use strict';

  const pinParam = (PixelApp.getQueryParam('pin') || '').trim();
  const lockedBanner = document.getElementById('locked-banner');
  const lockedMessage = document.getElementById('locked-message');
  const resultsContent = document.getElementById('results-content');
  const resGameName = document.getElementById('res-game-name');
  const resHeading = document.getElementById('res-heading');
  const resMeta = document.getElementById('res-meta');
  const podiumSection = document.getElementById('podium-section');
  const tbody = document.getElementById('leaderboard-tbody');
  const answersGrid = document.getElementById('revealed-answers-grid');

  let activePin = pinParam;

  function renderPodium(leaderboard) {
    const top3 = leaderboard.slice(0, 3);
    if (top3.length === 0) {
      podiumSection.innerHTML = '';
      return;
    }
    const labels = ['1st Place', '2nd Place', '3rd Place'];
    const classes = ['podium-1', 'podium-2', 'podium-3'];
    podiumSection.innerHTML = top3
      .map((row, idx) => {
        const trophy = idx === 0 ? PixelIcons.renderIconSvg('trophy') : '';
        return (
          '<div class="podium-card ' +
          classes[idx] +
          '">' +
          '<div class="flex items-center gap-1">' +
          trophy +
          '<span class="podium-rank">' +
          (row.rank === 1 ? '1st Place' : '#' + row.rank + ' (' + labels[idx] + ')') +
          '</span></div>' +
          PixelIcons.renderIconSvg(row.icon, 'team-avatar-lg') +
          '<div class="font-display" style="font-size:1.3rem;text-transform:uppercase;">' +
          PixelApp.escapeHtml(row.team_name) +
          '</div>' +
          '<div class="text-muted" style="font-size:0.84rem;">Captain: ' +
          PixelApp.escapeHtml(row.captain_name) +
          '</div>' +
          '<div class="podium-score">' +
          row.total_score +
          ' <span class="text-muted" style="font-size:0.9rem;">/ ' +
          row.max_score +
          '</span></div>' +
          '</div>'
        );
      })
      .join('');
  }

  function renderLeaderboard(data) {
    lockedBanner.classList.add('hidden');
    resultsContent.classList.remove('hidden');

    resGameName.textContent = data.game.game_name + ' (PIN ' + data.game.game_pin + ')';
    resHeading.textContent = data.game.game_name + ' — FINAL STANDINGS';
    resMeta.textContent =
      data.game.total_questions +
      ' Questions • ' +
      data.game.points_per_correct +
      ' Points per Correct Answer • Max Score: ' +
      data.game.max_score;

    renderPodium(data.leaderboard);

    tbody.innerHTML = data.leaderboard
      .map(
        (row) =>
          '<tr>' +
          '<td class="mono" style="font-weight:800;">#' +
          row.rank +
          '</td>' +
          '<td><div class="flex items-center gap-2">' +
          PixelIcons.renderIconSvg(row.icon) +
          '<div><div style="font-weight:700;">' +
          PixelApp.escapeHtml(row.team_name) +
          '</div><div class="text-muted" style="font-size:0.78rem;">Captain: ' +
          PixelApp.escapeHtml(row.captain_name) +
          '</div></div></div></td>' +
          '<td class="text-success mono">' +
          row.correct_count +
          '</td>' +
          '<td class="text-error mono">' +
          row.wrong_count +
          '</td>' +
          '<td class="text-muted mono">' +
          row.unanswered_count +
          '</td>' +
          '<td class="mono text-gold" style="font-size:1.1rem;font-weight:800;">' +
          row.total_score +
          ' / ' +
          row.max_score +
          '</td>' +
          '</tr>'
      )
      .join('');

    answersGrid.innerHTML = data.answers
      .map((q) => {
        const imgs =
          q.images && q.images.length > 0
            ? q.images
            : q.image_path
              ? [{ image_path: q.image_path, image_order: 1 }]
              : [];
        const cols = imgs.length === 1 ? '1fr' : 'repeat(2, 1fr)';
        const imgHtml = imgs
          .slice(0, 4)
          .map(
            (img, idx) =>
              '<img src="' +
              PixelApp.escapeHtml(img.image_path) +
              '" alt="Question ' +
              q.question_number +
              ' image ' +
              (idx + 1) +
              '" style="width:100%;aspect-ratio:16/10;object-fit:contain;background:#070A0E;border-radius:6px;border:1px solid rgba(148,163,184,0.16);">'
          )
          .join('');
        return (
          '<div class="card-elevated" style="padding:12px;">' +
          '<div class="flex items-center justify-between mb-1"><span class="badge badge-cyan mono">Q' +
          String(q.question_number).padStart(2, '0') +
          '</span><span class="text-muted" style="font-size:0.75rem;">' +
          imgs.length +
          ' image' +
          (imgs.length === 1 ? '' : 's') +
          '</span></div>' +
          '<div style="display:grid;grid-template-columns:' +
          cols +
          ';gap:6px;margin-bottom:8px;">' +
          imgHtml +
          '</div>' +
          '<div style="font-weight:700;color:var(--success);">' +
          PixelApp.escapeHtml(q.correct_answer) +
          '</div>' +
          (q.accepted_answers && q.accepted_answers.length
            ? '<div class="text-muted" style="font-size:0.78rem;">Also accepted: ' +
              PixelApp.escapeHtml(q.accepted_answers.join(', ')) +
              '</div>'
            : '') +
          '</div>'
        );
      })
      .join('');
  }

  async function loadResults() {
    if (!activePin) {
      try {
        const sess = await PixelApp.apiFetch('/api/player/session');
        if (sess && sess.authenticated && sess.game) {
          activePin = sess.game.game_pin;
        }
      } catch (_) {}
    }

    if (!activePin || !/^\d{6}$/.test(activePin)) {
      lockedBanner.classList.remove('hidden');
      lockedMessage.textContent = 'No Game PIN specified. Open this page from your game session or add ?pin=123456.';
      return;
    }

    try {
      const data = await PixelApp.apiFetch('/api/player/results/' + encodeURIComponent(activePin));
      renderLeaderboard(data);
    } catch (err) {
      lockedBanner.classList.remove('hidden');
      if (err.status === 403) {
        lockedMessage.textContent =
          'Correct answers and final rankings remain locked until the administrator reveals them.';
      } else {
        lockedMessage.textContent = err.message || 'Results unavailable.';
      }
    }
  }

  loadResults().then(() => {
    if (activePin && /^\d{6}$/.test(activePin)) {
      const socket = io();
      socket.emit('public:watch', { pin: activePin });
      socket.on('results:revealed', (data) => {
        if (data && data.revealed) {
          renderLeaderboard(data);
        }
      });
    }
  });
})();
