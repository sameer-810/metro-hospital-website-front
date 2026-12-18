(() => {
  'use strict';
  const key = 'metro-hospital-theme';
  const system = window.matchMedia('(prefers-color-scheme: dark)');
  const normalize = value => value === 'light' || value === 'dark' ? value : 'system';
  let preference = 'system';
  let control;
  try {
    preference = normalize(localStorage.getItem(key));
  } catch {
    // Storage can be unavailable in private or restricted browsing.
  }

  function apply() {
    const theme = preference === 'system' ? (system.matches ? 'dark' : 'light') : preference;
    document.documentElement.dataset.theme = theme;
    if (control) control.value = preference;
  }

  apply();
  system.addEventListener('change', apply);
  window.addEventListener('storage', event => {
    if (event.key === key || event.key === null) {
      preference = normalize(event.newValue);
      apply();
    }
  });
  document.addEventListener('DOMContentLoaded', () => {
    control = document.getElementById('theme-mode');
    control.value = preference;
    control.addEventListener('change', () => {
      preference = normalize(control.value);
      apply();
      try {
        if (preference === 'system') localStorage.removeItem(key);
        else localStorage.setItem(key, preference);
      } catch {
        // The selection still applies to this page.
      }
    });
  });
})();
