/* Next payment / next holiday: the build writes the answer as of the build date; this refreshes it
 * against today's date. Rows carry data-date="YYYY-MM-DD" (optional data-show = date to display, data-name = label).
 * Boxes carry data-next-for="<table id> [<table id> …]": the next row is searched across all listed tables in order,
 * so the 2026 holiday box rolls over to the 2027 table after Christmas. data-next-name-for gets the row's data-name. */
(function () {
  "use strict";
  function iso(d) { return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
  function nextRow(rows, today) {
    for (var i = 0; i < rows.length; i++) if (rows[i].getAttribute("data-date") >= today) return rows[i];
    return null;
  }
  function run(doc, now) {
    var today = iso(now || new Date());
    var lang = doc.documentElement.getAttribute("data-lang") === "en" ? "en" : "fr";
    var fmt = new Intl.DateTimeFormat(lang === "en" ? "en-CA" : "fr-CA", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
    function label(d) { var p = d.split("-"); return fmt.format(new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]))); }
    function rowsOf(ids) {
      var out = [];
      ids.split(/\s+/).forEach(function (id) {
        var t = id && doc.getElementById(id);
        if (t) out.push.apply(out, Array.prototype.slice.call(t.querySelectorAll("tr[data-date]")));
      });
      return out;
    }
    var tables = doc.querySelectorAll("table[data-dates]");
    for (var t = 0; t < tables.length; t++) {
      var rows = tables[t].querySelectorAll("tr[data-date]"), found = nextRow(rows, today);
      for (var i = 0; i < rows.length; i++) {
        rows[i].classList.remove("next", "past");
        if (rows[i].getAttribute("data-date") < today) rows[i].classList.add("past");
      }
      if (found) found.classList.add("next");
    }
    var slots = doc.querySelectorAll("[data-next-for]");
    for (var s = 0; s < slots.length; s++) {
      var ids = slots[s].getAttribute("data-next-for"), hit = nextRow(rowsOf(ids), today);
      slots[s].textContent = hit ? label(hit.getAttribute("data-show") || hit.getAttribute("data-date")) : (lang === "en" ? "not yet published" : "pas encore publiée");
      var name = doc.querySelector('[data-next-name-for="' + ids + '"]');
      if (name && hit && hit.getAttribute("data-name")) name.textContent = hit.getAttribute("data-name");
    }
  }
  run(document);
})();
