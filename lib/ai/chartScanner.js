// Sends the chart pictures to Claude or OpenAI and returns their raw JSON answer.
const { TIMEFRAMES } = require('../safety/scanRules');
const { SCORE_KEYS } = require('../safety/tradingRules');

const SLOTS = [...TIMEFRAMES, 'Calendar'];
const TIMEOUT_MS = 110000;

const str = { type: 'string' };
const bool = { type: 'boolean' };
const strings = { type: 'array', items: str };
const object = (properties) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });

const RESULT_SCHEMA = object({
  charts: {
    type: 'array',
    items: object({
      timeframe: { type: 'string', enum: TIMEFRAMES },
      readable: bool,
      pairMatches: bool,
      intervalSeen: { type: 'string', enum: [...TIMEFRAMES, 'unknown'] },
      trend: { type: 'string', enum: ['bullish', 'bearish', 'neutral'] },
      note: str
    })
  },
  calendar: object({ readable: bool, highImpactSoon: bool, note: str }),
  decision: { type: 'string', enum: ['Buy Setup', 'Sell Setup', 'Wait', 'No Trade'] },
  bias: { type: 'string', enum: ['Bullish', 'Bearish', 'Neutral'] },
  scorecard: object(Object.fromEntries(SCORE_KEYS.map((key) => [key, { type: 'integer', enum: [0, 1, 2] }]))),
  entryZone: str,
  stopLoss: str,
  takeProfits: strings,
  riskReward: str,
  waitFor: str,
  reasons: strings,
  invalidations: strings
});

const SYSTEM = [
  'You analyse screenshots of TradingView charts and an economic calendar for education and decision support. You never execute trades and never promise profit.',
  'Use only what is visible in the pictures. Do not guess prices or events.',
  'For each chart report: readable (price candles and price scale are clear), pairMatches (the chart legend shows the selected pair), intervalSeen (the interval written in the legend: 1M is Monthly, 1W Weekly, 1D Daily, 4h H4, 1h H1, 30 is M30, 15 is M15, 5 is M5; "unknown" if you cannot read it), its trend, and one short note about structure and key levels.',
  'Top-down method: Weekly and Daily give direction, H4, H1 and M30 give the entry zone, M15 and M5 give the trigger. Monthly gives the big picture and major levels.',
  'Calendar: readable means the event rows can be read. highImpactSoon is true if a high-impact event for either currency of the pair is due within 4 hours or was released in the last 30 minutes, or if you cannot tell. An empty calendar that clearly says there are no events counts as readable.',
  'Scorecard, 0 to 2 each: higherTimeframeAlignment, marketStructure, entryConfirmation, newsFundamentalRisk (2 means no news risk), riskRewardQuality.',
  'Choose Buy Setup or Sell Setup only for a clear, confirmed setup. Use Wait when the direction is good but price has not reached the zone or confirmed, and say in waitFor exactly what to wait for, with a price. Use No Trade when unclear.',
  'For a setup give entryZone, stopLoss and takeProfits as prices read from the price scale, and riskReward such as 1:2. Otherwise leave them empty.',
  'Write reasons and invalidations in short plain English.'
].join('\n');

function userIntro({ pair, strategy, riskProfile, nowUtc, localOffset }) {
  return `Selected pair: ${pair}. Strategy: ${strategy}. Risk profile: ${riskProfile}. Time now: ${nowUtc} (UTC). The calendar shows times in UTC${localOffset}. The pictures follow, each after its name.`;
}

function scannerError(message, status, code) {
  const error = new Error(message);
  error.status = status;
  error.errorCode = code;
  return error;
}

async function postJson(url, headers, body, name) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body), signal: controller.signal });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      console.error(`${name} scan failed`, response.status, data?.error?.type || data?.error?.code || '', String(data?.error?.message || '').slice(0, 300));
      if (response.status === 401 || response.status === 403) throw scannerError(`${name} rejected the API key. Check it in Vercel.`, 503, 'AI_KEY_REJECTED');
      if (response.status === 429) throw scannerError(`${name} rate or credit limit reached. Check your ${name} account.`, 429, 'AI_LIMIT');
      throw scannerError(`${name} could not analyse the pictures. Check the model name and Vercel logs.`, 502, 'AI_PROVIDER_FAILED');
    }
    return data;
  } catch (error) {
    if (error.name === 'AbortError') throw scannerError(`${name} took too long to answer. Try again.`, 504, 'AI_PROVIDER_TIMEOUT');
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

function parseResult(output, name) {
  try {
    return JSON.parse(output);
  } catch {
    throw scannerError(`${name} did not return a usable answer. Try again.`, 502, 'AI_INVALID_JSON');
  }
}

async function scanWithClaude(request) {
  const model = process.env.ANTHROPIC_MODEL || 'claude-opus-5-6';
  const content = [{ type: 'text', text: userIntro(request) }];
  for (const slot of SLOTS) {
    content.push({ type: 'text', text: `${slot}:` });
    content.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: request.images[slot] } });
  }
  const headers = { 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' };
  const body = { model, max_tokens: 16000, system: SYSTEM, messages: [{ role: 'user', content }], output_config: { format: { type: 'json_schema', schema: RESULT_SCHEMA } } };
  // Newer models can decline a request; let the API retry it on a fallback model. Older ones reject the parameter.
  if (/^claude-(opus-5|sonnet-5-[56]|fable)/.test(model)) {
    headers['anthropic-beta'] = 'server-side-fallback-2026-07-01';
    body.fallbacks = 'default';
    body.output_config.effort = 'medium';
  }
  const data = await postJson('https://api.anthropic.com/v1/messages', headers, body, 'Claude');
  if (data.stop_reason === 'refusal') throw scannerError('Claude declined to analyse these pictures.', 502, 'AI_REFUSED');
  if (data.stop_reason !== 'end_turn') throw scannerError('Claude did not finish its answer. Try again.', 502, 'AI_INCOMPLETE');
  return { model: data.model || model, result: parseResult((data.content || []).filter((block) => block.type === 'text').map((block) => block.text).join(''), 'Claude') };
}

async function scanWithOpenAI(request) {
  const model = process.env.OPENAI_MODEL || 'gpt-4.1-mini';
  const content = [{ type: 'input_text', text: userIntro(request) }];
  for (const slot of SLOTS) {
    content.push({ type: 'input_text', text: `${slot}:` });
    content.push({ type: 'input_image', detail: 'high', image_url: `data:image/jpeg;base64,${request.images[slot]}` });
  }
  const data = await postJson('https://api.openai.com/v1/responses', { Authorization: `Bearer ${process.env.OPENAI_API_KEY}` }, {
    model,
    instructions: SYSTEM,
    input: [{ role: 'user', content }],
    text: { format: { type: 'json_schema', name: 'chart_scan', strict: true, schema: RESULT_SCHEMA } }
  }, 'OpenAI');
  const output = data.output_text || (data.output || []).flatMap((item) => item.content || []).map((part) => part.text || '').join('');
  return { model: data.model || model, result: parseResult(output, 'OpenAI') };
}

const SCANNERS = {
  anthropic: { label: 'Claude', key: 'ANTHROPIC_API_KEY', scan: scanWithClaude },
  openai: { label: 'OpenAI', key: 'OPENAI_API_KEY', scan: scanWithOpenAI }
};

module.exports = { SCANNERS, SLOTS, RESULT_SCHEMA };
