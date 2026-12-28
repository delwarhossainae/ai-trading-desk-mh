// Time, market-hours, news and position-size helpers. Loaded by the page and by the tests.
(function (root) {
  const MINUTE = 60000;
  const CANDLE_MINUTES = { M5: 5, M15: 15, M30: 30, H1: 60, H4: 240, Daily: 1440 };

  // Candle times arrive in UTC, as "YYYY-MM-DD" or "YYYY-MM-DD HH:MM:SS".
  function candleOpenMs(time) {
    const text = String(time || '');
    const value = Date.parse(text.length > 10 ? `${text.replace(' ', 'T')}Z` : text);
    return Number.isFinite(value) ? value : null;
  }

  function formatDuration(ms) {
    const minutes = Math.max(0, Math.floor(ms / MINUTE));
    if (minutes < 1) return 'less than a minute';
    if (minutes < 60) return `${minutes} min`;
    if (minutes < 1440) return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
    return `${Math.floor(minutes / 1440)} d ${Math.floor((minutes % 1440) / 60)} h`;
  }

  // Approximate weekend closure (Friday 22:00 to Sunday 22:00 UTC). Holidays are not covered.
  function isMarketClosed(assetClass, now) {
    if (String(assetClass).toLowerCase() === 'crypto') return false;
    const date = new Date(now);
    const day = date.getUTCDay();
    const hour = date.getUTCHours();
    return day === 6 || (day === 5 && hour >= 22) || (day === 0 && hour < 22);
  }

  function nextCandleCloseMs(timeframe, from) {
    const length = CANDLE_MINUTES[timeframe] * MINUTE;
    return length ? Math.floor(from / length) * length + length : null;
  }

  function nextEvent(events, now) {
    return (events || [])
      .map((event) => ({ event, at: event.date && event.time ? Date.parse(`${event.date}T${event.time}:00Z`) : NaN }))
      .filter((item) => item.at > now)
      .sort((a, b) => a.at - b.at)[0] || null;
  }

  // Returns a price only for a plain number or a plain range ("2650 - 2655" gives the middle).
  function priceFromText(text) {
    const match = String(text || '').trim().match(/^(\d+(?:\.\d+)?)(?:\s*(?:-|–|to)\s*(\d+(?:\.\d+)?))?$/);
    if (!match) return null;
    const low = Number(match[1]);
    return match[2] ? Number(((low + Number(match[2])) / 2).toFixed(5)) : low;
  }

  const CONTRACT_UNITS = { XAUUSD: 100, XAGUSD: 5000, 'US Oil': 1000, 'BTC/USD': 1, 'EUR/USD': 100000, 'GBP/USD': 100000, 'AUD/USD': 100000, 'NZD/USD': 100000, 'USD/JPY': 100000, 'USD/CHF': 100000, 'USD/CAD': 100000 };

  // Assumes a USD account.
  function positionSize({ asset, balance, riskPercent, entry, stop }) {
    const contract = CONTRACT_UNITS[asset];
    if (!contract) return { ok: false, message: `Not calculated for ${asset}: it needs a currency conversion rate.` };
    const [money, percent, from, to] = [balance, riskPercent, entry, stop].map(Number);
    if (!(money > 0 && percent > 0 && percent <= 100 && from > 0 && to > 0 && from !== to)) {
      return { ok: false, message: 'Enter balance, risk %, entry and stop.' };
    }
    const riskAmount = money * percent / 100;
    // For USD/xxx pairs the loss is in the other currency, so convert it at the stop price.
    const lossPerUnit = asset.startsWith('USD/') ? Math.abs(from - to) / to : Math.abs(from - to);
    const units = riskAmount / lossPerUnit;
    const lots = units / contract;
    return { ok: true, riskAmount, units, lots, message: `Risking $${riskAmount.toFixed(2)}: about ${lots.toFixed(2)} lots (1 lot = ${contract.toLocaleString('en-US')} units). Check your broker's contract size.` };
  }

  const Live = { candleOpenMs, formatDuration, isMarketClosed, nextCandleCloseMs, nextEvent, priceFromText, positionSize };
  if (typeof module !== 'undefined' && module.exports) module.exports = Live;
  else root.Live = Live;
})(this);
