// The nine tiles (eight charts and the calendar) and how their pictures are taken.
const SLOTS = [
  { key: 'Monthly', interval: '1M' }, { key: 'Weekly', interval: '1W' }, { key: 'Daily', interval: 'D' },
  { key: 'H4', interval: '240' }, { key: 'H1', interval: '60' }, { key: 'M30', interval: '30' },
  { key: 'M15', interval: '15' }, { key: 'M5', interval: '5' }, { key: 'Calendar' }
];
const CHART_ZONE = 'Asia/Dubai';
const MAX_IMAGE_CHARS = 460000; // nine of these stay under the server's 4.4 MB limit

const Scan = (() => {
  let loadToken = 0;

  function widget(body, file, config, onLoad) {
    body.innerHTML = '<div class="tradingview-widget-container"><div class="tradingview-widget-container__widget"></div></div>';
    const host = body.firstChild;
    const script = document.createElement('script');
    script.src = `https://s3.tradingview.com/external-embedding/${file}`;
    script.async = true;
    script.textContent = JSON.stringify(config);
    script.onerror = () => { body.innerHTML = '<p class="widget-fallback">TradingView could not load. Check your connection or blocker, then press Reload.</p>'; };
    // The widget adds its own iframe; watch for it so we know when it has loaded.
    const observer = new MutationObserver(() => {
      const frame = host.querySelector('iframe');
      if (!frame) return;
      observer.disconnect();
      frame.addEventListener('load', onLoad, { once: true });
    });
    observer.observe(host, { childList: true, subtree: true });
    host.appendChild(script);
  }

  // Loads all nine widgets and reports progress; onReady runs once every one has loaded.
  function load({ grid, asset, theme, onProgress, onReady }) {
    const token = ++loadToken;
    let loaded = 0;
    const done = () => {
      if (token !== loadToken) return;
      loaded += 1;
      onProgress(loaded, SLOTS.length);
      // Candles keep drawing for a moment after the frame reports loaded.
      if (loaded === SLOTS.length) window.setTimeout(() => { if (token === loadToken) onReady(); }, 3000);
    };
    grid.innerHTML = SLOTS.map((slot) => `<article class="tile${slot.interval ? '' : ' tile-calendar'}" data-slot="${slot.key}">
      <header class="tile-head"><strong>${slot.key === 'Calendar' ? 'Economic calendar' : slot.key}</strong><span>${slot.interval ? asset.short : asset.currencies.map((code) => code.toUpperCase()).join(' · ')}</span><i class="pulse" aria-hidden="true"></i><button type="button" class="expand" aria-label="Enlarge ${slot.key}">⤢</button></header>
      <div class="tile-body"></div></article>`).join('');
    SLOTS.forEach((slot) => {
      const body = grid.querySelector(`[data-slot="${slot.key}"] .tile-body`);
      if (slot.interval) {
        widget(body, 'embed-widget-advanced-chart.js', { autosize: true, symbol: asset.tv, interval: slot.interval, timezone: CHART_ZONE, theme, style: '1', locale: 'en', allow_symbol_change: false, hide_side_toolbar: true, hide_top_toolbar: true, hide_legend: false, hide_volume: true, save_image: false, calendar: false, support_host: 'https://www.tradingview.com' }, done);
      } else {
        widget(body, 'embed-widget-events.js', { colorTheme: theme, isTransparent: false, width: '100%', height: '100%', locale: 'en', importanceFilter: '0,1', countryFilter: asset.currencies.map((code) => ({ usd: 'us', eur: 'eu', gbp: 'gb', jpy: 'jp', chf: 'ch', aud: 'au', cad: 'ca', nzd: 'nz' })[code]).join(',') }, done);
      }
    });
  }

  const sleep = (ms) => new Promise((resolve) => window.setTimeout(resolve, ms));

  function nextFrames(video, count) {
    return new Promise((resolve) => {
      const timer = window.setTimeout(resolve, 2000);
      const tick = () => {
        count -= 1;
        if (count > 0) video.requestVideoFrameCallback(tick);
        else { window.clearTimeout(timer); resolve(); }
      };
      video.requestVideoFrameCallback(tick);
    });
  }

  // Draws a video frame or image to JPEG, shrinking until it fits the size budget.
  function toJpeg(source, width, height) {
    let maxWidth = 1400;
    let quality = 0.82;
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const scale = Math.min(1, maxWidth / width);
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
      canvas.getContext('2d').drawImage(source, 0, 0, canvas.width, canvas.height);
      const data = canvas.toDataURL('image/jpeg', quality).split(',')[1];
      if (data.length <= MAX_IMAGE_CHARS) return data;
      maxWidth = Math.round(maxWidth * 0.85);
      quality -= 0.05;
    }
    throw new Error('A picture is too large to send.');
  }

  function supported() {
    return Boolean(navigator.mediaDevices?.getDisplayMedia && window.CropTarget);
  }

  // Shows each tile full screen, crops the tab capture to it, and keeps one picture of each.
  async function capture(grid, onStep) {
    if (!supported()) throw new Error('One-click scan needs Chrome or Edge on a computer. Use "Upload screenshots" instead.');
    let stream;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 10 }, audio: false, preferCurrentTab: true, selfBrowserSurface: 'include' });
    } catch {
      throw new Error('Screen capture was not allowed. Press Scan again and choose "Allow" for this tab.');
    }
    const images = {};
    const video = document.createElement('video');
    document.body.classList.add('scanning');
    try {
      const [track] = stream.getVideoTracks();
      video.srcObject = stream;
      video.muted = true;
      await video.play();
      for (const [index, slot] of SLOTS.entries()) {
        if (track.readyState !== 'live') throw new Error('Screen sharing was stopped before all pictures were taken.');
        onStep(slot.key, index + 1, SLOTS.length);
        const tile = grid.querySelector(`[data-slot="${slot.key}"]`);
        tile.classList.add('capturing');
        try {
          try {
            await track.cropTo(await window.CropTarget.fromElement(tile));
          } catch {
            throw new Error('Choose "This tab" when the browser asks what to share.');
          }
          await sleep(1800); // let the chart redraw at full size
          await nextFrames(video, 3);
          images[slot.key] = toJpeg(video, video.videoWidth, video.videoHeight);
        } finally {
          tile.classList.remove('capturing');
        }
      }
      return images;
    } finally {
      document.body.classList.remove('scanning');
      stream.getTracks().forEach((track) => track.stop());
    }
  }

  // Manual route: nine files, matched by name order to Monthly … M5, Calendar.
  async function fromFiles(files) {
    if (files.length !== SLOTS.length) throw new Error(`Choose exactly ${SLOTS.length} pictures, named so they sort as: ${SLOTS.map((slot, i) => `${i + 1} ${slot.key}`).join(', ')}.`);
    const sorted = [...files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    const images = {};
    for (const [index, slot] of SLOTS.entries()) {
      const bitmap = await createImageBitmap(sorted[index]);
      images[slot.key] = toJpeg(bitmap, bitmap.width, bitmap.height);
      bitmap.close();
    }
    return images;
  }

  return { load, capture, fromFiles, supported };
})();
