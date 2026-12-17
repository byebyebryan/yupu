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
  const normalize = stored => ({
    face: stored?.face === 'sans' ? 'sans' : 'song',
    theme: ['day', 'night'].includes(stored?.theme) ? stored.theme : 'auto',
    size: Number.isInteger(stored?.size) && stored.size >= 15 && stored.size <= 28 ? stored.size : null,
  });
  const prefs = normalize(read('preferences'));
  let toggle;
  function label() {
    if (!toggle) return;
    toggle.title = root.dataset.theme === 'night' ? '切换到日间' : '切换到夜间';
    toggle.setAttribute('aria-label', toggle.title);
  }
  function apply() {
    root.dataset.theme = prefs.theme === 'auto' ? (scheme.matches ? 'night' : 'day') : prefs.theme;
    root.dataset.face = prefs.face;
    if (prefs.size) root.style.setProperty('--size', prefs.size + 'px');
    else root.style.removeProperty('--size');
    const meta = document.querySelector('meta[name=theme-color]');
    if (meta.content !== '#192f55') meta.content = root.dataset.theme === 'night' ? '#182027' : '#fbfaf6';
    label();
  }
  apply();
  document.addEventListener('DOMContentLoaded', () => {
    toggle = document.getElementById('theme');
    if (!toggle) return;
    toggle.addEventListener('click', () => {
      prefs.theme = root.dataset.theme === 'night' ? 'day' : 'night';
      write('preferences', prefs);
      apply();
    });
    label();
    toggle.hidden = false;
  });
  // 从另一页返回时，浏览器可能直接恢复旧页面，不会重新执行页首脚本。
  function refresh(reset = false) {
    const stored = read('preferences');
    const next = stored || reset ? normalize(stored) : prefs;
    // 阅读页需要在重新排版前记住眼前的段落。
    if (window.yupu.syncReader) return window.yupu.syncReader(next);
    Object.assign(prefs, next);
    apply();
  }
  addEventListener('pageshow', e => { if (e.persisted) refresh(); });
  addEventListener('storage', e => {
    if (e.key === 'yupu.preferences' || e.key === null) refresh(true);
  });
  scheme.addEventListener?.('change', apply);
  window.yupu = { read, write, apply, prefs };
})();
