// Trade journal, CSV/PDF export, backup and small helpers. Stored only in this browser.
function resultToTradeType(decision) { if (decision === 'Buy Setup') return 'BUY'; if (decision === 'Sell Setup') return 'SELL'; if (decision === 'No Trade' || decision === 'Invalid Setup') return 'NO TRADE'; return 'WATCH'; }

function addJournalEntry(event) {
  event.preventDefault();
  const error = validateJournalForm();
  if (error) { window.alert(error); return; }
  const entry = normalizeJournalEntry({ id: safeId(), date: $('jDate').value, asset: selectedShortFromTv($('jAsset').value), strategy: sanitizePlainText($('jStrategy').value), type: $('jType').value, bias: sanitizePlainText($('jBias').value), confidence: sanitizePlainText($('jConfidence').value), score: sanitizePlainText($('jScore').value), model: sanitizePlainText($('jModel').value), entry: sanitizePlainText($('jEntry').value), sl: sanitizePlainText($('jSl').value), tp1: sanitizePlainText($('jTp1').value), tp2: sanitizePlainText($('jTp2').value), tp3: sanitizePlainText($('jTp3').value), rr: sanitizePlainText($('jRr').value), result: $('jResult').value, profitNotes: sanitizePlainText($('jProfitNotes').value, 4000), reasons: sanitizePlainText($('jReasons').value, 8000), aiDecision: sanitizePlainText($('jAiDecision').value, 8000), notes: sanitizePlainText($('jNotes').value, 8000) });
  setJournal([entry, ...getJournal().map(normalizeJournalEntry)]);
  $('journalForm').reset();
  setDefaultJournalDate();
  $('jAsset').value = $('assetSelect').value;
  renderJournal();
  showAutosave();
  showToast('Journal entry saved locally.', 'success');
}

function validateJournalForm() {
  if (!$('jDate').value || !$('jAsset').value || !$('jType').value) return 'Date, symbol, and trade type are required.';
  const score = Number($('jScore').value);
  if (!Number.isFinite(score) || score < 0 || score > 10) return 'Score must be a valid number from 0 to 10.';
  if (($('jType').value === 'BUY' || $('jType').value === 'SELL') && score < 8) return 'BUY/SELL journal entries are blocked until the score is 8/10 or higher.';
  return '';
}

function getJournal() { try { return JSON.parse(localStorage.getItem('mh_journal') || '[]'); } catch { return []; } }
function setJournal(rows) {
  const seen = new Set();
  const normalized = rows.map(normalizeJournalEntry).filter((row) => {
    if (!row.id || seen.has(row.id)) return false;
    seen.add(row.id);
    return true;
  });
  localStorage.setItem('mh_journal', JSON.stringify(normalized));
}
function safeId() { return (window.crypto && typeof window.crypto.randomUUID === 'function') ? window.crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}`; }
function normalizeJournalEntry(row = {}) { return { id: row.id || String(Date.now()), date: row.date || '', asset: row.asset || '', strategy: row.strategy || '', type: row.type || 'WATCH', bias: row.bias || '', confidence: row.confidence || '', score: row.score || '', model: row.model || '', entry: row.entry || '', sl: row.sl || '', tp1: row.tp1 || '', tp2: row.tp2 || '', tp3: row.tp3 || '', rr: row.rr || '', result: row.result || 'Pending', profitNotes: row.profitNotes || '', reasons: row.reasons || row.timeframeNotes || '', aiDecision: row.aiDecision || '', notes: row.notes || '' }; }
function selectedShortFromTv(tv) { return assets.find((item) => item.tv === tv)?.short || tv; }

function getFilteredJournal() {
  const symbol = $('filterSymbol').value;
  const type = $('filterType').value;
  const minScore = parseFloat($('filterScoreMin').value);
  const maxScore = parseFloat($('filterScoreMax').value);
  const result = $('filterResult').value;
  const from = $('filterDateFrom').value;
  const to = $('filterDateTo').value;
  const notes = sanitizePlainText($('filterNotes').value, 400).toLowerCase();
  return getJournal().map(normalizeJournalEntry).filter((row) => {
    const score = parseFloat(row.score);
    const entryDate = (row.date || '').slice(0, 10);
    const searchable = [row.strategy, row.bias, row.model, row.reasons, row.aiDecision, row.notes].join(' ').toLowerCase();
    return (!symbol || row.asset === symbol) && (!type || row.type === type) && (Number.isNaN(minScore) || (!Number.isNaN(score) && score >= minScore)) && (Number.isNaN(maxScore) || (!Number.isNaN(score) && score <= maxScore)) && (!result || row.result === result) && (!from || entryDate >= from) && (!to || entryDate <= to) && (!notes || searchable.includes(notes));
  });
}

function renderJournal() {
  const rows = getFilteredJournal();
  $('journalBody').innerHTML = rows.length ? rows.map((row) => `<tr><td data-label="Date">${escapeHtml(row.date)}</td><td data-label="Symbol">${escapeHtml(row.asset)}</td><td data-label="Strategy">${escapeHtml(row.strategy)}</td><td data-label="Type">${statusBadge(row.type)}</td><td data-label="Bias">${escapeHtml(row.bias)}</td><td data-label="Confidence">${escapeHtml(row.confidence)}</td><td data-label="Score"><span class="score-chip ${scoreClass(Number(row.score))}">${escapeHtml(row.score || '—')}</span></td><td data-label="Entry">${escapeHtml(row.entry)}</td><td data-label="SL">${escapeHtml(row.sl)}</td><td data-label="TP1">${escapeHtml(row.tp1)}</td><td data-label="TP2">${escapeHtml(row.tp2)}</td><td data-label="TP3">${escapeHtml(row.tp3)}</td><td data-label="R:R">${escapeHtml(row.rr)}</td><td data-label="Result">${escapeHtml(row.result)}</td><td data-label="AI Decision">${escapeHtml(row.aiDecision)}</td><td data-label="Manual Notes">${escapeHtml(row.notes)}</td><td data-label="Action"><button class="delete-row" type="button" data-delete-id="${escapeHtml(row.id)}">Delete</button></td></tr>`).join('') : '<tr><td colspan="17" class="empty-state"><strong>No journal entries yet.</strong><span>Run AI analysis or add a manual journal note to build your local review history.</span></td></tr>';
}

function statusBadge(type) { return `<span class="status-badge ${String(type).toLowerCase().replace(' ', '-')}">${escapeHtml(type)}</span>`; }
function clearJournalFilters() { ['filterSymbol', 'filterType', 'filterScoreMin', 'filterScoreMax', 'filterResult', 'filterDateFrom', 'filterDateTo', 'filterNotes'].forEach((id) => { $(id).value = ''; }); renderJournal(); }

document.addEventListener('click', (event) => { const button = event.target.closest('[data-delete-id]'); if (!button) return; setJournal(getJournal().filter((row) => row.id !== button.dataset.deleteId)); renderJournal(); showAutosave(); });

function exportCsv() {
  const headers = ['Date', 'Symbol', 'Strategy', 'Trade Type', 'Bias', 'Confidence', 'Score /10', 'AI Model', 'Entry Zone', 'Stop Loss', 'TP1', 'TP2', 'TP3', 'Risk-Reward', 'Result', 'Profit/Loss Notes', 'AI Reasons', 'AI Decision', 'Manual Notes'];
  const rows = getJournal().map(normalizeJournalEntry).map((row) => [row.date, row.asset, row.strategy, row.type, row.bias, row.confidence, row.score, row.model, row.entry, row.sl, row.tp1, row.tp2, row.tp3, row.rr, row.result, row.profitNotes, row.reasons, row.aiDecision, row.notes]);
  downloadFile(`ai-trading-journal-${todayStamp()}.csv`, [headers, ...rows].map((row) => row.map(csvEscape).join(',')).join('\n'), 'text/csv;charset=utf-8');
  showToast('CSV export started.', 'success');
}

function exportPdf() {
  const rows = getJournal().map(normalizeJournalEntry).map((row) => `<tr><td>${escapeHtml(row.date)}</td><td>${escapeHtml(row.asset)}</td><td>${escapeHtml(row.strategy)}</td><td>${escapeHtml(row.type)}</td><td>${escapeHtml(row.bias)}</td><td>${escapeHtml(row.confidence)}</td><td>${escapeHtml(row.score)}</td><td>${escapeHtml(row.entry)}</td><td>${escapeHtml(row.sl)}</td><td>${escapeHtml(row.tp1)}</td><td>${escapeHtml(row.rr)}</td><td>${escapeHtml(row.result)}</td><td>${escapeHtml(row.aiDecision)}</td><td>${escapeHtml(row.notes)}</td></tr>`).join('');
  const printWindow = window.open('', '_blank');
  if (!printWindow) { window.alert('PDF export was blocked by the browser.'); return; }
  printWindow.document.write(`<!doctype html><html><head><title>MH AI Trading Workflow Journal</title><style>body{font-family:Arial,sans-serif;padding:24px;color:#111}table{width:100%;border-collapse:collapse;font-size:11px}th,td{border:1px solid #ddd;padding:7px;text-align:left;vertical-align:top}th{background:#f3f4f6}</style></head><body><h1>MH AI Trading Workflow Journal</h1><p>Generated ${new Date().toLocaleString()}</p><table><thead><tr><th>Date</th><th>Symbol</th><th>Strategy</th><th>Type</th><th>Bias</th><th>Conf.</th><th>Score</th><th>Entry</th><th>SL</th><th>TP1</th><th>R:R</th><th>Result</th><th>AI Decision</th><th>Manual Notes</th></tr></thead><tbody>${rows || '<tr><td colspan="14">No entries.</td></tr>'}</tbody></table><script>window.onload=()=>setTimeout(()=>window.print(),300)<\/script></body></html>`);
  printWindow.document.close();
}

function exportLocalBackup() { downloadFile(`ai-trading-desk-backup-${todayStamp()}.json`, JSON.stringify({ schema: BACKUP_SCHEMA, version: BACKUP_VERSION, exportedAt: new Date().toISOString(), origin: window.location.origin, data: getAppLocalStorageData() }, null, 2), 'application/json;charset=utf-8'); showBackupStatus('JSON backup exported successfully.', 'success'); }
function getAppLocalStorageData() { const data = {}; for (let i = 0; i < localStorage.length; i += 1) { const key = localStorage.key(i); if (key && key.startsWith('mh_')) data[key] = localStorage.getItem(key); } return data; }
function importLocalBackup(event) { const file = event.target.files?.[0]; if (!file) return; if (file.size > MAX_BACKUP_FILE_BYTES) { showBackupStatus('Backup file is invalid or too large.', 'error'); event.target.value = ''; return; } const reader = new FileReader(); reader.onload = () => { try { const payload = JSON.parse(reader.result); validateBackupPayload(payload); Object.entries(payload.data).forEach(([key, value]) => { localStorage.setItem(key, value); }); setJournal(getJournal()); hydrateSession(); renderJournal(); showBackupStatus('JSON backup imported successfully.', 'success'); } catch (error) { showBackupStatus(error.message || 'Backup file is invalid or too large.', 'error'); } finally { event.target.value = ''; } }; reader.readAsText(file); }
function validateBackupPayload(payload) { if (!payload || payload.schema !== BACKUP_SCHEMA || !payload.data || typeof payload.data !== 'object' || Array.isArray(payload.data)) throw new Error('Backup file is invalid or too large.'); const entries = Object.entries(payload.data); const totalSize = entries.reduce((sum, [key, value]) => sum + key.length + (typeof value === 'string' ? value.length : MAX_IMPORTED_STORAGE_BYTES), 0); if (totalSize > MAX_IMPORTED_STORAGE_BYTES) throw new Error('Backup file is invalid or too large.'); entries.forEach(([key, value]) => { if (!key.startsWith('mh_') || /(?:token|secret|api[_-]?key|password|passwd|private[_-]?key)/i.test(key) || typeof value !== 'string') throw new Error('Backup file is invalid or too large.'); }); if (payload.data.mh_journal !== undefined) { const journal = JSON.parse(payload.data.mh_journal); if (!Array.isArray(journal)) throw new Error('Backup file is invalid or too large.'); } }
function clearAllLocalData() { if (!window.confirm('Clear all local dashboard data in this browser?')) return; Object.keys(getAppLocalStorageData()).forEach((key) => localStorage.removeItem(key)); sessionStorage.removeItem(ACCESS_KEY_STORAGE); clearResult(); hydrateSession(); setDefaultJournalDate(); renderJournal(); showToast('Local data cleared.', 'success'); }

function showAutosave() { const indicator = $('autosaveIndicator'); indicator.textContent = 'Autosaved locally'; indicator.classList.add('saved'); setTimeout(() => indicator.classList.remove('saved'), 1200); }
function showBackupStatus(message, type) { $('backupStatus').textContent = message; $('backupStatus').className = `backup-status ${type || ''}`; }
function setApiStatus(type, message) { $('apiStatus').textContent = message; $('apiStatus').className = `status-pill ${type}`; }
function setDefaultJournalDate() { $('jDate').value = toLocalDateTime(new Date().toISOString()); $('jAsset').value = $('assetSelect').value; }
function toLocalDateTime(dateString) { const date = new Date(dateString); const offset = date.getTimezoneOffset(); return new Date(date.getTime() - offset * 60000).toISOString().slice(0, 16); }
function todayStamp() { return new Date().toISOString().slice(0, 10); }
function downloadFile(filename, content, type) { const blob = new Blob([content], { type }); const url = URL.createObjectURL(blob); const link = document.createElement('a'); link.href = url; link.download = filename; document.body.appendChild(link); link.click(); link.remove(); URL.revokeObjectURL(url); }
function csvEscape(value) { const text = String(value ?? ''); return /[",\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text; }
function sanitizePlainText(value, max = 2000) { return String(value || '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').slice(0, max).trim(); }
function escapeHtml(value) { return String(value ?? '').replace(/[&<>'"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' }[char])); }
function showToast(message, type = 'success') { const toast = document.createElement('div'); toast.className = `toast ${type}`; toast.textContent = message; $('toastRegion').appendChild(toast); requestAnimationFrame(() => toast.classList.add('show')); setTimeout(() => { toast.classList.remove('show'); setTimeout(() => toast.remove(), 220); }, 3200); }
function scoreClass(score) { if (score <= 5) return 'score-no-trade'; if (score <= 7) return 'score-watch'; if (score === 8) return 'score-valid'; return 'score-strong'; }
