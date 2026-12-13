(function () {
  'use strict';

  const pwdForm = document.getElementById('pwd-form');
  const pwdMsg = document.getElementById('pwd-msg');
  const lanDiv = document.getElementById('lan-interfaces');
  const restartBtn = document.getElementById('btn-restart-game');
  const auditTbody = document.getElementById('audit-tbody');

  let currentGameId = null;

  async function loadAudit(gameId) {
    currentGameId = gameId;
    const qs = gameId ? '?gameId=' + gameId : '';
    const res = await PixelApp.apiFetch('/api/admin/audit-logs' + qs);
    const logs = res.logs || [];
    if (logs.length === 0) {
      auditTbody.innerHTML = '<tr><td colspan="3" class="text-center text-muted">No audit events recorded yet.</td></tr>';
      return;
    }
    auditTbody.innerHTML = logs
      .map(
        (l) =>
          '<tr>' +
          '<td class="mono text-muted" style="font-size:0.8rem;">' +
          PixelApp.escapeHtml(l.created_at) +
          '</td>' +
          '<td><span class="badge badge-cyan">' +
          PixelApp.escapeHtml(l.action) +
          '</span></td>' +
          '<td>' +
          PixelApp.escapeHtml(l.details) +
          '</td>' +
          '</tr>'
      )
      .join('');
  }

  pwdForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    pwdMsg.classList.add('hidden');
    try {
      await PixelApp.apiFetch('/api/admin/change-password', {
        method: 'POST',
        body: {
          currentPassword: document.getElementById('current-pwd').value,
          newPassword: document.getElementById('new-pwd').value,
        },
      });
      pwdMsg.className = 'alert alert-success';
      pwdMsg.textContent = 'Admin password updated successfully!';
      pwdMsg.classList.remove('hidden');
      pwdForm.reset();
      loadAudit(currentGameId).catch(() => {});
    } catch (err) {
      pwdMsg.className = 'alert alert-error';
      pwdMsg.textContent = err.message || 'Password update failed';
      pwdMsg.classList.remove('hidden');
    }
  });

  restartBtn.addEventListener('click', async () => {
    if (!currentGameId) return;
    if (!confirm('Restart this game back to Lobby? All submissions and score adjustments for this game will be cleared (questions are preserved).')) {
      return;
    }
    try {
      await PixelApp.apiFetch('/api/admin/games/' + currentGameId + '/restart', {
        method: 'POST',
        body: { clearTeams: false },
      });
      PixelApp.showToast('Game reset to lobby!', 'success');
      loadAudit(currentGameId).catch(() => {});
    } catch (err) {
      PixelApp.showToast(err.message, 'error');
    }
  });

  AdminApp.initAdminPage('settings', loadAudit).then((ctx) => {
    if (!ctx) return;
    PixelApp.apiFetch('/api/admin/network-info').then((net) => {
      const rows = (net.addresses || []).map(
        (a) =>
          '<div class="mono">http://' +
          PixelApp.escapeHtml(a.address) +
          ':' +
          net.port +
          ' <span class="text-muted">(' +
          PixelApp.escapeHtml(a.interface) +
          ')</span></div>'
      );
      lanDiv.innerHTML =
        '<div><strong>Primary LAN URL:</strong> <span class="mono text-accent">' +
        PixelApp.escapeHtml(net.primaryBaseUrl) +
        '</span></div>' +
        (rows.length ? '<div class="mt-1">' + rows.join('') + '</div>' : '');
    });
    loadAudit(ctx.activeGameId).catch(() => {});
  });
})();
