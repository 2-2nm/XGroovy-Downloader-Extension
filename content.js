(() => {
  const isMedia = (u) => /^https?:/.test(u) && /\.(mp4|webm|m3u8)\/?(\?|$)/i.test(u);

  function scan(doc = document) {
    const found = new Map();
    const add = (raw, label) => {
      if (!raw) return;
      let url;
      try { url = new URL(raw.replace(/\\\//g, '/'), location.href).href; } catch { return; }
      if (!isMedia(url)) return;
      const q = `${label || ''} ${url}`.match(/(2160|1440|1080|720|480|360|240)/);
      const old = found.get(url);
      if (!old || !old.quality) found.set(url, { url, quality: q ? Number(q[1]) : 0, hls: /\.m3u8/i.test(url) });
    };

    doc.querySelectorAll('video').forEach((v) => {
      v.querySelectorAll('source').forEach((s) =>
        add(s.src, s.getAttribute('title') || s.getAttribute('label') || s.getAttribute('res')));
      add(v.currentSrc || v.src);
    });
    // Player config inside <script>
    doc.querySelectorAll('script:not([src])').forEach((s) => {
      for (const m of s.textContent.matchAll(/["'](https?:\\?\/\\?\/[^"'\s]+?\.(?:mp4|webm|m3u8)[^"'\s]*)["']/gi)) add(m[1]);
    });
    doc.querySelectorAll('a[href*=".mp4"]').forEach((a) => add(a.href, a.textContent));

    // Skip preview clips
    return [...found.values()]
      .filter((v) => !/preview|trailer|thumb/i.test(v.url))
      .sort((a, b) => a.hls - b.hls || b.quality - a.quality);
  }

  // Photos and GIFs: links to original files, or large images (thumbnails skipped)
  function scanImages(doc = document) {
    const found = new Set();
    const add = (u) => {
      if (/^https?:.+\.(jpe?g|png|gif|webp)\/?(\?|$)/i.test(u || '')) found.add(u);
    };
    doc.querySelectorAll('a[href]').forEach((a) => add(a.href));
    doc.querySelectorAll('img').forEach((i) => {
      if (i.closest('a[href*="/videos/"]')) return;
      const src = i.currentSrc || i.src;
      const big = i.naturalWidth >= 500 || i.naturalHeight >= 500;
      if (big || (/\.gif(\?|$)/i.test(src) && i.naturalWidth >= 200)) add(src);
    });
    return [...found];
  }

  const title = () =>
    (document.querySelector('h1')?.textContent || document.title || 'video').trim();

  chrome.runtime.onMessage.addListener((msg, _s, reply) => {
    if (window !== window.top) return;
    if (msg.action === 'LIST') reply({ title: title(), videos: scan(), images: scanImages() });
  });

  if (window !== window.top) return;
  const btn = document.createElement('button');
  btn.textContent = 'Download video';
  btn.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:2147483647;padding:10px 16px;' +
    'border:0;border-radius:8px;background:#0f766e;color:#fff;font:600 14px sans-serif;cursor:pointer';
  btn.onclick = () => {
    const best = scan().find((v) => !v.hls);
    
    chrome.runtime.sendMessage({ action: 'DOWNLOAD', url: best?.url, title: title() }, (r) => {
      btn.textContent = r?.ok ? 'Download started' : 'No video yet. Play it, then retry';
      setTimeout(() => (btn.textContent = 'Download video'), 2500);
    });
  };
  document.body.appendChild(btn);

  // Download icon on every thumbnail
  const PAGE = /\/(videos?|gifs?|photos?|albums?|pictures|galler(y|ies))\/[^/?#]+/i;
  const send = (url, name) => new Promise((done) =>
    chrome.runtime.sendMessage({ action: 'DOWNLOAD', url, title: name }, (r) => done(r?.ok)));

  async function fromPage(href, name) {
    const res = await fetch(href, { credentials: 'include' });
    if (!res.ok) return false;
    const doc = new DOMParser().parseFromString(await res.text(), 'text/html');
    const heading = doc.querySelector('h1')?.textContent.trim() || name;
    const video = scan(doc).find((v) => !v.hls);
    if (video) return send(video.url, heading);
    const images = scanImages(doc);
    const results = [];
    for (let i = 0; i < images.length; i++) results.push(await send(images[i], `${heading}_${i + 1}`));
    return results.length > 0 && results.every(Boolean);
  }

  const LABEL = 'Download ⬇';
  function makeButton(run) {
    const b = document.createElement('span');
    b.textContent = LABEL;
    b.setAttribute('role', 'button');
    b.style.cssText = 'position:absolute;top:8px;right:8px;z-index:2147483647;display:block;width:auto;height:auto;' +
      'padding:10px 14px;border-radius:999px;background:#0f766e;color:#fff;font:700 14px/1.2 sans-serif;' +
      'white-space:nowrap;cursor:pointer;box-shadow:0 1px 6px rgba(0,0,0,.6);pointer-events:auto';
    ['pointerdown', 'mousedown', 'mouseup', 'touchstart'].forEach((t) => b.addEventListener(t, (e) => e.stopPropagation()));
    b.addEventListener('click', async (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (b.textContent === 'Saving…') return;
      b.textContent = 'Saving…';
      const ok = await run().catch(() => false);
      b.textContent = ok ? 'Started ✓' : 'Failed ✕';
      setTimeout(() => (b.textContent = LABEL), 2500);
    });
    return b;
  }

  // Button on the opened video or photo
  function addViewerButtons() {
    document.querySelectorAll('video, img').forEach((el) => {
      const box = el.parentElement;
      const isVideo = el.tagName === 'VIDEO';
      if (!box || box.querySelector(':scope > [data-xgd-view]') || el.closest('a[data-xgd]')) return;
      if (el.offsetWidth < 350 || el.offsetHeight < 200) return;
      if (!isVideo && Math.max(el.naturalWidth, el.naturalHeight) < 500) return;
      if (getComputedStyle(box).position === 'static') box.style.position = 'relative';
      const btn = makeButton(() => {
        if (isVideo) {
          const url = isMedia(el.currentSrc) ? el.currentSrc : scan().find((v) => !v.hls)?.url;
          return send(url, title());
        }
        const link = el.closest('a[href]')?.href;
        const full = /\.(jpe?g|png|gif|webp)\/?(\?|$)/i.test(link || '') ? link : el.currentSrc || el.src;
        return send(full, title());
      });
      btn.dataset.xgdView = '1';
      box.appendChild(btn);
    });
  }

  function addIcons() {
    document.querySelectorAll('a[href]:not([data-xgd])').forEach((a) => {
      const img = a.querySelector('img');
      if (!img || img.offsetWidth < 100 || a.hostname !== location.hostname || !PAGE.test(a.pathname)) return;
      a.dataset.xgd = '1';
      if (getComputedStyle(a).position === 'static') a.style.position = 'relative';
      if (getComputedStyle(a).display === 'inline') a.style.display = 'inline-block';
      const icon = makeButton(() => fromPage(a.href, img.alt || a.title || 'video'));
      a.appendChild(icon);
    });
  }
  const run = () => { addIcons(); addViewerButtons(); };
  run();
  setInterval(run, 1500);
})();
