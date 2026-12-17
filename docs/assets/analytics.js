// 只有正式站顶层页面计数。始终使用书目里预先写好的代号。
(() => {
  if (location.origin !== 'https://yupu.byebyebryan.com' || window.top !== window ||
      navigator.globalPrivacyControl || navigator.doNotTrack === '1' || window.doNotTrack === '1') return;
  const { counter, beacon } = document.currentScript.dataset;
  const home = counter === 'home';
  if (home ? !['/', '/index.html'].includes(location.pathname) : location.pathname !== '/' + counter) return;

  function count(label) {
    try {
      fetch('https://yupu-events.byebyebryan.com/api/event', {
        method: 'POST', body: label, keepalive: true, credentials: 'omit',
        referrerPolicy: 'no-referrer', redirect: 'error',
      }).catch(() => {});
    } catch { /* 即使统计被拦截也可以正常阅读和下载。 */ }
  }

  function clicked(event) {
    if (!event.isTrusted || event.defaultPrevented || event.button !== 0) return;
    const link = event.target.closest('a');
    if (!link) return;
    if (link.matches('a.download[download]')) {
      const file = /^yupu\.(epub|pdf|txt|md)$/.exec(link.getAttribute('href'));
      if (file) count(file[1]);
    } else if (link.matches('.pager a[rel="next"]')) {
      count('next');
    } else if (home) {
      const label = link.matches('.start-reading') ? link : link.querySelector('.first-time');
      if (label?.textContent === '开始阅读' && label.getClientRects().length) count('start');
    }
  }

  // 首页才加载核对过的 Cloudflare 脚本。跳过带来源、参数或陌生锚点的请求。
  // spa=false 让翻到内封、目录或版权说明都留在同一次打开里。
  function measureCover() {
    if (document.referrer || location.search ||
        !['', '#cover', '#inside', '#contents', '#copyright'].includes(location.hash)) return;
    const tag = document.createElement('script');
    tag.type = 'module';
    tag.async = true;
    tag.src = 'https://static.cloudflareinsights.com/beacon.min.js';
    tag.integrity = 'sha384-DSBfgE0somecFTMgit0M4sNXN8O0JQ/LGM3DGGPVvgXIPZvW+H1zSYjc6O83LLBv';
    tag.crossOrigin = 'anonymous';
    tag.referrerPolicy = 'no-referrer';
    tag.dataset.cfBeacon = JSON.stringify({ token: beacon, spa: false });
    document.head.append(tag);
  }

  function start() {
    count(counter);
    document.addEventListener('click', clicked);
    if (home && beacon) {
      if (document.readyState === 'complete') measureCover();
      else addEventListener('load', measureCover, { once: true });
    }
  }
  if (document.prerendering) document.addEventListener('prerenderingchange', start, { once: true });
  else start();
})();
