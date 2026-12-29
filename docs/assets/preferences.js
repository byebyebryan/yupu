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

  // 正式站的书页不发 Referer。只有当前标签页的下一页可以接续这次翻页。
  if (location.origin !== 'https://yupu.byebyebryan.com' || window.top !== window) return;
  const key = 'yupu.analytics.off';
  const signal = () => navigator.globalPrivacyControl || navigator.doNotTrack === '1' || window.doNotTrack === '1';
  function saved() {
    try { return localStorage.getItem(key) === '1'; }
    catch { return null; }
  }
  function source() {
    if (!document.referrer) return 'unknown';
    let host;
    try { host = new URL(document.referrer).hostname.toLowerCase().replace(/\.$/,''); }
    catch { return 'unknown'; }
    const matches = (...domains) => domains.some(d => host === d || host.endsWith('.' + d));
    if (host === location.hostname) return;
    if (host === 'byebyebryan.com' || host === 'www.byebyebryan.com') return 'site';
    if (matches('chatgpt.com','chat.openai.com','claude.ai','perplexity.ai','gemini.google.com',
      'copilot.microsoft.com','grok.com','deepseek.com','doubao.com','kimi.com','kimi.moonshot.cn','yuanbao.tencent.com')) return 'ai';
    if (matches('google.com','google.cn','google.com.hk','google.co.jp','google.com.tw','google.ca',
      'google.co.uk','google.com.au','google.de','google.fr','google.com.sg')) return 'google';
    if (matches('bing.com','bing.cn')) return 'bing';
    if (matches('baidu.com')) return 'baidu';
    if (matches('duckduckgo.com','search.yahoo.com','sogou.com','so.com','yandex.com','ecosia.org','brave.com')) return 'search';
    if (matches('weixin.qq.com','weibo.com','weibo.cn','zhihu.com','xiaohongshu.com','douban.com',
      'facebook.com','instagram.com','threads.net','t.co','x.com','twitter.com','reddit.com','linkedin.com','t.me')) return 'social';
    return 'other';
  }

  const internal = 'yupu.internal-turn';
  const about = location.pathname === '/about.html';
  const isHome = path => path === '/' || path === '/index.html';
  const lifetime = 15000;
  const categories = ['unknown','site','ai','google','bing','baidu','search','social','other'];
  function takeTurn(target) {
    try {
      const raw = sessionStorage.getItem(internal);
      sessionStorage.removeItem(internal);
      if (!raw || document.referrer) return;
      const turn = JSON.parse(raw);
      const time = typeof turn === 'number' ? turn : turn?.time;
      const age = Date.now() - time;
      if (!Number.isSafeInteger(time) || age < 0 || age >= lifetime) return;
      // 普通翻页仍只传时间戳。介绍页的入口还须和实际打开的书页相符。
      if (typeof turn === 'number') return {};
      if (!target || turn.target !== target) return;
      if (turn.source !== null && !categories.includes(turn.source)) return;
      if (turn.action === 'start') {
        if (target !== 's1' || location.hash !== '#chapter') return;
      } else if (turn.action === 'story') {
        // 正文里的篇首链接只接续来源，不算开始阅读、目录点选或续读。
        if (target === 'home' || location.hash !== '#story') return;
      } else if (turn.action === 'resume') {
        if (target === 'home' || !/^#(chapter|story|s[1-9]\d*|p[1-9]\d*|note)$/.test(location.hash) ||
            !document.getElementById(location.hash.slice(1))) return;
      } else if (target !== 'home' || turn.action !== null) return;
      return turn;
    } catch { /* 存储可选。损坏的标记不作数。 */ }
  }
  // 来源只记一次。后退时，浏览器可能恢复原页，也可能按这条历史记录重建。
  let fromBook = false;
  function rememberBook() {
    fromBook = true;
    try { history.replaceState({ ...history.state, [internal]: true }, ''); }
    catch { /* 当前页面仍可接上翻页。 */ }
  }
  // 后续监听器仍可取消点击。在真正离开时确认，避免把下一次直接访问算作翻页。
  let pending;
  function markTurn(event, link, entry) {
    if (!event.isTrusted || event.defaultPrevented || event.button !== 0 ||
        event.metaKey || event.ctrlKey || event.shiftKey || event.altKey ||
        link.target || link.hasAttribute('download') || link.origin !== location.origin ||
        link.pathname === location.pathname) return;
    pending = { event, time: Date.now(), entry };
  }
  addEventListener('pagehide', () => {
    const turn = pending;
    pending = null;
    if (!turn || turn.event.defaultPrevented || signal() || saved() !== false ||
        Date.now() - turn.time >= lifetime) return;
    try {
      const value = turn.entry ? { time: turn.time, ...turn.entry } : turn.time;
      sessionStorage.setItem(internal, JSON.stringify(value));
      if (turn.entry) rememberBook();
    } catch { /* 存储可选。 */ }
  });
  window.yupu.navigation = { key, signal, saved, source, takeTurn, markTurn, isHome };

  // 介绍页和留言簿都不发计数。留言簿只接续从书里来的翻页。
  if (!about && location.pathname !== '/guestbook.html') return;
  const arrived = takeTurn();
  if (signal() || saved() !== false) return;
  if (arrived) rememberBook();
  else fromBook = Boolean(history.state?.[internal]);
  if (!about && !fromBook) return;
  addEventListener('click', event => {
    const link = event.target.closest('a[href]');
    if (!link || signal() || saved() !== false) return;
    if (!about) return markTurn(event, link);
    // 只传固定的篇号、动作和来源大类，不传网址、查询词和段号。
    const target = isHome(link.pathname) ? 'home' : link.dataset.target;
    if (!target || !/^(home|s[1-9])$/.test(target)) return;
    const action = link.matches('.resume') ? 'resume' : link.matches('.open-first') ? 'start'
      : link.matches('.story-link') ? 'story' : null;
    markTurn(event, link, { target, action, source: fromBook ? null : (source() ?? null) });
  });
})();
