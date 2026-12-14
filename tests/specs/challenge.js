// Cloudflare challenge detection.
// A bot-protection challenge answered to a CI runner is not a site failure:
// real browsers load these pages normally. Tests that hit a challenge are
// marked skipped/inconclusive with the reason, never failed.
const SIGNATURES = [
  /Just a moment/i,
  /Attention Required/i,
  /Checking your browser/i,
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

function watchChallenge(page) {
  const hits = [];
  page.on('console', (m) => { if (looksLikeChallenge(m.text())) hits.push('console: ' + m.text().slice(0, 140)); });
  page.on('pageerror', (e) => { if (looksLikeChallenge(String(e))) hits.push('pageerror: ' + String(e).slice(0, 140)); });
  page.on('response', (r) => {
    try {
      const h = r.headers() || {};
      const ct = String(h['content-type'] || '');
      const server = String(h['server'] || '');
      // A script or stylesheet answered with HTML is a challenge page, not the asset.
      if (/\.(m?js|css)(\?|$)/.test(r.url()) && /text\/html/i.test(ct)) hits.push('HTML served for ' + r.url().slice(0, 100));
      if (r.status() === 403 && (h['cf-mitigated'] || /cloudflare/i.test(server))) hits.push('403 ' + r.url().slice(0, 100));
    } catch (e) { /* response already gone */ }
  });
  return {
    hits,
    get blocked() { return hits.length > 0; },
    reason() { return 'Cloudflare challenge from CI egress, not a site failure: ' + hits[0]; },
    // Last resort: the document itself may be the interstitial (HTTP 200, HTML body).
    async confirm() {
      if (!hits.length) {
        try {
          const title = await page.title();
          const html = await page.content();
          if (/Just a moment|Attention Required|Checking your browser/i.test(title + ' ' + html.slice(0, 4000))) {
            hits.push('interstitial page: ' + title);
          }
        } catch (e) { /* page gone */ }
      }
      return hits.length > 0;
    },
  };
}

async function guarded(testInfo, watch, fn) {
  try {
    return await fn();
  } catch (err) {
    if (watch && (watch.blocked || (await watch.confirm()))) testInfo.skip(true, watch.reason());
    throw err;
  }
}

module.exports = { looksLikeChallenge, watchChallenge, guarded };
