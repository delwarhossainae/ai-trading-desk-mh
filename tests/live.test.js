const test = require('node:test');
const assert = require('node:assert');
const Live = require('../live');

const at = (iso) => Date.parse(iso);

test('weekend closure applies to everything except crypto', () => {
  assert.strictEqual(Live.isMarketClosed('forex', at('2026-12-26T12:00:00Z')), true);
  assert.strictEqual(Live.isMarketClosed('forex', at('2026-12-28T12:00:00Z')), false);
  assert.strictEqual(Live.isMarketClosed('crypto', at('2026-12-26T12:00:00Z')), false);
});

test('next candle close sits on the UTC boundary', () => {
  assert.strictEqual(Live.nextCandleCloseMs('M15', at('2026-12-28T12:07:00Z')), at('2026-12-28T12:15:00Z'));
  assert.strictEqual(Live.nextCandleCloseMs('Weekly', at('2026-12-28T12:07:00Z')), null);
});

test('next news event skips past ones', () => {
  const events = [{ date: '2026-12-28', time: '09:00', event: 'past' }, { date: '2026-12-29', time: '13:30', event: 'later' }, { date: '2026-12-28', time: '15:00', event: 'next' }];
  assert.strictEqual(Live.nextEvent(events, at('2026-12-28T12:00:00Z')).event.event, 'next');
  assert.strictEqual(Live.nextEvent([], 0), null);
});

test('only plain prices and ranges are read from analysis text', () => {
  assert.strictEqual(Live.priceFromText('2650 - 2655'), 2652.5);
  assert.strictEqual(Live.priceFromText('1.0850'), 1.085);
  assert.strictEqual(Live.priceFromText('Wait for a close above 2650'), null);
});

test('position size', () => {
  assert.strictEqual(Live.positionSize({ asset: 'XAUUSD', balance: 10000, riskPercent: 1, entry: 2650, stop: 2640 }).lots, 0.1);
  assert.strictEqual(Live.positionSize({ asset: 'EUR/USD', balance: 10000, riskPercent: 1, entry: 1.085, stop: 1.083 }).lots.toFixed(2), '0.50');
  assert.strictEqual(Live.positionSize({ asset: 'USD/JPY', balance: 10000, riskPercent: 1, entry: 150, stop: 149 }).units.toFixed(0), '14900');
  assert.strictEqual(Live.positionSize({ asset: 'GBP/JPY', balance: 10000, riskPercent: 1, entry: 190, stop: 189 }).ok, false);
  assert.strictEqual(Live.positionSize({ asset: 'XAUUSD', balance: '', riskPercent: 1, entry: 1, stop: 2 }).ok, false);
});
