const { SCANNERS, SLOTS } = require('../lib/ai/chartScanner');
const { applyScanRules } = require('../lib/safety/scanRules');
const { guardRequest } = require('../lib/security/requestGuards');
const { getAssetConfig } = require('../lib/config/assets');

const MAX_SCAN_BYTES = 4.4 * 1024 * 1024; // Vercel rejects bodies above 4.5 MB
const STRATEGIES = ['Scalping', 'Intraday', 'Swing'];
const RISK_PROFILES = ['Conservative', 'Balanced', 'Aggressive'];

const fail = (res, status, message, errorCode) => res.status(status).json({ ok: false, success: false, message, errorCode });

function validate(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null;
  const { provider, asset, strategy, riskProfile, images, utcOffsetMinutes } = body;
  const config = getAssetConfig(asset);
  if (!SCANNERS[provider] || !config || !STRATEGIES.includes(strategy) || !RISK_PROFILES.includes(riskProfile)) return null;
  if (!images || typeof images !== 'object') return null;
  const clean = {};
  let total = 0;
  for (const slot of SLOTS) {
    const data = images[slot];
    // "/9j/" is how every base64 JPEG starts.
    if (typeof data !== 'string' || !data.startsWith('/9j/') || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return null;
    total += data.length;
    clean[slot] = data;
  }
  if (total > MAX_SCAN_BYTES) return null;
  const minutes = Number.isInteger(utcOffsetMinutes) && Math.abs(utcOffsetMinutes) <= 840 ? utcOffsetMinutes : 0;
  const pad = (value) => String(value).padStart(2, '0');
  const localOffset = `${minutes < 0 ? '-' : '+'}${pad(Math.floor(Math.abs(minutes) / 60))}:${pad(Math.abs(minutes) % 60)}`;
  return { provider, pair: config.label, asset: config.canonicalAsset, strategy, riskProfile, images: clean, localOffset };
}

module.exports = async function handler(req, res) {
  if (await guardRequest(req, res, { rateLimitKey: 'scan', maxBytes: MAX_SCAN_BYTES + 4096 })) return;

  const request = validate(req.body);
  if (!request) return fail(res, 400, 'The scan was incomplete or too large. Capture all nine pictures again.', 'INVALID_PAYLOAD');
  const scanner = SCANNERS[request.provider];
  if (!process.env[scanner.key]) return fail(res, 503, `${scanner.label} is not set up. Add ${scanner.key} in Vercel.`, 'PROVIDER_NOT_CONFIGURED');

  try {
    const { model, result } = await scanner.scan({ ...request, nowUtc: new Date().toISOString() });
    return res.status(200).json({ ok: true, success: true, analysis: { ...applyScanRules(result), asset: request.asset, providerUsed: scanner.label, modelUsed: model }, timestamp: new Date().toISOString() });
  } catch (error) {
    if (!error.errorCode) console.error('Scan error', error.message);
    return fail(res, error.status || 500, error.errorCode ? error.message : 'The scan failed on the server. Check Vercel logs.', error.errorCode || 'SCAN_FAILED');
  }
};
