const clean = (s) =>
  (s || 'video').replace(/[<>:"/\\|?*\x00-\x1f~]/g, '_').replace(/\s+/g, ' ').slice(0, 100).replace(/^[. ]+|[. ]+$/g, '') || 'video';

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg.action !== 'DOWNLOAD') return;
  (async () => {
    if (!msg.url) {
      const key = `tab${_sender.tab.id}`;
      msg.url = (await chrome.storage.session.get(key))[key]?.[0];
      if (!msg.url) throw new Error('No video detected');
    }
    const { useSubfolder = true } = await chrome.storage.local.get('useSubfolder');
    const ext = (msg.url.match(/\.(mp4|webm|jpe?g|png|gif|webp)\/?(\?|$)/i)?.[1] || 'mp4').toLowerCase();
    await chrome.downloads.download({
      url: msg.url,
      filename: `${useSubfolder ? 'xgroovy/' : ''}${clean(msg.title)}.${ext}`,
      conflictAction: 'uniquify'
    });
    reply({ ok: true });
  })().catch((e) => reply({ ok: false, error: e.message }));
  return true;
});

// Record video files the player actually requests on xgroovy tabs
let queue = Promise.resolve();
const update = (tabId, fn) => {
  queue = queue.then(async () => {
    const key = `tab${tabId}`;
    const list = (await chrome.storage.session.get(key))[key] || [];
    await chrome.storage.session.set({ [key]: fn(list) });
  }).catch(console.warn);
};

chrome.webRequest.onBeforeRequest.addListener(({ tabId, url }) => {
  if (tabId < 0 || !/\.(mp4|webm)\/?(\?|$)/i.test(url) || /preview|trailer|thumb/i.test(url)) return;
  chrome.tabs.get(tabId).then((tab) => {
    if (!/^https?:\/\/([^/]+\.)?xgroovy\.com\//i.test(tab.url || '')) return;
    const path = (u) => u.split('?')[0];
    update(tabId, (list) => [url, ...list.filter((u) => path(u) !== path(url))].slice(0, 10));
  }).catch(() => {});
}, { urls: ['<all_urls>'] });

chrome.tabs.onUpdated.addListener((tabId, info) => {
  if (info.status === 'loading' && info.url) update(tabId, () => []);
});
