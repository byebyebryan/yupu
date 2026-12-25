(() => {
  const { read, write, apply, prefs } = window.yupu;
  const root = document.documentElement;
  const page = document.body.dataset.page;
  const markKey = 'bookmark.' + root.dataset.edition;
  const one = s => document.querySelector(s);
  const all = s => Array.from(document.querySelectorAll(s));
  const byId = id => document.getElementById(id);
  const introduction = one('.open-book .resume');

  // 翻篇时旧页可能还有未存的进度。等目标页真的打开，再把书签移到篇首或章引。
  // 临时标记只在本标签页传递。从目录探看另一篇、取消跳转或另开标签页不算翻篇。
  const turnKey = 'yupu.turn.' + root.dataset.edition;
  if (!introduction) {
    try {
      const target = sessionStorage.getItem(turnKey);
      sessionStorage.removeItem(turnKey);
      if (page && target === location.href) {
        write(markKey, { page, anchor: location.hash === '#story' ? 'story' : 'chapter' });
      }
    } catch { /* 无存储权限时仍可直接翻篇。 */ }
  }
  function turn(e) {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    try { sessionStorage.setItem(turnKey, e.currentTarget.href); }
    catch { /* 不影响普通链接。 */ }
  }

  // 目录末尾按需展开格式和说明。篇内只滚目录，不动正文。
  const info = byId('copyright');
  const extras = all('.book-links details');
  for (const item of extras) {
    item.addEventListener('toggle', () => {
      if (!item.open) return;
      // 选格式时把下面的版权入口也留在视野里。若说明已经展开，只看本次选中的部分。
      const target = item === info || info?.open ? item : item.parentElement;
      target.scrollIntoView({ block: 'nearest' });
    });
  }
  if (!page && !introduction) {
    // 先看见教学楼。已经翻开、往下滑或直接进目录时，不必等封面。
    const sky = one('.front .sky');
    const river = one('.river [data-src]');
    function loadRiver() {
      if (!river?.hidden) return;
      river.src = river.dataset.src;
      river.hidden = false;
    }
    if (sky.complete || scrollY > 0 || location.hash && location.hash !== '#cover') loadRiver();
    else {
      sky.addEventListener('load', loadRiver, { once: true });
      sky.addEventListener('error', loadRiver, { once: true });
      addEventListener('scroll', loadRiver, { once: true, passive: true });
      for (const a of all('.unfold, .cover-toc')) a.addEventListener('click', loadRiver, { once: true });
    }
    // 从下载件的「版本与版权」直达说明。没有脚本时仍可点摘要展开。
    function revealPublication() {
      if (info && location.hash === '#copyright') info.open = true;
    }
    revealPublication();
    addEventListener('hashchange', revealPublication);
  }
  if (!page) {
    const starts = all('.start-reading, .first-time');
    const stories = introduction ? JSON.parse(introduction.dataset.stories) : null;
    // 09 → 10 只在续读时回看旧书签。每一行记旧段号起点及从那里起的总偏移。
    // 被并掉的段落落到相邻的那句。保留旧书签，新版有了自己的进度就以新版为准。
    function previousBookmark() {
      if (root.dataset.edition !== 'dd3bb0b97b94') return null;
      const old = read('bookmark.96481fc6a677');
      if (typeof old?.page !== 'string' || typeof old.anchor !== 'string') return null;
      if (!/^p[1-9]\d*$/.test(old.anchor)) return old;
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
    function destination(mark) {
      if (typeof mark?.page !== 'string' || typeof mark.anchor !== 'string') return;
      if (!/^(chapter|story|s[1-9]\d*|p[1-9]\d*|note|back)$/.test(mark.anchor)) return;
      if (!stories) {
        const link = all('.contents a[data-id]').find(a => a.dataset.id === mark.page);
        if (link) return { file: link.getAttribute('href').split('#')[0], title: link.textContent.trim() };
        return;
      }
      if (!Object.hasOwn(stories, mark.page)) return;
      const entry = stories[mark.page];
      const { anchor } = mark;
      if (anchor === 'story' || (anchor === 'chapter' && entry.chapter) || (anchor === 'note' && entry.note)) return entry;
      const n = Number(anchor.slice(1));
      if (anchor.startsWith('s') && n <= entry.sections) return entry;
      if (anchor.startsWith('p') && n <= entry.last && !entry.skip.includes(n)) return entry;
    }
    function resume() {
      const mark = read(markKey) || previousBookmark();
      const item = destination(mark);
      const finished = item && mark.anchor === 'back';
      const valid = item && !finished;
      for (const label of starts) {
        label.textContent = finished ? '再读一遍' : '开始阅读';
        const a = label.closest('a');
        if (finished) a.addEventListener('click', turn);
        else a.removeEventListener('click', turn);
      }
      for (const a of all('.resume')) {
        a.hidden = !valid;
        if (valid) {
          a.href = item.file + '#' + mark.anchor;
          if (introduction) a.dataset.target = mark.page;
          a.querySelector('span').textContent = '接着读《' + item.title + '》';
        } else {
          a.removeAttribute('href');
          if (introduction) delete a.dataset.target;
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
  const readingLine = () => barHeight() + 30;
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
  let pending;
  let lastSpot;
  let focusScroll;
  let otherReader = false;

  // 找出页眉下第一个还没读完的段落。切换字形、字号和方向时，以它为参照。
  function spot() {
    const line = readingLine();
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
  function restore(anchor, fromJump = false) {
    if (anchor && (scrollY > 0 || fromJump)) {
      const box = anchor.node.getBoundingClientRect();
      // 长段落转到横屏后可能只剩几行。沿用旧偏移时，也要让末行留在页眉下。
      const top = Math.max(anchor.top, readingLine() + 1 - box.height);
      const delta = Math.round(box.top - top);
      if (delta) window.scrollBy(0, delta);
    }
    // 排版引起的滚动不算翻动书页。
    lastY = startY = Math.max(0, scrollY);
    lastSpot = spot();
  }
  function cancelSave() {
    clearTimeout(pending?.timer);
    pending = undefined;
  }
  function remember(id) {
    cancelSave();
    otherReader = false;
    write(markKey, { page, anchor: id });
  }
  // Firefox 定位段首后有时会再取整一像素，不能因此改写别页的书签。
  const moved = () => Math.abs(Math.max(0, scrollY) - lastY) > 1;
  function flush() {
    // 页面变为后台时只补存还没落盘的滚动。之后关闭旧页不能把新页的书签抢回来。
    if (!active || focusScroll) return;
    let id = pending?.id;
    if (moved()) {
      lastY = Math.max(0, scrollY);
      lastSpot = spot();
      id = lastSpot.node.id;
    }
    if (!id || id === 'chapter' || id === 'story') return cancelSave();
    remember(id);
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
  // Tab 可能把焦点从篇首直接送到封底。保留原生的焦点顺序和可见性，
  // 只把这次自动滚动排除在阅读进度之外。翻页键和滚轮仍可立即接着读。
  function endFocusScroll() {
    if (!focusScroll) return;
    cancelAnimationFrame(focusScroll);
    focusScroll = undefined;
    lastY = startY = Math.max(0, scrollY);
    lastSpot = spot();
  }
  addEventListener('keydown', e => {
    if (e.key !== 'Tab') return endFocusScroll();
    flush();
    endFocusScroll();
    focusScroll = requestAnimationFrame(() => {
      focusScroll = requestAnimationFrame(endFocusScroll);
    });
  });
  for (const event of ['wheel', 'pointerdown', 'touchstart']) {
    addEventListener(event, endFocusScroll, { passive: true });
  }
  function onScroll() {
    const y = Math.max(0, scrollY);
    if (!active || focusScroll) {
      // 第一滚轮事件送到时，浏览器可能已经滚完，保留它之前的起点。
      lastY = startY = y;
      return;
    }
    if (document.hidden || !moved()) return;
    // 转屏用眼前的位置，不等写书签的 180 毫秒。存盘时沿用改宽前读到的段落。
    lastSpot = spot();
    if ((y - lastY) * (lastY - startY) < 0) startY = lastY;
    if (y < barHeight() || y < startY - 10) header.classList.remove('away');
    else if (y > startY + 26) header.classList.add('away');
    lastY = y;
    cancelSave();
    pending = { id: lastSpot.node.id, timer: setTimeout(flush, 180) };
  }
  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
  addEventListener('storage', e => {
    if (e.key !== 'yupu.' + markKey && e.key !== null) return;
    otherReader = true;
    cancelSave();
  });
  // 篇首链接里的 #story 不会随阅读更新。跳节前单独记住这条历史记录
  // 读到了哪里。保留浏览器的原生锚点、前进后退和跨页面滚动恢复。
  const historyKey = 'yupu.position.' + root.dataset.edition + '.' + page;
  for (const link of all('.jumps nav a')) {
    link.addEventListener('click', e => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const { node, top } = spot();
      try {
        history.replaceState({ ...history.state, [historyKey]: { id: node.id, top } }, '');
      } catch { /* 无历史记录权限时照常跳节。 */ }
      otherReader = false;
    });
  }
  addEventListener('hashchange', () => {
    if (location.hash === '#back') header.classList.add('away');
    else showTools();
    const prior = history.state?.[historyKey];
    const node = prior && byId(prior.id);
    if (node && Number.isFinite(prior.top)) {
      restore({ node, top: prior.top }, true);
    } else if (/^#s\d+$/.test(location.hash)) {
      lastSpot = spot();
    } else return;
    if (otherReader) cancelSave();
    else remember(lastSpot.node.id);
  });
  let priorWidth = innerWidth;
  addEventListener('resize', () => {
    if (!active || innerWidth === priorWidth) return;
    priorWidth = innerWidth;
    restore(lastSpot);
  });

  function updateControls() {
    output.value = String(size());
    one('[data-step="-1"]').disabled = size() <= 15;
    one('[data-step="1"]').disabled = size() >= 28;
    for (const radio of all('.setting input')) radio.checked = prefs[radio.name] === radio.value;
  }
  function syncReader(next) {
    const anchor = active && (next.size !== prefs.size || next.face !== prefs.face) ? spot() : null;
    Object.assign(prefs, next);
    apply();
    if (options.open) updateControls();
    if (!anchor) return;
    restore(anchor);
    // 从黑体换回宋体时，字库可能还在路上。其间读者已翻动就不再拉回。
    if (document.fonts.status === 'loading') {
      const placed = lastSpot;
      const y = scrollY;
      document.fonts.ready.then(() => {
        if (lastSpot === placed && scrollY === y) restore(anchor);
      });
    }
  }
  window.yupu.syncReader = syncReader;
  function adjust(name, value) {
    syncReader({ ...prefs, [name]: value });
    write('preferences', prefs);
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
          for (const item of extras) item.open = false;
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
  one('[data-share]').addEventListener('click', async event => {
    const url = new URL('#story', location.href);
    url.search = '';
    const success = () => {
      manual.hidden = true;
      status.textContent = '已复制本篇链接';
      if (event.isTrusted) document.dispatchEvent(new Event('yupu:copied'));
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

  // 慢网下浏览器会先用替代字定位一次。字库排好前的自动滚动不算阅读。
  // 如果读者已经动手，立即跟随读者，字库到齐后不再拉回篇首或书签。
  const initial = location.hash;
  const fromHistory = performance.getEntriesByType('navigation')[0]?.type === 'back_forward';
  function ready() {
    if (active) return;
    active = true;
    if (initial === '#back') header.classList.add('away');
    lastSpot = spot();
  }
  for (const event of ['pointerdown', 'keydown', 'wheel', 'touchstart']) {
    addEventListener(event, ready, { once: true, passive: true });
  }
  document.fonts.ready.then(() => {
    if (active) return;
    if (initial && initial === location.hash && !fromHistory) {
      byId(initial.slice(1))?.scrollIntoView({ block: 'start' });
    }
    showTools();
    ready();
  });
})();
