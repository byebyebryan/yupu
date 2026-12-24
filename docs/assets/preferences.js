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

  // 正式站的书页不发 Referer。只在当前标签页留一个时间戳，下一页取出即清除。
  if (location.origin !== 'https://yupu.byebyebryan.com' || window.top !== window) return;
  const key = 'yupu.analytics.off';
  const signal = () => navigator.globalPrivacyControl || navigator.doNotTrack === '1' || window.doNotTrack === '1';
  function saved() {
    try { return localStorage.getItem(key) === '1'; }
    catch { return null; }
  }
  const internal = 'yupu.internal-turn';
  function takeTurn() {
    try {
      const age = Date.now() - Number(sessionStorage.getItem(internal));
      sessionStorage.removeItem(internal);
      return age >= 0 && age < 15000;
    } catch { return false; }
  }
  // 后续监听器仍可取消点击。在真正离开时确认，避免把下一次直接访问算作翻页。
  let pending;
  function markTurn(event, link) {
    if (!event.isTrusted || event.defaultPrevented || event.button !== 0 ||
        event.metaKey || event.ctrlKey || event.shiftKey || event.altKey ||
        link.target || link.hasAttribute('download') || link.origin !== location.origin ||
        link.pathname === location.pathname) return;
    pending = { event, time: Date.now() };
  }
  addEventListener('pagehide', () => {
    const turn = pending;
    pending = null;
    if (!turn || turn.event.defaultPrevented || signal() || saved() !== false) return;
    try { sessionStorage.setItem(internal, String(turn.time)); } catch { /* 存储可选。 */ }
  });
  window.yupu.navigation = { key, signal, saved, takeTurn, markTurn };

  // 介绍页和留言簿不发计数。只有从书里来，回书时才接上这次翻页。
  // 在这里停留多久都可以，不把首次从外面打开这两页的人当作已读过书页。
  if (!['/about.html', '/guestbook.html'].includes(location.pathname)) return;
  const arrived = takeTurn();
  if (signal() || saved() !== false || document.referrer) return;
  // 浏览器后退可能重建页面。只在这条历史记录中记住是否从书页进入。
  if (arrived) {
    try { history.replaceState({ ...history.state, [internal]: true }, ''); }
    catch { /* 当前页面仍可接上翻页。 */ }
  } else if (!history.state?.[internal]) return;
  addEventListener('click', event => {
    const link = event.target.closest('a[href]');
    if (link && !signal() && saved() === false) markTurn(event, link);
  });
})();
