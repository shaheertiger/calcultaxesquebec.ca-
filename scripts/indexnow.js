#!/usr/bin/env node
/* Submit site URLs to IndexNow (Bing, Yandex, Seznam, Naver…).
 *
 * Usage:
 *   node scripts/indexnow.js                     # submit every URL in sitemap.xml
 *   node scripts/indexnow.js /calcul-taxe-inverse-quebec/  # submit specific path(s)/URL(s)
 *   node scripts/indexnow.js --since <sha>       # pages changed since <sha> + URLs removed since <sha>
 *   node scripts/indexnow.js --urls-file <file>  # one-off list of paths/URLs (e.g. removed URLs)
 *   add --dry-run to list the URLs without submitting
 *
 * Removed URLs (Dec 3, 2026, Bing Webmaster: "Notify IndexNow of dead links"): a deleted page or a new
 * redirect is never in sitemap.xml, so Bing keeps recrawling it until told. --since adds every
 * <page>/index.html deleted since <sha> and every new redirect source in vercel.json, once production
 * answers 301/308/404/410 for it (never a live 200 page). The one-time backlog is
 * docs/indexnow-removed-2026-12-03.txt.
 *
 * URLs are read from sitemap.xml (run `node build.js` first) so the list never
 * drifts out of sync. The key file 74d5a7f9a4cb4affadf38a391aa7dcff.txt must be
 * reachable at the site root (https://www.calcultaxesquebec.ca/<key>.txt) for
 * IndexNow to verify ownership. Re-run after each deploy to ping Bing instantly.
 */
"use strict";
const https = require("https");
const fs = require("fs");
const path = require("path");

const HOST = "www.calcultaxesquebec.ca"; // must match the sitemap URLs (canonical www host)
const KEY = "74d5a7f9a4cb4affadf38a391aa7dcff";
const SITE = "https://" + HOST;

// Derive the URL list straight from sitemap.xml so it never drifts out of sync
// as pages are added/removed. Accepts explicit URLs as CLI args to submit a subset.
function urlsFromSitemap() {
  const xml = fs.readFileSync(path.join(__dirname, "..", "sitemap.xml"), "utf8");
  return [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
}

const argv = process.argv.slice(2);
const dryRun = argv.includes("--dry-run");
const opt = (name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : null);
const since = opt("--since");
const urlsFile = opt("--urls-file");
const toUrl = (u) => (u.startsWith("http") ? u : SITE + (u.startsWith("/") ? u : "/" + u));
const cliUrls = argv.filter((a, i) => !a.startsWith("--") && !["--since", "--urls-file"].includes(argv[i - 1]));
let urlList = cliUrls.length || since || urlsFile
  ? cliUrls.map(toUrl)
  : [...urlsFromSitemap(), `${SITE}/sitemap.xml`];

// Removed URLs: only submitted while production redirects them or answers 404/410.
const removed = new Set();
if (urlsFile) {
  for (const l of fs.readFileSync(urlsFile, "utf8").split("\n")) {
    const p = l.trim().replace(/^https?:\/\/[^/]+/, "");
    if (p.startsWith("/")) removed.add(p);
  }
}
if (since) {
  const { execFileSync } = require("child_process");
  const git = (...a) => execFileSync("git", a, { encoding: "utf8", maxBuffer: 64 << 20 });
  for (const l of git("diff", "--name-status", since, "HEAD").split("\n")) {
    const [st, f] = l.split("\t");
    const m = f && f.match(/^(?:(.+)\/)?index\.html$/);
    if (!m) continue;
    const p = m[1] ? `/${m[1]}/` : "/";
    if (st === "D") removed.add(p);
    else urlList.push(SITE + p);
  }
  for (const l of git("diff", since, "HEAD", "--", "vercel.json").split("\n")) {
    const m = l.startsWith("+") && !l.startsWith("+++") && l.match(/"source"\s*:\s*"(\/[^"]*)"/);
    if (m && !/[:*()[\]\\$^|?{}]/.test(m[1])) removed.add(m[1]);
  }
}

let payload;

// Submit to Bing directly plus the shared IndexNow hub (which also notifies
// Yandex, Seznam, Naver…). Submitting one endpoint normally fans out to all,
// but Bing is pinged explicitly as requested.
const ENDPOINTS = [
  { host: "www.bing.com", path: "/indexnow", label: "Bing" },
  { host: "api.indexnow.org", path: "/indexnow", label: "IndexNow hub" }
];

function submit(ep) {
  return new Promise((resolve) => {
    const req = https.request(
      {
        host: ep.host,
        path: ep.path,
        method: "POST",
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Content-Length": Buffer.byteLength(payload)
        }
      },
      (res) => {
        let body = "";
        res.on("data", (c) => (body += c));
        res.on("end", () => {
          const ok = res.statusCode >= 200 && res.statusCode < 300;
          console.log(`${ep.label} (${ep.host}) → HTTP ${res.statusCode}${body ? " " + body.trim() : ""}`);
          // 200 / 202 = accepted. 422 = key/URL mismatch. 403 = key not verified.
          resolve(ok);
        });
      }
    );
    req.on("error", (e) => {
      console.error(`${ep.label} request failed:`, e.message);
      resolve(false);
    });
    req.write(payload);
    req.end();
  });
}

(async () => {
  for (const p of removed) {
    const r = await fetch(SITE + p, { redirect: "manual" }).catch(() => ({ status: 0 }));
    if ([301, 302, 307, 308, 404, 410].includes(r.status)) urlList.push(SITE + p);
    else console.log(`Skipped removed ${p}: production answers ${r.status}`);
  }
  urlList = [...new Set(urlList)].slice(0, 10000);
  if (!urlList.length) { console.log("Nothing to submit."); process.exit(0); }
  if (dryRun) { urlList.forEach((u) => console.log("  " + u)); console.log(`${urlList.length} URLs (dry run)`); process.exit(0); }
  payload = JSON.stringify({ host: HOST, key: KEY, keyLocation: `${SITE}/${KEY}.txt`, urlList });
  console.log(`Submitting ${urlList.length} URLs for ${HOST}…`);
  const results = await Promise.all(ENDPOINTS.map(submit));
  process.exit(results.some(Boolean) ? 0 : 1);
})();
