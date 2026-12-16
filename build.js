#!/usr/bin/env node
/* Static site generator for calcultaxesquebec.ca
 * Outputs plain HTML (no runtime framework). Run: node build.js
 */
"use strict";
const fs = require("fs");
const path = require("path");

/* Vercel's primary domain is www (the apex 308s to it), so every canonical, hreflang and sitemap URL
 * must use www. Pointing canonicals at the apex sent Google to a redirect on every page (Nov 2026 fix). */
const SITE = "https://www.calcultaxesquebec.ca";
const UPDATED_YEAR = "2026";
const BUILD_DATE = "2026-11-17"; // default lastmod; set `modified` on a page (or `dateModified` on a post) when only it changes
const DATE_PUBLISHED = "2026-01-01";
/* Dec 2 2026 (Batch 1): pages whose content changed get this lastmod; nothing else moves (see docs/batch1-2026-12-02.md). */
const DEC2 = "2026-12-02";
const TOUCHED_DEC2 = new Set([
  "/", "/calcul-taxe-inverse-quebec/", "/quebec-tax-calculator/", "/taxes-incluses-vs-taxes-en-sus/",
  "/calcul-salaire-net-quebec/", "/calcul-tps-quebec/", "/calcul-tvq-quebec/", "/comment-calculer-tps-tvq-quebec/",
  "/taxe-quebec-2026/", "/tps-tvq-travailleur-autonome/", "/calcul-rabais-taxes-quebec/",
  "/what-is-the-tax-in-quebec/", "/montreal-sales-tax/", "/quebec-hst-pst/", "/plus-tax-quebec/",
  "/tranches-imposition-quebec/", "/quebec-tax-brackets/", "/taxes-achats-en-ligne-quebec/",
  "/quebec-income-tax-calculator/", "/quebec-welcome-tax-calculator/", "/quebec-paycheck-calculator/", "/quebec-tax-rate/",
  "/tps-tvq-calculator/", "/gst-calculator/", "/hst-calculator/", "/gst-pst-calculator/"
]);

/* Bing Webmaster Tools site verification (content of the msvalidate.01 meta).
 * Paste the code from Bing Webmaster Tools > Settings > Verify ownership.
 * Leave empty to omit the tag (Bing also auto-verifies via the IndexNow key file). */
const BING_VERIFICATION = "";

/* Google AdSense publisher ID (site verification meta + auto ads script + /ads.txt). */
const ADSENSE_CLIENT = "ca-pub-2128579868272786";

/* IndexNow key — the key file lives at /<key>.txt (Bing/IndexNow instant indexing). */
const INDEXNOW_KEY = "74d5a7f9a4cb4affadf38a391aa7dcff";

/* ----------------------------- shared partials ---------------------------- */

const LOGO_SVG =
  '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path fill="#fff" d="M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z"/></svg>';

const NAV = {
  fr: [
    { href: "/", label: "Accueil" },
    { href: "/calcul-taxe-inverse-quebec/", label: "Taxes inversées" },
    { href: "/calcul-salaire-net-quebec/", label: "Salaire net" },
    { href: "/calcul-taxe-de-bienvenue-quebec/", label: "Taxe de bienvenue" },
    { href: "/taux-tps-tvq-quebec/", label: "Taux TPS TVQ" },
    { href: "/salaire-quebec/", label: "Salaires" },
    { href: "/dates-versement-2026-quebec/", label: "Dates de versement" },
    { href: "/jours-feries-quebec-2026/", label: "Jours fériés" },
    { href: "/blog/", label: "Blogue" },
    { href: "/quebec-tax-calculator/", label: "English" }
  ],
  en: [
    { href: "/quebec-tax-calculator/", label: "Sales tax" },
    { href: "/reverse-tax-calculator-quebec/", label: "Reverse tax" },
    { href: "/quebec-income-tax-calculator/", label: "Income tax" },
    { href: "/quebec-welcome-tax-calculator/", label: "Welcome tax" },
    { href: "/quebec-payment-dates-2026/", label: "Payment dates" },
    { href: "/quebec-statutory-holidays-2026/", label: "Holidays" },
    { href: "/", label: "Français" }
  ]
};

function header(lang, currentPath) {
  const fr = lang !== "en";
  const homeHref = fr ? "/" : "/quebec-tax-calculator/";
  const tagline = fr ? "Calculatrice TPS/TVQ rapide" : "Fast GST/QST calculator";
  // FR/EN toggle: FR -> "/", EN -> "/quebec-tax-calculator/"
  const frActive = lang !== "en";
  const skip = fr ? "Aller au contenu" : "Skip to content";
  return `<a class="skip-link" href="#contenu">${skip}</a>
<header class="site-header">
  <div class="wrap">
    <a class="brand" href="${homeHref}" aria-label="Calcul Taxes Québec">
      <span class="logo">${LOGO_SVG}</span>
      <span>
        <span class="name">Calcul Taxes Québec</span>
        <span class="tagline">${tagline}</span>
      </span>
    </a>
    <nav class="lang-toggle" aria-label="${fr ? "Langue" : "Language"}">
      <a href="/"${frActive ? ' aria-current="true"' : ""} hreflang="fr" lang="fr">FR</a>
      <a href="/quebec-tax-calculator/"${!frActive ? ' aria-current="true"' : ""} hreflang="en" lang="en">EN</a>
    </nav>
  </div>
</header>`;
}

function footer(lang) {
  const fr = lang !== "en";
  const items = NAV[fr ? "fr" : "en"]
    .map((n) => `<a href="${n.href}">${n.label}</a>`)
    .join("\n        ");
  const legal = fr
    ? `Calcul Taxes Québec — calculatrice TPS/TVQ informative. Les résultats sont arrondis au cent près et fournis à titre indicatif. Dernière mise à jour&nbsp;: ${UPDATED_YEAR}.`
    : `Calcul Taxes Québec — informational GST/QST calculator. Results are rounded to the nearest cent and provided for guidance only. Last updated: ${UPDATED_YEAR}.`;
  return `<footer class="site-footer">
  <div class="wrap">
    <nav aria-label="${fr ? "Liens du site" : "Site links"}">
        ${items}
    </nav>
    <p class="legal">${legal}</p>
  </div>
</footer>`;
}

function calcCard(lang, mode, opts = {}) {
  const fr = lang !== "en";
  const m = mode === "remove" ? "remove" : "add";
  /* opts.prefill: a tax-included total solved in the static HTML (remove mode only); calculator.js
   * recomputes the same numbers from the input value on load, then live as the user types. */
  const pre = m === "remove" && opts.prefill != null ? removeTax(opts.prefill) : null;
  const L = fr
    ? {
        modeGroup: "Mode de calcul",
        add: "Ajouter les taxes",
        remove: "Retirer les taxes",
        inLabel: m === "remove" ? "Montant avec taxes incluses" : "Montant avant taxes",
        quick: "Montants rapides",
        row1: m === "remove" ? "Total avec taxes incluses" : "Sous-total",
        big: m === "remove" ? "Montant avant taxes" : "Total avec taxes",
        copy: "Copier le résultat",
        clear: "Effacer",
        note: "Les montants sont arrondis au cent près.",
        placeholder: "0,00"
      }
    : {
        modeGroup: "Calculation mode",
        add: "Add tax",
        remove: "Remove tax",
        inLabel: m === "remove" ? "Total with tax included" : "Amount before tax",
        quick: "Quick amounts",
        row1: m === "remove" ? "Total with tax" : "Subtotal",
        big: m === "remove" ? "Amount before tax" : "Total with tax",
        copy: "Copy result",
        clear: "Clear",
        note: "Amounts are rounded to the nearest cent.",
        placeholder: "0.00"
      };
  const cur = "$";
  const amounts = [5, 10, 20, 50, 100, 250, 500, 1000];
  const chipFmt = (n) =>
    fr
      ? `${n.toLocaleString("fr-CA")} $`.replace(/ /g, " ")
      : `$${n.toLocaleString("en-CA")}`;
  const chips = amounts
    .map((n) => `<button type="button" data-chip="${n}">${chipFmt(n)}</button>`)
    .join("\n        ");
  if (opts.note) L.note = opts.note;
  const inputValue = pre ? ` value="${fr ? String(opts.prefill.toFixed(2)).replace(".", ",") : opts.prefill.toFixed(2)}"` : "";
  return `<div class="card calc"${opts.id ? ` id="${opts.id}"` : ""} data-calc data-default-mode="${m}">
    <div class="mode-switch" role="group" aria-label="${L.modeGroup}">
      <button type="button" data-mode="add" aria-pressed="${m === "add"}">${L.add}</button>
      <button type="button" data-mode="remove" aria-pressed="${m === "remove"}">${L.remove}</button>
    </div>
    <div class="field">
      <label for="amount" data-label="input">${L.inLabel}</label>
      <div class="input-money">
        <input id="amount" data-input type="text" inputmode="decimal" autocomplete="off"
               enterkeyhint="done" placeholder="${L.placeholder}"${inputValue} aria-describedby="round-note">
        <span class="cur" aria-hidden="true">${cur}</span>
      </div>
      <div class="chips" role="group" aria-label="${L.quick}">
        ${chips}
      </div>
    </div>
    <div class="result" aria-live="polite">
      <div class="breakdown">
        <div class="row"><span class="k" data-label="row1">${L.row1}</span><span class="v" data-out="row1">${pre ? money(pre.total, lang) : fmtZero(lang)}</span></div>
        <div class="row"><span class="k">TPS&nbsp;5&nbsp;%${fr ? "" : " · GST"}</span><span class="v" data-out="tps">${pre ? money(pre.g, lang) : fmtZero(lang)}</span></div>
        <div class="row"><span class="k">TVQ&nbsp;9,975&nbsp;%${fr ? "" : " · QST"}</span><span class="v" data-out="tvq">${pre ? money(pre.q, lang) : fmtZero(lang)}</span></div>
      </div>
      <div class="total-box">
        <span class="lbl" data-label="big">${L.big}</span>
        <span class="amt" data-out="big">${pre ? money(pre.base, lang) : fmtZero(lang)}</span>
      </div>
      <div class="actions">
        <button type="button" class="btn-copy" data-copy>${L.copy}</button>
        <button type="button" class="btn-clear" data-clear>${L.clear}</button>
      </div>
      <p class="note" id="round-note">${L.note}</p>
    </div>
  </div>`;
}

function fmtZero(lang) {
  return lang === "en" ? "$0.00" : "0,00&nbsp;$";
}

function salaryCard(lang, opts = {}) {
  const fr = lang !== "en";
  const freq = opts.freq || "year";
  const sel = (v) => (v === freq ? " selected" : "");
  const z = fmtZero(lang);
  /* opts.prefill: annual gross solved in the static HTML (salary.js recomputes the same on load). */
  const P = opts.prefill ? require("./assets/js/salary.js").computeNet(opts.prefill) : null;
  const o = (k) => (P ? (k === "gross" ? money(r2(P[k]), lang) : "−" + money(r2(P[k]), lang)) : z);
  const L = fr
    ? {
        label: "Salaire brut", placeholder: "0,00", per: "Période de paie",
        year: "Par année", month: "Par mois", biweek: "Aux 2 semaines", week: "Par semaine", hour: "Par heure",
        hours: "Heures / semaine", net: "Salaire net", gross: "Salaire brut", fed: "Impôt fédéral",
        qc: "Impôt du Québec", qpp: "RRQ (Régime de rentes)", ei: "Assurance-emploi", qpip: "RQAP",
        ded: "Retenues totales", rate: "Taux d'imposition effectif", copy: "Copier le résultat", clear: "Effacer",
        note: "Estimation pour un particulier salarié au Québec (crédits de base, taux 2026). À titre indicatif."
      }
    : {
        label: "Gross pay", placeholder: "0.00", per: "Pay period",
        year: "Per year", month: "Per month", biweek: "Every 2 weeks", week: "Per week", hour: "Per hour",
        hours: "Hours / week", net: "Net pay", gross: "Gross pay", fed: "Federal tax",
        qc: "Quebec tax", qpp: "QPP (pension plan)", ei: "Employment Insurance", qpip: "QPIP",
        ded: "Total deductions", rate: "Effective tax rate", copy: "Copy result", clear: "Clear",
        note: "Estimate for a single salaried Quebec resident (basic credits, 2026 rates). For guidance only."
      };
  return `<!--tool--><div class="card calc salary" data-salary${opts.main === "biweek" ? ' data-sal-main="biweek"' : ""}>
    <div class="field">
      <label for="salary">${L.label}</label>
      <div class="input-money">
        <input id="salary" data-sal-input type="text" inputmode="decimal" autocomplete="off"
               enterkeyhint="done" placeholder="${L.placeholder}"${P ? ` value="${opts.prefill}"` : ""}>
        <span class="cur" aria-hidden="true">$</span>
      </div>
      <div class="freq">
        <select data-sal-freq aria-label="${L.per}">
          <option value="year"${sel("year")}>${L.year}</option>
          <option value="month"${sel("month")}>${L.month}</option>
          <option value="biweek"${sel("biweek")}>${L.biweek}</option>
          <option value="week"${sel("week")}>${L.week}</option>
          <option value="hour"${sel("hour")}>${L.hour}</option>
        </select>
        <label class="hours" data-sal-hourswrap hidden>${L.hours}
          <input data-sal-hours type="text" inputmode="decimal" autocomplete="off" value="40">
        </label>
      </div>
    </div>
    <div class="result" aria-live="polite">
      <div class="total-box">
        <span class="lbl">${opts.main === "biweek" ? (fr ? "Paie nette aux 2 semaines" : "Net pay every 2 weeks") : L.net}</span>
        <span class="amt" data-sal-out="net">${P ? money(r2(P.net), lang) : z}</span>
        <span class="sub" data-sal-out="netperiod"></span>
      </div>
      <div class="breakdown">
        <div class="row"><span class="k">${L.gross}</span><span class="v" data-sal-out="gross">${o("gross")}</span></div>
        <div class="row"><span class="k">${L.fed}</span><span class="v" data-sal-out="fed">${o("fed")}</span></div>
        <div class="row"><span class="k">${L.qc}</span><span class="v" data-sal-out="qc">${o("qc")}</span></div>
        <div class="row"><span class="k">${L.qpp}</span><span class="v" data-sal-out="qpp">${o("qpp")}</span></div>
        <div class="row"><span class="k">${L.ei}</span><span class="v" data-sal-out="ei">${o("ei")}</span></div>
        <div class="row"><span class="k">${L.qpip}</span><span class="v" data-sal-out="qpip">${o("qpip")}</span></div>
        <div class="row total"><span class="k">${L.ded}</span><span class="v" data-sal-out="deductions">${o("deductions")}</span></div>
      </div>
      <div class="rate-row"><span>${L.rate}</span><b data-sal-out="rate">0&nbsp;%</b></div>
      <div class="actions">
        <button type="button" class="btn-copy" data-sal-copy>${L.copy}</button>
        <button type="button" class="btn-clear" data-sal-clear>${L.clear}</button>
      </div>
      <p class="note">${L.note}</p>
    </div>
  </div><!--/tool-->`;
}

function breadcrumbs(lang, items) {
  // items: [{name, href}] ; last has no link rendered as current
  const lis = items
    .map((it, i) => {
      const last = i === items.length - 1;
      return `<li>${last ? `<span aria-current="page">${it.name}</span>` : `<a href="${it.href}">${it.name}</a>`}</li>`;
    })
    .join("");
  return `<nav class="crumbs" aria-label="${lang === "en" ? "Breadcrumb" : "Fil d'Ariane"}"><ol>${lis}</ol></nav>`;
}

function faqSection(lang, faqs) {
  if (!faqs || !faqs.length) return "";
  const title = lang === "en" ? "Frequently asked questions" : "Questions fréquentes";
  const blocks = faqs
    .map(
      (f) => `      <details>
        <summary>${f.q}</summary>
        <p>${f.a}</p>
      </details>`
    )
    .join("\n");
  return `  <section class="content faq" aria-labelledby="faq-title">
    <h2 id="faq-title">${title}</h2>
${blocks}
  </section>`;
}

function internalLinks(lang, currentPath) {
  const fr = lang !== "en";
  const all = (fr ? [
    { href: "/", label: "Calcul taxes Québec", sub: "Ajouter la TPS et la TVQ" },
    { href: "/calcul-taxe-inverse-quebec/", label: "Calcul taxes inversé Québec : montant avant taxes = total ÷ 1,14975", sub: "Retirer la TPS et la TVQ d'un prix taxes incluses" },
    { href: "/calcul-salaire-net-quebec/", label: "Calcul salaire net Québec", sub: "Salaire brut en net (impôts, RRQ…)" },
    { href: "/calcul-taxe-de-bienvenue-quebec/", label: "Calcul taxe de bienvenue", sub: "Droits de mutation 2026, Montréal et Québec" },
    { href: "/calcul-paie-net-quebec/", label: "Calcul paie net Québec", sub: "Paie nette aux 2 semaines ou par heure" },
    { href: "/calcul-impot-quebec/", label: "Calcul impôt Québec", sub: "Impôt fédéral et provincial 2026" },
    { href: "/tranches-imposition-quebec/", label: "Tranches d'imposition 2026", sub: "Taux marginal Québec + fédéral" },
    { href: "/taux-tps-tvq-quebec/", label: "Taux TPS TVQ Québec", sub: "TPS 5 %, TVQ 9,975 %" },
    { href: "/calcul-tps-quebec/", label: "Calcul TPS", sub: "TPS seule 5 %, incluse ou retirée" },
    { href: "/calcul-tvq-quebec/", label: "Calcul TVQ", sub: "TVQ seule 9,975 %" },
    { href: "/calcul-pourboire-quebec/", label: "Calcul pourboire", sub: "Pourboire avant taxes, par personne" },
    { href: "/taxes-achats-en-ligne-quebec/", label: "Taxes achats en ligne", sub: "Amazon, États-Unis, autres provinces" },
    { href: "/calcul-rabais-taxes-quebec/", label: "Calcul rabais et taxes", sub: "Rabais avant ou après taxes" },
    { href: "/calcul-taxes-canada/", label: "Calcul taxes Canada", sub: "TPS, TVH, TVP par province" },
    { href: "/calcul-taxes-ontario/", label: "Calcul taxes Ontario", sub: "TVH 13 %" },
    { href: "/methode-rapide-tps-tvq/", label: "Méthode rapide TPS TVQ", sub: "TPS et TVQ à remettre" },
    { href: "/salaire-quebec/", label: "Salaires au Québec 2026", sub: "Brut et net par métier" },
    { href: "/dates-versement-2026-quebec/", label: "Dates de versement 2026", sub: "RRQ, crédit TPS, allocations, PSV" },
    { href: "/jours-feries-quebec-2026/", label: "Jours fériés 2026", sub: "Liste + calcul de l'indemnité" },
    { href: "/quebec-tax-calculator/", label: "Quebec Tax Calculator", sub: "Version anglaise" }
  ] : [
    { href: "/quebec-tax-calculator/", label: "Quebec sales tax calculator", sub: "Add GST and QST, 2026" },
    { href: "/reverse-tax-calculator-quebec/", label: "Reverse tax calculator Quebec: remove GST + QST (÷ 1.14975)", sub: "Amount before tax from a tax-included price" },
    { href: "/quebec-income-tax-calculator/", label: "Quebec Income Tax Calculator", sub: "Salary after tax, 2026" },
    { href: "/quebec-paycheck-calculator/", label: "Quebec Paycheck Calculator", sub: "Take-home pay every 2 weeks" },
    { href: "/quebec-tax-brackets/", label: "Quebec Tax Brackets 2026", sub: "Combined marginal rates" },
    { href: "/what-is-the-tax-in-quebec/", label: "What is the tax in Quebec?", sub: "Plain-English guide" },
    { href: "/quebec-tax-rate/", label: "Quebec Tax Rate", sub: "14.975% and other provinces" },
    { href: "/montreal-sales-tax/", label: "Montreal Sales Tax", sub: "14.975% + 3.5% hotel tax" },
    { href: "/plus-tax-quebec/", label: "Plus Tax in Quebec", sub: "$39.99 plus tax = $45.98" },
    { href: "/quebec-hst-pst/", label: "Does Quebec Have HST or PST?", sub: "No: GST + QST" },
    { href: "/tps-tvq-calculator/", label: "TPS TVQ Calculator", sub: "French tax terms in English" },
    { href: "/canada-sales-tax-calculator/", label: "Canada Sales Tax Calculator", sub: "GST, HST, PST by province" },
    { href: "/ontario-sales-tax-calculator/", label: "Ontario Sales Tax Calculator", sub: "HST 13%" },
    { href: "/gst-calculator/", label: "GST Calculator", sub: "Add or remove 5% GST" },
    { href: "/hst-calculator/", label: "HST Calculator", sub: "13%, 14% and 15% HST" },
    { href: "/gst-pst-calculator/", label: "GST PST Calculator", sub: "BC, Saskatchewan, Manitoba" },
    { href: "/quebec-welcome-tax-calculator/", label: "Quebec Welcome Tax Calculator", sub: "Land transfer tax, 2026 brackets" },
    { href: "/quebec-payment-dates-2026/", label: "Quebec Payment Dates 2026", sub: "QPP pension, OAS, GST credit, CCB" },
    { href: "/quebec-statutory-holidays-2026/", label: "Quebec Statutory Holidays 2026", sub: "List + holiday pay calculator" },
    { href: "/", label: "Calcul taxes Québec", sub: "Version française" }
  ]).map((l) => ({ ...l, subFr: l.sub, subEn: l.sub }))
  .filter((l) => l.href !== currentPath);
  const title = fr ? "Autres calculatrices et ressources" : "Other calculators and resources";
  const links = all
    .map(
      (l) =>
        `      <a href="${l.href}">${l.label}<span>${fr ? l.subFr : l.subEn}</span></a>`
    )
    .join("\n");
  return `  <section class="content" aria-labelledby="links-title">
    <h2 id="links-title">${title}</h2>
    <div class="links-grid">
${links}
    </div>
  </section>`;
}

/* ------------------------------- schema (JSON-LD) ------------------------------- */

function jsonLd(obj) {
  return `<script type="application/ld+json">${JSON.stringify(obj)}</script>`;
}

function schemaFor(page) {
  const url = SITE + page.url;
  const graph = [];

  graph.push({
    "@type": "WebSite",
    "@id": SITE + "/#website",
    url: SITE + "/",
    name: "Calcul Taxes Québec",
    inLanguage: "fr-CA",
    publisher: { "@id": SITE + "/#org" }
  });

  graph.push({
    "@type": "Organization",
    "@id": SITE + "/#org",
    name: "Calcul Taxes Québec",
    url: SITE + "/",
    logo: { "@type": "ImageObject", url: SITE + "/icons/icon-512.png" }
  });

  graph.push({
    "@type": "WebApplication",
    "@id": url + "#app",
    name: page.title,
    url: url,
    applicationCategory: "FinanceApplication",
    operatingSystem: "All",
    browserRequirements: "Requires JavaScript.",
    inLanguage: page.lang === "en" ? "en-CA" : "fr-CA",
    description: page.desc,
    datePublished: DATE_PUBLISHED,
    dateModified: page.modified || BUILD_DATE,
    offers: { "@type": "Offer", price: "0", priceCurrency: "CAD" },
    featureList:
      page.featureList ||
      (page.lang === "en"
        ? ["Add GST and QST", "Remove tax (reverse)", "Quebec number formatting"]
        : ["Ajouter la TPS et la TVQ", "Retirer les taxes (inverse)", "Format québécois"])
  });

  // Breadcrumb
  graph.push({
    "@type": "BreadcrumbList",
    "@id": url + "#breadcrumb",
    itemListElement: page.crumbs.map((c, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: c.name,
      item: SITE + c.href
    }))
  });

  if (page.faqs && page.faqs.length) {
    graph.push({
      "@type": "FAQPage",
      "@id": url + "#faq",
      mainEntity: page.faqs.map((f) => ({
        "@type": "Question",
        name: stripTags(f.q),
        acceptedAnswer: { "@type": "Answer", text: stripTags(f.a) }
      }))
    });
  }

  return jsonLd({ "@context": "https://schema.org", "@graph": graph });
}

function stripTags(s) {
  return s.replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");
}

/* --------------------------------- layout --------------------------------- */

function layout(page) {
  const url = SITE + page.url;
  const lang = page.lang;
  const htmlLang = lang === "en" ? "en-CA" : "fr-CA";
  const ogLocale = lang === "en" ? "en_CA" : "fr_CA";

  // hreflang alternates between FR home and EN page; subpages reference themselves + x-default
  let alternates = "";
  if (page.pair) {
    const [fr, en] = page.pair;
    alternates =
      `\n  <link rel="alternate" hreflang="fr-CA" href="${SITE}${fr}">` +
      `\n  <link rel="alternate" hreflang="en-CA" href="${SITE}${en}">` +
      `\n  <link rel="alternate" hreflang="x-default" href="${SITE}${fr}">`;
  } else if (page.url === "/" || page.url === "/quebec-tax-calculator/") {
    alternates =
      `\n  <link rel="alternate" hreflang="fr-CA" href="${SITE}/">` +
      `\n  <link rel="alternate" hreflang="en-CA" href="${SITE}/quebec-tax-calculator/">` +
      `\n  <link rel="alternate" hreflang="x-default" href="${SITE}/">`;
  }

  return `<!DOCTYPE html>
<html lang="${htmlLang}" data-lang="${lang}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
  <title>${page.title}</title>
  <meta name="description" content="${page.desc}">
  <link rel="canonical" href="${url}">${alternates}
  <meta name="theme-color" content="#0A0A0A">
  <meta name="robots" content="index, follow, max-snippet:-1, max-image-preview:large, max-video-preview:-1">
  <meta name="format-detection" content="telephone=no">${BING_VERIFICATION ? `\n  <meta name="msvalidate.01" content="${BING_VERIFICATION}">` : ""}
  <meta name="google-adsense-account" content="${ADSENSE_CLIENT}">
  <script async src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADSENSE_CLIENT}" crossorigin="anonymous"></script>

  <meta property="og:type" content="website">
  <meta property="og:site_name" content="Calcul Taxes Québec">
  <meta property="og:locale" content="${ogLocale}">
  <meta property="og:title" content="${page.title}">
  <meta property="og:description" content="${page.desc}">
  <meta property="og:url" content="${url}">
  <meta property="og:image" content="${SITE}/icons/og-image.png">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${page.title}">
  <meta name="twitter:description" content="${page.desc}">
  <meta name="twitter:image" content="${SITE}/icons/og-image.png">

  <link rel="manifest" href="/manifest.webmanifest">
  <link rel="icon" href="/favicon.ico" sizes="48x48">
  <link rel="icon" href="/favicon.svg" type="image/svg+xml">
  <link rel="icon" href="/icons/favicon-96.png" sizes="96x96" type="image/png">
  <link rel="icon" href="/icons/icon-192.png" sizes="192x192" type="image/png">
  <link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">
  <meta name="apple-mobile-web-app-capable" content="yes">
  <meta name="apple-mobile-web-app-title" content="Taxes Québec">

  <link rel="preload" href="/assets/css/styles.css" as="style">
  <link rel="stylesheet" href="/assets/css/styles.css">
  ${page.schemaHtml || schemaFor(page)}
  <script>
    window.va = window.va || function () { (window.vaq = window.vaq || []).push(arguments); };
  </script>
  <script defer src="/_vercel/insights/script.js"></script>
</head>
<body>
${header(lang, page.url)}
<main class="wrap" id="contenu">
  ${breadcrumbs(lang, page.crumbs)}
  <div class="hero">
    <h1>${page.h1}</h1>
    ${page.intro ? `<p class="intro">${page.intro}</p>` : ""}
  </div>
  ${page.showCalc === false ? "" : calcCard(lang, page.mode, page.calcOpts)}
${page.body}
${page.hideLinks ? "" : internalLinks(lang, page.url)}
${faqSection(lang, page.faqs)}
</main>
${footer(lang)}
<script src="/assets/js/calculator.js" defer></script>${(page.extraJs || []).map((src) => `\n<script src="${src}" defer></script>`).join("")}
</body>
</html>
`;
}

/* ------------------------------ content blocks ----------------------------- */

const TRUST_FR = `  <div class="card info-card">
    <div class="rate-pills">
      <span class="pill">TPS <b>5&nbsp;%</b></span>
      <span class="pill">TVQ <b>9,975&nbsp;%</b></span>
      <span class="pill">Combiné <b>14,975&nbsp;%</b></span>
    </div>
    <p>Au Québec, la TPS est de 5&nbsp;% et la TVQ est de 9,975&nbsp;%. Le total combiné est généralement de 14,975&nbsp;% sur les produits et services taxables. La TVQ est calculée sur le prix de vente avant taxes, et non sur la TPS.</p>
    <span class="updated">Dernière mise à jour&nbsp;: ${UPDATED_YEAR}</span>
  </div>`;

const TRUST_EN = `  <div class="card info-card">
    <div class="rate-pills">
      <span class="pill">GST <b>5%</b></span>
      <span class="pill">QST <b>9.975%</b></span>
      <span class="pill">Combined <b>14.975%</b></span>
    </div>
    <p>In Quebec, the GST is 5% and the QST is 9.975%. The combined total is generally 14.975% on taxable goods and services. The QST is calculated on the selling price before taxes, not on the GST.</p>
    <span class="updated">Last updated: ${UPDATED_YEAR}</span>
  </div>`;

/* --------------------------------- FAQs ----------------------------------- */

const FAQ_HOME = [
  { q: "Quelle est la taxe au Québec?", a: "Au Québec, la TPS est de 5&nbsp;% et la TVQ est de 9,975&nbsp;%. Le total combiné est généralement de 14,975&nbsp;% sur les produits et services taxables." },
  { q: "Comment calculer les taxes au Québec?", a: "Multipliez le montant avant taxes par 5&nbsp;% pour la TPS, puis par 9,975&nbsp;% pour la TVQ. Additionnez ensuite le montant avant taxes, la TPS et la TVQ." },
  { q: "Comment retirer les taxes d'un prix au Québec?", a: "Divisez le prix avec taxes incluses par 1,14975 pour obtenir le montant approximatif avant taxes. La calculatrice affiche ensuite la TPS et la TVQ séparément." },
  { q: "Est-ce que la TVQ est calculée sur la TPS?", a: "Non. La TVQ est calculée sur le prix de vente avant taxes, et non sur le montant incluant la TPS." },
  { q: "Quel est le taux combiné TPS TVQ au Québec?", a: "Le taux combiné est de 14,975&nbsp;% pour la plupart des produits et services taxables au Québec." }
];

const FAQ_TPSTVQ = [
  { q: "Comment calculer la TPS et la TVQ?", a: "Multipliez le montant avant taxes par 5&nbsp;% pour la TPS, puis par 9,975&nbsp;% pour la TVQ. Le total avec taxes correspond au montant avant taxes plus la TPS plus la TVQ." },
  { q: "Est-ce que la TVQ est calculée sur la TPS?", a: "Non. La TVQ est calculée sur le prix de vente avant taxes, et non sur le montant incluant la TPS." },
  { q: "Quel est le taux combiné TPS TVQ au Québec?", a: "Le taux combiné est de 14,975&nbsp;% pour la plupart des produits et services taxables au Québec." },
  { q: "La calculatrice fonctionne-t-elle pour un montant avec taxes incluses?", a: "Oui. Choisissez «&nbsp;Retirer les taxes&nbsp;» pour partir d'un prix avec taxes incluses et obtenir le montant avant taxes, la TPS et la TVQ." }
];

const FAQ_TAUX = [
  { q: "Quels sont les taux de TPS et de TVQ au Québec?", a: "La TPS est de 5&nbsp;% et la TVQ est de 9,975&nbsp;%, pour un taux combiné de 14,975&nbsp;% sur la plupart des produits et services taxables." },
  { q: "Les taux TPS et TVQ changent-ils en 2026?", a: "Les taux courants demeurent 5&nbsp;% pour la TPS et 9,975&nbsp;% pour la TVQ. Cette page est mise à jour si les taux applicables changent." },
  { q: "Quel est le taux combiné TPS TVQ au Québec?", a: "Le taux combiné est de 14,975&nbsp;% pour la plupart des produits et services taxables au Québec." },
  { q: "Est-ce que la TVQ est calculée sur la TPS?", a: "Non. La TVQ est calculée sur le prix de vente avant taxes, et non sur le montant incluant la TPS." }
];

const FAQ_EN = [
  { q: "What is the sales tax in Quebec?", a: "In Quebec, the GST is 5% and the QST is 9.975%, for a combined rate of generally 14.975% on taxable goods and services." },
  { q: "How do I calculate GST and QST in Quebec?", a: "Multiply the amount before tax by 5% for the GST, then by 9.975% for the QST. Add the amount before tax, the GST and the QST together to get the total." },
  { q: "How do I remove tax from a price in Quebec?", a: "Divide the tax-included price by 1.14975 to get the approximate amount before tax. The calculator then shows the GST and QST separately." },
  { q: "Is the QST calculated on the GST?", a: "No. The QST is calculated on the selling price before taxes, not on the amount including the GST." }
];


/* ------------------------- computed answer blocks (Nov 2026) -------------------------
 * EatBetter-style: the answer with numbers first, then tables computed from the real formula,
 * so every page carries figures no other page has. */
const { r2, addTax, removeTax } = require("./scripts/tax-math.js");
const money = (n, lang) =>
  lang === "en"
    ? "$" + n.toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : n.toLocaleString("fr-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/ | | /g, "&nbsp;") + "&nbsp;$";
const moneyInt = (n, lang) =>
  lang === "en" ? "$" + n.toLocaleString("en-CA", { maximumFractionDigits: 0 }) : n.toLocaleString("fr-CA", { maximumFractionDigits: 0 }).replace(/ | | /g, "&nbsp;") + "&nbsp;$";

function quickAnswer(lang, html) {
  return `  <div class="answer"><span class="tag">${lang === "en" ? "Quick answer" : "Réponse rapide"}</span>${html}</div>`;
}

function addTable(lang, amounts) {
  const fr = lang !== "en";
  const rows = amounts.map((a) => { const t = addTax(a); return `<tr><td>${money(a, lang)}</td><td>${money(t.g, lang)}</td><td>${money(t.q, lang)}</td><td>${money(t.total, lang)}</td></tr>`; }).join("\n        ");
  return `    <table class="data-table">
      <thead><tr><th>${fr ? "Avant taxes" : "Before tax"}</th><th>${fr ? "TPS 5&nbsp;%" : "GST 5%"}</th><th>${fr ? "TVQ 9,975&nbsp;%" : "QST 9.975%"}</th><th>${fr ? "Total avec taxes" : "Total with tax"}</th></tr></thead>
      <tbody>
        ${rows}
      </tbody>
    </table>`;
}

function removeTable(lang, totals) {
  const fr = lang !== "en";
  const rows = totals.map((t) => { const x = removeTax(t); return `<tr><td>${money(t, lang)}</td><td>${money(x.g, lang)}</td><td>${money(x.q, lang)}</td><td>${money(x.base, lang)}</td></tr>`; }).join("\n        ");
  return `    <table class="data-table">
      <thead><tr><th>${fr ? "Prix taxes incluses" : "Price with tax"}</th><th>${fr ? "TPS incluse" : "GST included"}</th><th>${fr ? "TVQ incluse" : "QST included"}</th><th>${fr ? "Prix avant taxes" : "Price before tax"}</th></tr></thead>
      <tbody>
        ${rows}
      </tbody>
    </table>`;
}

/* Welcome tax (droits de mutation), 2026 brackets.
 * Province: quebec.ca (0.5 % to 62 900 $, 1 % to 315 000 $, 1.5 % above).
 * Montréal: montreal.ca (2 % to 1 104 700 $, 2.5 % to 2 136 500 $, 3.5 % to 3 113 000 $, 4 % above, from 552 300 $).
 * Ville de Québec: ville.quebec.qc.ca (2.5 % from 500 000 $ to 750 000 $, 3 % above). */
const WT = {
  standard: [[62900, 0.005], [315000, 0.01], [Infinity, 0.015]],
  montreal: [[62900, 0.005], [315000, 0.01], [552300, 0.015], [1104700, 0.02], [2136500, 0.025], [3113000, 0.035], [Infinity, 0.04]],
  quebecCity: [[62900, 0.005], [315000, 0.01], [500000, 0.015], [750000, 0.025], [Infinity, 0.03]]
};
function welcomeTax(base, table) { let prev = 0, tax = 0; for (const [cap, rate] of table) { if (base > prev) tax += (Math.min(base, cap) - prev) * rate; prev = cap; } return r2(tax); }
/* First-buyer refundable credit announced April 2026: 100 % of the first 5 000 $ + 25 % of the next 3 500 $ (max 5 875 $), homes under 1 M$. */
function firstBuyerCredit(tax, price) { if (price >= 1000000) return 0; return r2(Math.min(tax, 5000) + Math.max(0, Math.min(tax - 5000, 3500)) * 0.25); }

function welcomeTable(lang, prices) {
  const fr = lang !== "en";
  const rows = prices.map((p) => {
    const st = welcomeTax(p, WT.standard), mtl = welcomeTax(p, WT.montreal), qc = welcomeTax(p, WT.quebecCity);
    return `<tr><td>${moneyInt(p, lang)}</td><td>${money(st, lang)}</td><td>${money(mtl, lang)}</td><td>${money(qc, lang)}</td></tr>`;
  }).join("\n        ");
  return `    <table class="data-table">
      <thead><tr><th>${fr ? "Prix d'achat" : "Purchase price"}</th><th>${fr ? "Barème provincial" : "Provincial scale"}</th><th>Montréal</th><th>${fr ? "Ville de Québec" : "Quebec City"}</th></tr></thead>
      <tbody>
        ${rows}
      </tbody>
    </table>`;
}

function welcomeCard(lang) {
  const fr = lang !== "en";
  return `<div class="card calc" data-wt>
    <div class="field">
      <label for="wt-price">${fr ? "Prix d'achat (ou valeur au rôle si plus élevée)" : "Purchase price (or assessed value if higher)"}</label>
      <div class="input-money"><input id="wt-price" data-wt-price type="text" inputmode="decimal" autocomplete="off" placeholder="${fr ? "450 000" : "450,000"}"><span class="cur" aria-hidden="true">$</span></div>
    </div>
    <div class="field">
      <label for="wt-city">${fr ? "Municipalité" : "Municipality"}</label>
      <select id="wt-city" data-wt-city>
        <option value="standard">${fr ? "Barème provincial (la plupart des villes)" : "Provincial scale (most municipalities)"}</option>
        <option value="montreal">Montréal</option>
        <option value="quebecCity">${fr ? "Ville de Québec" : "Quebec City"}</option>
      </select>
    </div>
    <label class="check"><input type="checkbox" data-wt-first> ${fr ? "Premier achat (crédit d'impôt 2026)" : "First-time buyer (2026 tax credit)"}</label>
    <div class="result" aria-live="polite">
      <div class="total-box"><span class="lbl">${fr ? "Taxe de bienvenue" : "Welcome tax"}</span><span class="amt" data-wt-out="tax">${fmtZero(lang)}</span></div>
      <div class="breakdown">
        <div class="row"><span class="k">${fr ? "Crédit premier acheteur" : "First-buyer credit"}</span><span class="v" data-wt-out="credit">${fmtZero(lang)}</span></div>
        <div class="row"><span class="k">${fr ? "Coût net" : "Net cost"}</span><span class="v" data-wt-out="net">${fmtZero(lang)}</span></div>
      </div>
      <p class="note">${fr ? "Tranches 2026. Une municipalité peut fixer des taux plus élevés au-delà de 500 000 $; vérifiez auprès de la vôtre." : "2026 brackets. A municipality can set higher rates above $500,000; check with yours."}</p>
    </div>
  </div>
  <script>window.WT=${JSON.stringify({ standard: WT.standard.map(([c, r]) => [c === Infinity ? null : c, r]), montreal: WT.montreal.map(([c, r]) => [c === Infinity ? null : c, r]), quebecCity: WT.quebecCity.map(([c, r]) => [c === Infinity ? null : c, r]) })};</script>`;
}

/* ===================== income tax, brackets, paycheque, tax rate (Nov 17 2026) =====================
 * Same pattern as the Nov 11 pages that lifted impressions 3.5×: the answer and a number in the
 * title, a quick-answer box, then tables computed from the real engine (assets/js/salary.js), so
 * the figures always match the calculator on the page.
 * Keyword clusters (Semrush CA export, 2026-11-17):
 *   quebec tax brackets / tax brackets quebec / quebec and canada tax brackets … (~9,000/mo, KD 32–62)
 *   tranches / taux d'imposition / bracket impôt Québec (~3,500/mo, KD 32–41)
 *   calcul impôt Québec / calculateur impôt / impôt Québec calcul (~7,000/mo, KD 14–41)
 *   quebec paycheck / pay / take home pay calculator (~3,600/mo, KD 38–54)
 *   calcul paie net / simulation calcul paie Québec (~1,800/mo, KD 26–38)
 *   quebec tax rate / sales tax rate / how much is tax in quebec (~6,000/mo, KD 15–60) */
const { computeNet: netPay, R: TAXP } = require("./assets/js/salary.js");
const ABATE = TAXP.federal.abatement;
const FED_BR = TAXP.federal.brackets;
const QC_BR = TAXP.quebec.brackets;

const pct = (r, lang, d = 2) => {
  const f = 10 ** d, s = (Math.round(r * 100 * f + 1e-6) / f).toFixed(d).replace(/\.?0+$/, "");
  return lang === "en" ? s + "%" : s.replace(".", ",") + "&nbsp;%";
};
const num = (n, lang) => (lang === "en" ? n.toLocaleString("en-CA", { maximumFractionDigits: 0 }) : n.toLocaleString("fr-CA", { maximumFractionDigits: 0 }).replace(/ | | /g, "&nbsp;"));
const mInt = (n, lang) => moneyInt(Math.round(n), lang);
const incomeTax = (g) => { const r = netPay(g); return { ...r, tax: r.fed + r.qc }; };

function rateAt(brackets, income) { for (const [cap, rate] of brackets) if (income <= cap) return rate; return brackets[brackets.length - 1][1]; }
/* Combined marginal rate for a Quebec resident: federal rate less the 16.5 % abatement, plus the Quebec rate. */
function combinedRate(income) { return rateAt(FED_BR, income) * (1 - ABATE) + rateAt(QC_BR, income); }
function combinedBands() {
  const caps = [...new Set([...FED_BR, ...QC_BR].map(([c]) => c))].sort((a, b) => a - b);
  let lo = 0;
  return caps.map((cap) => { const mid = cap === Infinity ? lo + 1 : (lo + cap) / 2; const band = { lo, hi: cap, fed: rateAt(FED_BR, mid), qc: rateAt(QC_BR, mid) }; band.total = band.fed * (1 - ABATE) + band.qc; lo = cap; return band; });
}
const TOP_COMBINED = combinedBands().slice(-1)[0].total;
function bandLabel(lo, hi, lang) {
  const fr = lang !== "en";
  if (hi === Infinity) return fr ? `Plus de ${mInt(lo, lang)}` : `Over ${mInt(lo, lang)}`;
  if (lo === 0) return fr ? `Jusqu'à ${mInt(hi, lang)}` : `Up to ${mInt(hi, lang)}`;
  return `${mInt(lo, lang)} – ${mInt(hi, lang)}`;
}
function bracketTable(lang, brackets, rateHead) {
  const fr = lang !== "en";
  let lo = 0;
  const rows = brackets.map(([cap, rate]) => { const r = `<tr><td>${bandLabel(lo, cap, lang)}</td><td>${pct(rate, lang)}</td></tr>`; lo = cap; return r; }).join("\n        ");
  return `    <table class="data-table">
      <thead><tr><th>${fr ? "Revenu imposable" : "Taxable income"}</th><th>${rateHead}</th></tr></thead>
      <tbody>
        ${rows}
      </tbody>
    </table>`;
}
function combinedTable(lang) {
  const fr = lang !== "en";
  const rows = combinedBands().map((b) => `<tr><td>${bandLabel(b.lo, b.hi, lang)}</td><td>${pct(b.fed * (1 - ABATE), lang)}</td><td>${pct(b.qc, lang)}</td><td><b>${pct(b.total, lang)}</b></td></tr>`).join("\n        ");
  return `    <table class="data-table">
      <thead><tr><th>${fr ? "Revenu imposable" : "Taxable income"}</th><th>${fr ? "Fédéral (après abattement)" : "Federal (after abatement)"}</th><th>${fr ? "Québec" : "Quebec"}</th><th>${fr ? "Taux marginal combiné" : "Combined marginal rate"}</th></tr></thead>
      <tbody>
        ${rows}
      </tbody>
    </table>`;
}
const TAX_INCOMES = [25000, 30000, 40000, 50000, 60000, 75000, 90000, 100000, 125000, 150000, 200000];
function taxByIncomeTable(lang, incomes = TAX_INCOMES) {
  const fr = lang !== "en";
  const rows = incomes.map((g) => { const r = incomeTax(g); return `<tr><td>${mInt(g, lang)}</td><td>${mInt(r.fed, lang)}</td><td>${mInt(r.qc, lang)}</td><td><b>${mInt(r.tax, lang)}</b></td><td>${pct(r.tax / g, lang, 1)}</td><td>${pct(combinedRate(g), lang)}</td></tr>`; }).join("\n        ");
  return `    <table class="data-table">
      <thead><tr><th>${fr ? "Revenu" : "Income"}</th><th>${fr ? "Impôt fédéral" : "Federal tax"}</th><th>${fr ? "Impôt Québec" : "Quebec tax"}</th><th>${fr ? "Impôt total" : "Total tax"}</th><th>${fr ? "Taux effectif" : "Average rate"}</th><th>${fr ? "Taux marginal" : "Marginal rate"}</th></tr></thead>
      <tbody>
        ${rows}
      </tbody>
    </table>`;
}
const PAY_SALARIES = [30000, 40000, 45000, 50000, 55000, 60000, 70000, 80000, 90000, 100000, 120000];
function payTable(lang) {
  const fr = lang !== "en";
  const rows = PAY_SALARIES.map((g) => { const r = netPay(g); return `<tr><td>${mInt(g, lang)}</td><td>${money(r2(r.net / 52), lang)}</td><td><b>${money(r2(r.net / 26), lang)}</b></td><td>${money(r2(r.net / 12), lang)}</td></tr>`; }).join("\n        ");
  return `    <table class="data-table">
      <thead><tr><th>${fr ? "Salaire brut annuel" : "Annual gross salary"}</th><th>${fr ? "Net par semaine" : "Net weekly"}</th><th>${fr ? "Net aux 2 semaines" : "Net every 2 weeks"}</th><th>${fr ? "Net par mois" : "Net monthly"}</th></tr></thead>
      <tbody>
        ${rows}
      </tbody>
    </table>`;
}
const HOURLY = [17, 18, 20, 22, 25, 28, 30, 35, 40, 50];
function hourlyTable(lang) {
  const fr = lang !== "en";
  const rows = HOURLY.map((h) => { const g = h * 40 * 52, r = netPay(g); return `<tr><td>${money(h, lang)}</td><td>${mInt(g, lang)}</td><td><b>${money(r2(r.net / 26), lang)}</b></td><td>${money(r2(r.net / 2080), lang)}</td></tr>`; }).join("\n        ");
  return `    <table class="data-table">
      <thead><tr><th>${fr ? "Taux horaire" : "Hourly wage"}</th><th>${fr ? "Brut annuel (40 h)" : "Annual gross (40 h)"}</th><th>${fr ? "Net aux 2 semaines" : "Net every 2 weeks"}</th><th>${fr ? "Net par heure" : "Net per hour"}</th></tr></thead>
      <tbody>
        ${rows}
      </tbody>
    </table>`;
}
/* Sales tax by province, rates in force in 2026 (CRA GST/HST rates; BC, SK and MB PST/RST sites).
 * Nova Scotia's HST fell from 15 % to 14 % on April 1, 2025. PST/RST/QST are charged on the price before GST,
 * so the rates add up. kind: gst (GST only), hst (single harmonized tax), pst/rst/qst (GST + provincial tax). */
const PROV = [
  { code: "qc", fr: "Québec", en: "Quebec", kind: "qst", prov: 0.09975 },
  { code: "on", fr: "Ontario", en: "Ontario", kind: "hst", prov: 0.08 },
  { code: "bc", fr: "Colombie-Britannique", en: "British Columbia", kind: "pst", prov: 0.07 },
  { code: "ab", fr: "Alberta", en: "Alberta", kind: "gst", prov: 0 },
  { code: "sk", fr: "Saskatchewan", en: "Saskatchewan", kind: "pst", prov: 0.06 },
  { code: "mb", fr: "Manitoba", en: "Manitoba", kind: "rst", prov: 0.07 },
  { code: "nb", fr: "Nouveau-Brunswick", en: "New Brunswick", kind: "hst", prov: 0.10 },
  { code: "ns", fr: "Nouvelle-Écosse", en: "Nova Scotia", kind: "hst", prov: 0.09 },
  { code: "pe", fr: "Île-du-Prince-Édouard", en: "Prince Edward Island", kind: "hst", prov: 0.10 },
  { code: "nl", fr: "Terre-Neuve-et-Labrador", en: "Newfoundland and Labrador", kind: "hst", prov: 0.10 },
  { code: "yt", fr: "Yukon", en: "Yukon", kind: "gst", prov: 0 },
  { code: "nt", fr: "Territoires du Nord-Ouest", en: "Northwest Territories", kind: "gst", prov: 0 },
  { code: "nu", fr: "Nunavut", en: "Nunavut", kind: "gst", prov: 0 }
].map((p) => ({ ...p, fed: 0.05, rate: r2((0.05 + p.prov) * 100000) / 100000 }));
const PROV_BY = Object.fromEntries(PROV.map((p) => [p.code, p]));
const TAXNAME = { fr: { gst: "TPS", hst: "TVH", pst: "TVP", rst: "TVD", qst: "TVQ" }, en: { gst: "GST", hst: "HST", pst: "PST", rst: "RST", qst: "QST" } };
function provParts(p, lang) {
  const n = TAXNAME[lang === "en" ? "en" : "fr"];
  if (p.kind === "hst") return `${n.hst} ${pct(p.rate, lang, 3)}`;
  if (p.kind === "gst") return `${n.gst} ${pct(0.05, lang)}`;
  return `${n.gst} ${pct(0.05, lang)} + ${n[p.kind]} ${pct(p.prov, lang, 3)}`;
}
/* Same rounding as the calculators: each tax rounded to the cent (HST as one tax). */
function provTax(p, base) {
  if (p.kind === "hst") { const t = r2(base * p.rate); return { base, t1: t, t2: 0, tax: t, total: r2(base + t) }; }
  const t1 = r2(base * 0.05), t2 = r2(base * p.prov);
  return { base, t1, t2, tax: r2(t1 + t2), total: r2(base + t1 + t2) };
}
function provRemove(p, total) { const base = r2(total / (1 + p.rate)); return { ...provTax(p, base), total }; }
function provName(p, lang) { return lang === "en" ? p.en : p.fr; }

function provinceTable(lang) {
  const fr = lang !== "en";
  const rows = PROV.map((p) => { const t = provTax(p, 100), r = provRemove(p, 100); return `<tr><td>${provName(p, lang)}</td><td>${provParts(p, lang)}</td><td><b>${pct(p.rate, lang, 3)}</b></td><td>${money(t.total, lang)}</td><td>${money(r.base, lang)}</td></tr>`; }).join("\n        ");
  return `    <table class="data-table">
      <thead><tr><th>Province</th><th>${fr ? "Taxes" : "Taxes"}</th><th>${fr ? "Taux total" : "Total rate"}</th><th>${fr ? "100 $ + taxes" : "$100 + tax"}</th><th>${fr ? "100 $ taxes incl. = avant taxes" : "$100 tax incl. = before tax"}</th></tr></thead>
      <tbody>
        ${rows}
      </tbody>
    </table>`;
}
function provAmountTable(lang, p, amounts) {
  const fr = lang !== "en", n = TAXNAME[fr ? "fr" : "en"];
  const hst = p.kind === "hst";
  const head = hst ? `<th>${n.hst} ${pct(p.rate, lang, 3)}</th>` : `<th>${n.gst} 5${fr ? "&nbsp;%" : "%"}</th><th>${n[p.kind]} ${pct(p.prov, lang, 3)}</th>`;
  const rows = amounts.map((a) => { const t = provTax(p, a); return `<tr><td>${money(a, lang)}</td>${hst ? `<td>${money(t.t1, lang)}</td>` : `<td>${money(t.t1, lang)}</td><td>${money(t.t2, lang)}</td>`}<td>${money(t.total, lang)}</td></tr>`; }).join("\n        ");
  return `    <table class="data-table">
      <thead><tr><th>${fr ? "Avant taxes" : "Before tax"}</th>${head}<th>${fr ? "Total avec taxes" : "Total with tax"}</th></tr></thead>
      <tbody>
        ${rows}
      </tbody>
    </table>`;
}
function provRemoveTable(lang, p, totals) {
  const fr = lang !== "en";
  const rows = totals.map((t) => { const x = provRemove(p, t); return `<tr><td>${money(t, lang)}</td><td>${money(x.tax, lang)}</td><td>${money(x.base, lang)}</td></tr>`; }).join("\n        ");
  return `    <table class="data-table">
      <thead><tr><th>${fr ? "Prix taxes incluses" : "Price with tax"}</th><th>${fr ? "Taxes incluses" : "Tax included"}</th><th>${fr ? "Prix avant taxes" : "Price before tax"}</th></tr></thead>
      <tbody>
        ${rows}
      </tbody>
    </table>`;
}
/* Tax on one amount in every province, cheapest to most expensive. */
function provCompareTable(lang, amount) {
  const fr = lang !== "en";
  const rows = [...PROV].sort((a, b) => a.rate - b.rate || provName(a, lang).localeCompare(provName(b, lang)))
    .map((p) => { const t = provTax(p, amount); return `<tr><td>${provName(p, lang)}</td><td>${money(t.tax, lang)}</td><td>${money(t.total, lang)}</td></tr>`; }).join("\n        ");
  return `    <table class="data-table">
      <thead><tr><th>Province</th><th>${fr ? `Taxes sur ${moneyInt(amount, lang)}` : `Tax on ${moneyInt(amount, lang)}`}</th><th>${fr ? "Total" : "Total"}</th></tr></thead>
      <tbody>
        ${rows}
      </tbody>
    </table>`;
}

function canadaCard(lang, defaultProv = "on", mode = "add", only = null) {
  const fr = lang !== "en";
  const opts = PROV.filter((p) => !only || only.includes(p.code)).map((p) => `<option value="${p.code}" data-fed="0.05" data-prov="${p.prov}" data-kind="${p.kind}"${p.code === defaultProv ? " selected" : ""}>${provName(p, lang)} (${stripTags(pct(p.rate, lang, 3))})</option>`).join("\n          ");
  const chips = [10, 20, 50, 100, 250, 500, 1000].map((n) => `<button type="button" data-ca-chip="${n}">${fr ? n.toLocaleString("fr-CA").replace(/ /g, " ") + " $" : "$" + n.toLocaleString("en-CA")}</button>`).join("\n        ");
  const p = PROV_BY[defaultProv];
  return `<div class="card calc" data-ca data-ca-default-mode="${mode}">
    <div class="mode-switch" role="group" aria-label="${fr ? "Mode de calcul" : "Calculation mode"}">
      <button type="button" data-ca-mode="add" aria-pressed="${mode === "add"}">${fr ? "Ajouter les taxes" : "Add tax"}</button>
      <button type="button" data-ca-mode="remove" aria-pressed="${mode === "remove"}">${fr ? "Retirer les taxes" : "Remove tax"}</button>
    </div>
    <div class="field">
      <label for="ca-prov">${fr ? "Province ou territoire" : "Province or territory"}</label>
      <select id="ca-prov" data-ca-prov>
          ${opts}
      </select>
    </div>
    <div class="field">
      <label for="ca-amount" data-ca-label="input">${fr ? "Montant avant taxes" : "Amount before tax"}</label>
      <div class="input-money">
        <input id="ca-amount" data-ca-input type="text" inputmode="decimal" autocomplete="off" enterkeyhint="done" placeholder="${fr ? "0,00" : "0.00"}">
        <span class="cur" aria-hidden="true">$</span>
      </div>
      <div class="chips" role="group" aria-label="${fr ? "Montants rapides" : "Quick amounts"}">
        ${chips}
      </div>
    </div>
    <div class="result" aria-live="polite">
      <div class="breakdown">
        <div class="row"><span class="k" data-ca-label="row1">${fr ? "Sous-total" : "Subtotal"}</span><span class="v" data-ca-out="row1">${fmtZero(lang)}</span></div>
        <div class="row"><span class="k" data-ca-label="t1">${provParts(p, lang).split(" + ")[0]}</span><span class="v" data-ca-out="t1">${fmtZero(lang)}</span></div>
        <div class="row"${p.kind === "hst" || p.kind === "gst" ? " hidden" : ""}><span class="k" data-ca-label="t2">${provParts(p, lang).split(" + ")[1] || ""}</span><span class="v" data-ca-out="t2">${fmtZero(lang)}</span></div>
      </div>
      <div class="total-box">
        <span class="lbl" data-ca-label="big">${fr ? "Total avec taxes" : "Total with tax"}</span>
        <span class="amt" data-ca-out="big">${fmtZero(lang)}</span>
      </div>
      <div class="rate-row"><span>${fr ? "Taux total" : "Total rate"}</span><b data-ca-out="rate">${pct(p.rate, lang, 3)}</b></div>
      <div class="actions">
        <button type="button" class="btn-copy" data-ca-copy>${fr ? "Copier le résultat" : "Copy result"}</button>
        <button type="button" class="btn-clear" data-ca-clear>${fr ? "Effacer" : "Clear"}</button>
      </div>
      <p class="note">${fr ? "Taux 2026. Chaque taxe est arrondie au cent près." : "2026 rates. Each tax is rounded to the nearest cent."}</p>
    </div>
  </div>`;
}

const S60 = incomeTax(60000);
const S50 = incomeTax(50000);
const S100 = incomeTax(100000);
const QC_LOW = QC_BR[0], FED_LOW = FED_BR[0];
// Gross salary at which each income tax starts (basic personal amount + contribution credits)
const firstTaxed = (key) => { for (let g = 10000; g < 60000; g += 50) if (netPay(g)[key] > 0.5) return g; return 0; };
const QC_START = firstTaxed("qc"), FED_START = firstTaxed("fed");
// Worked example: Quebec tax on 60 000 $ of taxable income, before credits
const EX_LOW = r2(QC_LOW[0] * QC_LOW[1]);
const EX_HIGH = r2((60000 - QC_LOW[0]) * QC_BR[1][1]);

/* --------------------------------- pages ---------------------------------- */

const pages = [];

// 1. Home (FR)
pages.push({
  url: "/",
  modified: "2026-12-02",
  out: "index.html",
  lang: "fr",
  mode: "add",
  calcOpts: { id: "calculatrice" },
  title: "Calcul Taxes Québec 2026 : TPS 5 % + TVQ 9,975 % = 14,975 %",
  desc: "Calcul des taxes 2026 au Québec : 100 $ + TPS 5 $ + TVQ 9,98 $ = 114,98 $. Montant avec taxes = montant × 1,14975. Calculateur de taxes en ligne gratuit.",
  h1: "Calcul Taxes Québec 2026",
  intro:
    "Entrez un montant et voyez instantanément la TPS, la TVQ et le total avec taxes. Simple, rapide et fait pour le Québec.",
  crumbs: [{ name: "Accueil", href: "/" }],
  faqs: FAQ_HOME.concat([
    { q: "Combien de taxes sur 100 $ au Québec?", a: "Sur 100&nbsp;$ avant taxes, la TPS est de 5,00&nbsp;$ et la TVQ de 9,98&nbsp;$, soit 14,98&nbsp;$ de taxes et un total de 114,98&nbsp;$." },
    { q: "Comment calculer 15 % de taxes au Québec?", a: "Le taux réel n'est pas 15&nbsp;% mais 14,975&nbsp;%. Multipliez le prix par 1,14975 pour obtenir le total. Arrondir à 15&nbsp;% surestime les taxes de 2,5&nbsp;cents par 100&nbsp;$." },
    { q: "Quels produits ne sont pas taxés au Québec?", a: "Les produits alimentaires de base (épicerie), les médicaments sur ordonnance, la plupart des loyers résidentiels et certains services de santé et d'éducation sont détaxés ou exonérés. Les plats préparés, l'alcool, les boissons gazeuses et les grignotines sont taxables." },
    { q: "Comment faire le calcul des taxes&nbsp;?", a: "Multipliez le montant avant taxes par 1,14975&nbsp;: 100&nbsp;$ + TPS 5,00&nbsp;$ + TVQ 9,98&nbsp;$ = 114,98&nbsp;$. La TPS (5&nbsp;%) et la TVQ (9,975&nbsp;%) sont toutes deux calculées sur le prix avant taxes, puis arrondies au cent." },
    { q: "Calcul taxes 2026&nbsp;: quel taux&nbsp;?", a: "En 2026, le taux est de 14,975&nbsp;% au Québec&nbsp;: TPS 5&nbsp;% + TVQ 9,975&nbsp;%. Ces taux n'ont pas changé depuis 2013 (TVQ) et 2008 (TPS). Pour le calcul taxes 2026, multipliez donc le prix par 1,14975." },
    { q: "Comment calculer le montant avec taxes?", a: "Montant avec taxes = montant × 1,14975. Exemple&nbsp;: 250&nbsp;$ × 1,14975 = 287,44&nbsp;$ (12,50&nbsp;$ de TPS et 24,94&nbsp;$ de TVQ)." },
    { q: "Existe-t-il un calculateur de taxes Québec en ligne gratuit?", a: "Oui&nbsp;: entrez 100&nbsp;$ dans le <a href=\"#calculatrice\">calculateur de taxes Québec</a> en haut de cette page et vous obtenez 114,98&nbsp;$ (TPS 5,00&nbsp;$, TVQ 9,98&nbsp;$). Ce calcul TPS TVQ en ligne est gratuit, sans compte, et fonctionne aussi hors ligne." },
    { q: "Comment calculer le prix avec taxes au Québec?", a: "Multipliez le prix avant taxes par 1,14975. Exemple&nbsp;: 80&nbsp;$ × 1,14975 = 91,98&nbsp;$ avec taxes (4,00&nbsp;$ de TPS et 7,98&nbsp;$ de TVQ)." },
    { q: "Comment calculer la TPS seulement?", a: "Multipliez le prix avant taxes par 0,05. Sur 100&nbsp;$, la TPS est de 5,00&nbsp;$. Si le prix inclut déjà les taxes, multipliez-le par 5 ÷ 114,975 (environ 4,349&nbsp;%)." },
    { q: "Comment calculer la TVQ seulement?", a: "Multipliez le prix avant taxes par 0,09975. Sur 100&nbsp;$, la TVQ est de 9,98&nbsp;$ (9,975&nbsp;$ arrondi au cent). La TVQ se calcule sur le prix avant taxes, jamais sur la TPS." }
  ]),
  body:
    quickAnswer("fr", "<p>Au Québec en 2026, on ajoute <b>5&nbsp;% de TPS</b> et <b>9,975&nbsp;% de TVQ</b> au prix avant taxes, soit <b>14,975&nbsp;%</b>. Multipliez par 1,14975&nbsp;: 100&nbsp;$ devient 114,98&nbsp;$. Pour retirer les taxes, divisez par 1,14975.</p><p>Prix taxes incluses? Trouvez le montant avant taxes avec le <a href=\"/calcul-taxe-inverse-quebec/\">calcul des taxes inversé 2026</a>.</p>") +
    TRUST_FR +
    `
  <section class="content" aria-labelledby="table-title">
    <h2 id="table-title">Calcul des taxes 2026 (TPS 5&nbsp;% + TVQ 9,975&nbsp;%)</h2>
    <p><b>100&nbsp;$ + TPS 5,00&nbsp;$ + TVQ 9,98&nbsp;$ = 114,98&nbsp;$.</b> En 2026, la TPS est de 5&nbsp;% et la TVQ de 9,975&nbsp;%, soit 14,975&nbsp;% au total. Le calcul taxes 2026 pour 10&nbsp;$, 100&nbsp;$ ou 1&nbsp;000&nbsp;$, arrondi au cent comme sur une facture&nbsp;:</p>
${addTable("fr", [1, 5, 10, 20, 25, 50, 75, 100, 200, 250, 500, 1000, 2000, 5000, 10000])}
  </section>
  <section class="content" aria-labelledby="avec-title">
    <h2 id="avec-title">Comment calculer le montant avec taxes?</h2>
    <p><b>Montant avec taxes = montant × 1,14975.</b> C'est aussi le prix avec taxes&nbsp;: la calculatrice fait le calcul au cent près et affiche le détail&nbsp;:</p>
    <div class="formula">Montant avec taxes = prix avant taxes × 1,14975
Exemple : 80,00 $ × 1,14975 = 91,98 $</div>
    <h2>Calcul TPS seule et calcul TVQ seule</h2>
    <ul class="benefits">
      <li>Calcul TPS&nbsp;: prix avant taxes × 0,05 (100&nbsp;$ → 5,00&nbsp;$)</li>
      <li>Calcul TVQ&nbsp;: prix avant taxes × 0,09975 (100&nbsp;$ → 9,98&nbsp;$)</li>
      <li>Les deux taxes se calculent sur le même prix avant taxes&nbsp;: la TVQ ne s'applique pas sur la TPS.</li>
    </ul>
  </section>
  <section class="content" aria-labelledby="reverse-title">
    <h2 id="reverse-title">Taxes inversées 2026 : retirer les taxes d'un prix</h2>
    <p>Vous avez un prix avec taxes incluses? Choisissez «&nbsp;Retirer les taxes&nbsp;» dans la calculatrice, entrez le total et obtenez le montant avant taxes, la TPS et la TVQ. Formule&nbsp;: <b>montant avant taxes = total ÷ 1,14975</b> (114,98&nbsp;$ → 100,00&nbsp;$). Pour le tableau complet, utilisez le <a href="/calcul-taxe-inverse-quebec/">calcul taxes inversé : montant avant taxes</a>.</p>
  </section>
  <section class="content" aria-labelledby="simple-title">
    <h2 id="simple-title">Calculateur de taxes : comment ça marche</h2>
    <p>Entrez un montant dans le <a href="#calculatrice">calculateur de taxes Québec</a> ci-dessus&nbsp;: 100&nbsp;$ donne 114,98&nbsp;$, TPS et TVQ séparées, gratuitement et sans compte (TPS TVQ en ligne).</p>
    <ol>
      <li>Entrez le montant, avec une virgule ou un point (ex. 100 ou 49,99).</li>
      <li>Choisissez «&nbsp;Ajouter les taxes&nbsp;» (prix avant taxes) ou «&nbsp;Retirer les taxes&nbsp;» (prix taxes incluses).</li>
      <li>Le calcul de taxes s'affiche pendant la frappe&nbsp;: TPS = montant × 5&nbsp;%, TVQ = montant × 9,975&nbsp;%, total = montant × 1,14975, chaque taxe arrondie au cent.</li>
    </ol>
    <p>Il vous aide à ajouter ou retirer les taxes du Québec en quelques secondes et utilise les taux courants de TPS et de TVQ applicables à la plupart des produits et services taxables.</p>
    <h2>Ajouter ou retirer les taxes</h2>
    <p>Choisissez «&nbsp;Ajouter les taxes&nbsp;» pour partir d'un prix avant taxes. Choisissez «&nbsp;Retirer les taxes&nbsp;» si votre prix inclut déjà la TPS et la TVQ.</p>
    <h2>Pourquoi utiliser Calcul Taxes Québec?</h2>
    <ul class="benefits">
      <li>Calcul instantané</li>
      <li>Format adapté au Québec</li>
      <li>TPS et TVQ séparées</li>
      <li>Fonction inverse incluse</li>
      <li>Aucun compte requis</li>
    </ul>
  </section>`
});

// 3. /calcul-taxe-inverse-quebec/ (FR) — THE French reverse-tax tool (Nov 28 2026: Fix 1, improved in place)
const INV = removeTax(114.98), INV50 = removeTax(50), INV100 = removeTax(100), INV230 = removeTax(229.95);
const fr$ = (n) => money(n, "fr");
const plain$ = (n) => n.toFixed(2).replace(".", ",") + " $";
const INV_WRONG_SUB = r2(114.98 * 0.85025);            // error 1: × 0,85025
const INV_WRONG_SEQ = r2(114.98 / 1.05 / 1.09975);     // error 2: TPS then TVQ removed one after the other
pages.push({
  url: "/calcul-taxe-inverse-quebec/",
  modified: "2026-12-02",
  out: "calcul-taxe-inverse-quebec/index.html",
  pair: ["/calcul-taxe-inverse-quebec/", "/reverse-tax-calculator-quebec/"],
  lang: "fr",
  mode: "remove",
  calcOpts: { prefill: 114.98, note: "Arrondi au cent près&nbsp;: montant avant taxes = total ÷ 1,14975, arrondi au cent; la TPS (5&nbsp;%) et la TVQ (9,975&nbsp;%) sont calculées sur ce montant arrondi, puis arrondies au cent." },
  title: "Calcul taxes inversées 2026 : montant avant taxes (TPS + TVQ)",
  desc: `114,98 $ taxes incluses = ${plain$(INV.base)} avant taxes (TPS ${plain$(INV.g)} + TVQ ${plain$(INV.q)}). Calcul taxes inversé 2026 : montant avant taxes = total ÷ 1,14975.`,
  h1: "Calcul de taxes inversé (TPS + TVQ) 2026",
  intro: `Montant avant taxes = prix ÷ 1,14975&nbsp;: 114,98&nbsp;$ ÷ 1,14975 = <b>${fr$(INV.base)} avant taxes</b> (TPS ${fr$(INV.g)} + TVQ ${fr$(INV.q)}).`,
  crumbs: [{ name: "Accueil", href: "/" }, { name: "Calcul Taxe Inverse Québec", href: "/calcul-taxe-inverse-quebec/" }],
  faqs: [
    { q: "Calcul taxes inversé Québec 2026&nbsp;: comment faire&nbsp;?", a: `Divisez le total taxes incluses par 1,14975. Exemple&nbsp;: 114,98&nbsp;$ ÷ 1,14975 = ${fr$(INV.base)} avant taxes, dont ${fr$(INV.g)} de TPS et ${fr$(INV.q)} de TVQ.` },
    { q: "Comment faire un calcul avant taxes?", a: `Prenez le prix taxes incluses et divisez-le par 1,14975. Pour 50&nbsp;$&nbsp;: 50&nbsp;$ ÷ 1,14975 = ${fr$(INV50.base)} avant taxes, avec ${fr$(INV50.g)} de TPS et ${fr$(INV50.q)} de TVQ incluses.` },
    { q: "Comment trouver le montant avant taxes&nbsp;?", a: `Prix avant taxes = prix taxes incluses ÷ 1,14975. Exemple&nbsp;: 229,95&nbsp;$ ÷ 1,14975 = ${fr$(INV230.base)} avant taxes, dont ${fr$(INV230.g)} de TPS et ${fr$(INV230.q)} de TVQ.` },
    { q: "Calcul TPS TVQ inversé 2026&nbsp;: comment séparer la TPS et la TVQ&nbsp;?", a: `Divisez le prix par 1,14975 en une seule fois, puis calculez 5&nbsp;% (TPS) et 9,975&nbsp;% (TVQ) du résultat. Sur 100&nbsp;$ taxes incluses&nbsp;: ${fr$(INV100.base)} avant taxes, ${fr$(INV100.g)} de TPS et ${fr$(INV100.q)} de TVQ.` },
    { q: "Taxe inversé 2026&nbsp;: les taux ont-ils changé&nbsp;?", a: "Non. En 2026, la TPS est toujours de 5&nbsp;% et la TVQ de 9,975&nbsp;%, comme en 2025&nbsp;: le diviseur reste 1,14975 (total ÷ 1,14975 = montant avant taxes)." },
    { q: "Quel pourcentage de taxes est inclus dans un prix au Québec?", a: "Environ 13,02&nbsp;% d'un prix taxes incluses est constitué de taxes (14,975 ÷ 114,975). Retirer 14,975&nbsp;% du total est une erreur courante&nbsp;: on obtient un montant trop bas." },
    { q: "TPS TVQ inversé : comment ça marche?", a: `Le calcul TPS TVQ inversé part du total taxes incluses&nbsp;: divisez-le par 1,14975 pour le montant avant taxes, puis prenez 5&nbsp;% (TPS) et 9,975&nbsp;% (TVQ) de ce montant. 57,49&nbsp;$ → ${fr$(removeTax(57.49).base)} avant taxes, TPS ${fr$(removeTax(57.49).g)}, TVQ ${fr$(removeTax(57.49).q)}.` },
    { q: "Comment trouver le montant avant taxes sur un reçu?", a: `Divisez le total du reçu par 1,14975. Sur un reçu de 287,44&nbsp;$, le montant avant taxes est de ${fr$(removeTax(287.44).base)}; la TPS (${fr$(removeTax(287.44).g)}) et la TVQ (${fr$(removeTax(287.44).q)}) figurent souvent déjà sur le reçu.` },
    { q: "Pourquoi mon calcul inversé diffère-t-il d'un cent?", a: "Les taxes de la facture d'origine ont été arrondies au cent. En repartant du total, le montant avant taxes peut donc différer d'un ou deux cents du prix affiché en magasin." }
  ],
  body:
    quickAnswer("fr", `<p>Calcul taxes inversé au Québec en 2026&nbsp;: <b>montant avant taxes = total ÷ 1,14975</b>. Exemple&nbsp;: 114,98&nbsp;$ ÷ 1,14975 = <b>${fr$(INV.base)} avant taxes</b>, dont ${fr$(INV.g)} de TPS et ${fr$(INV.q)} de TVQ. Environ 13&nbsp;% d'un prix taxes incluses, ce sont des taxes&nbsp;: ne retirez pas 14,975&nbsp;%.</p><p lang="en">English version&nbsp;: <a href="/reverse-tax-calculator-quebec/" hreflang="en-CA">reverse tax calculator Quebec (÷ 1.14975)</a>.</p>`) +
    `
  ${keyFacts("fr", [
    { k: "Formule", v: "montant avant taxes = total ÷ 1,14975" },
    { k: "TPS", v: "avant taxes × 5&nbsp;%" },
    { k: "TVQ", v: "avant taxes × 9,975&nbsp;%" },
    { k: "Taux total", v: "14,975&nbsp;%" },
    { k: "114,98 $ taxes incluses", v: `${fr$(INV.base)} avant taxes` }
  ])}
  <p class="note">Taux officiels&nbsp;: <a href="https://www.revenuquebec.ca/fr/entreprises/taxes/tpstvh-et-tvq/" rel="noopener">Revenu Québec (TPS/TVH et TVQ)</a> et <a href="https://www.canada.ca/fr/agence-revenu/services/impot/entreprises/sujets/tps-tvh-entreprises/facturer-percevoir-quel-taux/calculatrice.html" rel="noopener">Agence du revenu du Canada (tableau des taux de TPS/TVH)</a>. Le 1,14975 est expliqué en détail sur la page <a href="/1-14975-taxes-quebec/">1,14975&nbsp;: le multiplicateur des taxes</a>.</p>
  <section class="content" aria-labelledby="ex-title">
    <h2 id="ex-title">Comment calculer un montant avant taxes?</h2>
    <p>Montant avant taxes = total ÷ 1,14975. Exemple pas à pas avec un reçu de 114,98&nbsp;$&nbsp;:</p>
    <ol>
      <li>Prenez le total taxes incluses du reçu&nbsp;: <b>114,98&nbsp;$</b>.</li>
      <li>Divisez-le par 1,14975&nbsp;: 114,98 ÷ 1,14975 = 100,0043…, arrondi au cent&nbsp;: <b>${fr$(INV.base)} avant taxes</b>.</li>
      <li>TPS&nbsp;: ${fr$(INV.base)} × 5&nbsp;% = <b>${fr$(INV.g)}</b>.</li>
      <li>TVQ&nbsp;: ${fr$(INV.base)} × 9,975&nbsp;% = 9,975&nbsp;$, arrondi au cent&nbsp;: <b>${fr$(INV.q)}</b>.</li>
      <li>Vérification&nbsp;: ${fr$(INV.base)} + ${fr$(INV.g)} + ${fr$(INV.q)} = ${fr$(r2(INV.base + INV.g + INV.q))}.</li>
    </ol>
    <p>Le prix avant taxes, le montant avant taxes et le prix hors taxes désignent la même chose&nbsp;: le prix sans la TPS ni la TVQ. Pour faire l'opération inverse et calculer le montant avec taxes, multipliez par 1,14975.</p>
  </section>
  <section class="content" aria-labelledby="rtable-title">
    <h2 id="rtable-title">Taxes inversées 2026 : montant avant taxes pour les montants courants</h2>
    <p>TPS et TVQ incluses dans chaque total, calculées avec les taux 2026 et arrondies au cent&nbsp;:</p>
${removeTable("fr", [1, 5, 10, 20, 25, 50, 75, 100, 114.98, 150, 200, 250, 500, 1000, 1500, 2000, 5000, 10000])}
  </section>
  <section class="content" aria-labelledby="rev-title">
    <h2 id="rev-title">Calcul TPS TVQ inversé 2026 : la formule</h2>
    <div class="formula">Montant avant taxes = total ÷ 1,14975
TPS incluse = montant avant taxes × 5&nbsp;%
TVQ incluse = montant avant taxes × 9,975&nbsp;%</div>
    <p>Un prix taxes incluses vaut 114,975&nbsp;% du prix avant taxes (100&nbsp;% + 5&nbsp;% de TPS + 9,975&nbsp;% de TVQ). Pour revenir au montant de base, on divise donc par 1,14975, puis on répartit la TPS et la TVQ. Les taux n'ont pas changé en 2026.</p>
    <h2 id="avant-title">Calcul avant taxes : retirer la TPS et la TVQ d'un prix</h2>
    <p>Pour un reçu, une note de frais ou une réclamation de crédits de taxe sur les intrants (CTI/RTI), il suffit souvent de connaître la part de chaque taxe dans le total&nbsp;:</p>
    <ul class="benefits">
      <li>TPS incluse = total × 5 ÷ 114,975 (≈ 4,349&nbsp;%)</li>
      <li>TVQ incluse = total × 9,975 ÷ 114,975 (≈ 8,676&nbsp;%)</li>
      <li>Taxes incluses = total × 14,975 ÷ 114,975 (≈ 13,025&nbsp;%)</li>
    </ul>
    <h2 id="err-title">TPS TVQ inversé : erreurs fréquentes</h2>
    <ul>
      <li><b>Multiplier par 0,85025 au lieu de diviser par 1,14975.</b> Retirer 14,975&nbsp;% du total donne 114,98&nbsp;$ × 0,85025 = ${fr$(INV_WRONG_SUB)}, soit ${fr$(r2(INV.base - INV_WRONG_SUB))} de trop peu. Les taxes ont été ajoutées sur le prix avant taxes&nbsp;: il faut diviser.</li>
      <li><b>Retirer la TPS et la TVQ séparément du total.</b> Diviser par 1,05 puis par 1,09975 donne ${fr$(INV_WRONG_SEQ)} au lieu de ${fr$(INV.base)}&nbsp;: la TVQ ne se calcule pas sur la TPS. Divisez une seule fois par 1,14975.</li>
      <li><b>Diviser par 1,15.</b> Le bon diviseur est 1,14975, pas 1,15.</li>
      <li><b>S'inquiéter d'un écart d'un cent.</b> Comme le prix d'origine a été arrondi au cent, le calcul inversé peut différer d'un ou deux cents.</li>
    </ul>
    <h2>Calculer dans l'autre sens</h2>
    <p>Pour ajouter les taxes à un prix avant taxes, utilisez le <a href="/">calculateur de taxes</a>. Pour la méthode expliquée en détail, lisez <a href="/comment-retirer-taxes-prix-quebec/">comment retirer les taxes d'un prix au Québec</a>.</p>
  </section>`
});

// 4. /quebec-tax-calculator/ (EN) — THE English sales-tax page (Dec 2 2026: strengthened, no second EN sales-tax page)
// Semrush CA (2026-12-02): quebec sales tax calculator 5,400 (KD 14), quebec tax sales calculator 720, sale tax calculator
// quebec 390, sales tax quebec calculator 260, quebec gst calculator 210, quebec sales tax calculator 2026 210,
// gst qst quebec calculator 170, sales tax in quebec calculator 170, what is tvq in quebec 170, what is the tps and tvq 140.
const EN_EX = [addTax(49.99), addTax(1250), removeTax(57.49), removeTax(229.95)];
pages.push({
  url: "/quebec-tax-calculator/",
  modified: "2026-12-02",
  out: "quebec-tax-calculator/index.html",
  lang: "en",
  mode: "add",
  calcOpts: { id: "calculator" },
  title: "Quebec Sales Tax Calculator 2026 (GST 5% + QST 9.975%)",
  desc: "Quebec sales tax calculator 2026: 5% GST + 9.975% QST = 14.975%, so $100 becomes $114.98. Add or remove tax, see GST and QST separately, plus a $10–$1,000 table.",
  h1: "Quebec Sales Tax Calculator (GST + QST) 2026",
  intro: "Quebec sales tax is 14.975%: 5% GST plus 9.975% QST, so $100 becomes $114.98. Type an amount below; switch to “Remove tax” if your price already includes tax.",
  crumbs: [{ name: "Home", href: "/quebec-tax-calculator/" }],
  featureList: ["Add GST and QST (forward)", "Remove GST and QST (reverse)", "GST and QST shown separately", "Rounded to the cent like a receipt"],
  faqs: [
    { q: "How does the Quebec sales tax calculator work?", a: "It multiplies your amount by 5% for the GST and by 9.975% for the QST, rounds each tax to the cent and adds them: $100 → $5.00 GST + $9.98 QST = $114.98. In “Remove tax” mode it divides a tax-included total by 1.14975 instead." },
    { q: "What is the Quebec sales tax rate in 2026?", a: "14.975% in 2026: the 5% federal GST plus the 9.975% Quebec QST, the same rates as in 2025. Multiply a price by 1.14975 to get the total." },
    { q: "What is TVQ in Quebec?", a: "TVQ is the French name of the QST: <i lang=\"fr\">taxe de vente du Québec</i>, Quebec's 9.975% provincial sales tax. On a $100 purchase the TVQ is $9.98." },
    { q: "What are the TPS and TVQ in Quebec?", a: "TPS and TVQ are the French names of the GST and the QST. TPS (<i lang=\"fr\">taxe sur les produits et services</i>) is the 5% federal tax; TVQ (<i lang=\"fr\">taxe de vente du Québec</i>) is the 9.975% provincial tax. Together they make 14.975%." },
    { q: "Is there a Quebec GST calculator for the GST only?", a: "Yes: the GST line in the calculator above shows the 5% GST alone ($100 → $5.00). For a GST-only province such as Alberta, use the <a href=\"/gst-calculator/\">GST calculator</a>." },
    { q: "How do I use a GST QST Quebec calculator to remove tax?", a: `Click “Remove tax” and type the total. The calculator divides it by 1.14975: $57.49 → ${money(EN_EX[2].base, "en")} before tax, with ${money(EN_EX[2].g, "en")} GST and ${money(EN_EX[2].q, "en")} QST included.` },
    { q: "How much is tax on $100 in Quebec?", a: "$14.98: $5.00 of GST and $9.98 of QST, for a total of $114.98." },
    { q: "Is Quebec sales tax 15%?", a: "No, it is 14.975%. Using 15% overstates the tax by 2.5 cents per $100: $1,000 at 15% gives $1,150.00 instead of the correct $1,149.75." },
    { q: "Is the QST charged on top of the GST?", a: "No. Since 2013 the QST is calculated on the price before tax, not on the price plus GST, which is why the two rates simply add up to 14.975%." },
    { q: "What is not taxed in Quebec?", a: "Basic groceries, prescription drugs, most residential rent and many health and education services are zero-rated or exempt. Prepared meals, alcohol, soft drinks and snacks are taxable." }
  ],
  body:
    quickAnswer("en", `<p><b>Price with tax = price × 1.14975.</b> GST = price × 5%, QST = price × 9.975%, each rounded to the cent. $100 → <b>$114.98</b>; ${money(EN_EX[0].base, "en")} → <b>${money(EN_EX[0].total, "en")}</b>. To go backwards, divide by 1.14975.</p><p lang="fr">Version française&nbsp;: <a href="/" hreflang="fr-CA">calcul des taxes 2026 au Québec</a>.</p>`) +
    TRUST_EN +
    `
  <section class="content" aria-labelledby="entable-title">
    <h2 id="entable-title">Quebec sales tax table: $10 to $1,000 with tax</h2>
    <p>Each amount with its GST, QST and total, rounded to the cent the way a cash register does (2026 rates):</p>
${addTable("en", [10, 15, 20, 25, 30, 40, 50, 75, 100, 150, 200, 250, 300, 400, 500, 750, 1000])}
    <p>Have a tax-included price instead? This is the same table read backwards:</p>
${removeTable("en", [10, 20, 50, 100, 114.98, 200, 500, 1000])}
  </section>
  <section class="content" aria-labelledby="tpstvq-title">
    <h2 id="tpstvq-title">What Are TPS and TVQ in Quebec?</h2>
    <p>Quebec receipts are printed in French, so the two sales taxes appear under their French names:</p>
    <table class="data-table">
      <thead><tr><th>On the receipt</th><th>In English</th><th>Rate</th><th>Level</th></tr></thead>
      <tbody>
        <tr><td><b>TPS</b> (taxe sur les produits et services)</td><td>GST, Goods and Services Tax</td><td>5%</td><td>Federal</td></tr>
        <tr><td><b>TVQ</b> (taxe de vente du Québec)</td><td>QST, Quebec Sales Tax</td><td>9.975%</td><td>Provincial</td></tr>
        <tr><td>TPS + TVQ</td><td>Combined sales tax</td><td><b>14.975%</b></td><td></td></tr>
      </tbody>
    </table>
    <p>Unlike Ontario or the Atlantic provinces, Quebec never merged the two into an HST. Both taxes are applied to the same price before tax, and in Quebec Revenu Québec administers both for most businesses. A registered business prints its GST number (ending in RT) and its QST number (ending in TQ) on the receipt. More background: <a href="/what-is-the-tax-in-quebec/">what is the tax in Quebec?</a> and <a href="/quebec-hst-pst/">does Quebec have HST or PST?</a></p>
    <p class="note">Rates checked 2026-12-02 against <a href="https://www.revenuquebec.ca/en/businesses/consumption-taxes/gsthst-and-qst/" rel="noopener">Revenu Québec (GST/HST and QST)</a> and the <a href="https://www.canada.ca/en/revenue-agency/services/tax/businesses/topics/gst-hst-businesses/charge-collect-which-rate/calculator.html" rel="noopener">Canada Revenue Agency GST/HST rates</a>.</p>
  </section>
  <section class="content" aria-labelledby="hand-title">
    <h2 id="hand-title">How to Calculate Quebec Sales Tax by Hand</h2>
    <p>You need three multiplications and one addition. Worked example on a $1,250 laptop:</p>
    <ol>
      <li>GST: $1,250.00 × 0.05 = <b>${money(EN_EX[1].g, "en")}</b></li>
      <li>QST: $1,250.00 × 0.09975 = $124.6875, rounded to the cent: <b>${money(EN_EX[1].q, "en")}</b></li>
      <li>Total: $1,250.00 + ${money(EN_EX[1].g, "en")} + ${money(EN_EX[1].q, "en")} = <b>${money(EN_EX[1].total, "en")}</b></li>
    </ol>
    <div class="formula">Total with tax = price × 1.14975
Price before tax = total ÷ 1.14975
Tax only = price × 0.14975</div>
    <p>Shortcut for mental math: add 10%, then half of that 10% again (15%), then take off a quarter of a cent per dollar. On $80: $8 + $4 = $12, minus $0.02 = $11.98 of tax, so <b>$91.98</b>.</p>
    <p>Going backwards, never subtract 14.975% from a total: tax was added to the smaller price, so you must divide. $229.95 ÷ 1.14975 = ${money(EN_EX[3].base, "en")} (GST ${money(EN_EX[3].g, "en")}, QST ${money(EN_EX[3].q, "en")}). The <a href="/reverse-tax-calculator-quebec/">reverse tax calculator</a> has a full table of totals.</p>
  </section>
  <section class="content" aria-labelledby="prov-title">
    <h2 id="prov-title">Quebec vs Ontario vs Other Provinces</h2>
    <p>Quebec's 14.975% sits near the top of Canadian sales tax rates: higher than Ontario's 13% HST, lower than the 15% HST in New Brunswick, PEI and Newfoundland and Labrador. On a $100 purchase:</p>
${provinceTable("en")}
    <ul class="benefits">
      <li>Ontario (13% HST): <a href="/ontario-sales-tax-calculator/">Ontario sales tax calculator</a></li>
      <li>Atlantic provinces (14% or 15% HST): <a href="/hst-calculator/">HST calculator</a></li>
      <li>British Columbia, Saskatchewan, Manitoba (GST + PST): <a href="/gst-pst-calculator/">GST PST calculator</a></li>
      <li>Alberta and the territories (5% GST only): <a href="/gst-calculator/">GST calculator</a></li>
      <li>Every province in one tool: <a href="/canada-sales-tax-calculator/">Canada sales tax calculator</a></li>
    </ul>
    <p>Buying online from another province? The seller charges the tax of the province where the item is delivered, so a Quebec address pays 14.975%. Staying in a Montreal hotel adds the 3.5% lodging tax: see <a href="/montreal-sales-tax/">Montreal sales tax</a>.</p>
  </section>`
});

// 5. /taux-tps-tvq-quebec/ (FR)
pages.push({
  url: "/taux-tps-tvq-quebec/",
  out: "taux-tps-tvq-quebec/index.html",
  lang: "fr",
  mode: "add",
  pair: ["/taux-tps-tvq-quebec/", "/quebec-tax-rate/"],
  title: "Taux TPS TVQ Québec 2026 : 5 % + 9,975 % = 14,975 %",
  desc: "Taux de taxes au Québec en 2026 : TPS 5 % + TVQ 9,975 % = 14,975 %. 100 $ avant taxes = 114,98 $. Comparaison avec l'Ontario (TVH 13 %) et les autres provinces.",
  h1: "Taux TPS TVQ Québec",
  intro:
    "Consultez les taux courants de TPS et de TVQ au Québec et calculez instantanément les taxes sur un montant.",
  crumbs: [{ name: "Accueil", href: "/" }, { name: "Taux TPS TVQ Québec", href: "/taux-tps-tvq-quebec/" }],
  faqs: [...FAQ_TAUX,
    { q: "Les taxes sont-elles plus élevées au Québec qu'en Ontario?", a: "Oui. Le taux combiné du Québec (14,975&nbsp;%) dépasse d'environ 2 points la TVH de 13&nbsp;% de l'Ontario. Sur 100&nbsp;$, on paie 114,98&nbsp;$ au Québec et 113,00&nbsp;$ en Ontario." },
    { q: "Y a-t-il une TVH au Québec?", a: "Non. Le Québec applique deux taxes distinctes, la TPS (5&nbsp;%) et la TVQ (9,975&nbsp;%). La TVH est utilisée en Ontario et dans les provinces de l'Atlantique." }],
  body:
    quickAnswer("fr", "<p>Au Québec, le taux de taxes est de <b>14,975&nbsp;%</b>&nbsp;: <b>TPS 5&nbsp;%</b> (fédérale) + <b>TVQ 9,975&nbsp;%</b> (provinciale). Multipliez un prix par <b>1,14975</b> pour obtenir le total&nbsp;: 100&nbsp;$ avant taxes = <b>114,98&nbsp;$</b>. Les taux sont inchangés en 2026.</p>") +
    TRUST_FR +
    `
  <section class="content" aria-labelledby="rates-title">
    <h2 id="rates-title">Taux de taxes au Québec en ${UPDATED_YEAR}</h2>
    <p>Au Québec, deux taxes s'appliquent sur la plupart des produits et services taxables&nbsp;: la TPS (taxe fédérale) et la TVQ (taxe provinciale).</p>
    <ul class="benefits">
      <li>TPS&nbsp;: 5&nbsp;%</li>
      <li>TVQ&nbsp;: 9,975&nbsp;%</li>
      <li>Taux combiné&nbsp;: 14,975&nbsp;%</li>
    </ul>
    <h2>Comment les taux s'appliquent</h2>
    <p>La TVQ de 9,975&nbsp;% est calculée sur le prix de vente avant taxes, et non sur la TPS. Le taux combiné de 14,975&nbsp;% sert d'estimation rapide du total des taxes.</p>
    <h2>TPS et TVQ sur des montants courants</h2>
${addTable("fr", [1, 5, 10, 20, 25, 50, 75, 100, 200, 500, 1000, 5000])}
    <h2>Taux de taxes de vente par province (2026)</h2>
${provinceTable("fr")}
    <h2>Calculer un montant</h2>
    <p>Entrez un montant ci-dessus pour voir la TPS, la TVQ et le total. Pour retirer les taxes d'un prix, utilisez le <a href="/calcul-taxe-inverse-quebec/">calcul de taxe inverse</a>.</p>
    <h2>Vous cherchez le taux d'impôt sur le revenu?</h2>
    <p>L'impôt sur le revenu est distinct des taxes de vente&nbsp;: au Québec, il va de 14&nbsp;% à 25,75&nbsp;% en 2026, plus l'impôt fédéral. Voyez les <a href="/tranches-imposition-quebec/">tranches d'imposition 2026</a> ou le <a href="/calcul-impot-quebec/">calcul d'impôt Québec</a>.</p>
    <p class="note">Dernière mise à jour&nbsp;: ${UPDATED_YEAR}.</p>
  </section>`
});

// 8. /calcul-salaire-net-quebec/ (FR) — net-pay (brut → net) calculator
pages.push({
  url: "/calcul-salaire-net-quebec/",
  out: "calcul-salaire-net-quebec/index.html",
  pair: ["/calcul-salaire-net-quebec/", "/quebec-income-tax-calculator/"],
  lang: "fr",
  showCalc: false,
  extraJs: ["/assets/js/salary.js"],
  featureList: ["Salaire brut en net", "Impôt fédéral et du Québec", "RRQ, assurance-emploi et RQAP", "Net par période de paie"],
  title: "Calcul Salaire Net Québec 2026 : 60 000 $ brut = 45 857 $ net",
  desc: "Calculez votre salaire net au Québec à partir du brut (taux 2026). Impôt fédéral et provincial, RRQ, assurance-emploi et RQAP, net par mois ou par paie.",
  h1: "Calcul salaire net Québec",
  intro:
    "Entrez votre salaire brut et obtenez votre salaire net au Québec : impôt fédéral et provincial, RRQ, assurance-emploi et RQAP, avec le net par période de paie.",
  crumbs: [{ name: "Accueil", href: "/" }, { name: "Calcul salaire net Québec", href: "/calcul-salaire-net-quebec/" }],
  faqs: [
    { q: "Comment passer du salaire brut au salaire net au Québec?", a: "On soustrait du salaire brut l'impôt fédéral, l'impôt du Québec, la cotisation au RRQ (Régime de rentes du Québec), l'assurance-emploi et le RQAP. Ce qui reste est le salaire net, c'est-à-dire le montant déposé sur votre paie." },
    { q: "Quelles retenues sont prélevées sur la paie au Québec en 2026?", a: "Cinq retenues principales&nbsp;: l'impôt fédéral, l'impôt du Québec, le RRQ (6,3&nbsp;% jusqu'à 74&nbsp;600&nbsp;$, plus 4&nbsp;% jusqu'à 85&nbsp;000&nbsp;$), l'assurance-emploi (1,30&nbsp;% jusqu'à 68&nbsp;900&nbsp;$) et le RQAP (0,430&nbsp;% jusqu'à 103&nbsp;000&nbsp;$)." },
    { q: "Le calcul du salaire net est-il exact?", a: "C'est une estimation fiable pour un particulier salarié avec les crédits de base. Le montant réel peut varier selon vos crédits, déductions (REER, pension), avantages imposables ou votre situation familiale." },
    { q: "Quel est le salaire net de 60 000 $ au Québec?", a: "Pour un salaire brut de 60&nbsp;000&nbsp;$ en 2026, le salaire net est d'environ 45&nbsp;857&nbsp;$ par année, soit près de 3&nbsp;821&nbsp;$ par mois, après un total de retenues d'environ 23,6&nbsp;%." },
    { q: "Pourquoi l'assurance-emploi est-elle plus basse au Québec?", a: "Parce que le Québec administre son propre régime parental (le RQAP). Le taux d'assurance-emploi y est donc réduit (1,30&nbsp;% en 2026) et une cotisation distincte au RQAP s'ajoute." }
  ],
  body:
    salaryCard("fr") +
    `
  <div class="card info-card">
    <div class="rate-pills">
      <span class="pill">RRQ <b>6,3&nbsp;%</b></span>
      <span class="pill">Assurance-emploi <b>1,30&nbsp;%</b></span>
      <span class="pill">RQAP <b>0,430&nbsp;%</b></span>
    </div>
    <p>Au Québec, votre salaire brut est réduit par l'impôt fédéral, l'impôt provincial et trois cotisations sociales (RRQ, assurance-emploi, RQAP). Le calculateur applique les paramètres 2026 et estime le net déposé sur votre paie.</p>
    <span class="updated">Taux 2026 — Dernière mise à jour&nbsp;: ${UPDATED_YEAR}</span>
  </div>
  <section class="content" aria-labelledby="how-net">
    <h2 id="how-net">Comment passer du salaire brut au salaire net</h2>
    <p>Le salaire net est ce qu'il reste du salaire brut une fois retirées les retenues obligatoires. Au Québec, on soustrait l'impôt fédéral, l'impôt du Québec, la cotisation au RRQ, l'assurance-emploi (AE) et le RQAP.</p>
    <h2>Ce qui est retenu sur votre paie en 2026</h2>
    <ul class="benefits">
      <li>Impôt fédéral — barème de 14&nbsp;% à 33&nbsp;%, moins l'abattement du Québec (16,5&nbsp;%)</li>
      <li>Impôt du Québec — barème de 14&nbsp;% à 25,75&nbsp;%</li>
      <li>RRQ — 6,3&nbsp;% sur le salaire entre 3&nbsp;500&nbsp;$ et 74&nbsp;600&nbsp;$, puis 4&nbsp;% jusqu'à 85&nbsp;000&nbsp;$</li>
      <li>Assurance-emploi — 1,30&nbsp;% jusqu'à 68&nbsp;900&nbsp;$ (taux réduit du Québec)</li>
      <li>RQAP — 0,430&nbsp;% jusqu'à 103&nbsp;000&nbsp;$</li>
    </ul>
    <h2>Salaire net selon le salaire brut (2026)</h2>
    <p>Estimations annuelles pour un particulier salarié au Québec avec les crédits de base&nbsp;:</p>
    <table class="data-table">
      <thead><tr><th>Salaire brut</th><th>Salaire net</th><th>Net / mois</th><th>Retenues</th></tr></thead>
      <tbody>
        <tr><td>30 000&nbsp;$</td><td>25 595&nbsp;$</td><td>2 133&nbsp;$</td><td>14,7&nbsp;%</td></tr>
        <tr><td>40 000&nbsp;$</td><td>32 429&nbsp;$</td><td>2 702&nbsp;$</td><td>18,9&nbsp;%</td></tr>
        <tr><td>50 000&nbsp;$</td><td>39 264&nbsp;$</td><td>3 272&nbsp;$</td><td>21,5&nbsp;%</td></tr>
        <tr><td>60 000&nbsp;$</td><td>45 857&nbsp;$</td><td>3 821&nbsp;$</td><td>23,6&nbsp;%</td></tr>
        <tr><td>75 000&nbsp;$</td><td>54 627&nbsp;$</td><td>4 552&nbsp;$</td><td>27,2&nbsp;%</td></tr>
        <tr><td>100 000&nbsp;$</td><td>70 262&nbsp;$</td><td>5 855&nbsp;$</td><td>29,7&nbsp;%</td></tr>
      </tbody>
    </table>
    <h2>Ce que l'estimation ne comprend pas</h2>
    <p>Le calcul suppose un revenu d'emploi seul et les crédits personnels de base. Il ne tient pas compte des cotisations REER ou de régime de retraite, des avantages imposables, des crédits familiaux, des revenus d'autres sources ni des situations particulières. Pour un calcul officiel, consultez Revenu Québec et l'Agence du revenu du Canada.</p>
    <h2>Calculer les taxes plutôt que le salaire</h2>
    <p>Vous cherchez plutôt à calculer les taxes de vente? Utilisez le <a href="/">calcul TPS TVQ</a> ou le <a href="/">calculateur de taxes Québec</a>.</p>
  </section>`
});


// EN reverse — "reverse tax calculator quebec" cluster (~3,850 searches/month, KD 2–21)
pages.push({
  url: "/reverse-tax-calculator-quebec/",
  modified: "2026-11-28",
  out: "reverse-tax-calculator-quebec/index.html",
  pair: ["/calcul-taxe-inverse-quebec/", "/reverse-tax-calculator-quebec/"],
  lang: "en",
  mode: "remove",
  title: "Reverse Tax Calculator Quebec 2026: Remove GST + QST (÷ 1.14975)",
  desc: "Reverse Quebec sales tax: divide the tax-included price by 1.14975. $114.98 = $100 before tax + $5.00 GST + $9.98 QST. Free reverse GST/QST calculator with a table of common totals.",
  h1: "Reverse Tax Calculator Quebec",
  intro: "Enter a price that already includes tax and get the amount before tax, plus the GST and QST it contains.",
  crumbs: [{ name: "Home", href: "/quebec-tax-calculator/" }, { name: "Reverse Tax Calculator Quebec", href: "/reverse-tax-calculator-quebec/" }],
  faqs: [
    { q: "How do you reverse calculate Quebec sales tax?", a: "Divide the tax-included price by 1.14975. The result is the price before tax; 5% of it is the GST and 9.975% of it is the QST." },
    { q: "What is the price before tax of $50 in Quebec?", a: "$50 ÷ 1.14975 = $43.49 before tax, with $2.17 of GST and $4.34 of QST included." },
    { q: "What percentage of a Quebec price is tax?", a: "About 13.02% of a tax-included price is tax (14.975 ÷ 114.975). Taking 14.975% off the total is a common mistake that gives too low a number." },
    { q: "Why is my reverse calculation off by a cent?", a: "Each tax is rounded to the cent on the original bill, so working backwards can differ by a cent or two from the shelf price." },
    { q: "Does the reverse calculator work for HST provinces?", a: "No. It uses Quebec's GST (5%) and QST (9.975%). HST provinces use one harmonized rate, for example 13% in Ontario. Use the <a href=\"/canada-sales-tax-calculator/\">Canada sales tax calculator</a> for other provinces." },
    { q: "How do I find only the QST included in a price?", a: "Multiply the tax-included price by 9.975 ÷ 114.975 (about 8.676%). For the GST only, multiply by 5 ÷ 114.975 (about 4.349%)." }
  ],
  body:
    quickAnswer("en", "<p>To take tax out of a Quebec price, <b>divide the total by 1.14975</b>. Example: $114.98 ÷ 1.14975 = <b>$100.00 before tax</b>, which includes $5.00 GST and $9.98 QST. About 13% of any tax-included Quebec price is tax.</p><p lang=\"fr\">Version française&nbsp;: <a href=\"/calcul-taxe-inverse-quebec/\" hreflang=\"fr-CA\">calcul taxes inversé Québec 2026 (total ÷ 1,14975)</a>.</p>") +
    TRUST_EN +
    `
  <section class="content" aria-labelledby="rev-en-table">
    <h2 id="rev-en-table">Price before tax for common Quebec totals</h2>
    <p>GST and QST included in each total, using 2026 rates and rounded to the cent:</p>
${removeTable("en", [1, 5, 10, 20, 25, 50, 75, 100, 114.98, 150, 200, 250, 500, 1000, 1500, 2000, 5000, 10000])}
    <h2>Reverse GST/QST formula</h2>
    <div class="formula">Price before tax = total ÷ 1.14975
GST included = price before tax × 5%
QST included = price before tax × 9.975%</div>
    <h2>Reverse vs forward: which do you need?</h2>
    <p>Use reverse when you have a receipt or a price that already includes tax and need the amount before tax, for an expense report, a bookkeeping entry or an input tax credit claim. To add tax to a price, use the <a href="/quebec-tax-calculator/">Quebec sales tax calculator</a>.</p>
    <h2>Why not just subtract 14.975%?</h2>
    <p>Tax was added on the price before tax, so it must be removed by dividing. On $114.98, subtracting 14.975% gives $97.76, which is $2.24 too low. Dividing by 1.14975 gives the correct $100.00.</p>
    <h2>Finding only the GST or the QST in a price</h2>
    <ul class="benefits">
      <li>GST included = total × 5 ÷ 114.975 (≈ 4.349%)</li>
      <li>QST included = total × 9.975 ÷ 114.975 (≈ 8.676%)</li>
      <li>All tax included = total × 14.975 ÷ 114.975 (≈ 13.025%)</li>
    </ul>
    <p>Useful for receipts, expense reports and input tax credit claims if you're self-employed. Version française&nbsp;: <a href="/calcul-taxe-inverse-quebec/" hreflang="fr-CA" lang="fr">calcul taxes inversé Québec</a>.</p>
  </section>`
});

// EN income tax — "quebec income tax calculator" cluster (~8,300 searches/month)
pages.push({
  url: "/quebec-income-tax-calculator/",
  out: "quebec-income-tax-calculator/index.html",
  pair: ["/calcul-salaire-net-quebec/", "/quebec-income-tax-calculator/"],
  lang: "en",
  showCalc: false,
  extraJs: ["/assets/js/salary.js"],
  featureList: ["Gross to net pay", "Federal and Quebec income tax", "QPP, EI and QPIP", "Net pay per pay period"],
  title: "Quebec Income Tax Calculator 2026: $60,000 Salary = $45,857 Net",
  desc: "Quebec income tax calculator for 2026: enter your salary to see federal and Quebec tax, QPP, EI and QPIP, and your take-home pay per year, month or paycheque.",
  h1: "Quebec Income Tax Calculator 2026",
  intro: "Enter your gross salary to estimate federal and Quebec income tax, payroll deductions and your take-home pay.",
  crumbs: [{ name: "Home", href: "/quebec-tax-calculator/" }, { name: "Quebec Income Tax Calculator", href: "/quebec-income-tax-calculator/" }],
  faqs: [
    { q: "How much tax do I pay on $60,000 in Quebec?", a: "On a $60,000 salary in 2026, total deductions (federal and Quebec income tax, QPP, EI and QPIP) are about $14,143, leaving roughly $45,857 a year, or $3,821 a month." },
    { q: "Why does Quebec have two income tax returns?", a: "Quebec collects its own provincial income tax through Revenu Québec, so residents file a federal return with the CRA and a provincial return (TP-1) with Revenu Québec." },
    { q: "What is the Quebec abatement?", a: "Quebec residents get a 16.5% reduction of basic federal tax, because Quebec funds some programs that the federal government funds elsewhere." },
    { q: "What payroll deductions come off a Quebec paycheque?", a: "Federal income tax, Quebec income tax, the Quebec Pension Plan (QPP), Employment Insurance at Quebec's reduced rate, and the Quebec Parental Insurance Plan (QPIP)." },
    { q: "Is this calculator exact?", a: "It is an estimate for a single salaried employee with basic credits. RRSP contributions, pension plans, taxable benefits and family credits change the real amount." }
  ],
  body:
    quickAnswer("en", "<p>On a <b>$60,000</b> salary in Quebec in 2026, you take home about <b>$45,857</b> a year ($3,821 a month) after federal and Quebec income tax, QPP, EI and QPIP: about 23.6% in deductions.</p>") +
    salaryCard("en") +
    `
  <div class="card info-card">
    <div class="rate-pills">
      <span class="pill">QPP <b>6.3%</b></span>
      <span class="pill">EI <b>1.30%</b></span>
      <span class="pill">QPIP <b>0.430%</b></span>
    </div>
    <p>Quebec residents pay federal tax (reduced by the 16.5% Quebec abatement), Quebec income tax, and three payroll contributions. The calculator uses 2026 parameters.</p>
    <span class="updated">2026 rates</span>
  </div>
  <section class="content" aria-labelledby="inc-table">
    <h2 id="inc-table">Take-home pay by salary in Quebec (2026)</h2>
    <table class="data-table">
      <thead><tr><th>Gross salary</th><th>Take-home pay</th><th>Per month</th><th>Deductions</th></tr></thead>
      <tbody>
        <tr><td>$30,000</td><td>$25,595</td><td>$2,133</td><td>14.7%</td></tr>
        <tr><td>$40,000</td><td>$32,429</td><td>$2,702</td><td>18.9%</td></tr>
        <tr><td>$50,000</td><td>$39,264</td><td>$3,272</td><td>21.5%</td></tr>
        <tr><td>$60,000</td><td>$45,857</td><td>$3,821</td><td>23.6%</td></tr>
        <tr><td>$75,000</td><td>$54,627</td><td>$4,552</td><td>27.2%</td></tr>
        <tr><td>$100,000</td><td>$70,262</td><td>$5,855</td><td>29.7%</td></tr>
      </tbody>
    </table>
    <h2>2026 Quebec payroll contributions</h2>
    <ul class="benefits">
      <li>QPP: 6.3% on earnings between $3,500 and $74,600, then 4% up to $85,000</li>
      <li>Employment Insurance: 1.30% up to $68,900 (Quebec's reduced rate)</li>
      <li>QPIP: 0.430% up to $103,000</li>
      <li>Federal tax: brackets from 14% to 33%, less the 16.5% Quebec abatement</li>
      <li>Quebec tax: brackets from 14% to 25.75%</li>
    </ul>
    <h2>What the estimate leaves out</h2>
    <p>It assumes employment income only and basic personal credits. RRSP or pension contributions, taxable benefits, family credits and other income change the result. For official figures, see Revenu Québec and the Canada Revenue Agency.</p>
    <p>Income tax is separate from the 14.975% sales tax you pay at the till: for prices, use the <a href="/quebec-tax-calculator/">Quebec sales tax calculator</a>.</p>
  </section>`
});

// Welcome tax FR — "taxe de bienvenue" / "welcome tax" (KD 4–9)
const WT_PRICES = [200000, 250000, 300000, 350000, 400000, 450000, 500000, 600000, 750000, 1000000, 1500000];
pages.push({
  url: "/calcul-taxe-de-bienvenue-quebec/",
  out: "calcul-taxe-de-bienvenue-quebec/index.html",
  pair: ["/calcul-taxe-de-bienvenue-quebec/", "/quebec-welcome-tax-calculator/"],
  lang: "fr",
  showCalc: false,
  extraJs: ["/assets/js/welcome.js"],
  featureList: ["Droits de mutation 2026", "Barèmes Montréal et Ville de Québec", "Crédit premier acheteur"],
  title: `Calcul Taxe de Bienvenue Québec 2026 : 500 000 $ = ${Math.round(welcomeTax(500000, WT.standard)).toLocaleString("fr-CA")} $`,
  desc: "Calculez la taxe de bienvenue 2026 au Québec : 0,5 % jusqu'à 62 900 $, 1 % jusqu'à 315 000 $, 1,5 % au-delà. Barèmes de Montréal et de Québec et crédit premier acheteur.",
  h1: "Calcul de la taxe de bienvenue au Québec (2026)",
  intro: "Entrez le prix d'achat pour obtenir les droits de mutation 2026, selon le barème provincial, de Montréal ou de la Ville de Québec, et le crédit pour premier acheteur.",
  crumbs: [{ name: "Accueil", href: "/" }, { name: "Calcul taxe de bienvenue", href: "/calcul-taxe-de-bienvenue-quebec/" }],
  faqs: [
    { q: "Comment calculer la taxe de bienvenue en 2026?", a: "On applique 0,5&nbsp;% sur les premiers 62&nbsp;900&nbsp;$, 1&nbsp;% de 62&nbsp;900&nbsp;$ à 315&nbsp;000&nbsp;$ et 1,5&nbsp;% au-delà, sur le plus élevé du prix d'achat ou de la valeur au rôle." },
    { q: "Combien coûte la taxe de bienvenue sur une maison de 500 000 $?", a: `Environ ${Math.round(welcomeTax(500000, WT.standard)).toLocaleString("fr-CA")}&nbsp;$ selon le barème provincial 2026, le même montant à Montréal et à Québec, car leurs taux plus élevés commencent au-delà de 500&nbsp;000&nbsp;$ ou 552&nbsp;300&nbsp;$.` },
    { q: "La taxe de bienvenue est-elle remboursée aux premiers acheteurs?", a: "Oui, depuis 2026&nbsp;: un crédit d'impôt remboursable couvre 100&nbsp;% des premiers 5&nbsp;000&nbsp;$ de droits et 25&nbsp;% des 3&nbsp;500&nbsp;$ suivants, jusqu'à 5&nbsp;875&nbsp;$, pour une propriété de moins de 1&nbsp;M$." },
    { q: "Quand paie-t-on la taxe de bienvenue?", a: "La municipalité envoie le compte quelques semaines ou mois après l'inscription de l'acte de vente. Elle est généralement payable dans les 30 jours." },
    { q: "Pourquoi Montréal est-elle plus chère?", a: "Montréal ajoute des tranches au-delà de 552&nbsp;300&nbsp;$&nbsp;: 2&nbsp;%, 2,5&nbsp;%, 3,5&nbsp;% puis 4&nbsp;% au-delà de 3&nbsp;113&nbsp;000&nbsp;$." }
  ],
  body:
    quickAnswer("fr", `<p>En 2026, la taxe de bienvenue est de <b>0,5&nbsp;%</b> jusqu'à 62&nbsp;900&nbsp;$, <b>1&nbsp;%</b> jusqu'à 315&nbsp;000&nbsp;$ et <b>1,5&nbsp;%</b> au-delà. Sur une propriété de 500&nbsp;000&nbsp;$, c'est <b>${money(welcomeTax(500000, WT.standard), "fr")}</b>. Les premiers acheteurs peuvent récupérer jusqu'à 5&nbsp;875&nbsp;$.</p>`) +
    welcomeCard("fr") +
    `
  <section class="content" aria-labelledby="wt-table">
    <h2 id="wt-table">Taxe de bienvenue selon le prix (2026)</h2>
${welcomeTable("fr", WT_PRICES)}
    <h2>Barème 2026 des droits de mutation</h2>
    <ul class="benefits">
      <li>0,5&nbsp;% sur la tranche jusqu'à 62&nbsp;900&nbsp;$</li>
      <li>1&nbsp;% de 62&nbsp;900&nbsp;$ à 315&nbsp;000&nbsp;$</li>
      <li>1,5&nbsp;% au-delà de 315&nbsp;000&nbsp;$ (barème provincial)</li>
      <li>Montréal&nbsp;: 2&nbsp;% de 552&nbsp;300&nbsp;$ à 1&nbsp;104&nbsp;700&nbsp;$, 2,5&nbsp;% jusqu'à 2&nbsp;136&nbsp;500&nbsp;$, 3,5&nbsp;% jusqu'à 3&nbsp;113&nbsp;000&nbsp;$, 4&nbsp;% au-delà</li>
      <li>Ville de Québec&nbsp;: 2,5&nbsp;% de 500&nbsp;000&nbsp;$ à 750&nbsp;000&nbsp;$, 3&nbsp;% au-delà</li>
    </ul>
    <p>Sources&nbsp;: Québec.ca (droits sur les mutations immobilières), montreal.ca, ville.quebec.qc.ca. D'autres villes, comme Laval, peuvent aussi avoir des taux plus élevés au-delà de 500&nbsp;000&nbsp;$&nbsp;: vérifiez auprès de votre municipalité. En 2027, les tranches passent à 64&nbsp;400&nbsp;$ et 322&nbsp;600&nbsp;$.</p>
  </section>`
});

pages.push({
  url: "/quebec-welcome-tax-calculator/",
  out: "quebec-welcome-tax-calculator/index.html",
  pair: ["/calcul-taxe-de-bienvenue-quebec/", "/quebec-welcome-tax-calculator/"],
  lang: "en",
  showCalc: false,
  extraJs: ["/assets/js/welcome.js"],
  featureList: ["2026 land transfer duties", "Montreal and Quebec City scales", "First-time buyer credit"],
  title: `Quebec Welcome Tax Calculator 2026: $500,000 Home = $${Math.round(welcomeTax(500000, WT.standard)).toLocaleString("en-CA")}`,
  desc: "Calculate Quebec's 2026 welcome tax (land transfer duties): 0.5% to $62,900, 1% to $315,000, 1.5% above, plus Montreal and Quebec City scales and the first-buyer credit.",
  h1: "Quebec Welcome Tax Calculator (2026)",
  intro: "Enter the purchase price to get 2026 transfer duties on the provincial, Montreal or Quebec City scale, and the first-time buyer credit.",
  crumbs: [{ name: "Home", href: "/quebec-tax-calculator/" }, { name: "Quebec Welcome Tax Calculator", href: "/quebec-welcome-tax-calculator/" }],
  faqs: [
    { q: "How is the welcome tax calculated in Quebec?", a: "In 2026: 0.5% on the first $62,900, 1% from $62,900 to $315,000 and 1.5% above, applied to the higher of the purchase price or the assessed value." },
    { q: "How much is the welcome tax on a $500,000 house?", a: `About $${Math.round(welcomeTax(500000, WT.standard)).toLocaleString("en-CA")} on the 2026 provincial scale. Montreal and Quebec City give the same amount at $500,000 because their higher rates start above $552,300 and $500,000.` },
    { q: "Do first-time buyers get the welcome tax back?", a: "Since 2026, a refundable tax credit repays 100% of the first $5,000 of duties and 25% of the next $3,500, up to $5,875, for homes under $1 million." },
    { q: "When do you pay the welcome tax?", a: "The municipality sends the bill a few weeks or months after the deed is registered; it is usually due within 30 days." },
    { q: "Is the welcome tax the same as land transfer tax?", a: "Yes. \"Welcome tax\" is the common name for Quebec's duties on transfers of immovables (droits de mutation), paid to the municipality." }
  ],
  body:
    quickAnswer("en", `<p>In 2026, Quebec's welcome tax is <b>0.5%</b> up to $62,900, <b>1%</b> up to $315,000 and <b>1.5%</b> above. On a $500,000 home that's <b>${money(welcomeTax(500000, WT.standard), "en")}</b>. First-time buyers can get up to $5,875 back.</p>`) +
    welcomeCard("en") +
    `
  <section class="content" aria-labelledby="wt-en-table">
    <h2 id="wt-en-table">Welcome tax by home price (2026)</h2>
${welcomeTable("en", WT_PRICES)}
    <h2>2026 brackets</h2>
    <ul class="benefits">
      <li>0.5% on the portion up to $62,900</li>
      <li>1% from $62,900 to $315,000</li>
      <li>1.5% above $315,000 (provincial scale)</li>
      <li>Montreal: 2% from $552,300 to $1,104,700, 2.5% to $2,136,500, 3.5% to $3,113,000, 4% above</li>
      <li>Quebec City: 2.5% from $500,000 to $750,000, 3% above</li>
    </ul>
    <p>Sources: Québec.ca (transfer duties), montreal.ca, ville.quebec.qc.ca. Other cities such as Laval may also charge higher rates above $500,000; check with your municipality. In 2027 the brackets rise to $64,400 and $322,600.</p>
    <p>The welcome tax is not a sales tax: a resale home carries no GST or QST, but a newly built one does. For GST + QST on a price, use the <a href="/quebec-tax-calculator/">Quebec sales tax calculator</a>.</p>
  </section>`
});

// ---------- FR: /tranches-imposition-quebec/ ----------
pages.push({
  url: "/tranches-imposition-quebec/",
  out: "tranches-imposition-quebec/index.html",
  pair: ["/tranches-imposition-quebec/", "/quebec-tax-brackets/"],
  lang: "fr",
  showCalc: false,
  extraJs: ["/assets/js/salary.js"],
  featureList: ["Tranches d'imposition du Québec 2026", "Tranches fédérales 2026", "Taux marginal combiné", "Calcul de l'impôt selon le salaire"],
  title: `Tranches d'imposition Québec 2026 : 14 % à 25,75 % (${pct(TOP_COMBINED, "fr").replace("&nbsp;", " ")} combiné)`,
  desc: `Tranches d'imposition 2026 au Québec : 14 % jusqu'à ${num(QC_BR[0][0], "en").replace(/,/g, " ")} $, 19 %, 24 % et 25,75 % au-delà de ${num(QC_BR[2][0], "en").replace(/,/g, " ")} $. Tranches fédérales, taux marginal combiné et calculateur.`,
  h1: "Tranches d'imposition Québec 2026",
  intro: "Les tranches et taux d'imposition 2026 du Québec et du fédéral, le taux marginal combiné pour un résident du Québec, et l'impôt réel selon votre revenu.",
  crumbs: [{ name: "Accueil", href: "/" }, { name: "Tranches d'imposition Québec", href: "/tranches-imposition-quebec/" }],
  faqs: [
    { q: "Quelles sont les tranches d'imposition au Québec en 2026?", a: `14&nbsp;% jusqu'à ${mInt(QC_BR[0][0], "fr")}, 19&nbsp;% de ${mInt(QC_BR[0][0], "fr")} à ${mInt(QC_BR[1][0], "fr")}, 24&nbsp;% de ${mInt(QC_BR[1][0], "fr")} à ${mInt(QC_BR[2][0], "fr")} et 25,75&nbsp;% au-delà. S'y ajoute l'impôt fédéral, réduit de 16,5&nbsp;% pour les résidents du Québec.` },
    { q: "Quel est mon taux marginal à 60 000 $ au Québec?", a: `${pct(combinedRate(60000), "fr")} en 2026&nbsp;: ${pct(rateAt(FED_BR, 60000) * (1 - ABATE), "fr")} au fédéral (après abattement) et ${pct(rateAt(QC_BR, 60000), "fr")} au Québec. Chaque dollar gagné de plus est imposé à ce taux, mais pas votre revenu entier.` },
    { q: "Est-ce que tout mon revenu est imposé au taux de ma tranche?", a: "Non. Chaque taux ne s'applique qu'à la portion du revenu comprise dans sa tranche. Passer dans une tranche supérieure n'augmente l'impôt que sur les dollars au-dessus du seuil." },
    { q: "Quelle est la différence entre taux marginal et taux effectif?", a: `Le taux marginal s'applique à votre prochain dollar de revenu. Le taux effectif est l'impôt total divisé par le revenu. À 60&nbsp;000&nbsp;$, le taux marginal est de ${pct(combinedRate(60000), "fr")} alors que le taux effectif n'est que d'environ ${pct(S60.tax / 60000, "fr", 1)}.` },
    { q: "Quel est le revenu minimum imposable au Québec?", a: `Grâce au montant personnel de base (${mInt(TAXP.quebec.bpa, "fr")} au Québec, ${mInt(TAXP.federal.bpaMax, "fr")} au fédéral) et aux crédits pour cotisations, un salarié ne paie pas d'impôt du Québec avant environ ${mInt(QC_START, "fr")} de salaire, ni d'impôt fédéral avant environ ${mInt(FED_START, "fr")}.` },
    { q: "Qu'est-ce que l'abattement du Québec?", a: "Les résidents du Québec obtiennent une réduction de 16,5&nbsp;% de leur impôt fédéral de base, parce que le Québec finance lui-même certains programmes. C'est pourquoi le taux fédéral effectif de la première tranche est de 11,69&nbsp;% plutôt que 14&nbsp;%." }
  ],
  body:
    quickAnswer("fr", `<p>En 2026, l'impôt du Québec compte <b>4 tranches</b>&nbsp;: <b>14&nbsp;%</b> jusqu'à ${mInt(QC_BR[0][0], "fr")}, <b>19&nbsp;%</b> jusqu'à ${mInt(QC_BR[1][0], "fr")}, <b>24&nbsp;%</b> jusqu'à ${mInt(QC_BR[2][0], "fr")} et <b>25,75&nbsp;%</b> au-delà. Avec le fédéral, le taux marginal combiné va de <b>${pct(combinedBands()[0].total, "fr")}</b> à <b>${pct(TOP_COMBINED, "fr")}</b>. Sur 60&nbsp;000&nbsp;$, l'impôt total est d'environ <b>${mInt(S60.tax, "fr")}</b> (${pct(S60.tax / 60000, "fr", 1)}).</p>`) +
    `
  <section class="content" aria-labelledby="br-qc">
    <h2 id="br-qc">Tranches d'imposition du Québec 2026</h2>
${bracketTable("fr", QC_BR, "Taux du Québec")}
    <h2>Tranches d'imposition fédérales 2026</h2>
${bracketTable("fr", FED_BR, "Taux fédéral")}
    <p>Les résidents du Québec déduisent l'abattement de 16,5&nbsp;% de leur impôt fédéral de base. Le montant personnel de base fédéral (${mInt(TAXP.federal.bpaMax, "fr")}) diminue graduellement entre ${mInt(TAXP.federal.bpaPhaseStart, "fr")} et ${mInt(TAXP.federal.bpaPhaseEnd, "fr")}.</p>
    <h2 id="marginal-fr">Taux marginaux d'imposition 2026 : Québec + fédéral combinés</h2>
    <p>Le taux marginal est l'impôt payé sur le prochain dollar gagné. Au Québec, il va de <b>${pct(combinedBands()[0].total, "fr")}</b> à <b>${pct(TOP_COMBINED, "fr")}</b> en 2026 (impôt fédéral après l'abattement de 16,5&nbsp;% + impôt du Québec)&nbsp;:</p>
${combinedTable("fr")}
    <p>Exemple&nbsp;: à 60&nbsp;000&nbsp;$ de revenu imposable, le taux marginal est de ${pct(combinedRate(60000), "fr")}&nbsp;: une augmentation de 1&nbsp;000&nbsp;$ laisse environ ${mInt(1000 * (1 - combinedRate(60000)), "fr")} après impôt (avant RRQ, AE et RQAP). Le taux marginal n'est pas le taux moyen&nbsp;: chaque tranche n'est imposée qu'à son propre taux.</p>
    <p class="note">Sources, vérifiées le 2 décembre 2026&nbsp;: <a href="https://www.canada.ca/fr/agence-revenu/services/impot/particuliers/foire-questions-particuliers/taux-impot-canadiens-particuliers-annee-courante-annees-passees.html" rel="noopener">ARC, taux d'impôt fédéraux 2026</a>; <a href="https://www.canada.ca/fr/ministere-finances/programmes/transferts-federaux/abattement-quebec.html" rel="noopener">Finances Canada, abattement du Québec (16,5&nbsp;%)</a>; <a href="https://www.revenuquebec.ca/fr/citoyens/declaration-de-revenus/produire-votre-declaration-de-revenus/taux-dimposition/" rel="noopener">Revenu Québec, taux d'imposition 2026</a>. Taux combiné = taux fédéral × (1 − 0,165) + taux du Québec.</p>
  </section>` +
    salaryCard("fr") +
    `
  <section class="content" aria-labelledby="br-eff">
    <h2 id="br-eff">Impôt réel selon le revenu (2026)</h2>
    <p>Impôt fédéral et du Québec d'un salarié avec les crédits de base, sans les cotisations RRQ, AE et RQAP&nbsp;:</p>
${taxByIncomeTable("fr")}
    <h2>Exemple&nbsp;: comment les tranches s'appliquent à 60&nbsp;000&nbsp;$</h2>
    <ul class="benefits">
      <li>Premiers ${mInt(QC_BR[0][0], "fr")} × 14&nbsp;% = ${money(EX_LOW, "fr")}</li>
      <li>${mInt(60000 - QC_BR[0][0], "fr")} restants × 19&nbsp;% = ${money(EX_HIGH, "fr")}</li>
      <li>Impôt du Québec avant crédits = ${money(r2(EX_LOW + EX_HIGH), "fr")}</li>
      <li>Moins les crédits non remboursables (montant personnel de base de ${mInt(TAXP.quebec.bpa, "fr")}, RRQ, AE, RQAP à 14&nbsp;%) et la déduction pour travailleur&nbsp;: environ <b>${mInt(S60.qc, "fr")}</b> d'impôt du Québec réellement payé.</li>
    </ul>
    <p>Résultat&nbsp;: même si votre dernier dollar est imposé à 19&nbsp;% au Québec, votre taux réel sur l'ensemble du revenu est beaucoup plus bas. Pour votre propre salaire, utilisez le calculateur ci-dessus ou le <a href="/calcul-impot-quebec/">calcul d'impôt Québec</a>.</p>
    <h2>Ce que les tranches ne disent pas</h2>
    <p>Les tranches s'appliquent au revenu imposable, après déductions comme le REER. Une cotisation REER de 1&nbsp;000&nbsp;$ à 60&nbsp;000&nbsp;$ de revenu économise donc environ ${money(r2(1000 * combinedRate(60000)), "fr")} d'impôt, soit votre taux marginal. Sources&nbsp;: Revenu Québec et Agence du revenu du Canada, paramètres 2026.</p>
  </section>`
});

// ---------- EN: /quebec-tax-brackets/ ----------
pages.push({
  url: "/quebec-tax-brackets/",
  out: "quebec-tax-brackets/index.html",
  pair: ["/tranches-imposition-quebec/", "/quebec-tax-brackets/"],
  lang: "en",
  showCalc: false,
  extraJs: ["/assets/js/salary.js"],
  featureList: ["2026 Quebec tax brackets", "2026 federal tax brackets", "Combined marginal tax rates", "Tax by salary"],
  title: `Quebec Tax Brackets 2026: 14% to 25.75% (${pct(TOP_COMBINED, "en")} Combined Top Rate)`,
  desc: `2026 Quebec income tax brackets: 14% up to $${num(QC_BR[0][0], "en")}, 19%, 24% and 25.75% over $${num(QC_BR[2][0], "en")}. Federal brackets, combined marginal rates for Quebec residents and a tax calculator.`,
  h1: "Quebec Tax Brackets 2026",
  intro: "Quebec and federal income tax brackets for 2026, the combined marginal rate a Quebec resident actually pays, and the real tax on common salaries.",
  crumbs: [{ name: "Home", href: "/quebec-tax-calculator/" }, { name: "Quebec Tax Brackets 2026", href: "/quebec-tax-brackets/" }],
  faqs: [
    { q: "What are the Quebec tax brackets for 2026?", a: `14% up to ${mInt(QC_BR[0][0], "en")}, 19% from ${mInt(QC_BR[0][0], "en")} to ${mInt(QC_BR[1][0], "en")}, 24% from ${mInt(QC_BR[1][0], "en")} to ${mInt(QC_BR[2][0], "en")} and 25.75% above. Federal tax is added on top, reduced by 16.5% for Quebec residents.` },
    { q: "What is the marginal tax rate on $60,000 in Quebec?", a: `${pct(combinedRate(60000), "en")} in 2026: ${pct(rateAt(FED_BR, 60000) * (1 - ABATE), "en")} federal (after the abatement) plus ${pct(rateAt(QC_BR, 60000), "en")} Quebec. That rate applies to your next dollar, not your whole income.` },
    { q: "What is the highest tax bracket in Quebec?", a: `25.75% on Quebec taxable income over ${mInt(QC_BR[2][0], "en")}. Combined with the top federal rate of 33% (less the abatement), the top marginal rate is ${pct(TOP_COMBINED, "en")} above ${mInt(FED_BR[3][0], "en")}.` },
    { q: "Does moving into a higher bracket reduce my take-home pay?", a: "No. Only the dollars above the threshold are taxed at the higher rate, so a raise always leaves you with more money after tax." },
    { q: "How much income is tax-free in Quebec?", a: `Thanks to the basic personal amount (${mInt(TAXP.quebec.bpa, "en")} Quebec, ${mInt(TAXP.federal.bpaMax, "en")} federal) and contribution credits, an employee pays no Quebec income tax until about ${mInt(QC_START, "en")} of salary and no federal tax until about ${mInt(FED_START, "en")}.` },
    { q: "Why is federal tax lower for Quebec residents?", a: "Quebec residents get a 16.5% abatement on basic federal tax because Quebec funds some programs itself. The lowest federal bracket is effectively 11.69% instead of 14%." }
  ],
  body:
    quickAnswer("en", `<p>Quebec has <b>4 tax brackets</b> in 2026: <b>14%</b> up to ${mInt(QC_BR[0][0], "en")}, <b>19%</b> up to ${mInt(QC_BR[1][0], "en")}, <b>24%</b> up to ${mInt(QC_BR[2][0], "en")} and <b>25.75%</b> above. With federal tax, combined marginal rates run from <b>${pct(combinedBands()[0].total, "en")}</b> to <b>${pct(TOP_COMBINED, "en")}</b>. On $60,000, total income tax is about <b>${mInt(S60.tax, "en")}</b> (${pct(S60.tax / 60000, "en", 1)}).</p>`) +
    `
  <section class="content" aria-labelledby="br-qc-en">
    <h2 id="br-qc-en">Quebec income tax brackets 2026</h2>
${bracketTable("en", QC_BR, "Quebec rate")}
    <h2>Federal income tax brackets 2026</h2>
${bracketTable("en", FED_BR, "Federal rate")}
    <p>Quebec residents subtract the 16.5% Quebec abatement from basic federal tax. The federal basic personal amount (${mInt(TAXP.federal.bpaMax, "en")}) phases down between ${mInt(TAXP.federal.bpaPhaseStart, "en")} and ${mInt(TAXP.federal.bpaPhaseEnd, "en")}.</p>
    <h2 id="marginal-en">Marginal tax rates in Quebec 2026 (combined federal + Quebec)</h2>
    <p>Your marginal tax rate is the tax on your next dollar of income. In Quebec it runs from <b>${pct(combinedBands()[0].total, "en")}</b> to <b>${pct(TOP_COMBINED, "en")}</b> in 2026 (federal tax after the 16.5% abatement, plus Quebec tax):</p>
${combinedTable("en")}
    <p>Example: at $60,000 of taxable income the marginal rate is ${pct(combinedRate(60000), "en")}, so a $1,000 raise keeps about ${mInt(1000 * (1 - combinedRate(60000)), "en")} after income tax (before QPP, EI and QPIP). The marginal rate is not your average rate: each bracket is taxed only at its own rate.</p>
    <p class="note">Sources, checked December 2, 2026: <a href="https://www.canada.ca/en/revenue-agency/services/tax/individuals/tax-rates-brackets/current-year.html" rel="noopener">CRA, 2026 federal tax rates</a>; <a href="https://www.canada.ca/en/department-finance/programs/federal-transfers/quebec-abatement.html" rel="noopener">Finance Canada, Quebec abatement (16.5%)</a>; <a href="https://www.revenuquebec.ca/en/citizens/income-tax-return/completing-your-income-tax-return/income-tax-rates/" rel="noopener">Revenu Québec, 2026 income tax rates</a>. Combined rate = federal rate × (1 − 0.165) + Quebec rate.</p>
  </section>` +
    salaryCard("en") +
    `
  <section class="content" aria-labelledby="br-eff-en">
    <h2 id="br-eff-en">Actual income tax by salary (2026)</h2>
    <p>Federal and Quebec income tax for an employee with basic credits, excluding QPP, EI and QPIP contributions:</p>
${taxByIncomeTable("en")}
    <h2>Example: how the brackets apply to $60,000</h2>
    <ul class="benefits">
      <li>First ${mInt(QC_BR[0][0], "en")} × 14% = ${money(EX_LOW, "en")}</li>
      <li>Remaining ${mInt(60000 - QC_BR[0][0], "en")} × 19% = ${money(EX_HIGH, "en")}</li>
      <li>Quebec tax before credits = ${money(r2(EX_LOW + EX_HIGH), "en")}</li>
      <li>Less non-refundable credits (${mInt(TAXP.quebec.bpa, "en")} basic personal amount, QPP, EI, QPIP at 14%) and the worker deduction: about <b>${mInt(S60.qc, "en")}</b> of Quebec tax actually paid.</li>
    </ul>
    <p>So even though your last dollar is taxed at 19% in Quebec, your average rate is far lower. For your own salary, use the calculator above or the <a href="/quebec-income-tax-calculator/">Quebec income tax calculator</a>.</p>
    <h2>Brackets and RRSP savings</h2>
    <p>Brackets apply to taxable income, after deductions such as RRSP contributions. A $1,000 RRSP contribution at $60,000 of income saves about ${money(r2(1000 * combinedRate(60000)), "en")} in tax, your marginal rate. Sources: Revenu Québec and Canada Revenue Agency, 2026 parameters.</p>
    <p>These brackets cover income tax only. Sales tax is a flat 14.975% (5% GST + 9.975% QST) whatever you earn: see the <a href="/quebec-tax-calculator/">Quebec sales tax calculator</a>.</p>
  </section>`
});

// ---------- FR: /calcul-impot-quebec/ ----------
pages.push({
  url: "/calcul-impot-quebec/",
  out: "calcul-impot-quebec/index.html",
  lang: "fr",
  showCalc: false,
  extraJs: ["/assets/js/salary.js"],
  featureList: ["Calcul de l'impôt fédéral et du Québec", "Taux effectif et marginal", "Abattement du Québec", "Retenues sur la paie"],
  title: `Calcul Impôt Québec 2026 : 60 000 $ = ${num(Math.round(S60.tax), "en").replace(/,/g, " ")} $ d'impôt`,
  desc: `Calculez votre impôt 2026 au Québec : impôt fédéral et provincial selon votre salaire. 60 000 $ = ${num(Math.round(S60.tax), "en").replace(/,/g, " ")} $ d'impôt (${(S60.tax / 600).toFixed(1).replace(".", ",")} %). Taux effectif, taux marginal et tableau par revenu.`,
  h1: "Calcul impôt Québec 2026",
  intro: "Entrez votre revenu pour estimer votre impôt fédéral et votre impôt du Québec en 2026, avec votre taux effectif et votre salaire net.",
  crumbs: [{ name: "Accueil", href: "/" }, { name: "Calcul impôt Québec", href: "/calcul-impot-quebec/" }],
  faqs: [
    { q: "Combien d'impôt paie-t-on sur 50 000 $ au Québec?", a: `Environ ${mInt(S50.tax, "fr")} en 2026&nbsp;: ${mInt(S50.fed, "fr")} d'impôt fédéral et ${mInt(S50.qc, "fr")} d'impôt du Québec, soit un taux effectif de ${pct(S50.tax / 50000, "fr", 1)}. Les cotisations RRQ, AE et RQAP s'ajoutent sur la paie.` },
    { q: "Combien d'impôt paie-t-on sur 100 000 $ au Québec?", a: `Environ ${mInt(S100.tax, "fr")} en 2026 (${mInt(S100.fed, "fr")} au fédéral et ${mInt(S100.qc, "fr")} au Québec), soit ${pct(S100.tax / 100000, "fr", 1)} du revenu. Le taux marginal à ce niveau est de ${pct(combinedRate(100000), "fr")}.` },
    { q: "Comment calculer son impôt au Québec?", a: "On applique les tranches d'imposition au revenu imposable, séparément pour le fédéral et le Québec, puis on soustrait les crédits non remboursables (montant personnel de base, cotisations). L'impôt fédéral est ensuite réduit de l'abattement du Québec de 16,5&nbsp;%." },
    { q: "Pourquoi fait-on deux déclarations de revenus au Québec?", a: "Le Québec perçoit lui-même son impôt provincial. Les résidents produisent donc une déclaration fédérale (Agence du revenu du Canada) et une déclaration du Québec (TP-1, Revenu Québec)." },
    { q: "Le calcul d'impôt est-il exact?", a: "C'est une estimation fiable pour un salarié avec les crédits de base. Les REER, frais de garde, dons, revenus de placement ou crédits familiaux changent le montant réel. Pour un calcul officiel, utilisez un logiciel autorisé par Revenu Québec." }
  ],
  body:
    quickAnswer("fr", `<p>Sur un salaire de <b>60&nbsp;000&nbsp;$</b> en 2026, l'impôt est d'environ <b>${mInt(S60.tax, "fr")}</b>&nbsp;: ${mInt(S60.fed, "fr")} au fédéral et ${mInt(S60.qc, "fr")} au Québec, soit un taux effectif de <b>${pct(S60.tax / 60000, "fr", 1)}</b>. Votre taux marginal est de ${pct(combinedRate(60000), "fr")}.</p>`) +
    salaryCard("fr") +
    `
  <section class="content" aria-labelledby="imp-table">
    <h2 id="imp-table">Impôt selon le revenu au Québec (2026)</h2>
${taxByIncomeTable("fr")}
    <p>Salarié résidant au Québec, crédits de base. Le taux effectif est l'impôt total divisé par le revenu&nbsp;; le taux marginal est celui de votre prochain dollar gagné.</p>
    <h2>Comment l'impôt est calculé, étape par étape</h2>
    <ul class="benefits">
      <li>Revenu imposable&nbsp;: salaire moins les déductions (cotisation RRQ bonifiée, déduction pour travailleur au Québec, REER).</li>
      <li>Impôt du Québec&nbsp;: tranches de 14&nbsp;% à 25,75&nbsp;% (voir les <a href="/tranches-imposition-quebec/">tranches d'imposition 2026</a>).</li>
      <li>Impôt fédéral&nbsp;: tranches de 14&nbsp;% à 33&nbsp;%.</li>
      <li>Crédits non remboursables&nbsp;: montant personnel de base (${mInt(TAXP.quebec.bpa, "fr")} au Québec, ${mInt(TAXP.federal.bpaMax, "fr")} au fédéral), RRQ, AE et RQAP.</li>
      <li>Abattement du Québec&nbsp;: l'impôt fédéral de base est réduit de 16,5&nbsp;%.</li>
    </ul>
    <h2>À partir de quel revenu paie-t-on de l'impôt?</h2>
    <p>Un salarié commence à payer de l'impôt du Québec vers ${mInt(QC_START, "fr")} de salaire et de l'impôt fédéral vers ${mInt(FED_START, "fr")}, grâce au montant personnel de base et aux crédits pour cotisations. Les cotisations RRQ, AE et RQAP, elles, s'appliquent dès le premier dollar (RRQ au-delà de 3&nbsp;500&nbsp;$).</p>
    <h2>Impôt, salaire net ou paie?</h2>
    <p>Pour le montant déposé à chaque paie, utilisez le <a href="/calcul-paie-net-quebec/">calcul de paie nette</a>. Pour le net annuel, le <a href="/calcul-salaire-net-quebec/">calcul du salaire net</a>.</p>
  </section>`
});

// ---------- FR: /calcul-paie-net-quebec/ ----------
const P60 = netPay(60000), P50 = netPay(50000), H25 = netPay(25 * 2080);
pages.push({
  url: "/calcul-paie-net-quebec/",
  out: "calcul-paie-net-quebec/index.html",
  pair: ["/calcul-paie-net-quebec/", "/quebec-paycheck-calculator/"],
  lang: "fr",
  showCalc: false,
  extraJs: ["/assets/js/salary.js"],
  featureList: ["Paie nette par semaine, aux 2 semaines ou par mois", "Taux horaire", "Impôts, RRQ, AE et RQAP"],
  title: `Calcul Paie Net Québec 2026 : 60 000 $ = ${num(Math.round(P60.net / 26), "en").replace(/,/g, " ")} $ aux 2 semaines`,
  desc: `Simulation de paie nette au Québec (2026) : entrez votre salaire ou taux horaire et obtenez votre paie nette par semaine, aux 2 semaines ou par mois après impôts, RRQ, AE et RQAP.`,
  h1: "Calcul de paie nette Québec 2026",
  intro: "Entrez votre salaire ou votre taux horaire pour voir le montant net déposé à chaque paie, après impôts et cotisations.",
  crumbs: [{ name: "Accueil", href: "/" }, { name: "Calcul paie net Québec", href: "/calcul-paie-net-quebec/" }],
  faqs: [
    { q: "Combien reçoit-on aux 2 semaines avec 50 000 $ par année?", a: `Environ ${money(r2(P50.net / 26), "fr")} net aux 2 semaines en 2026, soit ${money(r2(P50.net / 12), "fr")} par mois, après impôts fédéral et provincial, RRQ, assurance-emploi et RQAP.` },
    { q: "Combien fait 25 $ de l'heure net au Québec?", a: `À 40&nbsp;heures par semaine, 25&nbsp;$/h donne ${mInt(25 * 2080, "fr")} brut par année et environ ${money(r2(H25.net / 26), "fr")} net aux 2 semaines, soit ${money(r2(H25.net / 2080), "fr")} net de l'heure.` },
    { q: "Quelles retenues sont prélevées sur une paie au Québec?", a: "Impôt fédéral, impôt du Québec, RRQ, assurance-emploi (taux réduit du Québec) et RQAP. Votre employeur peut aussi retenir des cotisations syndicales, un régime de retraite ou d'assurance collective." },
    { q: "Pourquoi ma paie réelle diffère-t-elle un peu?", a: "L'employeur utilise les tables de retenues (formulaires TP-1015.3 et TD1) et vos déductions propres. Le RRQ et l'AE cessent aussi d'être prélevés une fois le maximum annuel atteint, donc les dernières paies de l'année peuvent être plus élevées." },
    { q: "Combien de paies y a-t-il par année?", a: "26 paies aux 2 semaines, 52 paies par semaine, 24 paies deux fois par mois ou 12 paies mensuelles. Certaines années comptent 27 paies aux 2 semaines selon le calendrier." }
  ],
  body:
    quickAnswer("fr", `<p>Avec un salaire de <b>60&nbsp;000&nbsp;$</b> en 2026, votre paie nette est d'environ <b>${money(r2(P60.net / 26), "fr")} aux 2 semaines</b> (${money(r2(P60.net / 52), "fr")} par semaine, ${money(r2(P60.net / 12), "fr")} par mois). À <b>25&nbsp;$/h</b> et 40&nbsp;h, c'est environ ${money(r2(H25.net / 26), "fr")} aux 2 semaines.</p>`) +
    salaryCard("fr", { main: "biweek" }) +
    `
  <section class="content" aria-labelledby="paie-table">
    <h2 id="paie-table">Paie nette selon le salaire (2026)</h2>
${payTable("fr")}
    <h2>Paie nette selon le taux horaire (40 h/semaine)</h2>
${hourlyTable("fr")}
    <h2>Ce qui est retenu sur chaque paie</h2>
    <ul class="benefits">
      <li>Impôt fédéral, réduit de l'abattement du Québec de 16,5&nbsp;%</li>
      <li>Impôt du Québec — <a href="/tranches-imposition-quebec/">tranches de 14&nbsp;% à 25,75&nbsp;%</a></li>
      <li>RRQ — 6,3&nbsp;% entre 3&nbsp;500&nbsp;$ et 74&nbsp;600&nbsp;$, puis 4&nbsp;% jusqu'à 85&nbsp;000&nbsp;$</li>
      <li>Assurance-emploi — 1,30&nbsp;% jusqu'à 68&nbsp;900&nbsp;$</li>
      <li>RQAP — 0,430&nbsp;% jusqu'à 103&nbsp;000&nbsp;$</li>
    </ul>
    <p>Le calcul répartit les retenues annuelles également sur chaque paie. Pour l'impôt seulement, voyez le <a href="/calcul-impot-quebec/">calcul d'impôt Québec</a>&nbsp;; pour le net annuel, le <a href="/calcul-salaire-net-quebec/">calcul du salaire net</a>.</p>
  </section>`
});

// ---------- EN: /quebec-paycheck-calculator/ ----------
pages.push({
  url: "/quebec-paycheck-calculator/",
  out: "quebec-paycheck-calculator/index.html",
  pair: ["/calcul-paie-net-quebec/", "/quebec-paycheck-calculator/"],
  lang: "en",
  showCalc: false,
  extraJs: ["/assets/js/salary.js"],
  featureList: ["Net pay per week, every 2 weeks or per month", "Hourly wage", "Taxes, QPP, EI and QPIP"],
  title: `Quebec Paycheck Calculator 2026: $60,000 = $${num(Math.round(P60.net / 26), "en")} Every 2 Weeks`,
  desc: "Quebec paycheck calculator for 2026: enter your salary or hourly wage to see your take-home pay per week, every two weeks or per month after tax, QPP, EI and QPIP.",
  h1: "Quebec Paycheck Calculator 2026",
  intro: "Enter your salary or hourly wage to see the take-home pay deposited each payday, after income tax and payroll contributions.",
  crumbs: [{ name: "Home", href: "/quebec-tax-calculator/" }, { name: "Quebec Paycheck Calculator", href: "/quebec-paycheck-calculator/" }],
  faqs: [
    { q: "How much is a $50,000 salary every two weeks in Quebec?", a: `About ${money(r2(P50.net / 26), "en")} net every two weeks in 2026, or ${money(r2(P50.net / 12), "en")} a month, after federal and Quebec tax, QPP, EI and QPIP.` },
    { q: "How much is $25 an hour after tax in Quebec?", a: `At 40 hours a week, $25/h is ${mInt(25 * 2080, "en")} a year gross and about ${money(r2(H25.net / 26), "en")} net every two weeks, or ${money(r2(H25.net / 2080), "en")} net per hour.` },
    { q: "What is deducted from a Quebec paycheque?", a: "Federal income tax, Quebec income tax, the Quebec Pension Plan (QPP), Employment Insurance at Quebec's reduced rate, and the Quebec Parental Insurance Plan (QPIP). Employers may also deduct union dues, pension or group insurance." },
    { q: "Why is my actual paycheque slightly different?", a: "Employers use payroll withholding tables and your own TD1 / TP-1015.3 forms. QPP and EI also stop once the annual maximum is reached, so late-year paycheques can be higher." },
    { q: "Why is take-home pay lower in Quebec than in Ontario?", a: "Quebec's provincial income tax is higher, partly offset by the 16.5% federal abatement and lower EI. In exchange, Quebec funds programs like subsidized daycare and QPIP parental leave." }
  ],
  body:
    quickAnswer("en", `<p>On a <b>$60,000</b> salary in 2026, your Quebec paycheque is about <b>${money(r2(P60.net / 26), "en")} every two weeks</b> (${money(r2(P60.net / 52), "en")} weekly, ${money(r2(P60.net / 12), "en")} monthly). At <b>$25/hour</b> and 40 hours, it's about ${money(r2(H25.net / 26), "en")} every two weeks.</p>`) +
    salaryCard("en", { main: "biweek" }) +
    `
  <section class="content" aria-labelledby="pay-table-en">
    <h2 id="pay-table-en">Take-home pay by salary in Quebec (2026)</h2>
${payTable("en")}
    <h2>Take-home pay by hourly wage (40 h/week)</h2>
${hourlyTable("en")}
    <h2>What comes off each paycheque</h2>
    <ul class="benefits">
      <li>Federal income tax, less the 16.5% Quebec abatement</li>
      <li>Quebec income tax — <a href="/quebec-tax-brackets/">brackets from 14% to 25.75%</a></li>
      <li>QPP: 6.3% between $3,500 and $74,600, then 4% up to $85,000</li>
      <li>Employment Insurance: 1.30% up to $68,900</li>
      <li>QPIP: 0.430% up to $103,000</li>
    </ul>
    <p>The calculator spreads annual deductions evenly across pay periods. For annual figures, see the <a href="/quebec-income-tax-calculator/">Quebec income tax calculator</a>.</p>
    <p>Planning what your paycheque buys? Prices in Quebec carry 14.975% tax: the <a href="/quebec-tax-calculator/">Quebec sales tax calculator</a> adds the GST and QST.</p>
  </section>`
});

// ---------- EN: /quebec-tax-rate/ (pair of /taux-tps-tvq-quebec/) ----------
pages.push({
  url: "/quebec-tax-rate/",
  out: "quebec-tax-rate/index.html",
  pair: ["/taux-tps-tvq-quebec/", "/quebec-tax-rate/"],
  lang: "en",
  mode: "add",
  title: "Quebec Tax Rate 2026: 14.975% (GST 5% + QST 9.975%)",
  desc: "The Quebec sales tax rate in 2026 is 14.975%: 5% GST plus 9.975% QST. $100 before tax = $114.98. Compare with Ontario (13% HST) and every other province.",
  h1: "Quebec Tax Rate 2026",
  intro: "The sales tax rate in Quebec, how it's applied, and how it compares with the other provinces. Enter an amount to add the tax.",
  crumbs: [{ name: "Home", href: "/quebec-tax-calculator/" }, { name: "Quebec Tax Rate", href: "/quebec-tax-rate/" }],
  faqs: [
    { q: "What is the sales tax in Quebec?", a: "14.975% in total: the 5% federal GST plus the 9.975% Quebec Sales Tax (QST), both calculated on the price before tax." },
    { q: "How much is tax on $100 in Quebec?", a: "$14.98: $5.00 GST plus $9.98 QST, for a total of $114.98." },
    { q: "Is Quebec tax higher than Ontario?", a: "Yes. Quebec's combined 14.975% is about 2 points higher than Ontario's 13% HST. On $100, you pay $114.98 in Quebec and $113.00 in Ontario." },
    { q: "Does Quebec have HST?", a: "No. Quebec charges two separate taxes, the GST (5%) and the QST (9.975%). HST is used in Ontario and the Atlantic provinces." },
    { q: "What is the Quebec income tax rate?", a: "Quebec income tax runs from 14% to 25.75% in 2026, on top of federal tax. See the <a href=\"/quebec-tax-brackets/\">2026 Quebec tax brackets</a>." }
  ],
  body:
    quickAnswer("en", "<p>The Quebec sales tax rate is <b>14.975%</b>: <b>5% GST</b> (federal) + <b>9.975% QST</b> (provincial). Multiply a price by <b>1.14975</b> to get the total: $100 before tax = <b>$114.98</b>. Rates are unchanged in 2026.</p>") +
    TRUST_EN +
    `
  <section class="content" aria-labelledby="rate-en-table">
    <h2 id="rate-en-table">Quebec sales tax on common amounts</h2>
${addTable("en", [1, 5, 10, 20, 25, 50, 75, 100, 200, 500, 1000, 5000])}
    <h2>Sales tax rates by province (2026)</h2>
${provinceTable("en")}
    <h2>How the Quebec tax rate is applied</h2>
    <p>Both taxes are calculated on the price before tax: the QST is not charged on the GST. Each tax is rounded to the cent, which is why $100 gives $114.98, not $114.975. To take tax out of a total, divide by 1.14975 with the <a href="/reverse-tax-calculator-quebec/">reverse tax calculator</a>.</p>
    <h2>Looking for the income tax rate?</h2>
    <p>Quebec income tax is separate from sales tax: brackets from 14% to 25.75% in 2026, plus federal tax. See the <a href="/quebec-tax-brackets/">Quebec tax brackets</a> or estimate your tax with the <a href="/quebec-income-tax-calculator/">income tax calculator</a>.</p>
    <p>To apply the 14.975% sales tax rate to any price, use the <a href="/quebec-tax-calculator/">Quebec sales tax calculator</a>.</p>
  </section>`
});

// ---------- Canada sales tax calculator (FR/EN) + Ontario HST (FR/EN) ----------
/* Keyword clusters (Semrush CA export, 2026-11-17; the export is Quebec-seeded, so Canada-wide volume is understated):
 *   ontario taxes / taxes in ontario / taxe ontario / how to calculate tax in ontario … (~10,600/mo, "ontario taxes" KD 14)
 *   how to calculate tax in canada (KD 5) / calcul taxes canada / tax calculator canada quebec (~2,500/mo)
 *   bc tax, manitoba tax, taxes in saskatchewan, nova scotia taxes … (answered by the province table) */
const ON = PROV_BY.on, QC = PROV_BY.qc;
const CA_FAQ_FR = [
  { q: "Quel est le taux de taxe de vente au Canada?", a: "La TPS fédérale de 5&nbsp;% s'applique partout. Selon la province, s'ajoute une taxe provinciale (TVP, TVD ou TVQ) ou la TPS est remplacée par une TVH. Le total va de 5&nbsp;% (Alberta et territoires) à 15&nbsp;% (Nouveau-Brunswick, Terre-Neuve-et-Labrador, Île-du-Prince-Édouard)." },
  { q: "Quelles provinces ont la TVH?", a: "L'Ontario (13&nbsp;%), la Nouvelle-Écosse (14&nbsp;%), le Nouveau-Brunswick, Terre-Neuve-et-Labrador et l'Île-du-Prince-Édouard (15&nbsp;%). La TVH combine la TPS et la part provinciale en une seule taxe." },
  { q: "Comment calculer les taxes au Canada?", a: "Multipliez le prix avant taxes par le taux total de la province&nbsp;: 1,13 en Ontario, 1,12 en Colombie-Britannique, 1,14975 au Québec, 1,05 en Alberta. Pour retirer les taxes, divisez le total par ce même nombre." },
  { q: "Quelle province a les taxes les plus basses?", a: "L'Alberta, le Yukon, les Territoires du Nord-Ouest et le Nunavut n'ont que la TPS de 5&nbsp;%. Le Québec (14,975&nbsp;%) et les provinces à TVH de 15&nbsp;% sont les plus élevés." },
  { q: "La taxe provinciale est-elle calculée sur la TPS?", a: "Non. Dans les provinces avec TVP, TVD ou TVQ, la taxe provinciale est calculée sur le prix avant taxes, comme la TPS. Les deux taux s'additionnent donc simplement." },
  { q: "Quelle taxe paie-t-on en achetant en ligne dans une autre province?", a: "En général, la taxe de la province de livraison. Un achat livré en Ontario porte la TVH de 13&nbsp;%, même si le vendeur est au Québec. Voir les <a href=\"/taxes-achats-en-ligne-quebec/\">taxes sur les achats en ligne</a>." }
];
const CA_FAQ_EN = [
  { q: "What is the sales tax rate in Canada?", a: "The 5% federal GST applies everywhere. Depending on the province, a provincial tax (PST, RST or QST) is added, or the GST is replaced by a single HST. Totals range from 5% (Alberta and the territories) to 15% (New Brunswick, Newfoundland and Labrador, Prince Edward Island)." },
  { q: "Which provinces have HST?", a: "Ontario (13%), Nova Scotia (14%), New Brunswick, Newfoundland and Labrador and Prince Edward Island (15%). HST combines the GST and the provincial portion into one tax." },
  { q: "How do you calculate sales tax in Canada?", a: "Multiply the price before tax by the province's total rate: 1.13 in Ontario, 1.12 in British Columbia, 1.14975 in Quebec, 1.05 in Alberta. To remove tax, divide the total by the same number." },
  { q: "Which province has the lowest sales tax?", a: "Alberta, Yukon, the Northwest Territories and Nunavut charge only the 5% GST. Quebec (14.975%) and the 15% HST provinces are the highest." },
  { q: "Is PST charged on top of GST?", a: "No. In provinces with PST, RST or QST, the provincial tax is calculated on the price before tax, just like the GST, so the two rates simply add up." },
  { q: "Which tax applies when I buy online from another province?", a: "Generally the tax of the province where the item is delivered. An order shipped to Ontario carries 13% HST even if the seller is in Quebec." }
];

pages.push({
  url: "/calcul-taxes-canada/",
  out: "calcul-taxes-canada/index.html",
  pair: ["/calcul-taxes-canada/", "/canada-sales-tax-calculator/"],
  lang: "fr",
  showCalc: false,
  extraJs: ["/assets/js/canada.js"],
  featureList: ["TPS, TVH, TVP et TVQ des 13 provinces et territoires", "Ajouter ou retirer les taxes", "Taux 2026"],
  title: "Calcul Taxes Canada 2026 : TPS, TVH et TVP par province (5 % à 15 %)",
  desc: "Calculez les taxes de vente partout au Canada : TPS 5 %, TVH 13 % à 15 %, TVP et TVQ. Ontario 100 $ = 113,00 $, Québec 114,98 $, Alberta 105,00 $. Ajoutez ou retirez les taxes.",
  h1: "Calcul des taxes au Canada par province",
  intro: "Choisissez la province ou le territoire, entrez un montant, et obtenez la TPS, la TVH ou la taxe provinciale et le total. Fonctionne aussi pour retirer les taxes.",
  crumbs: [{ name: "Accueil", href: "/" }, { name: "Calcul taxes Canada", href: "/calcul-taxes-canada/" }],
  faqs: CA_FAQ_FR,
  body:
    quickAnswer("fr", `<p>Au Canada, la taxe de vente va de <b>5&nbsp;%</b> à <b>15&nbsp;%</b> selon la province. Sur 100&nbsp;$&nbsp;: <b>113,00&nbsp;$</b> en Ontario (TVH 13&nbsp;%), <b>112,00&nbsp;$</b> en Colombie-Britannique et au Manitoba, <b>114,98&nbsp;$</b> au Québec, <b>105,00&nbsp;$</b> en Alberta et <b>115,00&nbsp;$</b> dans les provinces à TVH de 15&nbsp;%.</p>`) +
    canadaCard("fr", "on") +
    `
  <section class="content" aria-labelledby="ca-table">
    <h2 id="ca-table">Taux de taxes de vente par province (2026)</h2>
${provinceTable("fr")}
    <h2>Taxes sur un achat de 1&nbsp;000&nbsp;$ selon la province</h2>
${provCompareTable("fr", 1000)}
    <h2>Calculatrices par province</h2>
    <ul class="benefits">
      <li><a href="/calcul-taxes-ontario/">Calcul taxes Ontario</a> (TVH 13&nbsp;%)</li>
      <li><a href="/calcul-taxes-nouveau-brunswick/">Calcul taxes Nouveau-Brunswick</a> (TVH 15&nbsp;%)</li>
      <li><a href="/calcul-taxes-nouvelle-ecosse/">Calcul taxes Nouvelle-Écosse</a> (TVH 14&nbsp;%)</li>
      <li><a href="/calcul-taxes-colombie-britannique/">Calcul taxes Colombie-Britannique</a> (TPS + TVP 12&nbsp;%)</li>
      <li><a href="/calcul-taxes-alberta/">Calcul taxes Alberta</a> (TPS 5&nbsp;%)</li>
    </ul>
    <h2>TPS, TVH, TVP, TVQ&nbsp;: quelle différence?</h2>
    <ul class="benefits">
      <li><b>TPS</b> (5&nbsp;%)&nbsp;: taxe fédérale, seule taxe en Alberta et dans les territoires.</li>
      <li><b>TVH</b>&nbsp;: TPS et taxe provinciale fusionnées en une seule taxe (Ontario et provinces de l'Atlantique).</li>
      <li><b>TVP / TVD</b>&nbsp;: taxe provinciale distincte en Colombie-Britannique (7&nbsp;%), en Saskatchewan (6&nbsp;%) et au Manitoba (7&nbsp;%).</li>
      <li><b>TVQ</b> (9,975&nbsp;%)&nbsp;: taxe de vente du Québec, perçue par Revenu Québec. Voir le <a href="/">calcul des taxes 2026</a> au Québec.</li>
    </ul>
    <h2>Comment calculer les taxes dans chaque province</h2>
    <p>Multipliez le prix avant taxes par 1 + le taux total&nbsp;: × 1,13 en Ontario, × 1,15 au Nouveau-Brunswick, × 1,12 en Colombie-Britannique, × 1,05 en Alberta. Pour retirer les taxes d'un total, divisez par ce même nombre, comme dans le <a href="/calcul-taxe-inverse-quebec/">calcul de taxe inverse</a>. Chaque taxe est arrondie au cent près.</p>
    <p class="note">Taux en vigueur en 2026 selon l'Agence du revenu du Canada et les ministères des Finances provinciaux. La Nouvelle-Écosse est passée de 15&nbsp;% à 14&nbsp;% le 1<sup>er</sup> avril 2025. Certains biens sont détaxés ou exonérés (épicerie de base, par exemple).</p>
  </section>`
});

pages.push({
  url: "/canada-sales-tax-calculator/",
  modified: "2026-11-19",
  out: "canada-sales-tax-calculator/index.html",
  pair: ["/calcul-taxes-canada/", "/canada-sales-tax-calculator/"],
  lang: "en",
  showCalc: false,
  extraJs: ["/assets/js/canada.js"],
  featureList: ["GST, HST, PST and QST for all 13 provinces and territories", "Add or remove tax", "2026 rates"],
  title: "Canada Sales Tax Calculator 2026: GST, HST & PST by Province (5% to 15%)",
  desc: "Calculate sales tax anywhere in Canada: GST 5%, HST 13% to 15%, PST and QST. Ontario $100 = $113.00, BC $112.00, Quebec $114.98, Alberta $105.00. Add or remove tax.",
  h1: "Canada Sales Tax Calculator",
  intro: "Pick a province or territory, enter an amount, and get the GST, HST or provincial tax and the total. Works in reverse to remove tax too.",
  crumbs: [{ name: "Home", href: "/quebec-tax-calculator/" }, { name: "Canada Sales Tax Calculator", href: "/canada-sales-tax-calculator/" }],
  faqs: CA_FAQ_EN,
  body:
    quickAnswer("en", `<p>Sales tax in Canada ranges from <b>5%</b> to <b>15%</b> depending on the province. On $100: <b>$113.00</b> in Ontario (13% HST), <b>$112.00</b> in British Columbia and Manitoba, <b>$114.98</b> in Quebec, <b>$105.00</b> in Alberta and <b>$115.00</b> in the 15% HST provinces.</p>`) +
    canadaCard("en", "on") +
    `
  <section class="content" aria-labelledby="ca-table-en">
    <h2 id="ca-table-en">Sales tax rates by province (2026)</h2>
${provinceTable("en")}
    <h2>Sales tax on a $1,000 purchase by province</h2>
${provCompareTable("en", 1000)}
    <h2>GST, HST, PST, QST: what's the difference?</h2>
    <ul class="benefits">
      <li><b>GST</b> (5%): the federal tax, and the only one in Alberta and the territories. See the <a href="/gst-calculator/">GST calculator</a>.</li>
      <li><b>HST</b>: GST and provincial tax merged into one (Ontario and the Atlantic provinces). See the <a href="/hst-calculator/">HST calculator</a>.</li>
      <li><b>PST / RST</b>: a separate provincial tax in British Columbia (7%), Saskatchewan (6%) and Manitoba (7%). See the <a href="/gst-pst-calculator/">GST PST calculator</a>.</li>
      <li><b>QST</b> (9.975%): the Quebec Sales Tax, collected by Revenu Québec. See the <a href="/quebec-tax-calculator/">Quebec sales tax calculator</a>.</li>
    </ul>
    <h2>How to calculate sales tax in each province</h2>
    <p>Multiply the price before tax by 1 + the total rate: × 1.13 in Ontario, × 1.15 in New Brunswick, × 1.12 in British Columbia, × 1.05 in Alberta. To remove tax from a total, divide by the same number, as in the <a href="/reverse-tax-calculator-quebec/">reverse tax calculator</a>. Each tax is rounded to the cent.</p>
    <p class="note">Rates in force in 2026 per the Canada Revenue Agency and provincial finance ministries. Nova Scotia's HST dropped from 15% to 14% on April 1, 2025. Some items are zero-rated or exempt (basic groceries, for example).</p>
  </section>`
});

const ON_AMOUNTS = [1, 5, 10, 20, 25, 50, 75, 100, 200, 500, 1000, 5000];
const ON_TOTALS = [10, 20, 50, 100, 113, 200, 500, 1000, 5000];
const QC_VS_ON = [100, 1000, 30000];
function qcVsOnTable(lang) {
  const fr = lang !== "en";
  const rows = QC_VS_ON.map((a) => { const o = provTax(ON, a), q = provTax(QC, a); return `<tr><td>${moneyInt(a, lang)}</td><td>${money(o.tax, lang)}</td><td>${money(q.tax, lang)}</td><td>${money(r2(q.tax - o.tax), lang)}</td></tr>`; }).join("\n        ");
  return `    <table class="data-table">
      <thead><tr><th>${fr ? "Achat" : "Purchase"}</th><th>${fr ? "Ontario (13&nbsp;%)" : "Ontario (13%)"}</th><th>${fr ? "Québec (14,975&nbsp;%)" : "Quebec (14.975%)"}</th><th>${fr ? "Écart" : "Difference"}</th></tr></thead>
      <tbody>
        ${rows}
      </tbody>
    </table>`;
}

pages.push({
  url: "/calcul-taxes-ontario/",
  out: "calcul-taxes-ontario/index.html",
  pair: ["/calcul-taxes-ontario/", "/ontario-sales-tax-calculator/"],
  lang: "fr",
  showCalc: false,
  extraJs: ["/assets/js/canada.js"],
  featureList: ["TVH de l'Ontario 13 %", "Ajouter ou retirer la TVH", "Comparaison Québec–Ontario"],
  title: "Calcul Taxes Ontario 2026 : TVH 13 % (100 $ = 113,00 $)",
  desc: "Calculez les taxes en Ontario : TVH de 13 % (5 % fédéral + 8 % provincial). 100 $ avant taxes = 113,00 $. Retirez la TVH d'un prix : divisez par 1,13. Tableau et comparaison avec le Québec.",
  h1: "Calcul des taxes en Ontario (TVH 13 %)",
  intro: "Entrez un montant pour ajouter ou retirer la TVH de 13&nbsp;% de l'Ontario. Changez de province au besoin.",
  crumbs: [{ name: "Accueil", href: "/" }, { name: "Calcul taxes Canada", href: "/calcul-taxes-canada/" }, { name: "Calcul taxes Ontario", href: "/calcul-taxes-ontario/" }],
  faqs: [
    { q: "Quelle est la taxe en Ontario?", a: "La TVH (taxe de vente harmonisée) de 13&nbsp;%&nbsp;: 5&nbsp;% fédéral et 8&nbsp;% provincial, perçus en une seule taxe." },
    { q: "Comment calculer la TVH en Ontario?", a: "Multipliez le prix avant taxes par 0,13 pour obtenir la TVH, ou par 1,13 pour le total. Exemple&nbsp;: 50&nbsp;$ × 1,13 = 56,50&nbsp;$." },
    { q: "Comment retirer la TVH d'un prix en Ontario?", a: "Divisez le prix taxes incluses par 1,13. Exemple&nbsp;: 113&nbsp;$ ÷ 1,13 = 100&nbsp;$ avant taxes, dont 13&nbsp;$ de TVH." },
    { q: "Les taxes sont-elles plus basses en Ontario qu'au Québec?", a: `Oui, d'environ 2 points&nbsp;: 13&nbsp;% contre 14,975&nbsp;%. Sur un achat de 1&nbsp;000&nbsp;$, on paie ${money(provTax(ON, 1000).tax, "fr")} de taxes en Ontario et ${money(provTax(QC, 1000).tax, "fr")} au Québec.` },
    { q: "Quels produits ont une remise de TVH en Ontario?", a: "L'Ontario rembourse au point de vente sa part de 8&nbsp;% sur les vêtements et chaussures pour enfants, les couches, les sièges d'auto pour enfants, les livres imprimés et les repas de 4&nbsp;$ ou moins. On ne paie alors que 5&nbsp;%. L'épicerie de base est détaxée." }
  ],
  body:
    quickAnswer("fr", "<p>En Ontario, la taxe de vente est la <b>TVH de 13&nbsp;%</b> (5&nbsp;% fédéral + 8&nbsp;% provincial). Multipliez par <b>1,13</b> pour le total&nbsp;: 100&nbsp;$ = <b>113,00&nbsp;$</b>. Pour retirer la TVH, divisez par 1,13. C'est environ 2 points de moins qu'au Québec (14,975&nbsp;%).</p>") +
    canadaCard("fr", "on") +
    `
  <section class="content" aria-labelledby="on-table">
    <h2 id="on-table">TVH de l'Ontario sur des montants courants</h2>
${provAmountTable("fr", ON, ON_AMOUNTS)}
    <h2>Retirer la TVH&nbsp;: prix avant taxes</h2>
${provRemoveTable("fr", ON, ON_TOTALS)}
    <h2>Taxes Québec vs Ontario</h2>
${qcVsOnTable("fr")}
    <p>Le Québec perçoit deux taxes (TPS et TVQ) alors que l'Ontario n'en perçoit qu'une (TVH). Voir le <a href="/">calcul des taxes 2026</a> pour le Québec ou le <a href="/calcul-taxes-canada/">calcul des taxes au Canada</a> pour les autres provinces.</p>
    <h2>Remise de la part ontarienne</h2>
    <p>Sur certains articles, l'Ontario ne perçoit pas sa part de 8&nbsp;% et seul 5&nbsp;% s'applique&nbsp;: vêtements et chaussures pour enfants, couches, sièges d'auto pour enfants, livres imprimés, journaux et repas ou boissons de 4&nbsp;$ ou moins. L'épicerie de base et les médicaments sur ordonnance ne sont pas taxés.</p>
  </section>`
});

pages.push({
  url: "/ontario-sales-tax-calculator/",
  modified: "2026-11-19",
  out: "ontario-sales-tax-calculator/index.html",
  pair: ["/calcul-taxes-ontario/", "/ontario-sales-tax-calculator/"],
  lang: "en",
  showCalc: false,
  extraJs: ["/assets/js/canada.js"],
  featureList: ["Ontario HST 13%", "Add or remove HST", "Ontario vs Quebec comparison"],
  title: "Ontario Sales Tax Calculator 2026: HST 13% ($100 = $113.00)",
  desc: "Calculate Ontario sales tax: 13% HST (5% federal + 8% provincial). $100 before tax = $113.00. Remove HST from a price by dividing by 1.13. Tables and Ontario vs Quebec comparison.",
  h1: "Ontario Sales Tax Calculator (HST 13%)",
  intro: "Enter an amount to add or remove Ontario's 13% HST. Switch province if you need to.",
  crumbs: [{ name: "Home", href: "/quebec-tax-calculator/" }, { name: "Canada Sales Tax Calculator", href: "/canada-sales-tax-calculator/" }, { name: "Ontario Sales Tax Calculator", href: "/ontario-sales-tax-calculator/" }],
  faqs: [
    { q: "What is the sales tax in Ontario?", a: "13% HST (Harmonized Sales Tax): 5% federal and 8% provincial, charged as a single tax." },
    { q: "How do you calculate HST in Ontario?", a: "Multiply the price before tax by 0.13 for the HST, or by 1.13 for the total. Example: $50 × 1.13 = $56.50." },
    { q: "How do you remove HST from a price in Ontario?", a: "Divide the tax-included price by 1.13. Example: $113 ÷ 1.13 = $100 before tax, including $13 of HST." },
    { q: "Are taxes lower in Ontario than in Quebec?", a: `Yes, by about 2 points: 13% versus 14.975%. On a $1,000 purchase you pay ${money(provTax(ON, 1000).tax, "en")} of tax in Ontario and ${money(provTax(QC, 1000).tax, "en")} in Quebec.` },
    { q: "Which items get an HST rebate in Ontario?", a: "Ontario rebates its 8% portion at the till on children's clothing and footwear, diapers, children's car seats, printed books and meals of $4 or less, so only 5% applies. Basic groceries are zero-rated." }
  ],
  body:
    quickAnswer("en", "<p>Ontario's sales tax is the <b>13% HST</b> (5% federal + 8% provincial). Multiply by <b>1.13</b> for the total: $100 = <b>$113.00</b>. To remove HST, divide by 1.13. That's about 2 points less than Quebec (14.975%).</p>") +
    canadaCard("en", "on") +
    `
  <section class="content" aria-labelledby="on-table-en">
    <h2 id="on-table-en">Ontario HST on common amounts</h2>
${provAmountTable("en", ON, ON_AMOUNTS)}
    <h2>Removing HST: price before tax</h2>
${provRemoveTable("en", ON, ON_TOTALS)}
    <h2>Quebec vs Ontario sales tax</h2>
${qcVsOnTable("en")}
    <p>Quebec charges two taxes (GST and QST) while Ontario charges one (HST). See the <a href="/quebec-tax-calculator/">Quebec sales tax calculator</a>, the <a href="/hst-calculator/">HST calculator</a> for Nova Scotia and the 15% provinces, or the <a href="/canada-sales-tax-calculator/">Canada sales tax calculator</a> for other provinces.</p>
    <h2>Ontario point-of-sale rebate</h2>
    <p>On some items Ontario doesn't charge its 8% portion, so only 5% applies: children's clothing and footwear, diapers, children's car seats, printed books, newspapers, and prepared food and drinks of $4 or less. Basic groceries and prescription drugs are not taxed.</p>
  </section>`
});

/* ============================ GST / HST (EN) ============================= */
/* "gst calculator" ~14,800/mo (KD 19), "hst calculator" ~12,100/mo (KD 20), Semrush CA, 2026-11-19.
 * Rates come from PROV, so the tables, the calculator options and the copy share one source. */
const HST_PROVS = PROV.filter((p) => p.kind === "hst");
const GST_ONLY = PROV.filter((p) => p.kind === "gst");
const listNames = (arr, lang) => { const n = arr.map((p) => provName(p, lang)); return n.length < 2 ? n.join("") : n.slice(0, -1).join(", ") + (lang === "en" ? " and " : " et ") + n[n.length - 1]; };
/* One flat rate: tax rounded to the cent, as on a receipt. */
function flatAddTable(lang, rate, label, amounts) {
  const fr = lang !== "en";
  const rows = amounts.map((a) => { const t = r2(a * rate); return `<tr><td>${money(a, lang)}</td><td>${money(t, lang)}</td><td>${money(r2(a + t), lang)}</td></tr>`; }).join("\n        ");
  return `    <table class="data-table">
      <thead><tr><th>${fr ? "Avant taxes" : "Before tax"}</th><th>${label}</th><th>${fr ? "Total avec taxe" : "Total with tax"}</th></tr></thead>
      <tbody>
        ${rows}
      </tbody>
    </table>`;
}
function flatRemoveTable(lang, rate, label, totals) {
  const fr = lang !== "en";
  const rows = totals.map((t) => { const b = r2(t / (1 + rate)); return `<tr><td>${money(t, lang)}</td><td>${money(r2(t - b), lang)}</td><td>${money(b, lang)}</td></tr>`; }).join("\n        ");
  return `    <table class="data-table">
      <thead><tr><th>${fr ? "Prix taxe incluse" : "Price with tax"}</th><th>${fr ? label + " incluse" : label + " included"}</th><th>${fr ? "Prix avant taxe" : "Price before tax"}</th></tr></thead>
      <tbody>
        ${rows}
      </tbody>
    </table>`;
}
/* GST part of the sales tax in every province. */
function gstByProvTable(lang) {
  const rows = PROV.map((p) => {
    const other = p.kind === "gst" ? "None" : p.kind === "hst" ? `${pct(p.prov, lang, 3)} provincial part of the HST` : `${TAXNAME.en[p.kind]} ${pct(p.prov, lang, 3)}`;
    return `<tr><td>${provName(p, lang)}</td><td>5%${p.kind === "hst" ? " (in HST)" : ""}</td><td>${other}</td><td><b>${pct(p.rate, lang, 3)}</b></td></tr>`;
  }).join("\n        ");
  return `    <table class="data-table">
      <thead><tr><th>Province</th><th>GST</th><th>Provincial tax</th><th>Total rate</th></tr></thead>
      <tbody>
        ${rows}
      </tbody>
    </table>`;
}
function hstRatesTable(lang) {
  const rows = HST_PROVS.map((p) => { const t = provTax(p, 100), r = provRemove(p, 100); return `<tr><td>${provName(p, lang)}</td><td><b>${pct(p.rate, lang, 3)}</b></td><td>5% + ${pct(p.prov, lang, 3)}</td><td>${money(t.total, lang)}</td><td>${money(r.base, lang)}</td></tr>`; }).join("\n        ");
  return `    <table class="data-table">
      <thead><tr><th>Province</th><th>HST</th><th>Federal + provincial</th><th>$100 + HST</th><th>$100 with HST = before tax</th></tr></thead>
      <tbody>
        ${rows}
      </tbody>
    </table>`;
}
const HST_RATES = [...new Set(HST_PROVS.map((p) => p.rate))].sort((a, b) => a - b);
const hstRateLabel = (r) => `${pct(r, "en", 3)} (${listNames(HST_PROVS.filter((p) => p.rate === r).map((p) => ({ ...p, en: p.code === "pe" ? "PEI" : p.code === "nl" ? "NL" : p.code === "nb" ? "NB" : p.en })), "en")})`;
function hstCompareTable(lang, amounts, reverse = false) {
  const head = HST_RATES.map((r) => `<th>${hstRateLabel(r)}</th>`).join("");
  const rows = amounts.map((a) => `<tr><td>${money(a, lang)}</td>${HST_RATES.map((r) => { if (reverse) return `<td>${money(r2(a / (1 + r)), lang)}</td>`; const t = r2(a * r); return `<td>${money(r2(a + t), lang)}</td>`; }).join("")}</tr>`).join("\n        ");
  return `    <table class="data-table">
      <thead><tr><th>${reverse ? "Price with HST" : "Before tax"}</th>${head}</tr></thead>
      <tbody>
        ${rows}
      </tbody>
    </table>`;
}
const GST_AMOUNTS = [1, 5, 10, 20, 25, 50, 75, 100, 200, 250, 500, 1000, 2000, 5000, 10000];
const GST_TOTALS = [1.05, 10, 20, 50, 100, 105, 200, 500, 1000, 5000];
const fracPct = (r) => (r / (1 + r) * 100).toFixed(3) + "%";

pages.push({
  url: "/gst-calculator/",
  modified: "2026-11-19",
  out: "gst-calculator/index.html",
  lang: "en",
  showCalc: false,
  extraJs: ["/assets/js/canada.js"],
  featureList: ["Add or remove 5% GST", "GST-only provinces and territories", "GST part of the tax in every province", "2026 rates"],
  title: "GST Calculator 2026: Add or Remove 5% GST (Alberta & Canada)",
  desc: "Free GST calculator for 2026: add or remove Canada's 5% GST. $100 + GST = $105.00, and $105 with GST = $100 before tax. For Alberta, Yukon, NWT and Nunavut, plus the GST part of the tax in every province.",
  h1: "GST Calculator (5%)",
  intro: "Enter an amount to add or remove the 5% GST. Pick another province to include its provincial sales tax.",
  crumbs: [{ name: "Home", href: "/quebec-tax-calculator/" }, { name: "Canada Sales Tax Calculator", href: "/canada-sales-tax-calculator/" }, { name: "GST Calculator", href: "/gst-calculator/" }],
  faqs: [
    { q: "How do you calculate GST?", a: "Multiply the price before tax by 0.05 for the GST, or by 1.05 for the total. Example: $80 × 1.05 = $84.00, including $4.00 of GST." },
    { q: "How do you calculate GST backwards?", a: `Divide the GST-included price by 1.05. Example: $105 ÷ 1.05 = $100 before tax. The GST inside any total is ${fracPct(0.05)} of it (5 ÷ 105), not 5%.` },
    { q: "What is the GST on $100?", a: "$5.00, for a total of $105.00." },
    { q: "Is there PST in Alberta?", a: `No. Alberta has no provincial sales tax, so only the 5% GST applies. The same goes for ${listNames(GST_ONLY.filter((p) => p.code !== "ab"), "en")}.` },
    { q: "Is GST 5% in every province?", a: "Yes. The federal GST is 5% everywhere in Canada. In Ontario and the Atlantic provinces it is part of the HST; in British Columbia, Saskatchewan and Manitoba a separate PST or RST is added; in Quebec the QST is added." },
    { q: "What is not charged GST?", a: "Basic groceries, prescription drugs, medical devices and most residential rent are zero-rated or exempt. Restaurant meals, snacks, soft drinks and alcohol are taxable." },
    { q: "Is the GST holiday still in effect?", a: "No. The temporary GST/HST break on certain items ran from December 14, 2024 to February 15, 2025. The normal 5% GST applies again." }
  ],
  body:
    quickAnswer("en", `<p>The GST is Canada's <b>5% federal sales tax</b>. To add it, <b>multiply by 1.05</b>: $100 becomes <b>$105.00</b>. To remove it, <b>divide by 1.05</b>: $105 is $100 before tax. In ${listNames(GST_ONLY, "en")}, the GST is the only sales tax.</p>`) +
    canadaCard("en", "ab") +
    `
  <section class="content" aria-labelledby="gst-table">
    <h2 id="gst-table">GST on common amounts (5%)</h2>
${flatAddTable("en", 0.05, "GST 5%", GST_AMOUNTS)}
    <h2>Reverse GST calculator: price before tax</h2>
    <p>Divide a GST-included price by 1.05 to remove the GST:</p>
${flatRemoveTable("en", 0.05, "GST", GST_TOTALS)}
    <h2>GST formula</h2>
    <div class="formula">GST = price before tax × 0.05
Total with GST = price before tax × 1.05
Price before tax = total ÷ 1.05
GST included in a total = total × 5 ÷ 105 (≈ ${fracPct(0.05)})</div>
    <h2>Why not subtract 5%?</h2>
    <p>The GST was added on the price before tax, so remove it by dividing. On $105, subtracting 5% gives $99.75, which is 25 cents too low. Dividing by 1.05 gives the correct $100.00.</p>
    <h2>GST in Alberta and the territories</h2>
    <p>${listNames(GST_ONLY, "en")} have no provincial sales tax: the 5% GST is all you pay. That makes Alberta the lowest sales tax in Canada, tied with the territories. Pick your province in the calculator above to see the full tax elsewhere.</p>
    <h2>GST and provincial sales tax by province (2026)</h2>
${gstByProvTable("en")}
    <h2>GST vs HST vs PST</h2>
    <ul class="benefits">
      <li><b>GST</b> (5%): the federal tax, charged across Canada.</li>
      <li><b>HST</b>: the GST and the provincial tax combined into one rate in Ontario (13%), Nova Scotia (14%), and New Brunswick, Newfoundland and Labrador and PEI (15%). Use the <a href="/hst-calculator/">HST calculator</a>.</li>
      <li><b>PST / RST</b>: a separate provincial tax added to the GST in British Columbia (7%), Saskatchewan (6%) and Manitoba (7%). Use the <a href="/gst-pst-calculator/">GST PST calculator</a>.</li>
      <li><b>QST</b> (9.975%): Quebec's provincial tax, added to the GST for 14.975% in total. Use the <a href="/quebec-tax-calculator/">Quebec sales tax calculator</a>.</li>
    </ul>
    <h2>GST registration for small businesses</h2>
    <p>A business must register for the GST/HST once its taxable sales pass $30,000 over four consecutive calendar quarters (the small supplier threshold). Below that, registration is optional.</p>
    <p class="note">Rates in force in 2026 per the Canada Revenue Agency. Each tax is rounded to the cent.</p>
  </section>`
});

const HST_AMOUNTS = [1, 5, 10, 20, 25, 50, 75, 100, 200, 250, 500, 1000, 2000, 5000, 10000];
const HST_TOTALS = [10, 20, 50, 100, 113, 114, 115, 200, 500, 1000, 5000];

pages.push({
  url: "/hst-calculator/",
  modified: "2026-11-19",
  out: "hst-calculator/index.html",
  lang: "en",
  showCalc: false,
  extraJs: ["/assets/js/canada.js"],
  featureList: ["Add or remove HST", "Ontario 13%, Nova Scotia 14%, NB, NL and PEI 15%", "Reverse HST tables", "2026 rates"],
  title: "HST Calculator 2026: Add or Remove HST (13%, 14%, 15%) by Province",
  desc: "HST calculator for 2026: Ontario 13%, Nova Scotia 14%, New Brunswick, Newfoundland and Labrador and PEI 15%. $100 + 13% HST = $113.00. Add or remove HST and see reverse HST tables.",
  h1: "HST Calculator",
  intro: "Pick your province, enter an amount and add or remove the HST. Works in reverse to find the price before tax.",
  crumbs: [{ name: "Home", href: "/quebec-tax-calculator/" }, { name: "Canada Sales Tax Calculator", href: "/canada-sales-tax-calculator/" }, { name: "HST Calculator", href: "/hst-calculator/" }],
  faqs: [
    { q: "How do you calculate HST?", a: "Multiply the price before tax by the HST rate: 0.13 in Ontario, 0.14 in Nova Scotia, 0.15 in New Brunswick, Newfoundland and Labrador and PEI. For the total, multiply by 1.13, 1.14 or 1.15." },
    { q: "How do you calculate HST backwards?", a: `Divide the HST-included price by 1 + the rate. Example in Ontario: $113 ÷ 1.13 = $100 before tax. The HST inside a total is ${fracPct(0.13)} of it at 13%, ${fracPct(0.14)} at 14% and ${fracPct(0.15)} at 15%.` },
    { q: "Which provinces charge HST?", a: `${listNames(HST_PROVS, "en")}. The other provinces charge the GST alone or the GST plus a separate provincial tax.` },
    { q: "What is the HST in Nova Scotia?", a: "14% since April 1, 2025, down from 15%. $100 before tax = $114.00." },
    { q: "What is the difference between HST and GST?", a: "The GST is the 5% federal tax. The HST combines the GST with the provincial sales tax into a single rate, so in Ontario the 13% HST is 5% federal plus 8% provincial." },
    { q: "Is there HST in Quebec?", a: "No. Quebec charges the 5% GST and its own 9.975% QST separately, for 14.975% in total. Use the Quebec GST QST calculator." },
    { q: "What is HST on $100?", a: "$13.00 in Ontario (total $113.00), $14.00 in Nova Scotia (total $114.00) and $15.00 in New Brunswick, Newfoundland and Labrador and PEI (total $115.00)." }
  ],
  body:
    quickAnswer("en", `<p>The HST is <b>13% in Ontario</b>, <b>14% in Nova Scotia</b> and <b>15% in New Brunswick, Newfoundland and Labrador and PEI</b>. To add it, multiply by 1 + the rate: $100 × 1.13 = <b>$113.00</b>. To remove it, divide: $113 ÷ 1.13 = $100 before tax.</p>`) +
    canadaCard("en", "on", "add", HST_PROVS.map((p) => p.code)) +
    `
  <section class="content" aria-labelledby="hst-rates">
    <h2 id="hst-rates">HST rates by province (2026)</h2>
${hstRatesTable("en")}
    <h2>HST on common amounts: total with tax</h2>
${hstCompareTable("en", HST_AMOUNTS)}
    <h2>Reverse HST calculator: price before tax</h2>
    <p>Divide an HST-included price by 1.13, 1.14 or 1.15 to remove the HST:</p>
${hstCompareTable("en", HST_TOTALS, true)}
    <h2>HST formula</h2>
    <div class="formula">HST = price before tax × rate
Total with HST = price before tax × (1 + rate)
Price before tax = total ÷ (1 + rate)
HST included = total × rate ÷ (1 + rate)</div>
    <ul class="benefits">
      <li>13% HST included = total × 13 ÷ 113 (≈ ${fracPct(0.13)})</li>
      <li>14% HST included = total × 14 ÷ 114 (≈ ${fracPct(0.14)})</li>
      <li>15% HST included = total × 15 ÷ 115 (≈ ${fracPct(0.15)})</li>
    </ul>
    <h2>Why not subtract 13%?</h2>
    <p>The HST was added on the price before tax, so remove it by dividing. On $113, subtracting 13% gives $98.31, which is $1.69 too low. Dividing by 1.13 gives the correct $100.00.</p>
    <h2>HST vs GST</h2>
    <p>The HST is the 5% federal GST and the provincial sales tax charged as one tax: in Ontario, 5% + 8% = 13%; in Nova Scotia, 5% + 9% = 14%; elsewhere, 5% + 10% = 15%. Alberta and the territories charge only the GST: see the <a href="/gst-calculator/">GST calculator</a>. For Ontario's point-of-sale rebates and HST tables, see the <a href="/ontario-sales-tax-calculator/">Ontario sales tax calculator</a>.</p>
    <h2>Nova Scotia HST change</h2>
    <p>Nova Scotia cut its HST from 15% to 14% on April 1, 2025. On $1,000, that's $1,140.00 instead of $1,150.00.</p>
    <h2>Provinces without HST</h2>
    <p>British Columbia, Saskatchewan and Manitoba add a separate PST or RST to the GST (see the <a href="/gst-pst-calculator/">GST PST calculator</a>), and Quebec adds the QST (14.975% in total, see the <a href="/quebec-tax-calculator/">Quebec sales tax calculator</a>). The <a href="/canada-sales-tax-calculator/">Canada sales tax calculator</a> covers every province.</p>
    <p class="note">Rates in force in 2026 per the Canada Revenue Agency. HST is charged as one tax and rounded to the cent.</p>
  </section>`
});

/* GST + PST (BC, SK, MB) — "gst pst calculator" 2,900/mo (KD 17), "gst calculator bc" ~1,300,
 * "gst calculator manitoba" 210, Semrush CA 2026-11-19. Same PROV table and canada.js engine. */
const PST_PROVS = PROV.filter((p) => p.kind === "pst" || p.kind === "rst");
const BC = PROV_BY.bc, SK = PROV_BY.sk, MB = PROV_BY.mb;
const shortTax = (p) => `${TAXNAME.en[p.kind]} ${pct(p.prov, "en", 3)}`;
function pstRatesTable(lang) {
  const rows = PST_PROVS.map((p) => { const t = provTax(p, 100), r = provRemove(p, 100); return `<tr><td>${provName(p, lang)}</td><td>5%</td><td>${shortTax(p)}</td><td><b>${pct(p.rate, lang, 3)}</b></td><td>${money(t.total, lang)}</td><td>${money(r.base, lang)}</td></tr>`; }).join("\n        ");
  return `    <table class="data-table">
      <thead><tr><th>Province</th><th>GST</th><th>Provincial tax</th><th>Total</th><th>$100 + tax</th><th>$100 with tax = before tax</th></tr></thead>
      <tbody>
        ${rows}
      </tbody>
    </table>`;
}
/* Total (or price before tax) in each PST province; GST and PST each rounded to the cent. */
function pstCompareTable(lang, amounts, reverse = false) {
  const head = PST_PROVS.map((p) => `<th>${p.code.toUpperCase()} ${pct(p.rate, lang, 3)}</th>`).join("");
  const rows = amounts.map((a) => `<tr><td>${money(a, lang)}</td>${PST_PROVS.map((p) => `<td>${money(reverse ? provRemove(p, a).base : provTax(p, a).total, lang)}</td>`).join("")}</tr>`).join("\n        ");
  return `    <table class="data-table">
      <thead><tr><th>${reverse ? "Price with tax" : "Before tax"}</th>${head}</tr></thead>
      <tbody>
        ${rows}
      </tbody>
    </table>`;
}
const PST_AMOUNTS = [1, 5, 10, 20, 25, 50, 75, 100, 200, 250, 500, 1000, 2000, 5000, 10000];
const PST_TOTALS = [10, 20, 50, 100, 111, 112, 200, 500, 1000, 5000];

pages.push({
  url: "/gst-pst-calculator/",
  modified: "2026-11-19",
  out: "gst-pst-calculator/index.html",
  lang: "en",
  showCalc: false,
  extraJs: ["/assets/js/canada.js"],
  featureList: ["GST 5% + PST/RST shown separately", "British Columbia, Saskatchewan and Manitoba", "Add or remove tax", "2026 rates"],
  title: `GST PST Calculator 2026: BC ${pct(BC.rate, "en", 3)}, Saskatchewan ${pct(SK.rate, "en", 3)}, Manitoba ${pct(MB.rate, "en", 3)}`,
  desc: `GST + PST calculator for 2026: British Columbia 5% GST + 7% PST, Saskatchewan 5% + 6% PST, Manitoba 5% + 7% RST. $100 in BC = ${money(provTax(BC, 100).total, "en")}. Add or remove GST and PST, shown separately.`,
  h1: "GST PST Calculator",
  intro: "Pick British Columbia, Saskatchewan or Manitoba, enter an amount and see the GST and PST separately. Works in reverse too.",
  crumbs: [{ name: "Home", href: "/quebec-tax-calculator/" }, { name: "Canada Sales Tax Calculator", href: "/canada-sales-tax-calculator/" }, { name: "GST PST Calculator", href: "/gst-pst-calculator/" }],
  faqs: [
    { q: "How do you calculate GST and PST?", a: `Multiply the price before tax by 5% for the GST and by the provincial rate for the PST, then add both. In British Columbia: $100 × 5% = $5.00 GST, $100 × 7% = $7.00 PST, total ${money(provTax(BC, 100).total, "en")}.` },
    { q: "Is PST charged on GST?", a: "No. In British Columbia, Saskatchewan and Manitoba, the PST (RST in Manitoba) is calculated on the price before tax, not on the GST, so the two rates simply add up." },
    { q: "How do you remove GST and PST from a total?", a: `Divide the tax-included price by 1 + the combined rate: 1.12 in BC and Manitoba, 1.11 in Saskatchewan. Example: $112 ÷ 1.12 = $100 before tax, including $5.00 GST and $7.00 PST.` },
    { q: "What is the GST and PST in BC?", a: `5% GST plus 7% PST, ${pct(BC.rate, "en", 3)} in total. Some items carry a different PST rate, such as liquor (10%) and higher-priced passenger vehicles.` },
    { q: "What is the sales tax in Saskatchewan?", a: `5% GST plus 6% PST, ${pct(SK.rate, "en", 3)} in total. $100 before tax = ${money(provTax(SK, 100).total, "en")}.` },
    { q: "What is RST in Manitoba?", a: `RST is Manitoba's Retail Sales Tax, its name for the PST: 7%. With the 5% GST, the total is ${pct(MB.rate, "en", 3)}.` },
    { q: "What is not charged PST?", a: "Many basics are exempt from PST, such as basic groceries, prescription drugs and children's clothing, but the rules differ by province. Check with the provincial finance ministry for a specific item." }
  ],
  body:
    quickAnswer("en", `<p><b>British Columbia</b>: 5% GST + 7% PST = <b>${pct(BC.rate, "en", 3)}</b>. <b>Saskatchewan</b>: 5% + 6% PST = <b>${pct(SK.rate, "en", 3)}</b>. <b>Manitoba</b>: 5% + 7% RST = <b>${pct(MB.rate, "en", 3)}</b>. Both taxes are calculated on the price before tax: $100 in BC = $5.00 GST + $7.00 PST = <b>${money(provTax(BC, 100).total, "en")}</b>.</p>`) +
    canadaCard("en", "bc", "add", PST_PROVS.map((p) => p.code)) +
    `
  <section class="content" aria-labelledby="pst-rates">
    <h2 id="pst-rates">GST and PST rates by province (2026)</h2>
${pstRatesTable("en")}
    <h2>BC GST and PST on common amounts</h2>
${provAmountTable("en", BC, PST_AMOUNTS)}
    <h2>Total with GST and PST: BC, Saskatchewan, Manitoba</h2>
${pstCompareTable("en", PST_AMOUNTS)}
    <h2>Removing GST and PST: price before tax</h2>
    <p>Divide a tax-included price by 1.12 (BC, Manitoba) or 1.11 (Saskatchewan):</p>
${pstCompareTable("en", PST_TOTALS, true)}
    <h2>GST PST formula</h2>
    <div class="formula">GST = price before tax × 0.05
PST = price before tax × PST rate
Total = price before tax + GST + PST
Price before tax = total ÷ (1 + 0.05 + PST rate)</div>
    <p>The PST is not charged on the GST: both are calculated on the same price before tax. Each tax is rounded to the cent, which is why a reverse calculation can be a cent off.</p>
    <h2>Why not subtract 12%?</h2>
    <p>The taxes were added on the price before tax, so remove them by dividing. On $112, subtracting 12% gives $98.56, which is $1.44 too low. Dividing by 1.12 gives the correct $100.00.</p>
    <h2>PST in British Columbia, Saskatchewan and Manitoba</h2>
    <ul class="benefits">
      <li><b>British Columbia</b>: 7% PST, administered by the BC government, charged on most goods and some services. Liquor is taxed at 10% and higher-priced passenger vehicles at higher rates.</li>
      <li><b>Saskatchewan</b>: 6% PST, charged on most goods and many services.</li>
      <li><b>Manitoba</b>: 7% RST (Retail Sales Tax), Manitoba's name for its PST.</li>
    </ul>
    <h2>Other provinces</h2>
    <p>Alberta and the territories charge only the 5% GST: see the <a href="/gst-calculator/">GST calculator</a>. Ontario and the Atlantic provinces combine both into one HST: see the <a href="/hst-calculator/">HST calculator</a>. Quebec works like the PST provinces with its own 9.975% QST: see the <a href="/quebec-tax-calculator/">Quebec sales tax calculator</a>. The <a href="/canada-sales-tax-calculator/">Canada sales tax calculator</a> covers every province.</p>
    <p class="note">Rates in force in 2026 per the Canada Revenue Agency and the BC, Saskatchewan and Manitoba finance ministries.</p>
  </section>`
});

/* Méthode rapide TPS/TVQ (FR) — "déclaration tps tvq" 480/mo, "remise tps tvq" 140, "méthode rapide
 * tps tvq" 110 (KD 13, CPC 5,73 $), "numéro tps tvq" 90 (Semrush CA, 2026-11-19). Engine shared with
 * the page: assets/js/rapide.js. Rules: Revenu Québec (méthode rapide) and CRA RC4058. */
const QM = require("./assets/js/rapide.js");
{ const t = QM.compute(20000, "services", 0); if (t.gstRemit !== 546 || t.qstRemit !== 1231.72) throw new Error("rapide.js no longer matches Revenu Québec's worked example"); }
const qmPct = (r) => pct(r, "fr", 3);
function qmTable(type, sales) {
  const rows = sales.map((v) => { const x = QM.compute(v, type, 0); return `<tr><td>${moneyInt(v, "fr")}</td><td>${money(r2(x.gstCollected + x.qstCollected), "fr")}</td><td>${money(x.gstRemit, "fr")}</td><td>${money(x.qstRemit, "fr")}</td><td>${money(x.kept, "fr")}</td></tr>`; }).join("\n        ");
  return `    <table class="data-table">
      <thead><tr><th>Ventes annuelles avant taxes</th><th>TPS + TVQ perçues</th><th>TPS à remettre</th><th>TVQ à remettre</th><th>Montant conservé</th></tr></thead>
      <tbody>
        ${rows}
      </tbody>
    </table>`;
}
function qmCard() {
  const z = fmtZero("fr");
  return `<div class="card calc" data-qm-root>
    <div data-qm>
    <div class="field">
      <label for="qm-sales">Ventes taxables au Québec pour la période (avant taxes)</label>
      <div class="input-money"><input id="qm-sales" data-qm="sales" type="text" inputmode="decimal" autocomplete="off" placeholder="20 000"><span class="cur" aria-hidden="true">$</span></div>
    </div>
    <div class="field">
      <label for="qm-type">Type d'entreprise</label>
      <select id="qm-type" data-qm="type">
        <option value="services">Services (TPS ${qmPct(QM.R.rates.services.gst)} · TVQ ${qmPct(QM.R.rates.services.qst)})</option>
        <option value="goods">Revente de biens, 40&nbsp;% ou plus des ventes (TPS ${qmPct(QM.R.rates.goods.gst)} · TVQ ${qmPct(QM.R.rates.goods.qst)})</option>
      </select>
    </div>
    <div class="field">
      <label for="qm-prior">Ventes avant taxes déjà déclarées cet exercice (pour le crédit de 1&nbsp;%)</label>
      <div class="input-money"><input id="qm-prior" data-qm="prior" type="text" inputmode="decimal" autocomplete="off" placeholder="0"><span class="cur" aria-hidden="true">$</span></div>
    </div>
    <div class="field">
      <label for="qm-exp">Facultatif&nbsp;: dépenses taxables avant taxes (pour comparer avec la méthode régulière)</label>
      <div class="input-money"><input id="qm-exp" data-qm="expenses" type="text" inputmode="decimal" autocomplete="off" placeholder="0"><span class="cur" aria-hidden="true">$</span></div>
    </div>
    <div class="result" aria-live="polite">
      <div class="breakdown">
        <div class="row"><span class="k">TPS perçue (5&nbsp;%)</span><span class="v" data-qm-out="gstCollected">${z}</span></div>
        <div class="row"><span class="k">TVQ perçue (9,975&nbsp;%)</span><span class="v" data-qm-out="qstCollected">${z}</span></div>
        <div class="row"><span class="k">Crédit de 1&nbsp;% (TPS / TVQ)</span><span class="v"><span data-qm-out="gstCredit">${z}</span> / <span data-qm-out="qstCredit">${z}</span></span></div>
        <div class="row"><span class="k">TPS à remettre</span><span class="v" data-qm-out="gstRemit">${z}</span></div>
        <div class="row"><span class="k">TVQ à remettre</span><span class="v" data-qm-out="qstRemit">${z}</span></div>
      </div>
      <div class="total-box"><span class="lbl">Total à remettre (méthode rapide)</span><span class="amt" data-qm-out="quick">${z}</span></div>
      <div class="rate-row"><span>Montant conservé</span><b data-qm-out="kept">${z}</b></div>
      <div class="rate-row" hidden><span>Méthode régulière (perçu − CTI/RTI)</span><b data-qm-out="regular">${z}</b></div>
      <p class="note" hidden><span data-qm-out="compare"></span></p>
      <p class="note">Ventes au Québec, entreprise établie au Québec. Estimation&nbsp;: confirmez auprès de Revenu Québec.</p>
    </div>
    </div>
  </div>`;
}
const QM_SALES = [30000, 50000, 100000, 200000, 350000];
const QM_EX = QM.compute(100000, "services", 0, 10000);

pages.push({
  url: "/methode-rapide-tps-tvq/",
  modified: "2026-11-19",
  out: "methode-rapide-tps-tvq/index.html",
  lang: "fr",
  showCalc: false,
  extraJs: ["/assets/js/rapide.js"],
  featureList: ["TPS et TVQ à remettre selon la méthode rapide", "Taux services et revente de biens", "Crédit de 1 % suivi sur l'exercice", "Comparaison avec la méthode régulière"],
  title: "Méthode rapide TPS TVQ 2026 : calculatrice (3,6 % et 6,6 %)",
  desc: "Calculez la TPS et la TVQ à remettre avec la méthode rapide au Québec : 3,6 % et 6,6 % pour les services, 1,8 % et 3,4 % pour la revente, crédit de 1 %. Admissibilité, exemples et comparaison avec la méthode régulière.",
  h1: "Méthode rapide TPS TVQ : calculatrice",
  intro: "Entrez vos ventes de la période et obtenez la TPS et la TVQ à remettre à Revenu Québec selon la méthode rapide, crédit de 1 % compris.",
  crumbs: [{ name: "Accueil", href: "/" }, { name: "Méthode rapide TPS TVQ", href: "/methode-rapide-tps-tvq/" }],
  faqs: [
    { q: "Qu'est-ce que la méthode rapide de la TPS et de la TVQ?", a: "Une façon simplifiée de calculer les taxes à remettre&nbsp;: au lieu de soustraire les taxes payées sur chaque dépense, on multiplie ses ventes taxes comprises par un taux fixe. L'entreprise facture toujours 5&nbsp;% de TPS et 9,975&nbsp;% de TVQ à ses clients." },
    { q: "Quels sont les taux de la méthode rapide au Québec?", a: "Pour la plupart des entreprises de services&nbsp;: 3,6&nbsp;% pour la TPS et 6,6&nbsp;% pour la TVQ. Pour les entreprises qui achètent des biens pour les revendre (au moins 40&nbsp;% de leurs ventes)&nbsp;: 1,8&nbsp;% pour la TPS et 3,4&nbsp;% pour la TVQ. Ces taux visent les ventes faites au Québec." },
    { q: "Sur quel montant applique-t-on les taux?", a: "Le taux de TPS s'applique aux ventes taxables TPS comprise, et le taux de TVQ aux ventes taxables TVQ comprise. Sur 20&nbsp;000&nbsp;$ de ventes avant taxes, la base est de 21&nbsp;000&nbsp;$ pour la TPS et de 21&nbsp;995&nbsp;$ pour la TVQ." },
    { q: "Qui peut utiliser la méthode rapide?", a: "Une entreprise inscrite dont les ventes taxables mondiales, y compris celles de ses associés, ne dépassent pas 400&nbsp;000&nbsp;$ TPS comprise (418&nbsp;952&nbsp;$ TVQ comprise) sur quatre trimestres consécutifs parmi les cinq derniers. Les services comptables, juridiques, actuariels, de tenue de livres, de conseil financier ou fiscal et de préparation de déclarations, les institutions financières et les organismes de bienfaisance en sont exclus." },
    { q: "Comment fonctionne le crédit de 1&nbsp;%?", a: "On déduit 1&nbsp;% de la première tranche de 30&nbsp;000&nbsp;$ de ventes admissibles (TPS comprise) et de 31&nbsp;421&nbsp;$ (TVQ comprise) de chaque exercice. La partie inutilisée ne peut pas être reportée à l'exercice suivant." },
    { q: "Comment choisir la méthode rapide?", a: "Au Québec, avec le formulaire FP-2074 (Choix ou révocation du choix de la méthode rapide de comptabilité) de Revenu Québec. Le choix doit rester en vigueur au moins un an avant d'être révoqué." },
    { q: "Peut-on réclamer des CTI et des RTI avec la méthode rapide?", a: "Seulement pour les biens immobilisés (ordinateur, véhicule, mobilier de bureau, par exemple) et les immeubles. Les taxes payées sur les dépenses courantes (téléphone, chauffage, fournitures) ne sont pas réclamées&nbsp;: le taux réduit en tient compte." },
    { q: "Le montant conservé est-il imposable?", a: "Oui. La différence entre les taxes perçues et les taxes remises s'ajoute au revenu de l'entreprise pour l'impôt sur le revenu." }
  ],
  body:
    quickAnswer("fr", `<p>Avec la méthode rapide, une entreprise de services remet <b>3,6&nbsp;% de ses ventes TPS comprise</b> et <b>6,6&nbsp;% de ses ventes TVQ comprise</b>, moins un crédit de 1&nbsp;% sur les premiers 30&nbsp;000&nbsp;$ / 31&nbsp;421&nbsp;$ de l'exercice. Exemple officiel&nbsp;: 20&nbsp;000&nbsp;$ de ventes = <b>546,00&nbsp;$ de TPS</b> et <b>1&nbsp;231,72&nbsp;$ de TVQ</b> à remettre, au lieu de 2&nbsp;995,00&nbsp;$ perçus.</p>`) +
    qmCard() +
    `
  <section class="content" aria-labelledby="qm-rates">
    <h2 id="qm-rates">Taux de la méthode rapide au Québec</h2>
    <table class="data-table">
      <thead><tr><th>Type d'entreprise</th><th>TPS (sur ventes TPS comprise)</th><th>TVQ (sur ventes TVQ comprise)</th></tr></thead>
      <tbody>
        <tr><td>Services et la plupart des entreprises</td><td>${qmPct(QM.R.rates.services.gst)}</td><td>${qmPct(QM.R.rates.services.qst)}</td></tr>
        <tr><td>Revente de biens (achats ≥ 40&nbsp;% des ventes)</td><td>${qmPct(QM.R.rates.goods.gst)}</td><td>${qmPct(QM.R.rates.goods.qst)}</td></tr>
      </tbody>
    </table>
    <p>Le taux réduit de revente s'applique si le coût des biens achetés pour être revendus (taxes comprises, sauf l'épicerie de base) représentait au moins 40&nbsp;% des ventes taxables de l'exercice précédent.</p>
    <h2>Comment calculer la TPS et la TVQ à remettre</h2>
    <div class="formula">TPS à remettre = ventes × 1,05 × taux TPS − crédit de 1 %
TVQ à remettre = ventes × 1,09975 × taux TVQ − crédit de 1 %</div>
    <h3>Exemple de Revenu Québec&nbsp;: entreprise de nettoyage (services)</h3>
    <ul class="benefits">
      <li>1<sup>er</sup> trimestre, 20&nbsp;000&nbsp;$ de ventes&nbsp;: TPS 21&nbsp;000&nbsp;$ × 3,6&nbsp;% = 756,00&nbsp;$ − 210,00&nbsp;$ de crédit = <b>546,00&nbsp;$</b></li>
      <li>TVQ 21&nbsp;995&nbsp;$ × 6,6&nbsp;% = 1&nbsp;451,67&nbsp;$ − 219,95&nbsp;$ de crédit = <b>1&nbsp;231,72&nbsp;$</b></li>
      <li>2<sup>e</sup> trimestre&nbsp;: le crédit ne s'applique qu'au reste des tranches de 30&nbsp;000&nbsp;$ et 31&nbsp;421&nbsp;$ (9&nbsp;000&nbsp;$ et 9&nbsp;426&nbsp;$). La calculatrice le fait avec le champ «&nbsp;ventes déjà déclarées&nbsp;».</li>
    </ul>
    <h2>Combien remet-on sur une année? Entreprise de services</h2>
${qmTable("services", QM_SALES)}
    <h2>Entreprise de revente de biens</h2>
${qmTable("goods", QM_SALES)}
    <p>Calculs sur une année complète, ventes au Québec, crédit de 1&nbsp;% compris. Le montant conservé n'est pas un profit net&nbsp;: il compense les taxes payées sur vos dépenses, que la méthode rapide ne permet pas de réclamer (sauf les biens immobilisés). C'est surtout vrai en revente, où les taxes payées sur les marchandises sont importantes. Ce montant est imposable.</p>
    <h2>Méthode rapide ou méthode régulière?</h2>
    <p>Avec la méthode régulière, vous remettez les taxes perçues moins les taxes payées sur vos dépenses (CTI pour la TPS, RTI pour la TVQ). La méthode rapide est avantageuse quand vos dépenses taxables sont faibles par rapport à vos ventes, ce qui est le cas de beaucoup de consultants et de travailleurs autonomes. Voir <a href="/recuperer-tps-tvq-cti-rti/">comment récupérer la TPS et la TVQ (CTI et RTI)</a>.</p>
    <p>Exemple&nbsp;: entreprise de services, 100&nbsp;000&nbsp;$ de ventes et 10&nbsp;000&nbsp;$ de dépenses taxables sur l'année. Méthode régulière&nbsp;: <b>${money(QM_EX.regular, "fr")}</b> à remettre. Méthode rapide&nbsp;: <b>${money(QM_EX.quick, "fr")}</b>. Écart&nbsp;: ${money(r2(QM_EX.regular - QM_EX.quick), "fr")} de moins avec la méthode rapide. Entrez vos dépenses dans la calculatrice pour comparer.</p>
    <h2>Qui peut utiliser la méthode rapide?</h2>
    <ul class="benefits">
      <li>Ventes taxables mondiales (avec les associés) de 400&nbsp;000&nbsp;$ ou moins TPS comprise, 418&nbsp;952&nbsp;$ ou moins TVQ comprise, sur quatre trimestres consécutifs parmi les cinq derniers</li>
      <li>Exclus&nbsp;: services comptables, juridiques et actuariels, tenue de livres, conseil financier ou fiscal, préparation de déclarations</li>
      <li>Exclus aussi&nbsp;: institutions financières désignées, organismes de bienfaisance, municipalités, universités, collèges, hôpitaux et autres organismes publics</li>
    </ul>
    <p>Les ventes exonérées, les services financiers et les ventes d'immeubles ou de biens immobilisés ne comptent pas dans le seuil. Les ventes détaxées y comptent, mais ne font pas partie de la base de calcul.</p>
    <h2>Déclaration TPS TVQ avec la méthode rapide</h2>
    <ul class="benefits">
      <li>Choisissez la méthode avec le formulaire FP-2074 de Revenu Québec, au plus tard à la date d'échéance de la déclaration de la première période visée (ou au premier jour du deuxième trimestre si vous déclarez une fois par année).</li>
      <li>À chaque déclaration, multipliez vos ventes taxes comprises par les taux, déduisez le crédit de 1&nbsp;% et ajoutez les CTI/RTI sur les biens immobilisés achetés.</li>
      <li>La vente d'un bien immobilisé ou d'un immeuble n'entre pas dans la méthode rapide&nbsp;: remettez toute la taxe perçue.</li>
      <li>Le choix reste en vigueur au moins un an. Après une révocation, il faut attendre un an pour choisir de nouveau la méthode.</li>
    </ul>
    <h2>Ventes hors Québec</h2>
    <p>La calculatrice vise les ventes faites au Québec. Les ventes faites dans d'autres provinces, notamment dans les provinces à TVH, utilisent d'autres taux de remise&nbsp;; consultez Revenu Québec. Pour la TVH elle-même, voyez la <a href="/hst-calculator/">calculatrice TVH</a>.</p>
    <p>À lire aussi&nbsp;: <a href="/seuil-inscription-tps-tvq-quebec/">seuil d'inscription à la TPS/TVQ</a> et <a href="/tps-tvq-travailleur-autonome/">TPS TVQ pour travailleurs autonomes</a>.</p>
    <p class="note">Sources&nbsp;: Revenu Québec, «&nbsp;Méthode rapide de calcul des montants de la TPS et de la TVQ à remettre&nbsp;» et formulaire FP-2074&nbsp;; Agence du revenu du Canada, guide RC4058. Taux en vigueur en 2026.</p>
    <p class="disclaimer">Information générale seulement, et non un avis fiscal ou comptable. Confirmez votre admissibilité et vos montants auprès de Revenu Québec ou d'un professionnel.</p>
  </section>`
});

/* ================================== BLOG =================================== */

/* ---------------------- Nov 25 batch: double down on what Search Console shows works ----------------------
 * Search Console, Nov 1–25 2026: answer-first pages with "2026" in the title and computed tables win
 * (home: "calcul taxes québec 2026", pos 4.4, 3.6% CTR). Province pages have the best CTR on the site
 * (Canada 2.8%, Ontario 2.3%). One page per intent that had impressions but no dedicated page:
 *   calcul tps (480/mo) / calcul tvq (210/mo) — homepage sections from Nov 19 only reach pos 28–60 —,
 *   "tps tvq calculator" (EN, ~150 impr.), tps tvq 2025/2024/2023 (history), "1.14975" (pos 2, 7% CTR),
 *   a tip calculator (new intent), and four French province pages.
 * "prix/montant avec taxes" stays on the homepage (Nov 19 decision; it ranks ~7 there). */
const NOV25 = "2026-11-25";

/* ---- 1. Pourboire (tip) — new intent; "prix avec taxes" stays on the homepage (Nov 19 decision, ranks ~7) ---- */
const TIP_MEALS = [20, 30, 40, 50, 60, 80, 100, 120, 150, 200];
function tipTable() {
  const rows = TIP_MEALS.map((m) => { const t = addTax(m); return `<tr><td>${money(m, "fr")}</td><td>${money(t.total, "fr")}</td>${[0.15, 0.18, 0.2].map((r) => { const tip = r2(m * r); return `<td>${money(tip, "fr")} → <b>${money(r2(t.total + tip), "fr")}</b></td>`; }).join("")}</tr>`; }).join("\n        ");
  return `    <table class="data-table">
      <thead><tr><th>Addition avant taxes</th><th>Avec taxes</th><th>15&nbsp;% → total</th><th>18&nbsp;% → total</th><th>20&nbsp;% → total</th></tr></thead>
      <tbody>
        ${rows}
      </tbody>
    </table>`;
}
function tipCard() {
  const z = fmtZero("fr");
  const rates = [0.15, 0.18, 0.2, 0.25].map((r) => `<button type="button" data-tip-rate="${r}" aria-pressed="${r === 0.15}">${Math.round(r * 100)}&nbsp;%</button>`).join("\n        ");
  return `<div class="card calc" data-tip>
    <div class="field">
      <label for="tip-amount">Addition avant taxes (sous-total)</label>
      <div class="input-money">
        <input id="tip-amount" data-tip-input type="text" inputmode="decimal" autocomplete="off" enterkeyhint="done" placeholder="0,00">
        <span class="cur" aria-hidden="true">$</span>
      </div>
    </div>
    <div class="field">
      <label id="tip-rate-label">Pourboire</label>
      <div class="mode-switch" role="group" aria-labelledby="tip-rate-label">
        ${rates}
      </div>
    </div>
    <div class="field">
      <label for="tip-people">Nombre de personnes</label>
      <input id="tip-people" class="people" data-tip-people type="text" inputmode="numeric" value="1" autocomplete="off">
    </div>
    <div class="result" aria-live="polite">
      <div class="breakdown">
        <div class="row"><span class="k">TPS&nbsp;5&nbsp;%</span><span class="v" data-tip-out="tps">${z}</span></div>
        <div class="row"><span class="k">TVQ&nbsp;9,975&nbsp;%</span><span class="v" data-tip-out="tvq">${z}</span></div>
        <div class="row"><span class="k">Total avec taxes</span><span class="v" data-tip-out="withtax">${z}</span></div>
        <div class="row"><span class="k">Pourboire (sur avant taxes)</span><span class="v" data-tip-out="tip">${z}</span></div>
      </div>
      <div class="total-box">
        <span class="lbl">Total à payer</span>
        <span class="amt" data-tip-out="total">${z}</span>
      </div>
      <div class="rate-row"><span>Par personne</span><b data-tip-out="each">${z}</b></div>
      <div class="actions">
        <button type="button" class="btn-clear" data-tip-clear>Effacer</button>
      </div>
      <p class="note">Taux 2026. Pourboire calculé sur le montant avant taxes, chaque taxe arrondie au cent.</p>
    </div>
  </div>`;
}
const TIP50 = addTax(50), TIP50_15 = r2(50 * 0.15), TIP50_AFTER = r2(TIP50.total * 0.15);
pages.push({
  url: "/calcul-pourboire-quebec/",
  modified: NOV25,
  out: "calcul-pourboire-quebec/index.html",
  lang: "fr",
  showCalc: false,
  extraJs: ["/assets/js/pourboire.js"],
  featureList: ["Pourboire 15, 18, 20 ou 25 %", "Pourboire calculé avant taxes", "TPS, TVQ et partage de l'addition"],
  title: "Calcul pourboire Québec 2026 : avant ou après taxes? (15 % à 20 %)",
  desc: `Calculez le pourboire au Québec : 15 % à 20 % du montant avant taxes. Addition de 50 $ : ${stripTags(money(TIP50.total, "fr"))} avec taxes + ${stripTags(money(TIP50_15, "fr"))} de pourboire. Calculatrice avec TPS, TVQ et partage par personne.`,
  h1: "Calcul du pourboire au Québec (avant taxes)",
  intro: "Entrez le sous-total avant taxes, choisissez le pourboire et le nombre de personnes&nbsp;: la calculatrice ajoute la TPS, la TVQ et le pourboire.",
  crumbs: [{ name: "Accueil", href: "/" }, { name: "Calcul pourboire", href: "/calcul-pourboire-quebec/" }],
  faqs: [
    { q: "Le pourboire se calcule-t-il avant ou après taxes au Québec?", a: `L'usage est de le calculer sur le montant avant taxes. Sur une addition de 50&nbsp;$, 15&nbsp;% avant taxes donne ${money(TIP50_15, "fr")}&nbsp;; calculé sur le total avec taxes (${money(TIP50.total, "fr")}), il serait de ${money(TIP50_AFTER, "fr")}.` },
    { q: "Quel pourboire laisser au restaurant au Québec?", a: "Entre 15&nbsp;% et 20&nbsp;% du montant avant taxes est la norme. 15&nbsp;% pour un service correct, 18&nbsp;% à 20&nbsp;% pour un bon service." },
    { q: "Truc rapide pour calculer le pourboire?", a: "Additionnez la TPS et la TVQ de la facture&nbsp;: elles représentent environ 15&nbsp;% du montant avant taxes (14,975&nbsp;%). C'est un pourboire de 15&nbsp;% calculé presque exactement." },
    { q: "Le pourboire est-il taxable?", a: "Non. Un pourboire laissé volontairement par le client n'est pas soumis à la TPS ni à la TVQ. Les frais de service obligatoires ajoutés par le restaurant, eux, sont taxables." },
    { q: "Comment partager l'addition avec pourboire?", a: "Calculez le total (avant taxes + TPS + TVQ + pourboire), puis divisez-le par le nombre de personnes. La calculatrice le fait automatiquement." }
  ],
  body:
    quickAnswer("fr", `<p>Au Québec, le pourboire se calcule <b>sur le montant avant taxes</b>, généralement <b>15&nbsp;% à 20&nbsp;%</b>. Truc&nbsp;: la TPS + la TVQ de la facture font environ 15&nbsp;%. Exemple&nbsp;: 50&nbsp;$ avant taxes = ${money(TIP50.total, "fr")} avec taxes + ${money(TIP50_15, "fr")} de pourboire = <b>${money(r2(TIP50.total + TIP50_15), "fr")}</b>.</p>`) +
    tipCard() +
    `
  <section class="content" aria-labelledby="tip-table">
    <h2 id="tip-table">Pourboire et total à payer selon l'addition</h2>
    <p>Taxes calculées aux taux 2026 et pourboire calculé sur le montant avant taxes&nbsp;:</p>
${tipTable()}
    <h2>Avant ou après taxes&nbsp;: la différence</h2>
    <p>Calculer le pourboire sur le total avec taxes revient à donner un pourboire sur la TPS et la TVQ&nbsp;: environ 15&nbsp;% de plus que nécessaire. Sur une addition de 100&nbsp;$, 15&nbsp;% avant taxes donne 15,00&nbsp;$, contre ${money(r2(addTax(100).total * 0.15), "fr")} après taxes. Le choix vous appartient, mais l'usage au Québec est avant taxes.</p>
    <h2>Le truc des taxes pour un pourboire de 15&nbsp;%</h2>
    <div class="formula">Pourboire 15 % ≈ TPS + TVQ de la facture
Exemple : 80,00 $ → 4,00 $ + 7,98 $ = 11,98 $ (15 % exact : 12,00 $)</div>
    <p>Pour 20&nbsp;%, prenez 10&nbsp;% du sous-total (déplacez la virgule) et doublez-le&nbsp;: 80&nbsp;$ → 8&nbsp;$ × 2 = 16,00&nbsp;$.</p>
    <h2>Le pourboire est-il taxé?</h2>
    <p>Non. Le pourboire volontaire n'est pas soumis aux taxes. En revanche, des frais de service obligatoires (souvent pour les groupes) font partie du prix et sont taxables. Pour calculer seulement les taxes d'un prix, utilisez le <a href="/">calcul TPS TVQ</a>.</p>
  </section>`
});

/* ---- 2. TPS seule / 3. TVQ seule ---- */
const ONE_TAX_AMOUNTS = [1, 5, 10, 20, 25, 50, 75, 100, 200, 250, 500, 1000, 2000, 5000, 10000];
const QC_INCL_TOTALS = [10, 20, 50, 100, 114.98, 200, 500, 1000, 5000];
function inclTaxTable(which) {
  const rows = QC_INCL_TOTALS.map((t) => { const r = removeTax(t); return `<tr><td>${money(t, "fr")}</td><td>${money(r.base, "fr")}</td><td>${money(which === "tps" ? r.g : r.q, "fr")}</td></tr>`; }).join("\n        ");
  return `    <table class="data-table">
      <thead><tr><th>Total taxes incluses (Québec)</th><th>Avant taxes</th><th>${which === "tps" ? "TPS incluse" : "TVQ incluse"}</th></tr></thead>
      <tbody>
        ${rows}
      </tbody>
    </table>`;
}
const SHARE_TPS = (5 / 114.975 * 100).toFixed(3).replace(".", ",");
const SHARE_TVQ = (9.975 / 114.975 * 100).toFixed(3).replace(".", ",");

pages.push({
  url: "/calcul-tps-quebec/",
  modified: NOV25,
  out: "calcul-tps-quebec/index.html",
  lang: "fr",
  mode: "add",
  featureList: ["Calcul de la TPS seule (5 %)", "TPS incluse dans un prix", "Retirer la TPS (÷ 1,05)"],
  title: "Calcul TPS 2026 : 5 % (100 $ = 5,00 $ de TPS) | TPS seule et incluse",
  desc: "Calculez la TPS seule en 2026 : prix avant taxes × 0,05. 100 $ = 5,00 $ de TPS. TPS incluse dans un prix québécois : total × 4,349 %. Retirer la TPS seule : ÷ 1,05. Tableaux et calculatrice.",
  h1: "Calcul de la TPS (5 %) en 2026",
  intro: "La calculatrice affiche la TPS séparément de la TVQ. Entrez un montant avant taxes, ou choisissez «&nbsp;Retirer les taxes&nbsp;» pour trouver la TPS incluse dans un total.",
  crumbs: [{ name: "Accueil", href: "/" }, { name: "Taux TPS TVQ", href: "/taux-tps-tvq-quebec/" }, { name: "Calcul TPS", href: "/calcul-tps-quebec/" }],
  faqs: [
    { q: "Comment calculer la TPS?", a: "Multipliez le prix avant taxes par 0,05. Exemple&nbsp;: 80&nbsp;$ × 0,05 = 4,00&nbsp;$ de TPS. Au Québec, ajoutez ensuite la TVQ (9,975&nbsp;%) calculée sur le même prix avant taxes." },
    { q: "Quel est le taux de la TPS en 2026?", a: "5&nbsp;%, partout au Canada. Il n'a pas changé depuis le 1<sup>er</sup> janvier 2008." },
    { q: "Comment trouver la TPS incluse dans un prix au Québec?", a: `Multipliez le prix taxes incluses par 5 ÷ 114,975, soit environ ${SHARE_TPS}&nbsp;%. Sur 100&nbsp;$ taxes incluses, la TPS est de ${money(removeTax(100).g, "fr")}.` },
    { q: "Comment retirer seulement la TPS d'un prix?", a: "Si le prix ne contient que la TPS (Alberta, territoires, ou un produit sans TVQ), divisez par 1,05. Exemple&nbsp;: 105&nbsp;$ ÷ 1,05 = 100&nbsp;$ avant TPS." },
    { q: "Qui perçoit la TPS au Québec?", a: "Au Québec, Revenu Québec administre la TPS pour le compte du gouvernement fédéral. Les entreprises produisent une seule déclaration TPS/TVQ auprès de Revenu Québec." },
    { q: "Le congé de TPS est-il terminé?", a: "Oui. L'exemption temporaire de TPS sur certains articles a eu lieu du 14 décembre 2024 au 15 février 2025. La TPS de 5&nbsp;% s'applique de nouveau normalement." }
  ],
  body:
    quickAnswer("fr", `<p>La <b>TPS</b> est la taxe fédérale de <b>5&nbsp;%</b>. Pour la calculer, <b>multipliez le prix avant taxes par 0,05</b>&nbsp;: 100&nbsp;$ = <b>5,00&nbsp;$ de TPS</b>. Dans un prix québécois taxes incluses, la TPS représente environ ${SHARE_TPS}&nbsp;% du total.</p>`) +
    TRUST_FR +
    `
  <section class="content" aria-labelledby="tps-table">
    <h2 id="tps-table">TPS sur les montants courants (5&nbsp;%)</h2>
${flatAddTable("fr", 0.05, "TPS 5&nbsp;%", ONE_TAX_AMOUNTS)}
    <p>Le total de ce tableau ne comprend que la TPS. Au Québec, ajoutez la TVQ ou utilisez le <a href="/">calculateur de taxes</a> pour le total réel.</p>
    <h2>TPS incluse dans un prix taxes incluses (Québec)</h2>
${inclTaxTable("tps")}
    <h2>Formules de la TPS</h2>
    <div class="formula">TPS = prix avant taxes × 0,05
TPS incluse (prix québécois taxes incluses) = total × 5 ÷ 114,975
Prix avant TPS (TPS seule) = total ÷ 1,05</div>
    <h2>Retirer la TPS seule&nbsp;: prix avant TPS</h2>
    <p>Pour un prix qui ne contient que la TPS, par exemple un achat en Alberta&nbsp;:</p>
${flatRemoveTable("fr", 0.05, "TPS", [1.05, 10, 20, 50, 100, 105, 200, 500, 1000])}
    <h2>TPS et TVQ&nbsp;: deux taxes sur le même prix</h2>
    <p>Au Québec, la TPS et la TVQ se calculent toutes les deux sur le prix avant taxes. La TVQ ne se calcule pas sur la TPS. Pour la part provinciale, voir le <a href="/calcul-tvq-quebec/">calcul de la TVQ</a>&nbsp;; pour l'évolution des taux, l'<a href="/historique-taux-tps-tvq/">historique des taux TPS TVQ</a>.</p>
    <h2>Inscription à la TPS</h2>
    <p>Une entreprise doit s'inscrire à la TPS et à la TVQ dès que ses ventes taxables dépassent 30&nbsp;000&nbsp;$ sur quatre trimestres consécutifs. Voir le <a href="/seuil-inscription-tps-tvq-quebec/">seuil d'inscription TPS TVQ</a>.</p>
  </section>`
});

pages.push({
  url: "/calcul-tvq-quebec/",
  modified: NOV25,
  out: "calcul-tvq-quebec/index.html",
  lang: "fr",
  mode: "add",
  featureList: ["Calcul de la TVQ seule (9,975 %)", "TVQ incluse dans un prix", "Taux TVQ 2026"],
  title: "Calcul TVQ 2026 : 9,975 % (100 $ = 9,98 $ de TVQ) | TVQ seule et incluse",
  desc: "Calculez la TVQ seule en 2026 : prix avant taxes × 0,09975. 100 $ = 9,98 $ de TVQ. TVQ incluse dans un prix taxes incluses : total × 8,676 %. La TVQ ne se calcule pas sur la TPS. Tableaux et calculatrice.",
  h1: "Calcul de la TVQ (9,975 %) en 2026",
  intro: "La calculatrice affiche la TVQ séparément de la TPS. Entrez un montant avant taxes, ou choisissez «&nbsp;Retirer les taxes&nbsp;» pour trouver la TVQ incluse dans un total.",
  crumbs: [{ name: "Accueil", href: "/" }, { name: "Taux TPS TVQ", href: "/taux-tps-tvq-quebec/" }, { name: "Calcul TVQ", href: "/calcul-tvq-quebec/" }],
  faqs: [
    { q: "Comment calculer la TVQ?", a: "Multipliez le prix avant taxes par 0,09975 et arrondissez au cent. Exemple&nbsp;: 100&nbsp;$ × 0,09975 = 9,975&nbsp;$, soit 9,98&nbsp;$ de TVQ." },
    { q: "Quel est le taux de la TVQ en 2026?", a: "9,975&nbsp;%. Ce taux est en vigueur depuis le 1<sup>er</sup> janvier 2013." },
    { q: "La TVQ se calcule-t-elle sur la TPS?", a: "Non, plus depuis 2013. La TVQ se calcule sur le prix avant taxes, comme la TPS. Avant 2013, la TVQ (9,5&nbsp;% en 2012) s'appliquait au prix incluant la TPS." },
    { q: "Comment trouver la TVQ incluse dans un prix?", a: `Multipliez le prix taxes incluses par 9,975 ÷ 114,975, soit environ ${SHARE_TVQ}&nbsp;%. Sur 100&nbsp;$ taxes incluses, la TVQ est de ${money(removeTax(100).q, "fr")}.` },
    { q: "Pourquoi la TVQ est-elle de 9,975 % et pas de 10 %?", a: "Lors de l'harmonisation de 2013, le Québec a fixé un taux qui donne exactement le même total qu'en 2012 (9,5&nbsp;% calculé sur le prix plus la TPS = 9,975&nbsp;% du prix). Le total combiné est resté 14,975&nbsp;%." },
    { q: "Qui perçoit la TVQ?", a: "Revenu Québec. Les entreprises inscrites perçoivent la TVQ et la remettent avec la TPS dans une seule déclaration." }
  ],
  body:
    quickAnswer("fr", `<p>La <b>TVQ</b> (taxe de vente du Québec) est de <b>9,975&nbsp;%</b>. Pour la calculer, <b>multipliez le prix avant taxes par 0,09975</b>&nbsp;: 100&nbsp;$ = <b>9,98&nbsp;$ de TVQ</b>. Elle se calcule sur le prix avant taxes, jamais sur la TPS.</p>`) +
    TRUST_FR +
    `
  <section class="content" aria-labelledby="tvq-table">
    <h2 id="tvq-table">TVQ sur les montants courants (9,975&nbsp;%)</h2>
${flatAddTable("fr", 0.09975, "TVQ 9,975&nbsp;%", ONE_TAX_AMOUNTS)}
    <p>Le total de ce tableau ne comprend que la TVQ. Ajoutez la TPS de 5&nbsp;%, ou utilisez le <a href="/">calculateur de taxes</a> pour le montant réel à payer.</p>
    <h2>TVQ incluse dans un prix taxes incluses</h2>
${inclTaxTable("tvq")}
    <h2>Formules de la TVQ</h2>
    <div class="formula">TVQ = prix avant taxes × 0,09975
TVQ incluse = total taxes incluses × 9,975 ÷ 114,975
Prix avant taxes = total ÷ 1,14975</div>
    <h2>Pourquoi 9,975&nbsp;%?</h2>
    <p>Jusqu'en 2012, la TVQ s'appliquait sur le prix plus la TPS&nbsp;: 9,5&nbsp;% × 1,05 = 9,975&nbsp;% du prix. En 2013, le Québec a harmonisé sa taxe avec la TPS&nbsp;: la TVQ se calcule maintenant sur le prix avant taxes, au taux de 9,975&nbsp;%, pour le même total. Voir l'<a href="/historique-taux-tps-tvq/">historique des taux TPS TVQ</a>.</p>
    <h2>Produits sans TVQ</h2>
    <p>Certains biens sont détaxés ou exonérés de TVQ comme de TPS (épicerie de base, médicaments sur ordonnance). D'autres ne portent que la TPS&nbsp;: par exemple les livres imprimés, exemptés de TVQ. À l'inverse, une voiture achetée d'un particulier ne porte que la TVQ, payée à la SAAQ (voir la <a href="/taxe-vehicule-occasion-quebec/">taxe sur un véhicule d'occasion</a>), et une nuitée à l'hôtel ajoute la <a href="/taxe-hebergement-quebec/">taxe sur l'hébergement de 3,5&nbsp;%</a>. Voir les <a href="/produits-sans-taxes-quebec/">produits sans taxes au Québec</a> et le <a href="/calcul-tps-quebec/">calcul de la TPS seule</a>.</p>
  </section>`
});

/* ---- 4. TPS TVQ calculator (EN) — anglophones searching the French acronyms ---- */
pages.push({
  url: "/tps-tvq-calculator/",
  modified: NOV25,
  out: "tps-tvq-calculator/index.html",
  lang: "en",
  mode: "add",
  featureList: ["TPS (GST) and TVQ (QST) calculator", "Add or remove Quebec sales tax", "French tax terms explained"],
  title: "TPS TVQ Calculator 2026: Quebec GST + QST (14.975%) in English",
  desc: "TPS TVQ calculator in English: TPS is the 5% GST, TVQ is the 9.975% QST. $100 + TPS + TVQ = $114.98. Add or remove Quebec sales tax and decode French receipt terms like taxes en sus.",
  h1: "TPS TVQ Calculator (in English)",
  intro: "TPS = GST and TVQ = QST. Enter an amount to add both taxes, or switch to Remove tax for a price that already includes them.",
  crumbs: [{ name: "Home", href: "/quebec-tax-calculator/" }, { name: "TPS TVQ Calculator", href: "/tps-tvq-calculator/" }],
  faqs: [
    { q: "What does TPS TVQ mean?", a: "TPS (taxe sur les produits et services) is the French name of the 5% federal GST. TVQ (taxe de vente du Québec) is the 9.975% Quebec Sales Tax, or QST. Together they add 14.975%." },
    { q: "How do I calculate TPS and TVQ?", a: "Multiply the price before tax by 0.05 for the TPS and by 0.09975 for the TVQ, both on the same price. Or multiply by 1.14975 for the total: $100 becomes $114.98." },
    { q: "Is TVQ calculated on TPS?", a: "No. Since 2013 the TVQ is calculated on the price before tax, not on the price plus TPS." },
    { q: "What does taxes en sus mean?", a: "Plus tax: the price shown does not include TPS and TVQ. Taxes incluses means tax included." },
    { q: "How do I remove TPS and TVQ from a price?", a: "Divide the tax-included price by 1.14975. $114.98 ÷ 1.14975 = $100.00 before tax." }
  ],
  body:
    quickAnswer("en", "<p><b>TPS</b> is Quebec's French name for the <b>5% GST</b>; <b>TVQ</b> is the <b>9.975% QST</b>. Both apply to the price before tax, for <b>14.975%</b> in total: multiply by 1.14975, so $100 becomes <b>$114.98</b>. To remove them, divide by 1.14975.</p>") +
    TRUST_EN +
    `
  <section class="content" aria-labelledby="tt-glossary">
    <h2 id="tt-glossary">French tax terms on Quebec receipts</h2>
    <table class="data-table">
      <thead><tr><th>French</th><th>English</th><th>Meaning</th></tr></thead>
      <tbody>
        <tr><td>TPS</td><td>GST</td><td>Federal goods and services tax, 5%</td></tr>
        <tr><td>TVQ</td><td>QST</td><td>Quebec sales tax, 9.975%</td></tr>
        <tr><td>TVH</td><td>HST</td><td>Harmonized sales tax (Ontario, Atlantic provinces)</td></tr>
        <tr><td>Sous-total / avant taxes</td><td>Subtotal / before tax</td><td>Price without TPS and TVQ</td></tr>
        <tr><td>Taxes en sus / + tx</td><td>Plus tax</td><td>Tax is added at the till</td></tr>
        <tr><td>Taxes incluses / tx incl.</td><td>Tax included</td><td>The price is the final total</td></tr>
        <tr><td>N° TPS / N° TVQ</td><td>GST / QST number</td><td>The seller's registration numbers</td></tr>
      </tbody>
    </table>
    <h2>TPS and TVQ on common amounts</h2>
${addTable("en", [1, 5, 10, 20, 25, 50, 75, 100, 200, 250, 500, 1000, 2000, 5000])}
    <h2>TPS TVQ formula</h2>
    <div class="formula">TPS (GST) = price before tax × 0.05
TVQ (QST) = price before tax × 0.09975
Total = price before tax × 1.14975
Price before tax = total ÷ 1.14975</div>
    <h2>Removing TPS and TVQ from a total</h2>
${removeTable("en", [10, 20, 50, 100, 114.98, 200, 500, 1000])}
    <p>For more on reverse calculations, see the <a href="/reverse-tax-calculator-quebec/">reverse tax calculator</a>. For a plain-English overview, read <a href="/what-is-the-tax-in-quebec/">what is the tax in Quebec</a>.</p>
    <p>Prefer the English labels (GST and QST)? Use the <a href="/quebec-tax-calculator/">Quebec sales tax calculator</a>; it gives the same results.</p>
  </section>`
});

/* ---- 5. Historique des taux TPS TVQ (queries "tps tvq 2025/2024/2023") ---- */
/* QST applied on price + GST until Dec 31, 2012; on price alone from Jan 1, 2013. */
const TAX_HISTORY = [
  { per: "2013 à 2026", gst: 0.05, qst: 0.09975, onGst: false },
  { per: "2012", gst: 0.05, qst: 0.095, onGst: true },
  { per: "2011", gst: 0.05, qst: 0.085, onGst: true },
  { per: "2008 à 2010", gst: 0.05, qst: 0.075, onGst: true },
  { per: "juillet 2006 à 2007", gst: 0.06, qst: 0.075, onGst: true },
  { per: "1998 à juin 2006", gst: 0.07, qst: 0.075, onGst: true }
].map((h) => ({ ...h, total: h.gst + h.qst * (h.onGst ? 1 + h.gst : 1) }));
function historyTable() {
  const rows = TAX_HISTORY.map((h) => `<tr><td>${h.per}</td><td>${pct(h.gst, "fr")}</td><td>${pct(h.qst, "fr", 3)}${h.onGst ? " (sur prix + TPS)" : ""}</td><td><b>${pct(h.total, "fr", 3)}</b></td><td>${money((() => { const g = r2(100 * h.gst); return r2(100 + g + r2((h.onGst ? 100 + g : 100) * h.qst)); })(), "fr")}</td></tr>`).join("\n        ");
  return `    <table class="data-table">
      <thead><tr><th>Période</th><th>TPS</th><th>TVQ</th><th>Total</th><th>100&nbsp;$ avec taxes</th></tr></thead>
      <tbody>
        ${rows}
      </tbody>
    </table>`;
}
function yearsTable() {
  const rows = [2026, 2025, 2024, 2023, 2022, 2021, 2020].map((y) => `<tr><td>${y}</td><td>5&nbsp;%</td><td>9,975&nbsp;%</td><td>14,975&nbsp;%</td><td>114,98&nbsp;$</td></tr>`).join("\n        ");
  return `    <table class="data-table">
      <thead><tr><th>Année</th><th>TPS</th><th>TVQ</th><th>Total</th><th>100&nbsp;$ avec taxes</th></tr></thead>
      <tbody>
        ${rows}
      </tbody>
    </table>`;
}
pages.push({
  url: "/historique-taux-tps-tvq/",
  modified: NOV25,
  out: "historique-taux-tps-tvq/index.html",
  lang: "fr",
  mode: "add",
  featureList: ["Taux TPS et TVQ par année", "Historique depuis 1998", "Calculatrice aux taux 2026"],
  title: "TPS TVQ 2025, 2024, 2023 : taux par année (historique depuis 1998)",
  desc: "Taux TPS TVQ par année : 5 % et 9,975 % (14,975 %) en 2026, 2025, 2024 et 2023, inchangés depuis 2013. Historique : TPS 7 % puis 6 %, TVQ calculée sur la TPS avant 2013. Tableau et calculatrice.",
  h1: "Taux TPS TVQ par année : 2026, 2025, 2024, 2023…",
  intro: "Les taux de TPS et de TVQ n'ont pas changé depuis 2013. La calculatrice utilise les taux 2026, identiques à ceux de 2025, 2024 et 2023.",
  crumbs: [{ name: "Accueil", href: "/" }, { name: "Taux TPS TVQ", href: "/taux-tps-tvq-quebec/" }, { name: "Historique", href: "/historique-taux-tps-tvq/" }],
  faqs: [
    { q: "Quel était le taux de TPS TVQ en 2025?", a: "TPS 5&nbsp;% et TVQ 9,975&nbsp;%, soit 14,975&nbsp;%, comme en 2026. Exception&nbsp;: du 14 décembre 2024 au 15 février 2025, certains articles étaient exemptés de TPS (congé de TPS); la TVQ s'appliquait quand même." },
    { q: "Quel était le taux de TPS TVQ en 2024 et en 2023?", a: "Le même qu'en 2026&nbsp;: TPS 5&nbsp;%, TVQ 9,975&nbsp;%, total 14,975&nbsp;%. Un calcul de 2023 ou 2024 se fait donc avec la même calculatrice." },
    { q: "Depuis quand la TVQ est-elle de 9,975 %?", a: "Depuis le 1<sup>er</sup> janvier 2013. Avant, la TVQ était de 9,5&nbsp;% (2012) mais se calculait sur le prix plus la TPS, ce qui donnait le même total de 14,975&nbsp;%." },
    { q: "Depuis quand la TPS est-elle de 5 %?", a: "Depuis le 1<sup>er</sup> janvier 2008. Elle était de 7&nbsp;% de 1991 à juin 2006, puis de 6&nbsp;% de juillet 2006 à décembre 2007." },
    { q: "Les taxes vont-elles changer en 2027?", a: "Aucune hausse ni baisse de la TPS ou de la TVQ n'est annoncée à ce jour. Cette page sera mise à jour si un changement est adopté." }
  ],
  body:
    quickAnswer("fr", "<p>En <b>2026, 2025, 2024 et 2023</b>, les taxes au Québec sont les mêmes&nbsp;: <b>TPS 5&nbsp;%</b> + <b>TVQ 9,975&nbsp;%</b> = <b>14,975&nbsp;%</b>. Ces taux n'ont pas changé depuis le 1<sup>er</sup> janvier 2013. 100&nbsp;$ avant taxes = 114,98&nbsp;$, peu importe l'année depuis 2012.</p>") +
    TRUST_FR +
    `
  <section class="content" aria-labelledby="hist-years">
    <h2 id="hist-years">TPS et TVQ de 2020 à 2026</h2>
${yearsTable()}
    <h2>Historique complet des taux TPS et TVQ</h2>
${historyTable()}
    <p>Avant 2013, la TVQ s'appliquait sur le prix <i>plus</i> la TPS (une taxe sur la taxe). Le taux effectif était donc plus élevé que le taux affiché&nbsp;: en 2012, 9,5&nbsp;% × 1,05 = 9,975&nbsp;% du prix.</p>
    <h2>Le congé de TPS de 2024-2025</h2>
    <p>Du 14 décembre 2024 au 15 février 2025, le fédéral a retiré la TPS sur certains articles (repas au restaurant, vêtements et jouets pour enfants, sapins de Noël, livres, etc.). Le Québec n'a pas suivi&nbsp;: la TVQ de 9,975&nbsp;% s'appliquait toujours. Depuis le 16 février 2025, la TPS de 5&nbsp;% s'applique de nouveau.</p>
    <h2>Calculer des taxes d'une année passée</h2>
    <p>Pour une facture de 2013 à aujourd'hui, utilisez la calculatrice ci-dessus ou le <a href="/calcul-taxe-inverse-quebec/">calcul des taxes inversé</a>&nbsp;: les taux sont identiques. Pour une facture plus ancienne, multipliez par le facteur de la période dans le tableau (par exemple × 1,12875 de 2008 à 2010).</p>
    <p class="note">Sources&nbsp;: Agence du revenu du Canada et Revenu Québec. Montants arrondis au cent.</p>
  </section>`
});

/* ---- 6. 1,14975 (query "1.14975": pos 2, 7% CTR) ---- */
const f6 = (x) => x.toFixed(6).replace(".", ",");
const MAGIC = [
  ["1,14975", "Multiplier un prix avant taxes pour obtenir le total", "100 × 1,14975 = 114,98"],
  ["÷ 1,14975", "Diviser un total taxes incluses pour obtenir le prix avant taxes", "114,98 ÷ 1,14975 = 100,00"],
  [f6(1 / 1.14975), "Même chose que ÷ 1,14975, en multipliant", "114,98 × " + f6(1 / 1.14975) + " = 100,00"],
  ["0,14975", "Taxes totales sur un prix avant taxes", "100 × 0,14975 = 14,98"],
  [f6(0.14975 / 1.14975), "Taxes incluses dans un total taxes incluses", "114,98 × " + f6(0.14975 / 1.14975) + " = 14,98"],
  ["0,05", "TPS sur un prix avant taxes", "100 × 0,05 = 5,00"],
  ["0,09975", "TVQ sur un prix avant taxes", "100 × 0,09975 = 9,98"],
  [f6(5 / 114.975), "TPS incluse dans un total", "114,98 × " + f6(5 / 114.975) + " = 5,00"],
  [f6(9.975 / 114.975), "TVQ incluse dans un total", "114,98 × " + f6(9.975 / 114.975) + " = 9,98"]
];
function magicTable() {
  const rows = MAGIC.map(([n, use, ex]) => `<tr><td><b>${n}</b></td><td>${use}</td><td>${ex.replace(/ /g, "&nbsp;")}</td></tr>`).join("\n        ");
  return `    <table class="data-table">
      <thead><tr><th>Nombre</th><th>À quoi il sert</th><th>Exemple</th></tr></thead>
      <tbody>
        ${rows}
      </tbody>
    </table>`;
}
function multiplierTable() {
  const rows = [...PROV].sort((a, b) => a.rate - b.rate).map((p) => `<tr><td>${provName(p, "fr")}</td><td>${pct(p.rate, "fr", 3)}</td><td><b>${String(r2((1 + p.rate) * 100000) / 100000).replace(".", ",")}</b></td></tr>`).join("\n        ");
  return `    <table class="data-table">
      <thead><tr><th>Province</th><th>Taux total</th><th>Multiplicateur</th></tr></thead>
      <tbody>
        ${rows}
      </tbody>
    </table>`;
}
pages.push({
  url: "/1-14975-taxes-quebec/",
  modified: NOV25,
  out: "1-14975-taxes-quebec/index.html",
  lang: "fr",
  mode: "add",
  featureList: ["Multiplicateur 1,14975", "Diviseur pour retirer les taxes", "Multiplicateurs par province"],
  title: "1,14975 : multiplier ou diviser? Le chiffre des taxes au Québec (2026)",
  desc: "1,14975 = 1 + TPS 5 % + TVQ 9,975 %. Multipliez un prix par 1,14975 pour ajouter les taxes (100 $ → 114,98 $), divisez un total par 1,14975 pour les retirer. Tous les nombres utiles et les multiplicateurs par province.",
  h1: "1,14975 : à quoi sert ce chiffre?",
  intro: "1,14975 est le multiplicateur des taxes au Québec. Essayez-le dans la calculatrice&nbsp;: elle multiplie ou divise pour vous.",
  crumbs: [{ name: "Accueil", href: "/" }, { name: "1,14975", href: "/1-14975-taxes-quebec/" }],
  faqs: [
    { q: "Que veut dire 1,14975?", a: "C'est 1 (le prix) + 0,05 (TPS) + 0,09975 (TVQ). Multiplier un prix avant taxes par 1,14975 donne le prix avec taxes au Québec." },
    { q: "Faut-il multiplier ou diviser par 1,14975?", a: "Multipliez pour ajouter les taxes (prix avant taxes → total). Divisez pour les retirer (total taxes incluses → prix avant taxes)." },
    { q: "Pourquoi ne pas multiplier par 0,85025 pour retirer les taxes?", a: `Parce que les taxes ont été ajoutées sur le prix avant taxes. 114,98&nbsp;$ × 0,85025 = 97,76&nbsp;$, soit 2,24&nbsp;$ de trop peu. Le bon facteur est 1 ÷ 1,14975 = ${f6(1 / 1.14975)}.` },
    { q: "1,14975 ou 1,15?", a: "1,14975. Multiplier par 1,15 surestime les taxes de 2,5&nbsp;cents par 100&nbsp;$." },
    { q: "Quel est le multiplicateur des taxes en Ontario?", a: "1,13 (TVH de 13&nbsp;%). En Alberta, 1,05; en Colombie-Britannique et au Manitoba, 1,12." }
  ],
  body:
    quickAnswer("fr", `<p><b>1,14975</b> = 1 + 5&nbsp;% de TPS + 9,975&nbsp;% de TVQ. <b>Multipliez</b> un prix avant taxes par 1,14975 pour obtenir le total (100&nbsp;$ → 114,98&nbsp;$). <b>Divisez</b> un total taxes incluses par 1,14975 pour retrouver le prix avant taxes (114,98&nbsp;$ → 100,00&nbsp;$).</p>`) +
    TRUST_FR +
    `
  <section class="content" aria-labelledby="magic-title">
    <h2 id="magic-title">Tous les nombres utiles des taxes au Québec</h2>
${magicTable()}
    <h2>D'où vient 1,14975?</h2>
    <div class="formula">1 + 0,05 + 0,09975 = 1,14975
prix + TPS + TVQ   = prix avec taxes</div>
    <p>La TPS (5&nbsp;%) et la TVQ (9,975&nbsp;%) se calculent sur le même prix avant taxes&nbsp;: les deux taux s'additionnent simplement. Sur une facture, chaque taxe est arrondie au cent, d'où 114,98&nbsp;$ plutôt que 114,975&nbsp;$.</p>
    <h2>L'erreur à éviter&nbsp;: soustraire 14,975&nbsp;%</h2>
    <p>Pour retirer les taxes, on divise par 1,14975. Soustraire 14,975&nbsp;% du total (× 0,85025) donne un montant trop bas, parce que les taxes représentent environ 13&nbsp;% d'un prix taxes incluses, pas 14,975&nbsp;%. Voir le <a href="/calcul-taxe-inverse-quebec/">calcul des taxes inversé</a>.</p>
    <h2>Le multiplicateur de chaque province</h2>
${multiplierTable()}
    <p>Pour calculer avec ces taux, utilisez le <a href="/calcul-taxes-canada/">calcul des taxes au Canada</a>.</p>
  </section>`
});

/* ---- 7–10. French province pages (best CTR on the site) ---- */
function qcVsProvTable(p, amounts) {
  const rows = amounts.map((a) => { const o = provTax(p, a), q = provTax(QC, a); return `<tr><td>${moneyInt(a, "fr")}</td><td>${money(o.tax, "fr")}</td><td>${money(q.tax, "fr")}</td><td>${money(r2(Math.abs(q.tax - o.tax)), "fr")}</td></tr>`; }).join("\n        ");
  return `    <table class="data-table">
      <thead><tr><th>Achat</th><th>${provName(p, "fr")} (${pct(p.rate, "fr", 3)})</th><th>Québec (14,975&nbsp;%)</th><th>Écart</th></tr></thead>
      <tbody>
        ${rows}
      </tbody>
    </table>`;
}
const PROV_PAGE_AMOUNTS = [1, 5, 10, 20, 25, 50, 75, 100, 200, 500, 1000, 5000];
const mult = (p) => String(r2((1 + p.rate) * 100000) / 100000).replace(".", ",");
function provincePageFr(o) {
  const p = PROV_BY[o.code];
  const t100 = provTax(p, 100);
  const totals = [10, 20, 50, 100, r2(100 * (1 + p.rate)), 200, 500, 1000, 5000];
  pages.push({
    url: o.url,
    modified: NOV25,
    out: o.url.replace(/^\//, "") + "index.html",
    lang: "fr",
    showCalc: false,
    extraJs: ["/assets/js/canada.js"],
    featureList: [`Taxes de vente ${o.de} (${stripTags(pct(p.rate, "fr", 3))})`, "Ajouter ou retirer les taxes", "Comparaison avec le Québec"],
    title: o.title,
    desc: o.desc,
    h1: o.h1,
    intro: `Entrez un montant pour ajouter ou retirer les taxes ${o.de}. Changez de province au besoin.`,
    crumbs: [{ name: "Accueil", href: "/" }, { name: "Calcul taxes Canada", href: "/calcul-taxes-canada/" }, { name: `Calcul taxes ${provName(p, "fr")}`, href: o.url }],
    faqs: o.faqs,
    body:
      quickAnswer("fr", o.answer) +
      canadaCard("fr", o.code) +
      `
  <section class="content" aria-labelledby="${o.code}-table">
    <h2 id="${o.code}-table">Taxes ${o.de} sur des montants courants</h2>
${provAmountTable("fr", p, PROV_PAGE_AMOUNTS)}
    <h2>Retirer les taxes&nbsp;: prix avant taxes ${o.de}</h2>
    <p>Divisez le prix taxes incluses par ${mult(p)}&nbsp;:</p>
${provRemoveTable("fr", p, totals)}
    <h2>Taxes ${o.de} vs au Québec</h2>
${qcVsProvTable(p, [100, 1000, 30000])}
    <div class="formula">Total ${o.de} = prix avant taxes × ${mult(p)}
Prix avant taxes = total ÷ ${mult(p)}
Exemple : 100,00 $ → ${stripTags(money(t100.total, "fr"))}</div>
${o.extra}
    <p>Pour le Québec, utilisez le <a href="/">calcul TPS TVQ</a>&nbsp;; pour les autres provinces, le <a href="/calcul-taxes-canada/">calcul des taxes au Canada</a> ou le <a href="/calcul-taxes-ontario/">calcul des taxes en Ontario</a>.</p>
    <p class="note">Taux en vigueur en 2026 selon l'Agence du revenu du Canada et le ministère des Finances de la province. Chaque taxe est arrondie au cent.</p>
  </section>`
  });
}

const NB = PROV_BY.nb, NS = PROV_BY.ns, AB = PROV_BY.ab;
const AB_CAR = provTax(AB, 30000), QC_CAR = provTax(QC, 30000);

provincePageFr({
  code: "nb",
  url: "/calcul-taxes-nouveau-brunswick/",
  de: "au Nouveau-Brunswick",
  title: "Calcul Taxes Nouveau-Brunswick 2026 : TVH 15 % (100 $ = 115,00 $)",
  desc: "Calculez les taxes au Nouveau-Brunswick : TVH de 15 % (5 % fédéral + 10 % provincial). 100 $ avant taxes = 115,00 $. Retirez la TVH : divisez par 1,15. Tableaux et comparaison avec le Québec.",
  h1: "Calcul des taxes au Nouveau-Brunswick (TVH 15 %)",
  answer: "<p>Au Nouveau-Brunswick, la taxe de vente est la <b>TVH de 15&nbsp;%</b> (5&nbsp;% fédéral + 10&nbsp;% provincial). Multipliez par <b>1,15</b>&nbsp;: 100&nbsp;$ = <b>115,00&nbsp;$</b>. Pour retirer la TVH, divisez par 1,15. C'est à peine plus qu'au Québec (14,975&nbsp;%).</p>",
  faqs: [
    { q: "Quelle est la taxe au Nouveau-Brunswick?", a: "La TVH (taxe de vente harmonisée) de 15&nbsp;%, en vigueur depuis le 1<sup>er</sup> juillet 2016 (elle était de 13&nbsp;% auparavant)." },
    { q: "Comment calculer la TVH au Nouveau-Brunswick?", a: "Multipliez le prix avant taxes par 0,15 pour la TVH, ou par 1,15 pour le total. Exemple&nbsp;: 80&nbsp;$ × 1,15 = 92,00&nbsp;$." },
    { q: "Comment retirer la TVH d'un prix au Nouveau-Brunswick?", a: "Divisez le prix taxes incluses par 1,15. Exemple&nbsp;: 115&nbsp;$ ÷ 1,15 = 100&nbsp;$ avant taxes, dont 15&nbsp;$ de TVH." },
    { q: "Les taxes sont-elles plus élevées au Nouveau-Brunswick qu'au Québec?", a: `Très légèrement&nbsp;: 15&nbsp;% contre 14,975&nbsp;%. Sur 1&nbsp;000&nbsp;$, on paie ${money(provTax(NB, 1000).tax, "fr")} au Nouveau-Brunswick et ${money(provTax(QC, 1000).tax, "fr")} au Québec.` },
    { q: "Quelles provinces ont aussi une TVH de 15 %?", a: "Terre-Neuve-et-Labrador et l'Île-du-Prince-Édouard. La Nouvelle-Écosse est à 14&nbsp;% depuis le 1<sup>er</sup> avril 2025 et l'Ontario à 13&nbsp;%." }
  ],
  extra: `    <h2>Une seule taxe, pas deux</h2>
    <p>Contrairement au Québec, où la TPS et la TVQ apparaissent séparément sur la facture, le Nouveau-Brunswick perçoit une seule taxe&nbsp;: la TVH, administrée par l'Agence du revenu du Canada. Un achat en ligne livré au Nouveau-Brunswick porte la TVH de 15&nbsp;%, même si le vendeur est au Québec.</p>`
});

provincePageFr({
  code: "ns",
  url: "/calcul-taxes-nouvelle-ecosse/",
  de: "en Nouvelle-Écosse",
  title: "Calcul Taxes Nouvelle-Écosse 2026 : TVH 14 % (100 $ = 114,00 $)",
  desc: "Calculez les taxes en Nouvelle-Écosse : TVH de 14 % depuis le 1er avril 2025 (avant : 15 %). 100 $ avant taxes = 114,00 $. Retirez la TVH : divisez par 1,14. Tableaux et comparaison avec le Québec.",
  h1: "Calcul des taxes en Nouvelle-Écosse (TVH 14 %)",
  answer: "<p>En Nouvelle-Écosse, la taxe de vente est la <b>TVH de 14&nbsp;%</b> depuis le 1<sup>er</sup> avril 2025 (5&nbsp;% fédéral + 9&nbsp;% provincial). Multipliez par <b>1,14</b>&nbsp;: 100&nbsp;$ = <b>114,00&nbsp;$</b>. Pour retirer la TVH, divisez par 1,14.</p>",
  faqs: [
    { q: "Quelle est la taxe en Nouvelle-Écosse en 2026?", a: "La TVH de 14&nbsp;%&nbsp;: 5&nbsp;% fédéral et 9&nbsp;% provincial." },
    { q: "Quand la TVH est-elle passée de 15 % à 14 % en Nouvelle-Écosse?", a: "Le 1<sup>er</sup> avril 2025. Les achats faits avant cette date portaient la TVH de 15&nbsp;%." },
    { q: "Comment calculer la TVH en Nouvelle-Écosse?", a: "Multipliez le prix avant taxes par 0,14 pour la TVH, ou par 1,14 pour le total. Exemple&nbsp;: 50&nbsp;$ × 1,14 = 57,00&nbsp;$." },
    { q: "Comment retirer la TVH d'un prix en Nouvelle-Écosse?", a: "Divisez le prix taxes incluses par 1,14. Exemple&nbsp;: 114&nbsp;$ ÷ 1,14 = 100&nbsp;$ avant taxes." },
    { q: "Les taxes sont-elles plus basses en Nouvelle-Écosse qu'au Québec?", a: `Oui, d'environ 1 point&nbsp;: 14&nbsp;% contre 14,975&nbsp;%. Sur 1&nbsp;000&nbsp;$, on paie ${money(provTax(NS, 1000).tax, "fr")} en Nouvelle-Écosse et ${money(provTax(QC, 1000).tax, "fr")} au Québec.` }
  ],
  extra: `    <h2>Avant et après le 1<sup>er</sup> avril 2025</h2>
    <table class="data-table">
      <thead><tr><th>Achat</th><th>TVH 15&nbsp;% (avant)</th><th>TVH 14&nbsp;% (depuis)</th><th>Économie</th></tr></thead>
      <tbody>
        ${[100, 1000, 30000].map((a) => `<tr><td>${moneyInt(a, "fr")}</td><td>${money(r2(a * 0.15), "fr")}</td><td>${money(r2(a * 0.14), "fr")}</td><td>${money(r2(a * 0.01), "fr")}</td></tr>`).join("\n        ")}
      </tbody>
    </table>
    <p>Pour un reçu daté d'avant le 1<sup>er</sup> avril 2025, divisez par 1,15 plutôt que 1,14 pour retrouver le prix avant taxes.</p>`
});

provincePageFr({
  code: "ab",
  url: "/calcul-taxes-alberta/",
  de: "en Alberta",
  title: "Calcul Taxes Alberta 2026 : TPS 5 % seulement (100 $ = 105,00 $)",
  desc: "Calculez les taxes en Alberta : seulement la TPS de 5 %, aucune taxe provinciale. 100 $ avant taxes = 105,00 $. Retirez la TPS : divisez par 1,05. Comparaison avec le Québec (14,975 %).",
  h1: "Calcul des taxes en Alberta (TPS 5 %)",
  answer: "<p>En Alberta, il n'y a <b>pas de taxe de vente provinciale</b>&nbsp;: seule la <b>TPS de 5&nbsp;%</b> s'applique. Multipliez par <b>1,05</b>&nbsp;: 100&nbsp;$ = <b>105,00&nbsp;$</b>. Pour retirer la TPS, divisez par 1,05. C'est environ 10 points de moins qu'au Québec.</p>",
  faqs: [
    { q: "Quelle est la taxe en Alberta?", a: "Seulement la TPS fédérale de 5&nbsp;%. L'Alberta n'a pas de taxe de vente provinciale (TVP)." },
    { q: "Comment calculer les taxes en Alberta?", a: "Multipliez le prix avant taxes par 1,05. Exemple&nbsp;: 80&nbsp;$ × 1,05 = 84,00&nbsp;$, dont 4,00&nbsp;$ de TPS." },
    { q: "Comment retirer la TPS d'un prix en Alberta?", a: "Divisez le prix taxes incluses par 1,05. Exemple&nbsp;: 105&nbsp;$ ÷ 1,05 = 100&nbsp;$ avant taxes." },
    { q: "Combien économise-t-on en Alberta par rapport au Québec?", a: `Sur un achat de 1&nbsp;000&nbsp;$, ${money(provTax(AB, 1000).tax, "fr")} de taxes en Alberta contre ${money(provTax(QC, 1000).tax, "fr")} au Québec. Sur une voiture de 30&nbsp;000&nbsp;$, ${money(AB_CAR.tax, "fr")} contre ${money(QC_CAR.tax, "fr")}.` },
    { q: "Un Québécois qui achète en Alberta paie-t-il la TVQ?", a: "En magasin en Alberta, on ne paie que la TPS. Un bien livré au Québec par un vendeur inscrit porte la TVQ. Pour un véhicule acheté hors Québec puis immatriculé au Québec, la TVQ est généralement payable à l'immatriculation (voir la <a href=\"/taxe-vehicule-occasion-quebec/\">taxe sur un véhicule d'occasion</a>)." }
  ],
  extra: `    <h2>Les autres régions à 5&nbsp;%</h2>
    <p>Le Yukon, les Territoires du Nord-Ouest et le Nunavut n'ont, comme l'Alberta, que la TPS de 5&nbsp;%. Ce sont les taxes de vente les plus basses au Canada. Pour la TPS seule, voir aussi le <a href="/calcul-tps-quebec/">calcul de la TPS</a>.</p>`
});

provincePageFr({
  code: "bc",
  url: "/calcul-taxes-colombie-britannique/",
  de: "en Colombie-Britannique",
  title: "Calcul Taxes Colombie-Britannique 2026 : TPS 5 % + TVP 7 % = 12 %",
  desc: "Calculez les taxes en Colombie-Britannique : TPS 5 % + TVP 7 % = 12 %. 100 $ avant taxes = 112,00 $. Retirez les taxes : divisez par 1,12. Repas au restaurant : TPS seulement. Comparaison avec le Québec.",
  h1: "Calcul des taxes en Colombie-Britannique (TPS + TVP 12 %)",
  answer: "<p>En Colombie-Britannique, on paie la <b>TPS de 5&nbsp;%</b> et la <b>TVP de 7&nbsp;%</b>, soit <b>12&nbsp;%</b>. Multipliez par <b>1,12</b>&nbsp;: 100&nbsp;$ = <b>112,00&nbsp;$</b>. Pour retirer les taxes, divisez par 1,12. Les deux taxes se calculent sur le prix avant taxes.</p>",
  faqs: [
    { q: "Quelle est la taxe en Colombie-Britannique?", a: "La TPS fédérale de 5&nbsp;% plus la TVP (PST) provinciale de 7&nbsp;%, pour 12&nbsp;% au total." },
    { q: "Comment calculer les taxes en Colombie-Britannique?", a: "Multipliez le prix avant taxes par 0,05 pour la TPS et par 0,07 pour la TVP, ou par 1,12 pour le total. Exemple&nbsp;: 50&nbsp;$ × 1,12 = 56,00&nbsp;$." },
    { q: "La TVP se calcule-t-elle sur la TPS en Colombie-Britannique?", a: "Non. La TVP de 7&nbsp;% se calcule sur le prix avant taxes, comme la TPS." },
    { q: "Paie-t-on la TVP au restaurant en Colombie-Britannique?", a: "Non. Les repas au restaurant sont exemptés de la TVP&nbsp;: seule la TPS de 5&nbsp;% s'applique. L'alcool, lui, porte une TVP de 10&nbsp;%." },
    { q: "Les taxes sont-elles plus basses en Colombie-Britannique qu'au Québec?", a: `Oui, d'environ 3 points&nbsp;: 12&nbsp;% contre 14,975&nbsp;%. Sur 1&nbsp;000&nbsp;$, ${money(provTax(BC, 1000).tax, "fr")} contre ${money(provTax(QC, 1000).tax, "fr")} au Québec.` }
  ],
  extra: `    <h2>Exceptions à la TVP de 7&nbsp;%</h2>
    <ul class="benefits">
      <li>Repas au restaurant&nbsp;: TPS 5&nbsp;% seulement (pas de TVP).</li>
      <li>Alcool&nbsp;: TVP de 10&nbsp;% + TPS 5&nbsp;%.</li>
      <li>Vêtements et chaussures pour enfants, épicerie de base, médicaments sur ordonnance&nbsp;: pas de TVP.</li>
      <li>Véhicules&nbsp;: TVP de 7&nbsp;% à 20&nbsp;% selon le prix.</li>
    </ul>
    <p>Le Manitoba (TVD 7&nbsp;%) a le même total de 12&nbsp;%. Pour comparer, voir le <a href="/gst-pst-calculator/">GST PST calculator</a> (anglais).</p>`
});


/* ===================== Dec 2 2026 (Batch 1): payment dates + statutory holidays =====================
 * Dates copied from official pages on 2026-12-02 (research/2026-12-02/README.md). Nothing is extrapolated:
 * a date set an official page no longer shows (RRQ / allocation famille Jan–Oct 2026) is left out, and the
 * solidarity credit stays empty until someone reads Revenu Québec's page (it blocks automated reads). */
const MONTHS_D = { fr: ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"], en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"] };
const DOW = { fr: ["dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"], en: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] };
const isoDate = (y, m, d) => `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
const dowOf = (iso) => { const [y, m, d] = iso.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); };
function dayLabel(iso, lang, withDow = true) {
  const [y, m, d] = iso.split("-").map(Number), en = lang === "en";
  const dow = DOW[en ? "en" : "fr"][dowOf(iso)];
  if (en) return `${withDow ? dow + ", " : ""}${MONTHS_D.en[m - 1]} ${d}, ${y}`;
  return `${withDow ? dow + " " : ""}${d === 1 ? "1<sup>er</sup>" : d} ${MONTHS_D.fr[m - 1]} ${y}`;
}
const plainDay = (iso, lang, withDow = true) => stripTags(dayLabel(iso, lang, withDow)).replace(/1er/, "1er");
const nextOf = (dates, from = DEC2) => dates.find((d) => d >= from) || null;
const CHECKED_FR = "vérifié le 2 décembre 2026", CHECKED_EN = "checked December 2, 2026";

const SRC = {
  cal: { fr: "https://www.canada.ca/fr/services/prestations/calendrier.html", en: "https://www.canada.ca/en/services/benefits/calendar.html", name: { fr: "Canada.ca, calendrier des paiements de prestations", en: "Canada.ca, benefit payment calendar" } },
  cra: { fr: "https://www.canada.ca/fr/agence-revenu/services/prestations-enfants-familles/dates-versement-prestations.html", en: "https://www.canada.ca/en/revenue-agency/services/child-family-benefits/benefit-payment-dates.html", name: { fr: "ARC, dates de versement des prestations", en: "CRA, benefit payment dates" } },
  rq: { fr: "https://www.retraitequebec.gouv.qc.ca/fr/dates-de-paiement/Pages/dates-de-paiement.aspx", en: "https://www.retraitequebec.gouv.qc.ca/en/payment-dates", name: { fr: "Retraite Québec, dates de paiement", en: "Retraite Québec, payment dates" } },
  rvq: { fr: "https://www.revenuquebec.ca/fr/citoyens/credits-dimpot/credit-dimpot-pour-solidarite/", en: "https://www.revenuquebec.ca/en/citizens/tax-credits/solidarity-tax-credit/", name: { fr: "Revenu Québec, crédit d'impôt pour solidarité", en: "Revenu Québec, solidarity tax credit" } }
};
/* Owner: after reading the Revenu Québec page, paste the dates here ("YYYY-MM-DD"); the table and box then appear. */
const SOLIDARITY_DATES = [];
const BENEFITS = [
  { key: "rrq", src: "rq",
    fr: { name: "Rente de retraite du RRQ", short: "RRQ (rente de retraite)", rule: "Retraite Québec verse la rente «&nbsp;le dernier jour ouvrable de chaque mois&nbsp;». Les dates de janvier à octobre 2026 ne sont plus affichées sur sa page; seules celles qu'elle publie figurent ici." },
    en: { name: "QPP retirement pension (RRQ)", short: "QPP pension", rule: "Retraite Québec pays the pension “on the last working day of the month”. Its page no longer lists January–October 2026, so only the dates it publishes are shown here." },
    dates: ["2026-11-30", "2026-12-30", "2027-01-29", "2027-02-26", "2027-03-31", "2027-04-30", "2027-05-31", "2027-06-30", "2027-07-30", "2027-08-31", "2027-09-29", "2027-10-29", "2027-11-30", "2027-12-30"] },
  { key: "gst", src: "cra",
    fr: { name: "Crédit pour la TPS/TVH", short: "Crédit TPS", rule: "Versé tous les trois mois par l'Agence du revenu du Canada; la période de paiement va de juillet à juin. Depuis juillet 2026, Canada.ca le présente sous le nom anglais «&nbsp;Canada Groceries and Essentials Benefit&nbsp;» (anciennement le crédit pour la TPS/TVH)." },
    en: { name: "GST/HST credit (Canada Groceries and Essentials Benefit)", short: "GST/HST credit", rule: "Paid every three months by the CRA; the payment period runs July to June. Since July 2026 Canada.ca lists it as the Canada Groceries and Essentials Benefit (formerly the GST/HST credit)." },
    dates: ["2026-01-05", "2026-04-02", "2026-07-03", "2026-10-05", "2027-01-05", "2027-04-05", "2027-07-05", "2027-10-05"] },
  { key: "ccb", src: "cra",
    fr: { name: "Allocation canadienne pour enfants (ACE)", short: "ACE", rule: "Versée chaque mois par l'ARC. Attendez 5 jours ouvrables après la date avant de communiquer avec l'ARC si le dépôt n'est pas arrivé." },
    en: { name: "Canada child benefit (CCB)", short: "CCB", rule: "Paid monthly by the CRA. Wait 5 working days after the date before contacting the CRA about a missing payment." },
    dates: ["2026-01-20", "2026-02-20", "2026-03-20", "2026-04-20", "2026-05-20", "2026-06-19", "2026-07-20", "2026-08-20", "2026-09-18", "2026-10-20", "2026-11-20", "2026-12-11", "2027-01-20", "2027-02-19", "2027-03-19", "2027-04-20", "2027-05-20", "2027-06-18", "2027-07-20", "2027-08-20", "2027-09-20", "2027-10-20", "2027-11-19", "2027-12-13"] },
  { key: "af", src: "rq",
    fr: { name: "Allocation famille (Retraite Québec), versement trimestriel", short: "Allocation famille", rule: "Versée par défaut tous les trois mois&nbsp;: en juillet pour juillet à septembre, en octobre pour octobre à décembre, en janvier pour janvier à mars et en avril pour avril à juin. Sur demande, elle peut être versée chaque mois (11-02, 12-01 en 2026; voir le tableau mensuel). Le supplément pour l'achat de fournitures scolaires est versé une fois par année, en juillet (2 juillet 2027)." },
    en: { name: "Quebec family allowance (Allocation famille), quarterly", short: "Family allowance", rule: "Paid every three months by default: in July for July–September, October for October–December, January for January–March and April for April–June. Families can ask for monthly payments (see the monthly table). The school supplies supplement is paid once a year, in July (July 2, 2027)." },
    dates: ["2027-01-05", "2027-04-01", "2027-07-02", "2027-10-01"],
    monthly: ["2026-11-02", "2026-12-01", "2027-01-05", "2027-02-01", "2027-03-01", "2027-04-01", "2027-05-03", "2027-06-01", "2027-07-02", "2027-08-02", "2027-09-01", "2027-10-01", "2027-11-01", "2027-12-01"] },
  { key: "oas", src: "cal",
    fr: { name: "Pension de la Sécurité de la vieillesse (PSV)", short: "PSV", rule: "Versée chaque mois par Service Canada. Les montants sont révisés en janvier, avril, juillet et octobre. Le Régime de pensions du Canada (RPC) est payé aux mêmes dates, mais les travailleurs du Québec cotisent au RRQ." },
    en: { name: "Old Age Security (OAS)", short: "OAS", rule: "Paid monthly by Service Canada; amounts are reviewed in January, April, July and October. CPP is paid on the same dates, but Quebec workers are covered by the QPP (RRQ) instead." },
    dates: ["2026-01-28", "2026-02-25", "2026-03-27", "2026-04-28", "2026-05-27", "2026-06-26", "2026-07-29", "2026-08-27", "2026-09-25", "2026-10-28", "2026-11-26", "2026-12-22", "2027-01-27", "2027-02-24", "2027-03-25", "2027-04-28", "2027-05-27", "2027-06-28", "2027-07-28", "2027-08-27", "2027-09-27", "2027-10-27", "2027-11-26", "2027-12-22"] }
];
if (SOLIDARITY_DATES.length) BENEFITS.splice(2, 0, { key: "sol", src: "rvq",
  fr: { name: "Crédit d'impôt pour solidarité", short: "Solidarité", rule: "Versé par Revenu Québec, selon le montant&nbsp;: chaque mois, tous les trois mois ou une fois par année." },
  en: { name: "Quebec solidarity tax credit", short: "Solidarity credit", rule: "Paid by Revenu Québec monthly, quarterly or once a year depending on the amount." },
  dates: SOLIDARITY_DATES });

function datesTable(lang, id, dates) {
  const fr = lang !== "en";
  const nx = nextOf(dates);
  const rows = dates.map((d) => `<tr data-date="${d}"${d === nx ? ' class="next"' : d < DEC2 ? ' class="past"' : ""}><td>${dayLabel(d, lang, false)}</td><td>${DOW[fr ? "fr" : "en"][dowOf(d)]}</td></tr>`).join("\n        ");
  return `    <table class="data-table dates wrap" id="${id}" data-dates>
      <thead><tr><th>${fr ? "Date de versement" : "Payment date"}</th><th>${fr ? "Jour" : "Day"}</th></tr></thead>
      <tbody>
        ${rows}
      </tbody>
    </table>`;
}
const srcLine = (lang, key) => { const s = SRC[key], fr = lang !== "en"; return `<p class="note">Source&nbsp;: <a href="${s[fr ? "fr" : "en"]}" rel="noopener">${s.name[fr ? "fr" : "en"]}</a>, ${fr ? CHECKED_FR : CHECKED_EN}.</p>`; };
function nextPayBox(lang) {
  const fr = lang !== "en";
  const items = BENEFITS.map((b) => `<li><span>${b[fr ? "fr" : "en"].short}</span><b data-next-for="pay-${b.key}-${lang}">${nextOf(b.dates) ? dayLabel(nextOf(b.dates), lang) : (fr ? "pas encore publiée" : "not yet published")}</b></li>`).join("");
  return `<div class="next-box"><span class="tag">${fr ? "Prochain versement" : "Next payment"}</span><ul>${items}</ul></div>`;
}
function benefitSections(lang) {
  const fr = lang !== "en", L = fr ? "fr" : "en";
  let html = "";
  for (const b of BENEFITS) {
    html += `
    <h2 id="h-${b.key}">${fr ? `${b.fr.name}&nbsp;: dates de versement 2026` : `${b.en.name}: 2026 payment dates`}</h2>
    <p>${b[L].rule}</p>
${datesTable(lang, `pay-${b.key}-${lang}`, b.dates)}`;
    if (b.monthly) html += `
    <h3>${fr ? "Allocation famille, versement mensuel (sur demande)" : "Family allowance, monthly payments (on request)"}</h3>
${datesTable(lang, `pay-afm-${lang}`, b.monthly)}`;
    html += `
    ${srcLine(lang, b.src)}`;
  }
  if (!SOLIDARITY_DATES.length) html += fr ? `
    <h2 id="h-sol">Crédit d'impôt pour solidarité&nbsp;: dates de versement</h2>
    <p>Le crédit d'impôt pour solidarité est versé par Revenu Québec par dépôt direct, chaque mois, tous les trois mois ou une fois par année selon son montant. Nous n'affichons ses dates qu'après les avoir relevées sur la page officielle&nbsp;: consultez le calendrier de <a href="${SRC.rvq.fr}" rel="noopener">Revenu Québec</a>.</p>` : `
    <h2 id="h-sol">Quebec solidarity tax credit: payment dates</h2>
    <p>Revenu Québec pays the solidarity tax credit by direct deposit, monthly, quarterly or once a year depending on the amount. We only list its dates once copied from the official page: see <a href="${SRC.rvq.en}" rel="noopener">Revenu Québec's calendar</a>.</p>`;
  return html;
}
const NEXT = Object.fromEntries(BENEFITS.map((b) => [b.key, nextOf(b.dates)]));
const PAY_URL = { fr: "/dates-versement-2026-quebec/", en: "/quebec-payment-dates-2026/" };

pages.push({
  url: PAY_URL.fr,
  modified: DEC2,
  out: "dates-versement-2026-quebec/index.html",
  pair: [PAY_URL.fr, PAY_URL.en],
  lang: "fr",
  showCalc: false,
  extraJs: ["/assets/js/dates.js"],
  featureList: ["Dates de versement 2026 et 2027", "Prochain versement calculé automatiquement", "Sources officielles"],
  title: "Dates de versement 2026 au Québec : crédit TPS, solidarité, RRQ, allocations",
  desc: `Dates de versement 2026 au Québec : RRQ le ${plainDay(NEXT.rrq, "fr", false)}, ACE le ${plainDay(NEXT.ccb, "fr", false)}, PSV le ${plainDay(NEXT.oas, "fr", false)}, crédit TPS le ${plainDay(NEXT.gst, "fr", false)}. Sources officielles.`,
  h1: "Dates de versement 2026 au Québec",
  intro: `Prochains versements&nbsp;: rente du RRQ le <b>${dayLabel(NEXT.rrq, "fr")}</b>, allocation canadienne pour enfants le <b>${dayLabel(NEXT.ccb, "fr")}</b>, pension de vieillesse le <b>${dayLabel(NEXT.oas, "fr")}</b> et crédit TPS le <b>${dayLabel(NEXT.gst, "fr")}</b>.`,
  crumbs: [{ name: "Accueil", href: "/" }, { name: "Dates de versement 2026", href: PAY_URL.fr }],
  faqs: [
    { q: "Quand est versé le crédit TPS en 2026?", a: `Le crédit pour la TPS/TVH a été versé les 5 janvier, 2 avril, 3 juillet et 5 octobre 2026; le prochain versement est le ${dayLabel(NEXT.gst, "fr")}. Il est payé tous les trois mois par l'Agence du revenu du Canada.` },
    { q: "Quelle est la date de paiement de la RRQ en décembre 2026?", a: `Le ${dayLabel("2026-12-30", "fr")}. Retraite Québec verse la rente de retraite le dernier jour ouvrable de chaque mois; en janvier 2027, ce sera le ${dayLabel("2027-01-29", "fr")}.` },
    { q: "Quand est versée l'allocation famille?", a: `Le prochain versement trimestriel est le ${dayLabel(NEXT.af, "fr")} (janvier à mars). Les familles qui ont demandé le versement mensuel reçoivent l'allocation le ${dayLabel("2026-12-01", "fr", false)}, puis le ${dayLabel("2027-01-05", "fr", false)}.` },
    { q: "Quand est payée l'allocation canadienne pour enfants en décembre 2026?", a: `Le ${dayLabel("2026-12-11", "fr")}, plus tôt que le 20 habituel à cause des Fêtes. En janvier 2027, ce sera le ${dayLabel("2027-01-20", "fr", false)}.` },
    { q: "Quand reçoit-on la pension de la Sécurité de la vieillesse en décembre 2026?", a: `Le ${dayLabel("2026-12-22", "fr")}. La PSV est versée chaque mois par Service Canada; en janvier 2027, ce sera le ${dayLabel("2027-01-27", "fr", false)}.` },
    { q: "Pourquoi mon dépôt n'est-il pas arrivé à la date prévue?", a: "Un dépôt direct peut prendre quelques jours à apparaître selon votre banque. L'ARC demande d'attendre 5 jours ouvrables après la date de versement avant de la contacter." },
    { q: "La RRQ et le RPC sont-ils payés le même jour?", a: "Non. Le RPC (Régime de pensions du Canada) est payé aux mêmes dates que la PSV (par exemple le 22 décembre 2026), alors que la rente du RRQ est versée le dernier jour ouvrable du mois (30 décembre 2026). Au Québec, les travailleurs cotisent au RRQ." }
  ],
  body:
    nextPayBox("fr") +
    `
  <p class="note">Le prochain versement est calculé à partir de la date du jour. Toutes les dates proviennent des pages officielles (Canada.ca, Retraite Québec, Revenu Québec), ${CHECKED_FR}. English version&nbsp;: <a href="${PAY_URL.en}" hreflang="en-CA" lang="en">Quebec pension and benefit payment dates 2026</a>.</p>
  <section class="content" aria-labelledby="h-rrq">${benefitSections("fr")}
  </section>
  <section class="content" aria-labelledby="pay-calc">
    <h2 id="pay-calc">Combien recevrez-vous? Calculatrices utiles</h2>
    <p>Une rente ou une allocation n'est pas taxée à l'achat, mais vos dépenses le sont&nbsp;: le <a href="/">calcul des taxes 2026</a> ajoute la TPS et la TVQ (100&nbsp;$ → 114,98&nbsp;$). Pour un salaire, le <a href="/calcul-salaire-net-quebec/">calcul du salaire net</a> estime ce qui reste après impôts, RRQ, AE et RQAP, et le <a href="/calcul-impot-quebec/">calcul de l'impôt</a> détaille l'impôt fédéral et du Québec. Les jours fériés qui décalent certains dépôts sont sur la page <a href="/jours-feries-quebec-2026/">jours fériés 2026 au Québec</a>.</p>
  </section>`
});

pages.push({
  url: PAY_URL.en,
  modified: DEC2,
  out: "quebec-payment-dates-2026/index.html",
  pair: [PAY_URL.fr, PAY_URL.en],
  lang: "en",
  showCalc: false,
  extraJs: ["/assets/js/dates.js"],
  featureList: ["2026 and 2027 payment dates", "Next payment worked out from today's date", "Official sources"],
  title: "Quebec Pension Payment Dates 2026 (QPP, OAS, GST Credit, CCB)",
  desc: `Quebec pension dates 2026: QPP on ${plainDay(NEXT.rrq, "en", false)}, OAS on ${plainDay(NEXT.oas, "en", false)}, CCB on ${plainDay(NEXT.ccb, "en", false)}, GST credit on ${plainDay(NEXT.gst, "en", false)}. Official dates.`,
  h1: "Quebec Pension and Benefit Payment Dates 2026",
  intro: `Next payments: Quebec Pension Plan (QPP) on <b>${dayLabel(NEXT.rrq, "en")}</b>, Old Age Security on <b>${dayLabel(NEXT.oas, "en")}</b>, Canada child benefit on <b>${dayLabel(NEXT.ccb, "en")}</b> and the GST/HST credit on <b>${dayLabel(NEXT.gst, "en")}</b>.`,
  crumbs: [{ name: "Home", href: "/quebec-tax-calculator/" }, { name: "Quebec Payment Dates 2026", href: PAY_URL.en }],
  faqs: [
    { q: "What are the Quebec pension plan payment dates?", a: `The QPP pays on the last working day of each month: ${dayLabel("2026-12-30", "en")} for December 2026, then ${plainDay("2027-01-29", "en", false)}, ${plainDay("2027-02-26", "en", false)} and ${plainDay("2027-03-31", "en", false)}.` },
    { q: "When is the next Quebec pension payment?", a: `${dayLabel(NEXT.rrq, "en")}. Retraite Québec pays the retirement pension on the last working day of each month.` },
    { q: "Are QPP and OAS paid on the same day?", a: "No. OAS (and CPP) are paid on Service Canada's dates, for example December 22, 2026, while the QPP is paid on the last working day of the month, December 30, 2026." },
    { q: "When is the GST credit paid in 2026?", a: `January 5, April 2, July 3 and October 5, 2026; the next payment is ${dayLabel(NEXT.gst, "en")}. Since July 2026 the CRA calls it the Canada Groceries and Essentials Benefit.` },
    { q: "When is the Canada child benefit paid in December 2026?", a: "December 11, 2026, earlier than the usual 20th because of the holidays. January 2027's payment is on January 20." },
    { q: "When is the Quebec family allowance paid?", a: `The next quarterly payment is ${dayLabel(NEXT.af, "en")}. Families on monthly payments receive it on December 1, 2026 and January 5, 2027.` }
  ],
  body:
    nextPayBox("en") +
    `
  <p class="note">The next payment is worked out from today's date. Every date comes from an official page (Canada.ca, Retraite Québec, Revenu Québec), ${CHECKED_EN}. Version française&nbsp;: <a href="${PAY_URL.fr}" hreflang="fr-CA" lang="fr">dates de versement 2026 au Québec</a>.</p>
  <section class="content" aria-labelledby="h-rrq">${benefitSections("en")}
  </section>
  <section class="content" aria-labelledby="pay-calc-en">
    <h2 id="pay-calc-en">Related calculators</h2>
    <p>Pensions and benefits aren't taxed at the till, but what you buy is: the <a href="/quebec-tax-calculator/">Quebec sales tax calculator</a> adds GST and QST ($100 → $114.98). For a salary, the <a href="/quebec-income-tax-calculator/">Quebec income tax calculator</a> shows take-home pay after tax, QPP, EI and QPIP. Holiday dates are on <a href="/quebec-statutory-holidays-2026/">Quebec statutory holidays 2026</a>.</p>
  </section>`
});

/* ---- statutory holidays: LNT art. 60 + Loi sur la fête nationale art. 2 (dates follow the rules in the law) ----
 * Rules as listed by the CNESST, https://www.cnesst.gouv.qc.ca/en/working-conditions/leave/statutory-holidays/statutory-holidays
 * (FR: https://www.cnesst.gouv.qc.ca/fr/conditions-travail/conges/jours-feries-chomes-payes). Checked 2026-12-07; 2027 gives
 * Jan 1, Good Friday Mar 26 / Easter Monday Mar 29, May 24, Jun 24, Jul 1, Sep 6, Oct 11, Dec 25 (scripts/holidays.test.js). */
function easter(y) { const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), mo = Math.floor((h + l - 7 * m + 114) / 31), da = ((h + l - 7 * m + 114) % 31) + 1; return Date.UTC(y, mo - 1, da); }
const fromMs = (ms) => new Date(ms).toISOString().slice(0, 10);
const DAY = 86400000;
function nthMonday(y, m, n) { const first = Date.UTC(y, m - 1, 1), dow = new Date(first).getUTCDay(); return fromMs(first + (((8 - dow) % 7) + 7 * (n - 1)) * DAY); }
function mondayBefore25May(y) { const d25 = Date.UTC(y, 4, 25), dow = new Date(d25).getUTCDay(); return fromMs(d25 - (dow === 1 ? 7 : (dow + 6) % 7) * DAY); }
function holidays(y) {
  const e = easter(y), jul1 = isoDate(y, 7, 1);
  return [
    { d: isoDate(y, 1, 1), fr: "Jour de l'An", en: "New Year's Day", rule: { fr: "1<sup>er</sup> janvier", en: "January 1" } },
    { d: fromMs(e - 2 * DAY), alt: fromMs(e + DAY), fr: "Vendredi saint ou lundi de Pâques", en: "Good Friday or Easter Monday", rule: { fr: "au choix de l'employeur", en: "employer's choice" } },
    { d: mondayBefore25May(y), fr: "Journée nationale des patriotes", en: "National Patriots' Day", rule: { fr: "lundi qui précède le 25 mai", en: "Monday before May 25" } },
    { d: isoDate(y, 6, 24), fr: "Fête nationale du Québec (Saint-Jean-Baptiste)", en: "Fête nationale (St-Jean-Baptiste Day)", rule: { fr: "24 juin", en: "June 24" } },
    { d: dowOf(jul1) === 0 ? isoDate(y, 7, 2) : jul1, fr: "Fête du Canada", en: "Canada Day", rule: { fr: "1<sup>er</sup> juillet (2 juillet si dimanche)", en: "July 1 (July 2 if a Sunday)" } },
    { d: nthMonday(y, 9, 1), fr: "Fête du Travail", en: "Labour Day", rule: { fr: "1<sup>er</sup> lundi de septembre", en: "first Monday of September" } },
    { d: nthMonday(y, 10, 2), fr: "Action de grâce", en: "Thanksgiving", rule: { fr: "2<sup>e</sup> lundi d'octobre", en: "second Monday of October" } },
    { d: isoDate(y, 12, 25), fr: "Noël", en: "Christmas Day", rule: { fr: "25 décembre", en: "December 25" } }
  ];
}
const HOL26 = holidays(2026), HOL27 = holidays(2027);
const NEXT_HOL = [...HOL26, ...HOL27].find((h) => h.d >= DEC2);
const HOL_URL = { fr: "/jours-feries-quebec-2026/", en: "/quebec-statutory-holidays-2026/" };
const CCQ = { summer: ["2026-07-19", "2026-08-01"], winter: ["2026-12-20", "2027-01-02"], url: "https://www.ccq.org/fr-CA/avantages-sociaux/dates-conges-vacances" };
const LNT = "https://www.legisquebec.gouv.qc.ca/fr/document/lc/N-1.1", LFN = "https://www.legisquebec.gouv.qc.ca/fr/document/lc/F-1.1";
const CNESST = { fr: "https://www.cnesst.gouv.qc.ca/fr/conditions-travail/conges/jours-feries-chomes-payes", en: "https://www.cnesst.gouv.qc.ca/en/working-conditions/leave/statutory-holidays" };
function holidayTable(lang, list, id) {
  const fr = lang !== "en";
  const rows = list.map((h) => `<tr data-date="${h.alt || h.d}"${h.alt ? ` data-show="${h.d}"` : ""} data-name="${h[fr ? "fr" : "en"]}"${h === NEXT_HOL ? ' class="next"' : (h.alt || h.d) < DEC2 ? ' class="past"' : ""}><td>${h[fr ? "fr" : "en"]}<br><small>${h.rule[fr ? "fr" : "en"]}</small></td><td>${dayLabel(h.d, lang)}${h.alt ? `<br>${fr ? "ou" : "or"} ${dayLabel(h.alt, lang)}` : ""}</td></tr>`).join("\n        ");
  return `    <table class="data-table dates wrap" id="${id}" data-dates>
      <thead><tr><th>${fr ? "Jour férié" : "Holiday"}</th><th>${fr ? "Date" : "Date"}</th></tr></thead>
      <tbody>
        ${rows}
      </tbody>
    </table>`;
}
function ferieCard(lang) {
  const fr = lang !== "en";
  return `<div class="card calc" data-ferie>
    <div class="field">
      <label for="ferie-mode">${fr ? "Mode de rémunération" : "How you are paid"}</label>
      <select id="ferie-mode" data-ferie-mode>
        <option value="regular">${fr ? "Salaire horaire, hebdomadaire ou annuel" : "Hourly, weekly or annual pay"}</option>
        <option value="commission">${fr ? "En tout ou en partie à commission" : "Wholly or partly by commission"}</option>
      </select>
    </div>
    <div class="field">
      <label for="ferie-w" data-ferie-label>${fr ? "Salaire gagné pendant les 4 semaines complètes de paie avant la semaine du congé (sans heures supplémentaires)" : "Wages earned in the 4 complete pay weeks before the holiday week (no overtime)"}</label>
      <div class="input-money"><input id="ferie-w" data-ferie-input type="text" inputmode="decimal" autocomplete="off" value="${fr ? "4 000" : "4,000"}"><span class="cur" aria-hidden="true">$</span></div>
    </div>
    <div class="result" aria-live="polite">
      <div class="total-box"><span class="lbl">${fr ? "Indemnité de jour férié" : "Statutory holiday pay"}</span><span class="amt" data-ferie-out="ind">${money(200, lang)}</span></div>
      <div class="breakdown">
        <div class="row"><span class="k">${fr ? "Fraction appliquée" : "Fraction applied"}</span><span class="v" data-ferie-out="rule">1/20</span></div>
        <div class="row"><span class="k">${fr ? "Si vous travaillez ce jour-là&nbsp;: salaire du jour + indemnité (ou congé compensatoire)" : "If you work that day: pay for the day + this amount (or a day off in lieu)"}</span><span class="v" data-ferie-out="worked">${money(200, lang)}</span></div>
      </div>
      <p class="note">${fr ? "Formule de l'article 62 de la Loi sur les normes du travail. Pourboires déclarés inclus (art. 59.1). Une convention collective peut prévoir mieux." : "Formula from section 62 of Quebec's Act respecting labour standards. Declared tips count (s. 59.1). A collective agreement can provide more."}</p>
    </div>
  </div>`;
}

pages.push({
  url: HOL_URL.fr,
  modified: DEC2,
  out: "jours-feries-quebec-2026/index.html",
  pair: [HOL_URL.fr, HOL_URL.en],
  lang: "fr",
  showCalc: false,
  extraJs: ["/assets/js/dates.js", "/assets/js/ferie.js"],
  featureList: ["Jours fériés 2026 et 2027", "Prochain jour férié", "Calcul de l'indemnité de jour férié (1/20)"],
  title: "Jours fériés 2026 au Québec (+ calcul de l'indemnité)",
  desc: `Jours fériés 2026 au Québec : 8 jours, dont Noël le ${plainDay("2026-12-25", "fr")}. Prochain férié, vacances de la construction et calcul de l'indemnité (1/20 du salaire de 4 semaines).`,
  h1: "Jours fériés 2026 au Québec",
  intro: `Le Québec compte <b>8 jours fériés</b> en 2026; le prochain est <b>${NEXT_HOL.fr}, le ${dayLabel(NEXT_HOL.d, "fr")}</b>, puis le Jour de l'An, le ${dayLabel("2027-01-01", "fr")}.`,
  crumbs: [{ name: "Accueil", href: "/" }, { name: "Jours fériés 2026", href: HOL_URL.fr }],
  faqs: [
    { q: "Quel est le prochain jour férié au Québec?", a: `${NEXT_HOL.fr}, le ${dayLabel(NEXT_HOL.d, "fr")}. Le suivant est le Jour de l'An, le ${dayLabel("2027-01-01", "fr")}, puis le Vendredi saint (${dayLabel(HOL27[1].d, "fr", false)}) ou le lundi de Pâques (${dayLabel(HOL27[1].alt, "fr", false)}), au choix de l'employeur.` },
    { q: "Combien y a-t-il de jours fériés au Québec en 2026?", a: "Huit&nbsp;: sept prévus par la Loi sur les normes du travail (art. 60) et la Fête nationale du 24 juin, prévue par la Loi sur la fête nationale. Le Vendredi saint et le lundi de Pâques comptent pour un seul jour, au choix de l'employeur." },
    { q: "Comment calculer l'indemnité de jour férié?", a: "Divisez par 20 le salaire gagné pendant les 4 semaines complètes de paie qui précèdent la semaine du congé, sans les heures supplémentaires. Exemple&nbsp;: 4&nbsp;000&nbsp;$ ÷ 20 = 200&nbsp;$. À commission, c'est 1/60 du salaire des 12 semaines complètes." },
    { q: "Vacances de la construction 2026 : quelles dates?", a: `Du ${dayLabel(CCQ.summer[0], "fr")} au ${dayLabel(CCQ.summer[1], "fr")} pour l'été, et du ${dayLabel(CCQ.winter[0], "fr")} au ${dayLabel(CCQ.winter[1], "fr")} pour l'hiver, selon la Commission de la construction du Québec.` },
    { q: "Le jour du Souvenir (11 novembre) est-il férié au Québec?", a: "Non. Le 11 novembre ne figure pas dans la liste de l'article 60 de la Loi sur les normes du travail; il n'est donc pas un jour férié et payé au Québec, sauf si votre contrat ou votre convention collective le prévoit." },
    { q: "Vendredi saint ou lundi de Pâques : lequel est férié?", a: `Un seul des deux, au choix de l'employeur&nbsp;: en 2026, le ${dayLabel(HOL26[1].d, "fr")} ou le ${dayLabel(HOL26[1].alt, "fr")}.` },
    { q: "Que reçoit-on si on travaille un jour férié?", a: "Le salaire des heures travaillées, plus l'indemnité de jour férié ou un congé compensatoire d'une journée à prendre dans les 3 semaines qui précèdent ou suivent le jour férié (art. 63). Pour le 24 juin, le congé se prend le jour ouvrable qui précède ou qui suit." },
    { q: "Faut-il avoir travaillé la veille pour être payé?", a: "Il ne faut pas s'être absenté sans l'autorisation de l'employeur ou sans raison valable le jour ouvrable qui précède ou qui suit le jour férié (art. 65). Aucune durée minimale de service n'est exigée." }
  ],
  body:
    `  <div class="next-box"><span class="tag">Prochain jour férié</span><ul><li><span data-next-name-for="hol-2026-fr hol-2027-fr">${NEXT_HOL.fr}</span><b data-next-for="hol-2026-fr hol-2027-fr">${dayLabel(NEXT_HOL.d, "fr")}</b></li><li><span>Vacances de la construction (hiver)</span><b>${dayLabel(CCQ.winter[0], "fr", false)} → ${dayLabel(CCQ.winter[1], "fr", false)}</b></li></ul></div>
  <section class="content" aria-labelledby="hol-title">
    <h2 id="hol-title">Liste des jours fériés 2026 au Québec</h2>
    <p>Jours fériés et chômés prévus par la Loi sur les normes du travail (art. 60) et la Loi sur la fête nationale (art. 2). Le prochain est en gras&nbsp;:</p>
${holidayTable("fr", HOL26, "hol-2026-fr")}
    <p>Le 24 décembre, le 26 décembre, le 31 décembre, le 2 janvier, le jour du Souvenir (11 novembre) et la Journée nationale de la vérité et de la réconciliation (30 septembre) ne sont pas des jours fériés en vertu de la loi; certaines conventions collectives, dont celles de la fonction publique, en ajoutent.</p>
    <p class="note">Sources&nbsp;: <a href="${LNT}" rel="noopener">Loi sur les normes du travail, art. 60 à 65</a> et <a href="${LFN}" rel="noopener">Loi sur la fête nationale, art. 2 à 6</a> (LégisQuébec), ${CHECKED_FR}; voir aussi la <a href="${CNESST.fr}" rel="noopener">CNESST</a>.</p>
    <h2 id="hol-2027">Jours fériés 2027</h2>
${holidayTable("fr", HOL27, "hol-2027-fr")}
  </section>
  <section class="content" aria-labelledby="ccq-title">
    <h2 id="ccq-title">Vacances de la construction 2026</h2>
    <table class="data-table wrap">
      <thead><tr><th>Période</th><th>Dates</th></tr></thead>
      <tbody>
        <tr><td>Été 2026</td><td>${dayLabel(CCQ.summer[0], "fr")} (0&nbsp;h&nbsp;01) au ${dayLabel(CCQ.summer[1], "fr")} (24&nbsp;h)</td></tr>
        <tr><td>Hiver 2026-2027</td><td>${dayLabel(CCQ.winter[0], "fr")} (0&nbsp;h&nbsp;01) au ${dayLabel(CCQ.winter[1], "fr")} (24&nbsp;h)</td></tr>
      </tbody>
    </table>
    <p class="note">Source&nbsp;: <a href="${CCQ.url}" rel="noopener">Commission de la construction du Québec, dates des congés et vacances</a>, ${CHECKED_FR}. Les dates sont fixées par les conventions collectives de l'industrie.</p>
  </section>
  <section class="content" aria-labelledby="ind-title">
    <h2 id="ind-title">Calcul de l'indemnité de jour férié</h2>
    <p><b>Indemnité = 1/20 du salaire gagné pendant les 4 semaines complètes de paie précédant la semaine du congé, sans les heures supplémentaires</b> (art. 62). Entrez ce salaire&nbsp;:</p>
  ${ferieCard("fr")}
    <table class="data-table">
      <thead><tr><th>Salaire de 4 semaines</th><th>Équivalent</th><th>Indemnité (÷ 20)</th></tr></thead>
      <tbody>
        ${[[2400, "15 $/h × 40 h"], [2800, "17,50 $/h × 40 h"], [3200, "20 $/h × 40 h"], [4000, "25 $/h × 40 h"], [4800, "30 $/h × 40 h"], [6000, "75 000 $/an"]].map(([w, l]) => `<tr><td>${money(w, "fr")}</td><td>${l.replace(/ /g, "&nbsp;")}</td><td>${money(r2(w / 20), "fr")}</td></tr>`).join("\n        ")}
      </tbody>
    </table>
    <ul class="benefits">
      <li>Rémunéré en tout ou en partie à commission&nbsp;: 1/60 du salaire des 12 semaines complètes de paie.</li>
      <li>Travail le jour férié&nbsp;: salaire du jour + indemnité, ou congé compensatoire dans les 3 semaines avant ou après (art. 63).</li>
      <li>Jour férié pendant les vacances ou un jour non travaillé&nbsp;: indemnité ou congé compensatoire à une date convenue (art. 64).</li>
      <li>Condition&nbsp;: ne pas s'être absenté sans autorisation ni raison valable le jour ouvrable précédent ou suivant (art. 65).</li>
    </ul>
    <p>Vous voulez savoir ce qu'il reste de cette indemnité après impôts? Utilisez le <a href="/calcul-salaire-net-quebec/">calcul du salaire net</a>. Les dates de versement de la RRQ et des allocations sont sur <a href="${PAY_URL.fr}">dates de versement 2026</a>. English version&nbsp;: <a href="${HOL_URL.en}" hreflang="en-CA" lang="en">Quebec statutory holidays 2026</a>.</p>
  </section>`
});

pages.push({
  url: HOL_URL.en,
  modified: DEC2,
  out: "quebec-statutory-holidays-2026/index.html",
  pair: [HOL_URL.fr, HOL_URL.en],
  lang: "en",
  showCalc: false,
  extraJs: ["/assets/js/dates.js", "/assets/js/ferie.js"],
  featureList: ["2026 and 2027 statutory holidays", "Next holiday", "Statutory holiday pay calculator (1/20)"],
  title: "Quebec Statutory Holidays 2026 (+ Holiday Pay Calculator)",
  desc: `Quebec statutory holidays 2026: 8 days, next is Christmas on ${plainDay("2026-12-25", "en")}. Construction holidays and the 1/20 holiday pay formula with a calculator.`,
  h1: "Quebec Statutory Holidays 2026",
  intro: `Quebec has <b>8 statutory holidays</b> in 2026; the next one is <b>${NEXT_HOL.en} on ${dayLabel(NEXT_HOL.d, "en")}</b>, followed by New Year's Day on ${dayLabel("2027-01-01", "en")}.`,
  crumbs: [{ name: "Home", href: "/quebec-tax-calculator/" }, { name: "Quebec Statutory Holidays 2026", href: HOL_URL.en }],
  faqs: [
    { q: "What is the next statutory holiday in Quebec?", a: `${NEXT_HOL.en} on ${dayLabel(NEXT_HOL.d, "en")}, then New Year's Day on ${dayLabel("2027-01-01", "en")}.` },
    { q: "How many statutory holidays does Quebec have in 2026?", a: "Eight: seven under the Act respecting labour standards (s. 60) plus the June 24 Fête nationale. Good Friday and Easter Monday count as one day, chosen by the employer." },
    { q: "How is statutory holiday pay calculated in Quebec?", a: "It is 1/20 of the wages earned in the 4 complete pay weeks before the week of the holiday, not counting overtime: $4,000 ÷ 20 = $200. For commission pay it is 1/60 of 12 complete weeks." },
    { q: "Is Remembrance Day a holiday in Quebec?", a: "No. November 11 is not on the list in section 60 of the Act respecting labour standards, so it is not a paid statutory holiday unless your contract or collective agreement says so." },
    { q: "When is the 2026 construction holiday in Quebec?", a: `Summer: ${dayLabel(CCQ.summer[0], "en")} to ${dayLabel(CCQ.summer[1], "en")}. Winter: ${dayLabel(CCQ.winter[0], "en")} to ${dayLabel(CCQ.winter[1], "en")} (Commission de la construction du Québec).` },
    { q: "What do I get if I work on a statutory holiday?", a: "Your pay for the hours worked plus the holiday pay, or a compensatory day off within 3 weeks before or after the holiday (s. 63)." }
  ],
  body:
    `  <div class="next-box"><span class="tag">Next statutory holiday</span><ul><li><span data-next-name-for="hol-2026-en hol-2027-en">${NEXT_HOL.en}</span><b data-next-for="hol-2026-en hol-2027-en">${dayLabel(NEXT_HOL.d, "en")}</b></li><li><span>Construction holiday (winter)</span><b>${dayLabel(CCQ.winter[0], "en", false)} → ${dayLabel(CCQ.winter[1], "en", false)}</b></li></ul></div>
  <section class="content" aria-labelledby="hol-title-en">
    <h2 id="hol-title-en">List of Quebec statutory holidays 2026</h2>
${holidayTable("en", HOL26, "hol-2026-en")}
    <p>Christmas Eve, Boxing Day, New Year's Eve, January 2, Remembrance Day and the National Day for Truth and Reconciliation are not statutory holidays under Quebec law, although some collective agreements add them.</p>
    <p class="note">Sources: <a href="${LNT}" rel="noopener">Act respecting labour standards, ss. 60–65</a> and <a href="${LFN}" rel="noopener">National Holiday Act, ss. 2–6</a> (LégisQuébec), ${CHECKED_EN}; see also <a href="${CNESST.en}" rel="noopener">CNESST</a>.</p>
    <h2>Quebec statutory holidays 2027</h2>
${holidayTable("en", HOL27, "hol-2027-en")}
    <h2>Quebec construction holiday 2026</h2>
    <p>Summer 2026: ${dayLabel(CCQ.summer[0], "en")} to ${dayLabel(CCQ.summer[1], "en")}. Winter 2026–2027: ${dayLabel(CCQ.winter[0], "en")} to ${dayLabel(CCQ.winter[1], "en")}. Source: <a href="${CCQ.url}" rel="noopener">Commission de la construction du Québec</a>, ${CHECKED_EN}.</p>
  </section>
  <section class="content" aria-labelledby="pay-title-en">
    <h2 id="pay-title-en">Statutory holiday pay calculator</h2>
    <p><b>Holiday pay = 1/20 of the wages earned in the 4 complete pay weeks before the week of the holiday, excluding overtime</b> (s. 62):</p>
  ${ferieCard("en")}
    <p>Want to know what's left after tax? Try the <a href="/quebec-income-tax-calculator/">Quebec income tax calculator</a>. Pension and benefit dates are on <a href="${PAY_URL.en}">Quebec payment dates 2026</a>. Prices with tax: <a href="/quebec-tax-calculator/">Quebec sales tax calculator</a>. Version française&nbsp;: <a href="${HOL_URL.fr}" hreflang="fr-CA" lang="fr">jours fériés 2026 au Québec</a>.</p>
  </section>`
});

/* ===================== Dec 2 2026 (Batch 1): salary cluster =====================
 * Wages ONLY from official sources (research/2026-12-02/README.md): Job Bank (updated 2026-11-18, reference period
 * 2024-2025, hourly low / median / high) and published collective-agreement scales. Net pay = our engine
 * (assets/js/salary.js, 2026 federal + Quebec tax, QPP, EI, QPIP; single person, basic credits).
 * No figure is invented: a job without an official figure gets no page. */
const SAL_HUB = "/salaire-quebec/";
const REGIONS = ["Abitibi-Témiscamingue", "Bas-Saint-Laurent", "Capitale-Nationale", "Centre-du-Québec", "Chaudière-Appalaches", "Côte-Nord", "Estrie", "Gaspésie–Îles-de-la-Madeleine", "Lanaudière", "Laurentides", "Laval", "Mauricie", "Montréal", "Montérégie", "Nord-du-Québec", "Outaouais", "Saguenay–Lac-Saint-Jean"];
const JB_NOTE = "Guichet-Emplois (gouvernement du Canada), salaires mis à jour le 18 novembre 2026, période de référence 2024-2025, consulté le 2 décembre 2026";
const S = (a) => a; // [low, median, high, sae?] per region, in REGIONS order; null = no data published
const SALARY_JOBS = [
  {
    slug: "pharmacien", url: "/salaire-pharmacien-quebec/", name: "pharmacien", nameCap: "Pharmacien", nameFull: "pharmacien ou pharmacienne", cnp: "31120",
    jb: "https://www.jobbank.gc.ca/marketreport/wages-occupation/18196/QC", qc: [58.00, 65.00, 80.13], ca: [44.00, 58.00, 70.00], hours: 40,
    regions: [S([39.85, 59.35, 78.87, 1]), S([41.35, 64.13, 87.43, 1]), S([45.00, 62.50, 75.12]), S([40.84, 61.01, 79.72, 1]), S([39.38, 59.13, 80.42, 1]), S([41.67, 63.34, 87.00, 1]), S([40.72, 62.99, 83.77, 1]), S([40.67, 63.18, 87.52, 1]), S([39.35, 60.72, 81.84, 1]), S([40.54, 61.00, 81.92, 1]), S([23.00, 62.40, 84.13]), S([41.21, 61.07, 81.46, 1]), S([58.86, 65.00, 75.00]), S([31.25, 66.00, 72.12]), null, S([53.00, 65.00, 72.00]), S([58.75, 60.00, 83.00])]
  },
  {
    slug: "ambulancier", url: "/salaire-ambulancier-quebec/", name: "ambulancier paramédic", nameCap: "Ambulancier paramédic", nameFull: "technicien ambulancier paramédic", cnp: "32102",
    jb: "https://www.jobbank.gc.ca/marketreport/wages-occupation/4415/QC", qc: [27.00, 33.60, 40.59], ca: [25.22, 39.40, 50.00], hours: 40,
    regions: [S([29.03, 37.53, 43.55, 1]), S([24.00, 35.00, 39.00]), S([28.75, 37.54, 43.87, 1]), S([28.47, 36.98, 45.76, 1]), S([28.44, 37.53, 44.56, 1]), null, S([28.19, 38.00, 42.50]), S([28.00, 34.66, 41.00]), S([29.59, 38.71, 47.66, 1]), S([28.35, 38.06, 44.59, 1]), S([27.80, 36.10, 45.70, 1]), S([27.00, 37.00, 41.19]), S([28.07, 36.26, 43.25, 1]), S([28.68, 37.25, 44.00, 1]), null, S([29.67, 38.94, 45.92, 1]), S([26.45, 35.00, 39.60])]
  },
  {
    slug: "infirmiere", url: "/salaire-infirmiere-quebec/", name: "infirmière", nameCap: "Infirmière", nameFull: "infirmière ou infirmier", cnp: "31301",
    jb: "https://www.jobbank.gc.ca/marketreport/wages-occupation/993/QC", qc: [28.00, 41.00, 52.60], ca: [30.47, 45.00, 56.00], hours: 37.5,
    regions: [S([28.85, 39.00, 47.71]), S([30.00, 41.50, 50.00]), S([28.00, 40.00, 51.00]), S([24.74, 41.00, 51.00]), S([29.71, 44.37, 52.00]), S([28.00, 43.00, 56.34]), S([27.47, 41.13, 52.00]), S([30.00, 41.90, 55.00]), S([26.67, 39.00, 50.00]), S([27.69, 38.65, 52.00]), S([28.00, 42.00, 53.00]), S([27.00, 41.00, 52.00]), S([28.00, 41.00, 52.88]), S([30.00, 41.00, 53.00]), S([28.00, 43.00, 56.34]), S([28.00, 45.00, 56.00]), S([25.81, 40.00, 49.00])]
  },
  {
    slug: "infirmiere-auxiliaire", url: "/salaire-infirmiere-auxiliaire-quebec/", name: "infirmière auxiliaire", nameCap: "Infirmière auxiliaire", nameFull: "infirmière ou infirmier auxiliaire", cnp: "32101",
    jb: "https://www.jobbank.gc.ca/marketreport/wages-occupation/4383/QC", qc: [24.44, 30.00, 35.12], ca: [25.19, 32.00, 38.60], hours: 37.5,
    regions: [null, S([24.20, 29.77, 32.44]), S([24.94, 29.56, 36.14]), S([27.28, 34.36, 37.43, 1]), S([26.58, 33.29, 37.54, 1]), S([26.94, 32.00, 42.00]), S([25.00, 30.47, 35.22]), S([26.00, 32.00, 36.24]), S([25.00, 31.60, 33.00]), S([24.21, 30.00, 36.14]), S([24.00, 28.40, 34.00]), S([24.27, 27.92, 32.32]), S([24.94, 30.00, 33.33]), S([25.00, 30.00, 36.14]), S([26.94, 32.00, 42.00]), S([24.00, 30.00, 36.16]), S([25.63, 29.00, 36.00])]
  },
  {
    slug: "enseignant", url: "/salaire-enseignant-quebec/", name: "enseignant", nameCap: "Enseignant", nameFull: "enseignant ou enseignante", cnp: "41220 et 41221",
    jb: "https://www.jobbank.gc.ca/marketreport/wages-occupation/15904/QC", jb2: "https://www.jobbank.gc.ca/marketreport/wages-occupation/2196/QC",
    qc: [29.01, 48.08, 60.24], qc2: [28.57, 47.44, 60.36], ca: [30.29, 48.08, 63.19],
    scale: { y2425: [52799, 102857], y2526: [54119, 105432], y2627: [56013, 109121] },
    regions: [S([29.11, 45.00, 59.29]), S([29.92, 46.27, 60.27, 1]), S([28.82, 46.33, 60.07, 1]), S([27.49, 44.64, 57.23, 1]), S([33.52, 46.79, 65.00]), S([34.23, 48.90, 74.74]), S([28.54, 46.66, 61.65, 1]), S([29.14, 46.43, 60.58, 1]), null, S([28.27, 43.98, 57.65, 1]), S([37.14, 45.07, 60.24]), S([28.22, 46.21, 60.61, 1]), S([26.83, 44.23, 60.24]), S([28.64, 48.46, 60.24, 1]), S([34.23, 48.90, 74.74]), S([32.50, 43.59, 60.51]), S([30.77, 49.42, 61.30])]
  }
];
for (const j of SALARY_JOBS) {
  j.annual = j.hours ? Math.round(j.qc[1] * j.hours * 52) : j.scale.y2526[0];
  j.net = netPay(j.annual).net;
}
const jobBy = Object.fromEntries(SALARY_JOBS.map((j) => [j.slug, j]));
const f$ = (n) => money(n, "fr"), fInt = (n) => mInt(n, "fr");
const plainInt = (n) => Math.round(n).toLocaleString("fr-CA").replace(/ | /g, " ") + " $";
function grossNetTable(rows) {
  // rows: [{ label, annual }]
  const r = rows.map((x) => { const n = netPay(x.annual); return `<tr><td>${x.label}</td><td>${fInt(x.annual)}</td><td>${fInt(n.net)}</td><td>${fInt(n.net / 12)}</td><td>${f$(r2(n.net / 26))}</td><td>${pct(n.rate, "fr", 1)}</td></tr>`; }).join("\n        ");
  return `    <table class="data-table">
      <thead><tr><th>Niveau</th><th>Brut / an</th><th>Net / an</th><th>Net / mois</th><th>Net / 2 sem.</th><th>Retenues</th></tr></thead>
      <tbody>
        ${r}
      </tbody>
    </table>`;
}
function periodTable(j, annual) {
  const n = netPay(annual), h = j.hours || 40;
  return `    <table class="data-table">
      <thead><tr><th>Période</th><th>Brut</th><th>Net</th></tr></thead>
      <tbody>
        <tr><td>Par année</td><td>${fInt(annual)}</td><td>${fInt(n.net)}</td></tr>
        <tr><td>Par mois</td><td>${fInt(annual / 12)}</td><td>${fInt(n.net / 12)}</td></tr>
        <tr><td>Aux deux semaines</td><td>${f$(r2(annual / 26))}</td><td>${f$(r2(n.net / 26))}</td></tr>
${j.scale ? "" : `        <tr><td>Par heure (${String(h).replace(".", ",")}&nbsp;h × 52)</td><td>${f$(r2(annual / (h * 52)))}</td><td>${f$(r2(n.net / (h * 52)))}</td></tr>`}
      </tbody>
    </table>`;
}
function regionTable(j) {
  const h = j.hours || 40;
  const net = !j.scale;
  const rows = REGIONS.map((name, i) => { const r = j.regions[i]; if (!r) return `<tr><td>${name}</td><td colspan="3">non publié</td>${net ? "<td>–</td>" : ""}</tr>`; const a = Math.round(r[1] * h * 52); return `<tr><td>${name}${r[3] ? "*" : ""}</td><td>${f$(r[0])}</td><td><b>${f$(r[1])}</b></td><td>${f$(r[2])}</td>${net ? `<td>${fInt(netPay(a).net)}</td>` : ""}</tr>`; }).join("\n        ");
  return `    <table class="data-table">
      <thead><tr><th>Région</th><th>Bas</th><th>Médian</th><th>Haut</th>${net ? "<th>Net / an (médian)</th>" : ""}</tr></thead>
      <tbody>
        ${rows}
      </tbody>
    </table>`;
}
const salLinks = (j) => `<a href="${SAL_HUB}">salaires au Québec par métier</a>`;
const jbSrc = (j, url = j.jb) => `<a href="${url}" rel="noopener">Guichet-Emplois, CNP ${j.cnp.split(" ")[0] === j.cnp ? j.cnp : j.cnp}</a>`;
const ASSUME = (h) => `Hypothèses du calcul net&nbsp;: ${String(h).replace(".", ",")}&nbsp;h par semaine pendant 52 semaines, personne seule, revenu d'emploi seulement, crédits de base, paramètres fiscaux 2026 (impôt fédéral et du Québec, RRQ, assurance-emploi, RQAP). Pas de primes, d'heures supplémentaires ni de cotisation à un régime de retraite.`;

/* Page-specific prose and FAQs (each page has its own text; the build checks overlap ≤ 20 %). */
const SAL_TEXT = {
  pharmacien: (j) => {
    const lo = Math.round(j.qc[0] * 2080), hi = Math.round(j.qc[2] * 2080), on = netPay(Math.round(j.ca[1] * 2080));
    return {
      body: `
    <h2 id="ph-pub">Pharmacien en établissement de santé : l'échelle de l'APES</h2>
    <p>En CISSS, en CIUSSS ou à l'hôpital, le pharmacien est payé selon l'entente entre l'Association des pharmaciens des établissements de santé (APES) et le ministère de la Santé. La rémunération dépend de l'échelon (9 échelons pour le titre Pharmacien II), pas de la négociation individuelle. Taux horaires publiés par le Comité patronal de négociation du secteur de la santé (base 40&nbsp;h/semaine)&nbsp;:</p>
    <table class="data-table">
      <thead><tr><th>Période</th><th>Titre</th><th>Échelon 1</th><th>Échelon 9</th></tr></thead>
      <tbody>
        <tr><td>1<sup>er</sup> avril 2025 – 30 mars 2026</td><td>1320 Pharmacien II</td><td>52,12&nbsp;$</td><td>65,81&nbsp;$</td></tr>
        <tr><td>1<sup>er</sup> avril – 28 juin 2026</td><td>1320 Pharmacien II</td><td>53,48&nbsp;$</td><td>67,53&nbsp;$</td></tr>
        <tr><td>29 juin 2026 – 31 mars 2027</td><td>1320 Pharmacien II</td><td>58,79&nbsp;$</td><td>74,24&nbsp;$</td></tr>
        <tr><td>29 juin 2026 – 31 mars 2027</td><td>1319 Pharmacien I</td><td>53,48&nbsp;$</td><td>67,53&nbsp;$</td></tr>
      </tbody>
    </table>
    <p>Au sommet de l'échelle Pharmacien II depuis le 29 juin 2026, 74,24&nbsp;$ × 2&nbsp;080&nbsp;h = ${fInt(74.24 * 2080)} brut, soit environ ${fInt(netPay(Math.round(74.24 * 2080)).net)} net. Le document distingue depuis cette date deux titres (Pharmacien I et Pharmacien II)&nbsp;; votre employeur confirme lequel s'applique.</p>
    <p class="note">Source&nbsp;: <a href="https://cpnsss.gouv.qc.ca/fileadmin/fichiers/Nomenclature/Categorie_5/Echelles_Salariales_Pharmaciens_vae.pdf" rel="noopener">CPNSSS, échelles salariales des pharmaciens (APES)</a>, consulté le 2 décembre 2026.</p>
    <h2 id="ph-comm">Pharmacie communautaire : pourquoi l'écart entre bas et haut</h2>
    <p>En pharmacie de quartier, le salarié négocie son taux avec le propriétaire&nbsp;; le pharmacien propriétaire, lui, tire son revenu des profits de la pharmacie, ce que le Guichet-Emplois ne mesure pas. D'où une fourchette large&nbsp;: au bas (${f$(j.qc[0])}/h), ${fInt(lo)} brut par année; au haut (${f$(j.qc[2])}/h), ${fInt(hi)}. Ailleurs au Canada, la médiane est plus basse (${f$(j.ca[1])}/h, environ ${fInt(on.net)} net à 40&nbsp;h).</p>`,
      faqs: [
        { q: "Combien gagne un pharmacien au Québec par année?", a: `Environ ${fInt(j.annual)} brut par année au salaire horaire médian de ${f$(j.qc[1])} (40&nbsp;h × 52 semaines), selon le Guichet-Emplois, soit près de ${fInt(j.net)} net après impôts et cotisations.` },
        { q: "Quel est le salaire d'un pharmacien à l'heure au Québec?", a: `Le salaire horaire médian est de ${f$(j.qc[1])}; le bas de la fourchette est de ${f$(j.qc[0])} et le haut de ${f$(j.qc[2])} (Guichet-Emplois, période 2024-2025).` },
        { q: "Combien gagne un pharmacien à l'hôpital au Québec?", a: "Selon l'échelle APES publiée par le CPNSSS, de 58,79&nbsp;$ à 74,24&nbsp;$ de l'heure pour le titre Pharmacien II depuis le 29 juin 2026, selon l'échelon; le titre Pharmacien I va de 53,48&nbsp;$ à 67,53&nbsp;$." },
        { q: "Quel est le salaire net d'un pharmacien au Québec?", a: `Environ ${fInt(j.net)} par année, ou ${fInt(j.net / 12)} par mois, pour ${fInt(j.annual)} brut, selon notre calculateur 2026 (impôt fédéral et du Québec, RRQ, AE, RQAP).` },
        { q: "Où un pharmacien gagne-t-il le plus au Québec?", a: "Selon le Guichet-Emplois, les médianes régionales les plus élevées sont en Montérégie (66,00&nbsp;$/h), puis à Montréal et en Outaouais (65,00&nbsp;$/h). Plusieurs régions sont des estimations du modèle de petites régions." },
        { q: "Un pharmacien gagne-t-il plus au Québec qu'ailleurs au Canada?", a: `Oui, à la médiane&nbsp;: ${f$(j.qc[1])}/h au Québec contre ${f$(j.ca[1])}/h pour l'ensemble du Canada, selon le Guichet-Emplois (2024-2025).` }
      ]
    };
  },
  ambulancier: (j) => ({
    body: `
    <h2 id="amb-cct">Paramédic au Québec : conventions collectives en renouvellement</h2>
    <p>Les techniciens ambulanciers paramédics travaillent pour des entreprises ambulancières ou des coopératives sous contrat avec le réseau de la santé, et leur salaire suit une échelle par années d'expérience négociée à l'échelle provinciale. Les conventions étant échues, Québec a annoncé en juillet 2026 des ententes de principe (notamment avec la FSSS-CSN et la Fraternité des travailleurs et travailleuses du préhospitalier). Aucune nouvelle échelle officielle n'était publiée au 2 décembre 2026&nbsp;: cette page s'appuie donc uniquement sur les salaires observés du Guichet-Emplois. Elle sera mise à jour lorsque les nouvelles échelles seront publiées.</p>
    <h2 id="amb-why">Pourquoi les régions paient-elles plus que la médiane provinciale?</h2>
    <p>La médiane du Québec (${f$(j.qc[1])}/h) provient de l'Enquête sur la population active, alors que la plupart des médianes régionales (marquées d'un astérisque) viennent d'un modèle d'estimation pour petites régions. Les deux méthodes ne donnent pas exactement le même résultat&nbsp;: comparez les régions entre elles plutôt qu'avec la médiane provinciale. Les gardes de nuit, de fin de semaine et les heures supplémentaires, fréquentes dans le préhospitalier, ne sont pas comprises dans les calculs nets ci-dessus.</p>
    <p class="note">Ententes de principe&nbsp;: <a href="https://www.quebec.ca/nouvelles/actualites/details/negociations-pour-le-renouvellement-des-conventions-collectives-dans-le-secteur-des-services-prehospitaliers-durgence-quebec-annonce-une-entente-de-principe-avec-la-federation-de-la-sante-et-des-services-sociaux-72088" rel="noopener">Québec.ca, services préhospitaliers d'urgence</a>, consulté le 2 décembre 2026.</p>`,
    faqs: [
      { q: "Combien gagne un ambulancier au Québec?", a: `Le salaire médian d'un ambulancier paramédic est de ${f$(j.qc[1])} de l'heure, soit environ ${fInt(j.annual)} brut par année à 40&nbsp;h par semaine (Guichet-Emplois, 2024-2025).` },
      { q: "Quel est le salaire net d'un paramédic au Québec?", a: `Environ ${fInt(j.net)} net par année (${fInt(j.net / 12)} par mois) pour ${fInt(j.annual)} brut, selon notre calcul 2026 avant primes et heures supplémentaires.` },
      { q: "Quel est le salaire d'un ambulancier débutant au Québec?", a: `Le bas de la fourchette du Guichet-Emplois est de ${f$(j.qc[0])} de l'heure, soit environ ${fInt(Math.round(j.qc[0] * 2080))} brut par année à temps plein. Le taux exact dépend de l'échelle de la convention collective, en renouvellement.` },
      { q: "Combien gagne un paramédic à Montréal?", a: "La médiane estimée à Montréal est de 36,26&nbsp;$ de l'heure (bas 28,07&nbsp;$, haut 43,25&nbsp;$), selon le modèle de petites régions du Guichet-Emplois." },
      { q: "Les ambulanciers ont-ils eu une augmentation en 2026?", a: "Québec a annoncé des ententes de principe en juillet 2026, mais les nouvelles échelles n'étaient pas publiées officiellement au 2 décembre 2026. Les chiffres de cette page sont ceux du Guichet-Emplois." },
      { q: "Un paramédic gagne-t-il moins au Québec qu'ailleurs au Canada?", a: `À la médiane, oui&nbsp;: ${f$(j.qc[1])}/h au Québec contre ${f$(j.ca[1])}/h pour le Canada (Guichet-Emplois, 2024-2025).` }
    ]
  }),
  infirmiere: (j) => ({
    body: `
    <h2 id="inf-fiq">Échelle salariale des infirmières (convention FIQ 2024-2028)</h2>
    <p>Dans le réseau public, le taux horaire d'une infirmière dépend de son titre d'emploi et de son échelon (un par année d'expérience reconnue). Taux publiés par la FIQ, version incluant l'ajustement à l'inflation, pour la période du 1<sup>er</sup> avril 2026 au 31 mars 2027 (37,5&nbsp;h/semaine)&nbsp;:</p>
    <table class="data-table">
      <thead><tr><th>Titre d'emploi</th><th>Échelon 1</th><th>Échelon 18</th><th>Brut / an (échelon 18)</th></tr></thead>
      <tbody>
        <tr><td>2471 Infirmière (DEC)</td><td>29,61&nbsp;$</td><td>47,48&nbsp;$</td><td>${fInt(47.48 * 1950)}</td></tr>
        <tr><td>1911 Infirmière clinicienne (baccalauréat)</td><td>31,06&nbsp;$</td><td>55,04&nbsp;$</td><td>${fInt(55.04 * 1950)}</td></tr>
      </tbody>
    </table>
    <p>Une infirmière technicienne qui débute à 29,61&nbsp;$ gagne ${fInt(29.61 * 1950)} brut sur une année complète, soit ${fInt(netPay(Math.round(29.61 * 1950)).net)} net; au dernier échelon, ${fInt(netPay(Math.round(47.48 * 1950)).net)} net. Le baccalauréat (clinicienne) ajoute jusqu'à 7,56&nbsp;$ l'heure au sommet de l'échelle. Les primes de soir, de nuit, de fin de semaine et de soins critiques s'ajoutent, mais ne sont pas incluses ici.</p>
    <p class="note">Source&nbsp;: <a href="https://www.fiqsante.qc.ca/wp-content/uploads/2026/10/echelles-salariales-24-28-fr-ipc.pdf" rel="noopener">FIQ, échelles salariales 2024-2028 (avec ajustement IPC)</a>, consulté le 2 décembre 2026.</p>`,
    faqs: [
      { q: "Combien gagne une infirmière au Québec par année?", a: `Environ ${fInt(j.annual)} brut à la médiane de ${f$(j.qc[1])} l'heure (37,5&nbsp;h × 52 semaines, Guichet-Emplois), soit environ ${fInt(j.net)} net.` },
      { q: "Quel est le salaire d'une infirmière qui commence au Québec?", a: `À l'échelon 1 de la convention FIQ, 29,61&nbsp;$ l'heure depuis le 1<sup>er</sup> avril 2026 (infirmière) et 31,06&nbsp;$ (clinicienne), soit ${fInt(29.61 * 1950)} et ${fInt(31.06 * 1950)} brut par année à 37,5&nbsp;h.` },
      { q: "Combien gagne une infirmière clinicienne au Québec?", a: "De 31,06&nbsp;$ à 55,04&nbsp;$ de l'heure selon l'échelon (FIQ, 2026-2027), soit jusqu'à environ 107&nbsp;300&nbsp;$ brut par année au sommet de l'échelle, avant les primes." },
      { q: "Quel est le salaire net d'une infirmière au Québec?", a: `À ${fInt(j.annual)} brut, il reste environ ${fInt(j.net)} par année, ou ${f$(r2(j.net / 26))} aux deux semaines, après impôts, RRQ, AE et RQAP (calcul 2026).` },
      { q: "Combien d'échelons y a-t-il pour une infirmière?", a: "Dix-huit échelons pour les titres infirmière (2471) et infirmière clinicienne (1911) dans l'échelle FIQ 2024-2028; on monte généralement d'un échelon par année d'expérience." },
      { q: "Où une infirmière gagne-t-elle le plus au Québec?", a: "En Outaouais, selon le Guichet-Emplois&nbsp;: médiane de 45,00&nbsp;$ l'heure, devant Chaudière-Appalaches (44,37&nbsp;$) et la Côte-Nord (43,00&nbsp;$)." }
    ]
  }),
  "infirmiere-auxiliaire": (j) => ({
    body: `
    <h2 id="aux-fiq">Échelle de l'infirmière auxiliaire : 12 échelons</h2>
    <p>L'infirmière auxiliaire (titre 3455, formation professionnelle en santé, assistance et soins infirmiers) a sa propre échelle, plus courte que celle de l'infirmière&nbsp;: 12 échelons au lieu de 18. Depuis le 1<sup>er</sup> avril 2026, le taux va de <b>27,78&nbsp;$</b> à <b>37,08&nbsp;$</b> l'heure (FIQ, avec ajustement à l'inflation, 37,5&nbsp;h/semaine).</p>
    <table class="data-table">
      <thead><tr><th>Échelon</th><th>Taux horaire</th><th>Brut / an</th><th>Net / an</th></tr></thead>
      <tbody>
        <tr><td>1 (débutante)</td><td>27,78&nbsp;$</td><td>${fInt(27.78 * 1950)}</td><td>${fInt(netPay(Math.round(27.78 * 1950)).net)}</td></tr>
        <tr><td>12 (sommet)</td><td>37,08&nbsp;$</td><td>${fInt(37.08 * 1950)}</td><td>${fInt(netPay(Math.round(37.08 * 1950)).net)}</td></tr>
      </tbody>
    </table>
    <p>Avant le 1<sup>er</sup> avril 2026, la même échelle allait de 27,07&nbsp;$ à 36,14&nbsp;$&nbsp;: l'augmentation au sommet est donc de 0,94&nbsp;$ l'heure, environ ${fInt(0.94 * 1950)} brut par année. Dans le privé (CHSLD privés non conventionnés, agences, cliniques), le salaire est négocié avec l'employeur, ce qui explique les écarts régionaux du Guichet-Emplois.</p>
    <h2 id="aux-vs">Infirmière auxiliaire ou infirmière : quel écart de salaire?</h2>
    <p>À la médiane du Guichet-Emplois, l'infirmière auxiliaire gagne ${f$(j.qc[1])} l'heure contre ${f$(jobBy.infirmiere.qc[1])} pour l'infirmière, soit ${fInt((jobBy.infirmiere.qc[1] - j.qc[1]) * 1950)} brut de moins par année à 37,5&nbsp;h et environ ${fInt(jobBy.infirmiere.net - j.net)} de moins après impôts. Voir le <a href="${jobBy.infirmiere.url}">salaire d'une infirmière au Québec</a>.</p>
    <p class="note">Source&nbsp;: <a href="https://www.fiqsante.qc.ca/wp-content/uploads/2026/10/echelles-salariales-24-28-fr-ipc.pdf" rel="noopener">FIQ, échelles salariales 2024-2028 (avec ajustement IPC)</a>, consulté le 2 décembre 2026.</p>`,
    faqs: [
      { q: "Combien gagne une infirmière auxiliaire au Québec?", a: `Le salaire horaire médian est de ${f$(j.qc[1])} (Guichet-Emplois, 2024-2025), soit ${fInt(j.annual)} brut par année à 37,5&nbsp;h et environ ${fInt(j.net)} net.` },
      { q: "Quel est le salaire d'une infirmière auxiliaire en 2026?", a: "Dans le réseau public, de 27,78&nbsp;$ à 37,08&nbsp;$ de l'heure depuis le 1<sup>er</sup> avril 2026 selon les 12 échelons de la convention FIQ (avec ajustement à l'inflation)." },
      { q: "Combien gagne une infirmière auxiliaire par semaine?", a: `À la médiane de ${f$(j.qc[1])} × 37,5&nbsp;h, ${f$(r2(j.qc[1] * 37.5))} brut par semaine, soit environ ${f$(r2(j.net / 52))} net.` },
      { q: "Quel est le salaire net d'une infirmière auxiliaire?", a: `Environ ${fInt(j.net / 12)} net par mois (${fInt(j.net)} par année) pour ${fInt(j.annual)} brut, selon notre calcul 2026.` },
      { q: "Où une infirmière auxiliaire est-elle la mieux payée?", a: "Au Centre-du-Québec (médiane estimée de 34,36&nbsp;$ l'heure) et en Chaudière-Appalaches (33,29&nbsp;$), selon le Guichet-Emplois; la Mauricie est la plus basse (27,92&nbsp;$)." },
      { q: "Combien d'échelons pour une infirmière auxiliaire?", a: "Douze échelons dans l'échelle FIQ 2024-2028 (titre 3455), contre 18 pour l'infirmière." }
    ]
  }),
  enseignant: (j) => {
    const [a, b] = j.scale.y2526, [c, d] = j.scale.y2627;
    return {
      body: `
    <h2 id="ens-ech">Échelle salariale unique des enseignants 2025-2026 (16 échelons)</h2>
    <p>Au primaire comme au secondaire, l'enseignant du réseau public est payé selon une échelle unique de 16 échelons prévue à l'entente nationale 2023-2028 (clause 6-5.03). Chaque nouvelle échelle entre en vigueur le 141<sup>e</sup> jour de travail de l'année scolaire, vers la fin mars&nbsp;:</p>
    <table class="data-table">
      <thead><tr><th>En vigueur à partir du 141<sup>e</sup> jour de</th><th>Échelon 1</th><th>Échelon 16</th><th>Net échelon 1</th><th>Net échelon 16</th></tr></thead>
      <tbody>
        <tr><td>2024-2025</td><td>${fInt(j.scale.y2425[0])}</td><td>${fInt(j.scale.y2425[1])}</td><td>${fInt(netPay(j.scale.y2425[0]).net)}</td><td>${fInt(netPay(j.scale.y2425[1]).net)}</td></tr>
        <tr><td>2025-2026</td><td>${fInt(a)}</td><td>${fInt(b)}</td><td>${fInt(netPay(a).net)}</td><td>${fInt(netPay(b).net)}</td></tr>
        <tr><td>2026-2027</td><td>${fInt(c)}</td><td>${fInt(d)}</td><td>${fInt(netPay(c).net)}</td><td>${fInt(netPay(d).net)}</td></tr>
      </tbody>
    </table>
    <p>Ces montants sont ceux de l'entente, avant l'ajustement lié à l'inflation&nbsp;: Québec indique que les échelles des conventions comportant une clause IPC sont majorées de 0,11&nbsp;% rétroactivement au 31 mars 2026. Le net est calculé avec les paramètres fiscaux 2026, sans la cotisation au régime de retraite (RREGOP), qui réduit encore la paie.</p>
    <p class="note">Sources&nbsp;: <a href="https://cpn.gouv.qc.ca/wp-content/uploads/sites/2/2025/11/2026-02-04_FSE-CSQ_EntNat_2023-2028_INTERACTIVE_A1_final.pdf" rel="noopener">Entente nationale FSE-CSQ 2023-2028, clause 6-5.03 (CPN)</a>; <a href="https://www.quebec.ca/gouvernement/travailler-gouvernement/echelles-traitement" rel="noopener">Québec.ca, échelles de traitement (majoration de 0,11&nbsp;%)</a>, consultés le 2 décembre 2026.</p>
    <h2 id="ens-jb">Primaire ou secondaire : salaires observés</h2>
    <p>Le Guichet-Emplois publie un taux horaire, calculé sur les heures déclarées&nbsp;; il sert à comparer, pas à reconstituer un salaire annuel d'enseignant.</p>
    <table class="data-table">
      <thead><tr><th>Ordre d'enseignement</th><th>Bas</th><th>Médian</th><th>Haut</th></tr></thead>
      <tbody>
        <tr><td>Secondaire (CNP 41220)</td><td>${f$(j.qc[0])}</td><td>${f$(j.qc[1])}</td><td>${f$(j.qc[2])}</td></tr>
        <tr><td>Primaire et préscolaire (CNP 41221)</td><td>${f$(j.qc2[0])}</td><td>${f$(j.qc2[1])}</td><td>${f$(j.qc2[2])}</td></tr>
      </tbody>
    </table>
    <p class="note">Sources&nbsp;: <a href="${j.jb}" rel="noopener">Guichet-Emplois, CNP 41220</a> et <a href="${j.jb2}" rel="noopener">CNP 41221</a>, salaires mis à jour le 18 novembre 2026 (période 2024-2025).</p>`,
      faqs: [
        { q: "Combien gagne un enseignant au Québec?", a: `De ${fInt(a)} à ${fInt(b)} brut par année en 2025-2026 selon l'échelon (échelle unique de 16 échelons), soit de ${fInt(netPay(a).net)} à ${fInt(netPay(b).net)} net selon notre calcul 2026.` },
        { q: "Quel est le salaire d'un enseignant au secondaire au Québec?", a: `Le même que celui du primaire&nbsp;: l'échelle est unique, de ${fInt(a)} à ${fInt(b)} en 2025-2026. Le Guichet-Emplois observe une médiane de ${f$(j.qc[1])} de l'heure au secondaire.` },
        { q: "Combien gagne un enseignant qui commence?", a: `L'échelon 1 est de ${fInt(a)} brut par année depuis le 141<sup>e</sup> jour de 2025-2026 et passe à ${fInt(c)} au 141<sup>e</sup> jour de 2026-2027, avant la majoration de 0,11&nbsp;% liée à l'inflation.` },
        { q: "Combien gagne un enseignant au maximum de l'échelle?", a: `${fInt(b)} brut à l'échelon 16 en 2025-2026, puis ${fInt(d)} en 2026-2027, soit environ ${fInt(netPay(d).net)} net par année.` },
        { q: "Combien y a-t-il d'échelons pour un enseignant au Québec?", a: "Seize. L'entente nationale 2023-2028 (clause 6-5.03) prévoit une échelle unique de 16 échelons pour le personnel enseignant." },
        { q: "Quand les enseignants reçoivent-ils leur augmentation?", a: "Le 141<sup>e</sup> jour de travail de chaque année scolaire, soit vers la fin du mois de mars, selon l'entente nationale 2023-2028." },
        { q: "Quel est le salaire net d'un enseignant par paie?", a: `À l'échelon 1 (${fInt(a)}), environ ${f$(r2(netPay(a).net / 26))} net aux deux semaines; à l'échelon 16 (${fInt(b)}), environ ${f$(r2(netPay(b).net / 26))}, avant la cotisation au RREGOP.` }
      ]
    };
  }
};

/* Per-job wording for the shared skeleton, so no two pages read alike (similarity check ≤ 20 %). */
const SAL_COPY = {
  pharmacien: (j, n) => ({
    intro: `Le salaire médian d'un pharmacien au Québec est de <b>${f$(j.qc[1])} de l'heure</b> (Guichet-Emplois), soit <b>${fInt(j.annual)} brut</b> par année à 40&nbsp;h par semaine et environ <b>${fInt(j.net)} net</b> une fois retirés l'impôt fédéral, l'impôt du Québec, la RRQ, l'AE et le RQAP (calcul 2026). Retour aux ${salLinks(j)}.`,
    assume: "Net calculé sur 2&nbsp;080&nbsp;heures (40&nbsp;h × 52), comme l'échelle APES, pour un salarié seul sans REER ni primes; règles fiscales 2026.",
    h2: "Pharmacien : du bas au haut de la fourchette, brut puis net",
    h3: "Le salaire médian de pharmacien découpé par période",
    reg: "Montréal, l'Outaouais et la Montérégie affichent les médianes les plus hautes; ailleurs, la plupart des chiffres sont modélisés (astérisque). Net annuel&nbsp;: médiane régionale × 2&nbsp;080&nbsp;h.",
    net: `Un pharmacien paie déjà le taux marginal élevé&nbsp;: au-delà de 132&nbsp;245&nbsp;$ de revenu imposable, le Québec prélève 25,75&nbsp;% (voir les <a href="/tranches-imposition-quebec/">tranches d'imposition 2026</a>). Effet sur le net, de ${fInt(j.annual - 10000)} à ${fInt(j.annual + 10000)}&nbsp;:`,
    calc: `Le calculateur qui suit part de ${fInt(j.annual)}; changez le montant pour votre propre contrat de pharmacie ou d'établissement, ou passez au <a href="/calcul-impot-quebec/">calcul d'impôt</a> pour le détail fédéral et provincial. Le <a href="/calcul-salaire-net-quebec/">calculateur de salaire net</a> accepte aussi un taux horaire.`
  }),
  ambulancier: (j) => ({
    intro: `Un ambulancier paramédic gagne une médiane de <b>${f$(j.qc[1])} l'heure</b> au Québec selon le Guichet-Emplois&nbsp;: <b>${fInt(j.annual)} brut</b> sur une année de 40&nbsp;heures par semaine, ou près de <b>${fInt(j.net)} net</b> après impôts et cotisations (RRQ, assurance-emploi, RQAP), selon notre calcul 2026. Les autres métiers sont dans les ${salLinks(j)}.`,
    assume: "Temps plein théorique de 40&nbsp;h par semaine; les horaires de faction, la nuit et le temps supplémentaire, courants chez les paramédics, ne sont pas inclus. Contribuable seul, paramètres 2026.",
    h2: "Paramédic : salaire selon le niveau, avant et après retenues",
    h3: "Paie d'un paramédic à la médiane : mensuelle, bimensuelle, horaire",
    reg: "Comparez surtout les régions entre elles&nbsp;: Outaouais, Lanaudière et les Laurentides mènent selon les estimations; la Côte-Nord et le Nord-du-Québec n'ont pas de donnée publiée. Le net est calculé sur 40&nbsp;h.",
    net: `Pour un paramédic, quelques milliers de dollars de temps supplémentaire changent la donne&nbsp;: voici le net si la paie annuelle se situe entre ${fInt(j.annual - 10000)} et ${fInt(j.annual + 10000)}.`,
    calc: `Ajoutez vos heures de garde ou de temps supplémentaire au montant prérempli (${fInt(j.annual)}) pour voir votre paie nette réelle. Le <a href="/calcul-salaire-net-quebec/">calcul du salaire net</a> accepte un taux horaire et le <a href="/calcul-impot-quebec/">calcul d'impôt Québec</a> détaille les deux paliers.`
  }),
  infirmiere: (j) => ({
    intro: `En 2026, une infirmière au Québec touche une médiane de <b>${f$(j.qc[1])}/h</b>, selon les données du Guichet-Emplois. Sur la semaine de 37,5&nbsp;heures de la convention FIQ, cela donne <b>${fInt(j.annual)} brut</b> par année et environ <b>${fInt(j.net)} net</b> (impôts, RRQ, AE et RQAP retirés, calcul 2026). Tous les métiers&nbsp;: ${salLinks(j)}.`,
    assume: "Base de 1&nbsp;950&nbsp;heures par année (37,5&nbsp;h × 52), celle des échelles FIQ; primes de quart et heures supplémentaires exclues; une seule personne, crédits de base 2026.",
    h2: "Infirmière : revenu brut et net, de la débutante à l'expérimentée",
    h3: "Ce qu'une infirmière reçoit au salaire médian, période par période",
    reg: "Taux d'infirmière relevés dans chaque région par l'Enquête sur la population active (aucune estimation modélisée ici). Le net annuel suppose 37,5&nbsp;h sur 52 semaines.",
    net: `Les primes de nuit ou de fin de semaine montent le revenu d'une infirmière&nbsp;: ce tableau montre combien il en reste de ${fInt(j.annual - 10000)} à ${fInt(j.annual + 10000)} brut.`,
    calc: `Le calculateur ci-dessous démarre à ${fInt(j.annual)}&nbsp;; remplacez par votre échelon ou votre taux horaire avec primes. Voyez aussi le <a href="/calcul-salaire-net-quebec/">salaire net en général</a> et le <a href="/calcul-impot-quebec/">calcul d'impôt</a>.`
  }),
  "infirmiere-auxiliaire": (j) => ({
    intro: `La médiane du Guichet-Emplois pour une infirmière auxiliaire au Québec est de <b>${f$(j.qc[1])} par heure</b>&nbsp;; à 37,5&nbsp;h par semaine toute l'année, cela représente <b>${fInt(j.annual)} brut</b> et autour de <b>${fInt(j.net)} net</b> après impôts fédéral et provincial, RRQ, AE et RQAP (paramètres 2026). Comparez avec les ${salLinks(j)}.`,
    assume: "Semaine de 37,5&nbsp;h (base des taux FIQ) sur 52 semaines; travailleuse seule, sans primes ni régime de retraite; impôt et cotisations 2026.",
    h2: "Infirmière auxiliaire : bas, médian et haut du marché",
    h3: "Découpage de la paie médiane d'une infirmière auxiliaire",
    reg: "Les écarts régionaux de l'infirmière auxiliaire sont plus étroits que ceux de l'infirmière; certaines médianes (astérisque) sont des estimations. Net&nbsp;: médiane × 37,5&nbsp;h × 52.",
    net: `À la médiane, l'infirmière auxiliaire est juste sous la limite de la première tranche fédérale (14&nbsp;% jusqu'à 58&nbsp;523&nbsp;$)&nbsp;: sous ce seuil, 5&nbsp;000&nbsp;$ brut de plus laissent environ 3&nbsp;300&nbsp;$ net; au-dessus, environ 2&nbsp;900&nbsp;$. De ${fInt(j.annual - 10000)} à ${fInt(j.annual + 10000)}&nbsp;:`,
    calc: `Le calculateur est réglé sur ${fInt(j.annual)}; tapez votre taux horaire et 37,5&nbsp;heures, ou consultez le <a href="/calcul-salaire-net-quebec/">calcul du salaire net</a> et le <a href="/calcul-impot-quebec/">calcul d'impôt Québec</a>.`
  }),
  enseignant: (j) => {
    const [a, b] = j.scale.y2526;
    return {
      intro: `Un enseignant du réseau public québécois gagne de <b>${fInt(a)} à ${fInt(b)} brut</b> par année en 2025-2026 selon l'échelle unique de l'entente nationale, soit de <b>${fInt(netPay(a).net)} à ${fInt(netPay(b).net)} net</b> selon notre calculateur 2026. Autres professions&nbsp;: ${salLinks(j)}.`,
      assume: "Salaire annuel de l'échelle (pas de taux horaire), enseignant seul, crédits de base 2026; la cotisation au RREGOP n'est pas soustraite.",
      h2: "Enseignant : brut et net à l'entrée et au sommet de l'échelle",
      h3: "Le premier échelon d'un enseignant, par mois et par paie",
      reg: "Pour les régions, seul le taux horaire des enseignants du secondaire est publié par le Guichet-Emplois; il reflète les heures déclarées et ne se convertit pas en salaire annuel.",
      net: `D'un échelon à l'autre, l'enseignant voit son net grimper moins vite que son brut. À partir de ${fInt(a)}&nbsp;:`,
      calc: `Inscrivez votre échelon dans le calculateur (prérempli à ${fInt(a)}). Pour une suppléance payée à la journée, utilisez le <a href="/calcul-salaire-net-quebec/">calcul du salaire net</a> avec la fréquence voulue; le <a href="/calcul-impot-quebec/">calcul d'impôt</a> sépare le fédéral du provincial.`
    };
  }
};

function salaryJobPage(j) {
  const t = SAL_TEXT[j.slug](j), C = SAL_COPY[j.slug](j);
  const teacher = !!j.scale;
  const h = j.hours || 40;
  const annual = j.annual;
  const title = teacher
    ? `Salaire enseignant au Québec 2026 : ${plainInt(j.scale.y2526[0])} à ${plainInt(j.scale.y2526[1])} brut, ${plainInt(netPay(j.scale.y2526[0]).net)} à ${plainInt(netPay(j.scale.y2526[1]).net)} net`
    : `Salaire ${j.name} au Québec 2026 : ${plainInt(annual)} brut, ${plainInt(j.net)} net`;
  const levels = teacher
    ? [{ label: "Échelon 1 (2025-2026)", annual: j.scale.y2526[0] }, { label: "Échelon 16 (2025-2026)", annual: j.scale.y2526[1] }, { label: "Échelon 16 (2026-2027)", annual: j.scale.y2627[1] }]
    : [{ label: `Bas (${f$(j.qc[0])}/h)`, annual: Math.round(j.qc[0] * h * 52) }, { label: `Médian (${f$(j.qc[1])}/h)`, annual }, { label: `Haut (${f$(j.qc[2])}/h)`, annual: Math.round(j.qc[2] * h * 52) }];
  const after = [annual - 10000, annual - 5000, annual, annual + 5000, annual + 10000].map((g) => Math.round(g / 1000) * 1000);
  const body = `
  <div class="card info-card">
    <div class="rate-pills">
      <span class="pill">${teacher ? "Échelon 1" : "Médiane"} <b>${teacher ? fInt(j.scale.y2526[0]) : f$(j.qc[1]) + "/h"}</b></span>
      <span class="pill">Brut <b>${fInt(annual)}</b></span>
      <span class="pill">Net <b>${fInt(j.net)}</b></span>
    </div>
    <p>${C.assume}</p>
  </div>
  <section class="content" aria-labelledby="gn-${j.slug}">
    <h2 id="gn-${j.slug}">${C.h2}</h2>
${grossNetTable(levels)}
    <h3>${C.h3}</h3>
${periodTable(j, annual)}
${t.body}
    <h2 id="reg-${j.slug}">Salaire ${j.name} par région du Québec</h2>
    <p>${C.reg}</p>
${regionTable(j)}
    <p class="note">${jbSrc(j)}, mise à jour du 18 novembre 2026 (période 2024-2025), consulté le 2 décembre 2026.</p>
    <h2 id="net-${j.slug}">Salaire ${j.name} : combien après impôts?</h2>
    <p>${C.net}</p>
${payTableFor(after)}
    <p>${C.calc}</p>
  </section>
  ${salaryCard("fr", { prefill: annual })}`;
  return {
    url: j.url, modified: DEC2, out: j.url.slice(1) + "index.html", lang: "fr", showCalc: false, extraJs: ["/assets/js/salary.js"],
    featureList: ["Salaire brut et net", "Salaire par région", "Calculateur de salaire net prérempli"],
    title, desc: teacher
      ? `Salaire enseignant au Québec 2026 : de ${plainInt(j.scale.y2526[0])} à ${plainInt(j.scale.y2526[1])} brut (16 échelons), net calculé, primaire et secondaire, par région.`
      : `Salaire ${j.name} au Québec 2026 : médiane de ${stripTags(f$(j.qc[1]))}/h (Guichet-Emplois), ${plainInt(annual)} brut, ${plainInt(j.net)} net. Par région et par mois.`,
    h1: `Salaire ${j.name} au Québec 2026`,
    intro: C.intro, crumbs: [{ name: "Accueil", href: "/" }, { name: "Salaires", href: SAL_HUB }, { name: `Salaire ${j.name}`, href: j.url }],
    faqs: t.faqs, body
  };
}
function payTableFor(grosses) {
  const rows = grosses.map((g) => { const n = netPay(g); return `<tr><td>${fInt(g)}</td><td>${fInt(n.fed + n.qc)}</td><td>${fInt(n.qpp + n.ei + n.qpip)}</td><td><b>${fInt(n.net)}</b></td></tr>`; }).join("\n        ");
  return `    <table class="data-table">
      <thead><tr><th>Brut / an</th><th>Impôts</th><th>RRQ + AE + RQAP</th><th>Net / an</th></tr></thead>
      <tbody>
        ${rows}
      </tbody>
    </table>`;
}
for (const j of SALARY_JOBS) pages.push(salaryJobPage(j));

/* average salary — Statistics Canada (LFS 14-10-0064-01 annual 2025; SEPH 14-10-0204-01 and 14-10-0223-01) */
const AVG = { hourly: 35.05, hourly24: 33.84, median: 30.00, median24: 29.50, ftHourly: 37.28, ftMedian: 33.00, weekly: 1242.71, medWeekly: 1124.90, seph: 1256.69, seph24: 1207.71, seph2609: 1302.35 };
const AVG_ANNUAL = Math.round(AVG.seph * 52), MED_ANNUAL = Math.round(AVG.medWeekly * 52);
pages.push({
  url: "/salaire-moyen-quebec/", modified: DEC2, out: "salaire-moyen-quebec/index.html", lang: "fr", showCalc: false, extraJs: ["/assets/js/salary.js"],
  featureList: ["Salaire moyen et médian au Québec", "Brut et net", "Données de Statistique Canada"],
  title: "Salaire moyen au Québec : 35,05 $/h et 1 256,69 $ par semaine (2025)",
  desc: `Salaire moyen au Québec : 35,05 $/h en 2025 (médiane 30,00 $), 1 256,69 $/semaine (Statistique Canada), soit ${plainInt(AVG_ANNUAL)} brut et ${plainInt(netPay(AVG_ANNUAL).net)} net par an.`,
  h1: "Salaire moyen au Québec",
  intro: `Le salaire horaire moyen au Québec était de <b>35,05&nbsp;$</b> en 2025 et la rémunération hebdomadaire moyenne de <b>1&nbsp;256,69&nbsp;$</b> selon Statistique Canada, soit environ <b>${fInt(AVG_ANNUAL)} brut</b> par année (× 52, notre calcul) et <b>${fInt(netPay(AVG_ANNUAL).net)} net</b>. Comparez avec les <a href="${SAL_HUB}">salaires par métier</a>.`,
  crumbs: [{ name: "Accueil", href: "/" }, { name: "Salaires", href: SAL_HUB }, { name: "Salaire moyen", href: "/salaire-moyen-quebec/" }],
  faqs: [
    { q: "Quel est le salaire moyen au Québec?", a: `35,05&nbsp;$ de l'heure en moyenne en 2025 pour l'ensemble des employés (Enquête sur la population active), et 1&nbsp;256,69&nbsp;$ par semaine selon l'enquête sur les salaires (EERH), soit environ ${fInt(AVG_ANNUAL)} par année.` },
    { q: "Quel est le salaire médian au Québec?", a: `30,00&nbsp;$ de l'heure en 2025 (1&nbsp;124,90&nbsp;$ par semaine), selon Statistique Canada. La moitié des employés gagne moins, l'autre moitié plus&nbsp;: environ ${fInt(MED_ANNUAL)} par année.` },
    { q: "Pourquoi le salaire moyen est-il plus élevé que le salaire médian?", a: "Parce que les salaires très élevés tirent la moyenne vers le haut, mais pas la médiane. Pour savoir ce que gagne un employé « typique », la médiane (30,00&nbsp;$/h en 2025) est plus représentative que la moyenne (35,05&nbsp;$/h)." },
    { q: "Quel est le salaire moyen net au Québec?", a: `Environ ${fInt(netPay(AVG_ANNUAL).net)} net par année, soit ${fInt(netPay(AVG_ANNUAL).net / 12)} par mois, pour un salaire de ${fInt(AVG_ANNUAL)} brut (calcul 2026, personne seule).` },
    { q: "Le salaire moyen a-t-il augmenté au Québec?", a: "Oui. Le salaire horaire moyen est passé de 33,84&nbsp;$ en 2024 à 35,05&nbsp;$ en 2025 (+3,6&nbsp;%), et la rémunération hebdomadaire moyenne de 1&nbsp;207,71&nbsp;$ à 1&nbsp;256,69&nbsp;$; elle atteignait 1&nbsp;302,35&nbsp;$ en septembre 2026 (désaisonnalisé)." },
    { q: "Quel est le salaire moyen à temps plein au Québec?", a: "37,28&nbsp;$ de l'heure en moyenne et 33,00&nbsp;$ à la médiane pour les employés à temps plein en 2025, selon l'Enquête sur la population active." }
  ],
  body: `
  <div class="card info-card">
    <div class="rate-pills">
      <span class="pill">Moyenne <b>35,05&nbsp;$/h</b></span>
      <span class="pill">Médiane <b>30,00&nbsp;$/h</b></span>
      <span class="pill">Semaine <b>1&nbsp;256,69&nbsp;$</b></span>
    </div>
    <p>Chiffres annuels 2025 de Statistique Canada pour le Québec, tous les employés et toutes les industries. Les montants annuels sont nos calculs (× 52 semaines ou × 2&nbsp;080&nbsp;h).</p>
    <span class="updated">Données consultées le 2 décembre 2026</span>
  </div>
  <section class="content" aria-labelledby="avg-tab">
    <h2 id="avg-tab">Salaire moyen et médian au Québec (2025)</h2>
    <table class="data-table">
      <thead><tr><th>Mesure</th><th>Valeur</th><th>Brut / an</th><th>Net / an</th></tr></thead>
      <tbody>
        <tr><td>Rémunération hebdomadaire moyenne (EERH)</td><td>${f$(AVG.seph)}</td><td>${fInt(AVG_ANNUAL)}</td><td>${fInt(netPay(AVG_ANNUAL).net)}</td></tr>
        <tr><td>Salaire hebdomadaire moyen (EPA)</td><td>${f$(AVG.weekly)}</td><td>${fInt(AVG.weekly * 52)}</td><td>${fInt(netPay(Math.round(AVG.weekly * 52)).net)}</td></tr>
        <tr><td>Salaire hebdomadaire médian (EPA)</td><td>${f$(AVG.medWeekly)}</td><td>${fInt(MED_ANNUAL)}</td><td>${fInt(netPay(MED_ANNUAL).net)}</td></tr>
        <tr><td>Salaire horaire moyen</td><td>${f$(AVG.hourly)}</td><td>${fInt(AVG.hourly * 2080)}</td><td>${fInt(netPay(Math.round(AVG.hourly * 2080)).net)}</td></tr>
        <tr><td>Salaire horaire médian</td><td>${f$(AVG.median)}</td><td>${fInt(AVG.median * 2080)}</td><td>${fInt(netPay(Math.round(AVG.median * 2080)).net)}</td></tr>
        <tr><td>Temps plein&nbsp;: horaire moyen / médian</td><td>${f$(AVG.ftHourly)} / ${f$(AVG.ftMedian)}</td><td>${fInt(AVG.ftHourly * 2080)}</td><td>${fInt(netPay(Math.round(AVG.ftHourly * 2080)).net)}</td></tr>
      </tbody>
    </table>
    <h2 id="avg-why">Moyenne ou médiane : laquelle utiliser?</h2>
    <p>La moyenne additionne tous les salaires et divise par le nombre d'employés&nbsp;: quelques hauts salaires suffisent à la faire monter. La médiane coupe la population en deux. Au Québec en 2025, l'écart est de 5,05&nbsp;$ l'heure. Pour vous situer, comparez votre taux horaire à la médiane de 30,00&nbsp;$; pour un budget de ménage ou une moyenne d'industrie, la moyenne est la bonne mesure.</p>
    <h2 id="avg-trend">Évolution</h2>
    <ul class="benefits">
      <li>Salaire horaire moyen&nbsp;: 33,84&nbsp;$ (2024) → 35,05&nbsp;$ (2025)</li>
      <li>Salaire horaire médian&nbsp;: 29,50&nbsp;$ (2024) → 30,00&nbsp;$ (2025)</li>
      <li>Rémunération hebdomadaire moyenne&nbsp;: 1&nbsp;207,71&nbsp;$ (2024) → 1&nbsp;256,69&nbsp;$ (2025) → 1&nbsp;302,35&nbsp;$ (septembre 2026, désaisonnalisé)</li>
    </ul>
    <h2 id="avg-jobs">Et par métier?</h2>
    <p>${SALARY_JOBS.filter((j) => !j.scale).map((j) => `${j.nameCap}&nbsp;: médiane de ${f$(j.qc[1])}/h (<a href="${j.url}">salaire ${j.name}</a>)`).join("; ")}; enseignant&nbsp;: de ${fInt(jobBy.enseignant.scale.y2526[0])} à ${fInt(jobBy.enseignant.scale.y2526[1])} (<a href="${jobBy.enseignant.url}">salaire enseignant</a>).</p>
    <p class="note">Sources&nbsp;: Statistique Canada, <a href="https://www150.statcan.gc.ca/t1/tbl1/fr/tv.action?pid=1410006401" rel="noopener">tableau 14-10-0064-01</a> (Enquête sur la population active, 2025), <a href="https://www150.statcan.gc.ca/t1/tbl1/fr/tv.action?pid=1410020401" rel="noopener">14-10-0204-01</a> (EERH, annuel 2025, heures supplémentaires incluses) et <a href="https://www150.statcan.gc.ca/t1/tbl1/fr/tv.action?pid=1410022301" rel="noopener">14-10-0223-01</a> (mensuel désaisonnalisé), consultés le 2 décembre 2026. Net&nbsp;: notre calculateur 2026, personne seule, crédits de base.</p>
  </section>
  ${salaryCard("fr", { prefill: AVG_ANNUAL })}`
});

/* hub */
pages.push({
  url: SAL_HUB, modified: DEC2, out: "salaire-quebec/index.html", lang: "fr", showCalc: false, extraJs: ["/assets/js/salary.js"],
  featureList: ["Salaires par métier, brut et net", "Sources officielles", "Calculateur de salaire net"],
  title: "Salaires au Québec 2026 : brut et net par métier",
  desc: `Salaires au Québec 2026, brut et net par métier : pharmacien ${plainInt(jobBy.pharmacien.annual)}, infirmière ${plainInt(jobBy.infirmiere.annual)}, enseignant, paramédic. Données officielles + net calculé.`,
  h1: "Salaires au Québec 2026 : brut et net par métier",
  intro: `Le salaire médian au Québec est de <b>30,00&nbsp;$ de l'heure</b> (Statistique Canada, 2025)&nbsp;; un pharmacien gagne une médiane de ${f$(jobBy.pharmacien.qc[1])}/h et une infirmière auxiliaire ${f$(jobBy["infirmiere-auxiliaire"].qc[1])}/h. Chaque page donne le brut officiel et le net calculé avec les paramètres 2026.`,
  crumbs: [{ name: "Accueil", href: "/" }, { name: "Salaires", href: SAL_HUB }],
  faqs: [
    { q: "D'où viennent les salaires de ces pages?", a: "Uniquement de sources officielles&nbsp;: le Guichet-Emplois du gouvernement du Canada (salaires par profession et par région), les échelles publiées des conventions collectives du secteur public et Statistique Canada. Chaque page indique sa source et la date de consultation." },
    { q: "Comment le salaire net est-il calculé?", a: "Avec notre calculateur 2026&nbsp;: impôt fédéral (après l'abattement du Québec de 16,5&nbsp;%), impôt du Québec, RRQ, assurance-emploi et RQAP, pour une personne seule avec les crédits de base." },
    { q: "Quel métier paie le mieux parmi ceux-ci?", a: `Le pharmacien, avec une médiane de ${f$(jobBy.pharmacien.qc[1])} de l'heure (${fInt(jobBy.pharmacien.annual)} brut à 40&nbsp;h), selon le Guichet-Emplois.` },
    { q: "Pourquoi un métier manque-t-il?", a: "Nous publions une page seulement quand un chiffre officiel existe. D'autres métiers seront ajoutés par lots." }
  ],
  body: `
  <section class="content" aria-labelledby="hub-tab">
    <h2 id="hub-tab">Salaire brut et net par métier (Québec, 2026)</h2>
    <table class="data-table wrap">
      <thead><tr><th>Métier</th><th>Taux / échelle</th><th>Brut / an</th><th>Net / an</th></tr></thead>
      <tbody>
        ${SALARY_JOBS.map((j) => `<tr><td><a href="${j.url}">Salaire ${j.name}</a></td><td>${j.scale ? `${fInt(j.scale.y2526[0])} – ${fInt(j.scale.y2526[1])}` : `${f$(j.qc[1])}/h (médiane)`}</td><td>${fInt(j.annual)}${j.scale ? " (échelon 1)" : ""}</td><td>${fInt(j.net)}</td></tr>`).join("\n        ")}
        <tr><td><a href="/salaire-moyen-quebec/">Salaire moyen au Québec</a></td><td>${f$(AVG.hourly)}/h (moyenne)</td><td>${fInt(AVG_ANNUAL)}</td><td>${fInt(netPay(AVG_ANNUAL).net)}</td></tr>
      </tbody>
    </table>
    <p class="note">Taux médians du Guichet-Emplois (mis à jour le 18 novembre 2026, période 2024-2025) × heures annuelles indiquées sur chaque page; enseignant&nbsp;: échelle de l'entente nationale 2025-2026. Net&nbsp;: notre calcul 2026.</p>
    <h2 id="hub-how">Comment lire ces pages</h2>
    <p>Chaque page de métier donne le taux horaire bas, médian et haut, sa conversion en salaire annuel, le net par mois, aux deux semaines et à l'heure, les taux de chaque région économique, et, pour le secteur public, l'échelle de la convention collective. Un calculateur prérempli permet ensuite d'entrer votre propre salaire.</p>
    <p>Pour un autre salaire, utilisez le <a href="/calcul-salaire-net-quebec/">calcul du salaire net</a>, le <a href="/calcul-paie-net-quebec/">calcul de la paie nette</a> ou le <a href="/calcul-impot-quebec/">calcul d'impôt</a>.</p>
  </section>
  ${salaryCard("fr")}`
});

const BLOG = "/blog/";

function answerBox(lang, html) {
  const tag = lang === "en" ? "Quick answer" : "Réponse rapide";
  return `<div class="answer"><span class="tag">${tag}</span>${html}</div>`;
}
function keyFacts(lang, rows) {
  const title = lang === "en" ? "Key facts" : "Faits clés";
  return `<section class="keyfacts" aria-label="${title}"><h2>${title}</h2><ul>${rows
    .map((r) => `<li><span>${r.k}</span><b>${r.v}</b></li>`)
    .join("")}</ul></section>`;
}
function postCta(href, label, text) {
  return `<div class="cta"><p>${text}</p><a href="${href}">${label}</a></div>`;
}

function postSchema(post) {
  const url = SITE + post.url;
  const inLang = post.lang === "en" ? "en-CA" : "fr-CA";
  const graph = [
    { "@type": "WebSite", "@id": SITE + "/#website", url: SITE + "/", name: "Calcul Taxes Québec", inLanguage: "fr-CA", publisher: { "@id": SITE + "/#org" } },
    { "@type": "Organization", "@id": SITE + "/#org", name: "Calcul Taxes Québec", url: SITE + "/", logo: { "@type": "ImageObject", url: SITE + "/icons/icon-512.png" } },
    {
      "@type": "BlogPosting",
      "@id": url + "#article",
      headline: stripTags(post.h1),
      name: stripTags(post.title),
      description: post.desc,
      inLanguage: inLang,
      datePublished: post.datePublished,
      dateModified: post.dateModified || BUILD_DATE,
      author: { "@id": SITE + "/#org" },
      publisher: { "@id": SITE + "/#org" },
      image: SITE + "/icons/og-image.png",
      mainEntityOfPage: url,
      isPartOf: { "@id": SITE + BLOG + "#blog" }
    },
    {
      "@type": "BreadcrumbList",
      "@id": url + "#breadcrumb",
      itemListElement: post.crumbs.map((c, i) => ({ "@type": "ListItem", position: i + 1, name: c.name, item: SITE + c.href }))
    }
  ];
  if (post.howto) {
    graph.push({
      "@type": "HowTo",
      "@id": url + "#howto",
      name: post.howto.name,
      inLanguage: inLang,
      step: post.howto.steps.map((s, i) => ({ "@type": "HowToStep", position: i + 1, name: s.name, text: stripTags(s.text) }))
    });
  }
  if (post.faqs && post.faqs.length) {
    graph.push({
      "@type": "FAQPage",
      "@id": url + "#faq",
      mainEntity: post.faqs.map((f) => ({ "@type": "Question", name: stripTags(f.q), acceptedAnswer: { "@type": "Answer", text: stripTags(f.a) } }))
    });
  }
  return jsonLd({ "@context": "https://schema.org", "@graph": graph });
}

/* used vehicle: private sale = QST only (paid at the SAAQ); dealer = GST + QST */
const CAR_PRICES = [3000, 5000, 8000, 10000, 15000, 20000, 25000, 30000, 40000];
function carTable(prices) {
  const rows = prices.map((p) => { const t = addTax(p); return `<tr><td>${money(p, "fr")}</td><td>${money(t.q, "fr")}</td><td>${money(r2(p + t.q), "fr")}</td><td>${money(t.g + t.q, "fr")}</td><td>${money(t.total, "fr")}</td></tr>`; }).join("\n        ");
  return `    <table class="data-table">
      <thead><tr><th>Prix du véhicule</th><th>TVQ (vente privée)</th><th>Total vente privée</th><th>TPS + TVQ (concessionnaire)</th><th>Total concessionnaire</th></tr></thead>
      <tbody>
        ${rows}
      </tbody>
    </table>`;
}
/* lodging: 3.5 % lodging tax per night, then GST + QST on (price + lodging tax) */
function lodgingCalc(n) { const lt = r2(n * 0.035), base = n + lt, g = r2(base * 0.05), q = r2(base * 0.09975); return { n, lt, g, q, total: r2(base + g + q) }; }
function lodgingTable(nights) {
  const rows = nights.map((n) => { const x = lodgingCalc(n); return `<tr><td>${money(n, "fr")}</td><td>${money(x.lt, "fr")}</td><td>${money(x.g, "fr")}</td><td>${money(x.q, "fr")}</td><td>${money(x.total, "fr")}</td></tr>`; }).join("\n        ");
  return `    <table class="data-table">
      <thead><tr><th>Prix de la nuitée</th><th>Taxe d'hébergement 3,5&nbsp;%</th><th>TPS 5&nbsp;%</th><th>TVQ 9,975&nbsp;%</th><th>Total</th></tr></thead>
      <tbody>
        ${rows}
      </tbody>
    </table>`;
}
const LODGE_100 = lodgingCalc(100);

/* raw post data */
const POSTS_RAW = [
  {
    url: "/comment-calculer-tps-tvq-quebec/",
    short: "Calculer la TPS et la TVQ",
    title: "Comment calculer la TPS et la TVQ au Québec? | Guide 2026",
    desc: "Comment calculer la TPS (5 %) et la TVQ (9,975 %) au Québec : la formule simple, le raccourci ×1,14975 et un exemple détaillé sur 100 $.",
    h1: "Comment calculer la TPS et la TVQ au Québec?",
    intro: "La méthode exacte, la formule et un exemple chiffré.",
    datePublished: "2026-01-08",
    answer:
      "<p>Pour calculer les taxes au Québec, ajoutez <strong>5&nbsp;% de TPS</strong> et <strong>9,975&nbsp;% de TVQ</strong> au montant avant taxes. Les deux taxes se calculent sur le prix avant taxes. Le raccourci&nbsp;: multipliez le montant par <strong>1,14975</strong> pour obtenir directement le total avec taxes.</p>",
    facts: [
      { k: "TPS", v: "5 %" },
      { k: "TVQ", v: "9,975 %" },
      { k: "Taux combiné", v: "14,975 %" },
      { k: "100 $ avant taxes", v: "114,98 $" }
    ],
    cta: postCta("/", "Ouvrir la calculatrice TPS TVQ", "Pas envie de calculer à la main? La calculatrice ajoute la TPS et la TVQ instantanément."),
    howto: {
      name: "Calculer la TPS et la TVQ au Québec",
      steps: [
        { name: "Calculer la TPS", text: "Multipliez le montant avant taxes par 0,05 (5 %)." },
        { name: "Calculer la TVQ", text: "Multipliez le même montant avant taxes par 0,09975 (9,975 %)." },
        { name: "Additionner", text: "Additionnez le montant avant taxes, la TPS et la TVQ pour obtenir le total." }
      ]
    },
    sections: `    <h2>Explication simple</h2>
    <p>Au Québec, deux taxes s'ajoutent au prix de la plupart des produits et services&nbsp;: la <strong>TPS</strong> (taxe fédérale, 5&nbsp;%) et la <strong>TVQ</strong> (taxe provinciale, 9,975&nbsp;%). Les deux s'appliquent sur le <strong>même</strong> montant&nbsp;: le prix avant taxes. La TVQ ne se calcule pas sur la TPS.</p>
    <h2>La formule</h2>
    <div class="formula">TPS&nbsp;=&nbsp;montant&nbsp;×&nbsp;0,05
TVQ&nbsp;=&nbsp;montant&nbsp;×&nbsp;0,09975
Total&nbsp;=&nbsp;montant&nbsp;+&nbsp;TPS&nbsp;+&nbsp;TVQ

Raccourci&nbsp;:&nbsp;Total&nbsp;=&nbsp;montant&nbsp;×&nbsp;1,14975</div>
    <h2>Exemple avec 100&nbsp;$</h2>
    <table class="data-table">
      <thead><tr><th>Élément</th><th>Montant</th></tr></thead>
      <tbody>
        <tr><td>Montant avant taxes</td><td>100,00&nbsp;$</td></tr>
        <tr><td>TPS (5&nbsp;%)</td><td>5,00&nbsp;$</td></tr>
        <tr><td>TVQ (9,975&nbsp;%)</td><td>9,98&nbsp;$</td></tr>
        <tr><td>Total avec taxes</td><td>114,98&nbsp;$</td></tr>
      </tbody>
    </table>
    <p>La TVQ exacte sur 100&nbsp;$ est de 9,975&nbsp;$, arrondie à 9,98&nbsp;$. Les montants affichés sont arrondis au cent.</p>
    <h2>Erreurs fréquentes</h2>
    <ul>
      <li><strong>Calculer la TVQ sur le montant + TPS.</strong> La TVQ se calcule sur le prix avant taxes seulement.</li>
      <li><strong>Utiliser un ancien taux de TVQ</strong> (comme 9,5&nbsp;%). Le taux est de 9,975&nbsp;% depuis 2013.</li>
      <li><strong>Arrondir trop tôt.</strong> Calculez chaque taxe, puis arrondissez le résultat final au cent.</li>
    </ul>
    <h2>Quand utiliser la calculatrice</h2>
    <p>Pour une facture, un devis ou une dépense, le <a href="/">calculateur de taxes</a> évite les erreurs d'arrondi. Si votre prix inclut déjà les taxes, utilisez plutôt le <a href="/calcul-taxe-inverse-quebec/">calcul de taxe inverse</a>. Pour les taux à jour, voyez les <a href="/taux-tps-tvq-quebec/">taux TPS TVQ au Québec</a>.</p>`,
    faqs: [
      { q: "Quel est le taux combiné de la TPS et de la TVQ?", a: "Le taux combiné est de 14,975 %&nbsp;: 5 % de TPS plus 9,975 % de TVQ, sur la plupart des produits et services taxables." },
      { q: "Comment calculer rapidement le total avec taxes?", a: "Multipliez le montant avant taxes par 1,14975. Par exemple, 100 $ × 1,14975 = 114,98 $." },
      { q: "La TVQ est-elle calculée sur la TPS?", a: "Non. La TVQ de 9,975 % se calcule sur le prix de vente avant taxes, pas sur le montant incluant la TPS." }
    ]
  },

  {
    url: "/comment-retirer-taxes-prix-quebec/",
    short: "Retirer les taxes d'un prix",
    title: "Comment retirer les taxes d'un prix au Québec? Formule et exemples",
    desc: "Comment retirer la TPS et la TVQ d'un prix taxes incluses au Québec : divisez par 1,14975. Pourquoi ça marche, exemple sur 114,98 $ et erreurs à éviter.",
    h1: "Comment retirer les taxes d'un prix au Québec?",
    intro: "La formule du calcul inverse, expliquée simplement.",
    datePublished: "2026-01-10",
    dateModified: "2026-11-28",
    answer:
      "<p>Pour retirer les taxes d'un prix au Québec, <strong>divisez le total par 1,14975</strong>, ou faites-le automatiquement avec le <a href=\"/calcul-taxe-inverse-quebec/\">calcul taxes inversé Québec (total ÷ 1,14975)</a>. Le résultat est le montant avant taxes. Sur un prix de 114,98&nbsp;$ taxes incluses, le montant avant taxes est de 100,00&nbsp;$, dont 5,00&nbsp;$ de TPS et 9,98&nbsp;$ de TVQ.</p>",
    facts: [
      { k: "Diviseur", v: "1,14975" },
      { k: "114,98 $ taxes incl.", v: "100,00 $ net" },
      { k: "TPS comprise", v: "5,00 $" },
      { k: "TVQ comprise", v: "9,98 $" }
    ],
    cta: postCta("/calcul-taxe-inverse-quebec/", "Ouvrir le calcul de taxe inverse", "Entrez un prix taxes incluses et voyez le montant avant taxes, la TPS et la TVQ."),
    howto: {
      name: "Retirer la TPS et la TVQ d'un prix au Québec",
      steps: [
        { name: "Trouver le montant avant taxes", text: "Divisez le prix taxes incluses par 1,14975." },
        { name: "Calculer la TPS comprise", text: "Multipliez le montant avant taxes par 0,05." },
        { name: "Calculer la TVQ comprise", text: "Multipliez le montant avant taxes par 0,09975." }
      ]
    },
    sections: `    <h2>Pourquoi diviser par 1,14975</h2>
    <p>Un prix taxes incluses représente 114,975&nbsp;% du prix avant taxes (100&nbsp;% + 5&nbsp;% de TPS + 9,975&nbsp;% de TVQ). Pour revenir au montant de base, on divise donc par 1,14975. On ne soustrait pas simplement 14,975&nbsp;% du total&nbsp;: ce calcul donne un résultat trop bas.</p>
    <h2>La formule</h2>
    <div class="formula">Montant avant taxes&nbsp;=&nbsp;Total&nbsp;÷&nbsp;1,14975
TPS&nbsp;=&nbsp;montant avant taxes&nbsp;×&nbsp;0,05
TVQ&nbsp;=&nbsp;montant avant taxes&nbsp;×&nbsp;0,09975</div>
    <h2>Exemple avec 114,98&nbsp;$</h2>
    <table class="data-table">
      <thead><tr><th>Élément</th><th>Montant</th></tr></thead>
      <tbody>
        <tr><td>Prix taxes incluses</td><td>114,98&nbsp;$</td></tr>
        <tr><td>Montant avant taxes</td><td>100,00&nbsp;$</td></tr>
        <tr><td>TPS comprise (5&nbsp;%)</td><td>5,00&nbsp;$</td></tr>
        <tr><td>TVQ comprise (9,975&nbsp;%)</td><td>9,98&nbsp;$</td></tr>
      </tbody>
    </table>
    <h2>Erreurs fréquentes</h2>
    <ul>
      <li><strong>Soustraire 14,975&nbsp;% du total.</strong> Ça sous-estime le prix avant taxes. Il faut diviser, pas soustraire.</li>
      <li><strong>Diviser par 1,15.</strong> Le bon diviseur est 1,14975, pas 1,15.</li>
      <li><strong>Un écart de quelques cents</strong> est normal&nbsp;: comme le prix original a été arrondi au cent, le calcul inverse peut différer légèrement.</li>
    </ul>
    <h2>Quand l'utiliser</h2>
    <p>Pratique pour séparer les taxes d'un reçu, remplir une dépense ou vérifier une facture. Faites-le automatiquement avec le <a href="/calcul-taxe-inverse-quebec/">calcul de taxe inverse</a>. Pour l'opération inverse, voyez <a href="/comment-calculer-tps-tvq-quebec/">comment calculer la TPS et la TVQ</a>.</p>`,
    faqs: [
      { q: "Par combien diviser pour enlever les taxes au Québec?", a: "Divisez le prix taxes incluses par 1,14975 pour obtenir le montant avant taxes." },
      { q: "Pourquoi ne pas simplement soustraire 14,975 %?", a: "Parce que le 14,975 % s'applique au montant avant taxes, pas au total. Soustraire ce pourcentage du total donne un résultat trop bas; il faut diviser par 1,14975." },
      { q: "Le résultat est-il exact au cent près?", a: "Il est très proche. Un écart de un ou deux cents peut survenir parce que le prix d'origine a déjà été arrondi." }
    ]
  },

  {
    url: "/taxe-quebec-2026/",
    pair: ["/taxe-quebec-2026/", "/what-is-the-tax-in-quebec/"],
    short: "Taxe au Québec en 2026",
    title: "Quelle est la taxe au Québec en 2026? | TPS, TVQ et taux combiné",
    desc: "En 2026, la taxe au Québec est de 5 % (TPS) plus 9,975 % (TVQ), pour un taux combiné de 14,975 % sur la plupart des biens et services.",
    h1: "Quelle est la taxe au Québec en 2026?",
    intro: "Les taux en vigueur et ce qui s'applique.",
    datePublished: "2026-01-05",
    answer:
      "<p>En 2026, la taxe de vente au Québec est de <strong>5&nbsp;% de TPS</strong> (taxe fédérale) plus <strong>9,975&nbsp;% de TVQ</strong> (taxe provinciale), pour un <strong>taux combiné de 14,975&nbsp;%</strong> sur la plupart des produits et services taxables. Ces taux sont inchangés depuis 2013.</p>",
    facts: [
      { k: "TPS (fédérale)", v: "5 %" },
      { k: "TVQ (provinciale)", v: "9,975 %" },
      { k: "Taux combiné", v: "14,975 %" },
      { k: "En vigueur", v: "2026" }
    ],
    cta: postCta("/taux-tps-tvq-quebec/", "Voir les taux et calculer", "Consultez les taux TPS TVQ et calculez les taxes sur n'importe quel montant."),
    sections: `    <h2>Les deux taxes au Québec</h2>
    <p>La <strong>TPS</strong> (taxe sur les produits et services) est fédérale et s'élève à 5&nbsp;%. La <strong>TVQ</strong> (taxe de vente du Québec) est provinciale et s'élève à 9,975&nbsp;%. Les deux s'appliquent sur le prix avant taxes&nbsp;; la TVQ ne se calcule pas sur la TPS.</p>
    <h2>Le taux combiné de 14,975&nbsp;%</h2>
    <p>Additionnées, les deux taxes donnent 14,975&nbsp;%. C'est ce taux combiné qui sert d'estimation rapide&nbsp;: un article de 100&nbsp;$ coûte 114,98&nbsp;$ taxes incluses.</p>
    <h2>Exemples de taxes en 2026</h2>
    <table class="data-table">
      <thead><tr><th>Avant taxes</th><th>Total taxes incluses</th></tr></thead>
      <tbody>
        <tr><td>10,00&nbsp;$</td><td>11,50&nbsp;$</td></tr>
        <tr><td>50,00&nbsp;$</td><td>57,49&nbsp;$</td></tr>
        <tr><td>100,00&nbsp;$</td><td>114,98&nbsp;$</td></tr>
        <tr><td>1 000,00&nbsp;$</td><td>1 149,75&nbsp;$</td></tr>
      </tbody>
    </table>
    <h2>Ce qui n'a pas changé en 2026</h2>
    <p>La TVQ est passée à 9,975&nbsp;% en 2013 et la TPS est à 5&nbsp;% depuis 2008. Aucun changement de taux n'est entré en vigueur pour 2026. Certains produits (par exemple plusieurs aliments de base) sont détaxés ou exonérés et ne portent pas ces taxes.</p>
    <p>Pour calculer un montant précis, utilisez le <a href="/">calcul des taxes 2026</a> ou la page des <a href="/taux-tps-tvq-quebec/">taux TPS TVQ au Québec</a>. Pour l'an prochain, voyez le <a href="/taxe-quebec-2027/">calcul des taxes au Québec en 2027</a>.</p>`,
    faqs: [
      { q: "Quel est le taux de taxe au Québec en 2026?", a: "5 % de TPS et 9,975 % de TVQ, soit un taux combiné de 14,975 % sur la plupart des biens et services taxables." },
      { q: "Les taux de taxes ont-ils changé en 2026?", a: "Non. La TPS reste à 5 % et la TVQ à 9,975 %, des taux inchangés depuis 2013." },
      { q: "Tous les produits sont-ils taxés au Québec?", a: "Non. Certains biens et services, comme plusieurs aliments de base, sont détaxés ou exonérés de TPS et de TVQ." }
    ]
  },

  {
    url: "/taxe-quebec-2027/",
    short: "Taxe au Québec en 2027",
    title: "Calcul taxes Québec 2027 : TPS 5 % + TVQ 9,975 % = 14,975 %",
    desc: "Taxes au Québec en 2027 : TPS 5 % et TVQ 9,975 %, soit 14,975 %. 100 $ = 114,98 $ avec taxes. Aucun changement de taux annoncé pour 2027. Tableau et calculatrice.",
    h1: "Calcul des taxes au Québec en 2027",
    intro: "Les taux TPS et TVQ pour 2027 et le calcul sur les montants courants.",
    datePublished: "2026-11-30",
    answer:
      "<p>En 2027, les taxes au Québec sont de <strong>5&nbsp;% de TPS</strong> (fédérale) et de <strong>9,975&nbsp;% de TVQ</strong> (provinciale), soit <strong>14,975&nbsp;%</strong> au total : <strong>100&nbsp;$ + 5,00&nbsp;$ + 9,98&nbsp;$ = 114,98&nbsp;$</strong>. Aucun changement de taux n'a été annoncé pour 2027 (au 30 novembre 2026); ce sont les mêmes taux qu'en 2026.</p>",
    facts: [
      { k: "TPS 2027", v: "5 %" },
      { k: "TVQ 2027", v: "9,975 %" },
      { k: "Taux combiné", v: "14,975 %" },
      { k: "Avec taxes", v: "montant × 1,14975" },
      { k: "Avant taxes", v: "total ÷ 1,14975" }
    ],
    cta: postCta("/", "Calculer les taxes 2027", "Entrez un montant pour voir la TPS, la TVQ et le total avec taxes."),
    sections: `    <h2>Calcul des taxes 2027 : combien sur 10&nbsp;$, 100&nbsp;$ ou 1&nbsp;000&nbsp;$?</h2>
    <p>TPS et TVQ calculées sur le prix avant taxes, arrondies au cent comme sur une facture&nbsp;:</p>
    <table class="data-table">
      <thead><tr><th>Avant taxes</th><th>TPS 5&nbsp;%</th><th>TVQ 9,975&nbsp;%</th><th>Total avec taxes</th></tr></thead>
      <tbody>
        <tr><td>10,00&nbsp;$</td><td>0,50&nbsp;$</td><td>1,00&nbsp;$</td><td>11,50&nbsp;$</td></tr>
        <tr><td>50,00&nbsp;$</td><td>2,50&nbsp;$</td><td>4,99&nbsp;$</td><td>57,49&nbsp;$</td></tr>
        <tr><td>100,00&nbsp;$</td><td>5,00&nbsp;$</td><td>9,98&nbsp;$</td><td>114,98&nbsp;$</td></tr>
        <tr><td>500,00&nbsp;$</td><td>25,00&nbsp;$</td><td>49,88&nbsp;$</td><td>574,88&nbsp;$</td></tr>
        <tr><td>1 000,00&nbsp;$</td><td>50,00&nbsp;$</td><td>99,75&nbsp;$</td><td>1 149,75&nbsp;$</td></tr>
      </tbody>
    </table>
    <h2>Les taux changent-ils en 2027?</h2>
    <p>Non, aucun changement n'a été annoncé. La TPS est à 5&nbsp;% depuis 2008 et la TVQ à 9,975&nbsp;% depuis 2013. Ce qui change chaque année, ce sont les tranches d'impôt sur le revenu et les seuils de paie, pas la TPS ni la TVQ. Cette page sera mise à jour si un budget modifie ces taux.</p>
    <h2>Retirer les taxes d'un prix en 2027</h2>
    <p>Pour un prix taxes incluses, divisez par 1,14975&nbsp;: 114,98&nbsp;$ → 100,00&nbsp;$ avant taxes. Utilisez le <a href="/calcul-taxe-inverse-quebec/">calcul taxes inversé</a> pour le détail TPS et TVQ.</p>
    <p>Pour l'année en cours, voyez aussi <a href="/taxe-quebec-2026/">la taxe au Québec en 2026</a> et l'<a href="/historique-taux-tps-tvq/">historique des taux TPS TVQ</a>.</p>`,
    faqs: [
      { q: "Quel est le taux de taxe au Québec en 2027?", a: "5 % de TPS et 9,975 % de TVQ, soit 14,975 % au total sur la plupart des biens et services taxables. Aucun changement n'a été annoncé pour 2027." },
      { q: "Comment calculer les taxes en 2027 au Québec?", a: "Multipliez le montant avant taxes par 1,14975. Exemple : 100 $ × 1,14975 = 114,98 $ (TPS 5,00 $ et TVQ 9,98 $)." },
      { q: "La TPS ou la TVQ augmentent-elles en 2027?", a: "Aucune hausse n'a été annoncée au 30 novembre 2026. La TPS reste à 5 % et la TVQ à 9,975 %." }
    ]
  },

  {
    url: "/difference-tps-tvq/",
    short: "Différence TPS et TVQ",
    title: "TPS et TVQ : quelle est la différence? | Fédérale vs provinciale",
    desc: "La TPS est la taxe fédérale de 5 % (Canada); la TVQ est la taxe provinciale de 9,975 % (Québec). Qui les perçoit, différences et exemple.",
    h1: "TPS et TVQ : quelle est la différence?",
    intro: "Fédérale contre provinciale, en clair.",
    datePublished: "2026-01-12",
    answer:
      "<p>La <strong>TPS</strong> (taxe sur les produits et services) est la taxe <strong>fédérale</strong> de 5&nbsp;% perçue pour le gouvernement du Canada. La <strong>TVQ</strong> (taxe de vente du Québec) est la taxe <strong>provinciale</strong> de 9,975&nbsp;% du Québec. Les deux sont perçues par Revenu Québec et s'appliquent sur le prix avant taxes.</p>",
    facts: [
      { k: "TPS — fédérale", v: "5 %" },
      { k: "TVQ — provinciale", v: "9,975 %" },
      { k: "Perçues par", v: "Revenu Québec" },
      { k: "Base de calcul", v: "Prix avant taxes" }
    ],
    cta: postCta("/", "Calculer la TPS et la TVQ", "Voyez la TPS et la TVQ séparément sur n'importe quel montant."),
    sections: `    <h2>La TPS : la taxe fédérale</h2>
    <p>La TPS s'applique partout au Canada au taux de 5&nbsp;%. Elle revient au gouvernement fédéral. Au Québec, c'est Revenu Québec qui l'administre et la perçoit.</p>
    <h2>La TVQ : la taxe provinciale</h2>
    <p>La TVQ est propre au Québec, au taux de 9,975&nbsp;%. Elle revient au gouvernement provincial. Elle se calcule sur le prix de vente avant taxes, comme la TPS.</p>
    <h2>Comparaison rapide</h2>
    <table class="data-table">
      <thead><tr><th>Taxe</th><th>Taux</th></tr></thead>
      <tbody>
        <tr><td>TPS — fédérale (Canada)</td><td>5&nbsp;%</td></tr>
        <tr><td>TVQ — provinciale (Québec)</td><td>9,975&nbsp;%</td></tr>
        <tr><td>Combiné</td><td>14,975&nbsp;%</td></tr>
      </tbody>
    </table>
    <h2>Est-ce que la TVQ est calculée sur la TPS?</h2>
    <p>Non. Depuis 2013, la TVQ se calcule sur le prix avant taxes, et non sur le montant incluant la TPS. Les deux taxes s'appliquent à la même base.</p>
    <h2>Pourquoi deux taxes?</h2>
    <p>Le Canada est un système à deux paliers&nbsp;: une taxe fédérale (TPS) et une taxe provinciale (la TVQ au Québec). D'autres provinces utilisent une taxe harmonisée (TVH), mais le Québec garde sa TVQ distincte. Pour additionner les deux, utilisez la <a href="/">calculatrice TPS TVQ</a>.</p>`,
    faqs: [
      { q: "Quelle est la différence entre la TPS et la TVQ?", a: "La TPS est la taxe fédérale de 5 % du Canada; la TVQ est la taxe provinciale de 9,975 % du Québec. Les deux s'ajoutent au prix avant taxes." },
      { q: "Qui perçoit la TPS et la TVQ au Québec?", a: "Au Québec, Revenu Québec perçoit les deux taxes, puis remet la portion fédérale au gouvernement du Canada." },
      { q: "La TVQ s'applique-t-elle sur la TPS?", a: "Non. La TVQ se calcule sur le prix avant taxes, pas sur le montant incluant la TPS." }
    ]
  },

  {
    url: "/produits-sans-taxes-quebec/",
    short: "Produits sans taxes",
    title: "Quels produits n'ont pas de TPS/TVQ au Québec? | Liste 2026",
    desc: "Produits taxables et non taxables au Québec : épicerie, café, muffins, livres, médicaments, loyer. La liste de ce qui est sans TPS ni TVQ, produit par produit.",
    h1: "Quels produits n'ont pas de TPS/TVQ au Québec?",
    intro: "La liste des biens et services sans taxe, par catégorie.",
    datePublished: "2026-06-12",
    dateModified: "2026-11-26",
    answer:
      "<p>Plusieurs biens et services ne portent <strong>ni TPS ni TVQ</strong> au Québec. Les principaux sont les <strong>aliments de base</strong> (épicerie), les <strong>médicaments sur ordonnance</strong>, le <strong>loyer résidentiel</strong> et la plupart des <strong>services financiers, de santé et d'enseignement</strong>. Ces biens sont soit détaxés (taxés à 0&nbsp;%), soit exonérés.</p>",
    facts: [
      { k: "Aliments de base", v: "0 $ de taxe" },
      { k: "Médicaments sur ordonnance", v: "Détaxés" },
      { k: "Loyer résidentiel", v: "Exonéré" },
      { k: "Taux normal sinon", v: "14,975 %" }
    ],
    cta: postCta("/", "Calculer la TPS et la TVQ", "Pour un produit taxable, la calculatrice ajoute la TPS et la TVQ instantanément."),
    sections: `    <h2>Les grandes catégories sans taxe</h2>
    <p>La plupart des produits et services sont taxables au taux combiné de <strong>14,975&nbsp;%</strong>. Certaines catégories y échappent toutefois&nbsp;: elles ne portent ni TPS ni TVQ pour le consommateur.</p>
    <table class="data-table wrap">
      <thead><tr><th>Catégorie</th><th>Taxe</th></tr></thead>
      <tbody>
        <tr><td>Aliments de base (épicerie)</td><td>Aucune</td></tr>
        <tr><td>Médicaments sur ordonnance</td><td>Aucune</td></tr>
        <tr><td>Certains appareils médicaux</td><td>Aucune</td></tr>
        <tr><td>Loyer résidentiel</td><td>Aucune</td></tr>
        <tr><td>Plusieurs services financiers</td><td>Aucune</td></tr>
        <tr><td>Plusieurs services de santé et d'enseignement</td><td>Aucune</td></tr>
      </tbody>
    </table>
    <h2>Les aliments de base</h2>
    <p>L'épicerie courante (pain, lait, légumes, viande, etc.) est <strong>détaxée</strong>&nbsp;: aucune TPS ni TVQ. Attention&nbsp;: les aliments préparés, les repas au restaurant, les boissons gazeuses, les croustilles, les bonbons et l'alcool restent taxables au taux normal.</p>
    <h2>Taxable ou non&nbsp;: produits courants</h2>
    <p>Ce qui compte, c'est souvent la forme du produit&nbsp;: le même aliment peut être détaxé à l'épicerie et taxable une fois préparé ou vendu à l'unité.</p>
    <table class="data-table wrap">
      <thead><tr><th>Produit</th><th>Taxes</th><th>Précision</th></tr></thead>
      <tbody>
        <tr><td>Café en grains, moulu ou instantané</td><td>Aucune</td><td>Épicerie de base</td></tr>
        <tr><td>Café préparé (comptoir, restaurant)</td><td>14,975&nbsp;%</td><td>Boisson servie</td></tr>
        <tr><td>Thé en sachets ou en vrac</td><td>Aucune</td><td>Épicerie de base</td></tr>
        <tr><td>Lait, œufs, fromage</td><td>Aucune</td><td>Épicerie de base</td></tr>
        <tr><td>Pain, pâtes, riz, farine</td><td>Aucune</td><td>Épicerie de base</td></tr>
        <tr><td>Fruits et légumes frais</td><td>Aucune</td><td>Épicerie de base</td></tr>
        <tr><td>Viande et poisson crus</td><td>Aucune</td><td>Épicerie de base</td></tr>
        <tr><td>Muffins, beignes, croissants (6 ou plus)</td><td>Aucune</td><td>Vendus en quantité</td></tr>
        <tr><td>Muffins, beignes, croissants (moins de 6)</td><td>14,975&nbsp;%</td><td>Portion individuelle</td></tr>
        <tr><td>Sandwichs et plats préparés</td><td>14,975&nbsp;%</td><td>Aliment préparé</td></tr>
        <tr><td>Repas au restaurant</td><td>14,975&nbsp;%</td><td>Service de restauration</td></tr>
        <tr><td>Boissons gazeuses</td><td>14,975&nbsp;%</td><td>Exclues de l'épicerie de base</td></tr>
        <tr><td>Croustilles, bonbons, barres de chocolat</td><td>14,975&nbsp;%</td><td>Grignotines et confiseries</td></tr>
        <tr><td>Bière, vin, alcool</td><td>14,975&nbsp;%</td><td>Taxable</td></tr>
        <tr><td>Livres imprimés</td><td>5&nbsp;%</td><td>TPS seulement, sans TVQ</td></tr>
        <tr><td>Produits d'hygiène féminine</td><td>Aucune</td><td>Détaxés</td></tr>
        <tr><td>Médicaments sur ordonnance</td><td>Aucune</td><td>Détaxés</td></tr>
        <tr><td>Médicaments en vente libre</td><td>14,975&nbsp;%</td><td>Généralement taxables</td></tr>
      </tbody>
    </table>
    <p>Exemple&nbsp;: un café préparé de 2,50&nbsp;$ coûte 2,88&nbsp;$ avec taxes (0,13&nbsp;$ de TPS et 0,25&nbsp;$ de TVQ), alors qu'un sac de café moulu à l'épicerie n'a aucune taxe. Un livre de 20&nbsp;$ coûte 21,00&nbsp;$&nbsp;: seulement la TPS. Ces règles valent aussi pour les <a href="/taxes-achats-en-ligne-quebec/">achats en ligne</a>&nbsp;; à l'hôtel, une <a href="/taxe-hebergement-quebec/">taxe sur l'hébergement</a> de 3,5&nbsp;% s'ajoute.</p>
    <h2>La santé et les médicaments</h2>
    <p>Les médicaments sur ordonnance et plusieurs appareils médicaux sont détaxés. Les services d'un médecin ou d'un dentiste sont généralement exonérés. Les produits de santé vendus en vente libre, eux, sont habituellement taxables.</p>
    <h2>Le logement et les services financiers</h2>
    <p>Le loyer d'un logement résidentiel est exonéré&nbsp;: pas de taxe sur le loyer mensuel. La plupart des services financiers de base (intérêts, plusieurs frais bancaires) le sont aussi.</p>
    <h2>Détaxé ou exonéré&nbsp;?</h2>
    <p>Dans les deux cas, le consommateur ne paie aucune taxe. La différence touche surtout les entreprises&nbsp;: voyez la <a href="/taxable-detaxe-exonere-quebec/">différence entre taxable, détaxé et exonéré</a>. Pour un produit taxable, utilisez la <a href="/">calculatrice TPS TVQ</a> ou consultez les <a href="/taux-tps-tvq-quebec/">taux TPS TVQ au Québec</a>.</p>
    <p class="disclaimer">Information générale seulement. Vérifiez les cas particuliers auprès de Revenu Québec.</p>`,
    faqs: [
      { q: "L'épicerie est-elle taxée au Québec?", a: "Les aliments de base (épicerie courante) ne portent ni TPS ni TVQ. Les aliments préparés, les repas au restaurant, l'alcool et les friandises restent taxables." },
      { q: "Est-ce que le café est taxable au Québec?", a: "Le café en grains, moulu ou instantané acheté à l'épicerie n'est pas taxé. Le café préparé et servi (comptoir, restaurant, dépanneur) est taxable à 14,975 % : un café de 2,50 $ coûte 2,88 $ avec taxes." },
      { q: "Qu'est-ce qui est taxable à l'épicerie?", a: "Les boissons gazeuses, les croustilles, les bonbons et barres de chocolat, l'alcool, les plats préparés et les pâtisseries vendues à l'unité (moins de 6) sont taxables. Les aliments de base (lait, pain, fruits, légumes, viande crue, café moulu) ne le sont pas." },
      { q: "Les muffins et les beignes sont-ils taxés?", a: "Ça dépend de la quantité : achetés par 6 ou plus, ils sont considérés comme épicerie de base et ne sont pas taxés. À l'unité ou par moins de 6, ils sont taxables à 14,975 %." },
      { q: "Les livres sont-ils taxés au Québec?", a: "Les livres imprimés portent la TPS (5 %) mais pas la TVQ. Un livre de 20 $ coûte donc 21,00 $." },
      { q: "Le loyer est-il taxable au Québec?", a: "Non. Le loyer d'un logement résidentiel est exonéré de TPS et de TVQ." },
      { q: "Les médicaments sont-ils taxés?", a: "Les médicaments sur ordonnance sont détaxés (0 %). Les produits de santé en vente libre sont généralement taxables au taux normal de 14,975 %." }
    ]
  },

  {
    url: "/taxable-detaxe-exonere-quebec/",
    short: "Taxable, détaxé ou exonéré",
    title: "Taxable, détaxé ou exonéré : quelle différence au Québec?",
    desc: "Taxable (14,975 %), détaxé (0 %) ou exonéré (sans taxe) : la différence claire entre les trois catégories de fournitures au Québec, avec exemples.",
    h1: "Taxable, détaxé ou exonéré : quelle différence au Québec?",
    intro: "Trois catégories, expliquées avec des exemples concrets.",
    datePublished: "2026-06-12",
    answer:
      "<p>Une fourniture <strong>taxable</strong> porte la TPS et la TVQ au taux normal de <strong>14,975&nbsp;%</strong>. Une fourniture <strong>détaxée</strong> est taxable, mais au taux de <strong>0&nbsp;%</strong> (par exemple l'épicerie de base). Une fourniture <strong>exonérée</strong> n'est pas assujettie aux taxes du tout (par exemple le loyer résidentiel). Pour le client, détaxé et exonéré reviennent à payer aucune taxe.</p>",
    facts: [
      { k: "Taxable", v: "14,975 %" },
      { k: "Détaxée", v: "0 %" },
      { k: "Exonérée", v: "Sans taxe" },
      { k: "Pour le client", v: "Détaxé = exonéré" }
    ],
    cta: postCta("/", "Calculer une fourniture taxable", "Pour un produit taxable, ajoutez la TPS et la TVQ en un clic."),
    sections: `    <h2>Fourniture taxable</h2>
    <p>C'est le cas le plus courant. Le bien ou le service porte <strong>5&nbsp;% de TPS</strong> et <strong>9,975&nbsp;% de TVQ</strong>, soit 14,975&nbsp;% au total. Exemples&nbsp;: vêtements, électronique, restaurant, services professionnels.</p>
    <h2>Fourniture détaxée</h2>
    <p>Une fourniture détaxée est techniquement taxable, mais au taux de <strong>0&nbsp;%</strong>. Le client ne paie donc aucune taxe. Exemples&nbsp;: aliments de base, médicaments sur ordonnance, certaines exportations.</p>
    <h2>Fourniture exonérée</h2>
    <p>Une fourniture exonérée n'entre pas dans le régime des taxes&nbsp;: aucune TPS ni TVQ ne s'applique. Exemples&nbsp;: loyer résidentiel, plusieurs services financiers, certains services de santé et d'enseignement.</p>
    <h2>La vraie différence : détaxé vs exonéré</h2>
    <p>Pour le consommateur, les deux donnent le même résultat&nbsp;: 0&nbsp;$ de taxe. La différence touche l'entreprise. Sur une fourniture <strong>détaxée</strong>, l'entreprise peut récupérer les taxes payées sur ses achats (crédits de taxe). Sur une fourniture <strong>exonérée</strong>, elle ne le peut généralement pas.</p>
    <table class="data-table">
      <thead><tr><th>Catégorie</th><th>Taxe au client</th><th>Crédits pour l'entreprise</th></tr></thead>
      <tbody>
        <tr><td>Taxable</td><td>14,975&nbsp;%</td><td>Oui</td></tr>
        <tr><td>Détaxée</td><td>0&nbsp;%</td><td>Oui</td></tr>
        <tr><td>Exonérée</td><td>Aucune</td><td>Non</td></tr>
      </tbody>
    </table>
    <h2>Erreurs fréquentes</h2>
    <ul>
      <li><strong>Confondre détaxé et exonéré.</strong> Le résultat est identique pour le client, mais pas pour l'entreprise.</li>
      <li><strong>Croire que « sans taxe » veut dire « hors régime ».</strong> Une fourniture détaxée reste dans le régime de la TPS/TVQ.</li>
    </ul>
    <p>Pour voir quels biens entrent dans chaque catégorie, lisez <a href="/produits-sans-taxes-quebec/">quels produits n'ont pas de TPS/TVQ</a>. Pour calculer une fourniture taxable, utilisez la <a href="/">calculatrice TPS TVQ</a>.</p>
    <p class="disclaimer">Information générale seulement. Vérifiez votre situation auprès de Revenu Québec.</p>`,
    faqs: [
      { q: "Quelle est la différence entre détaxé et exonéré?", a: "Pour le client, aucune : les deux donnent 0 $ de taxe. La différence est que l'entreprise peut récupérer les taxes sur ses achats pour une fourniture détaxée, mais pas pour une fourniture exonérée." },
      { q: "Une fourniture détaxée est-elle taxable?", a: "Oui, mais au taux de 0 %. Elle reste dans le régime de la TPS/TVQ, contrairement à une fourniture exonérée." },
      { q: "Le taux normal s'applique à quoi?", a: "À toutes les fournitures taxables ordinaires : 5 % de TPS et 9,975 % de TVQ, soit 14,975 %." }
    ]
  },

  {
    url: "/seuil-inscription-tps-tvq-quebec/",
    short: "Seuil d'inscription TPS/TVQ",
    title: "À partir de combien s'inscrire à la TPS/TVQ au Québec? | Seuil",
    desc: "Le seuil du petit fournisseur est de 30 000 $ de revenus taxables sur quatre trimestres. Au-delà, l'inscription à la TPS et à la TVQ devient obligatoire.",
    h1: "À partir de combien faut-il s'inscrire à la TPS/TVQ?",
    intro: "Le seuil de 30 000 $ et ce qu'il signifie.",
    datePublished: "2026-06-13",
    answer:
      "<p>L'inscription à la TPS et à la TVQ devient obligatoire lorsque vos revenus taxables dépassent <strong>30&nbsp;000&nbsp;$</strong> sur une période de <strong>quatre trimestres civils consécutifs</strong>. En dessous de ce seuil, vous êtes un « petit fournisseur » et l'inscription est facultative.</p>",
    facts: [
      { k: "Seuil", v: "30 000 $" },
      { k: "Période", v: "4 trimestres consécutifs" },
      { k: "Sous le seuil", v: "Petit fournisseur" },
      { k: "Inscription", v: "Gratuite" }
    ],
    cta: postCta("/", "Calculer la TPS et la TVQ à facturer", "Une fois inscrit, ajoutez la TPS et la TVQ à vos factures en un clic."),
    sections: `    <h2>Le seuil du petit fournisseur</h2>
    <p>La règle de base&nbsp;: si le total de vos ventes taxables (et celles de vos associés liés) dépasse <strong>30&nbsp;000&nbsp;$</strong> sur quatre trimestres civils consécutifs, vous devez vous inscrire à la TPS et à la TVQ. Tant que vous restez sous ce seuil, vous êtes considéré comme un <strong>petit fournisseur</strong> et l'inscription reste facultative.</p>
    <h2>Comment compter les 30 000 $</h2>
    <p>On additionne les revenus <strong>taxables et détaxés</strong> à l'échelle mondiale, avant taxes. Les fournitures exonérées ne comptent pas. Le calcul se fait sur une fenêtre glissante de quatre trimestres&nbsp;: dès que le total dépasse 30&nbsp;000&nbsp;$, l'obligation s'enclenche.</p>
    <h2>Faut-il s'inscrire même sous le seuil?</h2>
    <p>C'est parfois avantageux. En vous inscrivant volontairement, vous pouvez réclamer les crédits de taxe sur vos achats d'entreprise. En contrepartie, vous devez facturer la TPS et la TVQ à vos clients et produire des déclarations.</p>
    <table class="data-table">
      <thead><tr><th>Situation</th><th>Inscription</th></tr></thead>
      <tbody>
        <tr><td>Moins de 30 000 $</td><td>Facultative</td></tr>
        <tr><td>Plus de 30 000 $</td><td>Obligatoire</td></tr>
      </tbody>
    </table>
    <h2>Et après l'inscription?</h2>
    <p>Vous devez facturer 5&nbsp;% de TPS et 9,975&nbsp;% de TVQ sur vos fournitures taxables, puis remettre ces montants à Revenu Québec. Pour calculer ce que vous devez ajouter, voyez <a href="/comment-calculer-tps-tvq-quebec/">comment calculer la TPS et la TVQ</a> et le guide <a href="/tps-tvq-travailleur-autonome/">TPS TVQ pour travailleurs autonomes</a>. Si vos ventes ne dépassent pas 400&nbsp;000&nbsp;$, la <a href="/methode-rapide-tps-tvq/">méthode rapide</a> peut simplifier vos remises.</p>
    <p class="disclaimer">Information générale seulement, et non un avis fiscal. Confirmez votre obligation d'inscription auprès de Revenu Québec.</p>`,
    faqs: [
      { q: "À partir de combien s'inscrire à la TPS/TVQ?", a: "Dès que vos revenus taxables dépassent 30 000 $ sur quatre trimestres civils consécutifs. L'inscription devient alors obligatoire." },
      { q: "C'est quoi un petit fournisseur?", a: "Une entreprise dont les revenus taxables ne dépassent pas 30 000 $ sur quatre trimestres consécutifs. Elle n'est pas obligée de s'inscrire à la TPS/TVQ." },
      { q: "Peut-on s'inscrire avant d'atteindre 30 000 $?", a: "Oui, l'inscription volontaire est permise. Elle permet de réclamer les crédits de taxe sur les achats, mais oblige à facturer les taxes et à produire des déclarations." }
    ]
  },

  {
    url: "/tps-tvq-travailleur-autonome/",
    short: "TPS TVQ travailleur autonome",
    title: "TPS TVQ pour travailleurs autonomes : guide simple | Québec",
    desc: "Quand s'inscrire, quand facturer la TPS (5 %) et la TVQ (9,975 %) et comment les ajouter à vos factures : guide simple pour les travailleurs autonomes au Québec.",
    h1: "TPS TVQ pour travailleurs autonomes : guide simple",
    intro: "Quand vous inscrire, quand facturer, comment calculer.",
    datePublished: "2026-06-13",
    dateModified: "2026-11-26",
    answer:
      "<p>Comme travailleur autonome au Québec, vous devez vous inscrire à la TPS et à la TVQ dès que vos revenus taxables dépassent <strong>30&nbsp;000&nbsp;$</strong> sur quatre trimestres. Une fois inscrit, vous facturez <strong>5&nbsp;% de TPS</strong> et <strong>9,975&nbsp;% de TVQ</strong> sur vos services taxables, puis vous remettez ces montants à Revenu Québec.</p>",
    facts: [
      { k: "Seuil d'inscription", v: "30 000 $" },
      { k: "TPS à facturer", v: "5 %" },
      { k: "TVQ à facturer", v: "9,975 %" },
      { k: "Total ajouté", v: "14,975 %" }
    ],
    cta: postCta("/", "Calculer les taxes de vos factures", "Ajoutez la TPS et la TVQ à vos honoraires en quelques secondes."),
    sections: `    <h2>1. Devez-vous vous inscrire?</h2>
    <p>Tant que vos revenus taxables restent sous <strong>30&nbsp;000&nbsp;$</strong> sur quatre trimestres civils consécutifs, vous êtes un petit fournisseur et l'inscription est facultative. Au-delà, elle devient obligatoire. Détails dans le guide sur le <a href="/seuil-inscription-tps-tvq-quebec/">seuil d'inscription à la TPS/TVQ</a>.</p>
    <h2>2. Quand facturer les taxes?</h2>
    <p>Dès que vous êtes inscrit, vous ajoutez la TPS et la TVQ à toutes vos fournitures taxables. Vous devez aussi indiquer vos numéros d'inscription sur vos factures.</p>
    <h2>3. Comment calculer ce que vous ajoutez</h2>
    <div class="formula">TPS&nbsp;=&nbsp;honoraires&nbsp;×&nbsp;0,05
TVQ&nbsp;=&nbsp;honoraires&nbsp;×&nbsp;0,09975
Total facturé&nbsp;=&nbsp;honoraires&nbsp;×&nbsp;1,14975</div>
    <h2>Exemple : 1 000 $ d'honoraires</h2>
    <table class="data-table">
      <thead><tr><th>Élément</th><th>Montant</th></tr></thead>
      <tbody>
        <tr><td>Honoraires</td><td>1 000,00&nbsp;$</td></tr>
        <tr><td>TPS (5&nbsp;%)</td><td>50,00&nbsp;$</td></tr>
        <tr><td>TVQ (9,975&nbsp;%)</td><td>99,75&nbsp;$</td></tr>
        <tr><td>Total à facturer</td><td>1 149,75&nbsp;$</td></tr>
      </tbody>
    </table>
    <h2>4. Remettre les taxes</h2>
    <p>Les taxes que vous percevez ne vous appartiennent pas&nbsp;: vous les remettez à Revenu Québec selon la fréquence de vos déclarations. Vous pouvez en déduire les taxes payées sur vos achats d'entreprise (<a href="/recuperer-tps-tvq-cti-rti/">crédits de taxe CTI et RTI</a>), ou choisir la <a href="/methode-rapide-tps-tvq/">méthode rapide</a>&nbsp;: un taux fixe de 3,6&nbsp;% (TPS) et de 6,6&nbsp;% (TVQ) sur vos ventes de services taxes comprises. Elle n'est pas offerte aux services comptables, juridiques ou de tenue de livres.</p>
    <p>Pour bâtir une facture complète, voyez <a href="/calcul-taxes-facture-quebec/">comment calculer les taxes sur une facture</a>. Pour ajouter rapidement les taxes, utilisez le <a href="/">calculateur de taxes</a>.</p>
    <p class="disclaimer">Information générale seulement, et non un avis fiscal ou comptable. Consultez Revenu Québec ou un professionnel pour votre situation.</p>`,
    faqs: [
      { q: "Un travailleur autonome doit-il charger la TPS/TVQ?", a: "Oui, dès qu'il est inscrit. L'inscription est obligatoire au-delà de 30 000 $ de revenus taxables sur quatre trimestres consécutifs." },
      { q: "Comment calculer les taxes à facturer?", a: "Ajoutez 5 % de TPS et 9,975 % de TVQ aux honoraires, ou multipliez le montant par 1,14975 pour obtenir le total à facturer." },
      { q: "Peut-on récupérer les taxes payées sur ses achats?", a: "Oui, une fois inscrit, vous pouvez réclamer des crédits de taxe sur les achats liés à votre entreprise." }
    ]
  },

  {
    url: "/calcul-taxes-facture-quebec/",
    short: "Taxes sur une facture",
    title: "Comment calculer les taxes sur une facture au Québec? | Guide",
    desc: "Calculer la TPS et la TVQ sur une facture au Québec : sous-total, taxes ligne par ligne et total. Méthode et exemple pour freelances et petites entreprises.",
    h1: "Comment calculer les taxes sur une facture au Québec?",
    intro: "Du sous-total au total, étape par étape.",
    datePublished: "2026-06-14",
    answer:
      "<p>Pour calculer les taxes sur une facture au Québec, additionnez d'abord vos articles pour obtenir le <strong>sous-total</strong>, puis ajoutez <strong>5&nbsp;% de TPS</strong> et <strong>9,975&nbsp;% de TVQ</strong> sur ce sous-total. Le total à payer est le sous-total multiplié par <strong>1,14975</strong>.</p>",
    facts: [
      { k: "Étape 1", v: "Sous-total" },
      { k: "Étape 2", v: "+ TPS 5 %" },
      { k: "Étape 3", v: "+ TVQ 9,975 %" },
      { k: "Raccourci total", v: "× 1,14975" }
    ],
    cta: postCta("/", "Calculer les taxes de la facture", "Entrez le sous-total et obtenez la TPS, la TVQ et le total."),
    howto: {
      name: "Calculer les taxes sur une facture au Québec",
      steps: [
        { name: "Faire le sous-total", text: "Additionnez tous les articles ou services avant taxes." },
        { name: "Ajouter la TPS", text: "Multipliez le sous-total par 0,05 (5 %)." },
        { name: "Ajouter la TVQ", text: "Multipliez le sous-total par 0,09975 (9,975 %)." },
        { name: "Faire le total", text: "Additionnez le sous-total, la TPS et la TVQ." }
      ]
    },
    sections: `    <h2>La structure d'une facture</h2>
    <p>Une facture claire affiche les taxes séparément. On calcule la TPS et la TVQ sur le <strong>sous-total avant taxes</strong>, jamais l'une sur l'autre.</p>
    <h2>Exemple : facture de 250 $ + 100 $</h2>
    <table class="data-table">
      <thead><tr><th>Élément</th><th>Montant</th></tr></thead>
      <tbody>
        <tr><td>Service A</td><td>250,00&nbsp;$</td></tr>
        <tr><td>Service B</td><td>100,00&nbsp;$</td></tr>
        <tr><td>Sous-total</td><td>350,00&nbsp;$</td></tr>
        <tr><td>TPS (5&nbsp;%)</td><td>17,50&nbsp;$</td></tr>
        <tr><td>TVQ (9,975&nbsp;%)</td><td>34,91&nbsp;$</td></tr>
        <tr><td>Total à payer</td><td>402,41&nbsp;$</td></tr>
      </tbody>
    </table>
    <p>Vérification rapide&nbsp;: 350&nbsp;$ × 1,14975 = 402,41&nbsp;$.</p>
    <h2>Ce qu'une facture devrait contenir</h2>
    <ul>
      <li>Le sous-total avant taxes&nbsp;;</li>
      <li>La TPS et la TVQ affichées séparément&nbsp;;</li>
      <li>Vos numéros d'inscription à la TPS et à la TVQ&nbsp;;</li>
      <li>Le total à payer.</li>
    </ul>
    <h2>Erreurs fréquentes</h2>
    <ul>
      <li><strong>Calculer la TVQ sur le sous-total + TPS.</strong> Les deux taxes se calculent sur le même sous-total.</li>
      <li><strong>Arrondir chaque ligne.</strong> Faites le sous-total d'abord, puis calculez les taxes une seule fois.</li>
    </ul>
    <p>Pour une seule somme, la <a href="/">calculatrice TPS TVQ</a> suffit. Travailleur autonome&nbsp;? Voyez le <a href="/tps-tvq-travailleur-autonome/">guide TPS TVQ pour travailleurs autonomes</a>.</p>
    <p class="disclaimer">Information générale seulement. Confirmez les exigences de facturation auprès de Revenu Québec.</p>`,
    faqs: [
      { q: "Comment ajouter les taxes à une facture au Québec?", a: "Faites le sous-total des articles, puis ajoutez 5 % de TPS et 9,975 % de TVQ sur ce sous-total. Le total est le sous-total × 1,14975." },
      { q: "La TVQ se calcule-t-elle sur le sous-total avec TPS?", a: "Non. La TPS et la TVQ se calculent toutes les deux sur le sous-total avant taxes." },
      { q: "Faut-il afficher les numéros de taxe sur la facture?", a: "Oui. Une entreprise inscrite doit indiquer ses numéros d'inscription à la TPS et à la TVQ sur ses factures." }
    ]
  },

  {
    url: "/taxes-incluses-vs-taxes-en-sus/",
    pair: ["/taxes-incluses-vs-taxes-en-sus/", "/plus-tax-quebec/"],
    short: "Taxes en sus : veut dire quoi?",
    title: "Taxes en sus : ça veut dire quoi ? (exemple calculé 2026)",
    desc: "Taxes en sus = taxes en plus : le prix affiché n'inclut pas la TPS ni la TVQ. Voyez combien vous paierez vraiment, la différence avec « taxes incluses » et le tableau de 10 $ à 1 000 $.",
    h1: "Taxes en sus : qu'est-ce que ça veut dire?",
    intro: `Taxes en sus veut dire que le prix affiché n'inclut pas la TPS ni la TVQ&nbsp;: elles s'ajoutent à la caisse. Exemple&nbsp;: 100&nbsp;$ + taxes = <b>${money(addTax(100).total, "fr")}</b> (TPS ${money(addTax(100).g, "fr")} + TVQ ${money(addTax(100).q, "fr")}).`,
    datePublished: "2026-06-15",
    dateModified: "2026-12-02",
    answer:
      "<p><strong>Taxes en sus</strong> veut dire <strong>taxes en plus</strong>&nbsp;: le prix affiché n'inclut pas la TPS ni la TVQ. Au Québec, ajoutez <strong>14,975&nbsp;%</strong>&nbsp;: <strong>100&nbsp;$ taxes en sus = 114,98&nbsp;$</strong> à payer. À l'inverse, un prix <strong>taxes incluses</strong> est déjà le total final (100&nbsp;$ taxes incluses = 86,98&nbsp;$ avant taxes).</p>",
    facts: [
      { k: "En sus", v: "= en plus" },
      { k: "Taxes en sus", v: "Prix avant taxes" },
      { k: "Taxes incluses", v: "Total final" },
      { k: "Ajouter les taxes", v: "× 1,14975" },
      { k: "Retirer les taxes", v: "÷ 1,14975" }
    ],
    cta: postCta("/", "Calculer un prix taxes en sus", "Entrez le prix affiché avant taxes pour voir la TPS, la TVQ et le total à payer."),
    sections: `    <h2>Que veut dire « taxes en sus »?</h2>
    <p>« En sus » est une expression qui veut dire « en plus » ou « en supplément ». « Taxes en sus » (parfois écrit « + taxes », « plus taxes » ou « tx en sus ») veut donc dire que le prix affiché n'inclut pas la TPS ni la TVQ&nbsp;: elles s'ajoutent au moment de payer. C'est l'affichage habituel dans les commerces&nbsp;: le 100&nbsp;$ sur l'étiquette devient 114,98&nbsp;$ à la caisse.</p>
    <p>En anglais, on dit «&nbsp;plus tax&nbsp;» ou «&nbsp;tax extra&nbsp;».</p>
    <h2>Montant avec taxes : combien à payer pour un prix taxes en sus?</h2>
    <p>Total à payer pour un prix affiché taxes en sus au Québec (TPS 5&nbsp;% + TVQ 9,975&nbsp;%, arrondies au cent)&nbsp;:</p>
${addTable("fr", [1, 5, 10, 20, 25, 50, 100, 200, 500, 1000, 5000])}
    <h2>Taxes incluses</h2>
    <p>« Taxes incluses » veut dire que le prix affiché est déjà le total à payer. C'est fréquent pour les forfaits, certains services et les prix « tout compris ». Aucun ajout à la caisse.</p>
    <h2>Passer de l'un à l'autre</h2>
    <div class="formula">Taxes en sus → total&nbsp;:&nbsp;prix&nbsp;×&nbsp;1,14975
Taxes incluses → avant taxes&nbsp;:&nbsp;prix&nbsp;÷&nbsp;1,14975</div>
    <h2>Exemple comparatif</h2>
    <table class="data-table">
      <thead><tr><th>Affichage</th><th>Prix affiché</th><th>Total à payer</th></tr></thead>
      <tbody>
        <tr><td>100&nbsp;$ taxes en sus</td><td>100,00&nbsp;$</td><td>114,98&nbsp;$</td></tr>
        <tr><td>100&nbsp;$ taxes incluses</td><td>100,00&nbsp;$</td><td>100,00&nbsp;$</td></tr>
      </tbody>
    </table>
    <p>Dans le deuxième cas, le montant avant taxes est de 100&nbsp;$ ÷ 1,14975 ≈ 86,98&nbsp;$, et les taxes comprises sont d'environ 13,02&nbsp;$.</p>
    <h2>Prix taxes incluses : combien avant taxes?</h2>
${removeTable("fr", [10, 20, 50, 100, 200, 500, 1000])}
    <h2>Pourquoi ça compte</h2>
    <p>Comparer un prix taxes en sus à un prix taxes incluses sans conversion fausse la comparaison. Ramenez toujours les deux à la même base. Pour ajouter les taxes, utilisez le <a href="/">calculateur de taxes</a>&nbsp;; pour les retirer, le <a href="/calcul-taxe-inverse-quebec/">calcul de taxe inverse</a>.</p>`,
    faqs: [
      { q: "Taxe en sus veut dire quoi&nbsp;?", a: "« En sus » veut dire « en plus ». Un prix taxe en sus est un prix avant taxes&nbsp;: la TPS (5 %) et la TVQ (9,975 %) s'ajoutent à la caisse. 50&nbsp;$ taxes en sus = 57,49&nbsp;$ à payer." },
      { q: "Montant avec taxes&nbsp;: comment le calculer&nbsp;?", a: "Montant avec taxes = prix taxes en sus × 1,14975. Exemple&nbsp;: 100&nbsp;$ + taxes = 114,98&nbsp;$ (TPS 5,00&nbsp;$ + TVQ 9,98&nbsp;$)&nbsp;; 39,99&nbsp;$ + taxes = 45,98&nbsp;$." },
      { q: "Taxes incluses ou en sus&nbsp;: quelle différence&nbsp;?", a: "Taxes en sus&nbsp;: le prix affiché est avant taxes, on ajoute 14,975&nbsp;% à la caisse (100&nbsp;$ → 114,98&nbsp;$). Taxes incluses&nbsp;: le prix affiché est déjà le total à payer (100&nbsp;$ taxes incluses = 86,98&nbsp;$ avant taxes + 13,02&nbsp;$ de taxes)." },
      { q: "Comment calculer un prix taxes en sus?", a: "Multipliez le prix par 1,14975. Exemple&nbsp;: 200&nbsp;$ taxes en sus × 1,14975 = 229,95&nbsp;$, dont 10,00&nbsp;$ de TPS et 19,95&nbsp;$ de TVQ." },
      { q: "Quelle est la différence entre « + taxes » et « taxes en sus »?", a: "Aucune. « + taxes », « plus taxes », « tx en sus » et « taxes en sus » veulent tous dire que les taxes ne sont pas comprises dans le prix affiché." },
      { q: "Comment trouver le montant avant taxes d'un prix taxes incluses?", a: "Divisez le prix taxes incluses par 1,14975. Le résultat est le montant avant taxes." }
    ]
  },

  {
    url: "/calcul-rabais-taxes-quebec/",
    short: "Rabais et taxes",
    title: "Calculer un rabais avant ou après taxes au Québec | Exemples",
    desc: "Appliquer un rabais avant ou après taxes au Québec : la bonne méthode, la différence sur le total et des exemples chiffrés avec la TPS et la TVQ.",
    h1: "Comment calculer un rabais avant ou après taxes au Québec?",
    intro: "Le rabais s'applique avant les taxes — voici pourquoi et comment.",
    datePublished: "2026-06-16",
    answer:
      "<p>Un rabais s'applique normalement <strong>avant les taxes</strong>&nbsp;: on réduit d'abord le prix, puis on ajoute la TPS et la TVQ sur le montant rabattu. Calculer un rabais après taxes donne pratiquement le même total, car les taxes sont proportionnelles au prix.</p>",
    facts: [
      { k: "Ordre habituel", v: "Rabais, puis taxes" },
      { k: "50 $ − 20 %", v: "40,00 $ net" },
      { k: "+ taxes", v: "45,99 $ total" },
      { k: "Total identique", v: "Avant ou après" }
    ],
    cta: postCta("/", "Calculer les taxes après rabais", "Entrez le prix après rabais et ajoutez la TPS et la TVQ."),
    sections: `    <h2>La règle habituelle : rabais avant taxes</h2>
    <p>Dans la plupart des commerces, le rabais réduit le prix de vente, puis les taxes s'appliquent sur le <strong>montant rabattu</strong>. C'est logique&nbsp;: les taxes portent sur ce que vous payez réellement.</p>
    <h2>Exemple : 50 $ avec 20 % de rabais</h2>
    <table class="data-table">
      <thead><tr><th>Élément</th><th>Montant</th></tr></thead>
      <tbody>
        <tr><td>Prix régulier</td><td>50,00&nbsp;$</td></tr>
        <tr><td>Rabais (20&nbsp;%)</td><td>−10,00&nbsp;$</td></tr>
        <tr><td>Prix après rabais</td><td>40,00&nbsp;$</td></tr>
        <tr><td>TPS (5&nbsp;%)</td><td>2,00&nbsp;$</td></tr>
        <tr><td>TVQ (9,975&nbsp;%)</td><td>3,99&nbsp;$</td></tr>
        <tr><td>Total à payer</td><td>45,99&nbsp;$</td></tr>
      </tbody>
    </table>
    <h2>Et si le rabais s'applique après taxes?</h2>
    <p>Certains coupons s'appliquent sur le total taxes incluses. Le résultat final est presque identique, à un cent près&nbsp;: 50&nbsp;$ × 1,14975 = 57,49&nbsp;$, moins 20&nbsp;% = 45,99&nbsp;$. Les taxes étant proportionnelles, l'ordre change peu le total.</p>
    <h2>Rabais en montant fixe</h2>
    <p>Pour un rabais en dollars (ex. « 10&nbsp;$ de rabais »), soustrayez-le du prix avant taxes, puis appliquez les taxes&nbsp;: (50&nbsp;$ − 10&nbsp;$) × 1,14975 = 45,99&nbsp;$.</p>
    <h2>Erreurs fréquentes</h2>
    <ul>
      <li><strong>Appliquer le rabais sur les taxes seulement.</strong> Le rabais réduit le prix, pas le taux de taxe.</li>
      <li><strong>Calculer les taxes avant le rabais.</strong> Vous paieriez des taxes sur un montant que vous ne payez pas.</li>
    </ul>
    <p>Pour ajouter les taxes au prix rabattu, utilisez la <a href="/">calculatrice TPS TVQ</a>. Pour comprendre l'affichage, voyez <a href="/taxes-incluses-vs-taxes-en-sus/">taxes incluses vs taxes en sus</a>.</p>`,
    faqs: [
      { q: "Le rabais s'applique-t-il avant ou après les taxes?", a: "Habituellement avant les taxes : on réduit le prix, puis on ajoute la TPS et la TVQ sur le montant rabattu." },
      { q: "Le total change-t-il selon l'ordre?", a: "À peine. Comme les taxes sont proportionnelles au prix, appliquer le rabais avant ou après les taxes donne pratiquement le même total, à un cent près." },
      { q: "Comment calculer 50 $ avec 20 % de rabais plus taxes?", a: "50 $ − 20 % = 40 $, puis 40 $ × 1,14975 = 45,99 $ taxes incluses." }
    ]
  },

  /* Nov 2026 — used-car tax (private sale vs dealer), the biggest taxe-de-vente question outside the checkout. */
  {
    url: "/taxe-vehicule-occasion-quebec/",
    short: "Taxe sur un véhicule d'occasion",
    title: "Taxe sur une voiture usagée au Québec : vente privée vs concessionnaire",
    desc: "Voiture usagée au Québec : vente privée = TVQ 9,975 % payée à la SAAQ, sans TPS; chez un concessionnaire = TPS + TVQ (14,975 %). Tableau, valeur estimative et échange.",
    h1: "Combien de taxes sur une voiture usagée au Québec?",
    intro: "Vente privée ou concessionnaire : qui paie quoi, où et sur quel montant.",
    datePublished: "2026-11-26",
    answer:
      "<p>Entre particuliers, une voiture usagée porte <strong>seulement la TVQ de 9,975&nbsp;%</strong>, payée à la <strong>SAAQ</strong> au moment du transfert d'immatriculation&nbsp;; il n'y a pas de TPS. Chez un concessionnaire, on paie la <strong>TPS et la TVQ (14,975&nbsp;%)</strong>, calculées sur le prix moins la valeur du véhicule échangé. Sur une auto de 15&nbsp;000&nbsp;$&nbsp;: 1&nbsp;496,25&nbsp;$ en vente privée, 2&nbsp;246,25&nbsp;$ chez un commerçant.</p>",
    facts: [
      { k: "Vente privée", v: "TVQ 9,975 %" },
      { k: "Payée à", v: "SAAQ" },
      { k: "Concessionnaire", v: "TPS + TVQ 14,975 %" },
      { k: "Échange", v: "Déduit avant taxes" },
      { k: "15 000 $ (privé)", v: "1 496,25 $" },
      { k: "15 000 $ (commerçant)", v: "2 246,25 $" }
    ],
    cta: postCta("/", "Calculer TPS et TVQ sur un véhicule", "Entrez le prix du véhicule pour voir la TPS, la TVQ et le total chez un concessionnaire."),
    howto: {
      name: "Calculer la taxe sur une voiture usagée achetée d'un particulier",
      steps: [
        { name: "Déterminer la base", text: "Prenez le prix payé, ou la valeur estimative du véhicule si elle est plus élevée." },
        { name: "Multiplier par 0,09975", text: "Le résultat est la TVQ (9,975 %). Il n'y a pas de TPS dans une vente entre particuliers." },
        { name: "Payer à la SAAQ", text: "La TVQ est payée à la SAAQ lors du transfert de propriété, avec les frais d'immatriculation." }
      ]
    },
    sections: `    <h2>Vente privée : TVQ seulement, payée à la SAAQ</h2>
    <p>Un particulier qui vend sa voiture n'est pas inscrit aux fichiers de taxes&nbsp;: il ne facture ni TPS ni TVQ. C'est l'acheteur qui paie la <strong>TVQ de 9,975&nbsp;%</strong> directement à la SAAQ lorsqu'il fait transférer l'immatriculation à son nom. La TPS ne s'applique pas.</p>
    <p>La SAAQ calcule la TVQ sur le <strong>plus élevé</strong> de deux montants&nbsp;: le prix inscrit au contrat, ou la valeur estimative du véhicule (établie d'après un guide d'évaluation reconnu, selon la marque, le modèle et l'année). Inscrire un prix plus bas que le prix réel ne réduit donc pas la taxe et constitue une fausse déclaration.</p>
    <p>Si vous avez réellement payé moins que la valeur estimative (accident, kilométrage élevé, réparations importantes), vous pouvez fournir une évaluation écrite d'un évaluateur reconnu pour que la taxe soit calculée sur le prix réel. Vérifiez les conditions auprès de la SAAQ avant le rendez-vous.</p>
    <h2>Chez un concessionnaire : TPS + TVQ</h2>
    <p>Un commerçant inscrit facture la <strong>TPS (5&nbsp;%) et la TVQ (9,975&nbsp;%)</strong> sur le prix de vente, comme pour tout autre bien. Les taxes figurent sur le contrat et sont payées au concessionnaire, pas à la SAAQ. Les frais d'administration, de préparation ou les garanties prolongées vendus avec le véhicule sont aussi taxables.</p>
    <h2>Tableau : vente privée vs concessionnaire</h2>
${carTable(CAR_PRICES)}
    <p>Sur le même véhicule, la vente privée évite la TPS, soit 5&nbsp;% du prix&nbsp;: 750&nbsp;$ sur une voiture de 15&nbsp;000&nbsp;$. Un prix de concessionnaire souvent plus élevé, la garantie et l'échange peuvent toutefois compenser cet écart.</p>
    <h2>L'échange réduit les taxes chez un concessionnaire</h2>
    <p>Quand vous donnez votre ancien véhicule en échange, sa valeur est <strong>soustraite du prix avant le calcul des taxes</strong>. Vous ne payez la TPS et la TVQ que sur la différence.</p>
    <table class="data-table">
      <thead><tr><th>Élément</th><th>Sans échange</th><th>Avec échange de 10&nbsp;000&nbsp;$</th></tr></thead>
      <tbody>
        <tr><td>Prix du véhicule</td><td>25&nbsp;000,00&nbsp;$</td><td>25&nbsp;000,00&nbsp;$</td></tr>
        <tr><td>Valeur d'échange</td><td>—</td><td>−10&nbsp;000,00&nbsp;$</td></tr>
        <tr><td>Montant taxable</td><td>25&nbsp;000,00&nbsp;$</td><td>15&nbsp;000,00&nbsp;$</td></tr>
        <tr><td>TPS (5&nbsp;%)</td><td>1&nbsp;250,00&nbsp;$</td><td>750,00&nbsp;$</td></tr>
        <tr><td>TVQ (9,975&nbsp;%)</td><td>2&nbsp;493,75&nbsp;$</td><td>1&nbsp;496,25&nbsp;$</td></tr>
        <tr><td>Total des taxes</td><td>3&nbsp;743,75&nbsp;$</td><td>2&nbsp;246,25&nbsp;$</td></tr>
      </tbody>
    </table>
    <p>L'échange fait économiser 1&nbsp;497,50&nbsp;$ de taxes dans cet exemple. Vendre votre ancienne voiture vous-même peut rapporter plus, mais sans cette économie de taxes&nbsp;: comparez les deux montants nets.</p>
    <h2>Cas particuliers</h2>
    <ul>
      <li><strong>Don ou vente entre proches&nbsp;:</strong> certains transferts entre membres de la famille immédiate (conjoint, parents, enfants, etc.) ou par succession peuvent être exemptés de TVQ. La SAAQ confirme l'exemption au moment du transfert.</li>
      <li><strong>Véhicule acheté hors Québec&nbsp;:</strong> un véhicule acheté d'un particulier dans une autre province est généralement soumis à la TVQ lors de son immatriculation au Québec.</li>
      <li><strong>Location (leasing)&nbsp;:</strong> la TPS et la TVQ s'appliquent sur chaque paiement mensuel plutôt que sur le prix total.</li>
      <li><strong>Entreprise inscrite&nbsp;:</strong> une entreprise qui achète un véhicule pour ses activités peut, selon le cas, récupérer les taxes payées par des crédits de taxe (voir <a href="/tps-tvq-travailleur-autonome/">TPS TVQ pour travailleur autonome</a>).</li>
    </ul>
    <h2>Les autres frais à prévoir</h2>
    <p>La taxe n'est pas le seul coût&nbsp;: la SAAQ perçoit aussi des frais de transfert et l'immatriculation annuelle (droits et contribution d'assurance). Pour un budget complet, ajoutez l'inspection mécanique et l'assurance. Pour calculer les taxes sur un autre montant, utilisez la <a href="/">calculatrice TPS TVQ</a>&nbsp;; pour isoler la TVQ seule, voyez <a href="/calcul-tvq-quebec/">comment calculer la TVQ</a>.</p>
    <p>Information générale&nbsp;; les règles d'application et les exemptions sont établies par Revenu Québec et la SAAQ.</p>`,
    faqs: [
      { q: "Paie-t-on la TPS sur une voiture usagée achetée d'un particulier?", a: "Non. Dans une vente entre particuliers, seule la TVQ de 9,975 % s'applique, payée à la SAAQ lors du transfert." },
      { q: "Combien de taxes sur une voiture usagée de 10 000 $ au Québec?", a: "997,50 $ de TVQ si vous l'achetez d'un particulier. Chez un concessionnaire, 1 497,50 $ (TPS 500 $ + TVQ 997,50 $)." },
      { q: "Sur quel montant la SAAQ calcule-t-elle la taxe?", a: "Sur le plus élevé du prix payé ou de la valeur estimative du véhicule. Une évaluation écrite peut justifier un prix réel plus bas." },
      { q: "L'échange réduit-il les taxes?", a: "Oui, chez un concessionnaire : la valeur du véhicule échangé est soustraite du prix avant le calcul de la TPS et de la TVQ." },
      { q: "Où paie-t-on la taxe sur un véhicule d'occasion?", a: "À la SAAQ pour une vente privée, au moment du transfert d'immatriculation. Chez un concessionnaire, les taxes sont payées au commerçant." }
    ]
  },

  /* Nov 2026 — online shopping: Amazon, US, other provinces, de minimis (no page covered it; only a Canada FAQ line). */
  {
    url: "/taxes-achats-en-ligne-quebec/",
    short: "Taxes sur les achats en ligne",
    title: "Taxes sur les achats en ligne au Québec : Amazon, États-Unis, autres provinces",
    desc: "Achat en ligne livré au Québec : TPS + TVQ (14,975 %), même d'un vendeur de l'Ontario ou de l'étranger. Seuils de 40 $ et 150 $ (États-Unis), Netflix, Amazon et douanes.",
    h1: "Paie-t-on la TPS et la TVQ sur les achats en ligne au Québec?",
    intro: "Ce qui est taxé selon le pays ou la province du vendeur, et quand des frais de douane s'ajoutent.",
    datePublished: "2026-11-26",
    answer:
      "<p>Oui. Un achat en ligne <strong>livré au Québec</strong> porte normalement la <strong>TPS (5&nbsp;%) et la TVQ (9,975&nbsp;%)</strong>, même si le vendeur est en Ontario, aux États-Unis ou ailleurs&nbsp;: c'est le lieu de livraison qui compte, pas l'adresse du vendeur. Pour un colis importé, la TPS et la TVQ sont perçues à la frontière si le vendeur ne les a pas facturées, sauf sous certains seuils (40&nbsp;$ pour un envoi par messager des États-Unis ou du Mexique).</p>",
    facts: [
      { k: "Livré au Québec", v: "TPS + TVQ" },
      { k: "Taux", v: "14,975 %" },
      { k: "Règle", v: "Lieu de livraison" },
      { k: "É.-U. par messager", v: "Sans taxes ≤ 40 $" },
      { k: "É.-U. par messager", v: "Sans droits ≤ 150 $" },
      { k: "Netflix, Spotify…", v: "TPS + TVQ" }
    ],
    cta: postCta("/", "Calculer les taxes d'un achat en ligne", "Entrez le prix affiché pour voir la TPS, la TVQ et le total livré au Québec."),
    sections: `    <h2>La règle : la taxe du lieu de livraison</h2>
    <p>Au Canada, la taxe de vente se calcule selon la province où le bien est <strong>livré</strong> (ou, pour un service numérique, où vit le client). Une boutique de Toronto qui expédie au Québec facture donc la TPS et la TVQ, pas la TVH de l'Ontario. À l'inverse, un achat fait chez un marchand québécois et livré en Ontario porte la TVH de 13&nbsp;% (voir le <a href="/calcul-taxes-ontario/">calcul des taxes en Ontario</a>).</p>
    <h2>Selon la provenance du vendeur</h2>
    <table class="data-table">
      <thead><tr><th>Vendeur</th><th>Taxes sur un achat livré au Québec</th></tr></thead>
      <tbody>
        <tr><td>Commerce du Québec</td><td>TPS + TVQ (14,975&nbsp;%)</td></tr>
        <tr><td>Commerce d'une autre province</td><td>TPS + TVQ, s'il est inscrit à la TVQ (obligatoire au-delà de 30&nbsp;000&nbsp;$ de ventes au Québec)</td></tr>
        <tr><td>Plateforme ou vendeur étranger inscrit (Amazon, etc.)</td><td>TPS + TVQ facturées au paiement</td></tr>
        <tr><td>Vendeur étranger non inscrit</td><td>Taxes perçues à la frontière, plus droits de douane s'il y a lieu</td></tr>
        <tr><td>Services numériques (Netflix, Spotify, applications)</td><td>TPS + TVQ sur l'abonnement</td></tr>
      </tbody>
    </table>
    <p>Depuis 2019, le Québec oblige les entreprises de l'extérieur du Québec, y compris les entreprises étrangères et les plateformes numériques, à s'inscrire et à percevoir la TVQ sur leurs ventes aux consommateurs québécois. Ottawa a fait de même pour la TPS en 2021. C'est pourquoi un abonnement de 16,99&nbsp;$ coûte 19,53&nbsp;$ taxes incluses.</p>
    <h2 id="numerique">Taxe sur les produits numériques au Québec (« digital goods tax »)</h2>
    <p>Un produit numérique acheté par un consommateur québécois (abonnement de diffusion en continu, application, jeu téléchargé, livre numérique, logiciel infonuagique) porte <strong>la TPS de 5&nbsp;% et la TVQ de 9,975&nbsp;%</strong>, soit 14,975&nbsp;%, comme un bien acheté en magasin. Il n'existe pas de taxe numérique distincte pour le consommateur&nbsp;: c'est la taxe de vente habituelle, que le fournisseur étranger doit maintenant percevoir.</p>
    <table class="data-table">
      <thead><tr><th>Règle</th><th>En vigueur depuis</th><th>Qui perçoit</th></tr></thead>
      <tbody>
        <tr><td>TVQ sur les ventes de fournisseurs hors Québec et de plateformes numériques</td><td>1<sup>er</sup> janvier 2019</td><td>Fournisseur inscrit au régime désigné (numéro de TVQ se terminant par NR)</td></tr>
        <tr><td>TPS/TVH sur les ventes numériques de fournisseurs non-résidents</td><td>1<sup>er</sup> juillet 2021</td><td>Fournisseur inscrit au régime simplifié</td></tr>
        <tr><td>Seuil d'inscription des fournisseurs étrangers</td><td colspan="2">Plus de 30&nbsp;000&nbsp;$ de ventes taxables aux consommateurs sur 12 mois</td></tr>
      </tbody>
    </table>
    <p>Abonnements numériques courants, taxes incluses&nbsp;:</p>
${addTable("fr", [4.99, 9.99, 12.99, 16.99, 19.99, 69.99])}
    <p class="note">Sources, vérifiées le 2 décembre 2026&nbsp;: <a href="https://www.canada.ca/fr/agence-revenu/services/impot/entreprises/sujets/tps-tvh-entreprises/economie-numerique.html" rel="noopener">ARC, TPS/TVH et l'économie numérique</a>; <a href="https://www.revenuquebec.ca/fr/entreprises/taxes/tpstvh-et-tvq/cas-particuliers-tpstvh-et-tvq/fournisseurs-hors-quebec/" rel="noopener">Revenu Québec, fournisseurs hors Québec</a>.</p>
    <h2>Exemples d'achats en ligne livrés au Québec</h2>
${addTable("fr", [16.99, 25, 50, 100, 250, 500, 1000])}
    <h2>Achats aux États-Unis : les seuils de 40 $ et 150 $</h2>
    <p>Quand un vendeur étranger ne facture pas les taxes canadiennes, elles sont perçues à l'arrivée du colis, souvent par le messager qui ajoute des frais de courtage. Pour un envoi <strong>par messager</strong> en provenance des États-Unis ou du Mexique (accord ACEUM)&nbsp;:</p>
    <ul>
      <li><strong>40&nbsp;$ CA ou moins&nbsp;:</strong> aucune taxe ni droit de douane.</li>
      <li><strong>De 40,01&nbsp;$ à 150&nbsp;$ CA&nbsp;:</strong> les taxes s'appliquent, mais pas les droits de douane.</li>
      <li><strong>Plus de 150&nbsp;$ CA&nbsp;:</strong> taxes et droits de douane (selon le produit et son origine).</li>
    </ul>
    <p>Pour un envoi postal ou en provenance d'un autre pays, le seuil d'exemption est de 20&nbsp;$ CA. Un cadeau d'une personne à l'étranger est exempté jusqu'à 60&nbsp;$. Les seuils sont calculés en dollars canadiens, sur la valeur des biens.</p>
    <h2>Prix affiché en dollars américains</h2>
    <p>Convertissez d'abord le prix en dollars canadiens au taux de change du jour, puis ajoutez les taxes. Si la plateforme affiche déjà un total en dollars canadiens « taxes incluses », retrouvez le prix avant taxes avec le <a href="/calcul-taxe-inverse-quebec/">calcul taxes inversé</a> (total ÷ 1,14975).</p>
    <h2>Et si le vendeur n'a pas facturé la TVQ?</h2>
    <p>Si un vendeur canadien d'une autre province facture seulement la TPS (ou la TVH de sa province) sur un bien livré au Québec, la facture est probablement erronée. Un particulier n'a généralement rien à déclarer lui-même pour un petit achat, mais une entreprise inscrite doit autocotiser la TVQ dans certains cas. Pour la part de chaque taxe sur une facture, voyez le <a href="/calcul-tvq-quebec/">calcul de la TVQ</a> et le <a href="/calcul-tps-quebec/">calcul de la TPS</a>.</p>
    <h2>Les achats non taxables restent non taxables</h2>
    <p>Acheter en ligne ne change pas la nature du produit&nbsp;: l'épicerie de base livrée à domicile reste détaxée, et un livre imprimé ne porte que la TPS. La liste complète est dans les <a href="/produits-sans-taxes-quebec/">produits sans taxes au Québec</a>.</p>
    <p>Information générale&nbsp;; les seuils et règles douanières sont établis par l'Agence des services frontaliers du Canada.</p>`,
    faqs: [
      { q: "Paie-t-on la TVQ sur un achat Amazon au Québec?", a: "Oui. Amazon et les plateformes inscrites facturent la TPS et la TVQ sur les achats livrés au Québec, soit 14,975 % au total." },
      { q: "Un achat en ligne en Ontario livré au Québec est-il taxé à 13 %?", a: "Non. La taxe dépend du lieu de livraison : un bien livré au Québec porte la TPS et la TVQ (14,975 %), pas la TVH de l'Ontario." },
      { q: "Paie-t-on des taxes sur un colis des États-Unis?", a: "Par messager, aucune taxe jusqu'à 40 $ CA; les taxes s'appliquent au-delà, et les droits de douane au-delà de 150 $ CA. Par la poste, le seuil est de 20 $ CA." },
      { q: "Netflix et Spotify sont-ils taxés au Québec?", a: "Oui. Depuis 2019 (TVQ) et 2021 (TPS), les fournisseurs étrangers de services numériques perçoivent les deux taxes sur les abonnements des Québécois." },
      { q: "Les frais de livraison sont-ils taxables?", a: "Oui, en général : les frais d'expédition facturés avec un bien taxable suivent le même traitement fiscal que le bien et portent la TPS et la TVQ." }
    ]
  },

  /* Nov 2026 — lodging tax (hotel, Airbnb): 3.5 % + GST/QST on top. */
  {
    url: "/taxe-hebergement-quebec/",
    short: "Taxe sur l'hébergement",
    title: "Taxe d'hébergement Québec 3,5 % + TPS TVQ : calcul hôtel et Airbnb",
    desc: "Au Québec, une nuitée à l'hôtel ou en Airbnb porte la taxe sur l'hébergement de 3,5 %, puis la TPS et la TVQ sur ce montant. 100 $ la nuit = 119,00 $. Tableau et exemples.",
    h1: "Taxe sur l'hébergement au Québec : comment se calcule une nuitée?",
    intro: "Hôtel, gîte, chalet ou Airbnb : les trois taxes d'une nuitée, dans le bon ordre.",
    datePublished: "2026-11-26",
    answer:
      `<p>Une nuitée au Québec porte trois taxes&nbsp;: la <strong>taxe sur l'hébergement de 3,5&nbsp;%</strong> du prix de la chambre, puis la <strong>TPS (5&nbsp;%) et la TVQ (9,975&nbsp;%)</strong>, calculées sur le prix <em>plus</em> la taxe d'hébergement. Une chambre à 100&nbsp;$ coûte donc <strong>${money(LODGE_100.total, "fr")}</strong>&nbsp;: ${money(LODGE_100.lt, "fr")} de taxe d'hébergement, ${money(LODGE_100.g, "fr")} de TPS et ${money(LODGE_100.q, "fr")} de TVQ. Le raccourci&nbsp;: prix × 1,035 × 1,14975.</p>`,
    facts: [
      { k: "Taxe d'hébergement", v: "3,5 %" },
      { k: "TPS + TVQ", v: "14,975 %" },
      { k: "Calculées sur", v: "Prix + 3,5 %" },
      { k: "Multiplicateur", v: "× 1,19" },
      { k: "100 $ la nuit", v: stripTags(money(LODGE_100.total, "fr")) },
      { k: "Airbnb", v: "Mêmes taxes" }
    ],
    cta: postCta("/", "Calculer TPS et TVQ", "Entrez le prix de la nuitée plus 3,5 % pour voir la TPS, la TVQ et le total."),
    howto: {
      name: "Calculer les taxes d'une nuitée au Québec",
      steps: [
        { name: "Taxe sur l'hébergement", text: "Multipliez le prix de la nuitée par 0,035 (3,5 %) et ajoutez-le au prix." },
        { name: "TPS et TVQ", text: "Multipliez ce nouveau montant par 0,05 (TPS) et par 0,09975 (TVQ)." },
        { name: "Additionner", text: "Prix + taxe d'hébergement + TPS + TVQ. Raccourci : prix × 1,035 × 1,14975 (environ × 1,19)." }
      ]
    },
    sections: `    <h2>Les trois taxes d'une nuitée</h2>
    <p>La <strong>taxe sur l'hébergement</strong> est une taxe spécifique du Québec dont les revenus financent la promotion touristique des régions. Elle s'élève à 3,5&nbsp;% du prix de chaque nuitée dans toutes les régions touristiques. Comme elle fait partie du prix payé, la TPS et la TVQ s'appliquent par-dessus&nbsp;: c'est l'un des rares cas où une taxe est calculée sur une autre.</p>
    <div class="formula">Taxe&nbsp;d'hébergement&nbsp;=&nbsp;prix&nbsp;×&nbsp;0,035
TPS&nbsp;=&nbsp;(prix&nbsp;+&nbsp;taxe&nbsp;d'hébergement)&nbsp;×&nbsp;0,05
TVQ&nbsp;=&nbsp;(prix&nbsp;+&nbsp;taxe&nbsp;d'hébergement)&nbsp;×&nbsp;0,09975

Total&nbsp;=&nbsp;prix&nbsp;×&nbsp;1,035&nbsp;×&nbsp;1,14975&nbsp;(≈&nbsp;prix&nbsp;×&nbsp;1,19)</div>
    <h2>Tableau des taxes par nuitée</h2>
${lodgingTable([80, 100, 125, 150, 200, 250, 300, 400])}
    <p>Pour un séjour de plusieurs nuits, multipliez le prix d'une nuit par le nombre de nuits, puis appliquez les mêmes calculs. Trois nuits à 150&nbsp;$&nbsp;: 450&nbsp;$ × 1,035 × 1,14975 = ${money(lodgingCalc(450).total, "fr")}.</p>
    <h2>Airbnb, chalets et résidences de tourisme</h2>
    <p>Les locations de courte durée (Airbnb, chalets, résidences de tourisme) sont soumises à la même taxe d'hébergement de 3,5&nbsp;%. Les plateformes numériques perçoivent généralement la taxe d'hébergement, la TPS et la TVQ pour le compte des hôtes et les affichent au paiement. Un hôte qui loue directement, sans plateforme, doit percevoir la taxe d'hébergement lui-même, et la TPS et la TVQ s'il est inscrit (obligatoire au-delà de 30&nbsp;000&nbsp;$ de revenus, voir le <a href="/seuil-inscription-tps-tvq-quebec/">seuil d'inscription TPS TVQ</a>).</p>
    <h2>Ce qui n'est pas visé</h2>
    <ul>
      <li><strong>Le loyer résidentiel&nbsp;:</strong> un logement loué au mois ou à l'année est exonéré de TPS et de TVQ et n'est pas un hébergement touristique.</li>
      <li><strong>Les repas et services&nbsp;:</strong> le restaurant de l'hôtel, le stationnement ou le spa portent la TPS et la TVQ, mais pas la taxe d'hébergement.</li>
      <li><strong>Les frais de plateforme&nbsp;:</strong> les frais de service d'Airbnb sont taxables (TPS et TVQ) mais ne portent pas la taxe d'hébergement.</li>
    </ul>
    <h2>Prix « taxes incluses » d'un hôtel</h2>
    <p>Si un site affiche un total tout compris, divisez-le par 1,19 (plus précisément 1,035 × 1,14975 = 1,18999) pour retrouver le prix de la chambre. Un total de 238&nbsp;$ correspond à une nuitée d'environ 200&nbsp;$. Pour un total qui n'inclut que la TPS et la TVQ, utilisez le <a href="/calcul-taxe-inverse-quebec/">calcul taxes inversé</a> (÷ 1,14975).</p>
    <h2>Les entreprises peuvent-elles récupérer ces taxes?</h2>
    <p>Une entreprise inscrite qui paie une chambre pour un déplacement d'affaires peut réclamer la TPS et la TVQ payées en crédits de taxe (voir <a href="/recuperer-tps-tvq-cti-rti/">récupérer la TPS et la TVQ</a>). La taxe sur l'hébergement, elle, ne se récupère pas. Pour d'autres provinces, comparez avec le <a href="/calcul-taxes-canada/">calcul des taxes au Canada</a>.</p>
    <p>Information générale&nbsp;; la taxe sur l'hébergement est administrée par Revenu Québec.</p>`,
    faqs: [
      { q: "Quel est le taux de la taxe sur l'hébergement au Québec?", a: "3,5 % du prix de chaque nuitée, dans toutes les régions touristiques du Québec, en plus de la TPS et de la TVQ." },
      { q: "La TPS et la TVQ s'appliquent-elles sur la taxe d'hébergement?", a: "Oui. La TPS et la TVQ se calculent sur le prix de la nuitée plus la taxe d'hébergement de 3,5 %." },
      { q: "Combien coûte une nuit à 100 $ avec les taxes au Québec?", a: "119,00 $ : 3,50 $ de taxe d'hébergement, 5,18 $ de TPS et 10,32 $ de TVQ." },
      { q: "Airbnb perçoit-il la taxe d'hébergement?", a: "Oui. Les plateformes comme Airbnb perçoivent généralement la taxe d'hébergement, la TPS et la TVQ pour les hôtes et les affichent au paiement." },
      { q: "Comment retirer les taxes d'un prix d'hôtel tout compris?", a: "Divisez le total par 1,19 (1,035 × 1,14975). Un total de 119 $ correspond à une nuitée de 100 $." }
    ]
  },

  /* Nov 2026 — ITC/ITR guide for the travailleur-autonome / méthode-rapide cluster. */
  {
    url: "/recuperer-tps-tvq-cti-rti/",
    short: "Récupérer la TPS et la TVQ (CTI/RTI)",
    title: "Récupérer la TPS et la TVQ sur ses dépenses : CTI et RTI expliqués",
    desc: "Une entreprise inscrite récupère la TPS (CTI) et la TVQ (RTI) payées sur ses achats. Calcul de la taxe nette, repas à 50 %, usage personnel, délais et exemple chiffré.",
    h1: "Comment récupérer la TPS et la TVQ payées sur ses dépenses?",
    intro: "Crédits de taxe sur les intrants (CTI) et remboursements de taxe sur les intrants (RTI), pour travailleurs autonomes et PME.",
    datePublished: "2026-11-26",
    answer:
      "<p>Une entreprise <strong>inscrite</strong> aux fichiers de la TPS et de la TVQ récupère les taxes payées sur ses achats d'entreprise&nbsp;: la TPS par des <strong>crédits de taxe sur les intrants (CTI)</strong> et la TVQ par des <strong>remboursements de taxe sur les intrants (RTI)</strong>. Dans sa déclaration, elle remet les taxes perçues <strong>moins</strong> ses CTI et RTI. Les repas et frais de représentation ne donnent droit qu'à <strong>50&nbsp;%</strong> des taxes.</p>",
    facts: [
      { k: "TPS récupérée", v: "CTI" },
      { k: "TVQ récupérée", v: "RTI" },
      { k: "Taxe nette", v: "Perçue − CTI/RTI" },
      { k: "Repas d'affaires", v: "50 %" },
      { k: "Condition", v: "Être inscrit" },
      { k: "Méthode rapide", v: "Biens immobilisés seul." }
    ],
    cta: postCta("/", "Calculer la TPS et la TVQ d'un reçu", "Séparez la TPS et la TVQ d'une dépense pour inscrire vos CTI et RTI."),
    howto: {
      name: "Calculer la TPS et la TVQ à remettre avec les CTI et RTI",
      steps: [
        { name: "Additionner les taxes perçues", text: "Faites le total de la TPS et de la TVQ facturées à vos clients pendant la période." },
        { name: "Additionner les taxes payées", text: "Faites le total de la TPS (CTI) et de la TVQ (RTI) payées sur vos dépenses d'entreprise, à 50 % pour les repas et la représentation." },
        { name: "Soustraire", text: "TPS perçue − CTI = TPS à remettre; TVQ perçue − RTI = TVQ à remettre. Un résultat négatif donne droit à un remboursement." }
      ]
    },
    sections: `    <h2>Qui peut récupérer les taxes?</h2>
    <p>Seules les entreprises <strong>inscrites</strong> à la TPS et à la TVQ peuvent réclamer des CTI et des RTI. Un petit fournisseur non inscrit (moins de 30&nbsp;000&nbsp;$ de ventes taxables sur quatre trimestres) ne facture pas les taxes et ne peut pas non plus récupérer celles qu'il paie. L'inscription volontaire est permise, ce qui peut être avantageux si vous avez beaucoup de dépenses (voir le <a href="/seuil-inscription-tps-tvq-quebec/">seuil d'inscription TPS TVQ</a>).</p>
    <p>Les taxes doivent avoir été payées sur des biens ou services utilisés pour des <strong>activités commerciales taxables</strong>. Une entreprise qui vend des fournitures exonérées (par exemple des services financiers ou de santé) ne récupère pas les taxes sur ces activités (voir <a href="/taxable-detaxe-exonere-quebec/">taxable, détaxé ou exonéré</a>).</p>
    <h2>Exemple : un consultant sur une année</h2>
    <table class="data-table">
      <thead><tr><th>Élément</th><th>Montant</th><th>TPS</th><th>TVQ</th></tr></thead>
      <tbody>
        <tr><td>Honoraires facturés</td><td>60&nbsp;000,00&nbsp;$</td><td>3&nbsp;000,00&nbsp;$</td><td>5&nbsp;985,00&nbsp;$</td></tr>
        <tr><td>Ordinateur et logiciels</td><td>3&nbsp;000,00&nbsp;$</td><td>−150,00&nbsp;$</td><td>−299,25&nbsp;$</td></tr>
        <tr><td>Cellulaire et Internet (part affaires)</td><td>1&nbsp;200,00&nbsp;$</td><td>−60,00&nbsp;$</td><td>−119,70&nbsp;$</td></tr>
        <tr><td>Fournitures et abonnements</td><td>1&nbsp;800,00&nbsp;$</td><td>−90,00&nbsp;$</td><td>−179,55&nbsp;$</td></tr>
        <tr><td>Repas d'affaires (50&nbsp;%)</td><td>1&nbsp;000,00&nbsp;$</td><td>−25,00&nbsp;$</td><td>−49,88&nbsp;$</td></tr>
        <tr><td><strong>À remettre</strong></td><td></td><td><strong>2&nbsp;675,00&nbsp;$</strong></td><td><strong>5&nbsp;336,62&nbsp;$</strong></td></tr>
      </tbody>
    </table>
    <p>Les 7&nbsp;000&nbsp;$ de dépenses taxables font récupérer 325,00&nbsp;$ de TPS et 648,38&nbsp;$ de TVQ, soit 973,38&nbsp;$ de moins à remettre. Comparez avec la <a href="/methode-rapide-tps-tvq/">méthode rapide</a>&nbsp;: quand les dépenses sont faibles, elle est souvent plus avantageuse.</p>
    <h2>Les règles à connaître</h2>
    <ul>
      <li><strong>Repas et représentation&nbsp;:</strong> seulement 50&nbsp;% de la TPS et de la TVQ payées sont récupérables, comme pour la déduction d'impôt.</li>
      <li><strong>Usage mixte&nbsp;:</strong> pour un téléphone, un véhicule ou un bureau à domicile, ne réclamez que la part utilisée pour l'entreprise.</li>
      <li><strong>Pièces justificatives&nbsp;:</strong> conservez les factures. Pour les achats plus importants, elles doivent indiquer le nom du fournisseur et ses numéros d'inscription à la TPS et à la TVQ.</li>
      <li><strong>Achats sans taxes&nbsp;:</strong> rien à récupérer sur un achat détaxé ou exonéré, ni sur un achat d'un fournisseur non inscrit (par exemple une <a href="/taxe-vehicule-occasion-quebec/">voiture achetée d'un particulier</a>).</li>
      <li><strong>Délais&nbsp;:</strong> les CTI et RTI peuvent généralement être réclamés dans une déclaration ultérieure, jusqu'à quatre ans après la période de l'achat.</li>
      <li><strong>Grandes entreprises&nbsp;:</strong> au Québec, les entreprises dont les ventes dépassent 10&nbsp;millions&nbsp;$ ont des restrictions de RTI sur certaines dépenses (énergie, télécommunications, véhicules routiers). Les PME et travailleurs autonomes n'y sont pas soumis.</li>
    </ul>
    <h2>Trouver la TPS et la TVQ d'un reçu</h2>
    <p>Si un reçu n'affiche qu'un total taxes incluses, la TPS représente 4,349&nbsp;% du total et la TVQ 8,676&nbsp;%. Le <a href="/calcul-taxe-inverse-quebec/">calcul taxes inversé</a> sépare les deux, et les pages <a href="/calcul-tps-quebec/">calcul de la TPS</a> et <a href="/calcul-tvq-quebec/">calcul de la TVQ</a> détaillent chaque taxe. Pour facturer correctement vos clients, voyez <a href="/calcul-taxes-facture-quebec/">les taxes sur une facture</a> et le guide <a href="/tps-tvq-travailleur-autonome/">TPS TVQ pour travailleur autonome</a>.</p>
    <p>Information générale&nbsp;; au Québec, Revenu Québec administre la TPS et la TVQ pour la plupart des entreprises.</p>`,
    faqs: [
      { q: "Qu'est-ce qu'un CTI et un RTI?", a: "Le crédit de taxe sur les intrants (CTI) permet de récupérer la TPS payée sur les achats d'entreprise; le remboursement de taxe sur les intrants (RTI) fait de même pour la TVQ." },
      { q: "Peut-on récupérer les taxes sans être inscrit?", a: "Non. Seules les entreprises inscrites à la TPS et à la TVQ peuvent réclamer des CTI et des RTI." },
      { q: "Les repas d'affaires donnent-ils droit aux CTI et RTI?", a: "Oui, mais seulement à 50 % de la TPS et de la TVQ payées." },
      { q: "Que se passe-t-il si mes CTI dépassent la TPS perçue?", a: "La taxe nette est négative : Revenu Québec vous rembourse la différence, après traitement de la déclaration." },
      { q: "Peut-on réclamer des CTI avec la méthode rapide?", a: "Seulement sur les biens immobilisés (ordinateur, véhicule, mobilier) et les immeubles. Les taxes sur les dépenses courantes ne sont pas réclamées." }
    ]
  },

  /* EN guide — "what is the tax in quebec" cluster (what is / how much is / what's the tax in quebec,
   * what is the sales tax in quebec, how much tax in quebec … ~2,500 searches/mo, KD 31–56).
   * Pair of the FR post /taxe-quebec-2026/. */
  {
    url: "/what-is-the-tax-in-quebec/",
    lang: "en",
    pair: ["/taxe-quebec-2026/", "/what-is-the-tax-in-quebec/"],
    short: "What is the tax in Quebec?",
    title: "What Is the Tax in Quebec? 14.975% (GST 5% + QST 9.975%) | 2026 Guide",
    desc: "The tax in Quebec is 14.975%: 5% GST plus 9.975% QST, so $100 costs $114.98. What's taxed and what isn't, tipping, tourist refunds, income tax and how Quebec compares.",
    h1: "What is the tax in Quebec?",
    intro: "Sales tax, what it applies to, and the other taxes you'll run into in Quebec in 2026.",
    datePublished: "2026-11-17",
    answer:
      "<p>The sales tax in Quebec is <strong>14.975%</strong>: the <strong>5% GST</strong> (federal) plus the <strong>9.975% QST</strong> (Quebec Sales Tax). Both are calculated on the price before tax, so a $100 item costs <strong>$114.98</strong>. Multiply a price by <strong>1.14975</strong> to get the total; divide a total by 1.14975 to remove the tax. Try any amount in the <a href=\"/quebec-tax-calculator/\">Quebec sales tax calculator</a>.</p>",
    facts: [
      { k: "GST (federal)", v: "5%" },
      { k: "QST (Quebec)", v: "9.975%" },
      { k: "Total sales tax", v: "14.975%" },
      { k: "$100 before tax", v: "$114.98" },
      { k: "Add tax", v: "× 1.14975" },
      { k: "Remove tax", v: "÷ 1.14975" }
    ],
    cta: postCta("/quebec-tax-calculator/", "Open the Quebec tax calculator", "Want the exact amount? The calculator adds or removes GST and QST instantly."),
    howto: {
      name: "Calculate the sales tax in Quebec",
      steps: [
        { name: "Calculate the GST", text: "Multiply the price before tax by 0.05 (5%)." },
        { name: "Calculate the QST", text: "Multiply the same price before tax by 0.09975 (9.975%)." },
        { name: "Add them up", text: "Add the price before tax, the GST and the QST to get the total. Shortcut: price × 1.14975." }
      ]
    },
    sections: `    <h2>The two sales taxes in Quebec</h2>
    <p>Quebec charges two separate sales taxes on most goods and services. The <strong>GST</strong> (Goods and Services Tax) is the 5% federal tax charged across Canada. The <strong>QST</strong> (Quebec Sales Tax, <em>TVQ</em> in French) is the 9.975% provincial tax collected by Revenu Québec. On a receipt they appear as two lines, often labelled TPS and TVQ.</p>
    <p>Both taxes are calculated on the price before tax: the QST is <strong>not</strong> charged on the GST. That's why the combined rate is simply 5% + 9.975% = 14.975%. Quebec does not use HST (<a href="/quebec-hst-pst/">why Quebec has no HST or PST</a>).</p>
    <h2>How much is tax on common amounts in Quebec?</h2>
${addTable("en", [1, 5, 10, 20, 50, 100, 250, 500, 1000])}
    <p>Each tax is rounded to the cent, so $100 gives $5.00 GST and $9.98 QST. If a price already includes tax, about 13% of it is tax (14.975 ÷ 114.975): use the <a href="/reverse-tax-calculator-quebec/">reverse tax calculator</a> to find the price before tax.</p>
    <h2>What isn't taxed in Quebec?</h2>
    <p>Some items are <strong>zero-rated</strong> (taxable at 0%) or <strong>exempt</strong>, so no GST or QST is added. The most common:</p>
    <ul>
      <li>Basic groceries: fresh fruit and vegetables, meat, milk, bread, eggs (but not snacks, soft drinks, candy or restaurant meals)</li>
      <li>Prescription drugs and many medical devices</li>
      <li>Residential rent and most child care</li>
      <li>Most health care and educational services</li>
      <li>The sale of a used (resale) home</li>
    </ul>
    <h2>Are prices in Quebec shown with tax included?</h2>
    <p>Usually not. Store shelves, menus and online prices are almost always shown <strong>before tax</strong>, and the 14.975% is added at the checkout (see <a href="/plus-tax-quebec/">what "plus tax" means</a>). Two common exceptions: gasoline prices at the pump and SAQ (liquor store) prices already include tax.</p>
    <h2>Do you tip on the amount before or after tax?</h2>
    <p>In Quebec restaurants, tips of 15% to 20% are customary. Many people tip on the amount before tax. A handy shortcut: the two tax lines on your bill add up to almost exactly 15%, so tipping the same amount as the taxes is a 15% tip.</p>
    <h2>Can tourists get the tax back?</h2>
    <p>No. Canada ended its GST visitor rebate program in 2007, and Quebec does not refund the QST to visitors. Tourists pay the same 14.975% as residents on purchases in Quebec, including in <a href="/montreal-sales-tax/">Montreal</a>. (Businesses registered for GST/QST can claim input tax credits, which is a different system.)</p>
    <h2>How Quebec sales tax compares with other provinces</h2>
${provinceTable("en")}
    <p>Quebec's 14.975% is one of the highest in Canada, just under the 15% HST in New Brunswick, Newfoundland and Labrador and Prince Edward Island, and about 2 points above Ontario's 13% HST. See the <a href="/canada-sales-tax-calculator/">Canada sales tax calculator</a> to compare any amount.</p>
    <h2>Other taxes in Quebec</h2>
    <ul>
      <li><strong>Income tax:</strong> Quebec has its own income tax, from 14% to 25.75% in 2026, on top of federal tax (reduced by 16.5% for Quebec residents). See the <a href="/quebec-tax-brackets/">2026 Quebec tax brackets</a> or the <a href="/quebec-income-tax-calculator/">income tax calculator</a>.</li>
      <li><strong>Payroll deductions:</strong> QPP, EI and QPIP also come off each paycheque. The <a href="/quebec-paycheck-calculator/">Quebec paycheck calculator</a> shows your take-home pay.</li>
      <li><strong>Welcome tax:</strong> buyers of a home pay transfer duties to the municipality, from 0.5% to 1.5% and more in Montreal. See the <a href="/quebec-welcome-tax-calculator/">welcome tax calculator</a>.</li>
      <li><strong>Specific taxes:</strong> fuel, alcohol and tobacco carry extra taxes that are built into the price, and hotels add a lodging tax.</li>
    </ul>
    <p>Rates unchanged since 2013 (QST 9.975%) and 2008 (GST 5%). Sources: Revenu Québec and the Canada Revenue Agency.</p>`,
    faqs: [
      { q: "What is the tax in Quebec?", a: "14.975% in total: the 5% federal GST plus the 9.975% Quebec Sales Tax (QST), both calculated on the price before tax." },
      { q: "How much is tax on $100 in Quebec?", a: "$14.98: $5.00 of GST and $9.98 of QST, for a total of $114.98." },
      { q: "What is the QST?", a: "The Quebec Sales Tax (TVQ in French), a 9.975% provincial sales tax collected by Revenu Québec on most goods and services, in addition to the 5% GST." },
      { q: "Does Quebec have HST?", a: "No. Quebec charges the GST and the QST separately. HST is used in Ontario and the Atlantic provinces." },
      { q: "Is Quebec sales tax the highest in Canada?", a: "Almost. At 14.975%, Quebec is just below the 15% HST of New Brunswick, Newfoundland and Labrador and Prince Edward Island, and above Ontario (13%), BC and Manitoba (12%), Saskatchewan (11%) and Alberta (5%)." },
      { q: "Do tourists get sales tax back in Quebec?", a: "No. The federal visitor rebate program ended in 2007 and Quebec does not refund the QST to visitors." },
      { q: "Is tax included in prices in Quebec?", a: "Usually not: most prices are shown before tax and the 14.975% is added at checkout. Gas at the pump and SAQ prices include tax." }
    ]
  },

  /* EN — "montreal sales tax" cluster (taxes in montreal canada, tax in montreal, montreal tax rate,
   * sales tax montreal canada … ~4,300 searches/mo, wowa.ca export 2026-11-29). No FR pair. */
  {
    url: "/montreal-sales-tax/",
    lang: "en",
    short: "Montreal sales tax",
    title: "Montreal Sales Tax 2026: 14.975% (GST 5% + QST 9.975%) + Hotel Tax",
    desc: "Sales tax in Montreal is 14.975%: 5% GST plus 9.975% QST, the same as the rest of Quebec. $100 = $114.98. No city sales tax; hotels add 3.5% lodging tax.",
    h1: "What is the sales tax in Montreal?",
    intro: "The tax rate in Montreal, what it applies to, and the extra tax on hotels.",
    datePublished: "2026-11-30",
    answer:
      "<p>The sales tax in Montreal is <strong>14.975%</strong>: the <strong>5% GST</strong> (federal) plus the <strong>9.975% QST</strong> (Quebec). Montreal has <strong>no city sales tax</strong>, so the rate is the same as everywhere else in Quebec: a $100 purchase costs <strong>$114.98</strong>. Hotels and short-term rentals also charge a <strong>3.5% lodging tax</strong>. For any price, use the <a href=\"/quebec-tax-calculator/\">Quebec sales tax calculator</a>.</p>",
    facts: [
      { k: "GST", v: "5%" },
      { k: "QST", v: "9.975%" },
      { k: "Montreal total", v: "14.975%" },
      { k: "City sales tax", v: "None" },
      { k: "Hotel lodging tax", v: "3.5%" },
      { k: "$100 before tax", v: "$114.98" }
    ],
    cta: postCta("/quebec-tax-calculator/", "Calculate Montreal sales tax", "Enter a price to see the GST, the QST and the total you'll pay in Montreal."),
    sections: `    <h2>Montreal sales tax rate in 2026</h2>
    <p>Montreal charges the two Quebec sales taxes and nothing more: the <strong>GST</strong> of 5% and the <strong>QST</strong> (<em>TVQ</em> in French) of 9.975%. Both are calculated on the price before tax, which gives a combined rate of 14.975%. Canadian cities don't add their own sales tax, so Montreal, Quebec City, Laval and Gatineau all use the same rate.</p>
    <h2>How much is tax on common amounts in Montreal?</h2>
${addTable("en", [5, 10, 20, 50, 100, 200, 500, 1000])}
    <p>Shortcut: multiply a price by <strong>1.14975</strong> for the total, or divide a receipt total by 1.14975 to find the price before tax (see the <a href="/reverse-tax-calculator-quebec/">reverse tax calculator</a>).</p>
    <h2>Hotel tax in Montreal</h2>
    <p>Hotels, B&amp;Bs and short-term rentals such as Airbnb add a <strong>3.5% lodging tax</strong> per night. GST and QST are then charged on the room price plus the lodging tax: a $100 room costs <strong>$119.00</strong> per night ($100 + $3.50 lodging tax, then 14.975%).</p>
    <h2>Is tax included in prices in Montreal?</h2>
    <p>Usually not. Shops, restaurants and websites show prices <strong>before tax</strong> and add the 14.975% at checkout, so a price marked "$39.99 plus tax" costs $45.98 (see <a href="/plus-tax-quebec/">what "plus tax" means</a>). Gasoline at the pump and SAQ liquor store prices already include tax.</p>
    <h2>Tipping in Montreal</h2>
    <p>At restaurants and bars, a tip of 15% to 20% is expected. The GST and QST lines on the bill add up to almost exactly 15%, so tipping the same amount as the taxes is an easy 15% tip.</p>
    <h2>Can visitors get Montreal sales tax back?</h2>
    <p>No. The federal visitor rebate ended in 2007 and Quebec does not refund the QST to tourists. Visitors pay the same 14.975% as residents.</p>
    <h2>Other taxes you may see in Montreal</h2>
    <ul>
      <li><strong>Welcome tax:</strong> home buyers pay transfer duties, with higher brackets in Montreal than elsewhere in Quebec. See the <a href="/quebec-welcome-tax-calculator/">welcome tax calculator</a>.</li>
      <li><strong>Income tax:</strong> Montreal residents pay Quebec and federal income tax; there is no city income tax. See the <a href="/quebec-income-tax-calculator/">Quebec income tax calculator</a>.</li>
    </ul>
    <p>Sources: Revenu Québec and the Canada Revenue Agency. Rates unchanged since 2013 (QST) and 2008 (GST).</p>`,
    faqs: [
      { q: "What is the sales tax in Montreal?", a: "14.975%: 5% GST plus 9.975% QST. Montreal has no city sales tax, so the rate is the same as the rest of Quebec." },
      { q: "How much is tax on $100 in Montreal?", a: "$14.98 ($5.00 GST and $9.98 QST), for a total of $114.98." },
      { q: "Does Montreal have HST?", a: "No. Montreal, like all of Quebec, charges the GST and the QST separately instead of a single HST." },
      { q: "What is the hotel tax in Montreal?", a: "A 3.5% lodging tax per night, plus GST and QST on the room price and lodging tax. A $100 room costs $119.00 per night." },
      { q: "Is tax included in Montreal prices?", a: "Usually not. Most prices are shown before tax and 14.975% is added at checkout. Gas and SAQ prices include tax." }
    ]
  },

  /* EN — "quebec hst" / "quebec harmonized tax" / "quebec pst" cluster (~4,300 searches/mo combined,
   * wowa.ca export 2026-11-29). Answers "does Quebec have HST or PST?". No FR pair. */
  {
    url: "/quebec-hst-pst/",
    lang: "en",
    short: "Quebec HST and PST",
    title: "Does Quebec Have HST or PST? No: GST 5% + QST 9.975% (2026)",
    desc: "Quebec has no HST and no PST. It charges the 5% GST plus the 9.975% QST, its own provincial sales tax, for 14.975%. Why it isn't HST, and how it compares.",
    h1: "Does Quebec have HST or PST?",
    intro: "Why Quebec uses GST + QST instead, and what that means on a receipt.",
    datePublished: "2026-11-30",
    answer:
      "<p><strong>No.</strong> Quebec has <strong>no HST</strong> and no tax called PST. It charges the <strong>5% GST</strong> (federal) plus the <strong>9.975% QST</strong> (Quebec Sales Tax), which is Quebec's own provincial sales tax. Together they make <strong>14.975%</strong>: a $100 purchase costs $114.98. The QST is harmonized with the GST (same rules, same base), but the two are still charged as separate taxes. Work out both with the <a href=\"/quebec-tax-calculator/\">Quebec sales tax calculator</a>.</p>",
    facts: [
      { k: "HST in Quebec", v: "No" },
      { k: "PST in Quebec", v: "QST 9.975%" },
      { k: "GST", v: "5%" },
      { k: "Total", v: "14.975%" },
      { k: "Collected by", v: "Revenu Québec" }
    ],
    cta: postCta("/quebec-tax-calculator/", "Calculate GST + QST", "Enter a price to see the GST, the QST and the total with tax in Quebec."),
    sections: `    <h2>Why Quebec doesn't have HST</h2>
    <p>The HST (Harmonized Sales Tax) is a single tax that combines the federal GST and a provincial portion, collected by the Canada Revenue Agency. Ontario and the four Atlantic provinces use it. Quebec chose to keep its own tax, the <strong>QST</strong>, administered by Revenu Québec. Since 2013 the QST follows the same rules as the GST and is no longer charged on the GST, which is why it is often called "harmonized"; it is still a separate tax with its own line on receipts.</p>
    <h2>Is the QST Quebec's PST?</h2>
    <p>Yes, in practice. In provinces like BC, Saskatchewan and Manitoba the provincial tax is called PST. In Quebec the equivalent is the QST (<em>TVQ</em> in French), at 9.975%. If a form or an app asks for Quebec's "PST rate", use 9.975%.</p>
    <h2>GST + QST on common amounts</h2>
${addTable("en", [10, 20, 50, 100, 500, 1000])}
    <h2>Quebec vs HST and PST provinces</h2>
${provinceTable("en")}
    <p>At 14.975%, Quebec is just below the 15% HST of the Atlantic provinces and above Ontario's 13% HST. For other provinces, use the <a href="/hst-calculator/">HST calculator</a> or the <a href="/gst-pst-calculator/">GST PST calculator</a>.</p>
    <h2>What this means on a receipt and an invoice</h2>
    <p>A Quebec receipt shows two tax lines, GST (TPS) and QST (TVQ), instead of one HST line. Businesses registered in Quebec show both registration numbers and claim them back separately: input tax credits for the GST and input tax refunds for the QST.</p>`,
    faqs: [
      { q: "Does Quebec have HST?", a: "No. Quebec charges the 5% GST and the 9.975% QST separately. HST is used in Ontario, New Brunswick, Nova Scotia, Prince Edward Island and Newfoundland and Labrador." },
      { q: "What is the PST in Quebec?", a: "Quebec's provincial sales tax is the QST, at 9.975%. Combined with the 5% GST, the total is 14.975%." },
      { q: "What is the harmonized sales tax rate in Quebec?", a: "Quebec has no HST. Its combined GST + QST rate is 14.975%, close to the 15% HST of the Atlantic provinces." },
      { q: "Is QST charged on GST?", a: "No. Since 2013 both taxes are calculated on the price before tax." }
    ]
  },

  /* EN — "plus tax" cluster ("plus tax", "plus taxes", "39.99 plus tax", "29.99 plus tax" … ~4,200 searches/mo,
   * wowa.ca export 2026-11-29). Pair of the FR post /taxes-incluses-vs-taxes-en-sus/. */
  {
    url: "/plus-tax-quebec/",
    lang: "en",
    pair: ["/taxes-incluses-vs-taxes-en-sus/", "/plus-tax-quebec/"],
    short: "Plus tax in Quebec",
    title: "Plus Tax Meaning: $39.99 Plus Tax in Quebec = ? (Price Table 2026)",
    desc: "\"Plus tax\" means the 14.975% GST + QST is added at checkout. See the real price of $9.99, $29.99, $39.99, $49.99 and more plus tax in Quebec.",
    h1: "What does \"plus tax\" mean in Quebec?",
    intro: "The real price of common \"plus tax\" prices, and how to work it out.",
    datePublished: "2026-11-30",
    answer:
      "<p><strong>\"Plus tax\"</strong> means the price shown does not include sales tax: it is added when you pay. In Quebec that's <strong>14.975%</strong> (5% GST + 9.975% QST), so multiply the price by <strong>1.14975</strong>. Example: <strong>$39.99 plus tax = $45.98</strong>. Any other price: <a href=\"/quebec-tax-calculator/\">Quebec sales tax calculator</a>.</p>",
    facts: [
      { k: "Plus tax", v: "Tax not included" },
      { k: "Quebec tax", v: "14.975%" },
      { k: "Real price", v: "price × 1.14975" },
      { k: "$39.99 plus tax", v: "$45.98" },
      { k: "$100 plus tax", v: "$114.98" }
    ],
    cta: postCta("/quebec-tax-calculator/", "Calculate any price plus tax", "Enter the price shown to see the GST, the QST and what you'll actually pay."),
    sections: `    <h2>Common prices plus tax in Quebec</h2>
${addTable("en", [9.99, 19.99, 24.99, 29.99, 35, 39.99, 40, 45, 49.99, 50, 59.99, 99.99, 100])}
    <p>GST and QST are each rounded to the cent, as on a receipt.</p>
    <h2>How to calculate a price plus tax</h2>
    <p>Multiply the price by <strong>1.14975</strong>. For $29.99: $29.99 × 1.14975 = <strong>$34.48</strong> ($1.50 GST + $2.99 QST). To estimate in your head, add 15%: it is only 2.5 cents off per $100.</p>
    <h2>"Plus tax" vs "tax included"</h2>
    <p>A <strong>tax-included</strong> price is already the final amount. To find the price before tax, divide by 1.14975 instead: $45.98 tax included = $39.99 before tax. Use the <a href="/reverse-tax-calculator-quebec/">reverse tax calculator</a> for that. In French, "plus tax" is written <em>taxes en sus</em> or <em>+ tx</em>; see <a href="/taxes-incluses-vs-taxes-en-sus/" hreflang="fr-CA" lang="fr">taxes en sus</a>.</p>
    <h2>Plus tax in other provinces</h2>
    <p>The tax added depends on the province where you buy (or where an order is delivered): 13% in Ontario, 15% in the Atlantic provinces, 12% in BC and Manitoba, 11% in Saskatchewan and 5% in Alberta and the territories. Compare any price with the <a href="/canada-sales-tax-calculator/">Canada sales tax calculator</a>. Shopping in Montreal? See <a href="/montreal-sales-tax/">Montreal sales tax</a>.</p>`,
    faqs: [
      { q: "What does plus tax mean?", a: "The price shown doesn't include sales tax. It is added at checkout: 14.975% in Quebec (5% GST + 9.975% QST)." },
      { q: "How much is $39.99 plus tax in Quebec?", a: "$45.98: $39.99 + $2.00 GST + $3.99 QST." },
      { q: "How much is $29.99 plus tax in Quebec?", a: "$34.48: $29.99 + $1.50 GST + $2.99 QST." },
      { q: "How do I calculate plus tax?", a: "Multiply the price by 1 plus the tax rate. In Quebec, price × 1.14975." }
    ]
  },
];

/* turn raw posts into renderable page objects */
const MONTHS = {
  fr: ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"],
  en: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
};
function monthName(iso, lang) { return MONTHS[lang === "en" ? "en" : "fr"][Number(iso.split("-")[1]) - 1]; }
const posts = POSTS_RAW.map((p) => {
  if (TOUCHED_DEC2.has(p.url)) p = { ...p, dateModified: DEC2 };
  const lang = p.lang || "fr";
  // EN guides sit outside the (French) blog index: Home › guide
  const crumbs = lang === "en"
    ? [{ name: "Home", href: "/quebec-tax-calculator/" }, { name: p.short, href: p.url }]
    : [{ name: "Accueil", href: "/" }, { name: "Blogue", href: BLOG }, { name: p.short, href: p.url }];
  const mod = p.dateModified || BUILD_DATE;
  const meta = lang === "en" ? `Updated ${monthName(mod, "en")} ${UPDATED_YEAR}` : `Mis à jour en ${monthName(mod, "fr")} ${UPDATED_YEAR}`;
  const body =
    `  <p class="post-meta">${meta}</p>\n` +
    `  ${answerBox(lang, p.answer)}\n` +
    `  ${keyFacts(lang, p.facts)}\n` +
    `  ${p.cta}\n` +
    `  <article class="prose">\n${p.sections}\n  </article>`;
  return {
    url: p.url,
    out: p.url.replace(/^\//, "").replace(/\/$/, "") + "/index.html",
    lang,
    pair: p.pair,
    showCalc: false,
    title: p.title,
    desc: p.desc,
    h1: p.h1,
    intro: p.intro,
    crumbs,
    faqs: p.faqs,
    body,
    modified: p.dateModified,
    schemaHtml: postSchema({ ...p, crumbs, lang })
  };
});

/* blog index */
const blogIndex = {
  url: BLOG,
  out: "blog/index.html",
  lang: "fr",
  showCalc: false,
  hideLinks: false,
  title: "Blogue — Calcul Taxes Québec | TPS, TVQ et taxe inverse",
  desc: "Guides simples et directs sur les taxes au Québec : calcul de la TPS et de la TVQ, taxe inverse, prix avant taxes et taux en vigueur.",
  h1: "Blogue",
  intro: "Des guides courts et précis sur la TPS, la TVQ et le calcul des taxes au Québec.",
  crumbs: [{ name: "Accueil", href: "/" }, { name: "Blogue", href: BLOG }],
  faqs: null,
  body:
    `  <div class="post-list">\n` +
    POSTS_RAW.filter((p) => !p.lang || p.lang === "fr").map((p) => `    <a href="${p.url}"><h2>${p.short}</h2><p>${p.desc}</p></a>`).join("\n") +
    `\n  </div>`,
  schemaHtml: jsonLd({
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "WebSite", "@id": SITE + "/#website", url: SITE + "/", name: "Calcul Taxes Québec", inLanguage: "fr-CA", publisher: { "@id": SITE + "/#org" } },
      { "@type": "Organization", "@id": SITE + "/#org", name: "Calcul Taxes Québec", url: SITE + "/", logo: { "@type": "ImageObject", url: SITE + "/icons/icon-512.png" } },
      {
        "@type": "Blog",
        "@id": SITE + BLOG + "#blog",
        url: SITE + BLOG,
        name: "Blogue — Calcul Taxes Québec",
        inLanguage: "fr-CA",
        blogPost: POSTS_RAW.filter((p) => !p.lang || p.lang === "fr").map((p) => ({ "@type": "BlogPosting", headline: stripTags(p.h1), url: SITE + p.url, datePublished: p.datePublished, dateModified: BUILD_DATE }))
      },
      {
        "@type": "BreadcrumbList",
        "@id": SITE + BLOG + "#breadcrumb",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Accueil", item: SITE + "/" },
          { "@type": "ListItem", position: 2, name: "Blogue", item: SITE + BLOG }
        ]
      }
    ]
  })
};

/* all blog routes get rendered through the standard layout */
const blogPages = [blogIndex, ...posts];

/* --------------------------------- write ---------------------------------- */

const root = __dirname;
for (const p of pages) if (TOUCHED_DEC2.has(p.url)) p.modified = DEC2;
[...pages, ...blogPages].forEach((p) => {
  const html = layout(p);
  const outPath = path.join(root, p.out);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, html);
  console.log("wrote", p.out);
});

/* sitemap.xml */
const sitemap =
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n` +
  [...pages, ...blogPages]
    .map((p) => {
      let alt = "";
      if (p.pair) {
        alt =
          `\n    <xhtml:link rel="alternate" hreflang="fr-CA" href="${SITE}${p.pair[0]}"/>` +
          `\n    <xhtml:link rel="alternate" hreflang="en-CA" href="${SITE}${p.pair[1]}"/>` +
          `\n    <xhtml:link rel="alternate" hreflang="x-default" href="${SITE}${p.pair[0]}"/>`;
      } else if (p.url === "/" || p.url === "/quebec-tax-calculator/") {
        alt =
          `\n    <xhtml:link rel="alternate" hreflang="fr-CA" href="${SITE}/"/>` +
          `\n    <xhtml:link rel="alternate" hreflang="en-CA" href="${SITE}/quebec-tax-calculator/"/>` +
          `\n    <xhtml:link rel="alternate" hreflang="x-default" href="${SITE}/"/>`;
      }
      const priority = p.url === "/" ? "1.0" : p.url.startsWith(BLOG) ? "0.6" : "0.8";
      return `  <url>\n    <loc>${SITE}${p.url}</loc>\n    <lastmod>${p.modified || BUILD_DATE}</lastmod>\n    <changefreq>monthly</changefreq>\n    <priority>${priority}</priority>${alt}\n  </url>`;
    })
    .join("\n") +
  `\n</urlset>\n`;
fs.writeFileSync(path.join(root, "sitemap.xml"), sitemap);
console.log("wrote sitemap.xml");

/* llms.txt — concise, quotable summary for AI answer engines (GEO/AEO) */
const llms = `# Calcul Taxes Québec

> Calculatrice gratuite de TPS et TVQ pour le Québec. Ajoute ou retire les taxes
> instantanément, avec calcul de taxe inverse. Aucun compte requis.

## Faits sur les taxes au Québec (${UPDATED_YEAR})
- TPS (taxe fédérale, Canada): 5 %
- TVQ (taxe provinciale, Québec): 9,975 %
- Taux combiné: 14,975 %
- La TVQ se calcule sur le prix avant taxes, pas sur la TPS.
- Ajouter les taxes: total = montant avant taxes × 1,14975
- Retirer les taxes (inverse): montant avant taxes = total ÷ 1,14975
- Exemple: 100,00 $ avant taxes → TPS 5,00 $ + TVQ 9,98 $ = 114,98 $ total.
- Taux inchangés depuis 2013 (TVQ 9,975 %) et 2008 (TPS 5 %).

## Salaire net (paie, ${UPDATED_YEAR})
- Salaire net = salaire brut − impôt fédéral − impôt du Québec − RRQ − assurance-emploi − RQAP.
- RRQ: 6,3 % entre 3 500 $ et 74 600 $, puis 4 % jusqu'à 85 000 $.
- Assurance-emploi (Québec): 1,30 % jusqu'à 68 900 $.
- RQAP: 0,430 % jusqu'à 103 000 $.
- Exemple: 60 000 $ brut ≈ 45 857 $ net/an (~3 821 $/mois), soit ~23,6 % de retenues.

## Taxes de vente au Canada (${UPDATED_YEAR})
${PROV.map((p) => `- ${p.fr}: ${stripTags(provParts(p, "fr"))} = ${stripTags(pct(p.rate, "fr", 3))}`).join("\n")}

## Impôt sur le revenu (${UPDATED_YEAR})
- Tranches du Québec: 14 % jusqu'à ${QC_BR[0][0]} $, 19 % jusqu'à ${QC_BR[1][0]} $, 24 % jusqu'à ${QC_BR[2][0]} $, 25,75 % au-delà.
- Tranches fédérales: ${FED_BR.map(([c, r]) => `${String(Math.round(r * 1000) / 10).replace(".", ",")} %${c === Infinity ? " au-delà" : " jusqu'à " + c + " $"}`).join(", ")}.
- Abattement du Québec: 16,5 % de l'impôt fédéral de base.
- Taux marginal combiné: de ${stripTags(pct(combinedBands()[0].total, "fr"))} à ${stripTags(pct(TOP_COMBINED, "fr"))}.
- Exemple: 60 000 $ de salaire ≈ ${Math.round(S60.tax)} $ d'impôt (fédéral ${Math.round(S60.fed)} $ + Québec ${Math.round(S60.qc)} $), paie nette ≈ ${Math.round(P60.net / 26)} $ aux 2 semaines.

## Calculatrices
- Calcul taxes Québec (accueil): ${SITE}/
- Calcul taxe inverse (retirer): ${SITE}/calcul-taxe-inverse-quebec/
- Calcul salaire net Québec (brut → net): ${SITE}/calcul-salaire-net-quebec/
- Calcul paie net Québec (par paie / taux horaire): ${SITE}/calcul-paie-net-quebec/
- Calcul impôt Québec: ${SITE}/calcul-impot-quebec/
- Tranches d'imposition Québec 2026: ${SITE}/tranches-imposition-quebec/
- Taux TPS TVQ Québec: ${SITE}/taux-tps-tvq-quebec/
- Quebec Tax Calculator (English): ${SITE}/quebec-tax-calculator/
- Quebec Paycheck Calculator (English): ${SITE}/quebec-paycheck-calculator/
- Quebec Tax Brackets 2026 (English): ${SITE}/quebec-tax-brackets/
- Quebec Tax Rate (English): ${SITE}/quebec-tax-rate/
- Calcul taxes Canada (toutes les provinces): ${SITE}/calcul-taxes-canada/
- Canada Sales Tax Calculator (English): ${SITE}/canada-sales-tax-calculator/
- Calcul taxes Ontario (TVH 13 %): ${SITE}/calcul-taxes-ontario/
- Calcul taxes Nouveau-Brunswick (TVH 15 %): ${SITE}/calcul-taxes-nouveau-brunswick/
- Calcul taxes Nouvelle-Écosse (TVH 14 %): ${SITE}/calcul-taxes-nouvelle-ecosse/
- Calcul taxes Colombie-Britannique (TPS + TVP 12 %): ${SITE}/calcul-taxes-colombie-britannique/
- Calcul taxes Alberta (TPS 5 %): ${SITE}/calcul-taxes-alberta/
- Calcul TPS (5 %): ${SITE}/calcul-tps-quebec/
- Calcul TVQ (9,975 %): ${SITE}/calcul-tvq-quebec/
- Historique des taux TPS TVQ: ${SITE}/historique-taux-tps-tvq/
- 1,14975 expliqué: ${SITE}/1-14975-taxes-quebec/
- Calcul pourboire Québec (avant taxes): ${SITE}/calcul-pourboire-quebec/
- TPS TVQ Calculator (English): ${SITE}/tps-tvq-calculator/
- Ontario Sales Tax Calculator (English): ${SITE}/ontario-sales-tax-calculator/
- Dates de versement 2026 (RRQ, crédit TPS, ACE, allocation famille, PSV): ${SITE}/dates-versement-2026-quebec/
- Quebec Payment Dates 2026 (English): ${SITE}/quebec-payment-dates-2026/
- Jours fériés 2026 au Québec + indemnité (1/20): ${SITE}/jours-feries-quebec-2026/
- Quebec Statutory Holidays 2026 (English): ${SITE}/quebec-statutory-holidays-2026/
- Salaires au Québec 2026 (brut et net par métier): ${SITE}/salaire-quebec/

## Guides (blogue)
${POSTS_RAW.map((p) => `- ${stripTags(p.h1)}: ${SITE}${p.url}`).join("\n")}

## À propos
Langue principale: français (Québec). Version anglaise disponible.
Montants arrondis au cent près. Information fournie à titre indicatif.
`;
fs.writeFileSync(path.join(root, "llms.txt"), llms);
console.log("wrote llms.txt");

/* robots.txt — explicitly welcomes Bingbot (Bing Webmaster Guidelines) */
const robots = `User-agent: Bingbot
Allow: /

User-agent: *
Allow: /

Sitemap: ${SITE}/sitemap.xml
`;
fs.writeFileSync(path.join(root, "robots.txt"), robots);

/* ads.txt — authorizes Google AdSense to sell ads on this domain */
fs.writeFileSync(
  path.join(root, "ads.txt"),
  `google.com, ${ADSENSE_CLIENT.replace(/^ca-/, "")}, DIRECT, f08c47fec0942fa0\n`
);
console.log("wrote robots.txt");
void INDEXNOW_KEY;

console.log("Build complete.");

/* checks (scripts/checks.js): fail the build if a fix regresses */
process.env.CHECKS_FROM_BUILD = "1";
require("./scripts/checks.js");
if (process.exitCode) console.error("Build checks FAILED");
