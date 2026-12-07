#!/usr/bin/env node
/* Post-build checks (Nov 28 2026 fix). Run by build.js after writing the site; any failure exits 1.
 * Also runnable alone: node scripts/checks.js */
"use strict";
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const SITE = "https://www.calcultaxesquebec.ca";
const HOME_TITLE = "Calcul Taxes Québec 2026 : TPS 5 % + TVQ 9,975 % = 14,975 %"; // must stay byte-for-byte
const MERGED = ["/calculateur-de-taxes-quebec/", "/tps-tvq-en-ligne/"];
const REVERSE_FR = "/calcul-taxe-inverse-quebec/";
const REVERSE_EN = "/reverse-tax-calculator-quebec/";
const ANCHOR_FR = "Calcul taxes inversé Québec : montant avant taxes = total ÷ 1,14975";
const ANCHOR_EN = "Reverse tax calculator Quebec: remove GST + QST (÷ 1.14975)";

const read = (rel) => fs.readFileSync(path.join(ROOT, rel), "utf8");
const fileFor = (u) => (u === "/" ? "index.html" : u.slice(1) + "index.html");
const sitemap = read("sitemap.xml");
const pages = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
const paths = pages.map((u) => u.replace(SITE, ""));


/* Main content as words: from the H1 to the related-links block, tags stripped; calculator widgets (<!--tool-->) excluded. */
function mainText(h) {
  const start = h.indexOf("<h1"), endRel = h.indexOf('id="links-title"');
  const body = h.slice(start, endRel > 0 ? endRel : h.indexOf("</main>"));
  return body.replace(/<!--tool-->[\s\S]*?<!--\/tool-->/g, " ").replace(/<script[\s\S]*?<\/script>/g, " ").replace(/<[^>]+>/g, " ").replace(/&nbsp;|&#160;/g, " ").replace(/&[a-z]+;/g, " ");
}
/* First n words of the main content, with markup kept, so links in it can be checked. */
function firstWords(h, n) {
  const start = h.indexOf("<h1");
  let words = 0, i = start;
  while (i < h.length && words < n) {
    if (h[i] === "<") { i = h.indexOf(">", i) + 1; continue; }
    const m = /^[^<\s]+/.exec(h.slice(i, i + 200));
    if (m) { words++; i += m[0].length; } else i++;
  }
  return h.slice(start, i);
}
/* Share of 5-word shingles two pages have in common, as % of the smaller page (pairs, worst first). */
function similarity(list) {
  const sh = (p) => { const w = mainText(read(fileFor(p))).toLowerCase().split(/\s+/).filter(Boolean); const s = new Set(); for (let i = 0; i + 5 <= w.length; i++) s.add(w.slice(i, i + 5).join(" ")); return s; };
  const S = Object.fromEntries(list.map((p) => [p, sh(p)]));
  const out = [];
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
    const a = S[list[i]], b = S[list[j]]; let n = 0; for (const x of a) if (b.has(x)) n++;
    out.push({ a: list[i], b: list[j], pct: (100 * n) / Math.min(a.size, b.size) });
  }
  return out.sort((x, y) => y.pct - x.pct);
}

let SIMS = [];
const results = [];
const check = (name, ok, detail = "") => results.push({ name, ok: !!ok, detail });

/* 1. reverse page: calculator + solved default example in the static HTML */
{
  const h = read(fileFor(REVERSE_FR));
  const card = h.slice(h.indexOf("data-calc"), h.indexOf('id="round-note"'));
  check("reverse page: calculator in static HTML", h.includes('data-calc data-default-mode="remove"'));
  check("reverse page: default 114,98 $ in the input", /data-input[^>]*value="114,98"/.test(h));
  check("reverse page: solved example (100,00 / 5,00 / 9,98) in static HTML",
    card.includes('data-out="big">100,00&nbsp;$') && card.includes('data-out="tps">5,00&nbsp;$') && card.includes('data-out="tvq">9,98&nbsp;$'));
  check("reverse page: calculator sits before the first H2 (above the fold)", h.indexOf("data-calc") < h.indexOf("<h2"));
  check("reverse page: rounding rule stated", h.includes("Arrondi au cent près"));
  check("reverse page: WebApplication + FAQPage + BreadcrumbList schema",
    ["\"WebApplication\"", "\"FAQPage\"", "\"BreadcrumbList\""].every((t) => h.includes(t)));
  check("reverse page: in-content link to the English twin", h.includes(`href="${REVERSE_EN}" hreflang="en-CA"`));
  const en = read(fileFor(REVERSE_EN));
  check("EN reverse page: in-content link to the French twin", en.includes(`href="${REVERSE_FR}" hreflang="fr-CA"`));
  for (const [file, me, other] of [[h, REVERSE_FR, REVERSE_EN], [en, REVERSE_EN, REVERSE_FR]]) {
    check(`hreflang fr-CA/en-CA pair on ${me}`,
      file.includes(`hreflang="fr-CA" href="${SITE}${REVERSE_FR}"`) && file.includes(`hreflang="en-CA" href="${SITE}${REVERSE_EN}"`), other);
  }
}

/* 2. merged pages: single 301 to the homepage, not in the sitemap, no internal links */
{
  const redirects = JSON.parse(read("vercel.json")).redirects;
  const sources = new Set(redirects.map((r) => r.source));
  for (const u of MERGED) {
    for (const src of [u, u.slice(0, -1)]) {
      const r = redirects.find((x) => x.source === src);
      check(`${src} -> 301 to /`, r && r.statusCode === 301 && r.destination === "/" && !r.permanent);
    }
    check(`${u} not in sitemap`, !paths.includes(u));
    check(`${u} has no page folder`, !fs.existsSync(path.join(ROOT, fileFor(u))));
  }
  check("no redirect chains (no destination is itself a redirect source)", redirects.every((r) => !sources.has(r.destination)));
}

/* 3. one host + links: every page */
{
  const badHost = [], badLink = [], missingAnchor = [], linksToMerged = [];
  for (const p of paths) {
    const h = read(fileFor(p));
    const lang = /<html lang="en/.test(h) ? "en" : "fr";
    // canonical, hreflang, og:url, JSON-LD and any absolute reference to the site must be https://www.
    for (const m of h.matchAll(/(?:https?:)?\/\/(?:www\.)?calcultaxesquebec\.ca[^"'\s<]*/g)) {
      if (!m[0].startsWith(SITE + "/")) badHost.push(`${p}: ${m[0]}`);
    }
    if (!h.includes(`<link rel="canonical" href="${SITE}${p}">`)) badHost.push(`${p}: canonical`);
    for (const m of h.matchAll(/href="([^"]*)"/g)) {
      const href = m[1];
      if (/^http:\/\//.test(href)) badLink.push(`${p}: ${href}`);
      if (href.startsWith("/") && !href.startsWith("//")) {
        const clean = href.split("#")[0];
        if (clean && !/\.[a-z0-9]+$/i.test(clean) && !clean.endsWith("/")) badLink.push(`${p}: ${href} (no trailing slash)`);
        if (MERGED.includes(clean) || MERGED.includes(clean + "/")) linksToMerged.push(`${p}: ${href}`);
      }
    }
    const related = h.slice(h.indexOf('id="links-title"'));
    if (h.includes('id="links-title"')) {
      if (lang === "fr" && p !== REVERSE_FR && !related.includes(`href="${REVERSE_FR}">${ANCHOR_FR}`)) missingAnchor.push(p);
      if (lang === "en" && p !== REVERSE_EN && !related.includes(`href="${REVERSE_EN}">${ANCHOR_EN}`)) missingAnchor.push(p);
    } else missingAnchor.push(p + " (no related block)");
  }
  for (const m of sitemap.matchAll(/(?:href|<loc>)="?([^"<]+)/g)) if (!m[1].startsWith(SITE + "/")) badHost.push(`sitemap: ${m[1]}`);
  check("every canonical / hreflang / sitemap / JSON-LD URL uses https://www.", !badHost.length, badHost.slice(0, 5).join(", "));
  check("no http:// links, internal links keep their trailing slash", !badLink.length, badLink.slice(0, 5).join(", "));
  check("no internal link to the two 301'd URLs", !linksToMerged.length, linksToMerged.slice(0, 5).join(", "));
  check("related block has the reverse-tax anchor on every FR / EN page", !missingAnchor.length, missingAnchor.join(", "));
}

/* 4. homepage */
{
  const h = read("index.html");
  const title = (h.match(/<title>([^<]*)<\/title>/) || [])[1];
  check("homepage title byte-for-byte unchanged", Buffer.from(title || "").equals(Buffer.from(HOME_TITLE)), title);
  check("homepage H1 unchanged", h.includes("<h1>Calcul Taxes Québec 2026</h1>"));
  check("homepage links in content to the reverse page with the query anchor",
    h.includes(`<a href="${REVERSE_FR}">calcul taxes inversé : montant avant taxes</a>`));
  const desc = (h.match(/name="description" content="([^"]*)"/) || [])[1] || "";
  check("homepage meta: 'calcul des taxes 2026', 140–155 chars", /calcul des taxes 2026/i.test(desc) && desc.length >= 140 && desc.length <= 155, `${desc.length} chars`);
}

/* 5. every page ≤ 2 clicks from the homepage */
{
  const depth = { "/": 0 }, queue = ["/"];
  while (queue.length) {
    const u = queue.shift();
    const h = read(fileFor(u));
    for (const m of h.matchAll(/href="(\/[^"#]*\/)"/g)) if (!(m[1] in depth) && paths.includes(m[1])) { depth[m[1]] = depth[u] + 1; queue.push(m[1]); }
  }
  const deep = paths.filter((p) => !(p in depth) || depth[p] > 2);
  check("every sitemap page ≤ 2 clicks from home", !deep.length, deep.join(", "));
}

/* 6. Dec 2 2026 fix: reverse page, taxes en sus, homepage H2s/FAQ, homepage anchors */
{
  const get = (h, re) => (h.match(re) || [])[1] || "";
  const inv = read(fileFor(REVERSE_FR));
  check("FR reverse title", get(inv, /<title>([^<]*)<\/title>/) === "Calcul taxes inversées 2026 : montant avant taxes (TPS + TVQ)");
  check("FR reverse H1", inv.includes("<h1>Calcul de taxes inversé (TPS + TVQ) 2026</h1>"));
  check("FR reverse first sentence = formula + worked example",
    /<p class="intro">Montant avant taxes = prix ÷ 1,14975&nbsp;: 114,98&nbsp;\$ ÷ 1,14975 = <b>100,00&nbsp;\$ avant taxes<\/b>/.test(inv));
  const sus = read("taxes-incluses-vs-taxes-en-sus/index.html");
  check("taxes en sus title", get(sus, /<title>([^<]*)<\/title>/) === "Taxes en sus : ça veut dire quoi ? (exemple calculé 2026)");
  check("taxes en sus first sentence = definition + 100 $ → 114,98 $",
    /<p class="intro">Taxes en sus veut dire que le prix affiché n'inclut pas la TPS ni la TVQ[^<]*<b>114,98&nbsp;\$<\/b>/.test(sus));
  for (const q of ["Taxe en sus veut dire quoi", "Montant avec taxes", "Taxes incluses ou en sus"])
    check(`taxes en sus FAQ: ${q}`, sus.includes(`<summary>${q}`));
  const home = read("index.html");
  for (const t of ["Calcul des taxes 2026 (TPS 5&nbsp;% + TVQ 9,975&nbsp;%)</h2>", "Calculateur de taxes : comment ça marche</h2>",
    "<summary>Comment faire le calcul des taxes&nbsp;?</summary>", "<summary>Calcul taxes 2026&nbsp;: quel taux&nbsp;?</summary>"])
    check(`homepage has: ${t.replace(/<[^>]+>/g, "")}`, home.includes(t));
  const anchored = paths.filter((p) => p !== "/" && /<a href="\/">(calcul des taxes 2026|calculateur de taxes)<\/a>/.test(read(fileFor(p))));
  check("5–10 pages link to / with 'calcul des taxes 2026' or 'calculateur de taxes'", anchored.length >= 5 && anchored.length <= 10, anchored.length + ": " + anchored.join(", "));
  const frToEnReverse = paths.filter((p) => !/<html lang="en/.test(read(fileFor(p))) &&
    [...read(fileFor(p)).matchAll(/<a href="\/reverse-tax-calculator-quebec\/"([^>]*)>/g)].some((m) => !m[1].includes('hreflang="en-CA"')));
  check("no French page uses the EN reverse page as its reverse-calculator link", !frToEnReverse.length, frToEnReverse.join(", "));
}

/* 7. reverse-tax unit test (5 cases, build math + calculator.js) */
for (const r of require("./reverse-tax.test.js")) check("reverse-tax " + r.line, r.ok);
for (const r of require("./holidays.test.js")) check("holidays " + r.line, r.ok);


/* 7. Dec 2 2026 (Batch 1): English sales-tax page is the EN hub */
{
  const SALES_EN = "/quebec-tax-calculator/";
  const anchor = `href="${SALES_EN}">Quebec sales tax calculator</a>`;
  const missing = [];
  for (const p of paths) {
    const h = read(fileFor(p));
    if (/<html lang="en/.test(h) && p !== SALES_EN && !h.includes(anchor)) missing.push(p);
  }
  check("every EN page links to /quebec-tax-calculator/ with the anchor 'Quebec sales tax calculator'", !missing.length, missing.join(", "));
  const h = read(fileFor(SALES_EN));
  check("EN sales page: title", (h.match(/<title>([^<]*)/) || [])[1] === "Quebec Sales Tax Calculator 2026 (GST 5% + QST 9.975%)");
  check("EN sales page: calculator before the first H2", h.indexOf("data-calc") > 0 && h.indexOf("data-calc") < h.indexOf("<h2"));
  check("EN sales page: first sentence", h.includes('<p class="intro">Quebec sales tax is 14.975%: 5% GST plus 9.975% QST, so $100 becomes $114.98.'));
  check("EN sales page: hreflang pair with the French homepage",
    h.includes(`hreflang="fr-CA" href="${SITE}/"`) && h.includes(`hreflang="en-CA" href="${SITE}${SALES_EN}"`));
  const early = [];
  for (const p of ["/what-is-the-tax-in-quebec/", "/montreal-sales-tax/", "/quebec-hst-pst/", "/plus-tax-quebec/"]) {
    if (!firstWords(read(fileFor(p)), 200).includes(`href="${SALES_EN}"`)) early.push(p);
  }
  check("4 EN guides link to the sales-tax page in their first 200 words", !early.length, early.join(", "));
}

/* 8. salary cluster: hub links every child, children link back early, no two pages share > 20 % of body text */
{
  const HUB = "/salaire-quebec/";
  const kids = paths.filter((p) => /^\/salaire-.+-quebec\/$/.test(p) && p !== "/salaire-moyen-quebec/");
  if (paths.includes(HUB)) {
    const hub = read(fileFor(HUB));
    const notLinked = kids.filter((k) => !hub.includes(`href="${k}"`));
    check("salary hub links every salary page", kids.length >= 5 && !notLinked.length, notLinked.join(", ") || `${kids.length} pages`);
    const late = kids.filter((k) => !firstWords(read(fileFor(k)), 200).includes(`href="${HUB}"`));
    check("salary pages link back to the hub in their first 200 words", !late.length, late.join(", "));
    const sims = similarity([...kids, "/salaire-moyen-quebec/"].filter((p) => paths.includes(p)));
    SIMS = sims;
    const worst = sims[0] || { a: "", b: "", pct: 0 };
    check(`salary pages share ≤ 20% of body text (max ${worst.pct.toFixed(1)}%: ${worst.a} vs ${worst.b})`, worst.pct <= 20);
  }
}

module.exports = results;
results.similarity = SIMS;
if (require.main === module || process.env.CHECKS_FROM_BUILD) {
  for (const r of results) console.log(`${r.ok ? "ok  " : "FAIL"}  ${r.name}${!r.ok && r.detail ? "  -> " + r.detail : ""}`);
  const failed = results.filter((r) => !r.ok).length;
  if (SIMS.length) { console.log("salary similarity (5-word shingles, % of the smaller page), worst 5:"); for (const x of SIMS.slice(0, 5)) console.log(`      ${x.pct.toFixed(1)}%  ${x.a} vs ${x.b}`); }
  console.log(`${results.length - failed}/${results.length} checks passed`);
  if (failed) process.exitCode = 1;
}
