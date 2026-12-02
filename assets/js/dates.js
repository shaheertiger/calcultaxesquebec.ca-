/* Next payment / next holiday: the build writes the answer as of the build date; this refreshes it
 * against today's date. Rows carry data-date="YYYY-MM-DD"; boxes carry data-next-for="<table id>". Vanilla JS. */
(function () {
  "use strict";
  var d = new Date();
  var today = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  var lang = document.documentElement.getAttribute("data-lang") === "en" ? "en" : "fr";
  var fmt = new Intl.DateTimeFormat(lang === "en" ? "en-CA" : "fr-CA", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  function label(iso) { var p = iso.split("-"); return fmt.format(new Date(Date.UTC(+p[0], +p[1] - 1, +p[2]))); }
  var tables = document.querySelectorAll("table[data-dates]");
  for (var t = 0; t < tables.length; t++) {
    var rows = tables[t].querySelectorAll("tr[data-date]"), found = null;
    for (var i = 0; i < rows.length; i++) {
      var iso = rows[i].getAttribute("data-date");
      rows[i].classList.remove("next", "past");
      if (iso < today) rows[i].classList.add("past");
      else if (!found) { found = rows[i]; found.classList.add("next"); }
    }
    var slot = document.querySelector('[data-next-for="' + tables[t].id + '"]');
    if (slot) slot.textContent = found ? label(found.getAttribute("data-date")) : (lang === "en" ? "not yet published" : "pas encore publiée");
  }
})();
