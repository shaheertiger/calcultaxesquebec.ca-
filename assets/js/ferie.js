/* Indemnité de jour férié (LNT art. 62): 1/20 of the wages of the 4 complete pay weeks before the week of the
 * holiday, overtime excluded; 1/60 of 12 weeks for employees paid wholly or partly by commission. Vanilla JS. */
(function () {
  "use strict";
  /* Amount typed in French or English: "1 000", "1,000", "1000,50", "1,000.50", "1.000,50", "4 000,25".
   * Spaces are grouping. With both "." and ",", the last one is the decimal mark. With only one kind: used more
   * than once, or once with exactly 3 digits after it, it is grouping ("1,000", "1.000"); otherwise decimal ("49,99"). */
  function parse(str) {
    var m = String(str || "").replace(/[^0-9.,]/g, "");
    if (!m) return 0;
    var last = Math.max(m.lastIndexOf("."), m.lastIndexOf(",")), dec = -1;
    if (last >= 0) {
      var mixed = m.indexOf(".") >= 0 && m.indexOf(",") >= 0;
      var once = m.split(m[last]).length === 2, tail = m.length - last - 1;
      if (mixed || (once && tail !== 3)) dec = last;
    }
    var v = dec < 0 ? parseFloat(m.replace(/[.,]/g, "")) : parseFloat((m.slice(0, dec).replace(/[.,]/g, "") || "0") + "." + (m.slice(dec + 1).replace(/[.,]/g, "") || "0"));
    return isFinite(v) && v > 0 ? v : 0;
  }
  if (typeof module !== "undefined" && module.exports) { module.exports = { parse: parse }; return; }
  var root = document.querySelector("[data-ferie]");
  if (!root) return;
  var en = document.documentElement.getAttribute("data-lang") === "en";
  var fmt = new Intl.NumberFormat(en ? "en-CA" : "fr-CA", { style: "currency", currency: "CAD" });
  function r2(n) { return Math.round((n + Number.EPSILON) * 100) / 100; }
  var input = root.querySelector("[data-ferie-input]"), mode = root.querySelector("[data-ferie-mode]");
  var lbl = root.querySelector("[data-ferie-label]");
  var out = function (k) { return root.querySelector('[data-ferie-out="' + k + '"]'); };
  function compute() {
    var com = mode.value === "commission";
    lbl.textContent = com
      ? (en ? "Wages earned in the 12 complete pay weeks before the holiday week" : "Salaire gagné pendant les 12 semaines complètes de paie avant la semaine du congé")
      : (en ? "Wages earned in the 4 complete pay weeks before the holiday week (no overtime)" : "Salaire gagné pendant les 4 semaines complètes de paie avant la semaine du congé (sans heures supplémentaires)");
    var w = parse(input.value), ind = r2(w / (com ? 60 : 20));
    out("ind").textContent = fmt.format(ind);
    out("rule").textContent = com ? "1/60" : "1/20";
    out("worked").textContent = fmt.format(ind);
  }
  input.addEventListener("input", compute);
  mode.addEventListener("change", compute);
  compute();
})();
