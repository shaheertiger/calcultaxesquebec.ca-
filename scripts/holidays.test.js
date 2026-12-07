#!/usr/bin/env node
/* Holiday pages: (1) assets/js/ferie.js reads French and English amounts ("1,000", "1 000", "1000,50", "1,000.50");
 * (2) the built 2027 holiday tables carry the dates that follow from the CNESST rules
 * (https://www.cnesst.gouv.qc.ca/en/working-conditions/leave/statutory-holidays/statutory-holidays), checked 2026-12-07;
 * (3) both next-holiday boxes search the 2026 AND 2027 tables, so they roll over after Christmas.
 * Run: node scripts/holidays.test.js   (also run by scripts/checks.js; a failure fails the build) */
"use strict";
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const { parse } = require("../assets/js/ferie.js");

const PARSE = [
  ["1,000", 1000], ["1 000", 1000], ["1 000", 1000], ["1000", 1000], ["1000,50", 1000.5], ["1000.50", 1000.5],
  ["1,000.50", 1000.5], ["1.000,50", 1000.5], ["1 000,50", 1000.5], ["4,000", 4000], ["4 000", 4000],
  ["12,345,678", 12345678], ["49,99", 49.99], ["49.99", 49.99], ["1,5", 1.5], ["$ 1,000", 1000], ["", 0], ["abc", 0]
];
// 2027 by the CNESST rules: Jan 1; Good Friday Mar 26 or Easter Monday Mar 29 (row dated by the later day);
// Monday before May 25; Jun 24; Jul 1 (Thursday, no Sunday shift); 1st Monday of Sept; 2nd Monday of Oct; Dec 25.
const HOL2027 = ["2027-01-01", "2027-03-29", "2027-05-24", "2027-06-24", "2027-07-01", "2027-09-06", "2027-10-11", "2027-12-25"];
const PAGES = [["jours-feries-quebec-2026/index.html", "fr"], ["quebec-statutory-holidays-2026/index.html", "en"]];

const results = [];
for (const [input, want] of PARSE) {
  const got = parse(input);
  results.push({ ok: Math.abs(got - want) < 1e-9, line: `parse ${JSON.stringify(input)} -> ${got} (want ${want})` });
}
for (const [file, lang] of PAGES) {
  const h = fs.readFileSync(path.join(ROOT, file), "utf8");
  const t = h.match(new RegExp(`<table[^>]*id="hol-2027-${lang}"[\\s\\S]*?</table>`));
  const dates = t ? [...t[0].matchAll(/data-date="([\d-]+)"/g)].map((m) => m[1]) : [];
  results.push({ ok: dates.join() === HOL2027.join(), line: `${file}: 2027 table = ${dates.join(" ")}` });
  results.push({ ok: h.includes(`data-show="2027-03-26"`), line: `${file}: Good Friday 2027 shown as Mar 26` });
  results.push({ ok: h.includes(`data-next-for="hol-2026-${lang} hol-2027-${lang}"`) && h.includes(`data-next-name-for="hol-2026-${lang} hol-2027-${lang}"`), line: `${file}: next-holiday box searches 2026 + 2027` });
}
module.exports = results;
if (require.main === module) {
  for (const r of results) console.log((r.ok ? "PASS  " : "FAIL  ") + r.line);
  if (results.some((r) => !r.ok)) process.exit(1);
}
