(function () {
  'use strict';

  const form = document.getElementById('login-form');
  const errBox = document.getElementById('login-error');
  const loginBtn = document.getElementById('login-btn');

  // If already logged in, jump to dashboard
  PixelApp.apiFetch('/api/admin/me')
    .then((res) => {
      if (res && res.authenticated) {
        window.location.href = '/admin/dashboard.html';
      }
    })
    .catch(() => {});

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errBox.classList.add('hidden');
    const username = document.getElementById('username').value.trim();
    const password = document.getElementById('password').value;

    loginBtn.disabled = true;
    loginBtn.textContent = 'Signing in...';
    try {
      await PixelApp.apiFetch('/api/admin/login', {
        method: 'POST',
        body: { username, password },
      });
      window.location.href = '/admin/dashboard.html';
    } catch (err) {
      errBox.textContent = err.message || 'Invalid credentials';
      errBox.classList.remove('hidden');
      loginBtn.disabled = false;
      loginBtn.textContent = 'Sign In to Dashboard';
    }
  });
})();
