(function () {
  'use strict';

  const hdrAvatar = document.getElementById('hdr-team-avatar');
  const hdrName = document.getElementById('hdr-team-name');
  const hdrConn = document.getElementById('hdr-conn');
  const hdrCounter = document.getElementById('hdr-q-counter');

  const timerBar = document.getElementById('timer-bar');
  const timerDigits = document.getElementById('timer-digits');
  const timerFill = document.getElementById('timer-progress-fill');
  const phaseBadge = document.getElementById('phase-badge');

  const stateWaiting = document.getElementById('state-waiting');
  const waitingTitle = document.getElementById('waiting-title');
  const waitingSubtitle = document.getElementById('waiting-subtitle');
  const stateQuestion = document.getElementById('state-question');
  const stateCompleted = document.getElementById('state-completed');
  const viewResultsBtn = document.getElementById('view-results-btn');

  const questionImagesGrid = document.getElementById('question-images-grid');
  const hintBox = document.getElementById('question-hint-box');
  const hintText = document.getElementById('question-hint-text');

  const answerForm = document.getElementById('answer-form');
  const answerInput = document.getElementById('answer-input');
  const submitBtn = document.getElementById('submit-answer-btn');
  const answerStatusBox = document.getElementById('answer-status-box');

  let currentGame = null;
  let currentQuestion = null;
  let hasSubmitted = false;
  let clockOffsetMs = 0;
  let timerState = {
    phase: 'idle',
    deadlineAt: null,
    remainingMs: 0,
    durationSec: 30,
  };

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function renderQuestionImages(question) {
    const rawImages =
      question && Array.isArray(question.images) && question.images.length > 0
        ? question.images
        : question && question.image_path
          ? [{ image_path: question.image_path, image_order: 1 }]
          : [];

    const total = rawImages.length;
    questionImagesGrid.className = 'question-images-grid count-' + Math.max(1, Math.min(4, total));
    questionImagesGrid.innerHTML = rawImages
      .map(
        (img, idx) =>
          '<div class="question-image-tile">' +
          '<span class="question-image-label">IMAGE ' +
          (idx + 1) +
          ' OF ' +
          total +
          '</span>' +
          '<img src="' +
          PixelApp.escapeHtml(img.image_path) +
          '" alt="Question ' +
          question.question_number +
          ' Image ' +
          (idx + 1) +
          '">' +
          '</div>'
      )
      .join('');
  }

  function showSection(section) {
    stateWaiting.classList.add('hidden');
    stateQuestion.classList.add('hidden');
    stateCompleted.classList.add('hidden');
    section.classList.remove('hidden');
  }

  function syncTimerFromPayload(t) {
    if (!t) return;
    if (typeof t.serverTime === 'number') {
      clockOffsetMs = t.serverTime - Date.now();
    }
    timerState = {
      phase: t.phase || 'idle',
      deadlineAt: t.deadlineAt || null,
      remainingMs: typeof t.remainingMs === 'number' ? t.remainingMs : 0,
      durationSec: t.durationSec || (currentGame ? currentGame.timer_duration : 30),
    };
    renderTimerTick();
  }

  function renderTimerTick() {
    let remMs = timerState.remainingMs;
    if (timerState.phase === 'running' && timerState.deadlineAt) {
      const serverNow = Date.now() + clockOffsetMs;
      remMs = Math.max(0, timerState.deadlineAt - serverNow);
    }

    const totalMs = Math.max(1000, (timerState.durationSec || 30) * 1000);
    const secs = Math.ceil(remMs / 1000);
    const pct = Math.max(0, Math.min(100, (remMs / totalMs) * 100));

    timerBar.classList.remove('urgent', 'paused');

    if (timerState.phase === 'running') {
      timerDigits.textContent = secs + 's';
      timerFill.style.width = pct + '%';
      phaseBadge.className = 'badge badge-cyan';
      phaseBadge.textContent = 'Live';
      if (secs <= 5) {
        timerBar.classList.add('urgent');
      }
    } else if (timerState.phase === 'paused') {
      timerDigits.textContent = secs + 's';
      timerFill.style.width = pct + '%';
      timerBar.classList.add('paused');
      phaseBadge.className = 'badge badge-warning';
      phaseBadge.textContent = 'Paused';
    } else if (timerState.phase === 'locked') {
      timerDigits.textContent = '0s';
      timerFill.style.width = '0%';
      timerBar.classList.add('urgent');
      phaseBadge.className = 'badge badge-error';
      phaseBadge.textContent = 'Locked';
    } else {
      timerDigits.textContent = '--s';
      timerFill.style.width = '100%';
      phaseBadge.className = 'badge badge-muted';
      phaseBadge.textContent = 'Waiting';
    }

    updateFormLockState(remMs);
  }

  function updateFormLockState(remMs) {
    if (!currentQuestion) return;

    if (hasSubmitted) {
      answerInput.disabled = true;
      submitBtn.disabled = true;
      answerForm.classList.add('hidden');
      answerStatusBox.className = 'alert alert-success mt-2';
      answerStatusBox.innerHTML =
        '<strong>Answer Submitted Successfully!</strong><br>Waiting for the next question to start...';
      answerStatusBox.classList.remove('hidden');
      return;
    }

    if (timerState.phase === 'paused') {
      answerInput.disabled = true;
      submitBtn.disabled = true;
      answerForm.classList.remove('hidden');
      answerStatusBox.className = 'alert alert-warning mt-2';
      answerStatusBox.textContent = 'Timer paused by administrator.';
      answerStatusBox.classList.remove('hidden');
      return;
    }

    if (timerState.phase === 'locked' || (timerState.phase === 'running' && remMs <= 0)) {
      answerInput.disabled = true;
      submitBtn.disabled = true;
      answerForm.classList.remove('hidden');
      answerStatusBox.className = 'alert alert-error mt-2';
      answerStatusBox.textContent = 'Time is up! Submissions are locked for this question.';
      answerStatusBox.classList.remove('hidden');
      return;
    }

    if (timerState.phase === 'running') {
      answerInput.disabled = false;
      submitBtn.disabled = false;
      answerForm.classList.remove('hidden');
      answerStatusBox.classList.add('hidden');
    }
  }

  function applyGameAndQuestion(data) {
    if (!data || !data.authenticated) {
      window.location.href = '/player/join.html';
      return;
    }

    currentGame = data.game;
    hdrAvatar.innerHTML = PixelIcons.renderIconSvg(data.team.icon);
    hdrName.textContent = 'TEAM ' + data.team.team_name;

    const totalQ = data.game.total_questions || 20;
    const curQ = data.game.current_question || 0;
    hdrCounter.textContent = pad2(curQ) + ' / ' + pad2(totalQ);

    if (data.game.status === 'lobby') {
      window.location.href = '/player/lobby.html';
      return;
    }

    if (data.game.status === 'completed') {
      currentQuestion = null;
      syncTimerFromPayload(data.timer);
      showSection(stateCompleted);
      if (data.game.answers_revealed) {
        viewResultsBtn.href = '/results/leaderboard.html?pin=' + encodeURIComponent(data.game.game_pin);
        viewResultsBtn.classList.remove('hidden');
      }
      return;
    }

    if (data.question) {
      const isNewQuestion = !currentQuestion || currentQuestion.question_number !== data.question.question_number;
      currentQuestion = data.question;
      hasSubmitted = Boolean(data.hasSubmitted);

      if (isNewQuestion) {
        answerInput.value = '';
        renderQuestionImages(data.question);
        if (data.question.hint) {
          hintText.textContent = data.question.hint;
          hintBox.classList.remove('hidden');
        } else {
          hintBox.classList.add('hidden');
        }
      } else if (!questionImagesGrid.children.length) {
        renderQuestionImages(data.question);
      }
      showSection(stateQuestion);
    } else {
      currentQuestion = null;
      waitingTitle.textContent = 'Get Ready!';
      waitingSubtitle.textContent = 'Waiting for the administrator to launch the next image question...';
      showSection(stateWaiting);
    }

    syncTimerFromPayload(data.timer);
  }

  // Initial state load
  PixelApp.apiFetch('/api/player/session')
    .then(applyGameAndQuestion)
    .catch(() => {
      window.location.href = '/player/join.html';
    });

  // Smooth local countdown loop synced to server offset
  setInterval(renderTimerTick, 150);

  // Socket.IO Real-Time Integration
  const socket = io({ auth: { role: 'team' } });

  socket.on('connect', () => {
    hdrConn.textContent = 'Connected';
    hdrConn.style.color = 'var(--success)';
  });

  socket.on('disconnect', () => {
    hdrConn.textContent = 'Reconnecting...';
    hdrConn.style.color = 'var(--error)';
  });

  socket.on('team:state', (state) => {
    applyGameAndQuestion({ authenticated: true, ...state });
  });

  socket.on('question:started', (payload) => {
    if (!currentGame) currentGame = { total_questions: payload.totalQuestions || 20, timer_duration: 30 };
    currentGame.status = 'active';
    currentGame.current_question = payload.question.question_number;
    hdrCounter.textContent = pad2(payload.question.question_number) + ' / ' + pad2(payload.totalQuestions || currentGame.total_questions);

    currentQuestion = payload.question;
    hasSubmitted = false;
    answerInput.value = '';
    submitBtn.textContent = 'Submit Answer';
    renderQuestionImages(payload.question);
    if (payload.question.hint) {
      hintText.textContent = payload.question.hint;
      hintBox.classList.remove('hidden');
    } else {
      hintBox.classList.add('hidden');
    }

    showSection(stateQuestion);
    syncTimerFromPayload(payload.timer);
    if (window.innerWidth < 768) {
      answerInput.blur();
    }
  });

  socket.on('question:timer', (snap) => {
    syncTimerFromPayload(snap);
  });

  socket.on('game:paused', (payload) => {
    if (payload && payload.timer) syncTimerFromPayload(payload.timer);
  });

  socket.on('game:resumed', (payload) => {
    if (payload && payload.timer) syncTimerFromPayload(payload.timer);
  });

  socket.on('question:locked', (payload) => {
    if (payload && payload.timer) syncTimerFromPayload(payload.timer);
    else {
      timerState.phase = 'locked';
      timerState.remainingMs = 0;
      renderTimerTick();
    }
  });

  socket.on('answer:confirmed', (res) => {
    if (currentQuestion && res && res.questionNumber === currentQuestion.question_number) {
      hasSubmitted = true;
      renderTimerTick();
    }
  });

  socket.on('game:completed', (payload) => {
    currentQuestion = null;
    if (currentGame) {
      currentGame.status = 'completed';
    }
    showSection(stateCompleted);
    if (payload && payload.answersRevealed && payload.gamePin) {
      viewResultsBtn.href = '/results/leaderboard.html?pin=' + encodeURIComponent(payload.gamePin);
      viewResultsBtn.classList.remove('hidden');
    }
  });

  socket.on('results:revealed', (payload) => {
    if (payload && payload.game && payload.game.game_pin) {
      viewResultsBtn.href = '/results/leaderboard.html?pin=' + encodeURIComponent(payload.game.game_pin);
      viewResultsBtn.classList.remove('hidden');
      PixelApp.showToast('Official answers and leaderboard are now live!', 'success');
    }
  });

  socket.on('team:removed', (payload) => {
    alert((payload && payload.message) || 'Your team was removed from the game.');
    PixelApp.apiFetch('/api/player/leave', { method: 'POST' }).finally(() => {
      window.location.href = '/player/join.html';
    });
  });

  answerForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!currentQuestion || hasSubmitted) return;
    const text = answerInput.value.trim();
    if (!text) {
      PixelApp.showToast('Please enter an answer before submitting.', 'warning');
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = 'Submitting...';
    try {
      await PixelApp.apiFetch('/api/player/submit', {
        method: 'POST',
        body: {
          questionNumber: currentQuestion.question_number,
          answer: text,
        },
      });
      hasSubmitted = true;
      renderTimerTick();
    } catch (err) {
      PixelApp.showToast(err.message || 'Submission rejected', 'error');
      submitBtn.textContent = 'Submit Answer';
      renderTimerTick();
    }
  });
})();
