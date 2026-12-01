// 🛡 RAMMEVAKT (sikkerhet og ytelse S5, 01.12.2026)
//
// GitHub Pages kan ikke sende frame-ancestors / X-Frame-Options, så index.html
// kunne legges inni en ramme på hvilken som helst side (clickjacking: en ond
// side legger usynlige knapper over våre). Dette vanlige skriptet (ikke modul,
// ikke inline – CSP-en er uendret) står først i <head> og stopper oppstarten
// når siden er i en ramme som ikke er Storm Prosjekter eller Storm IFC selv.
//   · Storm Prosjekter (Avvik, 3D-modell) og vår egen origin er lov.
//   · Microsoft-innloggingens skjulte ramme (stille fornyelse) lander her med
//     ?code / #code og state – den slippes gjennom.
//   · Uten ancestorOrigins (Firefox): document.referrer brukes i stedet.
(function () {
  var topp = true;
  try { topp = window.top === window.self; } catch (_) { topp = false; }
  if (topp) return;
  var SP = "https://wonderful-tree-047b03e03.5.azurestaticapps.net";
  var LOV = [location.origin, SP];
  var ok = false;
  try {
    var ao = location.ancestorOrigins;
    if (ao && ao.length) {
      ok = true;
      for (var i = 0; i < ao.length; i++) if (LOV.indexOf(ao[i]) < 0) ok = false;
    } else {
      var ref = "";
      try { ref = document.referrer ? new URL(document.referrer).origin : ""; } catch (_) { ref = ""; }
      var msal = /[#?&](code|error)=/.test(location.hash + location.search) && /[#?&]state=/.test(location.hash + location.search);
      ok = LOV.indexOf(ref) >= 0 || (msal && ref === "https://login.microsoftonline.com");
    }
  } catch (_) { ok = false; }
  if (ok) return;
  window.__stormRammeStopp = true;
  try { window.stop(); } catch (_) {}
  var lenke = location.href;
  function vis() {
    var d = document;
    d.title = "Storm IFC";
    var body = d.body || d.documentElement.appendChild(d.createElement("body"));
    while (body.firstChild) body.removeChild(body.firstChild);
    body.setAttribute("style", "font:16px system-ui,sans-serif;padding:24px;background:#fff;color:#111");
    var p = d.createElement("p");
    p.textContent = "Storm IFC kan ikke åpnes inni en annen side.";
    var a = d.createElement("a");
    a.href = lenke; a.target = "_blank"; a.rel = "noopener noreferrer";
    a.textContent = "Åpne Storm IFC i eget vindu";
    a.setAttribute("style", "display:inline-block;margin-top:8px;padding:10px 16px;border-radius:8px;background:#11161d;color:#fff;text-decoration:none");
    body.appendChild(p); body.appendChild(a);
  }
  vis();
  // Skulle noe likevel bli tolket etter stop(), tegnes meldingen på nytt
  document.addEventListener("DOMContentLoaded", vis);
})();
