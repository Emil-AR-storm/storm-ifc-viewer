// ⬇ NEDLASTING PER ROLLE (BYGGEPLAN-Storm-IFC-tilgang-per-rolle, 09.12.2026)
//
// Emils regel: montører (og alle som kommer inn med montørkoden eller
// ansattkoden på Storm Byggeplass, svar S1 09.12) kan SE modellen, tegningene
// og dokumentene i appen, men ikke laste dem ned, lagre, skrive ut eller åpne
// originalen i en egen fane.
//
// Hvordan:
//  · <html data-nedlasting="nei"> skjuler nedlastingsknappene (css/storm.css).
//  · Vakten under stopper det som slipper forbi: <a download>, window.print,
//    blob-faner (window.open("blob:…")) og Ctrl/Cmd+S og +P. Alle nedlastinger
//    i appen går via <a download> (lever.js, admin.js, ifc.js) – det er derfor
//    vakten sitter der.
//  · Rollen kommer fra /sp/meg (Microsoft) eller /kort/sjekk (kortet).
//    Ukjent rolle = lov, så ingen mister noe fordi nettet var tregt.
//
// Ærlig grense: det som vises i nettleseren kan alltid tas vare på (skjermbilde,
// utviklerverktøy). Regelen hindrer vanlig nedlasting og deling, ikke en som er
// bestemt på å kopiere. Det står i hjelpekortet.
import { S } from "./state.js";
import { varsel } from "./varsel.js";
import { t } from "./i18n.js";

S.ingenNedlasting = false;
const MELDING = () => t("Nedlasting er ikke tilgjengelig for montører. Du kan se dokumentet her i appen.");

export function kanLasteNed() { return !S.ingenNedlasting; }

export function settNedlasting(lov) {
  S.ingenNedlasting = !lov;
  try { document.documentElement.dataset.nedlasting = lov ? "ja" : "nei"; } catch (_) {}
}

// Kontoret: admin-nøkkel → lov. Microsoft-rollen (S.meg) går foran kortet.
// kan.lastNed mangler (eldre Worker) → regnes ut fra rollen.
export function rolleLasteNed(meg, kort, admin) {
  if (admin) return true;
  const fra = (x) => {
    if (!x) return null;
    if (x.kan && typeof x.kan.lastNed === "boolean") return x.kan.lastNed;
    if (x.rolle) return x.rolle !== "montor" && x.rolle !== "ingen";
    return null;
  };
  const m = fra(meg);
  if (m !== null) return m;
  const k = fra(kort);
  return k !== null ? k : true;
}

let vaktPa = false;
function sperret() { varsel(MELDING()); }
export function installerVakt() {
  if (vaktPa || typeof window === "undefined") return;
  vaktPa = true;
  // 1) <a download>.click() fra koden
  const klikk = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (S.ingenNedlasting && this.hasAttribute("download")) { sperret(); return; }
    return klikk.apply(this, arguments);
  };
  // 2) brukeren trykker selv på en <a download> eller på en blob-lenke
  document.addEventListener("click", (e) => {
    if (!S.ingenNedlasting) return;
    const a = e.target && e.target.closest ? e.target.closest("a[download], a[href^='blob:']") : null;
    if (a) { e.preventDefault(); e.stopImmediatePropagation(); sperret(); }
  }, true);
  // 3) utskrift og blob-faner (PDF-er åpnet i nettleserens egen visning)
  const print = window.print;
  window.print = function () { if (S.ingenNedlasting) { sperret(); return; } return print.apply(this, arguments); };
  const open = window.open;
  window.open = function (url) {
    if (S.ingenNedlasting && /^blob:/i.test(String(url || ""))) { sperret(); return null; }
    return open.apply(this, arguments);
  };
  // 4) Ctrl/Cmd+S (lagre siden) og Ctrl/Cmd+P (skriv ut)
  document.addEventListener("keydown", (e) => {
    if (!S.ingenNedlasting || !(e.ctrlKey || e.metaKey)) return;
    const k = String(e.key || "").toLowerCase();
    if (k === "s" || k === "p") { e.preventDefault(); e.stopPropagation(); sperret(); }
  }, true);
  // 5) «Lagre bilde som …» på bildene i fremviseren
  document.addEventListener("contextmenu", (e) => {
    if (S.ingenNedlasting && e.target && e.target.tagName === "IMG") e.preventDefault();
  }, true);
}
installerVakt();
