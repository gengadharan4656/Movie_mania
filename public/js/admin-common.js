(function (global) {
  'use strict';

  const STORAGE_KEY = 'pixel_active_game_id';

  const NAV_ITEMS = [
    { id: 'dashboard', label: 'Dashboard', href: '/admin/dashboard.html' },
    { id: 'create-game', label: 'Create Game', href: '/admin/create-game.html' },
    { id: 'questions', label: 'Manage Questions', href: '/admin/questions.html' },
    { id: 'teams', label: 'Teams', href: '/admin/teams.html' },
    { id: 'live-control', label: 'Live Control', href: '/admin/live-control.html' },
    { id: 'leaderboard', label: 'Leaderboard', href: '/admin/results.html?view=leaderboard' },
    { id: 'results', label: 'Results', href: '/admin/results.html' },
    { id: 'settings', label: 'Settings', href: '/admin/settings.html' },
  ];

  function renderSidebar(activeId, adminUser) {
    const sidebar = document.getElementById('admin-sidebar');
    if (!sidebar) return;

    const navHtml = NAV_ITEMS.map((item) => {
      const cls = item.id === activeId ? 'admin-nav-link active' : 'admin-nav-link';
      return '<a class="' + cls + '" href="' + item.href + '">' + PixelApp.escapeHtml(item.label) + '</a>';
    }).join('');

    sidebar.innerHTML =
      '<a href="/admin/dashboard.html" class="brand">' +
      '<img src="/assets/logo.svg" alt="PIXEL CHALLENGE" class="brand-logo">' +
      '<div><div class="brand-title" style="font-size:1.12rem;">PIXEL CHALLENGE</div>' +
      '<div class="brand-tagline">Admin Console</div></div></a>' +
      '<nav class="admin-nav">' +
      navHtml +
      '<button type="button" id="admin-logout-btn" class="admin-nav-link" style="margin-top:auto;color:#FCA5A5;">Logout</button>' +
      '</nav>' +
      '<div class="text-muted" style="font-size:0.78rem;padding:8px 12px;border-top:1px solid var(--border);">Signed in as <strong>' +
      PixelApp.escapeHtml(adminUser ? adminUser.username : 'admin') +
      '</strong></div>';

    const logoutBtn = document.getElementById('admin-logout-btn');
    if (logoutBtn) {
      logoutBtn.addEventListener('click', async () => {
        try {
          await PixelApp.apiFetch('/api/admin/logout', { method: 'POST' });
        } finally {
          window.location.href = '/admin/login.html';
        }
      });
    }

    const menuBtn = document.getElementById('mobile-menu-btn');
    if (menuBtn) {
      menuBtn.addEventListener('click', () => {
        sidebar.classList.toggle('open');
      });
    }
  }

  async function initAdminPage(activeId, onGameChange) {
    let me;
    try {
      me = await PixelApp.apiFetch('/api/admin/me');
    } catch (_) {
      window.location.href = '/admin/login.html';
      return null;
    }

    renderSidebar(activeId, me.admin);

    const gamesRes = await PixelApp.apiFetch('/api/admin/games');
    const games = gamesRes.games || [];

    const selectEl = document.getElementById('active-game-select');
    const queryGameId = PixelApp.getQueryParam('gameId');
    let selectedId = queryGameId || localStorage.getItem(STORAGE_KEY);

    if (games.length > 0) {
      const exists = games.some((g) => String(g.id) === String(selectedId));
      if (!exists) {
        selectedId = String(games[0].id);
      }
      localStorage.setItem(STORAGE_KEY, selectedId);
    } else {
      selectedId = null;
      localStorage.removeItem(STORAGE_KEY);
    }

    if (selectEl) {
      if (games.length === 0) {
        selectEl.innerHTML = '<option value="">No games available</option>';
        selectEl.disabled = true;
      } else {
        selectEl.disabled = false;
        selectEl.innerHTML = games
          .map(
            (g) =>
              '<option value="' +
              g.id +
              '"' +
              (String(g.id) === String(selectedId) ? ' selected' : '') +
              '>' +
              PixelApp.escapeHtml(g.game_name) +
              ' (PIN: ' +
              PixelApp.escapeHtml(g.game_pin) +
              ' — ' +
              g.status.toUpperCase() +
              ')</option>'
          )
          .join('');

        selectEl.addEventListener('change', () => {
          const nextId = selectEl.value;
          localStorage.setItem(STORAGE_KEY, nextId);
          if (typeof onGameChange === 'function') {
            onGameChange(Number(nextId));
          }
        });
      }
    }

    return {
      admin: me.admin,
      games,
      activeGameId: selectedId ? Number(selectedId) : null,
      setActiveGameId(id) {
        localStorage.setItem(STORAGE_KEY, String(id));
        if (selectEl) selectEl.value = String(id);
      },
    };
  }

  global.AdminApp = {
    initAdminPage,
  };
})(window);
