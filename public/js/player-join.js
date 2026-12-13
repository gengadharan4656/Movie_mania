(function () {
  'use strict';

  const form = document.getElementById('join-pin-form');
  const pinInput = document.getElementById('game-pin');
  const errBox = document.getElementById('join-error');
  const submitBtn = document.getElementById('join-submit-btn');

  // Support QR / direct link with ?pin=123456
  const urlPin = PixelApp.getQueryParam('pin');
  if (urlPin && /^\d{6}$/.test(urlPin.trim())) {
    pinInput.value = urlPin.trim();
    validateAndProceed(urlPin.trim());
  }

  pinInput.addEventListener('input', () => {
    pinInput.value = pinInput.value.replace(/\D/g, '').slice(0, 6);
  });

  async function validateAndProceed(pin) {
    errBox.classList.add('hidden');
    submitBtn.disabled = true;
    try {
      await PixelApp.apiFetch('/api/player/validate-pin?pin=' + encodeURIComponent(pin));
      window.location.href = '/player/register-team.html?pin=' + encodeURIComponent(pin);
    } catch (err) {
      errBox.textContent = err.message || 'Invalid Game PIN.';
      errBox.classList.remove('hidden');
      submitBtn.disabled = false;
    }
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const pin = pinInput.value.trim();
    if (!/^\d{6}$/.test(pin)) {
      errBox.textContent = 'Please enter a valid 6-digit numeric PIN.';
      errBox.classList.remove('hidden');
      return;
    }
    validateAndProceed(pin);
  });
})();
