// 📅 Framdriftsplan — VERKTØYET (kontor). Trinn 1–2: etappene, panelet,
// lagringen og «Legg til» for ALLE slags objekter.
// Byggeplan: «Storm IFC-Viewer byggeplan Framdriftsplan 2026-10-01.md».
//
// Samme oppbygning som støpeplanen (stopeplan.js) med vilje — Emil: «det
// bruker samme system som støpeplan-verktøyet». LAGRING lokalt FØRST, så
// SharePoint-mappa «Framdriftsplan», én fil per modell; `endret` på etappen
// avgjør flettingen, og en slettet etappe blir en gravstein.
//
// HVA SOM KAN LEGGES TIL (Emil: «alle objekt i modellen veggelement,
// stålbygg, takplater, ringmur, dekke/betonggulv, rigg objekt, materiell
// objekt osv.»). Velgemodusen bruker det samme utvalget som resten av appen:
//   · IFC-elementer: S.multiSel / det ene elementet som er trykket på
//   · lagene som kan flervalg (SW-elementer og ringmur/gulv, takplater):
//     ekstraLagSom("valgte") — laget melder seg inn selv
//   · materiell (også stålbunker og fagverk): S.multiSelMat
//   · rigg: eget utvalg her — rigg.js gir oss klikket via S.riggIVelgModus
//
// Importeres BARE fra main.js.
import { PROSJEKT_LOGO, erStandardLogo, fraLogoValg } from "./prosjektinfo-regn.js";
import { $, S, apnePanel, ekstraLagSom, esc, ikon, på, tomPanelHtml, writePrefs } from "./state.js";
import { markerGroup } from "./scene.js";
import { hentLogoer } from "./tegninger.js";
import { ryddLogonavn } from "./rapport.js";
import { t, tn } from "./i18n.js";
import { flettFramdrift, spLes, spPaalogget, spSkriv } from "./sp-lager.js";
import { REGLER, smBrukValg, verdiFor } from "./samtidig.js";
import * as KF from "./konflikt.js";
import { TJENESTER } from "./config.js";
import { tilgangsNøkkel } from "./tilgang.js";
import { clearSelection, veksleMateriellIUtvalg } from "./elements.js";
import { metaFor, sikreMeta } from "./ifcrpc.js";
import { erStandardNavn, navnForslag, slåSammen, tilsvarende, trinnPerEtasje } from "./utfylling-regn.js";
import { ikkeTell } from "./ferdig-regn.js";
import { SLAG_NAVN, framdriftForByggeplass, fraSP, etappeForNokkel, pdfTrinn, fjern, leggTil, nokkel, nyEtappe, sortert, synlige, tellingPerSlag, tidsSpenn, vaskEtappe, vaskEtappeListe } from "./framdrift-regn.js";
import { begrensListe, forberedMobilPanel, ryddFramdriftVis, settSkjulTildelte, stoppAvspilling, tegnFramdrift, tegnTidslinje } from "./framdrift-vis.js";
import { LAG_ID as TRP_BLIKK_LAG } from "./framdrift-plukk.js";
import { forberedKilder, nullstillKilder } from "./framdrift-kilde.js";
import { varsel } from "./varsel.js";
import { lastFerdig, ryddFarger as ryddFerdigFarger, ryddFerdig, tegnRapport } from "./ferdig.js";
// Stempel-hjelperen for angre bor hos støpeplanen (samme listeform, samme fletting)
import { settListeStemplet } from "./stopeplan-regn.js";
import { bekreft } from "./sporsmal.js";
import { byttIObjekter } from "./bytt-regn.js";

const SP_MAPPE = "Framdriftsplan";
let spStatus = "av", lagreTid = 0;
// Teller hver lokale endring, så svaret fra en lagring vet om brukeren rakk å
// endre noe mens forespørselen var ute (da må det lagres én gang til).
let endringNr = 0;
S.framdrift = S.framdrift || [];

function lsNokkel() { return "storm-ifc-framdrift::" + S.fileName; }
function spFil() { return S.fileName + ".framdrift.json"; }
function mittNavn() {
  try { const acc = S.msalApp && S.msalApp.getActiveAccount(); return (acc && (acc.name || acc.username)) || ""; }
  catch (_) { return ""; }
}
function lesLokalt() {
  try { return vaskEtappeListe(JSON.parse(localStorage.getItem(lsNokkel()) || "[]")); } catch (_) { return []; }
}
function lagreLokalt() {
  try { localStorage.setItem(lsNokkel(), JSON.stringify(vaskEtappeListe(S.framdrift))); } catch (_) {}
}
// Skriving samles (navnet skrives tegn for tegn); lokalt lagres det med en gang.
export function lagre() {
  endringNr++;
  lagreLokalt();
  clearTimeout(lagreTid);
  lagreTid = setTimeout(skrivSp, 600);
}
// 🤝 Samtidig redigering (30.11, del 1): grunnlinjen er planen slik den lå i
// SharePoint sist vi leste eller skrev den. Med grunnlinje flettes hvert trinn
// felt for felt (samtidig.js, samme regler som Storm Prosjekter) og 3D-
// objektene som mengde: det du la til og det de la til står begge. Uten
// grunnlinje (første lagring i økta uten lesing) som før (flettFramdrift).
let grunnlinje = null, grunnFil = "";
const settGrunnlinje = (liste) => { grunnlinje = vaskEtappeListe(liste || []); grunnFil = S.fileName || ""; };
const minGrunnlinje = () => (grunnFil === (S.fileName || "") ? grunnlinje : null);
async function skrivSp() {
  if (!spPaalogget()) { spStatus = "av"; visLagring(); return; }
  const forFil = S.fileName;
  const sendtNr = endringNr;
  const start = minGrunnlinje();
  const res = await spSkriv(SP_MAPPE, spFil(), vaskEtappeListe(S.framdrift), (e) => String(e && e.id || ""),
    start ? { samtidig: { start, oppsett: REGLER.framdrift } } : { flett: flettFramdrift });
  if (S.fileName !== forFil) return;
  spStatus = res.ok ? "ok" : "feil";
  if (res.ok && res.liste) settGrunnlinje(res.liste);
  if (res.ok && res.konflikter && res.konflikter.length) {
    const av = (id) => { const e = (res.server || []).find(x => x && x.id === id); return (e && e.endretAv) || ""; };
    KF.behandle("framdrift", forFil, res.konflikter, { interaktiv: false, hvem: av(res.konflikter[0].id), dokument: t("Framdriftsplan"),
      navn: (k) => { const e = (S.framdrift || []).find(x => x.id === k.id); return (e ? e.nr + " " + e.navn + " – " : "") + k.felt; } });
  }
  if (res.ok && res.liste) {
    // Svaret ERSTATTER IKKE lista. Slettet brukeren et trinn (eller trykket
    // Ctrl+Z) mens forespørselen var ute, skrev svaret over det et halvt
    // sekund senere — samme feil som ble sett live i Rigg. Nå flettes svaret
    // med det som ligger her med nyeste `endret`, og ble noe endret etter
    // sendingen, lagres det én gang til.
    S.framdrift = vaskEtappeListe(flettFramdrift(vaskEtappeListe(S.framdrift), vaskEtappeListe(res.liste)));
    lagreLokalt();
    if (endringNr !== sendtNr) { clearTimeout(lagreTid); lagreTid = setTimeout(skrivSp, 600); }
    if (erApen()) tegnPanel();
    tilByggeplassSnart();
    // 📊 Trinn og datoer endrer planen i status-fila til Storm Prosjekter (17.11)
    if (S.ferdigStatusSnart) S.ferdigStatusSnart();
  }
  else visLagring();
}

// 🏗 Steg 7 (17.11): planen går til byggeplassen av seg selv – uten «Storm
// Byggeplass»-trykket. Etter en vellykket lagring, og bare når modellen er
// publisert til en byggeplass (samme prosjektnummer som Storm Byggeplass-
// knappen husker), sendes trinnene til Workeren (POST /sp/framdrift).
// Samlet: 5 sekunder etter siste endring, ikke ett kall per klikk.
// Samme innlogging som Storm Byggeplass-knappen (nøkkel/kort) – ingen nye nøkler.
export const BYGGEPLASS_VENT_MS = 5000;
let bpTid = 0;
function tilByggeplassSnart() {
  clearTimeout(bpTid);
  bpTid = setTimeout(sendTilByggeplass, BYGGEPLASS_VENT_MS);
}
export async function sendTilByggeplass() {
  const fil = S.fileName || "";
  const prosjekt = (S.bpProsjektFor && S.bpProsjektFor(fil)) || "";
  const token = tilgangsNøkkel();
  if (!fil || !/^\d{5}$/.test(prosjekt) || !token || !TJENESTER.worker) return { sendt: false };
  try {
    const r = await fetch(TJENESTER.worker + "/sp/framdrift", {
      method: "POST",
      headers: { "content-type": "application/json", "x-token": token },
      body: JSON.stringify({ prosjekt, ifc: fil, planer: [{ fil, etapper: framdriftForByggeplass(S.framdrift || []) }] })
    });
    return { sendt: r.ok, status: r.status };
  } catch (err) {
    // Ingen dekning: neste lagring prøver igjen, og Storm Byggeplass-knappen tar alt
    console.warn("Framdriften kom ikke til byggeplassen:", err && err.message);
    return { sendt: false };
  }
}
// 🔴 endringsvarsel.js (24.11): sier fra når noen andre har lagret denne fila
(S.delteFiler = S.delteFiler || []).push({ id: "framdrift", navn: "Framdriftsplanen", mappe: SP_MAPPE, fil: spFil, hent: hentFraSp });
async function hentFraSp() {
  if (!spPaalogget()) { spStatus = "av"; return; }
  const forFil = S.fileName;
  const res = await spLes(SP_MAPPE, spFil());
  if (S.fileName !== forFil) return;
  spStatus = (res.status === "ok" || res.status === "tom") ? "ok" : "feil";
  if (spStatus === "ok") {
    S.framdrift = vaskEtappeListe(flettFramdrift(vaskEtappeListe(S.framdrift), vaskEtappeListe(res.liste)));
    settGrunnlinje(res.liste);
    lagreLokalt();
  }
  if (erApen()) tegnPanel();
}
// «Konflikter å avgjøre» → valgene settes på trinnet og lagres
KF.registrer("framdrift", async (ks, valg) => {
  if (ks[0].nokkel && ks[0].nokkel !== S.fileName) throw new Error(t("Åpne modellen planen hører til først."));
  ks.forEach((k, i) => {
    const idx = (S.framdrift || []).findIndex(e => e.id === k.id);
    if (idx < 0) return;
    const ny = smBrukValg(JSON.parse(JSON.stringify(S.framdrift[idx])), { [k.felt]: verdiFor(k, valg[i]) }, REGLER.framdrift.regler);
    ny.endret = new Date().toISOString();
    S.framdrift[idx] = ny;
  });
  S.framdrift = vaskEtappeListe(S.framdrift);
  lagre();
  if (erApen()) tegnPanel();
});
function lagringsTekst() {
  if (spStatus === "ok") return t("Lagres i SharePoint — alle med tilgang ser det samme.");
  if (spStatus === "feil") return t("Får ikke kontakt med SharePoint. Lagres bare på denne maskinen inntil videre.");
  return t("Lagres bare på denne maskinen. Trykk på den røde prikken øverst til høyre og logg inn for å dele med de andre.");
}
function visLagring() { const el = $("fpLagring"); if (el) el.textContent = lagringsTekst(); }

// ═══════════ ↩ ANGRE (Ctrl+Z / Ctrl+Y) ═══════════
// Øyeblikksbildet er hele lista før og etter. Det settes tilbake gjennom
// settListeStemplet: det som endres får ferskt `endret`, og et trinn som
// skal bort blir en gravstein. Uten stempelet vant SharePoint-flettingen
// tilbake med den nyere utgaven, og angringen forsvant ved neste lagring.
// Trinn fra Storm Prosjekter (steg 7): bare objektene (og nummeret) settes
// tilbake – navn og datoer kommer fra Storm Prosjekter og angres aldri her.
export function spTilbake(maal, naa) {
  const nå = vaskEtappeListe(naa), mål = vaskEtappeListe(maal);
  const ut = mål.map(m => {
    const n = nå.find(x => x.id === m.id);
    if (n && n.slettet && (fraSP(m) || m.kilde)) return n;               // slettet i Storm Prosjekter
    if (n && fraSP(n)) return Object.assign({}, n, { objekter: m.slettet ? n.objekter : m.objekter, nr: m.slettet ? n.nr : m.nr });
    return m;
  });
  // Et sp-trinn som ikke fantes i øyeblikksbildet (kom fra Storm Prosjekter
  // etterpå) skal ikke bli en gravstein av en angring
  for (const n of nå) if (fraSP(n) && !mål.some(m => m.id === n.id)) ut.push(n);
  return ut;
}
function settTilbake(maal) {
  maal = spTilbake(maal, S.framdrift);
  S.framdrift = vaskEtappeListe(settListeStemplet(vaskEtappeListe(maal), new Date().toISOString(), vaskEtappeListe(S.framdrift)));
  // Velgemodus for et trinn som ikke finnes lenger, gir ingen mening
  if (velger && !synlige(S.framdrift).some(e => e.id === velger.etappeId)) avsluttVelg(false);
  sisteMelding = "";
  lagre();
  tegnPanel();   // tegner også glideren og modellen (oppdaterVis)
}
function medAngre(tekst, foer) {
  if (!S.pushAngre) return;
  const etter = vaskEtappeListe(S.framdrift);
  S.pushAngre({ tekst, angre: () => settTilbake(foer), gjenopprett: () => settTilbake(etter) });
}

// ═══════════════════════ ETAPPENE ═══════════════════════
export function endreEtappe(id, endring) {
  // Låst for trinn fra Storm Prosjekter: navn, datoer og farge endres der
  const gml = vaskEtappeListe(S.framdrift).find(e => e.id === id);
  if (fraSP(gml)) {
    endring = Object.assign({}, endring);
    for (const k of ["navn", "dato", "slutt", "farge", "kilde", "jobb", "fag", "status", "spEndret"]) delete endring[k];
    if (!Object.keys(endring).length) return;
  }
  const foer = vaskEtappeListe(S.framdrift);
  const naa = new Date().toISOString();
  S.framdrift = vaskEtappeListe(S.framdrift).map(e =>
    e.id === id ? vaskEtappe(Object.assign({}, e, endring, { endret: naa, av: mittNavn() })) : e);
  lagre();
  medAngre("Trinn endret", foer);
}
// 🔁 «Bytt til de nye» (forslag 10A, 03.11): gamle takplate-/blikk-nøkler i
// trinnene byttes med de nye på samme sted (kart: gammel → ny | null = ut).
// Returnerer { n (trinn endret), foer, etter }. Angreposten lager ferdig.js —
// én post for planen OG ferdigmeldingene (S.framdriftSettTilbake).
export function byttObjekterIPlan(kart) {
  const foer = vaskEtappeListe(S.framdrift);
  const naa = new Date().toISOString();
  let n = 0;
  S.framdrift = vaskEtappeListe(S.framdrift).map(e => {
    if (!e || e.slettet) return e;
    const r = byttIObjekter(e.objekter, kart);
    if (!r.endret) return e;
    n++;
    return vaskEtappe(Object.assign({}, e, { objekter: r.objekter, endret: naa, av: mittNavn() }));
  });
  if (n) { lagre(); tegnPanel(); }
  return { n, foer, etter: vaskEtappeListe(S.framdrift) };
}
S.framdriftByttObjekter = byttObjekterIPlan;
S.framdriftSettTilbake = (liste) => settTilbake(liste);

export function leggTilEtappe() {
  const foer = vaskEtappeListe(S.framdrift);
  const e = nyEtappe(S.framdrift);
  e.av = mittNavn();
  S.framdrift = vaskEtappeListe(S.framdrift).concat([e]);
  lagre(); tegnPanel();
  medAngre("Nytt trinn", foer);
  return e;
}
export function slettEtappe(id) {
  // Trinn fra Storm Prosjekter slettes der (aktiviteten), ikke her
  if (fraSP(vaskEtappeListe(S.framdrift).find(e => e.id === id))) return;
  const foer = vaskEtappeListe(S.framdrift);
  const naa = new Date().toISOString();
  S.framdrift = vaskEtappeListe(S.framdrift).map(e => e.id === id ? { id, slettet: true, endret: naa } : e);
  lagre(); tegnPanel();
  medAngre("Trinn slettet", foer);
}
export function tomEtappe(id) {
  const foer = vaskEtappeListe(S.framdrift);
  S.framdrift = fjern(S.framdrift, id, null, new Date().toISOString());
  sisteMelding = ""; lagre(); tegnPanel();
  medAngre("Trinn tømt", foer);
}

// ═══════════════════════ UTVALGET ═══════════════════════
// Rigg har ikke flervalg i resten av appen — det holdes her mens modusen er på.
const riggUtvalg = new Set();
// 📌 Markeringer valgt i «Legg til» (comment-id). Uthevet med blå boble.
const markUtvalg = new Set();
function markEffekt() {
  const m = new Set([...markUtvalg].map(String));
  for (const s of markerGroup.children) {
    const paa = m.has(String(s.userData.commentId));
    if (paa && !s.userData.fpValgMat) {
      s.userData.fpValgOrig = s.material;
      s.userData.fpValgMat = s.material.clone();
      s.userData.fpValgMat.color.set(0x3b82f6);
      s.material = s.userData.fpValgMat;
    } else if (!paa && s.userData.fpValgMat) {
      if (s.material === s.userData.fpValgMat) s.material = s.userData.fpValgOrig;
      s.userData.fpValgMat.dispose();
      delete s.userData.fpValgMat; delete s.userData.fpValgOrig;
    }
  }
}
S.riggFlervalg = riggUtvalg;          // rigg-vis.js maler dem blå (valgt)
// Alt som er valgt akkurat nå, som nøkler { k, gid? }.
export function valgteObjekter() {
  // «Legg til»: det som allerede ligger i et trinn, kan ikke legges inn på
  // nytt. «Fjern»: bare det som ligger i DETTE trinnet kan tas ut (Emil 01.10).
  return valgteRaa().filter(o => tillatt(o.k));
}
// 📊 Utvalget uten trinn-filteret — ferdigmeldingen (ferdig.js) bruker det
S.framdriftValgteRaa = () => valgteRaa();
function valgteRaa() {
  const ut = [];
  const ider = (S.multiSel && S.multiSel.size) ? [...S.multiSel.keys()] : (S.currentPropID != null ? [S.currentPropID] : []);
  for (const n of ider.map(Number).filter(n => n > 0)) {
    const m = metaFor(n);
    const o = { k: nokkel("id", n) };
    if (m && m.globalId) o.gid = m.globalId;
    ut.push(o);
  }
  for (const l of ekstraLagSom("valgte")) {
    if (!l.flervalg) continue;
    // Generert blikk og TRP-plater (framdrift-plukk.js): id-ene er hele nøkler
    // …og isolasjonen under betonggulvet (sw:gulv-iso, bare i velgemodusen — Emil 02.11)
    if (l.id === TRP_BLIKK_LAG) { for (const k of l.valgte()) if (/^(tak|blikk):/.test(k) || k === "sw:gulv-iso") ut.push({ k }); continue; }
    if (l.id !== "sw" && l.id !== "tak") continue;
    for (const id of l.valgte()) { const k = nokkel(l.id, id); if (k) ut.push({ k }); }
  }
  const mat = new Set([...(S.multiSelMat || [])]);
  if (S.materiellValgtId) mat.add(S.materiellValgtId);
  for (const id of mat) { const k = nokkel("mat", id); if (k) ut.push({ k }); }
  for (const id of riggUtvalg) { const k = nokkel("rigg", id); if (k) ut.push({ k }); }
  for (const id of markUtvalg) { const k = nokkel("mark", id); if (k) ut.push({ k }); }
  const sett = new Set();
  return ut.filter(o => o.k && !sett.has(o.k) && sett.add(o.k));
}
// Hva velgemodusen kan ta med akkurat nå
function tillatt(k) {
  // 📊 Ferdigmeld-modusen: alt som kan bygges (ikke materiell, rigg, markeringer)
  if (velger && velger.ferdig != null) return /^(id|sw|tak|blikk):/.test(String(k || ""));
  if (velger && velger.fjern) { const e = etappeForNokkel(S.framdrift, k); return !!e && e.id === velger.etappeId; }
  return !tildelt(k);
}
// Ligger objektet allerede i et trinn?
export function tildelt(k) { return !!etappeForNokkel(S.framdrift, k); }

let sisteMelding = "";
// «Fjern»: ta utvalget ut av trinnet igjen (feiltrykk, eller det hører til et annet trinn)
export function fjernValgteFra(id) {
  const ut = valgteObjekter().map(o => o.k);
  if (!ut.length) return 0;
  const foer = vaskEtappeListe(S.framdrift);
  S.framdrift = fjern(S.framdrift, id, ut, new Date().toISOString())
    .map(e => e.id === id ? Object.assign(e, { av: mittNavn() }) : e);
  const e = synlige(S.framdrift).find(x => x.id === id);
  sisteMelding = tn(ut.length, "{0} objekt tatt ut av {1}.", "{0} objekter tatt ut av {1}.", e ? e.navn : "");
  lagre();
  medAngre("Tatt ut av trinn", foer);
  return ut.length;
}
export function leggValgteTil(id) {
  const nye = valgteObjekter();
  if (!nye.length) return 0;
  const foer = vaskEtappeListe(S.framdrift);
  const r = leggTil(S.framdrift, id, nye, new Date().toISOString());
  S.framdrift = r.liste.map(e => e.id === id ? Object.assign(e, { av: mittNavn() }) : e);
  const e = synlige(S.framdrift).find(x => x.id === id);
  sisteMelding = r.flyttet
    ? tn(r.lagtTil, "{0} objekt lagt i {1}. Det er flyttet fra et annet trinn.", "{0} objekter lagt i {1}. {2} av dem er flyttet fra et annet trinn.", e ? e.navn : "", r.flyttet)
    : tn(r.lagtTil, "{0} objekt lagt i {1}.", "{0} objekter lagt i {1}.", e ? e.navn : "");
  lagre();
  if (r.lagtTil) medAngre("Lagt til i trinn", foer);
  // ✍️ 6C: tilby å gjøre det samme i de andre etasjene
  const ifcIder = nye.filter(o => /^id:/.test(o.k)).map(o => Number(o.k.slice(3)));
  if (r.lagtTil && ifcIder.length && !fraSP(e)) foreslåGjenta(id, ifcIder);
  return r.lagtTil;
}

// ═══════════ ✍️ 6C · GJENTA FOR ALLE ETASJER (runde 5, Emil 23.11) ═══════════
// Etter «Legg til» finnes de tilsvarende elementene (samme type og profil, samme
// sted i plan ±30 cm) i de andre etasjene. Panelet viser én rad per etasje med
// treff; «Gjenta på N etasjer» lager ett nytt trinn per etasje med dem.
let gjenta = null;   // { etappeId, rader: [{ etasje, navn, ids, mangler, på }] }
const GJENTA_TOL_M = 0.3;
async function foreslåGjenta(etappeId, ider) {
  try {
    const H = await import("./etasje-hjelp.js");
    const u = await H.beskriv(ider);
    if (!u.elementer.length || u.etasjer.length < 2) return;
    const alle = await H.beskrivAlle();
    const tol = GJENTA_TOL_M / (S.enhetSkala || 1);
    const res = tilsvarende(u.elementer, alle.elementer, tol);
    if (!res.length) return;
    const fraNavn = (u.etasjer[u.elementer[0].etasje] || {}).navn || "";
    gjenta = { etappeId, fraNavn, rader: res.map(x => ({ etasje: x.etasje, navn: (u.etasjer[x.etasje] || {}).navn || String(x.etasje + 1), ids: x.ids, mangler: x.mangler, på: true })) };
    if (erApen()) tegnPanel();
  } catch (err) { console.warn("Fant ikke tilsvarende i andre etasjer:", err && err.message); }
}
function gjentaHtml() {
  if (!gjenta) return "";
  const e = synlige(S.framdrift).find(x => x.id === gjenta.etappeId);
  if (!e) { gjenta = null; return ""; }
  const n = gjenta.rader.filter(r => r.på).length;
  return '<div class="fp-gjenta"><b>' + esc(t("Gjenta handlingen")) + '</b>' +
    '<p class="set-hjelp" style="margin:2px 0 6px">' + esc(t("Samme elementer i de andre etasjene – ett nytt trinn per etasje.")) + '</p>' +
    gjenta.rader.map((r, i) => '<label class="fp-gj-rad"><input type="checkbox" data-gj="' + i + '"' + (r.på ? " checked" : "") + '> ' +
      esc(t("{0} · {1} elementer → nytt trinn", r.navn, r.ids.length)) + (r.mangler ? ' <span class="hint">' + esc(t("({0} fant ingen match)", r.mangler)) + '</span>' : "") + '</label>').join("") +
    '<div class="prop-actions"><button id="fpGjentaNei">' + esc(t("Nei takk")) + '</button>' +
    '<button id="fpGjentaJa" class="primary"' + (n ? "" : " disabled") + '>' + esc(n === 1 ? t("Gjenta på 1 etasje") : t("Gjenta på {0} etasjer", n)) + '</button></div></div>';
}
function koblGjenta(body) {
  if (!gjenta) return;
  body.querySelectorAll("[data-gj]").forEach(c => c.onchange = () => { gjenta.rader[Number(c.dataset.gj)].på = c.checked; tegnPanel(); });
  if ($("fpGjentaNei")) $("fpGjentaNei").onclick = () => { gjenta = null; tegnPanel(); };
  if ($("fpGjentaJa")) $("fpGjentaJa").onclick = () => utforGjenta();
}
export function utforGjenta() {
  if (!gjenta) return 0;
  const kilde = synlige(S.framdrift).find(x => x.id === gjenta.etappeId);
  if (!kilde) { gjenta = null; return 0; }
  const foer = vaskEtappeListe(S.framdrift);
  const naa = new Date().toISOString();
  let n = 0;
  for (const r of gjenta.rader.filter(x => x.på)) {
    const ny = nyEtappe(S.framdrift, naa);
    ny.navn = (gjenta.fraNavn && kilde.navn.includes(gjenta.fraNavn) ? kilde.navn.replace(gjenta.fraNavn, r.navn) : kilde.navn + " – " + r.navn).slice(0, 80);
    ny.farge = kilde.farge; ny.av = mittNavn();
    S.framdrift = vaskEtappeListe(S.framdrift).concat([ny]);
    S.framdrift = leggTil(S.framdrift, ny.id, r.ids.map(id => ({ k: nokkel("id", id), gid: (metaFor(id) || {}).globalId || "" })), naa).liste;
    n++;
  }
  gjenta = null;
  if (n) { sisteMelding = tn(n, "{0} nytt trinn laget.", "{0} nye trinn laget."); lagre(); medAngre("Gjentatt i andre etasjer", foer); }
  tegnPanel();
  return n;
}
S._framdriftGjenta = () => gjenta;
export function _settGjenta(g) { gjenta = g; }

// ═══════════ ✍️ 5C · TRINN PER ETASJE MED FORHÅNDSVISNING (runde 5) ═══════════
// «Lag trinn per etasje» farger modellen etasje for etasje (samme farger som
// trinnene får). Forslagene kan slås sammen. «Bruk» lager trinnene med
// elementene i. Avbryt rører ingenting.
let perEtasje = null;   // [{ navn, ids }]
export async function startPerEtasje() {
  const H = await import("./etasje-hjelp.js");
  const l = await H.etasjer();
  if (!l.length) { varsel(t("Fant ingen etasjer i modellen.")); return; }
  const alle = new Set(); l.forEach(e => e.ids.forEach(id => alle.add(id)));
  try { await sikreMeta(() => alle); } catch (_) { /* uten meta telles alt */ }
  perEtasje = trinnPerEtasje(l, (id) => !ikkeTell((metaFor(id) || {}).typeName));
  if (!perEtasje.length) { perEtasje = null; varsel(t("Fant ingen elementer i etasjene.")); return; }
  visPerEtasje();
  tegnPanel();
}
async function visPerEtasje() {
  const H = await import("./etasje-hjelp.js");
  if (!perEtasje) { H.fjernOverlay(); return; }
  const start = nesteNrFra();
  H.visOverlay(perEtasje.map((f, i) => ({ ids: f.ids, farge: fargeForNr(start + i) })));
}
const nesteNrFra = () => synlige(S.framdrift).reduce((m, e) => Math.max(m, e.nr), 0) + 1;
const FARGER5 = ["#2f6fdb", "#7c4dcc", "#f08a24", "#14a3a3", "#c2388a"];
const fargeForNr = (nr) => FARGER5[(Math.max(1, nr) - 1) % FARGER5.length];
function perEtasjeHtml() {
  const start = nesteNrFra();
  return '<div class="fp-peretasje"><b>' + esc(t("Lag trinn per etasje")) + '</b>' +
    '<p class="set-hjelp" style="margin:2px 0 6px">' + esc(t("Modellen er farget per forslag. Slå sammen etasjer som skal være ett trinn, og trykk «Bruk».")) + '</p>' +
    perEtasje.map((f, i) => '<div class="fp-pe-rad"><span class="fp-sp-farge" style="background:' + fargeForNr(start + i) + '"></span>' +
      '<span class="fp-pe-navn">' + esc((start + i) + " · " + f.navn) + '</span><span class="hint">' + esc(t("{0} elementer", f.ids.length)) + '</span>' +
      (i < perEtasje.length - 1 ? '<button class="lenke" data-pe-slaa="' + i + '" title="' + esc(t("Slå sammen med neste")) + '">⤓ ' + esc(t("slå sammen")) + '</button>' : "") + '</div>').join("") +
    '<div class="prop-actions"><button id="fpPeAvbryt">' + esc(t("Avbryt")) + '</button>' +
    '<button id="fpPeBruk" class="primary">' + esc(t("Bruk")) + '</button></div></div>';
}
function koblPerEtasje(body) {
  body.querySelectorAll("[data-pe-slaa]").forEach(b => b.onclick = () => { perEtasje = slåSammen(perEtasje, Number(b.dataset.peSlaa)); visPerEtasje(); tegnPanel(); });
  if ($("fpPeAvbryt")) $("fpPeAvbryt").onclick = () => { perEtasje = null; visPerEtasje(); tegnPanel(); };
  if ($("fpPeBruk")) $("fpPeBruk").onclick = () => brukPerEtasje();
}
export function brukPerEtasje() {
  if (!perEtasje) return 0;
  const foer = vaskEtappeListe(S.framdrift);
  const naa = new Date().toISOString();
  let flyttet = 0;
  for (const f of perEtasje) {
    const ny = nyEtappe(S.framdrift, naa);
    ny.navn = f.navn.slice(0, 80); ny.av = mittNavn();
    S.framdrift = vaskEtappeListe(S.framdrift).concat([ny]);
    const r = leggTil(S.framdrift, ny.id, f.ids.map(id => ({ k: nokkel("id", id), gid: (metaFor(id) || {}).globalId || "" })), naa);
    S.framdrift = r.liste; flyttet += r.flyttet || 0;
  }
  const n = perEtasje.length;
  perEtasje = null; visPerEtasje();
  sisteMelding = tn(n, "{0} trinn laget per etasje.", "{0} trinn laget per etasje.") + (flyttet ? " " + t("{0} elementer ble flyttet fra andre trinn.", flyttet) : "");
  lagre(); medAngre("Trinn per etasje", foer); tegnPanel();
  return n;
}
S._framdriftPerEtasje = () => perEtasje;

// ═══════════ «LEGG TIL»: VELGEMODUSEN (som støpeplanen) ═══════════
// Hvert trykk i modellen legger til eller tar bort (shift-dra for mange).
// Panelet blir stående; «Ferdig» legger utvalget i etappen, «Avbryt» eller Esc
// lar etappen være. Rigg-objektene kommer via kroken under.
let velger = null;
let forrigeKroker = null;     // støpeplanens kroker, tilbake når modusen avsluttes
export const velgerEtappe = () => (velger ? velger.etappeId : null);
export const velgerFjerner = () => !!(velger && velger.fjern);
S.framdriftVelger = () => !!velger;
S.riggIVelgModus = null;
S.materiellIVelgModus = null;

function velgBar() {
  let el = $("fpVelgBar");
  if (!el) { el = document.createElement("div"); el.id = "fpVelgBar"; el.className = "st-velgbar fp-velgbar"; document.body.appendChild(el); }
  return el;
}
function tegnVelgBar() {
  const el = velgBar();
  if (!velger) { el.style.display = "none"; el.innerHTML = ""; return; }
  const n = valgteObjekter().length;
  if (velger.ferdig != null) {
    // 📊 Ferdigmeld / Ikke ferdig (Emil 02.11: «trykk Ferdigmeld → marker alt → Ferdig»)
    el.style.display = "flex";
    el.innerHTML =
      '<span class="st-velg-farge" style="background:' + (velger.ferdig ? "var(--ok)" : "var(--muted)") + '"></span>' +
      '<span class="st-velg-tekst"><b>' + esc(velger.ferdig ? t("Ferdigmeld") : t("Ikke ferdig")) + "</b><br>" +
        esc(velger.ferdig ? t("Trykk på det som er ferdig — elementer, SW-elementer, betonggulv og isolasjon, takplater og blikk. Shift + dra for mange på en gang. Trykk Lagre når du er ferdig.")
          : t("Trykk på det som likevel ikke er ferdig. Shift + dra for mange på en gang. Trykk Lagre når du er ferdig.")) + "</span>" +
      '<span class="st-velg-ant">' + esc(t("{0} valgt", n)) + "</span>" +
      // Emil 02.11: «Lagre», ikke «Ferdig» — det sto «Ferdig» og «Ferdigmeld» ved siden av hverandre
      '<button id="fpVelgFerdig" class="primary"' + (n ? "" : " disabled") + ">" + esc(t("Lagre")) + "</button>" +
      '<button id="fpVelgAvbryt">' + esc(t("Avbryt")) + "</button>";
    $("fpVelgFerdig").onclick = () => avsluttVelg(true);
    $("fpVelgAvbryt").onclick = () => avsluttVelg(false);
    if (S.ferdigVelgEndret) S.ferdigVelgEndret();
    return;
  }
  const e = synlige(S.framdrift).find(x => x.id === velger.etappeId);
  el.style.display = "flex";
  el.innerHTML =
    '<span class="st-velg-farge" style="background:' + esc(e ? e.farge : "#888") + '"></span>' +
    '<span class="st-velg-tekst"><b>' + esc(velger.fjern ? t("Ta ut av {0}", e ? e.navn : "") : t("Legg til i {0}", e ? e.navn : "")) + "</b><br>" +
      esc(velger.fjern
        ? t("Trykk på det som skal ut av trinnet. Bare det som ligger i trinnet kan velges; det som ligger i andre trinn er skjult. Shift + dra for mange på en gang.")
        : t("Trykk på det som skal med — elementer, SW, takplater, blikk, rigg, materiell og markeringer. Det som allerede ligger i et trinn, er skjult. Shift + dra for mange på en gang.")) + "</span>" +
    '<span class="st-velg-ant">' + esc(t("{0} valgt", n)) + "</span>" +
    '<button id="fpVelgFerdig" class="primary"' + (n ? "" : " disabled") + ">" + esc(t("Lagre"))  /* forslag 9 (02.11): samme ord i alle markeringsmoduser */ + "</button>" +
    '<button id="fpVelgAvbryt">' + esc(t("Avbryt")) + "</button>";
  $("fpVelgFerdig").onclick = () => avsluttVelg(true);
  $("fpVelgAvbryt").onclick = () => avsluttVelg(false);
}
// 📊 Rapport-fanen: «Ferdigmeld» (ferdig = true) eller «Ikke ferdig» (false)
export function startFerdigVelg(ferdig) { startVelg(null, false, ferdig !== false); }
S.startFerdigVelg = startFerdigVelg;
S.ferdigVelgAktiv = () => !!(velger && velger.ferdig != null);
export function startVelg(etappeId, fjernModus, ferdigModus) {
  if (velger) avsluttVelg(false);
  if (S.avsluttVelgModus && S.velgModusAktiv) S.avsluttVelgModus();     // støpeplanens modus
  velger = { etappeId, fjern: !!fjernModus, ferdig: typeof ferdigModus === "boolean" ? ferdigModus : null };
  S.velgModusAktiv = true;
  riggUtvalg.clear();
  S.materiellIVelgModus = (id) => { if (!tillatt(nokkel("mat", id))) return; veksleMateriellIUtvalg(id); tegnVelgBar(); };
  S.velgModusBlokkert = (k) => !tillatt(k);
  markUtvalg.clear();
  S.markeringIVelgModus = (id) => {
    if (!tillatt(nokkel("mark", id))) return;
    if (markUtvalg.has(id)) markUtvalg.delete(id); else markUtvalg.add(id);
    markEffekt(); tegnVelgBar();
  };
  S.riggIVelgModus = (riggId) => {
    if (!tillatt(nokkel("rigg", riggId))) return;
    if (riggUtvalg.has(riggId)) riggUtvalg.delete(riggId); else riggUtvalg.add(riggId);
    if (S.oppdaterRiggValg) S.oppdaterRiggValg();
    tegnVelgBar();
  };
  // Krokene elements.js kaller i velgemodus er støpeplanens til vanlig —
  // de lånes mens denne modusen er på, og gis tilbake etterpå.
  forrigeKroker = { o: S.velgModusOppdater, a: S.avsluttVelgModus };
  S.velgModusOppdater = () => tegnVelgBar();
  S.avsluttVelgModus = () => avsluttVelg(false);
  sisteMelding = "";
  tegnVelgBar(); tegnPanel();
}
export function avsluttVelg(medTil) {
  if (!velger) return 0;
  const id = velger.etappeId;
  const ferdigModus = velger.ferdig;
  const n = !medTil ? 0 : ferdigModus != null ? (S.ferdigMeld ? S.ferdigMeld(ferdigModus) : 0)
    : velger.fjern ? fjernValgteFra(id) : leggValgteTil(id);
  velger = null;
  S.velgModusAktiv = false;
  S.riggIVelgModus = null;
  S.materiellIVelgModus = null;
  S.velgModusBlokkert = null;
  S.markeringIVelgModus = null;
  markUtvalg.clear(); markEffekt();
  if (forrigeKroker) { S.velgModusOppdater = forrigeKroker.o; S.avsluttVelgModus = forrigeKroker.a; forrigeKroker = null; }
  riggUtvalg.clear();
  if (S.oppdaterRiggValg) S.oppdaterRiggValg();
  // Utvalget var modusens arbeidsliste — det skal ikke henge igjen etterpå
  clearSelection();
  tegnVelgBar(); tegnPanel();
  return n;
}
window.addEventListener("keydown", (ev) => {
  if (velger && ev.key === "Escape") { ev.stopPropagation(); avsluttVelg(false); }
}, true);
// Telleren følger utvalget uten at hele panelet tegnes på nytt
window.addEventListener("pointerup", () => setTimeout(() => { if (velger) tegnVelgBar(); }, 0));
window.addEventListener("keyup", () => setTimeout(() => { if (velger) tegnVelgBar(); }, 0));

// ═══════════════════════ LOGOEN PÅ PDF-EN ═══════════════════════
// Samme mønster som støpeplanen og riggplanen: eget valg, rapportens som
// reserve (null), "" = ingen logo. Originalbildet fra SharePoint (Logoer).
export function framdriftLogoFil() {
  const v = S.settings && S.settings.framdriftLogo;
  // 🗂 Ikke valgt / «Prosjektets logo»: logoen fra Prosjektinfo (Innstillinger)
  if (erStandardLogo(v)) return S.standardLogoFil ? S.standardLogoFil() : ((S.settings && S.settings.rapLogo) || "");
  return String(v);
}
S.framdriftLogoFil = framdriftLogoFil;
let logoListe = null;
async function fyllLogo(velg) {
  if (!velg) return;
  const valgt = framdriftLogoFil();
  const vis = erStandardLogo(S.settings && S.settings.framdriftLogo) ? PROSJEKT_LOGO : valgt;
  const opt = (verdi, tekst) => { const o = document.createElement("option"); o.value = verdi; o.textContent = tekst; return o; };
  velg.innerHTML = "";
  velg.appendChild(opt(PROSJEKT_LOGO, t("Prosjektets logo") + (valgt && vis === PROSJEKT_LOGO ? " (" + ryddLogonavn(valgt) + ")" : "")));
  velg.appendChild(opt("", t("Ingen logo")));
  if (valgt) velg.appendChild(opt(valgt, ryddLogonavn(valgt)));
  velg.value = vis;
  if (!spPaalogget()) return;
  if (!logoListe) logoListe = hentLogoer().catch(() => []);
  const liste = await logoListe;
  if (!liste.length) { logoListe = null; return; }
  if (!velg.isConnected) return;
  for (const l of liste) if (l.fil !== valgt) velg.appendChild(opt(l.fil, ryddLogonavn(l.fil)));
  velg.value = vis;
}

// ═══════════════════════ PANELET ═══════════════════════
function erApen() { const p = $("framdriftPanel"); return !!(p && p.classList.contains("open")); }
const datoLang = (iso) => { const d = String(iso || "").split("-"); return d.length === 3 ? d[2] + "." + d[1] + "." + d[0] : ""; };
// «1 element», «2 elementer» — entall og flertall på alle språk
const ANTALL = {
  id: (n) => tn(n, "{0} element", "{0} elementer"),
  sw: (n) => tn(n, "{0} SW-element", "{0} SW-elementer"),
  tak: (n) => tn(n, "{0} takplate", "{0} takplater"),
  blikk: (n) => t("{0} blikk", n),
  mat: (n) => t("{0} materiell", n),
  rigg: (n) => t("{0} rigg", n),
  mark: (n) => tn(n, "{0} markering", "{0} markeringer")
};
export function innholdTekst(e) {
  const deler = tellingPerSlag(e).map(x => ANTALL[x.slag] ? ANTALL[x.slag](x.antall) : x.antall + " " + t(SLAG_NAVN[x.slag]).toLowerCase());
  return deler.length ? deler.join(" · ") : t("Ingenting lagt til ennå");
}

// Etter en endring skal fokuset ut av feltet: ble det stående i en avkrysning,
// en liste eller navnefeltet (Enter), gikk Ctrl+Z til nettleserens eget felt
// og ikke til angre-stabelen.
function slippFokus(ev) {
  const el = ev && ev.target;
  if (el && typeof document !== "undefined" && document.activeElement === el && el.blur) el.blur();
}

// 📊 Fanene: «Plan» (trinnene) og «Rapport» (runde 10, ferdig.js)
function faneHtml() {
  const f = S.fpFane === "rapport" ? "rapport" : "plan";
  return '<div class="fp-faner"><button data-fane="plan"' + (f === "plan" ? ' class="aktiv"' : "") + ">📅 " + esc(t("Plan")) + "</button>" +
    '<button data-fane="rapport"' + (f === "rapport" ? ' class="aktiv"' : "") + ">📊 " + esc(t("Rapport")) + "</button></div>";
}
function koblFaner(body) {
  body.querySelectorAll(".fp-faner [data-fane]").forEach(b => b.onclick = () => {
    if (S.fpFane === b.dataset.fane) return;
    if (velger) avsluttVelg(false);
    S.fpFane = b.dataset.fane;
    if (S.fpFane !== "rapport") ryddFerdigFarger();
    tegnPanel();
  });
}

// «7.12.–18.12. (uke 50–51)» – samme form som i Storm Prosjekter
function ukeNr(iso) {
  const d = new Date(iso + "T12:00:00Z"); if (isNaN(d)) return 0;
  const dag = (d.getUTCDay() + 6) % 7; d.setUTCDate(d.getUTCDate() - dag + 3);
  const f = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  return 1 + Math.round(((d - f) / 86400000 - 3 + ((f.getUTCDay() + 6) % 7)) / 7);
}
export function spDatoTekst(e) {
  const kort = (iso) => { const [, m, d] = iso.split("-"); return Number(d) + "." + Number(m) + "."; };
  if (!e.dato) return t("Uten dato");
  const til = e.slutt && e.slutt !== e.dato ? e.slutt : "";
  const u1 = ukeNr(e.dato), u2 = til ? ukeNr(til) : u1;
  return kort(e.dato) + (til ? "–" + kort(til) : "") + " (" + (u2 !== u1 ? t("uke {0}–{1}", u1, u2) : t("uke {0}", u1)) + ")";
}

export function tegnPanel() {
  const body = $("framdriftBody");
  if (!body) return;
  if (S.fpFane === "rapport") {
    body.innerHTML = faneHtml() + '<div id="ferdigBody"></div>';
    koblFaner(body);
    oppdaterVis();
    tegnRapport($("ferdigBody"));
    return;
  }
  const liste = sortert(S.framdrift);
  // Forklaringen står åpen til det finnes trinn — så er den én linje du kan
  // trykke på, og trinnene får plassen (Emil 02.10: panelet var for stort)
  const forklaring = esc(t("Del arbeidet i trinn med dato. Trykk «Legg til» på trinnet og velg det som utføres da — elementer, SW-elementer, takplater, blikk, rigg, materiell og markeringer. Trykk «Ferdig» når du er ferdig. Kom noe med ved en feil, tar «− Fjern» det ut igjen."));
  let html = (liste.length
    ? '<details class="set-hjelp fp-hjelp"><summary>' + esc(t("Slik bruker du framdriftsplanen")) + "</summary>" + forklaring + "</details>"
    : '<p class="set-hjelp" style="margin-top:0">' + forklaring + "</p>") +
    (sisteMelding ? '<p class="set-hjelp" style="color:var(--text)">' + esc(sisteMelding) + "</p>" : "") +
    (perEtasje ? perEtasjeHtml() : "") + gjentaHtml();
  if (liste.length) html += '<label class="set-hjelp fp-vis"><input type="checkbox" id="fpVis"' + (S.framdriftVis !== false ? " checked" : "") + "> " +
    esc(t("Vis framdriften i modellen — dra glideren nederst")) + "</label>" +
    // 🌦 Samme bryter som i Vis vær — været på tidslinja, her og på byggeplassen
    '<label class="set-hjelp fp-vis"><input type="checkbox" id="fpVaer"' + (S.settings && S.settings.vaerPaa ? " checked" : "") + "> " +
    esc(t("Vis været på tidslinja (varsel ved storm, mye regn, sterk vind og frost)")) + "</label>" +
    (S.settings && S.settings.vaerPaa ? '<label class="set-hjelp fp-vis"><input type="checkbox" id="fpVaer3D"' + (S.settings.vaer3D !== false ? " checked" : "") + "> " +
      esc(t("Vis været i 3D (himmel, skyer, regn og snø)")) + "</label>" : "") +
    (tidsSpenn(liste) ? "" : '<p class="hint">' + esc(t("Sett «Fra»-dato på trinnene for å få glideren.")) + "</p>");
  if (!liste.length) html += tomPanelHtml("framdrift", t("Ingen trinn ennå"), t("Lag det første trinnet og gi det Fra–Til-datoer."), { tekst: t("Nytt trinn"), klikk: "#fpNy" });
  html += '<div class="fp-liste" id="fpListe">';
  for (const e of liste) {
    const velgerHer = velgerEtappe() === e.id;
    const sp = fraSP(e);
    html += '<div class="st-etappe fp-etappe' + (sp ? " fp-sp" : "") + '" data-id="' + esc(e.id) + '" style="border-left:4px solid ' + esc(e.farge) + '">' +
      (sp
        // 🔗 Fra Storm Prosjekter: navn, datoer og farge er låst her (steg 7)
        ? '<div class="st-rad"><span class="fp-sp-farge" style="background:' + esc(e.farge) + '"></span>' +
            '<b class="st-nr">' + e.nr + "</b>" +
            '<span class="fp-sp-navn">' + esc(e.navn) + "</span>" +
            '<span class="fp-sp-merke">' + esc(t("Fra Storm Prosjekter")) + "</span></div>" +
          '<div class="st-rad fp-datoer fp-sp-info"><span>' + esc(spDatoTekst(e)) + "</span>" +
            ([e.fag, e.status].filter(Boolean).length ? '<span class="fp-sp-fag">' + esc([e.fag, e.status].filter(Boolean).join(" · ")) + "</span>" : "") + "</div>" +
          '<p class="fp-sp-hjelp">' + esc(t("Endres i Storm Prosjekter → Fremdrift")) + "</p>"
        : '<div class="st-rad">' +
            '<input type="color" class="st-farge" value="' + esc(e.farge) + '" title="' + esc(t("Farge")) + '">' +
            '<b class="st-nr">' + e.nr + "</b>" +
            (erStandardNavn(e.navn) && e.objekter.some(o => /^id:/.test(o.k))
              // ✍️ 9C: grått navneforslag i feltet – Tab tar det
              ? '<input type="text" class="st-navn fp-forslag" maxlength="80" value="" data-std="' + esc(e.navn) + '" placeholder="' + esc(e.navn) + '">'
              : '<input type="text" class="st-navn" maxlength="80" value="' + esc(e.navn) + '">') +
            '<button class="st-slett" title="' + esc(t("Slett trinnet")) + '">' + ikon("slett") + "</button>" +
          "</div>" +
          '<div class="st-rad fp-datoer">' +
            '<label class="fp-dato">' + esc(t("Fra")) + ' <input type="date" class="fp-fra" value="' + esc(e.dato) + '"></label>' +
            '<label class="fp-dato">' + esc(t("Til")) + ' <input type="date" class="fp-til" value="' + esc(e.slutt) + '"></label>' +
          "</div>") +
      '<div class="st-rad st-knapper fp-knapper"><span class="st-innhold">' + esc(innholdTekst(e)) + "</span>" +
        '<button class="st-legg' + (velgerHer && !velgerFjerner() ? " aktiv" : "") + '">' + esc(velgerHer && !velgerFjerner() ? t("Velger …") : t("+ Legg til")) + "</button>" +
        (e.objekter.length ? '<button class="st-fjern' + (velgerHer && velgerFjerner() ? " aktiv" : "") + '" title="' + esc(t("Ta enkeltobjekter ut av trinnet igjen")) + '">' +
          esc(velgerHer && velgerFjerner() ? t("Velger …") : t("− Fjern")) + "</button>" : "") +
        (e.objekter.length ? '<button class="st-tom">' + esc(t("Tøm")) + "</button>" : "") +
        // ✍️ 7B: ferdigmeld alt i trinnet, med dato
        (e.objekter.some(o => /^(id|sw|tak|blikk):/.test(o.k)) ? '<button class="fp-allferdig" title="' + esc(t("Ferdigmeld alt i trinnet")) + '">✓ ' + esc(t("Alt ferdig")) + "</button>" : "") +
      "</div></div>";
  }
  html += "</div>";
  html += '<label class="set-hjelp st-logo">' + esc(t("Logo på PDF")) + ' <select id="fpLogo"></select></label>' +
    '<div class="prop-actions" style="margin-top:10px"><button id="fpNy" class="primary">' + ikon("pluss") + " " + esc(t("Nytt trinn")) + "</button>" +
      (S.modelGroup && !perEtasje ? '<button id="fpPerEtasje" title="' + esc(t("Ett trinn per etasje, med elementene lagt inn – forhåndsvist i modellen")) + '">▦ ' + esc(t("Lag trinn per etasje")) + "</button>" : "") +
      '<button id="fpPdf"' + (pdfTrinn(S.framdrift).length ? "" : " disabled") + ' title="' + esc(t("Én side per trinn: bygget sett fra nord, sør, øst og vest, og det som er nytt i trinnet")) + '">' +
      ikon("lastned") + " " + esc(t("Last ned PDF")) + "</button>" +
      '<button id="fpVideo"' + (pdfTrinn(S.framdrift).length ? "" : " disabled") + ' title="' + esc(t("Kameraet går én gang rundt bygget mens trinnene bygges opp. Lagres i SharePoint, så PDF-en får en QR-kode til videoen.")) + '">' +
      ikon("lastned") + " " + esc(t("Lag video")) + "</button></div>" +
    '<p class="set-hjelp" id="fpLagring">' + esc(lagringsTekst()) + "</p>";
  body.innerHTML = faneHtml() + html;
  koblFaner(body);

  $("fpNy").onclick = () => leggTilEtappe();
  if ($("fpPerEtasje")) $("fpPerEtasje").onclick = () => startPerEtasje();
  koblPerEtasje(body); koblGjenta(body);
  $("fpPdf").onclick = () => lastNedPdf();
  $("fpVideo").onclick = () => lagVideo();
  if ($("fpVis")) $("fpVis").onchange = (ev) => { S.framdriftVis = ev.target.checked; oppdaterVis(); slippFokus(ev); };
  if ($("fpVaer")) $("fpVaer").onchange = (ev) => {
    S.settings.vaerPaa = !!ev.target.checked; writePrefs();
    try { document.dispatchEvent(new CustomEvent("storm-vaer")); } catch (_) {}
    tegnPanel();
  };
  if ($("fpVaer3D")) $("fpVaer3D").onchange = (ev) => {
    S.settings.vaer3D = !!ev.target.checked; writePrefs();
    try { document.dispatchEvent(new CustomEvent("storm-vaer")); } catch (_) {}
    slippFokus(ev);
  };
  fyllLogo($("fpLogo"));
  $("fpLogo").onchange = (ev) => { S.settings.framdriftLogo = fraLogoValg(ev.target.value); writePrefs(); slippFokus(ev); };
  body.querySelectorAll(".fp-etappe").forEach(rad => {
    const id = rad.dataset.id;
    const navnEl = rad.querySelector(".st-navn");
    if (navnEl) {   // ikke på trinn fra Storm Prosjekter (låst)
      navnEl.onchange = (ev) => { if (ev.target.classList.contains("fp-forslag") && !ev.target.value.trim()) return; endreEtappe(id, { navn: ev.target.value }); slippFokus(ev); };
      if (navnEl.classList.contains("fp-forslag")) koblNavneforslag(navnEl, id);
      rad.querySelector(".fp-fra").onchange = (ev) => { endreEtappe(id, { dato: ev.target.value }); tegnPanel(); };
      rad.querySelector(".fp-til").onchange = (ev) => { endreEtappe(id, { slutt: ev.target.value }); tegnPanel(); };
      rad.querySelector(".st-farge").onchange = (ev) => { endreEtappe(id, { farge: ev.target.value }); tegnPanel(); };
    }
    rad.querySelector(".st-legg").onclick = () => { if (velgerEtappe() === id && !velgerFjerner()) avsluttVelg(true); else startVelg(id); };
    const fj = rad.querySelector(".st-fjern");
    if (fj) fj.onclick = () => { if (velgerEtappe() === id && velgerFjerner()) avsluttVelg(true); else startVelg(id, true); };
    const alle = rad.querySelector(".fp-allferdig");
    if (alle) alle.onclick = () => ferdigmeldTrinn(id);
    const tom = rad.querySelector(".st-tom");
    if (tom) tom.onclick = async () => { if (await bekreft(t("Ta alt ut av trinnet?"))) tomEtappe(id); };
    const sl = rad.querySelector(".st-slett");
    if (sl) sl.onclick = async () => {
      const e = synlige(S.framdrift).find(x => x.id === id);
      if (e && await bekreft(t("Slette {0}?", e.navn))) slettEtappe(id);
    };
  });
  begrensListe($("fpListe"));
  oppdaterVis();
}

// ═══════════ ✍️ 9C · NAVNEFORSLAG (runde 5) ═══════════
// Trinn med standardnavn («Trinn 3») og elementer får et grått forslag i
// navnefeltet («Søyler HEB200 2. etasje»). Tab tar forslaget; skriver du selv,
// gjelder det du skriver. Tomt felt = navnet står som før.
const forslagBuffer = new Map();   // etappeId|objekter → forslag
async function forslagFor(e) {
  const ids = e.objekter.filter(o => /^id:/.test(o.k)).map(o => Number(o.k.slice(3)));
  const nokkelF = e.id + "|" + ids.length + "|" + ids.slice(0, 20).join(",");
  if (forslagBuffer.has(nokkelF)) return forslagBuffer.get(nokkelF);
  const H = await import("./etasje-hjelp.js");
  const b = await H.beskriv(ids.slice(0, 2000));
  const f = navnForslag(b.elementer.map(x => ({ typeName: x.typeName, name: x.name, etasje: x.etasjeNavn })));
  forslagBuffer.set(nokkelF, f);
  return f;
}
function koblNavneforslag(inp, id) {
  const e = synlige(S.framdrift).find(x => x.id === id);
  if (!e) return;
  forslagFor(e).then(f => {
    if (!f || !inp.isConnected) return;
    inp.dataset.forslag = f;
    inp.placeholder = f + "   (" + t("Tab for å bruke") + ")";
  }).catch(() => {});
  inp.addEventListener("keydown", (ev) => {
    if (ev.key === "Tab" && !inp.value.trim() && inp.dataset.forslag) {
      ev.preventDefault();
      endreEtappe(id, { navn: inp.dataset.forslag });
      tegnPanel();
    }
  });
}

// ═══════════ ✍️ 7B · FERDIGMELD HELE TRINNET, MED DATO (runde 5) ═══════════
export async function ferdigmeldTrinn(id) {
  const e = synlige(S.framdrift).find(x => x.id === id);
  if (!e || !S.ferdigIkkeFerdig) return;
  const liste = await S.ferdigIkkeFerdig(id);
  const gml = $("fpFerdigBak"); if (gml) gml.remove();
  const bak = document.createElement("div");
  bak.id = "fpFerdigBak"; bak.className = "lip-bak";
  const idag = (() => { const d = new Date(); const p = (n) => String(n).padStart(2, "0"); return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()); })();
  bak.innerHTML = '<div class="lip-d" role="dialog" aria-modal="true"><h2>' + esc(t("Ferdigmeld trinn {0}", e.nr)) + '</h2>' +
    '<p>' + esc(liste.length ? tn(liste.length, "{0} element er ikke ferdigmeldt.", "{0} elementer er ikke ferdigmeldt.") : t("Alt i trinnet er allerede ferdigmeldt.")) + '</p>' +
    (liste.length ? '<label>' + esc(t("Ferdig dato")) + '</label><input type="date" id="fpFerdigDato" max="' + idag + '" value="' + idag + '">' +
      '<p class="lip-liten">' + esc(t("Datoen det ble ferdig – kurven og «dager bak» regnes ut fra den.")) + '</p>' : "") +
    '<div class="lip-kn"><button type="button" id="fpFerdigAvbryt">' + esc(liste.length ? t("Avbryt") : t("Lukk")) + '</button>' +
    (liste.length ? '<button type="button" class="primary" id="fpFerdigOk">' + esc(t("Ferdigmeld {0}", liste.length)) + '</button>' : "") + '</div></div>';
  document.body.appendChild(bak);
  $("fpFerdigAvbryt").onclick = () => bak.remove();
  bak.addEventListener("pointerdown", (ev) => { if (ev.target === bak) bak.remove(); });
  if ($("fpFerdigOk")) $("fpFerdigOk").onclick = () => {
    const dato = $("fpFerdigDato").value || idag;
    bak.remove();
    if (S.ferdigMeldListe) S.ferdigMeldListe(liste, dato > idag ? idag : dato);
  };
}

// 📅 Glideren (trinn 3, js/framdrift-vis.js): på når panelet er åpent og
// avkrysset — men AV mens du velger, ellers kunne du ikke trykke på det som
// ennå ikke er bygget.
function oppdaterVis() {
  // «Legg til»: alt som allerede ligger i et trinn skjules, så det ikke kan
  // markeres på nytt — glideren og tidslinja er av så lenge (Emil 01.10)
  if (velger && erApen() && velger.ferdig != null) {
    // 📊 Ferdigmeld: hele modellen synlig, ingen glider
    stoppAvspilling(); settSkjulTildelte(false); tegnFramdrift(false); tegnTidslinje(false);
    return;
  }
  if (velger && erApen()) {
    stoppAvspilling();
    settSkjulTildelte(true, velger.fjern ? velger.etappeId : null);
    tegnFramdrift(true);
    tegnTidslinje(false);
    return;
  }
  settSkjulTildelte(false);
  // 📊 Rapport-fanen: hele modellen synlig (fargene ligger oppå), ingen glider
  const paa = erApen() && S.framdriftVis !== false && !velger && S.fpFane !== "rapport";
  // 📦 Hvilke bunker som brukes opp, finnes én gang per modell (stålet leses
  // fra modellen) — så tegnes glideren på nytt med bunkene
  if (paa) forberedKilder().then(() => { if (erApen() && S.framdriftVis !== false && !velger) tegnFramdrift(); }).catch(() => {});
  if (!paa) stoppAvspilling();
  tegnFramdrift(paa);
  tegnTidslinje(paa);
}

// 📄 PDF-en (trinn 4, js/framdrift-pdf.js — lastes først ved trykk). Glideren
// slås av mens bildene tegnes, og settes tilbake etterpå.
let lagerPdf = false;
export async function lastNedPdf() {
  if (lagerPdf) return null;
  lagerPdf = true;
  if (velger) avsluttVelg(false);
  stoppAvspilling();
  settSkjulTildelte(false);
  tegnFramdrift(false);
  try {
    const P = await import("./framdrift-pdf.js");
    return await P.lagFramdriftPdf();
  } finally {
    lagerPdf = false;
    oppdaterVis();
  }
}

// 🎞 Videoen (trinn 5, js/framdrift-video.js — lastes først ved trykk)
export async function lagVideo() {
  if (lagerPdf) return null;
  lagerPdf = true;
  if (velger) avsluttVelg(false);
  stoppAvspilling();
  settSkjulTildelte(false);
  tegnFramdrift(false);
  let r = null;
  try {
    const V = await import("./framdrift-video.js");
    r = await V.lagFramdriftVideo();
  } finally {
    lagerPdf = false;
    if (r) sisteMelding = r.url
      ? t("Videoen er lastet ned og lagret i SharePoint. PDF-en får nå en QR-kode til den.")
      : t("Videoen er lastet ned. Logg inn (den røde prikken øverst til høyre) og lag den på nytt for å lagre den i SharePoint — da får PDF-en en QR-kode til den.");
    if (erApen()) tegnPanel(); else oppdaterVis();
  }
  return r;
}

// ═══════════════════════ KROKER ═══════════════════════
S.lastFramdrift = () => {
  ryddFramdriftVis();
  nullstillKilder();
  S.framdrift = lesLokalt();
  sisteMelding = "";
  lastFerdig();          // 📊 ferdigmeldingene for denne modellen
  if (erApen()) tegnPanel();
  hentFraSp();
};
S.ryddFramdrift = () => { if (velger) avsluttVelg(false); ryddFramdriftVis(); ryddFerdig(); S.framdrift = []; };

// 🧭 «Alle verktøy» (forslag 7): gå rett til fanen Plan eller Rapport
S.framdriftVisFane = (f) => {
  if (velger) avsluttVelg(false);
  S.fpFane = f === "rapport" ? "rapport" : "plan";
  if (S.fpFane !== "rapport") ryddFerdigFarger();
  tegnPanel();
  oppdaterVis();
};

på("btnFramdrift", "click", () => {
  const panel = $("framdriftPanel");
  if (panel.classList.contains("open")) { if (velger) avsluttVelg(false); panel.classList.remove("open"); oppdaterVis(); return; }
  if (!S.modelGroup) { varsel(t("Åpne en modell først.")); return; }
  tegnPanel();
  apnePanel("framdriftPanel");
  forberedMobilPanel();   // 📱 mobil: åpner sammenlagt (oppsett B)
  oppdaterVis();
});
// Lukkes panelet på en annen måte (krysset, et annet panel, Esc): velgemodusen av
(() => {
  const p = $("framdriftPanel");
  const MO = (typeof window !== "undefined" && window.MutationObserver) || null;
  if (!p || !MO) return;
  let varApen = p.classList.contains("open");
  new MO(() => {
    const naa = p.classList.contains("open");
    if (naa === varApen) return;
    varApen = naa;
    if (!naa && velger) avsluttVelg(false);
    if (!naa) { ryddFerdigFarger(); oppdaterVis(); }
  }).observe(p, { attributes: true, attributeFilter: ["class"] });
})();
