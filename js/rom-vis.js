// 🔒 LÅS OG LIVE – visningen (prøvebilde A, Emil 30.11.2026)
//
// Som i Storm Prosjekter: «Også inne: …» står øverst, og feltet en annen
// skriver i, er grått med 🔒 og «<navn> skriver her». Det den andre skriver,
// vises i feltet mens det skrives. Uten Worker eller nett: «Live er av –
// endringene flettes når du lagrer». Brukes av dagsrapport.js og markers.js.
import { esc } from "./state.js";
import { ikon } from "./state.js";   // egne ikoner i stedet for emoji (02.12)
import { t } from "./i18n.js";
import { ogsaaInne } from "./rom.js";

// Stripen øverst. Tom når du er alene og live (ingenting å si), eller mens det kobles.
export function stripeHtml(ts) {
  if (!ts) return "";
  if (ts.status === "av") return '<div class="rom-inne rom-av">' + esc(t("Live er av – endringene flettes når du lagrer")) + "</div>";
  if (ts.status !== "live") return "";
  const andre = ogsaaInne(ts.deltakere, ts.meg, t("og"));
  if (!andre) return "";
  return '<div class="rom-inne">' + ikon("brukere") + ' <span><b>' + esc(t("Også inne:")) + "</b> " + esc(andre) + '</span><span class="rom-live">● ' + esc(t("Live")) + "</span></div>";
}

// Sett eller oppdater stripen etter `etter` (eller først i `inni`)
export function settStripe(rot, ts, etter, inni) {
  if (!rot) return;
  const html = stripeHtml(ts);
  let s = rot.querySelector(".rom-inne");
  if (!html) { if (s) s.remove(); return; }
  if (s) { if (s.outerHTML !== html) s.outerHTML = html; return; }
  if (etter) etter.insertAdjacentHTML("afterend", html);
  else if (inni) inni.insertAdjacentHTML("afterbegin", html);
}

// Et felt en annen skriver i: grått, låst, med navnet ved ledeteksten.
// verdi(boks, tekst): legger det den andre skriver, inn i feltet (valgfritt).
export function laasBoks(boks, laas, merkeI, utkast, verdi) {
  if (!boks || !laas) return;
  boks.classList.add("rom-laast");
  boks.querySelectorAll("input, textarea, select, button").forEach(x => { x.disabled = true; });
  const merke = '<span class="rom-laas">' + ikon("laas") + ' ' + esc(t("{0} skriver her", laas.navn || t("En annen"))) + "</span>";
  const sted = merkeI || boks;
  const gml = sted.querySelector(".rom-laas");
  if (gml) gml.outerHTML = merke; else sted.insertAdjacentHTML("beforeend", merke);
  if (utkast && verdi) verdi(boks, utkast.verdi);
}
export function apneBoks(boks) {
  if (!boks || !boks.classList.contains("rom-laast")) return false;
  boks.classList.remove("rom-laast");
  boks.querySelectorAll(".rom-laas").forEach(x => x.remove());
  return true;   // feltene må tegnes på nytt (det andre skrev, er ikke ditt)
}
// Hvilke felt er låst av andre – til å se om det må tegnes på nytt
export const laasteNokler = (ts) => Object.keys((ts && ts.laaser) || {}).sort().join("|");
