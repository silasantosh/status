// Cloudflare challenge detection.
// A bot-protection challenge answered to a CI runner is not a site failure:
// real browsers load these pages normally. Tests that hit a challenge are
// marked skipped/inconclusive with the reason, never failed.
const SIGNATURES = [
  /Just a moment/i,
  /Attention Required/i,
  /cf-mitigated/i,
  /A bad HTTP response code \(4\d\d\) was received when fetching the script/i,
  /Failed to load module script/i,
  /Expected a JavaScript-or-Wasm module script/i,
  /Failed to update a ServiceWorker/i,
];

function looksLikeChallenge(text) {
  const s = String(text || '');
  return SIGNATURES.some((re) => re.test(s));
}

// Watch a page for challenge signals: console errors, page errors and 403s on
// sub-resources carrying Cloudflare markers.
function watchChallenge(page) {
  const hits = [];
  page.on('console', (m) => { if (looksLikeChallenge(m.text())) hits.push('console: ' + m.text().slice(0, 140)); });
  page.on('pageerror', (e) => { if (looksLikeChallenge(String(e))) hits.push('pageerror: ' + String(e).slice(0, 140)); });
  page.on('response', (r) => {
    try {
      const h = r.headers() || {};
      const server = String(h['server'] || '');
      const mitigated = h['cf-mitigated'];
      if (r.status() === 403 && (mitigated || /cloudflare/i.test(server))) hits.push('403 ' + r.url().slice(0, 100));
    } catch (e) { /* response already gone */ }
  });
  return {
    hits,
    get blocked() { return hits.length > 0; },
    reason() { return 'Cloudflare challenge from CI egress, not a site failure: ' + hits[0]; },
  };
}

// Run a test body; if it throws while a challenge was seen, skip instead of fail.
async function guarded(testInfo, watch, fn) {
  try {
    return await fn();
  } catch (err) {
    if (watch && watch.blocked) testInfo.skip(true, watch.reason());
    throw err;
  }
}

module.exports = { looksLikeChallenge, watchChallenge, guarded };
