// 只给正式书页计数。只发固定代号，不发来源网址、书签或读者标识。
(() => {
  if (location.origin !== 'https://yupu.byebyebryan.com' || window.top !== window) return;
  const { counter, beacon } = document.currentScript.dataset;
  const home = counter === 'home';
  if (home ? !['/', '/index.html'].includes(location.pathname) : location.pathname !== '/' + counter) return;
  const story = document.body.dataset.page;
  const privacy = document.getElementById('privacy');
  const exclude = document.getElementById('exclude-stats');
  const { key, signal, saved, source, takeTurn, markTurn } = window.yupu.navigation;
  const turn = takeTurn(story || 'home');
  // 从私有看板打开设置，未选择之前这次访问也不计入。只有本人操作才会修改偏好。
  const settings = home && location.hash === '#privacy';
  let off = saved();
  // 中途关闭统计立即生效。重新允许后等下次打开，避免记录半次阅读。
  let muted = settings || off !== false || signal();
  function blocked() { return muted || signal(); }
  function updateChoice() {
    if (!privacy) return;
    privacy.hidden = false;
    exclude.checked = Boolean(off !== false || signal());
    exclude.disabled = Boolean(off === null || signal());
    privacy.querySelector('p').textContent = signal() ? '浏览器已要求不跟踪，本站不会计数。'
      : off === null ? '浏览器未能保存设置。本页不计数。'
      : off ? '已排除。本次打开时已发出的记录不会撤回。' : '';
  }
  function sync() {
    off = saved();
    if (off !== false) muted = true;
    updateChoice();
  }
  addEventListener('storage', e => { if (e.key === key || e.key === null) sync(); });
  addEventListener('pageshow', e => { if (e.persisted) sync(); });
  if (privacy) {
    updateChoice();
    exclude.addEventListener('change', () => {
      const requested = exclude.checked;
      muted = true;
      try {
        if (requested) localStorage.setItem(key, '1');
        else localStorage.removeItem(key);
        off = saved() === requested ? requested : null;
      } catch { off = null; }
      updateChoice();
      if (off === false) privacy.querySelector('p').textContent = '下次打开书页时恢复统计。';
    });
    if (settings) {
      document.getElementById('copyright').open = true;
      requestAnimationFrame(() => privacy.scrollIntoView({block:'center'}));
    }
  }
  function count(label) {
    if (blocked()) return;
    try {
      fetch('https://yupu-events.byebyebryan.com/api/event', {
        method:'POST', body:label, keepalive:true, credentials:'omit',
        referrerPolicy:'no-referrer', redirect:'error',
      }).catch(() => {});
    } catch { /* 即使统计被拦截也可以照常阅读。 */ }
  }

  function countEntry() {
    const mode = performance.getEntriesByType('navigation')[0]?.type;
    if (mode === 'reload' || mode === 'back_forward') return;
    const from = turn ? turn.source : source();
    if (from) count('source.' + from);
    if (turn?.action === 'start') count('start');
    if (turn?.action === 'resume') count('resume.' + story);
  }

  function clicked(event) {
    if (blocked() || !event.isTrusted || event.defaultPrevented || event.button !== 0) return;
    const summary = event.target.closest('.downloads summary');
    if (summary && !summary.parentElement.open) {
      // 等浏览器真正展开，收起、打开目录时的自动折叠和脚本切换都不算。
      setTimeout(() => { if (summary.parentElement.open) count('formats'); }, 0);
      return;
    }
    const link = event.target.closest('a[href]');
    if (!link || link.origin !== location.origin) return;
    if (link.matches('a.download[download]')) {
      const file = /^yupu\.(epub|pdf|txt|md)$/.exec(link.getAttribute('href'));
      if (file) count(file[1]);
      return;
    }
    const target = Array.from(document.querySelectorAll('.contents a[data-id]')).find(a => a.pathname === link.pathname);
    if (target || ['/index.html', '/about.html', '/guestbook.html'].includes(link.pathname)) {
      markTurn(event, link);
    }
    if (!target) return;
    const id = target.dataset.id;
    if (link.matches('.pager a[rel="next"]')) {
      count('next');
      count('turn.' + id);
    } else if (link.matches('.resume')) {
      count('resume.' + id);
    } else if (link.matches('.start-reading') || link.querySelector('.first-time')?.getClientRects().length) {
      count(link.textContent.includes('再读一遍') ? 'again' : 'start');
    } else if (link.querySelector('.again')) {
      count('restart');
    } else if (link.closest('.contents')) {
      count('toc.' + id);
    }
  }

  // 只看最后一段和封底那句话。末行在前台连续可见三秒才记一次。
  function watchEnd() {
    if (!window.IntersectionObserver) return;
    const targets = new Map();
    const visible = new Set();
    const timers = new Map();
    const header = document.querySelector('.running');
    function ready(node) {
      if (blocked() || document.hidden || document.querySelector('dialog[open]') || !visible.has(node)) return false;
      const rect = node.getBoundingClientRect();
      const top = Math.max(0, header?.getBoundingClientRect().bottom || 0);
      return rect.height > 0 && rect.bottom <= innerHeight + 1 && rect.bottom - Math.min(20, rect.height) >= top;
    }
    function check() {
      for (const [node, label] of targets) {
        if (!ready(node)) {
          clearTimeout(timers.get(node));
          timers.delete(node);
        } else if (!timers.has(node)) {
          timers.set(node, setTimeout(() => {
            timers.delete(node);
            if (!ready(node)) return;
            observer.unobserve(node);
            targets.delete(node);
            visible.delete(node);
            count(label);
            if (!targets.size) cleanup();
          }, 3000));
        }
      }
    }
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (entry.isIntersecting) visible.add(entry.target);
        else visible.delete(entry.target);
      }
      check();
    });
    const dialogs = new MutationObserver(check);
    const events = ['pagehide','pageshow','resize','scroll'];
    function onView(e) {
      if (e.type === 'pagehide') {
        for (const timer of timers.values()) clearTimeout(timer);
        timers.clear();
      } else if (visible.size) check();
    }
    function cleanup() {
      dialogs.disconnect();
      observer.disconnect();
      for (const e of events) removeEventListener(e, onView);
      document.removeEventListener('visibilitychange', check);
    }
    const last = document.querySelector('article .prose p:last-of-type');
    const back = document.querySelector('#back p');
    if (last) targets.set(last, 'end.' + story);
    if (back) targets.set(back, 'back');
    for (const node of targets.keys()) observer.observe(node);
    for (const dialog of document.querySelectorAll('dialog')) dialogs.observe(dialog, {attributes:true, attributeFilter:['open']});
    for (const e of events) addEventListener(e, onView, {passive:true});
    document.addEventListener('visibilitychange', check);
  }

  // 首页才加载核对过的 Cloudflare 脚本。跳过带来源和参数的链接。
  function measureCover() {
    if (blocked() || document.referrer || location.search ||
        !['', '#cover', '#inside', '#contents', '#copyright'].includes(location.hash)) return;
    const tag = document.createElement('script');
    tag.type = 'module';
    tag.async = true;
    tag.src = 'https://static.cloudflareinsights.com/beacon.min.js';
    tag.integrity = 'sha384-DSBfgE0somecFTMgit0M4sNXN8O0JQ/LGM3DGGPVvgXIPZvW+H1zSYjc6O83LLBv';
    tag.crossOrigin = 'anonymous';
    tag.referrerPolicy = 'no-referrer';
    tag.dataset.cfBeacon = JSON.stringify({ token:beacon, spa:false });
    document.head.append(tag);
  }

  function start() {
    if (blocked()) return;
    count(counter);
    countEntry();
    document.addEventListener('click', clicked);
    if (story) {
      document.addEventListener('yupu:copied', () => count('copy.' + story));
      watchEnd();
    }
    if (home && beacon) {
      if (document.readyState === 'complete') measureCover();
      else addEventListener('load', measureCover, {once:true});
    }
  }
  if (document.prerendering) document.addEventListener('prerenderingchange', start, {once:true});
  else start();
})();
