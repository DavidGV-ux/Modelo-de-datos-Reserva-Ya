(function () {
  'use strict';

  var input = document.getElementById('password-new') || document.querySelector('input[name="password-new"]');
  if (!input || document.querySelector('.ry-password-policy')) return;

  var isEs = document.documentElement.lang.toLowerCase().indexOf('es') === 0;
  var hint = document.createElement('div');
  hint.className = 'ry-password-policy mb-3';
  hint.innerHTML = isEs
    ? '<strong>Tu nueva clave debe cumplir:</strong><ul><li>Mínimo 8 caracteres.</li><li>Mayúscula, minúscula, número y carácter especial.</li><li>No puede ser tu correo/usuario ni repetir las últimas 3 claves.</li></ul>'
    : '<strong>Your new password must meet:</strong><ul><li>At least 8 characters.</li><li>Uppercase, lowercase, a number and a special character.</li><li>Not your email/username and not one of the last 3 passwords.</li></ul>';

  var group = input.closest('.mb-3') || input.parentElement;
  if (group) group.appendChild(hint);
})();
