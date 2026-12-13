(function () {
  'use strict';

  const pin = (PixelApp.getQueryParam('pin') || '').trim();
  if (!/^\d{6}$/.test(pin)) {
    window.location.href = '/player/join.html';
    return;
  }

  const pinBadge = document.getElementById('pin-badge');
  const gameSubtitle = document.getElementById('game-subtitle');
  const teamInput = document.getElementById('team-name');
  const captainInput = document.getElementById('captain-name');
  const previewName = document.getElementById('preview-name');
  const previewCaptain = document.getElementById('preview-captain');
  const previewIcon = document.getElementById('preview-icon');
  const selectedIconLabel = document.getElementById('selected-icon-label');
  const iconGrid = document.getElementById('icon-grid');
  const iconTabs = document.getElementById('icon-tabs');
  const errBox = document.getElementById('reg-error');
  const form = document.getElementById('register-form');
  const submitBtn = document.getElementById('register-btn');

  let selectedIconId = 'eagle';
  let activeCategory = 'All';

  pinBadge.textContent = 'PIN ' + pin;

  // If already joined in this game, go straight to lobby/game
  PixelApp.apiFetch('/api/player/session')
    .then((res) => {
      if (res && res.authenticated && res.game && res.game.game_pin === pin) {
        if (res.game.status === 'active' || res.game.status === 'completed') {
          window.location.href = '/player/game.html';
        } else {
          window.location.href = '/player/lobby.html';
        }
      }
    })
    .catch(() => {});

  // Validate PIN and show game info
  PixelApp.apiFetch('/api/player/validate-pin?pin=' + encodeURIComponent(pin))
    .then((res) => {
      if (res && res.game) {
        gameSubtitle.textContent = res.game.game_name + ' (' + res.game.team_count + '/' + res.game.max_teams + ' teams)';
      }
    })
    .catch((err) => {
      errBox.textContent = err.message || 'Unable to join this game.';
      errBox.classList.remove('hidden');
      submitBtn.disabled = true;
    });

  function updatePreview() {
    const rawName = teamInput.value.trim();
    const rawCap = captainInput.value.trim();
    previewName.textContent = rawName ? 'TEAM ' + rawName.toUpperCase() : 'TEAM EAGLE WARRIORS';
    previewCaptain.textContent = 'Captain: ' + (rawCap || '—');
    const iconObj = PixelIcons.getIcon(selectedIconId);
    selectedIconLabel.textContent = iconObj.label;
    previewIcon.innerHTML = PixelIcons.renderIconSvg(selectedIconId, 'team-avatar-lg');
  }

  function renderIconGrid() {
    const list =
      activeCategory === 'All'
        ? PixelIcons.ICONS
        : PixelIcons.ICONS.filter((ic) => ic.category === activeCategory);

    iconGrid.innerHTML = list
      .map((ic) => {
        const sel = ic.id === selectedIconId ? ' selected' : '';
        return (
          '<button type="button" class="icon-option' +
          sel +
          '" data-icon-id="' +
          PixelApp.escapeHtml(ic.id) +
          '">' +
          '<svg viewBox="0 0 64 64" aria-hidden="true">' +
          ic.svg +
          '</svg>' +
          '<span class="icon-option-label">' +
          PixelApp.escapeHtml(ic.label) +
          '</span>' +
          '</button>'
        );
      })
      .join('');
  }

  iconTabs.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-cat]');
    if (!btn) return;
    activeCategory = btn.getAttribute('data-cat');
    iconTabs.querySelectorAll('.icon-tab').forEach((el) => el.classList.remove('active'));
    btn.classList.add('active');
    renderIconGrid();
  });

  iconGrid.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-icon-id]');
    if (!btn) return;
    selectedIconId = btn.getAttribute('data-icon-id');
    renderIconGrid();
    updatePreview();
  });

  teamInput.addEventListener('input', updatePreview);
  captainInput.addEventListener('input', updatePreview);

  renderIconGrid();
  updatePreview();

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errBox.classList.add('hidden');
    const teamName = teamInput.value.trim();
    const captainName = captainInput.value.trim();
    if (teamName.length < 2 || captainName.length < 2) {
      errBox.textContent = 'Team name and captain name must each be at least 2 characters.';
      errBox.classList.remove('hidden');
      return;
    }

    submitBtn.disabled = true;
    submitBtn.textContent = 'Joining...';
    try {
      await PixelApp.apiFetch('/api/player/register', {
        method: 'POST',
        body: {
          pin,
          teamName,
          captainName,
          icon: selectedIconId,
        },
      });
      window.location.href = '/player/lobby.html';
    } catch (err) {
      errBox.textContent = err.message || 'Could not register team.';
      errBox.classList.remove('hidden');
      submitBtn.disabled = false;
      submitBtn.textContent = 'Join Waiting Room';
    }
  });
})();
