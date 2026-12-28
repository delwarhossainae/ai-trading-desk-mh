const ACCESS_KEY_STORAGE = 'mh_access_key'; // sessionStorage only, so it never enters backups
const BACKUP_SCHEMA = 'ai-trading-desk-mh-local-backup';
const BACKUP_VERSION = 2;
const MAX_BACKUP_FILE_BYTES = 1024 * 1024;
const MAX_IMPORTED_STORAGE_BYTES = 1024 * 1024;

const assets = [
  { label: 'XAUUSD / Gold', tv: 'OANDA:XAUUSD', short: 'XAUUSD', api: 'XAUUSD', assetClass: 'metals', currencies: ['usd'] },
  { label: 'EUR/USD', tv: 'FX:EURUSD', short: 'EUR/USD', api: 'EURUSD', assetClass: 'forex', currencies: ['eur', 'usd'] },
  { label: 'GBP/USD', tv: 'FX:GBPUSD', short: 'GBP/USD', api: 'GBPUSD', assetClass: 'forex', currencies: ['gbp', 'usd'] },
  { label: 'EUR/JPY', tv: 'FX:EURJPY', short: 'EUR/JPY', api: 'EURJPY', assetClass: 'forex', currencies: ['eur', 'jpy'] },
  { label: 'EUR/GBP', tv: 'FX:EURGBP', short: 'EUR/GBP', api: 'EURGBP', assetClass: 'forex', currencies: ['eur', 'gbp'] },
  { label: 'USD/JPY', tv: 'FX:USDJPY', short: 'USD/JPY', api: 'USDJPY', assetClass: 'forex', currencies: ['usd', 'jpy'] },
  { label: 'GBP/JPY', tv: 'FX:GBPJPY', short: 'GBP/JPY', api: 'GBPJPY', assetClass: 'forex', currencies: ['gbp', 'jpy'] },
  { label: 'USD/CHF', tv: 'FX:USDCHF', short: 'USD/CHF', api: 'USDCHF', assetClass: 'forex', currencies: ['usd', 'chf'] },
  { label: 'AUD/USD', tv: 'FX:AUDUSD', short: 'AUD/USD', api: 'AUDUSD', assetClass: 'forex', currencies: ['aud', 'usd'] },
  { label: 'USD/CAD', tv: 'FX:USDCAD', short: 'USD/CAD', api: 'USDCAD', assetClass: 'forex', currencies: ['usd', 'cad'] },
  { label: 'NZD/USD', tv: 'FX:NZDUSD', short: 'NZD/USD', api: 'NZDUSD', assetClass: 'forex', currencies: ['nzd', 'usd'] },
  { label: 'US Oil', tv: 'TVC:USOIL', short: 'US Oil', api: 'USOIL', assetClass: 'oil', currencies: ['usd'] },
  { label: 'XAGUSD / Silver', tv: 'OANDA:XAGUSD', short: 'XAGUSD', api: 'XAGUSD', assetClass: 'metals', currencies: ['usd'] },
  { label: 'BTC/USD', tv: 'BINANCE:BTCUSDT', short: 'BTC/USD', api: 'BTCUSD', assetClass: 'crypto', currencies: ['usd'] }
];
const scoreLabels = {
  higherTimeframeAlignment: 'Higher-timeframe alignment',
  marketStructure: 'Market structure',
  entryConfirmation: 'Entry confirmation',
  newsFundamentalRisk: 'News risk',
  riskRewardQuality: 'Risk-reward'
};

let lastAnalysis = null;
let chartsStale = true;
let chartsReady = false;
let isScanning = false;
const $ = (id) => document.getElementById(id);

function init() {
  const options = assets.map((item) => `<option value="${item.tv}">${item.label}</option>`).join('');
  $('assetSelect').innerHTML = options;
  $('jAsset').innerHTML = options;
  $('filterSymbol').innerHTML = '<option value="">All symbols</option>' + assets.map((item) => `<option value="${item.short}">${item.label}</option>`).join('');
  bindEvents();
  hydrateSession();
  updateThemeButton();
  loadProviderStatuses();
  setDefaultJournalDate();
  renderJournal();
  window.setInterval(refreshLiveState, 15000);
}

function bindEvents() {
  $('loginForm').addEventListener('submit', onLogin);
  $('logoutBtn').addEventListener('click', () => { localStorage.removeItem('mh_session'); sessionStorage.removeItem(ACCESS_KEY_STORAGE); showLogin(); });
  $('themeToggle').addEventListener('click', toggleTheme);
  $('assetSelect').addEventListener('change', () => {
    localStorage.setItem('mh_asset', $('assetSelect').value);
    $('jAsset').value = $('assetSelect').value;
    clearResult();
    loadCharts();
  });
  $('primaryProvider').addEventListener('change', () => localStorage.setItem('mh_primary_provider', $('primaryProvider').value));
  $('scanButton').addEventListener('click', () => runScan(() => Scan.capture($('chartGrid'), (name, at, total) => setStatus(`Capturing ${name} (${at} of ${total})…`))));
  $('uploadTrigger').addEventListener('click', () => $('uploadInput').click());
  $('uploadInput').addEventListener('change', () => {
    const files = [...$('uploadInput').files];
    $('uploadInput').value = '';
    if (files.length) runScan(() => Scan.fromFiles(files));
  });
  $('reloadCharts').addEventListener('click', loadCharts);
  $('chartGrid').addEventListener('click', (event) => {
    const button = event.target.closest('.expand');
    if (button) button.closest('.tile').classList.toggle('expanded');
  });
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape') document.querySelectorAll('.tile.expanded').forEach((tile) => tile.classList.remove('expanded')); });
  document.querySelectorAll('[data-view]').forEach((button) => button.addEventListener('click', () => showView(button.dataset.view)));
  ['sizeBalance', 'sizeRisk', 'sizeEntry', 'sizeStop'].forEach((id) => $(id).addEventListener('input', () => {
    if (id === 'sizeBalance') localStorage.setItem('mh_balance', $(id).value);
    if (id === 'sizeRisk') localStorage.setItem('mh_risk_percent', $(id).value);
    renderPositionSize();
  }));
  $('saveAnalysisToJournal').addEventListener('click', saveAnalysisToJournal);
  $('journalForm').addEventListener('submit', addJournalEntry);
  ['filterSymbol', 'filterType', 'filterScoreMin', 'filterScoreMax', 'filterResult', 'filterDateFrom', 'filterDateTo', 'filterNotes'].forEach((id) => {
    $(id).addEventListener('input', renderJournal);
    $(id).addEventListener('change', renderJournal);
  });
  $('clearJournalFilters').addEventListener('click', clearJournalFilters);
  $('exportCsv').addEventListener('click', exportCsv);
  $('exportPdf').addEventListener('click', exportPdf);
  $('exportBackup').addEventListener('click', exportLocalBackup);
  $('importBackupTrigger').addEventListener('click', () => $('importBackupFile').click());
  $('importBackupFile').addEventListener('change', importLocalBackup);
  $('clearLocalData').addEventListener('click', clearAllLocalData);
}

function hydrateSession() {
  document.documentElement.setAttribute('data-theme', localStorage.getItem('mh_theme') || 'dark');
  const saved = localStorage.getItem('mh_asset');
  if (assets.some((item) => item.tv === saved)) $('assetSelect').value = saved;
  $('primaryProvider').value = localStorage.getItem('mh_primary_provider') === 'openai' ? 'openai' : 'anthropic';
  $('sizeBalance').value = localStorage.getItem('mh_balance') || '';
  $('sizeRisk').value = localStorage.getItem('mh_risk_percent') || '';
  renderPositionSize();
  if (localStorage.getItem('mh_session') === 'active' && sessionStorage.getItem(ACCESS_KEY_STORAGE)) showDashboard(); else showLogin();
}

function onLogin(event) {
  event.preventDefault();
  if (!$('loginUser').value.trim() || !$('loginPass').value.trim()) { $('loginError').textContent = 'Enter a username and the dashboard password.'; return; }
  localStorage.setItem('mh_session', 'active');
  sessionStorage.setItem(ACCESS_KEY_STORAGE, $('loginPass').value.trim());
  $('loginPass').value = '';
  $('loginError').textContent = '';
  showDashboard();
}

function showDashboard() {
  $('loginView').classList.add('hidden');
  $('dashboardView').classList.remove('hidden');
  chartsStale = true;
  const current = document.querySelector('[data-view][aria-current="page"]');
  showView(current ? current.dataset.view : 'trade');
}

function showLogin() {
  $('dashboardView').classList.add('hidden');
  $('loginView').classList.remove('hidden');
}

function showView(name) {
  const view = ['trade', 'journal', 'settings'].includes(name) ? name : 'trade';
  document.querySelectorAll('[data-panel]').forEach((panel) => panel.classList.toggle('hidden', panel.dataset.panel !== view));
  document.querySelectorAll('[data-view]').forEach((button) => button.setAttribute('aria-current', button.dataset.view === view ? 'page' : 'false'));
  // Widgets size themselves on load, so only load them while visible.
  if (view === 'trade' && chartsStale) loadCharts();
}

function toggleTheme() {
  const next = currentTheme() === 'dark' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', next);
  localStorage.setItem('mh_theme', next);
  updateThemeButton();
  chartsStale = true;
}

function updateThemeButton() { $('themeToggle').textContent = currentTheme() === 'dark' ? 'Light mode' : 'Dark mode'; }
function currentTheme() { return document.documentElement.getAttribute('data-theme') || 'dark'; }
function selectedAsset() { return assets.find((item) => item.tv === $('assetSelect').value) || assets[0]; }
function setStatus(message) { $('scanStatus').textContent = message; }
function updateScanButton() { $('scanButton').disabled = !chartsReady || isScanning; }

function loadCharts() {
  chartsStale = $('chartGrid').offsetParent === null;
  chartsReady = false;
  updateScanButton();
  if (chartsStale) return;
  setStatus('Loading charts…');
  Scan.load({
    grid: $('chartGrid'),
    asset: selectedAsset(),
    theme: currentTheme(),
    onProgress: (loaded, total) => setStatus(`Loading charts… ${loaded} of ${total}`),
    onReady: () => {
      chartsReady = true;
      updateScanButton();
      setStatus(Scan.supported() ? `Ready to scan ${selectedAsset().short}.` : 'One-click scan needs Chrome or Edge on a computer. You can upload screenshots.');
      if (!Scan.supported()) $('scanButton').disabled = true;
    }
  });
}

async function runScan(takePictures) {
  if (isScanning) return;
  isScanning = true;
  updateScanButton();
  clearResult();
  const asset = selectedAsset();
  document.querySelectorAll('.tile.expanded').forEach((tile) => tile.classList.remove('expanded'));
  try {
    const images = await takePictures();
    setStatus(`Sending nine pictures to ${$('primaryProvider').selectedOptions[0].text}. This can take a minute or two…`);
    const data = await postScan({
      provider: $('primaryProvider').value,
      asset: asset.api,
      strategy: $('strategyMode').value,
      riskProfile: $('riskProfile').value,
      utcOffsetMinutes: -new Date().getTimezoneOffset(),
      images
    });
    if (selectedAsset().api !== asset.api) return; // the pair changed while waiting
    lastAnalysis = { ...data.analysis, pair: asset.short, tradingViewSymbol: asset.tv, strategyMode: $('strategyMode').value, receivedAt: Date.now(), generatedAt: data.timestamp };
    renderResult(lastAnalysis, images);
    setStatus(`Scan complete for ${asset.short}.`);
    showToast('Scan complete.', 'success');
  } catch (error) {
    const message = error.name === 'AbortError' ? 'The scan took too long. Try again.' : error.message;
    $('scanError').textContent = message;
    $('scanError').classList.remove('hidden');
    setStatus('Scan did not finish.');
    if (error.status === 401) {
      sessionStorage.removeItem(ACCESS_KEY_STORAGE);
      showLogin();
      $('loginError').textContent = message;
    }
  } finally {
    isScanning = false;
    updateScanButton();
  }
}

async function postScan(payload) {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 125000);
  try {
    const response = await fetch('/api/scan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Access-Key': encodeURIComponent(sessionStorage.getItem(ACCESS_KEY_STORAGE) || '') },
      body: JSON.stringify(payload),
      signal: controller.signal
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.analysis) {
      const error = new Error(data.message || `The server could not run the scan (${response.status}).`);
      error.status = response.status;
      throw error;
    }
    return data;
  } finally {
    window.clearTimeout(timer);
  }
}

const listItems = (items, empty) => (items.length ? items : [empty]).map((item) => `<li>${escapeHtml(item)}</li>`).join('');

function renderResult(result, images) {
  const tone = result.decision === 'Buy Setup' ? 'buy' : result.decision === 'Sell Setup' ? 'sell' : result.decision === 'Wait' ? 'wait' : 'none';
  const actionable = tone === 'buy' || tone === 'sell';
  $('resultSection').className = `result card tone-${tone}`;
  $('resultMeta').textContent = `${result.pair} · ${result.providerUsed} · ${result.modelUsed}`;
  $('resultTitle').textContent = result.decision;
  $('resultSummary').textContent = actionable ? `${result.bias} bias. Check every price on your own chart before trading.` : result.waitFor || `${result.bias} bias. No entry is given.`;
  $('scoreValue').textContent = result.score;
  $('scoreRing').style.setProperty('--score', result.score * 10);
  $('blockList').innerHTML = [...result.blocks, ...result.warnings].map((item) => `<li>${escapeHtml(item)}</li>`).join('');
  const levels = actionable ? [['Entry', result.entryZone], ['Stop loss', result.stopLoss], ['Targets', result.takeProfits.join(' / ')], ['Risk-reward', result.riskReward]] : [];
  $('levels').innerHTML = levels.map(([label, value]) => `<div><dt>${label}</dt><dd>${escapeHtml(value || '—')}</dd></div>`).join('');
  $('timeframeRows').innerHTML = result.charts.map((chart) => `<li><strong>${chart.timeframe}</strong><span class="trend ${chart.readable ? chart.trend : 'unread'}">${chart.readable ? chart.trend : 'unread'}</span><p>${escapeHtml(chart.note)}</p></li>`).join('');
  $('scoreRows').innerHTML = Object.entries(scoreLabels).map(([key, label]) => `<li><span>${label}</span><b>${result.scorecard[key]} / 2</b></li>`).join('');
  $('newsNote').textContent = result.calendar.note || (result.calendar.readable ? 'No note.' : 'The calendar could not be read.');
  $('reasonList').innerHTML = listItems(result.reasons, 'None given.');
  $('invalidList').innerHTML = listItems(result.invalidations, 'None given.');
  $('seenGrid').innerHTML = Object.entries(images).map(([name, data]) => `<figure><img src="data:image/jpeg;base64,${data}" alt="${name} picture sent to the AI" /><figcaption>${name}</figcaption></figure>`).join('');
  $('lastAnalysisTime').textContent = `Scanned ${new Date(result.generatedAt).toLocaleString()}`;
  $('sizeEntry').value = actionable ? Live.priceFromText(result.entryZone) ?? '' : '';
  $('sizeStop').value = actionable ? Live.priceFromText(result.stopLoss) ?? '' : '';
  renderPositionSize();
  refreshLiveState();
}

function clearResult() {
  lastAnalysis = null;
  ['resultSection', 'scanError', 'rerunNotice'].forEach((id) => $(id).classList.add('hidden'));
  $('seenGrid').innerHTML = '';
  $('sizeEntry').value = '';
  $('sizeStop').value = '';
  renderPositionSize();
}

// An old result is worse than none, so say when a new M5 candle has closed.
function refreshLiveState() {
  if (!lastAnalysis || isScanning) { $('rerunNotice').classList.add('hidden'); return; }
  const next = Live.nextCandleCloseMs('M5', lastAnalysis.receivedAt);
  const stale = next && Date.now() >= next && !Live.isMarketClosed(selectedAsset().assetClass, Date.now());
  $('rerunText').textContent = stale ? `This result is ${Live.formatDuration(Date.now() - lastAnalysis.receivedAt)} old. Scan again before acting on it.` : '';
  $('rerunNotice').classList.toggle('hidden', !stale);
}

function renderPositionSize() {
  const size = Live.positionSize({ asset: selectedAsset().short, balance: $('sizeBalance').value, riskPercent: $('sizeRisk').value, entry: $('sizeEntry').value, stop: $('sizeStop').value });
  $('sizeResult').textContent = size.message;
}

function loadProviderStatuses() {
  fetch('/api/provider-status')
    .then((response) => (response.ok ? response.json() : null))
    .then((data) => {
      if (!data) return;
      $('providerStatusBadges').innerHTML = [['anthropic', 'Claude'], ['openai', 'OpenAI']]
        .map(([key, label]) => `<span class="badge ${data[key] ? 'ok' : 'missing'}">${label}: ${data[key] ? 'ready' : 'key missing'}</span>`).join('');
    })
    .catch(() => {});
}

function saveAnalysisToJournal() {
  if (!lastAnalysis) return;
  const result = lastAnalysis;
  setJournal([normalizeJournalEntry({
    id: `scan-${result.generatedAt}-${result.asset}`,
    date: toLocalDateTime(result.generatedAt),
    asset: result.pair,
    strategy: result.strategyMode,
    type: resultToTradeType(result.decision),
    bias: result.bias,
    score: String(result.score),
    model: `${result.providerUsed} — ${result.modelUsed}`,
    entry: result.entryZone,
    sl: result.stopLoss,
    tp1: result.takeProfits[0] || '',
    tp2: result.takeProfits[1] || '',
    tp3: result.takeProfits[2] || '',
    rr: result.riskReward,
    result: 'Pending',
    reasons: result.reasons.join('\n'),
    aiDecision: [`${result.decision}. ${result.waitFor}`.trim(), ...result.blocks, ...result.warnings, result.calendar.note].filter(Boolean).join('\n')
  }), ...getJournal()]);
  renderJournal();
  showAutosave();
  showToast('Saved to your journal.', 'success');
}

document.addEventListener('DOMContentLoaded', init);
