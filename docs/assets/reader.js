(() => {
  const { read, write, apply, prefs } = window.yupu;
  const root = document.documentElement;
  const page = document.body.dataset.page;
  const markKey = 'bookmark.' + root.dataset.edition;
  const one = s => document.querySelector(s);
  const all = s => Array.from(document.querySelectorAll(s));
  const byId = id => document.getElementById(id);

  if (!page) {
    function resume() {
      const mark = read(markKey);
      const item = all('[data-id]').find(a => a.dataset.id === mark?.page);
      const valid = item && /^(chapter|story|s\d+|p\d+|note|back)$/.test(mark.anchor);
      for (const a of all('.resume')) {
        a.hidden = !valid;
        if (valid) {
          a.href = item.getAttribute('href').split('#')[0] + '#' + mark.anchor;
          a.querySelector('span').textContent = '接着读《' + item.textContent.trim() + '》';
        }
      }
    }
    resume();
    addEventListener('pageshow', resume);
    addEventListener('storage', resume);
    return;
  }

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
