(function () {
  'use strict';

  const MAX_FILE_BYTES = 8 * 1024 * 1024;
  const ALLOWED_EXTS = ['.jpg', '.jpeg', '.png', '.webp'];

  const grid = document.getElementById('questions-grid');
  const readinessBadge = document.getElementById('readiness-badge');
  const lockedWarn = document.getElementById('locked-warning');
  const addBtn = document.getElementById('add-question-btn');

  const modal = document.getElementById('q-modal');
  const modalTitle = document.getElementById('q-modal-title');
  const modalClose = document.getElementById('q-modal-close');
  const modalCancel = document.getElementById('q-cancel-btn');
  const modalErr = document.getElementById('q-modal-error');
  const form = document.getElementById('q-form');
  const qIdInput = document.getElementById('q-id');
  const qNumInput = document.getElementById('q-number');
  const qSlotsGrid = document.getElementById('q-slots-grid');
  const qCorrectInput = document.getElementById('q-correct');
  const qAltsInput = document.getElementById('q-alternatives');
  const qHintInput = document.getElementById('q-hint');
  const qSaveBtn = document.getElementById('q-save-btn');

  let currentGameId = null;
  let currentGame = null;
  let currentQuestions = [];

  // Slot model: { slot: 1..4, existingPath: string|null, existingName: string, file: File|null, objectUrl: string|null, removed: boolean }
  let slots = [];

  function initSlots(existingImages = []) {
    revokeObjectUrls();
    const byOrder = new Map();
    (existingImages || []).forEach((img, idx) => {
      const ord = img.image_order || idx + 1;
      byOrder.set(ord, img);
    });

    slots = [1, 2, 3, 4].map((slotNum) => {
      const existing = byOrder.get(slotNum);
      const pathStr = existing ? existing.image_path : null;
      const nameStr = pathStr ? pathStr.split('/').pop() : '';
      return {
        slot: slotNum,
        existingPath: pathStr,
        existingName: nameStr,
        file: null,
        objectUrl: null,
        removed: false,
      };
    });
    renderSlots();
  }

  function revokeObjectUrls() {
    for (const s of slots) {
      if (s && s.objectUrl) {
        try {
          URL.revokeObjectURL(s.objectUrl);
        } catch (_) {}
      }
    }
  }

  function activeSlotCount() {
    return slots.filter((s) => Boolean(s.file || (s.existingPath && !s.removed))).length;
  }

  function renderSlots() {
    const activeCount = activeSlotCount();
    qSlotsGrid.innerHTML = slots
      .map((s) => {
        const isRequired = s.slot === 1;
        const previewSrc = s.objectUrl || (!s.removed ? s.existingPath : null);
        const fileName = s.file ? s.file.name : (!s.removed && s.existingName ? s.existingName : 'No image selected');
        const hasImage = Boolean(previewSrc);
        const disableRemove = !hasImage || activeCount <= 1;

        return (
          '<div class="upload-slot-card' +
          (isRequired ? ' required-slot' : '') +
          '" data-slot="' +
          s.slot +
          '">' +
          '<div class="upload-slot-header">' +
          '<span>Image ' +
          s.slot +
          '</span>' +
          '<span class="badge ' +
          (isRequired ? 'badge-cyan' : 'badge-muted') +
          '" style="font-size:0.68rem;padding:2px 7px;">' +
          (isRequired ? 'Required' : 'Optional') +
          '</span>' +
          '</div>' +
          '<div class="upload-slot-preview">' +
          (hasImage
            ? '<img src="' + PixelApp.escapeHtml(previewSrc) + '" alt="Slot ' + s.slot + ' preview">'
            : '<span class="text-muted" style="font-size:0.78rem;">Empty Slot</span>') +
          '</div>' +
          '<div class="upload-slot-filename" title="' +
          PixelApp.escapeHtml(fileName) +
          '">' +
          PixelApp.escapeHtml(fileName) +
          '</div>' +
          '<input type="file" class="hidden slot-file-input" data-slot-input="' +
          s.slot +
          '" accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp">' +
          '<div class="flex gap-1">' +
          '<button type="button" class="btn btn-secondary btn-sm" style="flex:1;" data-slot-choose="' +
          s.slot +
          '">' +
          (hasImage ? 'Replace' : 'Upload') +
          '</button>' +
          '<button type="button" class="btn btn-danger btn-sm" data-slot-remove="' +
          s.slot +
          '"' +
          (disableRemove ? ' disabled title="At least one image is required"' : '') +
          '>Remove</button>' +
          '</div>' +
          '</div>'
        );
      })
      .join('');
  }

  function validateClientFile(file) {
    const name = (file.name || '').toLowerCase();
    const hasExt = ALLOWED_EXTS.some((ext) => name.endsWith(ext));
    if (!hasExt) {
      return 'Unsupported file format for "' + file.name + '". Use JPG, JPEG, PNG, or WEBP.';
    }
    if (file.size > MAX_FILE_BYTES) {
      return 'File "' + file.name + '" exceeds the 8 MB size limit.';
    }
    return null;
  }

  qSlotsGrid.addEventListener('click', (e) => {
    const chooseBtn = e.target.closest('[data-slot-choose]');
    if (chooseBtn) {
      const slotNum = Number(chooseBtn.getAttribute('data-slot-choose'));
      const input = qSlotsGrid.querySelector('[data-slot-input="' + slotNum + '"]');
      if (input) input.click();
      return;
    }

    const removeBtn = e.target.closest('[data-slot-remove]');
    if (removeBtn) {
      const slotNum = Number(removeBtn.getAttribute('data-slot-remove'));
      if (activeSlotCount() <= 1) {
        modalErr.textContent = 'At least one image is required per question.';
        modalErr.classList.remove('hidden');
        return;
      }
      const s = slots.find((item) => item.slot === slotNum);
      if (!s) return;
      if (s.objectUrl) {
        URL.revokeObjectURL(s.objectUrl);
        s.objectUrl = null;
      }
      s.file = null;
      s.removed = true;
      modalErr.classList.add('hidden');
      renderSlots();
    }
  });

  qSlotsGrid.addEventListener('change', (e) => {
    const input = e.target.closest('[data-slot-input]');
    if (!input) return;
    const slotNum = Number(input.getAttribute('data-slot-input'));
    const file = input.files && input.files[0];
    if (!file) return;

    const errMsg = validateClientFile(file);
    if (errMsg) {
      modalErr.textContent = errMsg;
      modalErr.classList.remove('hidden');
      input.value = '';
      return;
    }

    modalErr.classList.add('hidden');
    const s = slots.find((item) => item.slot === slotNum);
    if (!s) return;
    if (s.objectUrl) URL.revokeObjectURL(s.objectUrl);
    s.file = file;
    s.objectUrl = URL.createObjectURL(file);
    s.removed = false;
    renderSlots();
  });

  function closeModal() {
    modal.classList.add('hidden');
    form.reset();
    qIdInput.value = '';
    modalErr.classList.add('hidden');
    revokeObjectUrls();
    slots = [];
  }

  modalClose.addEventListener('click', closeModal);
  modalCancel.addEventListener('click', closeModal);

  function openAddModal(suggestedNumber) {
    closeModal();
    modalTitle.textContent = 'Add Question';
    qNumInput.max = currentGame ? currentGame.total_questions : 20;
    qNumInput.value = suggestedNumber || nextMissingNumber();
    initSlots([]);
    modal.classList.remove('hidden');
  }

  function openEditModal(q) {
    closeModal();
    modalTitle.textContent = 'Edit Question #' + q.question_number;
    qIdInput.value = String(q.id);
    qNumInput.max = currentGame ? currentGame.total_questions : 20;
    qNumInput.value = String(q.question_number);
    const imgs = q.images && q.images.length ? q.images : q.image_path ? [{ image_path: q.image_path, image_order: 1 }] : [];
    initSlots(imgs);
    qCorrectInput.value = q.correct_answer;
    qAltsInput.value = (q.accepted_answers || []).join('\n');
    qHintInput.value = q.hint || '';
    modal.classList.remove('hidden');
  }

  function nextMissingNumber() {
    const total = currentGame ? currentGame.total_questions : 20;
    const used = new Set(currentQuestions.map((q) => q.question_number));
    for (let i = 1; i <= total; i++) {
      if (!used.has(i)) return i;
    }
    return Math.min(total, currentQuestions.length + 1);
  }

  function renderQuestions(data) {
    currentGame = data.game;
    currentQuestions = data.questions || [];
    const readiness = data.readiness;
    const isLocked = currentGame.status !== 'lobby';

    readinessBadge.textContent = readiness.readyCount + ' / ' + readiness.totalRequired + ' Ready';
    readinessBadge.className = readiness.ready ? 'badge badge-success' : 'badge badge-warning';

    if (isLocked) {
      lockedWarn.classList.remove('hidden');
      addBtn.disabled = true;
    } else {
      lockedWarn.classList.add('hidden');
      addBtn.disabled = false;
    }

    if (currentQuestions.length === 0) {
      grid.innerHTML =
        '<div class="card text-center" style="grid-column:1/-1;"><h3>No Questions Added Yet</h3><p class="text-muted">Click "+ Add Question" to upload 1–4 images per question (1 to ' +
        currentGame.total_questions +
        ').</p></div>';
      return;
    }

    grid.innerHTML = currentQuestions
      .map((q, idx) => {
        const imgs =
          q.images && q.images.length
            ? q.images
            : q.image_path
              ? [{ image_path: q.image_path, image_order: 1 }]
              : [];
        const alts =
          q.accepted_answers && q.accepted_answers.length
            ? q.accepted_answers.join(', ')
            : 'None';
        const actions = isLocked
          ? '<span class="badge badge-muted">Locked</span>'
          : '<div class="flex gap-1 flex-wrap mt-1">' +
            '<button type="button" class="btn btn-secondary btn-sm" data-edit="' +
            q.id +
            '">Edit</button>' +
            (idx > 0
              ? '<button type="button" class="btn btn-ghost btn-sm" data-move="up" data-idx="' +
                idx +
                '">&uarr;</button>'
              : '') +
            (idx < currentQuestions.length - 1
              ? '<button type="button" class="btn btn-ghost btn-sm" data-move="down" data-idx="' +
                idx +
                '">&darr;</button>'
              : '') +
            '<button type="button" class="btn btn-danger btn-sm" data-del="' +
            q.id +
            '">Delete</button>' +
            '</div>';

        const thumbCells = imgs
          .slice(0, 4)
          .map(
            (img, i) =>
              '<div class="question-thumb-cell"><img src="' +
              PixelApp.escapeHtml(img.image_path) +
              '" alt="Question ' +
              q.question_number +
              ' image ' +
              (i + 1) +
              '"></div>'
          )
          .join('');

        return (
          '<article class="question-card">' +
          '<div class="question-thumb-wrap">' +
          '<div class="question-thumb-grid count-' +
          Math.max(1, Math.min(4, imgs.length)) +
          '">' +
          thumbCells +
          '</div>' +
          '<span class="question-num-pill">Q' +
          String(q.question_number).padStart(2, '0') +
          '</span>' +
          '<span class="question-img-count-pill">' +
          imgs.length +
          ' Image' +
          (imgs.length === 1 ? '' : 's') +
          '</span>' +
          '</div>' +
          '<div class="question-card-body">' +
          '<div><span class="text-muted" style="font-size:0.78rem;">Answer:</span> <strong class="text-success">' +
          PixelApp.escapeHtml(q.correct_answer) +
          '</strong></div>' +
          '<div class="text-muted" style="font-size:0.8rem;">Alternatives: ' +
          PixelApp.escapeHtml(alts) +
          '</div>' +
          (q.hint
            ? '<div class="text-muted" style="font-size:0.8rem;">Hint: ' + PixelApp.escapeHtml(q.hint) + '</div>'
            : '') +
          actions +
          '</div></article>'
        );
      })
      .join('');
  }

  async function loadQuestions(gameId) {
    currentGameId = gameId;
    if (!gameId) {
      grid.innerHTML = '<div class="card">Create a game first to manage questions.</div>';
      addBtn.disabled = true;
      return;
    }
    const data = await PixelApp.apiFetch('/api/admin/games/' + gameId + '/questions');
    renderQuestions(data);
  }

  addBtn.addEventListener('click', () => openAddModal());

  grid.addEventListener('click', async (e) => {
    const editBtn = e.target.closest('[data-edit]');
    if (editBtn) {
      const id = Number(editBtn.getAttribute('data-edit'));
      const q = currentQuestions.find((item) => item.id === id);
      if (q) openEditModal(q);
      return;
    }

    const delBtn = e.target.closest('[data-del]');
    if (delBtn) {
      const id = Number(delBtn.getAttribute('data-del'));
      if (!confirm('Delete this question and all its uploaded images?')) return;
      try {
        await PixelApp.apiFetch('/api/admin/games/' + currentGameId + '/questions/' + id, {
          method: 'DELETE',
        });
        PixelApp.showToast('Question deleted', 'success');
        await loadQuestions(currentGameId);
      } catch (err) {
        PixelApp.showToast(err.message, 'error');
      }
      return;
    }

    const moveBtn = e.target.closest('[data-move]');
    if (moveBtn) {
      const idx = Number(moveBtn.getAttribute('data-idx'));
      const dir = moveBtn.getAttribute('data-move');
      const ids = currentQuestions.map((q) => q.id);
      const swapWith = dir === 'up' ? idx - 1 : idx + 1;
      if (swapWith < 0 || swapWith >= ids.length) return;
      [ids[idx], ids[swapWith]] = [ids[swapWith], ids[idx]];
      try {
        await PixelApp.apiFetch('/api/admin/games/' + currentGameId + '/questions/reorder', {
          method: 'POST',
          body: { orderedIds: ids },
        });
        await loadQuestions(currentGameId);
      } catch (err) {
        PixelApp.showToast(err.message, 'error');
      }
    }
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    modalErr.classList.add('hidden');

    if (activeSlotCount() < 1) {
      modalErr.textContent = 'Please upload at least one image (Image 1 is required).';
      modalErr.classList.remove('hidden');
      return;
    }

    const slot1 = slots.find((s) => s.slot === 1);
    const slot1Active = Boolean(slot1 && (slot1.file || (slot1.existingPath && !slot1.removed)));
    if (!qIdInput.value && !slot1Active) {
      modalErr.textContent = 'Image 1 is required when creating a question.';
      modalErr.classList.remove('hidden');
      return;
    }

    qSaveBtn.disabled = true;
    qSaveBtn.textContent = 'Saving...';

    const fd = new FormData();
    fd.append('questionNumber', qNumInput.value);
    fd.append('correctAnswer', qCorrectInput.value.trim());
    fd.append('alternatives', qAltsInput.value);
    fd.append('hint', qHintInput.value.trim());

    for (const s of slots) {
      if (s.file) {
        fd.append('image' + s.slot, s.file);
        fd.append('slotState' + s.slot, 'replace');
      } else if (s.existingPath && !s.removed) {
        fd.append('slotState' + s.slot, 'keep');
      } else {
        fd.append('slotState' + s.slot, s.removed ? 'remove' : 'empty');
      }
    }

    const qId = qIdInput.value;
    const url = qId
      ? '/api/admin/games/' + currentGameId + '/questions/' + qId
      : '/api/admin/games/' + currentGameId + '/questions';
    const method = qId ? 'PUT' : 'POST';

    try {
      await PixelApp.apiFetch(url, { method, body: fd });
      closeModal();
      PixelApp.showToast('Question saved!', 'success');
      await loadQuestions(currentGameId);
    } catch (err) {
      modalErr.textContent = err.message || 'Could not save question';
      modalErr.classList.remove('hidden');
    } finally {
      qSaveBtn.disabled = false;
      qSaveBtn.textContent = 'Save Question';
    }
  });

  AdminApp.initAdminPage('questions', loadQuestions).then((ctx) => {
    if (!ctx) return;
    loadQuestions(ctx.activeGameId).catch((err) => PixelApp.showToast(err.message, 'error'));
  });
})();
