const test = require('node:test');
const assert = require('node:assert');
const { TIMEFRAMES, applyScanRules } = require('../lib/safety/scanRules');
const scanRoute = require('../api/scan');

function answer(change = {}) {
  return {
    charts: TIMEFRAMES.map((timeframe) => ({ timeframe, readable: true, pairMatches: true, intervalSeen: timeframe, trend: 'bullish', note: '' })),
    calendar: { readable: true, highImpactSoon: false, note: '' },
    decision: 'Buy Setup',
    bias: 'Bullish',
    scorecard: { higherTimeframeAlignment: 2, marketStructure: 2, entryConfirmation: 2, newsFundamentalRisk: 2, riskRewardQuality: 1 },
    entryZone: '2,650.5', stopLoss: '2640', takeProfits: ['2670'], riskReward: '1:2', waitFor: '', reasons: [], invalidations: [],
    ...change
  };
}
const edit = (timeframe, change) => answer().charts.map((chart) => (chart.timeframe === timeframe ? { ...chart, ...change } : chart));

test('a clean setup passes with its levels', () => {
  const result = applyScanRules(answer());
  assert.strictEqual(result.decision, 'Buy Setup');
  assert.strictEqual(result.score, 9);
  assert.strictEqual(result.entryZone, '2,650.5');
});

test('bad pictures, disagreeing direction and news force No Trade with no levels', () => {
  for (const change of [
    { charts: edit('M5', { readable: false }) },
    { charts: edit('H1', { pairMatches: false }) },
    { charts: edit('H4', { intervalSeen: 'Daily' }) },
    { charts: edit('Daily', { trend: 'bearish' }) },
    { calendar: { readable: true, highImpactSoon: true } },
    { calendar: { readable: false, highImpactSoon: false } },
    { charts: [] }
  ]) {
    const result = applyScanRules(answer(change));
    assert.strictEqual(result.decision, 'No Trade', JSON.stringify(change));
    assert.strictEqual(result.entryZone, '');
    assert.ok(result.blocks.length);
  }
});

test('a weak score or wrong level order waits', () => {
  const weak = applyScanRules(answer({ scorecard: { higherTimeframeAlignment: 2, marketStructure: 2, entryConfirmation: 1, newsFundamentalRisk: 1, riskRewardQuality: 1 } }));
  assert.strictEqual(weak.decision, 'Wait');
  assert.strictEqual(applyScanRules(answer({ stopLoss: '2660' })).decision, 'Wait');
  assert.strictEqual(applyScanRules(answer({ takeProfits: [] })).decision, 'Wait');
});

test('a sell needs bearish Weekly and Daily', () => {
  assert.strictEqual(applyScanRules(answer({ decision: 'Sell Setup', stopLoss: '2660', takeProfits: ['2630'] })).decision, 'No Trade');
  const charts = answer().charts.map((chart) => ({ ...chart, trend: 'bearish' }));
  assert.strictEqual(applyScanRules(answer({ decision: 'Sell Setup', charts, stopLoss: '2660', takeProfits: ['2630'] })).decision, 'Sell Setup');
});

async function post(body, key = 'pw') {
  Object.assign(process.env, { DASHBOARD_ACCESS_KEY: 'pw', ANTHROPIC_API_KEY: 'test-key' });
  delete process.env.ANTHROPIC_MODEL;
  const res = { code: 200, setHeader() {}, status(code) { this.code = code; return this; }, json(data) { this.data = data; }, end() {} };
  await scanRoute({ method: 'POST', headers: { 'content-type': 'application/json', 'x-access-key': key, 'x-forwarded-for': String(Math.random()) }, socket: {}, body }, res);
  return res;
}
const images = Object.fromEntries([...TIMEFRAMES, 'Calendar'].map((slot) => [slot, '/9j/AAAA']));
const request = { provider: 'anthropic', asset: 'XAUUSD', strategy: 'Intraday', riskProfile: 'Balanced', images, utcOffsetMinutes: 240 };

test('the route needs the password and all nine JPEG pictures', async () => {
  assert.strictEqual((await post(request, 'wrong')).code, 401);
  assert.strictEqual((await post({ ...request, images: { ...images, M5: undefined } })).code, 400);
  assert.strictEqual((await post({ ...request, images: { ...images, M5: 'iVBORw0KGgo' } })).code, 400);
  assert.strictEqual((await post({ ...request, provider: 'gemini' })).code, 400);
});

test('nine pictures reach Claude and the rules apply to its answer', async () => {
  let sent;
  global.fetch = async (url, options) => {
    sent = JSON.parse(options.body);
    return { ok: true, status: 200, json: async () => ({ model: 'claude-test', stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(answer({ calendar: { readable: true, highImpactSoon: true } })) }] }) };
  };
  const res = await post(request);
  assert.strictEqual(res.code, 200);
  assert.strictEqual(res.data.analysis.decision, 'No Trade');
  assert.strictEqual(sent.messages[0].content.filter((block) => block.type === 'image').length, 9);
  assert.ok(sent.messages[0].content[0].text.includes('UTC+04:00'));
});

test('a provider error does not leak its message', async () => {
  global.fetch = async () => ({ ok: false, status: 401, json: async () => ({ error: { message: 'secret detail' } }) });
  const res = await post(request);
  assert.strictEqual(res.code, 503);
  assert.ok(!res.data.message.includes('secret detail'));
});
