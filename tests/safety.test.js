const test = require('node:test');
const assert = require('node:assert');
const { normalizeAnalysisResult } = require('../lib/safety/tradingRules');
const { guardRequest } = require('../lib/security/requestGuards');
const { buildMarketContext, isStale } = require('../lib/market/marketContextBuilder');

async function call(key, header) {
  if (key === undefined) delete process.env.DASHBOARD_ACCESS_KEY; else process.env.DASHBOARD_ACCESS_KEY = key;
  const res = { code: 200, setHeader() {}, status(code) { this.code = code; return this; }, json() {}, end() {} };
  const headers = { 'content-type': 'application/json' };
  if (header !== undefined) headers['x-access-key'] = header;
  const blocked = await guardRequest({ method: 'POST', headers, socket: {} }, res);
  return blocked ? res.code : 'allowed';
}

test('paid routes require the dashboard password', async () => {
  assert.strictEqual(await call(undefined, 'anything'), 503);
  assert.strictEqual(await call('correct horse', undefined), 401);
  assert.strictEqual(await call('correct horse', 'wrong'), 401);
  assert.strictEqual(await call('correct horse', '%'), 401);
  assert.strictEqual(await call('correct horse', encodeURIComponent('correct horse')), 'allowed');
});

test('the app accepts its own address but not another site', async () => {
  process.env.ALLOWED_ORIGIN = 'https://live.example';
  const run = async (origin) => {
    const res = { code: 200, setHeader() {}, status(code) { this.code = code; return this; }, json() {}, end() {} };
    process.env.DASHBOARD_ACCESS_KEY = 'pw';
    const blocked = await guardRequest({ method: 'POST', headers: { 'content-type': 'application/json', 'x-access-key': 'pw', origin, host: 'preview.example' }, socket: {} }, res);
    return blocked ? res.code : 'allowed';
  };
  assert.strictEqual(await run('https://preview.example'), 'allowed');
  assert.strictEqual(await run('https://live.example'), 'allowed');
  assert.strictEqual(await run('https://other.example'), 403);
  delete process.env.ALLOWED_ORIGIN;
});

test('score cannot exceed the scorecard total', () => {
  const result = normalizeAnalysisResult({ decision: 'Buy Setup', score: 9, scorecard: { marketStructure: 1 } });
  assert.strictEqual(result.score, 1);
  assert.strictEqual(result.decision, 'Watch');
});

test('old candles are stale', () => {
  const now = Date.parse('2026-12-28T12:00:00Z');
  assert.strictEqual(isStale('M15', '2026-12-28 11:45:00', now), false);
  assert.strictEqual(isStale('M15', '2026-12-25 21:45:00', now), true);
  assert.strictEqual(isStale('Daily', '2026-12-25', now), false);
  assert.strictEqual(isStale('M15', undefined, now), true);
});

async function permission({ ageMinutes = 0, calendar = true, range = 1 }) {
  Object.assign(process.env, { MARKET_DATA_PROVIDER: 'twelvedata', MARKET_DATA_API_KEY: 'test', ECONOMIC_CALENDAR_PROVIDER: 'fmp', ECONOMIC_CALENDAR_API_KEY: calendar ? 'test' : '' });
  delete process.env.FMP_API_KEY;
  const end = Date.now() - ageMinutes * 60000;
  const values = Array.from({ length: 250 }, (_, i) => ({ datetime: new Date(end - (249 - i) * 900000).toISOString().slice(0, 19).replace('T', ' '), open: 100, high: 100 + range, low: 100 - range, close: 100 + (i % 3) * 0.1 }));
  global.fetch = async (url) => ({ ok: true, status: 200, json: async () => (String(url).includes('twelvedata') ? { values } : []) });
  const context = await buildMarketContext({ asset: 'XAUUSD', timeframe: 'M15', analysisDepth: 'Standard' });
  return context.riskFilters.finalPermission;
}

test('a setup needs fresh prices, a verified calendar and normal volatility', async () => {
  assert.strictEqual(await permission({}), 'Trade eligible');
  assert.strictEqual(await permission({ calendar: false }), 'Watch only');
  assert.strictEqual(await permission({ range: 10 }), 'Watch only');
  assert.strictEqual(await permission({ ageMinutes: 180 }), 'No Trade');
});
