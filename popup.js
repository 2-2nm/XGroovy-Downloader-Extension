const $ = (id) => document.getElementById(id);

(async () => {
  const { useSubfolder = true } = await chrome.storage.local.get('useSubfolder');
  $('sub').checked = useSubfolder;
  $('sub').onchange = () => chrome.storage.local.set({ useSubfolder: $('sub').checked });

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  let data;
  try {
    data = await chrome.tabs.sendMessage(tab.id, { action: 'LIST' });
  } catch {
    data = { title: tab.title || 'video', videos: [], images: [] };
  }

  const key = `tab${tab.id}`;
  for (const url of (await chrome.storage.session.get(key))[key] || []) {
    if (!data.videos.some((v) => v.url.split('?')[0] === url.split('?')[0])) {
      const q = url.match(/(2160|1440|1080|720|480|360|240)p?[._/]/);
      data.videos.push({ url, quality: q ? Number(q[1]) : 0, hls: false });
    }
  }

  const files = data.videos.filter((v) => !v.hls);
  const images = data.images;
  if (!files.length && !images.length) {
    $('status').textContent = data.videos.length
      ? 'Only HLS (.m3u8) streams found, which are not supported yet.'
      : 'No media found. Reload the page (F5), play the video or open the photo, then reopen this popup.';
    return;
  }
  $('title').textContent = data.title;
  $('status').textContent = '';

  const save = (url, name) =>
    chrome.runtime.sendMessage({ action: 'DOWNLOAD', url, title: name }, (r) => {
      $('status').textContent = r?.ok ? 'Download started.' : `Failed: ${r?.error || 'unknown error'}`;
    });

  files.forEach((v, i) => {
    const b = document.createElement('button');
    b.textContent = v.quality ? `Download video ${v.quality}p` : `Download video ${i + 1}`;
    b.onclick = () => save(v.url, data.title);
    $('list').appendChild(b);
  });

  if (images.length) {
    $('all').hidden = false;
    $('all').textContent = `Download all photos/GIFs (${images.length})`;
    $('all').onclick = () => images.forEach((u, i) => save(u, `${data.title}_${i + 1}`));
    images.forEach((u, i) => {
      const img = document.createElement('img');
      img.src = u;
      img.alt = `Download image ${i + 1}`;
      img.title = img.alt;
      img.onclick = () => save(u, `${data.title}_${i + 1}`);
      $('photos').appendChild(img);
    });
  }
})();
