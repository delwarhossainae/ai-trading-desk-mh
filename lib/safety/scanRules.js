// The AI proposes; this file decides. Every Buy/Sell has to pass these checks.
const { SCORE_KEYS } = require('./tradingRules');

const TIMEFRAMES = ['Monthly', 'Weekly', 'Daily', 'H4', 'H1', 'M30', 'M15', 'M5'];
const TRENDS = ['bullish', 'bearish', 'neutral'];
const SETUPS = { 'Buy Setup': 'bullish', 'Sell Setup': 'bearish' };

const text = (value, max = 600) => String(value ?? '').replace(/[\u0000-\u001F]/g, ' ').replace(/guaranteed profit|100% sure/gi, 'not guaranteed').trim().slice(0, max);
const list = (value) => (Array.isArray(value) ? value : []).map((item) => text(item, 300)).filter(Boolean).slice(0, 8);
const firstPrice = (value) => {
  const match = String(value ?? '').replace(/,/g, '').match(/\d+(\.\d+)?/);
  return match ? Number(match[0]) : null;
};

// Buy: stop below entry below first target. Sell: the reverse.
function levelsMakeSense(decision, entry, stop, target) {
  const [e, s, t] = [entry, stop, target].map(firstPrice);
  if (e === null || s === null || t === null) return false;
  return decision === 'Buy Setup' ? s < e && e < t : t < e && e < s;
}

function applyScanRules(raw = {}) {
  const charts = TIMEFRAMES.map((timeframe) => {
    const seen = (Array.isArray(raw.charts) ? raw.charts : []).find((chart) => chart?.timeframe === timeframe);
    return {
      timeframe,
      readable: seen?.readable === true,
      pairMatches: seen?.pairMatches === true,
      intervalSeen: text(seen?.intervalSeen, 20) || 'unknown',
      trend: TRENDS.includes(seen?.trend) ? seen.trend : 'neutral',
      note: text(seen?.note, 300)
    };
  });
  const calendar = {
    readable: raw.calendar?.readable === true,
    highImpactSoon: raw.calendar?.highImpactSoon !== false,
    note: text(raw.calendar?.note, 400)
  };

  const scorecard = Object.fromEntries(SCORE_KEYS.map((key) => {
    const value = Math.round(Number(raw.scorecard?.[key]));
    return [key, Number.isFinite(value) ? Math.min(2, Math.max(0, value)) : 0];
  }));
  const score = Object.values(scorecard).reduce((sum, value) => sum + value, 0);

  const proposed = ['Buy Setup', 'Sell Setup', 'Wait', 'No Trade'].includes(raw.decision) ? raw.decision : 'No Trade';
  const blocks = []; // these force No Trade
  const holds = []; // these downgrade to Wait
  const warnings = [];

  const unreadable = charts.filter((chart) => !chart.readable).map((chart) => chart.timeframe);
  if (unreadable.length) blocks.push(`Could not read: ${unreadable.join(', ')}.`);
  const wrongPair = charts.filter((chart) => chart.readable && !chart.pairMatches).map((chart) => chart.timeframe);
  if (wrongPair.length) blocks.push(`Wrong pair on: ${wrongPair.join(', ')}.`);
  const wrongInterval = charts.filter((chart) => chart.readable && chart.intervalSeen !== chart.timeframe).map((chart) => chart.timeframe);
  if (wrongInterval.length) blocks.push(`Wrong or unreadable timeframe label on: ${wrongInterval.join(', ')}.`);

  if (!calendar.readable) blocks.push('The economic calendar could not be read, so news risk is unchecked.');
  else if (calendar.highImpactSoon) blocks.push('High-impact news is close.');

  const direction = SETUPS[proposed];
  if (direction) {
    const trendOf = (timeframe) => charts.find((chart) => chart.timeframe === timeframe).trend;
    if (trendOf('Weekly') !== direction || trendOf('Daily') !== direction) blocks.push(`Weekly (${trendOf('Weekly')}) and Daily (${trendOf('Daily')}) do not both support a ${direction} trade.`);
    if (trendOf('Monthly') !== direction && trendOf('Monthly') !== 'neutral') warnings.push(`Monthly trend is ${trendOf('Monthly')}, against this trade.`);
    if (score < 6) blocks.push(`Score ${score}/10 is too low.`);
    else if (score < 8) holds.push(`Score ${score}/10 is below the 8/10 needed.`);
    if (scorecard.entryConfirmation < 1) holds.push('No M15/M5 confirmation yet.');
    if (!levelsMakeSense(proposed, raw.entryZone, raw.stopLoss, raw.takeProfits?.[0])) holds.push('Entry, stop and target are missing or in the wrong order.');
  }

  let decision = proposed;
  if (blocks.length) decision = 'No Trade';
  else if (holds.length) decision = 'Wait';

  const actionable = Boolean(SETUPS[decision]);
  return {
    decision,
    proposedDecision: proposed,
    bias: ['Bullish', 'Bearish', 'Neutral'].includes(raw.bias) ? raw.bias : 'Neutral',
    score,
    scorecard,
    charts,
    calendar,
    blocks: [...blocks, ...holds],
    warnings,
    entryZone: actionable ? text(raw.entryZone, 120) : '',
    stopLoss: actionable ? text(raw.stopLoss, 120) : '',
    takeProfits: actionable ? list(raw.takeProfits).slice(0, 3) : [],
    riskReward: actionable ? text(raw.riskReward, 60) : '',
    waitFor: actionable ? '' : text(raw.waitFor, 300),
    reasons: list(raw.reasons),
    invalidations: list(raw.invalidations)
  };
}

module.exports = { TIMEFRAMES, applyScanRules, levelsMakeSense };
