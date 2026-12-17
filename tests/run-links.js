// Link check per site (linkinator). Read-only GET/HEAD checks only.
const { LinkChecker } = require('linkinator');
const sites = require('./sites');
const fs = require('fs');

// Links we already know are broken and are waiting on a decision. They are
// still reported on every run, and the run still fails while they are broken:
// this only stops an explained break from reading like fresh breakage.
// Remove an entry the day the link works again or the page is dropped.
const KNOWN = {
  'https://impact-connect.in/account': 'member hub page never built; decision pending (17 Dec 2026)',
};

function knownReason(url) {
  if (KNOWN[url]) return KNOWN[url];
  for (const k of Object.keys(KNOWN)) if (url.startsWith(k)) return KNOWN[k];
  return '';
}

(async () => {
  const only = (process.env.SITES || Object.keys(sites).join(',')).split(',');
  fs.mkdirSync('results/links', { recursive: true });
  let brokenTotal = 0;
  let unknownTotal = 0;
  const knownSeen = [];
  for (const key of only) {
    const site = sites[key];
    if (!site) continue;
    const checker = new LinkChecker();
    const result = await checker.check({
      path: site.base + '/',
      recurse: false,
      timeout: 15000,
      retry: true,
      // data.gov.in returned 503/connection failures from CI and a cloud browser.
      // Availability from India is UNVERIFIED. Skipped links are not evidence that those links work.
      linksToSkip: [/^mailto:/, /^tel:/, /upptime/i, /github\.com\/silasantosh/i, /\/cdn-cgi\//, /data\.gov\.in/i],
    });
    const broken = result.links.filter((l) => l.state === 'BROKEN' && l.status !== 429);
    const limited = result.links.filter((l) => l.state === 'BROKEN' && l.status === 429);
    if (limited.length) console.log(`  rate-limited (protection, not counted): ${limited.length}`);
    brokenTotal += broken.length;
    fs.writeFileSync(`results/links/${key}.json`, JSON.stringify(result.links, null, 1));
    console.log(`[${key}] links: ${result.links.length}, broken: ${broken.length}`);
    for (const l of broken) {
      const why = knownReason(l.url);
      if (why) {
        knownSeen.push({ site: key, url: l.url, status: l.status, reason: why });
        console.log(`  KNOWN ${l.status} ${l.url} - ${why}`);
        console.log(`::warning title=Known broken link (${key})::${l.url} - ${why}`);
      } else {
        unknownTotal += 1;
        console.log(`  BROKEN ${l.status} ${l.url}`);
        console.log(`::error title=New broken link (${key})::${l.status} ${l.url}`);
      }
    }
  }
  fs.writeFileSync('results/links/known.txt', knownSeen.map((k) => `${k.site}\t${k.status}\t${k.url}\t${k.reason}`).join('\n') + (knownSeen.length ? '\n' : ''));
  console.log(`SUMMARY broken=${brokenTotal} new=${unknownTotal} known=${knownSeen.length}`);
  if (knownSeen.length) console.log(`KNOWN-BROKEN: ${knownSeen.map((k) => k.url + ' (' + k.reason + ')').join('; ')}`);
  process.exit(brokenTotal ? 1 : 0);
})();
