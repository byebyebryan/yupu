(() => {
  'use strict';
  const { $, topics, title, about, sheet, form, words, len, entry, blank, element,
    show, status, count, valid, lock, request, pages } = window.yupu.letters;
  const sitekey = document.currentScript.dataset.sitekey;
  const endpoint = 'https://yupu-guestbook.byebyebryan.com/api/letters';
  const origin = topics.find(([key]) => key !== 'book' && '#' + key === location.hash);
  if (origin) {
    const edition = document.documentElement.dataset.edition;
    const key = 'yupu.guestbook.' + edition;
    // 刷新留言簿后按原来的 anchor 返回。
    let saved = history.state?.[key] || window.yupu.read('bookmark.' + edition);
    try {
      const actual = JSON.parse(sessionStorage.getItem(key));
      sessionStorage.removeItem(key);
      if (actual?.page === origin[0]) {
        saved = actual;
        history.replaceState({ ...history.state, [key]: actual }, '');
      }
    } catch { /* 存储不可用时按篇目返回。 */ }
    const anchor = saved?.page === origin[0] && /^(chapter|story|p\d+|s\d+|note|back)$/.test(saved.anchor)
      ? saved.anchor : 'story';
    $('return').href = origin[2] + '.html#' + anchor;
    $('return').querySelector('span').textContent = '回到' + about(origin[0]);
  }

  const filter = $('filter'), subject = $('subject'), sig = $('sig');
  filter.add(new Option('全部留言', 'all'));
  for (const [key, name] of topics) {
    filter.add(new Option(name, key));
    subject.add(new Option(name, key));
  }
  filter.value = origin?.[0] || 'all';
  const list = pages({
    get: page => request(endpoint + '?topic=' + filter.value + '&page=' + page),
    render: entry,
    empty: () => blank(filter.value === 'all' ? '这一页还空着。' : '这里还没有公开的留言。',
      element('p', 'invitation', '读到这儿，你想起了什么？')),
    after: data => { $('total').textContent = data.total + ' 则'; },
    failed: e => e.status === 429 ? '翻得太快了，请等一分钟。' : '暂时没能翻开留言簿。'
  });
  filter.onchange = () => {
    $('current-filter').textContent = filter.value === 'all' ? '全部留言' : title(filter.value);
    $('total').textContent = '';
    list.load();
  };
  filter.onchange();

  // 读信不请求 Turnstile。收起纸张就销毁这一次的验证，不存验证凭证。
  let loading, widget, timer, generation = 0, token = '', busy = false;
  function library() {
    if (window.turnstile?.render) return Promise.resolve(window.turnstile);
    if (!loading) {
      loading = new Promise((resolve, reject) => {
        const script = document.createElement('script');
        // 组件异步加载，等它自己的 onload 通知后再 render。
        const timeout = setTimeout(() => script.onerror(), 18000);
        window.yupuTurnstileLoaded = () => {
          clearTimeout(timeout);
          delete window.yupuTurnstileLoaded;
          resolve(window.turnstile);
        };
        script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=yupuTurnstileLoaded';
        script.async = true;
        script.onerror = () => {
          clearTimeout(timeout);
          script.remove();
          delete window.yupuTurnstileLoaded;
          loading = null;
          reject(new Error('script'));
        };
        document.head.append(script);
      });
    }
    return loading;
  }
  function clear() {
    ++generation;
    clearTimeout(timer);
    token = '';
    $('send').disabled = true;
    if (widget != null) {
      try { window.turnstile.remove(widget); } catch { /* 组件已离开页面。 */ }
      widget = null;
    }
    $('challenge').replaceChildren();
  }
  async function verify() {
    clear();
    const turn = generation;
    const note = $('verification');
    note.textContent = '正在加载防刷验证…';
    $('retry').hidden = true;
    function update(value, message, retry = false) {
      if (generation !== turn || busy) return;
      clearTimeout(timer);
      token = value;
      $('send').disabled = !token;
      note.textContent = message;
      $('retry').hidden = !retry;
    }
    function fail() {
      update('', '验证没能完成。请检查网络或浏览器设置。', true);
      return true;
    }
    timer = setTimeout(() => update('', '验证还没完成。', true), 18000);
    try {
      const api = await library();
      if (generation !== turn) return;
      note.textContent = '';
      $('retry').hidden = true;
      const box = $('challenge');
      widget = api.render(box, {
        sitekey, action: 'guestbook', language: 'zh-cn',
        theme: document.documentElement.dataset.theme === 'night' ? 'dark' : 'light',
        size: box.clientWidth < 300 ? 'compact' : 'flexible',
        'response-field': false, retry: 'never', 'refresh-expired': 'manual',
        callback: value => update(value, ''),
        'error-callback': fail,
        'expired-callback': () => update('', '验证已过期，写好的话还在。', true),
        'timeout-callback': () => update('', '验证超时，写好的话还在。', true),
      });
    } catch { fail(); }
  }
  $('retry').onclick = verify;
  sheet.addEventListener('close', clear);
  // 未寄出的文字只随当前页面保留，不送往统计接口，不写浏览器存储。
  function sync() {
    $('current-subject').textContent = about(subject.value);
    $('consent').textContent = form.elements.audience.value === 'pending'
      ? '老程看过并同意后，留言和署名才会公开。' : '这是悄悄话，不会出现在留言簿里。';
    count();
    if (len(sig.value.trim()) > 16) $('problem').textContent = '署名最多 16 个字。';
  }
  $('write').onclick = () => {
    if (!words.value && !sig.value) {
      form.reset();
      subject.value = filter.value === 'all' ? 'book' : filter.value;
    }
    sync();
    show('compose', '写几句');
    verify();
  };
  form.oninput = subject.onchange = sync;
  let last;
  form.onsubmit = async e => {
    e.preventDefault();
    if (busy || !token || !valid()) return;
    if (len(sig.value.trim()) > 16) {
      $('problem').textContent = '署名最多 16 个字。';
      sig.focus();
      return;
    }
    const data = {topic: subject.value, name: sig.value.trim(), text: words.value.trim(),
      audience: form.elements.audience.value};
    // 丢了回执时用同一个随机编号重试，防止一封信收两份。
    const stamp = JSON.stringify(data);
    if (last?.stamp !== stamp) {
      const bytes = crypto.getRandomValues(new Uint8Array(16));
      last = {stamp, key: Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')};
    }
    busy = true;
    lock(true);
    status('正在投递…');
    try {
      const result = await request(endpoint, {...data, key:last.key, token});
      if (!result.received) throw new Error('receipt');
      const privateNote = data.audience === 'private';
      $('done-text').textContent = privateNote ? '悄悄话已经投进老程的信箱。' : '留言已经投进老程的信箱。';
      $('done-hint').textContent = privateNote ? '只有老程能看到。' : '老程看过并同意后，才会放上留言簿。';
      form.reset();
      last = null;
      clear();
      show('done', '收到了');
    } catch (err) {
      status(({
        400:'请检查字数、署名或特殊字符。',
        403:'没能通过验证，请再试一次。',
        409:'投递编号冲突，请再试一次。',
        429:'请等一分钟再投递。'
      })[err.status] || '没收到回执。写好的话还在，可以原样重试。', true);
      if (err.status === 409) last = null;
    } finally {
      busy = false;
      lock(false);
      if (sheet.open && !$('compose').hidden) verify();
    }
  };
  addEventListener('pagehide', clear);
  addEventListener('pageshow', e => {
    if (!e.persisted) return;
    list.reload();
    if (sheet.open && !$('compose').hidden) verify();
  });
})();
