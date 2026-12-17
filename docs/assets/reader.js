(() => {
  const { read, write, apply, prefs } = window.yupu;
  const root = document.documentElement;
  const page = document.body.dataset.page;
  const markKey = 'bookmark.' + root.dataset.edition;
  const one = s => document.querySelector(s);
  const all = s => Array.from(document.querySelectorAll(s));
  const byId = id => document.getElementById(id);

  // 翻篇时旧页还会保存一次进度。等目标页真的打开，再把书签移到篇首或章引。
  // 临时标记只在本标签页传递。从目录探看另一篇、取消跳转或另开标签页不算翻篇。
  const turnKey = 'yupu.turn.' + root.dataset.edition;
  try {
    const target = sessionStorage.getItem(turnKey);
    sessionStorage.removeItem(turnKey);
    if (page && target === location.href) {
      write(markKey, { page, anchor: location.hash === '#story' ? 'story' : 'chapter' });
    }
  } catch { /* 无存储权限时仍可直接翻篇。 */ }
  function turn(e) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    try { sessionStorage.setItem(turnKey, e.currentTarget.href); }
    catch { /* 不影响普通链接。 */ }
  }

  // 下载栏在目录末尾。展开后把说明带入视野，篇内只滚目录，不动正文。
  const info = byId('copyright');
  info?.addEventListener('toggle', () => {
    if (info.open) info.scrollIntoView({ block: 'nearest' });
  });
  if (!page) {
    // 从下载件的「版本与版权」直达说明。没有脚本时仍可点摘要展开。
    function revealPublication() {
      if (info && location.hash === '#copyright') info.open = true;
    }
    revealPublication();
    addEventListener('hashchange', revealPublication);
    const starts = all('.start-reading, .first-time');
    // 09 → 10 只在首页续读时回看旧书签。每一行记旧段号起点及从那里起的总偏移。
    // 被并掉的段落落到相邻的那句。保留旧书签，新版有了自己的进度就以新版为准。
    function previousBookmark() {
      if (root.dataset.edition !== 'dd3bb0b97b94') return null;
      const old = read('bookmark.96481fc6a677');
      if (!/^p[1-9]\d*$/.test(old?.anchor)) return old;
      const n = Number(old.anchor.slice(1));
      const shifts = {
        s2: [[671, -1]],
        s3: [[194, 1]],
        s4: [[371, -1]],
        s5: [[208, 12]],
        s7: [[272, -1], [359, 0]],
        s9: [[81, 1], [104, 2], [138, 3], [325, 4]],
      };
      let offset = 0;
      for (const [start, shift] of (Object.hasOwn(shifts, old.page) ? shifts[old.page] : [])) {
        if (n >= start) offset = shift;
      }
      return { page: old.page, anchor: 'p' + (n + offset) };
    }
    function resume() {
      const mark = read(markKey) || previousBookmark();
      const item = all('[data-id]').find(a => a.dataset.id === mark?.page);
      const finished = item && mark.anchor === 'back';
      const valid = item && /^(chapter|story|s\d+|p\d+|note)$/.test(mark.anchor);
      for (const label of starts) {
        label.textContent = finished ? '再读一遍' : '开始阅读';
        const a = label.closest('a');
        if (finished) a.addEventListener('click', turn);
        else a.removeEventListener('click', turn);
      }
      for (const a of all('.resume')) {
        a.hidden = !valid;
        if (valid) {
          a.href = item.getAttribute('href').split('#')[0] + '#' + mark.anchor;
          a.querySelector('span').textContent = '接着读《' + item.textContent.trim() + '》';
        } else {
          a.removeAttribute('href');
          a.querySelector('span').textContent = '';
        }
      }
    }
    resume();
    addEventListener('pageshow', resume);
    addEventListener('storage', resume);
    return;
  }

  one('.pager a[rel="next"]')?.addEventListener('click', turn);
  const header = one('.running');
  const barHeight = () => header.offsetHeight;
  const sections = all('.prose h2');
  const blocks = all('#chapter, #story, .prose > [id], #note, #back');
  const catalog = byId('catalog');
  const options = byId('options');
  const jumps = one('.jumps');
  const size = () => parseInt(getComputedStyle(root).getPropertyValue('--size'), 10);
  const output = one('.stepper output');
  const manual = one('.manual-link');
  const status = one('.copy-result');
  let active = false;
  let lastY = scrollY;
  let startY = scrollY;
  let timer;
  let lastSpot;

  // 找出页眉下第一个还没读完的段落。切换字形、字号和方向时，以它为参照。
  function spot() {
    const line = barHeight() + 30;
    let a = 0, b = blocks.length - 1;
    while (a < b) {
      const m = (a + b) >> 1;
      if (blocks[m].getBoundingClientRect().bottom < line) a = m + 1;
      else b = m;
    }
    const node = blocks[a];
    const top = node.getBoundingClientRect().top;
    return { node, top };
  }
  // 从目录去留言，再回来时仍停在刚才那一段，不改全书书签。
  one('.to-guest')?.addEventListener('click', e => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    try {
      sessionStorage.setItem('yupu.guestbook.' + root.dataset.edition,
        JSON.stringify({ page, anchor: spot().node.id }));
    } catch { /* 不影响按篇目返回。 */ }
  });
  function restore(anchor) {
    if (anchor && scrollY > 0) {
      const delta = anchor.node.getBoundingClientRect().top - anchor.top;
      if (Math.abs(delta) >= 1) window.scrollBy(0, delta);
    }
  }
  function remember() {
    if (!active || document.hidden && !lastSpot) return;
    clearTimeout(timer);
    lastSpot = spot();
    const node = lastSpot.node;
    const id = node.id;
    if (id === 'chapter' || id === 'story') return;
    write(markKey, { page, anchor: id });
  }
  function currentSection() {
    let id;
    for (const h of sections) {
      if (h.getBoundingClientRect().top > barHeight() + 65) break;
      id = h.id;
    }
    for (const a of all('.jumps nav a')) {
      if (a.hash === '#' + id) a.setAttribute('aria-current', 'location');
      else a.removeAttribute('aria-current');
    }
  }
  function showTools() {
    header.classList.remove('away');
    lastY = startY = scrollY;
  }
  function onScroll() {
    if (!active) return;
    const y = Math.max(0, scrollY);
    if ((y - lastY) * (lastY - startY) < 0) startY = lastY;
    if (y < barHeight() || y < startY - 10) header.classList.remove('away');
    else if (y > startY + 26) header.classList.add('away');
    lastY = y;
    clearTimeout(timer);
    timer = setTimeout(remember, 180);
  }
  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('pagehide', remember);
  document.addEventListener('visibilitychange', () => { if (document.hidden) remember(); });
  addEventListener('hashchange', () => {
    if (location.hash === '#back') header.classList.add('away');
    else showTools();
    if (/^#s\d+$/.test(location.hash)) remember();
  });
  let priorWidth = innerWidth;
  addEventListener('resize', () => {
    if (!active || innerWidth === priorWidth) return;
    priorWidth = innerWidth;
    restore(lastSpot);
    lastSpot = spot();
  });

  function updateControls() {
    output.value = String(size());
    one('[data-step="-1"]').disabled = size() <= 15;
    one('[data-step="1"]').disabled = size() >= 28;
    for (const radio of all('.setting input')) radio.checked = prefs[radio.name] === radio.value;
  }
  // 目录或留言簿在另一标签页换了底色，已打开的「阅读设置」也要跟上。
  addEventListener('storage', () => { if (options.open) updateControls(); });
  function adjust(name, value) {
    const anchor = spot();
    prefs[name] = value;
    apply();
    updateControls();
    write('preferences', prefs);
    restore(anchor);
    lastSpot = spot();
    showTools();
  }
  for (const radio of all('.setting input')) {
    radio.addEventListener('change', () => adjust(radio.name, radio.value));
  }
  for (const b of all('[data-step]')) {
    b.addEventListener('click', () => adjust('size', Math.min(28, Math.max(15, size() + Number(b.dataset.step)))));
  }

  if (typeof catalog.showModal === 'function') {
    root.classList.add('js');
    for (const a of all('[data-open]')) {
      const panel = byId(a.dataset.open);
      a.setAttribute('aria-haspopup', 'dialog');
      a.setAttribute('aria-controls', panel.id);
      a.addEventListener('click', e => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        if (panel === catalog) {
          if (jumps) jumps.open = false;
          if (info) info.open = false;
          currentSection();
        } else {
          updateControls();
          status.textContent = '';
          manual.hidden = true;
        }
        panel.showModal();
        panel.querySelector('.sheet-scroll').scrollTop = 0;
      });
    }
    for (const panel of [catalog, options]) {
      panel.addEventListener('click', e => {
        if (e.target === panel || e.target.closest('[data-close], a:not([download])')) panel.close();
      });
      panel.addEventListener('close', showTools);
    }
  }
  // 普通 HTTP 或文件预览也能复制。复制篇首地址，不夹带个人读到的段落。
  one('[data-share]').addEventListener('click', async () => {
    const url = new URL('#story', location.href);
    url.search = '';
    const success = () => {
      manual.hidden = true;
      status.textContent = '已复制本篇链接';
    };
    try {
      await navigator.clipboard.writeText(url.href);
      success();
    } catch {
      manual.value = url.href;
      manual.hidden = false;
      manual.focus();
      manual.select();
      try { if (document.execCommand('copy')) return success(); }
      catch { /* 保留可选中的链接。 */ }
      status.textContent = '请复制下方链接';
    }
  });

  // 先等字库排好版再定位书签。浏览器回退时保留自己的历史位置。
  const initial = location.hash;
  const fromHistory = performance.getEntriesByType('navigation')[0]?.type === 'back_forward';
  let touched = false;
  for (const event of ['pointerdown', 'keydown', 'wheel', 'touchstart']) {
    addEventListener(event, () => { touched = true; }, { once: true, passive: true });
  }
  function ready() {
    if (active) return;
    if (initial && initial === location.hash && !touched && !fromHistory) {
      byId(initial.slice(1))?.scrollIntoView({ block: 'start' });
    }
    active = true;
    showTools();
    if (initial === '#back') header.classList.add('away');
    lastSpot = spot();
  }
  document.fonts.ready.then(ready);
  setTimeout(ready, 1600);
})();
