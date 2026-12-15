/* 在排第一行字之前，先按这台设备上次用的样子排。无存储权限也可以读。 */
(() => {
  const root = document.documentElement;
  const scheme = matchMedia('(prefers-color-scheme: dark)');
  const read = key => {
    try { return JSON.parse(localStorage.getItem('yupu.' + key)); }
    catch { return null; }
  };
  const write = (key, data) => {
    try { localStorage.setItem('yupu.' + key, JSON.stringify(data)); }
    catch { /* 本次设置仍有效。 */ }
  };
  const stored = read('preferences');
  const prefs = {
    face: stored?.face === 'sans' ? 'sans' : 'song',
    theme: ['day', 'night'].includes(stored?.theme) ? stored.theme : 'auto',
    size: Number.isInteger(stored?.size) && stored.size >= 15 && stored.size <= 28 ? stored.size : null,
  };
  function apply() {
    root.dataset.theme = prefs.theme === 'auto' ? (scheme.matches ? 'night' : 'day') : prefs.theme;
    root.dataset.face = prefs.face;
    if (prefs.size) root.style.setProperty('--size', prefs.size + 'px');
    const meta = document.querySelector('meta[name=theme-color]');
    if (meta.content !== '#192f55') meta.content = root.dataset.theme === 'night' ? '#182027' : '#fbfaf6';
  }
  apply();
  scheme.addEventListener?.('change', apply);
  window.yupu = { read, write, apply, prefs };
})();
