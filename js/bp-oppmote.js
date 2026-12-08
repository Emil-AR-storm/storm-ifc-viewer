// 🕘 «SJEKK INN PÅ JOBB» – Storm Byggeplass med ansattkoden (runde J, 13.11.2026)
//
// BYGGEPLAN-Storm-IFC-oppmote-ansattkode-2026-11-13.md, punkt 5.
//   • Montørkoden: rett til modellen som før – ingen oppmøte.
//   • Ansattkoden: valgskjerm «Sjekk inn på jobb» / «Åpne modellen». Husker
//     telefonen navnet: navn + status øverst og «Sjekk ut»/«Sjekk inn som …»
//     rett på første skjerm (forslag 1A, 16.11).
//   • Sjekk inn-skjermen: lista fra GET /oppmote. Navnet telefonen husker
//     (bp_navn_<nr>) står øverst med rød ramme, og bare den knappen er aktiv.
//     Knappen veksler Sjekk inn (rød) ↔ Sjekk ut (mørk).
//   • Posisjonen hentes BARE i øyeblikket man trykker (8 s tidsgrense). Nei
//     eller ingen posisjon → trykket sendes likevel (utenPosisjon).
//   • 428 fra Workeren → informasjonsvinduet: «Jeg har lest informasjonen»
//     må krysses av før «Sjekk inn» blir aktiv. «Avbryt» lagrer ingenting.
//   • Uten nett: trykket legges i kø (localStorage) med telefonens tid og
//     sendes når nettet er tilbake (Workeren merker det fraKo).
//   • v28.11 (07.12): etter «Sjekk ut» åpnes «Før timer for i dag» (js/bp-timer.js,
//     lastes ved behov). «Før timer»/«Endre timer» står på startskjermen etterpå.
//   • v28.13 (07.12): «Jeg står ikke på lista» foreslår navn fra ansattlista i Bemanning
//     (GET /oppmote/navn) mens man skriver. Fritt navn er lov, men siden spør én gang.
import { $, esc, S } from "./state.js";
import { t } from "./i18n.js";
import { hentMedFrist, tegnNettBanner } from "./nett.js";

const KO = "bp_oppmote_ko";
// Timeføringen (lastes ved behov)
const Timer = () => import("./bp-timer.js");
const timerKoLengde = () => { try { return (JSON.parse(localStorage.getItem("bp_timer_ko") || "[]") || []).length; } catch (_) { return 0; } };
function åpneTimer(navn, dato) {
  Timer().then(m => m.visTimer({ nr: tilstand.nr, navn, dato, påLukk: () => { if (tilstand.nr && $("bpOppmote")) last(); } }))
    .catch(() => { tilstand.feil = t("Fikk ikke åpnet timeføringen. Prøv «Før timer» igjen."); tegn(); });
}
const sendTimerKo = () => timerKoLengde() ? Timer().then(m => m.sendTimerKo()).catch(() => ({ sendt: 0 })) : Promise.resolve({ sendt: 0 });
const les = (k, std) => { try { const v = localStorage.getItem(k); return v == null ? std : JSON.parse(v); } catch (_) { return std; } };
const skriv = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) { /* privat modus: ingen husk */ } };
const nk = (n) => String(n || "").toLowerCase().replace(/\s+/g, " ").trim();

export function enhetId() {
  let e = les("bp_enhet", "");
  if (!/^[a-z0-9-]{8,40}$/i.test(e)) {
    const a = new Uint8Array(10); (crypto || window.crypto).getRandomValues(a);
    e = "e-" + [...a].map(x => x.toString(16).padStart(2, "0")).join("");
    skriv("bp_enhet", e);
  }
  return e;
}
export const mittNavn = (nr) => les("bp_navn_" + nr, "");
export const huskNavn = (nr, navn) => skriv("bp_navn_" + nr, navn || "");
export const huskRolle = (nr, rolle) => skriv("bp_rolle_" + nr, rolle || "");
export const rolleFor = (nr) => les("bp_rolle_" + nr, "");

// ---------- Posisjon i trykkøyeblikket ----------
export function posisjon(frist) {
  return new Promise((ok) => {
    if (!navigator.geolocation) { ok(null); return; }
    let ferdig = false;
    const slutt = (v) => { if (!ferdig) { ferdig = true; ok(v); } };
    setTimeout(() => slutt(null), (frist || 8000) + 500);
    try {
      navigator.geolocation.getCurrentPosition(
        (p) => slutt({ lat: p.coords.latitude, lon: p.coords.longitude, noyaktighetM: Math.round(p.coords.accuracy || 0) }),
        () => slutt(null), { enableHighAccuracy: true, timeout: frist || 8000, maximumAge: 0 });
    } catch (_) { slutt(null); }
  });
}

// ---------- Køen (uten nett) ----------
export const kø = () => les(KO, []);
function leggIKo(post) { const k = kø(); k.push(post); skriv(KO, k.slice(-50)); try { tegnNettBanner(); } catch (_) {} }
// Sender det som ligger i køen. 409 (tilstanden stemmer ikke lenger) og 4xx
// kastes; 428 (må lese informasjonen) og nettfeil blir liggende.
export async function sendKo() {
  const k = kø(); if (!k.length) return { sendt: 0, igjen: 0 };
  const igjen = []; let sendt = 0;
  for (const p of k) {
    try {
      const r = await hentMedFrist("/oppmote", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(p) });
      if (r.ok) sendt++;
      else if (r.status === 428 || r.status === 429 || r.status >= 500) igjen.push(p);
    } catch (_) { igjen.push(p); }
  }
  skriv(KO, igjen);
  try { tegnNettBanner(); } catch (_) {}
  return { sendt, igjen: igjen.length };
}
// Krokene venter-stripa i nett.js bruker (forslag 5B, 16.11)
S.tellOppmoteKo = () => kø().length + timerKoLengde();
// Inn/ut først (timene trenger utsjekken), så timene
S.sendOppmoteKo = () => sendKo().then(r => sendTimerKo().then(t2 => { if ((r.sendt || t2.sendt) && tilstand.nr && $("bpOppmote")) last(); return { sendt: r.sendt + (t2.sendt || 0), igjen: r.igjen + (t2.igjen || 0) }; }));
if (typeof window !== "undefined") window.addEventListener("online", () => { sendKo().then(r => sendTimerKo().then(t2 => { if ((r.sendt || t2.sendt) && tilstand.nr) last(); })); });

// «Senere» i timevinduet: dato som skal føres (i dag, eller i går før kl. 12), ellers null
function timerUtsatt(nr, navn) {
  const u = les("bp_timer_utsatt_" + nr, null);
  if (!u || nk(u.navn) !== nk(navn)) return null;
  const d = (ms) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Oslo" }).format(new Date(ms));
  const time = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Oslo", hour: "2-digit", hourCycle: "h23" }).format(new Date()));
  if (u.dato === d(Date.now())) return u.dato;
  if (u.dato === d(Date.now() - 864e5) && time < 12) return u.dato;
  return null;
}

// ---------- Navneforslag (v28.13) ----------
// Store/små bokstaver og aksenter spiller ingen rolle (Kiaušas = Kiausas); treffer også etternavn
export const navnNorm = (s) => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
export function navneforslag(liste, q, maks) {
  const n = navnNorm(q); if (n.length < 2) return [];
  return liste.filter(x => navnNorm(x).includes(n)).slice(0, maks || 8);
}
async function lastNavneliste() {
  const nr = tilstand.nr, nøkkel = "bp_navneliste_" + nr;
  if (tilstand.navnelisteNr === nr) return;
  tilstand.navnelisteNr = nr;
  const lagret = les(nøkkel, null);
  if (lagret && Array.isArray(lagret.navn)) tilstand.navneliste = lagret.navn;
  try {
    const r = await hentMedFrist("/oppmote/navn?prosjekt=" + encodeURIComponent(nr), { cache: "no-store" }, 8000);
    if (r.ok) { const j = await r.json(); tilstand.navneliste = Array.isArray(j.navn) ? j.navn : []; skriv(nøkkel, { navn: tilstand.navneliste }); }
  } catch (_) { /* uten nett: det som er lagret */ }
}
const alleNavn = () => { const sett = new Set(), ut = []; for (const n of tilstand.liste.map(p => p.navn).concat(tilstand.navneliste || [])) { const k = nk(n); if (k && !sett.has(k)) { sett.add(k); ut.push(n); } } return ut; };

// ---------- Skjermene ----------
const tilstand = { skjerm: "valg", lastet: false, nr: "", liste: [], dato: "", kvittering: "", varsel: "", feil: "", åpneModell: null, opptatt: false, nyttNavn: false, navneliste: [], navnelisteNr: "", sjekkNavn: "" };
export const _tilstand = tilstand;

function rot() {
  let el = $("bpOppmote");
  if (!el) { el = document.createElement("div"); el.id = "bpOppmote"; el.className = "op-bak"; document.body.appendChild(el); }
  return el;
}
export function lukk() { const el = $("bpOppmote"); if (el) el.remove(); const d = $("opInfo"); if (d) d.remove(); }

// Skjerm 1: valget
// Forslag 1 runde 4, valg A (16.11): husker telefonen navnet, står navn og
// status øverst med rød ramme, og én stor knapp sjekker inn/ut direkte –
// uten å gå via lista. «Se hele lista / ikke meg» åpner lista som før.
export function visValg(nr, åpneModell) {
  tilstand.nr = nr; tilstand.åpneModell = åpneModell;
  tilstand.skjerm = "valg"; tilstand.lastet = false; tilstand.kvittering = ""; tilstand.varsel = ""; tilstand.feil = "";
  const meg = mittNavn(nr);
  // Sender køen først, så statusen som hentes etterpå er riktig
  sendKo().then(() => sendTimerKo()).catch(() => {}).finally(() => { if (meg && tilstand.skjerm === "valg" && tilstand.nr === nr) last(); });
  tegn();
}

function valgStatus(p) {
  if (p.venter) return p.inne ? t("Inne (venter på nett)") : t("Ute (venter på nett)");
  if (p.inne) return t("Inne siden {0}", p.inn);
  if (p.ut) return t("Gikk {0}", p.ut);
  return t("Ikke sjekket inn i dag");
}
function tegnValg() {
  const el = rot(), nr = tilstand.nr, meg = mittNavn(nr), åpneModell = tilstand.åpneModell;
  const topp = '<div class="op-topp"><b>' + esc(t("Byggeplass {0}", nr)) + '</b><span>' + esc(t("Storm-ansatt")) + '</span></div>';
  const modellKnapp = '<button class="op-stor" id="opModell">' + esc(t("Åpne modellen")) + '<small>' + esc(t("3D-modellen, markeringer og tegninger")) + '</small></button>';
  if (!meg) {
    // Telefonen vet ikke hvem du er ennå: velg navn i lista først
    el.innerHTML = '<div class="op-kort op-valg">' + topp +
      '<button class="op-stor primary" id="opSjekkInn">' + esc(t("Sjekk inn på jobb")) + '<small>' + esc(t("Registrer når du kommer og går")) + '</small></button>' +
      modellKnapp + '</div>';
    $("opSjekkInn").onclick = () => visListe();
  } else {
    const p = tilstand.liste.find(x => nk(x.navn) === nk(meg)) || { navn: meg, inne: false, inn: "", ut: "" };
    const klar = tilstand.lastet && !tilstand.opptatt;
    const knapp = !tilstand.lastet
      ? (tilstand.feil ? "" : '<button class="op-stor" id="opDirekte" disabled>' + esc(t("Henter status …")) + '</button>')
      : p.inne
        ? '<button class="op-stor op-ut" id="opDirekte"' + (klar ? "" : " disabled") + '>' + esc(t("Sjekk ut")) + '<small>' + esc(t("Registrer at du går for dagen")) + '</small></button>'
        : '<button class="op-stor primary" id="opDirekte"' + (klar ? "" : " disabled") + '>' + esc(t("Sjekk inn som {0}", meg)) + '<small>' + esc(t("Registrer at du er på jobb")) + '</small></button>';
    // v28.11: «Før timer» etter utsjekk (eller «Senere», til kl. 12 neste dag); «Endre timer» når de er lagret
    const utsatt = tilstand.lastet && !p.inne ? timerUtsatt(nr, meg) : null;
    const timerDato = !tilstand.lastet || p.inne ? null : (p.ut || p.timer) ? tilstand.dato : utsatt;
    const timerKnapp = timerDato ? '<button class="op-stor ti-knapp" id="opTimer" data-dato="' + esc(timerDato) + '">' +
      esc(p.timer && timerDato === tilstand.dato ? t("Endre timer") : t("Før timer")) +
      '<small>' + esc(p.timer && timerDato === tilstand.dato ? t("{0} t ført i dag", String(p.timer.sum).replace(".", ",")) : t("Timer på prosjekt og endringsmeldinger")) + '</small></button>' : "";
    el.innerHTML = '<div class="op-kort op-valg">' + topp +
      '<div class="op-meg"><b>' + esc(meg) + '</b>' +
      (tilstand.lastet ? '<span class="op-meg-status' + (p.inne ? " inne" : "") + '">' + (p.inne ? "● " : "") + esc(valgStatus(p)) + '</span>' : "") + '</div>' +
      (tilstand.kvittering ? '<div class="op-kvittering">✓ ' + esc(tilstand.kvittering) + '</div>' : "") +
      (tilstand.varsel ? '<div class="op-varsel" role="alert"><svg class="ikon"><use href="#i-advarsel"/></svg><span>' + esc(tilstand.varsel) + '</span></div>' : "") +
      (tilstand.feil ? '<div class="op-feil">' + esc(tilstand.feil) + '</div>' : "") +
      knapp + timerKnapp + modellKnapp +
      '<button class="op-lenke" id="opHeleLista">' + esc(t("Se hele lista / ikke meg")) + '</button></div>';
    const d = $("opDirekte"); if (d) d.onclick = () => trykk(meg);
    const tk = $("opTimer"); if (tk) tk.onclick = () => åpneTimer(meg, tk.dataset.dato);
    $("opHeleLista").onclick = () => visListe();
  }
  $("opModell").onclick = () => { lukk(); if (åpneModell) åpneModell(); };
}
function tegn() { if (tilstand.skjerm === "valg") tegnValg(); else tegnListe(); }

async function last() {
  try {
    const r = await hentMedFrist("/oppmote?prosjekt=" + encodeURIComponent(tilstand.nr), { cache: "no-store" });
    if (r.status === 403) { tilstand.feil = t("Ansattkoden gjelder ikke lenger. Skriv koden på nytt."); tilstand.lastet = false; tegn(); return; }
    if (!r.ok) throw new Error("HTTP " + r.status);
    const j = await r.json();
    tilstand.liste = j.personer || []; tilstand.dato = j.dato || ""; tilstand.feil = "";
    skriv("bp_oppmote_liste_" + tilstand.nr, { dato: tilstand.dato, personer: tilstand.liste });
  } catch (_) {
    const lagret = les("bp_oppmote_liste_" + tilstand.nr, null);
    if (lagret) { tilstand.liste = lagret.personer || []; tilstand.dato = lagret.dato || ""; }
    tilstand.feil = t("Ingen nett – trykket lagres på telefonen og sendes når nettet er tilbake.");
  }
  tilstand.lastet = true;
  // Ventende trykk i køen vises som utført
  for (const p of kø().filter(x => x.prosjekt === tilstand.nr)) {
    const x = tilstand.liste.find(y => nk(y.navn) === nk(p.navn));
    if (x) { x.inne = p.hva === "inn"; x.venter = true; }
  }
  tegn();
}

// Skjerm 2: lista
export async function visListe() {
  tilstand.skjerm = "liste"; tilstand.kvittering = ""; tilstand.varsel = ""; tilstand.nyttNavn = false;
  tegn();
  await last();
}

function statusTekst(p) {
  if (p.venter) return p.inne ? t("Inne (venter på nett)") : t("Ute (venter på nett)");
  if (p.inne) return t("Inne fra {0}", p.inn);
  if (p.ut) return t("Gikk {0}", p.ut);
  return "—";
}
function tegnListe() {
  const el = rot(), nr = tilstand.nr, meg = mittNavn(nr);
  const liste = tilstand.liste.slice();
  if (meg && !liste.some(p => nk(p.navn) === nk(meg))) liste.unshift({ navn: meg, inne: false, inn: "", ut: "", ukjent: true });
  liste.sort((a, b) => (nk(b.navn) === nk(meg)) - (nk(a.navn) === nk(meg)));
  const rad = (p) => {
    const egen = meg && nk(p.navn) === nk(meg);
    const knapp = egen
      ? '<button class="op-knapp' + (p.inne ? " ut" : " primary") + '" data-op="' + esc(p.navn) + '"' + (tilstand.opptatt ? " disabled" : "") + '>' +
        esc(p.inne ? t("Sjekk ut") : t("Sjekk inn")) + '</button>'
      : '<span class="op-status' + (p.inne ? " inne" : "") + '">' + esc(p.inne ? t("Inne") : "—") + '</span>';
    return '<div class="op-rad' + (egen ? " egen" : "") + (!meg ? " velg" : "") + '"' + (!meg ? ' data-velg="' + esc(p.navn) + '" role="button" tabindex="0"' : "") + '>' +
      '<div class="op-navn"><b>' + esc(p.navn) + '</b>' + (egen ? '<span class="op-merke">' + esc(t("denne telefonen")) + '</span>' : "") +
      '<small>' + esc(statusTekst(p)) + (p.ukjent ? " · " + esc(t("ikke på lista")) : "") + '</small></div>' + (meg ? knapp : "") + '</div>';
  };
  el.innerHTML = '<div class="op-kort op-liste">' +
    '<div class="op-topp"><button class="op-tilbake" id="opTilbake" aria-label="' + esc(t("Tilbake")) + '">‹</button><b>' + esc(t("Sjekk inn · {0}", nr)) + '</b><span>' + esc(tilstand.dato ? tilstand.dato.split("-").reverse().join(".") : "") + '</span></div>' +
    (tilstand.kvittering ? '<div class="op-kvittering">✓ ' + esc(tilstand.kvittering) + '</div>' : "") +
      (tilstand.varsel ? '<div class="op-varsel" role="alert"><svg class="ikon"><use href="#i-advarsel"/></svg><span>' + esc(tilstand.varsel) + '</span></div>' : "") +
    (tilstand.feil ? '<div class="op-feil">' + esc(tilstand.feil) + '</div>' : "") +
    (!meg ? '<p class="op-hint">' + esc(t("Trykk på navnet ditt. Telefonen husker det til neste gang.")) + '</p>' : "") +
    '<div class="op-rader">' + (liste.length ? liste.map(rad).join("") : '<p class="op-liten">' + esc(t("Ingen er satt opp på jobben ennå.")) + '</p>') + '</div>' +
    (tilstand.nyttNavn ? '<div class="op-nytt"><input id="opNyttNavn" maxlength="80" autocomplete="off" placeholder="' + esc(t("Fullt navn")) + '"><button class="op-knapp primary" id="opNyttOk">' + esc(t("Bruk")) + '</button></div>' +
      '<div class="op-forslag" id="opForslag"></div>' +
      (tilstand.sjekkNavn ? '<div class="op-feil op-sjekknavn"><b>' + esc(t("Finner ikke navnet i Bemanning – er det riktig skrevet?")) + '</b><div class="op-kn"><button class="op-knapp" id="opNavnEndre">' + esc(t("Endre")) + '</button><button class="op-knapp primary" id="opNavnJa">' + esc(t("Ja, bruk «{0}»", tilstand.sjekkNavn)) + '</button></div></div>' : "")
      : (!meg ? '<button class="op-lenke" id="opIkkeLista">+ ' + esc(t("Jeg står ikke på lista")) + '</button>' : '<button class="op-lenke" id="opIkkeMeg">' + esc(t("Ikke meg")) + '</button>')) +
    '<p class="op-info">' + esc(t("Når du trykker, lagres navn, tid og hvor telefonen er akkurat da. Ingen sporing ellers. Posisjonen slettes etter 90 dager.")) + '</p>' +
    '<button class="op-stor" id="opModell2">' + esc(t("Åpne modellen")) + '</button></div>';
  $("opTilbake").onclick = () => visValg(nr, tilstand.åpneModell);
  $("opModell2").onclick = () => { lukk(); if (tilstand.åpneModell) tilstand.åpneModell(); };
  el.querySelectorAll("[data-velg]").forEach(r => r.onclick = () => { huskNavn(nr, r.dataset.velg); tegn(); });
  el.querySelectorAll("[data-op]").forEach(b => b.onclick = () => trykk(b.dataset.op));
  const ikke = $("opIkkeMeg"); if (ikke) ikke.onclick = () => { huskNavn(nr, ""); tilstand.kvittering = ""; tilstand.varsel = ""; tegn(); };
  const ikkeL = $("opIkkeLista"); if (ikkeL) ikkeL.onclick = () => { tilstand.nyttNavn = true; tegn(); const i = $("opNyttNavn"); if (i) i.focus(); };
  const ok = $("opNyttOk");
  if (ok) {
    const velg = (v) => { huskNavn(nr, v); tilstand.nyttNavn = false; tilstand.sjekkNavn = ""; tegn(); };
    const bruk = () => {
      const v = String($("opNyttNavn").value || "").replace(/\s+/g, " ").trim().slice(0, 80); if (v.length < 3) return;
      const kjent = alleNavn().find(x => nk(x) === nk(v));
      // Fritt navn (innleide o.l.) er lov – men spør én gang når ansattlista finnes
      if (!kjent && (tilstand.navneliste || []).length && tilstand.sjekkNavn !== v) { tilstand.sjekkNavn = v; tegn(); const i = $("opNyttNavn"); if (i) i.value = v; return; }
      velg(kjent || v);
    };
    ok.onclick = bruk;
    const inp = $("opNyttNavn");
    if (tilstand.sjekkNavn && !inp.value) inp.value = tilstand.sjekkNavn;
    const visForslag = () => {
      const f = $("opForslag"); if (!f) return;
      const l = navneforslag(alleNavn(), inp.value, 8);
      f.innerHTML = l.map(n => '<button type="button" class="op-forslag-navn" data-forslag="' + esc(n) + '">' + esc(n) + '</button>').join("");
      f.querySelectorAll("[data-forslag]").forEach(b => b.onclick = () => velg(b.dataset.forslag));
    };
    inp.oninput = () => { if (tilstand.sjekkNavn) { tilstand.sjekkNavn = ""; const x = el.querySelector(".op-sjekknavn"); if (x) x.remove(); } visForslag(); };
    inp.onkeydown = (e) => { if (e.key === "Enter") bruk(); };
    const ja = $("opNavnJa"); if (ja) ja.onclick = () => velg(tilstand.sjekkNavn);
    const endre = $("opNavnEndre"); if (endre) endre.onclick = () => { tilstand.sjekkNavn = ""; tegn(); const i = $("opNyttNavn"); if (i) { i.focus(); visForslag(); } };
    if (!tilstand.navneliste.length || tilstand.navnelisteNr !== nr) lastNavneliste().then(visForslag);
    visForslag();
  }
}

// Ett trykk: posisjon nå → POST /oppmote. 428 → informasjonsvinduet.
async function trykk(navn) {
  if (tilstand.opptatt) return;
  const p = tilstand.liste.find(x => nk(x.navn) === nk(navn)) || { navn, inne: false };
  const hva = p.inne ? "ut" : "inn";
  tilstand.opptatt = true; tilstand.kvittering = t("Henter posisjon …"); tilstand.varsel = ""; tegn();
  const pos = await posisjon(8000);
  const post = { prosjekt: tilstand.nr, navn, hva, enhet: enhetId(),
    lat: pos ? pos.lat : null, lon: pos ? pos.lon : null, noyaktighetM: pos ? pos.noyaktighetM : null };
  await send(post, p);
}
async function send(post, p) {
  try {
    const r = await hentMedFrist("/oppmote", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(post) });
    const j = await r.json().catch(() => ({}));
    if (r.status === 428 && j.trengerBekreftelse) { tilstand.opptatt = false; tilstand.kvittering = ""; tegn(); visInfo(j, post, p); return; }
    if (r.status === 409) { tilstand.kvittering = ""; const f = j.inne ? t("Du var allerede sjekket inn.") : t("Du var allerede sjekket ut."); await last(); tilstand.feil = f; return; }
    if (!r.ok) throw Object.assign(new Error(j.feil || ("HTTP " + r.status)), { http: true });
    tilstand.feil = "";
    // Samme telefon har sjekket inn andre i dag (Worker v28.15): innsjekken står, men si fra
    const andre = Array.isArray(j.andreSammeTelefon) ? j.andreSammeTelefon.filter(x => typeof x === "string") : [];
    tilstand.varsel = andre.length ? t("Denne telefonen har også sjekket inn {0} i dag. Alle skal sjekke inn på sin egen telefon.", andre.join(", ")) : "";
    tilstand.kvittering = (j.hva === "inn" ? t("Sjekket inn {0}", j.tid) : t("Sjekket ut {0}", j.tid)) +
      (j.utenPosisjon ? " · " + t("uten posisjon") : "") + (j.langtUnna ? " · " + t("langt fra byggeplassen – prosjektleder får beskjed") : "");
    await last();
    if (j.hva === "ut") åpneTimer(post.navn, tilstand.dato || undefined);   // v28.11: utsjekken er lagret – nå timene
  } catch (err) {
    if (err && err.http) { tilstand.feil = String(err.message); tilstand.kvittering = ""; }
    else {
      // Ingen nett: i køen med telefonens tid
      leggIKo(Object.assign({}, post, { tidKlient: new Date().toISOString() }));
      if (p) { p.inne = post.hva === "inn"; p.venter = true; }
      const kl = new Date().toTimeString().slice(0, 5);
      tilstand.kvittering = (post.hva === "inn" ? t("Sjekket inn {0}", kl) : t("Sjekket ut {0}", kl)) + " · " + t("sendes når nettet er tilbake");
      if (post.hva === "ut") åpneTimer(post.navn, new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Oslo" }).format(new Date()));   // dato fra trykket
    }
  } finally { tilstand.opptatt = false; tegn(); }
}

// Informasjonsvinduet (første innsjekk, eller ny versjon av teksten)
function visInfo(j, post, p) {
  const tekster = j.tekst || {};
  const språk = (document.documentElement.lang || "no").slice(0, 2);
  const tekst = tekster[språk] || tekster.no || "";
  const d = document.createElement("div");
  d.id = "opInfo"; d.className = "op-bak op-info-bak";
  d.innerHTML = '<div class="op-kort op-infokort" role="dialog" aria-modal="true">' +
    '<div class="op-topp"><b>' + esc(t("Før første innsjekk")) + '</b></div>' +
    '<div class="op-tekst">' + esc(tekst).replace(/\n/g, "<br>") + '</div>' +
    '<p class="op-som">' + esc(t("Du sjekker inn som: {0}", post.navn)) + '</p>' +
    '<label class="op-avkryss"><input type="checkbox" id="opLest"> ' + esc(t("Jeg har lest informasjonen")) + '</label>' +
    '<div class="op-kn"><button class="op-knapp" id="opAvbryt">' + esc(t("Avbryt")) + '</button>' +
    '<button class="op-knapp primary" id="opBekreft" disabled>' + esc(t("Sjekk inn")) + '</button></div></div>';
  document.body.appendChild(d);
  $("opLest").onchange = () => { $("opBekreft").disabled = !$("opLest").checked; };
  $("opAvbryt").onclick = () => d.remove();
  $("opBekreft").onclick = async () => {
    $("opBekreft").disabled = true;
    try {
      const r = await hentMedFrist("/oppmote-bekreft", { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ prosjekt: post.prosjekt, navn: post.navn, enhet: post.enhet, tekstVersjon: j.tekstVersjon }) });
      if (!r.ok) throw new Error("HTTP " + r.status);
      d.remove();
      tilstand.opptatt = true; tilstand.kvittering = t("Sjekker inn …"); tegn();
      await send(post, p);
    } catch (_) {
      $("opBekreft").disabled = false;
      const f = d.querySelector(".op-som"); if (f) f.textContent = t("Fikk ikke kontakt – prøv igjen når du har nett.");
    }
  };
}

// Etter innlasting: har telefonen ansattkoden for prosjektet fra før, og kaka
// gjelder fortsatt (GET /oppmote svarer 200), vises valget uten ny kode.
export async function prøvGjenåpne(nr, åpneModell) {
  if (!/^\d{5}$/.test(nr) || rolleFor(nr) !== "ansatt" || !navigator.onLine) return false;
  try {
    const r = await hentMedFrist("/oppmote?prosjekt=" + encodeURIComponent(nr), { cache: "no-store" }, 6000);
    if (!r.ok) return false;
  } catch (_) { return false; }
  visValg(nr, åpneModell);
  return true;
}
