// 🤝 KONFLIKTVINDUET OG «KONFLIKTER Å AVGJØRE» (samtidig redigering, del 1, 30.11.2026)
//
// Samme oppførsel som Storm Prosjekter 4.76 (samtidig.js smVelg / smLagreKonflikt):
//   · Lagrer du interaktivt (Lagre-knappen), og noen andre har endret det samme
//     feltet, åpnes vinduet «Noen andre har endret det samme»: Ditt / deres /
//     Behold begge (bare tekst). Alt annet er flettet uten problemer.
//   · I bakgrunnen (automatisk lagring, uten nett og tilbake, eller Avbryt i
//     vinduet) beholdes serverens verdi, og ditt svar legges i «Konflikter å
//     avgjøre» (nettleseren). Du får et varsel med «Avgjør», og lista står i
//     boksen bak SharePoint-prikken.
// Hver kilde (dagsrapport, markeringer, framdrift) registrerer hvordan et valg
// brukes: registrer(type, async (konflikter, valg) => …) – den setter verdiene
// i sine data og lagrer på nytt (da er grunnlinjen fersk, og det går rett gjennom).
import { $, S, esc } from "./state.js";
import { t } from "./i18n.js";
import { varsel } from "./varsel.js";
import { verdiFor } from "./samtidig.js";

const LAGER = "storm-ifc-konflikter";
const brukere = new Map();   // type → async (konflikter, valg[]) => void

export function registrer(type, bruk) { brukere.set(type, bruk); }

export function liste(pred) {
  try { const l = JSON.parse(localStorage.getItem(LAGER) || "[]"); return (Array.isArray(l) ? l : []).filter(pred || (() => true)); } catch (_) { return []; }
}
function skriv(l) { try { localStorage.setItem(LAGER, JSON.stringify(l.slice(-200))); } catch (_) {} oppdaterInfo(); }
export function lagre(k) {
  const alle = liste(x => !(x.type === k.type && x.nokkel === k.nokkel && x.id === k.id && x.felt === k.felt));
  alle.push(Object.assign({}, k, { lagerId: Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7), tid: new Date().toISOString() }));
  skriv(alle);
}
export function fjern(lagerId) { skriv(liste(x => x.lagerId !== lagerId)); }

// Hva feltet vises som
function vis(v) {
  if (v === null || v === undefined || v === "") return '<i class="m">' + esc(t("(tomt)")) + "</i>";
  if (Array.isArray(v)) return v.length ? esc(v.map(x => (x && typeof x === "object") ? (x.navn || x.tekst || x.fil || x.k || x.id || JSON.stringify(x)) : x).join(", ").slice(0, 600)) : '<i class="m">' + esc(t("(ingen)")) + "</i>";
  if (typeof v === "object") return esc(JSON.stringify(v).slice(0, 600));
  return esc(String(v).slice(0, 1500)).replace(/\n/g, "<br>");
}

// Vinduet. Svar: [valg per konflikt] ("min" | "server" | "begge") eller null (Avbryt).
// opt: { tittel, navn(k) → ledetekst, hvem, naar }
export function velg(konflikter, opt) {
  const o = opt || {};
  return new Promise((svar) => {
    if (typeof document === "undefined" || !document.body) { svar(null); return; }
    const hvem = o.hvem ? esc(o.hvem) : esc(t("En annen"));
    const naar = o.naar ? " " + esc(new Date(o.naar).toLocaleString("nb-NO", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })) : "";
    const bak = document.createElement("div");
    bak.className = "lip-bak konflikt-bak";
    bak.innerHTML = '<div class="konflikt-kort" role="dialog" aria-modal="true" aria-labelledby="kfTittel">' +
      '<h3 id="kfTittel">' + esc(o.tittel || t("Noen andre har endret det samme")) + "</h3>" +
      '<p class="set-hjelp">' + (o.hvem ? hvem : esc(t("En annen"))) + esc(t(" lagret")) + (naar && !isNaN(new Date(o.naar)) ? naar : "") + " " +
        esc(konflikter.length === 1 ? t("mens du jobbet, og endret det samme feltet som deg. Velg hva som skal gjelde. Alt annet er flettet uten problemer.")
          : t("mens du jobbet, og endret de samme feltene som deg. Velg hva som skal gjelde. Alt annet er flettet uten problemer.")) + "</p>" +
      '<div class="konflikt-liste">' + konflikter.map((k, i) =>
        '<fieldset class="konflikt-felt"><legend>' + esc(o.navn ? o.navn(k) : k.felt) + "</legend>" +
          '<label><input type="radio" name="kf' + i + '" value="min" checked> <b>' + esc(t("Ditt:")) + "</b> <span>" + vis(k.min) + "</span></label>" +
          '<label><input type="radio" name="kf' + i + '" value="server"> <b>' + hvem + ":</b> <span>" + vis(k.server) + "</span></label>" +
          (k.tekst ? '<label><input type="radio" name="kf' + i + '" value="begge"> <b>' + esc(t("Behold begge")) + '</b> <span class="m">' + esc(t("(deres først, så ditt)")) + "</span></label>" : "") +
        "</fieldset>").join("") + "</div>" +
      '<div class="prop-actions"><button type="button" class="primary" id="kfOk">' + esc(t("Lagre valgene")) + "</button>" +
        '<button type="button" id="kfAvbryt">' + esc(t("Avbryt (serverens verdi står)")) + "</button></div></div>";
    document.body.appendChild(bak);
    const ferdig = (v) => { bak.remove(); svar(v); };
    bak.querySelector("#kfAvbryt").onclick = () => ferdig(null);
    bak.querySelector("#kfOk").onclick = () => ferdig(konflikter.map((k, i) => {
      const r = bak.querySelector('input[name="kf' + i + '"]:checked');
      return r ? r.value : "min";
    }));
    try { bak.querySelector("#kfOk").focus(); } catch (_) {}
  });
}

// Hovedinngangen for kildene etter en lagring med konflikter.
//   type: "dagsrapport" | "markeringer" | "framdrift"
//   nokkel: fila (så lista vet hvilket dokument det gjelder)
//   opt: { interaktiv, tittel, navn(k), hvem, naar, dokument (tekst i lista) }
export async function behandle(type, nokkel, konflikter, opt) {
  if (!konflikter || !konflikter.length) return;
  const o = opt || {};
  const bruk = brukere.get(type);
  if (o.interaktiv && bruk) {
    const valg = await velg(konflikter, o);
    if (valg) { await bruk(konflikter, valg); return; }
  }
  // I bakgrunnen (eller Avbryt): serverens verdi står, ditt svar til lista
  for (const k of konflikter) lagre({ type, nokkel, id: k.id, felt: k.felt, forelder: k.forelder || "", tekst: !!k.tekst,
    min: k.min, server: k.server, hvem: o.hvem || "", dokument: o.dokument || "", navn: o.navn ? o.navn(k) : k.felt });
  varsel(konflikter.length === 1
    ? t("{0} lagret det samme feltet som deg. Deres verdi står – ditt svar ligger i «Konflikter å avgjøre».", o.hvem || t("En annen"))
    : t("{0} lagret de samme feltene som deg ({1}). Deres verdier står – dine svar ligger i «Konflikter å avgjøre».", o.hvem || t("En annen"), konflikter.length),
  { visTekst: t("Avgjør"), vis: () => avgjorLagrede() });
}

// «Konflikter å avgjøre»: vinduet for det som ligger i lista (per type og fil)
export async function avgjorLagrede() {
  const alle = liste();
  if (!alle.length) return;
  const grupper = new Map();
  for (const k of alle) { const g = k.type + "|" + k.nokkel; if (!grupper.has(g)) grupper.set(g, []); grupper.get(g).push(k); }
  for (const ks of grupper.values()) {
    const bruk = brukere.get(ks[0].type);
    if (!bruk) continue;                          // kilden er ikke lastet (annen modell) – blir stående
    const valg = await velg(ks, { tittel: t("Konflikter å avgjøre") + (ks[0].dokument ? " – " + ks[0].dokument : ""), navn: (k) => k.navn || k.felt, hvem: ks[0].hvem });
    if (!valg) continue;
    try { await bruk(ks, valg); ks.forEach(k => fjern(k.lagerId)); }
    catch (err) { varsel(t("Klarte ikke å lagre valgene: {0}", (err && err.message) || err)); }
  }
}
export { verdiFor };

// Seksjonen i boksen bak SharePoint-prikken (sharepoint.js tegnInfo)
S.konflikterHtml = () => {
  const l = liste();
  if (!l.length) return "";
  return '<div class="konflikt-info"><b>' + esc(t("Konflikter å avgjøre ({0})", l.length)) + "</b><ul>" +
    l.slice(-6).map(k => "<li>" + esc([k.dokument, k.navn || k.felt].filter(Boolean).join(" – ")) + "</li>").join("") + "</ul>" +
    '<div class="prop-actions"><button type="button" data-konflikt-avgjor>' + esc(t("Avgjør")) + "</button></div></div>";
};
S.koblKonflikter = (info) => {
  const b = info && info.querySelector("[data-konflikt-avgjor]");
  if (b) b.onclick = (e) => { e.stopPropagation(); avgjorLagrede(); };
};
function oppdaterInfo() {
  const info = typeof document !== "undefined" ? $("innloggingInfo") : null;
  if (info && info.classList.contains("open") && S.tegnInnloggingInfo) S.tegnInnloggingInfo();
}
