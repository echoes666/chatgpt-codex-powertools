// Agy Powertools 2.20.29. Copyright (c) 2026 WhiteBr1ck and contributors. MIT, see LICENSE.powertools.txt.
// From lib/dashboard.mjs and lib/native-ui.js, locally exported for Codex usage.
const MS_PER_SECOND = 1000;
function summarizeSpeedSamples(samples) {
  let output = 0, duration = 0, peak = 0;
  for (const sample of samples) {
    output += sample.output;
    duration += sample.duration;
    peak = Math.max(peak, sample.tps);
  }
  return { output, duration, avgTps: duration ? output * MS_PER_SECOND / duration : null, peakTps: duration ? peak : null };
}
      const resolveReqCacheHit = r => {
        if (r?.cacheHitPercent != null && Number.isFinite(Number(r.cacheHitPercent))) {
          return Math.min(100, Math.max(0, Number(Number(r.cacheHitPercent).toFixed(1))));
        }
        const inTok = Number(r?.inputTokens);
        const cacheTok = Number(r?.cacheReadTokens);
        const validIn = Number.isFinite(inTok) && inTok > 0 ? inTok : 0;
        const validCache = Number.isFinite(cacheTok) && cacheTok > 0 ? cacheTok : 0;
        const totalIn = validIn + validCache;
        return totalIn > 0 ? Math.min(100, Math.max(0, Number((validCache / totalIn * 100).toFixed(1)))) : null;
      };
export {summarizeSpeedSamples,resolveReqCacheHit};
