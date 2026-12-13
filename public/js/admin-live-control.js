(function () {
  'use strict';

  const statusBadge = document.getElementById('live-status-badge');
  const qBadge = document.getElementById('live-q-badge');
  const timerEl = document.getElementById('live-timer');
  const phaseBadge = document.getElementById('live-phase-badge');
  const qImgGrid = document.getElementById('live-q-images');
  const qPlaceholder = document.getElementById('live-q-placeholder');
  const answerBox = document.getElementById('live-q-answer-box');
  const qCorrect = document.getElementById('live-q-correct');
  const qAlts = document.getElementById('live-q-alts');
  const subSummary = document.getElementById('live-sub-summary');
  const teamsTbody = document.getElementById('live-teams-tbody');

  const btnStart = document.getElementById('btn-start-game');
  const btnNext = document.getElementById('btn-next-q');
  const btnPause = document.getElementById('btn-pause');
  const btnResume = document.getElementById('btn-resume');
  const btnLock = document.getElementById('btn-lock-q');
  const btnComplete = document.getElementById('btn-complete-game');

  // Override Modal
  const ovModal = document.getElementById('override-modal');
  const ovClose = document.getElementById('ov-close');
  const ovContext = document.getElementById('ov-context');
  const ovForm = document.getElementById('override-form');
  const ovTeamId = document.getElementById('ov-team-id');
  const ovQuestionId = document.getElementById('ov-question-id');
  const ovResult = document.getElementById('ov-result');
  const ovReason = document.getElementById('ov-reason');

  let currentGameId = null;
  let latestSnap = null;
  let socket = null;
  let clockOffsetMs = 0;
  let liveTimer = { phase: 'idle', deadlineAt: null, remainingMs: 0 };

  function syncTimer(t) {
    if (!t) return;
    if (typeof t.serverTime === 'number') {
      clockOffsetMs = t.serverTime - Date.now();
    }
    liveTimer = {
      phase: t.phase || 'idle',
      deadlineAt: t.deadlineAt || null,
      remainingMs: typeof t.remainingMs === 'number' ? t.remainingMs : 0,
    };
    renderTimer();
  }

  function renderTimer() {
    let rem = liveTimer.remainingMs;
    if (liveTimer.phase === 'running' && liveTimer.deadlineAt) {
      rem = Math.max(0, liveTimer.deadlineAt - (Date.now() + clockOffsetMs));
    }
    const secs = Math.ceil(rem / 1000);
    timerEl.classList.remove('urgent', 'paused');

    if (liveTimer.phase === 'running') {
      timerEl.textContent = secs + 's';
      if (secs <= 5) timerEl.classList.add('urgent');
      phaseBadge.className = 'badge badge-cyan';
      phaseBadge.textContent = 'Running';
    } else if (liveTimer.phase === 'paused') {
      timerEl.textContent = secs + 's';
      timerEl.classList.add('paused');
      phaseBadge.className = 'badge badge-warning';
      phaseBadge.textContent = 'Paused';
    } else if (liveTimer.phase === 'locked') {
      timerEl.textContent = '0s';
      timerEl.classList.add('urgent');
      phaseBadge.className = 'badge badge-error';
      phaseBadge.textContent = 'Locked';
    } else {
      timerEl.textContent = '--s';
      phaseBadge.className = 'badge badge-muted';
      phaseBadge.textContent = 'Idle';
    }
  }

  function renderSnapshot(snap) {
    if (!snap || !snap.game) return;
    latestSnap = snap;
    const g = snap.game;
    const t = snap.timer;
    const q = snap.currentQuestion;
    const teams = snap.teams || [];

    statusBadge.outerHTML = '<span id="live-status-badge">' + PixelApp.formatStatusBadge(g.status) + '</span>';
    qBadge.textContent = String(g.current_question || 0).padStart(2, '0') + ' / ' + String(g.total_questions).padStart(2, '0');
    syncTimer(t);

    if (q) {
      const imgs = q.images && q.images.length ? q.images : q.image_path ? [{ image_path: q.image_path, image_order: 1 }] : [];
      qImgGrid.className = 'live-image-grid count-' + Math.max(1, Math.min(4, imgs.length));
      qImgGrid.innerHTML = imgs
        .map(
          (img, idx) =>
            '<div class="live-image-tile"><img src="' +
            PixelApp.escapeHtml(img.image_path) +
            '" alt="Question ' +
            q.question_number +
            ' image ' +
            (idx + 1) +
            '"></div>'
        )
        .join('');
      qImgGrid.classList.remove('hidden');
      qPlaceholder.classList.add('hidden');
      qCorrect.textContent = q.correct_answer;
      qAlts.textContent = q.accepted_answers && q.accepted_answers.length ? q.accepted_answers.join(', ') : 'None';
      answerBox.classList.remove('hidden');
    } else {
      qImgGrid.classList.add('hidden');
      qImgGrid.innerHTML = '';
      qPlaceholder.classList.remove('hidden');
      answerBox.classList.add('hidden');
    }

    // Button visibility logic
    btnStart.classList.add('hidden');
    btnNext.classList.add('hidden');
    btnPause.classList.add('hidden');
    btnResume.classList.add('hidden');
    btnLock.classList.add('hidden');
    btnComplete.classList.add('hidden');

    if (g.status === 'lobby') {
      btnStart.classList.remove('hidden');
    } else if (g.status === 'active') {
      const phase = t ? t.phase : 'idle';
      if (phase === 'running') {
        btnPause.classList.remove('hidden');
        btnLock.classList.remove('hidden');
      } else if (phase === 'paused') {
        btnResume.classList.remove('hidden');
        btnLock.classList.remove('hidden');
      } else {
        if (g.current_question < g.total_questions) {
          btnNext.classList.remove('hidden');
          btnNext.textContent = 'Start Question ' + (g.current_question + 1) + ' / ' + g.total_questions;
        } else {
          btnComplete.classList.remove('hidden');
        }
      }
    } else if (g.status === 'completed') {
      btnComplete.classList.remove('hidden');
      btnComplete.textContent = 'Open Results & Answer Reveal';
      btnComplete.onclick = () => {
        window.location.href = '/admin/results.html?gameId=' + g.id;
      };
    }

    subSummary.textContent = (snap.submittedCount || 0) + ' / ' + teams.length + ' Submitted';

    if (teams.length === 0) {
      teamsTbody.innerHTML = '<tr><td colspan="6" class="text-center text-muted">No teams joined yet.</td></tr>';
      return;
    }

    teamsTbody.innerHTML = teams
      .map((team) => {
        const conn = team.connected
          ? '<span class="badge badge-success"><span class="dot dot-success"></span> Connected</span>'
          : '<span class="badge badge-error"><span class="dot dot-error"></span> Disconnected</span>';

        let subStatus = '<span class="badge badge-muted">Waiting</span>';
        let ansText = '<span class="text-muted">—</span>';

        if (team.submission) {
          const isCorr = team.submission.final_result === 'correct';
          const badgeCls = isCorr ? 'badge-success' : 'badge-error';
          const ovTag = team.submission.admin_review_status === 'overridden' ? ' (Overridden)' : '';
          subStatus =
            '<span class="badge badge-cyan">Submitted</span> ' +
            '<span class="badge ' +
            badgeCls +
            '">' +
            PixelApp.escapeHtml(team.submission.final_result + ovTag) +
            '</span>';
          ansText = '<strong>' + PixelApp.escapeHtml(team.submission.submitted_answer || '(empty)') + '</strong>';
        } else if (t && t.phase === 'locked') {
          subStatus = '<span class="badge badge-muted">Not submitted</span>';
        }

        const overrideBtn = q
          ? '<button type="button" class="btn btn-secondary btn-sm" data-ov-team="' +
            team.id +
            '" data-ov-name="' +
            PixelApp.escapeHtml(team.team_name) +
            '" data-ov-q="' +
            q.id +
            '" data-ov-res="' +
            (team.submission ? team.submission.final_result : 'incorrect') +
            '">Override</button>'
          : '—';

        return (
          '<tr>' +
          '<td><div class="flex items-center gap-2">' +
          PixelIcons.renderIconSvg(team.icon) +
          '<strong>' +
          PixelApp.escapeHtml(team.team_name) +
          '</strong></div></td>' +
          '<td>' +
          conn +
          '</td>' +
          '<td>' +
          subStatus +
          '</td>' +
          '<td>' +
          ansText +
          '</td>' +
          '<td class="mono text-gold" style="font-weight:800;">' +
          (team.total_score || 0) +
          '</td>' +
          '<td>' +
          overrideBtn +
          '</td>' +
          '</tr>'
        );
      })
      .join('');
  }

  async function loadSnapshot(gameId) {
    currentGameId = gameId;
    if (!gameId) return;
    const res = await PixelApp.apiFetch('/api/admin/games/' + gameId);
    renderSnapshot(res.snapshot);
    if (socket) socket.emit('admin:watch', { gameId });
  }

  async function postControl(endpoint) {
    try {
      await PixelApp.apiFetch('/api/admin/games/' + currentGameId + '/' + endpoint, { method: 'POST' });
      await loadSnapshot(currentGameId);
    } catch (err) {
      PixelApp.showToast(err.message, 'error');
    }
  }

  btnStart.addEventListener('click', () => postControl('start'));
  btnNext.addEventListener('click', () => postControl('next-question'));
  btnPause.addEventListener('click', () => postControl('pause'));
  btnResume.addEventListener('click', () => postControl('resume'));
  btnLock.addEventListener('click', () => postControl('lock-question'));
  btnComplete.addEventListener('click', async () => {
    if (latestSnap && latestSnap.game && latestSnap.game.status === 'completed') {
      window.location.href = '/admin/results.html?gameId=' + currentGameId;
      return;
    }
    await postControl('complete');
    PixelApp.showToast('Game completed! Proceed to Results to review & reveal answers.', 'success');
  });

  teamsTbody.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-ov-team]');
    if (!btn) return;
    ovTeamId.value = btn.getAttribute('data-ov-team');
    ovQuestionId.value = btn.getAttribute('data-ov-q');
    const curRes = btn.getAttribute('data-ov-res');
    ovResult.value = curRes === 'correct' ? 'incorrect' : 'correct';
    ovReason.value = '';
    ovContext.textContent = 'Team: ' + btn.getAttribute('data-ov-name');
    ovModal.classList.remove('hidden');
  });

  ovClose.addEventListener('click', () => ovModal.classList.add('hidden'));

  ovForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await PixelApp.apiFetch('/api/admin/games/' + currentGameId + '/override', {
        method: 'POST',
        body: {
          teamId: Number(ovTeamId.value),
          questionId: Number(ovQuestionId.value),
          newResult: ovResult.value,
          reason: ovReason.value.trim(),
        },
      });
      ovModal.classList.add('hidden');
      PixelApp.showToast('Score override recorded!', 'success');
      await loadSnapshot(currentGameId);
    } catch (err) {
      PixelApp.showToast(err.message, 'error');
    }
  });

  setInterval(renderTimer, 150);

  AdminApp.initAdminPage('live-control', loadSnapshot).then((ctx) => {
    if (!ctx) return;
    socket = io({ auth: { role: 'admin' } });
    socket.on('admin:state', (snap) => {
      if (snap && snap.game && snap.game.id === currentGameId) {
        renderSnapshot(snap);
      }
    });
    socket.on('question:timer', (t) => {
      if (t && t.gameId === currentGameId) syncTimer(t);
    });
    if (ctx.activeGameId) {
      loadSnapshot(ctx.activeGameId).catch((err) => PixelApp.showToast(err.message, 'error'));
    }
  });
})();
