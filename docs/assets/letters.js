// 读者页和私人信箱共用一套排字、翻页和对话框。来信、署名、回信一律按纯文本显示。
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const {write, prefs, apply} = window.yupu;
  const topics = [
    ['book','整本书','index'], ['s1','机器人','jiqiren'], ['s2','三条船','santiaochuan'],
    ['s3','第四个种族','disigezhongzu'], ['s4','文曲星','wenquxing'], ['s5','暑假作业','shujiazuoye'],
    ['s6','收音机','shouyinji'], ['s7','四驱车','siquche'], ['s8','足球队','zuqiudui'], ['s9','晚自习','wanzixi']
  ];
  const title = key => topics.find(row => row[0] === key)?.[1] || '整本书';
  const about = key => key === 'book' ? title(key) : '《' + title(key) + '》';
  const sheet = $('sheet'), form = $('say'), words = $('words');
  const len = s => Array.from(s).length;
  function element(tag, cls = '', text = '') {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    node.textContent = text;
    return node;
  }
  function button(text, handler, cls) {
    const b = element('button', cls, text);
    b.type = 'button';
    b.addEventListener('click', handler);
    return b;
  }
  function themeName() {
    const night = document.documentElement.dataset.theme === 'night';
    $('theme').querySelector('use').setAttribute('href', night ? '#sun' : '#moon');
    $('theme').setAttribute('aria-label', night ? '切换到日间' : '切换到夜间');
    $('theme').title = $('theme').getAttribute('aria-label');
  }
  $('theme').onclick = () => {
    prefs.theme = document.documentElement.dataset.theme === 'night' ? 'day' : 'night';
    write('preferences', prefs);
    apply();
    themeName();
  };
  themeName();
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', themeName);

  function entry(row) {
    const article = element('article', 'letter');
    const header = element('header', 'letter-byline');
    const writer = element('div', 'writer');
    writer.append(element('bdi', 'signature', row.name || '匿名'),
      element('span', 'subject', row.topic === 'book' ? '写给《榆浦》' : '读' + about(row.topic)));
    const when = element('time', '', row.day.replaceAll('-', '.'));
    when.dateTime = row.day;
    header.append(writer, when);
    article.append(header);
    for (const p of row.text.split(/\n+/)) article.append(element('p', 'message', p));
    if (row.reply) {
      const aside = element('div', 'response');
      aside.append($('imprint').content.cloneNode(true), element('p', '', row.reply));
      article.append(aside);
    }
    return article;
  }
  function blank(line, more) {
    const box = element('div', 'empty');
    const pic = element('img');
    pic.src = 'assets/boat-2.svg';
    pic.alt = '';
    box.append(pic, element('p', '', line));
    if (more) box.append(more);
    return box;
  }
  function notice(message, control) {
    $('receipt').replaceChildren(element('span', '', message));
    $('receipt').hidden = !message;
    if (control) $('receipt').append(control);
  }
  function focusTop() {
    const top = $('top');
    const y = top.getBoundingClientRect().top;
    if (y < 0 || y > innerHeight * .55) top.scrollIntoView();
    top.focus({preventScroll:true});
  }
  function show(id, heading) {
    for (const section of sheet.querySelectorAll('section')) section.hidden = section.id !== id;
    $('sheet-title').textContent = heading;
    if (!sheet.open) sheet.showModal();
    sheet.scrollTop = 0;
    $('sheet-title').tabIndex = -1;
    $('sheet-title').focus({preventScroll:true});
  }
  function status(text, error = false) {
    $('status').textContent = text;
    $('status').classList.toggle('alert', error);
  }
  function count() {
    const size = len(words.value);
    $('count').textContent = size + ' / 2000';
    $('count').classList.toggle('over', size > 2000);
    $('problem').textContent = size > 2000 ? '最多写 2000 个字。' : '';
    status('');
  }
  function valid() {
    count();
    if (!words.value.trim()) $('problem').textContent = '先写几句话吧。';
    if (!$('problem').textContent) return true;
    words.focus();
    return false;
  }
  function lock(busy) {
    sheet.setAttribute('aria-busy', String(busy));
    for (const c of sheet.querySelectorAll('button,textarea,input,select')) c.disabled = busy;
  }
  document.querySelectorAll('[data-dismiss]').forEach(b => b.onclick = () => sheet.close());
  sheet.oncancel = e => { if (sheet.getAttribute('aria-busy') === 'true') e.preventDefault(); };
  async function request(url, data, options = {}) {
    const headers = {...options.headers};
    if (data) headers['Content-Type'] = 'application/json';
    const response = await fetch(url, {
      headers, method: data ? 'POST' : 'GET', body: data ? JSON.stringify(data) : undefined,
      mode: options.mode || 'cors', credentials: 'omit', cache: 'no-store', redirect: 'error',
      referrerPolicy: options.referrerPolicy || 'no-referrer', signal: AbortSignal.timeout(22000)
    });
    if (!response.ok) throw Object.assign(new Error('request failed'), {status:response.status});
    return options.file ? response.blob() : response.json();
  }
  // 只采纳最后一次翻页。切换信匣时先移走旧内容，避免把另一栏的信留在眼前。
  function pages({get, render, empty, after, failed}) {
    let sequence = 0, current = 1;
    const list = $('letters');
    async function load(page = 1, scroll = false) {
      const id = ++sequence;
      notice('');
      list.setAttribute('aria-busy', 'true');
      list.replaceChildren(element('p', 'hint waiting', '正在翻页…'));
      $('pages').hidden = true;
      try {
        const data = await get(page);
        if (id !== sequence) return;
        const rows = data.letters.map(render);
        list.replaceChildren(...(rows.length ? rows : [empty()]));
        current = data.page;
        $('prev').disabled = current <= 1;
        $('next').disabled = current >= data.pages;
        $('folio-number').textContent = '第 ' + current + ' 页　共 ' + data.pages + ' 页';
        $('pages').hidden = data.pages <= 1;
        after(data);
        return true;
      } catch (e) {
        if (id !== sequence) return;
        list.replaceChildren(blank(failed(e), button('再试一次', () => load(page))));
      } finally {
        if (id === sequence) {
          list.removeAttribute('aria-busy');
          if (scroll) focusTop();
        }
      }
    }
    $('prev').onclick = () => load(current - 1, true);
    $('next').onclick = () => load(current + 1, true);
    return {load, reload: () => load(current, true)};
  }
  window.yupu.letters = { $, topics, title, about, sheet, form, words, len, element, button,
    entry, blank, notice, show, status, count, valid, lock, request, pages };
})();
