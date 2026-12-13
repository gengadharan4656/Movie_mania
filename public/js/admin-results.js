(function () {
  'use strict';

  const revealBanner = document.getElementById('reveal-banner');
  const revealStatusText = document.getElementById('reveal-status-text');
  const podiumEl = document.getElementById('admin-podium');
  const lbTbody = document.getElementById('admin-leaderboard-tbody');
  const reviewTbody = document.getElementById('review-tbody');
  const qFilter = document.getElementById('review-question-filter');
  const publicLink = document.getElementById('public-leaderboard-link');

  const btnRecalc = document.getElementById('btn-recalc');
  const btnReveal = document.getElementById('btn-reveal-answers');
  const btnExport = document.getElementById('btn-export-csv');

  const modal = document.getElementById('res-override-modal');
  const rovClose = document.getElementById('rov-close');
  const rovContext = document.getElementById('rov-context');
  const rovForm = document.getElementById('res-override-form');
  const rovTeamId = document.getElementById('rov-team-id');
  const rovQuestionId = document.getElementById('rov-question-id');
  const rovResult = document.getElementById('rov-result');
  const rovReason = document.getElementById('rov-reason');

  let currentGameId = null;
  let currentData = null;

  function renderPodium(leaderboard) {
    const top3 = leaderboard.slice(0, 3);
    if (top3.length === 0) {
      podiumEl.innerHTML = '';
      return;
    }
    const classes = ['podium-1', 'podium-2', 'podium-3'];
    podiumEl.innerHTML = top3
      .map((row, idx) => {
        const trophy = idx === 0 ? PixelIcons.renderIconSvg('trophy') : '';
        return (
          '<div class="podium-card ' +
          classes[idx] +
          '">' +
          '<div class="flex items-center gap-1">' +
          trophy +
          '<span class="podium-rank">Rank #' +
          row.rank +
          '</span></div>' +
          PixelIcons.renderIconSvg(row.icon, 'team-avatar-lg') +
          '<div class="font-display" style="font-size:1.25rem;text-transform:uppercase;">' +
          PixelApp.escapeHtml(row.team_name) +
          '</div>' +
          '<div class="podium-score">' +
          row.total_score +
          ' <span class="text-muted" style="font-size:0.85rem;">/ ' +
          row.max_score +
          '</span></div>' +
          '</div>'
        );
      })
      .join('');
  }

  function renderReviewRows() {
    if (!currentData) return;
    const filterVal = qFilter.value;
    const rows = (currentData.reviewRows || []).filter(
      (r) => !filterVal || String(r.question_number) === String(filterVal)
    );
    if (rows.length === 0) {
      reviewTbody.innerHTML = '<tr><td colspan="8" class="text-center text-muted">No submissions to review yet.</td></tr>';
      return;
    }
    reviewTbody.innerHTML = rows
      .map((r) => {
        const autoCls = r.automatic_result === 'correct' ? 'badge-success' : r.automatic_result === 'incorrect' ? 'badge-error' : 'badge-muted';
        const finalCls = r.final_result === 'correct' ? 'badge-success' : r.final_result === 'incorrect' ? 'badge-error' : 'badge-muted';
        const revCls = r.admin_review_status === 'overridden' ? 'badge-gold' : 'badge-muted';
        return (
          '<tr>' +
          '<td class="mono">Q' +
          String(r.question_number).padStart(2, '0') +
          '<div class="text-muted" style="font-size:0.74rem;">Ans: ' +
          PixelApp.escapeHtml(r.correct_answer) +
          '</div></td>' +
          '<td><div class="flex items-center gap-1">' +
          PixelIcons.renderIconSvg(r.icon) +
          '<span>' +
          PixelApp.escapeHtml(r.team_name) +
          '</span></div></td>' +
          '<td>' +
          (r.submitted_answer ? PixelApp.escapeHtml(r.submitted_answer) : '<span class="text-muted">(none)</span>') +
          '</td>' +
          '<td><span class="badge ' +
          autoCls +
          '">' +
          r.automatic_result +
          '</span></td>' +
          '<td><span class="badge ' +
          finalCls +
          '">' +
          r.final_result +
          '</span></td>' +
          '<td class="mono">' +
          r.points +
          '</td>' +
          '<td><span class="badge ' +
          revCls +
          '">' +
          r.admin_review_status +
          '</span></td>' +
          '<td><button type="button" class="btn btn-secondary btn-sm" data-rov-team="' +
          r.team_id +
          '" data-rov-q="' +
          r.question_id +
          '" data-rov-desc="Q' +
          r.question_number +
          ' — ' +
          PixelApp.escapeHtml(r.team_name) +
          '" data-rov-cur="' +
          r.final_result +
          '">Override</button></td>' +
          '</tr>'
        );
      })
      .join('');
  }

  function renderResults(data) {
    currentData = data;
    const g = data.game;
    publicLink.href = '/results/leaderboard.html?pin=' + encodeURIComponent(g.game_pin);

    if (g.answers_revealed) {
      revealBanner.className = 'alert alert-success mb-2';
      revealStatusText.textContent = 'Answers & Leaderboard Revealed to Players (' + g.revealed_at + ')';
      btnReveal.disabled = true;
      btnReveal.textContent = 'Answers Revealed';
    } else if (g.status === 'completed') {
      revealBanner.className = 'alert alert-warning mb-2';
      revealStatusText.textContent = 'Game Completed — Review answers, apply any overrides, then click "Reveal Answers".';
      btnReveal.disabled = false;
      btnReveal.textContent = 'Reveal Answers';
    } else {
      revealBanner.className = 'alert alert-info mb-2';
      revealStatusText.textContent = 'Game is in ' + g.status.toUpperCase() + ' phase. Answers stay hidden until completion & reveal.';
      btnReveal.disabled = true;
    }

    renderPodium(data.leaderboard || []);

    if (!data.leaderboard || data.leaderboard.length === 0) {
      lbTbody.innerHTML = '<tr><td colspan="7" class="text-center text-muted">No teams in this game.</td></tr>';
    } else {
      lbTbody.innerHTML = data.leaderboard
        .map(
          (row) =>
            '<tr>' +
            '<td class="mono" style="font-weight:800;">#' +
            row.rank +
            '</td>' +
            '<td><div class="flex items-center gap-2">' +
            PixelIcons.renderIconSvg(row.icon) +
            '<strong>' +
            PixelApp.escapeHtml(row.team_name) +
            '</strong></div></td>' +
            '<td class="text-muted">' +
            PixelApp.escapeHtml(row.captain_name) +
            '</td>' +
            '<td class="text-success mono">' +
            row.correct_count +
            '</td>' +
            '<td class="text-error mono">' +
            row.wrong_count +
            '</td>' +
            '<td class="text-muted mono">' +
            row.unanswered_count +
            '</td>' +
            '<td class="mono text-gold" style="font-weight:800;">' +
            row.total_score +
            ' / ' +
            row.max_score +
            '</td>' +
            '</tr>'
        )
        .join('');
    }

    const prevFilter = qFilter.value;
    qFilter.innerHTML =
      '<option value="">All Questions</option>' +
      (data.questions || [])
        .map(
          (q) =>
            '<option value="' +
            q.question_number +
            '">Q' +
            String(q.question_number).padStart(2, '0') +
            ' — ' +
            PixelApp.escapeHtml(q.correct_answer) +
            '</option>'
        )
        .join('');
    qFilter.value = prevFilter;
    renderReviewRows();
  }

  async function loadResults(gameId) {
    currentGameId = gameId;
    if (!gameId) return;
    const data = await PixelApp.apiFetch('/api/admin/games/' + gameId + '/results');
    renderResults(data);
  }

  qFilter.addEventListener('change', renderReviewRows);

  btnRecalc.addEventListener('click', async () => {
    try {
      await PixelApp.apiFetch('/api/admin/games/' + currentGameId + '/recalculate', { method: 'POST' });
      PixelApp.showToast('Scores recalculated from database!', 'success');
      await loadResults(currentGameId);
    } catch (err) {
      PixelApp.showToast(err.message, 'error');
    }
  });

  btnReveal.addEventListener('click', async () => {
    if (!confirm('Publish all correct answers and the official leaderboard to all teams?')) return;
    try {
      await PixelApp.apiFetch('/api/admin/games/' + currentGameId + '/reveal', { method: 'POST' });
      PixelApp.showToast('Official answers and leaderboard revealed!', 'success');
      await loadResults(currentGameId);
    } catch (err) {
      PixelApp.showToast(err.message, 'error');
    }
  });

  btnExport.addEventListener('click', () => {
    if (!currentGameId) return;
    window.location.href = '/api/admin/games/' + currentGameId + '/export.csv';
  });

  reviewTbody.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-rov-team]');
    if (!btn) return;
    rovTeamId.value = btn.getAttribute('data-rov-team');
    rovQuestionId.value = btn.getAttribute('data-rov-q');
    const cur = btn.getAttribute('data-rov-cur');
    rovResult.value = cur === 'correct' ? 'incorrect' : 'correct';
    rovReason.value = '';
    rovContext.textContent = btn.getAttribute('data-rov-desc');
    modal.classList.remove('hidden');
  });

  rovClose.addEventListener('click', () => modal.classList.add('hidden'));

  rovForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await PixelApp.apiFetch('/api/admin/games/' + currentGameId + '/override', {
        method: 'POST',
        body: {
          teamId: Number(rovTeamId.value),
          questionId: Number(rovQuestionId.value),
          newResult: rovResult.value,
          reason: rovReason.value.trim(),
        },
      });
      modal.classList.add('hidden');
      PixelApp.showToast('Override saved and scores recalculated', 'success');
      await loadResults(currentGameId);
    } catch (err) {
      PixelApp.showToast(err.message, 'error');
    }
  });

  const viewMode = PixelApp.getQueryParam('view') === 'leaderboard' ? 'leaderboard' : 'results';
  AdminApp.initAdminPage(viewMode, loadResults).then((ctx) => {
    if (!ctx) return;
    if (ctx.activeGameId) {
      loadResults(ctx.activeGameId).catch((err) => PixelApp.showToast(err.message, 'error'));
    }
  });
})();
