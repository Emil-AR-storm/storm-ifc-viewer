// 📊 FRAMDRIFTSRAPPORT — KONTORET (runde 10a, Emils valg B 02.11.2026).
//
// Fanen «📊 Rapport» i Framdriftsplan-panelet:
//   · ferdigmelding: velg i 3D (elementer, SW-elementer, takplater, blikk) →
//     «✅ Ferdigmeld valgte». «Ikke ferdig» tar det tilbake (ny post, ikke
//     sletting — hvem som rettet står igjen).
//   · totalen og én linje per elementtype, med en hvit strek der
//     Framdriftsplan sier vi skal være i dag, avvik og ≈ arbeidsdager bak.
//   · S-kurven: planen mot det som faktisk er ferdigmeldt.
//   · modellen farget: grønn ferdig · gul pågår · rød forsinket · grå ikke startet.
//   · fire nedlastinger: INTERN PDF + Excel (plan mot faktisk, alt) og STATUS
//     PDF + Excel (bare % ferdig per type — til mottaker, Emil: «alt det andre
//     bare kommer i veien som støy»).
//
// Lagring som resten av Framdriftsplan: lokalt først, så SharePoint
// (Framdriftsplan/<modell>.ferdig.json), flettet på id med nyeste `endret`.
// Regningen står i ferdig-regn.js. Byggeplassen (10b) melder via innboksen.
import * as THREE from "three";
import { $, S, esc, ikon } from "./state.js";
import { frameHooks, scene } from "./scene.js";
import { t, tn } from "./i18n.js";
import { varsel } from "./varsel.js";
import { flettPaaId, spLastOppStille, spLes, spPaalogget, spSkriv } from "./sp-lager.js";
import { metaFor, sikreMeta } from "./ifcrpc.js";
import { idFor, nokkel, slagFor, synlige } from "./framdrift-regn.js";
import * as F from "./ferdig-regn.js";
import { finnBytter } from "./bytt-regn.js";

const SP_MAPPE = "Framdriftsplan";
let spStatus = "av", lagreTid = 0, endringNr = 0;
S.ferdig = S.ferdig || [];
const lsNokkel = () => "storm-ifc-ferdig::" + S.fileName;
const spFil = () => S.fileName + ".ferdig.json";
function mittNavn() {
  try { const acc = S.msalApp && S.msalApp.getActiveAccount(); return (acc && (acc.name || acc.username)) || ""; }
  catch (_) { return ""; }
}
function lesLokalt() { try { return F.vaskMeldinger(JSON.parse(localStorage.getItem(lsNokkel()) || "[]")); } catch (_) { return []; } }
function lagreLokalt() { try { localStorage.setItem(lsNokkel(), JSON.stringify(F.vaskMeldinger(S.ferdig))); } catch (_) {} }
function lagre() {
  endringNr++;
  lagreLokalt();
  clearTimeout(lagreTid);
  lagreTid = setTimeout(skrivSp, 600);
}
async function skrivSp() {
  if (!spPaalogget()) { spStatus = "av"; return; }
  const forFil = S.fileName, sendtNr = endringNr;
  const res = await spSkriv(SP_MAPPE, spFil(), F.vaskMeldinger(S.ferdig), (m) => String(m && m.id || ""));
  if (S.fileName !== forFil) return;
  spStatus = res.ok ? "ok" : "feil";
  if (res.ok && res.liste) {
    S.ferdig = F.vaskMeldinger(flettPaaId(F.vaskMeldinger(S.ferdig), F.vaskMeldinger(res.liste)));
    lagreLokalt();
    if (endringNr !== sendtNr) { clearTimeout(lagreTid); lagreTid = setTimeout(skrivSp, 600); }
    statusSnart();
  }
  oppdater();
}

// ═══════════ 📊 STATUS TIL STORM PROSJEKTER (17.11) ═══════════
// Rapport-fanens tall som et sammendrag i Framdriftsplan/<modell>.status.json
// (ved siden av .framdrift.json og .ferdig.json). Storm Prosjekter leser den
// i Fremdrift, på Dashbord og i lenken til byggherren. Skrives over hver gang
// (ingen fletting – det er et sammendrag), samlet 3 s etter siste endring, og
// bare når innholdet (uten `oppdatert`) er endret. Krever en åpen modell.
export const STATUS_VENT_MS = 3000;
let statusTid = 0;
const statusSist = new Map();   // modellfil → sist skrevne innhold (uten oppdatert)
export function statusSnart() {
  clearTimeout(statusTid);
  statusTid = setTimeout(() => { skrivStatus().catch(() => {}); }, STATUS_VENT_MS);
}
S.ferdigStatusSnart = statusSnart;
export async function skrivStatus() {
  if (!S.modelGroup || !S.fileName || !spPaalogget()) return { skrevet: false };
  const forFil = S.fileName;
  const r = await beregnHele();   // hele bygget – fagfilteret gjelder bare skjermen og nedlastingene
  if (S.fileName !== forFil) return { skrevet: false };
  const st = F.statusSammendrag(r, { modell: forFil, oppdatert: new Date().toISOString(), av: mittNavn() });
  const n = F.statusNokkel(st);
  let sist = statusSist.get(forFil);
  if (sist === undefined) { try { sist = localStorage.getItem("storm-ifc-status::" + forFil) || ""; } catch (_) { sist = ""; } }
  if (n === sist) return { skrevet: false, uendret: true };
  const res = await spLastOppStille(SP_MAPPE, forFil + ".status.json", JSON.stringify(st), "application/json");
  if (res && res.ok) {
    statusSist.set(forFil, n);
    try { localStorage.setItem("storm-ifc-status::" + forFil, n); } catch (_) {}
    return { skrevet: true, status: st };
  }
  return { skrevet: false };
}
// 🔴 endringsvarsel.js (24.11): sier fra når noen andre har lagret denne fila
(S.delteFiler = S.delteFiler || []).push({ id: "ferdig", navn: "Ferdigmeldingene", mappe: SP_MAPPE, fil: spFil, hent: hentFraSp });
async function hentFraSp() {
  if (!spPaalogget()) { spStatus = "av"; return; }
  const forFil = S.fileName;
  const res = await spLes(SP_MAPPE, spFil());
  if (S.fileName !== forFil) return;
  spStatus = (res.status === "ok" || res.status === "tom") ? "ok" : "feil";
  if (spStatus === "ok") {
    S.ferdig = F.vaskMeldinger(flettPaaId(F.vaskMeldinger(S.ferdig), F.vaskMeldinger(res.liste)));
    lagreLokalt();
  }
  oppdater();
}

// ═══════════ HVA SOM TELLES ═══════════
// Modellens bygningsdeler (IFC) + genererte SW-elementer, takplater og blikk
// som ligger i et trinn eller er ferdigmeldt.
let universBuffer = null, universNokkel = "";
let borte = 0;   // objekter i planen/meldingene som ikke finnes i modellen lenger
let borteListe = [];   // [{ k, hvor }] — hvor = trinnavnet eller «Ferdigmelding» (forslag 10A)
let finnesNaa = [];    // nøklene som står i modellen nå (SW, tak, blikk)
let visBytter = false; // «Vis hvilke» er åpen
export async function univers() {
  const n = (S.fileName || "") + "|" + (S.modelGroup ? S.modelGroup.uuid : "");
  const ut = [];
  if (!universBuffer || universNokkel !== n) {
    const ifc = [];
    if (S.modelGroup) {
      const ider = new Set();
      for (const m of S.modelGroup.children) {
        if (m.userData.merged) { for (const r of m.userData.ranges || []) ider.add(r.id); }
        else if (m.userData.expressID !== undefined) ider.add(m.userData.expressID);
      }
      try { await sikreMeta(() => ider); } catch (_) {}
      for (const id of ider) {
        const me = metaFor(id) || {};
        if (F.ikkeTell(me.typeName)) continue;
        // type og mat: til «Rapport for» (fagfilteret, 26.11) – samme kilde som Mengder
        ifc.push({ k: nokkel("id", id), gid: me.globalId || "", gruppe: F.gruppeFor(me.typeName), navn: me.name || me.objectType || "",
          type: String(me.typeName || "").replace(/^Ifc/, ""), mat: me.material || "" });
      }
    }
    universBuffer = ifc; universNokkel = n;
  }
  ut.push(...universBuffer);
  // 🔎 Emil 02.11 («4/8 takplater, men alle er markert»): takplatenes id
  // lages av hvor plata ligger (sw-tak.js plateId), så når taket regnes på
  // nytt får platene nye id-er — og de gamle ble stående i trinnet og telte
  // som «ikke ferdig» for alltid. Nå telles bare SW/tak/blikk som FINNES i
  // modellen. Er laget ikke tegnet i det hele tatt, telles det som står.
  const sett = new Set();
  let objMap = null;
  try { objMap = (await import("./framdrift-vis.js")).finnObjekter(); } catch (_) { objMap = null; }
  const harSlag = new Set();
  if (objMap) for (const k of objMap.keys()) harSlag.add(slagFor(k));
  borte = 0; borteListe = [];
  finnesNaa = objMap ? [...objMap.keys()] : [];
  const erBorte = (k) => !!(objMap && harSlag.has(slagFor(k)) && !objMap.has(k));
  const leggTil = (k, hvor) => {
    const g = F.gruppeForNokkel(k);
    if (!g || sett.has(k)) return;
    sett.add(k);
    if (erBorte(k)) { borte++; borteListe.push({ k, hvor }); return; }
    ut.push({ k, gruppe: g, navn: idFor(k) });
  };
  for (const e of synlige(S.framdrift)) for (const o of e.objekter) leggTil(o.k, e.navn || "");
  // En «ikke ferdig»-melding på noe som er borte, betyr ingenting lenger —
  // den telles ikke (og «Bytt til de nye» setter de gamle til ikke ferdig).
  for (const m of F.vaskMeldinger(S.ferdig)) if (m.ferdig || !erBorte(m.k)) leggTil(m.k, t("Ferdigmelding"));
  return ut;
}
S.ferdigTomBuffer = () => { universBuffer = null; };

// ═══════════ FERDIGMELDING ═══════════
function valgte() {
  const raa = S.framdriftValgteRaa ? S.framdriftValgteRaa() : [];
  return raa.filter(o => F.KAN_MELDES.includes(slagFor(o.k)));
}
export function meld(ferdig) {
  const v = valgte();
  if (!v.length) { varsel(t("Velg elementer i modellen først (trykk, eller shift + dra for mange).")); return 0; }
  const naa = new Date().toISOString(), av = mittNavn();
  const foer = F.vaskMeldinger(S.ferdig);
  const nye = v.map(o => {
    const gid = o.gid || (slagFor(o.k) === "id" ? ((metaFor(Number(idFor(o.k))) || {}).globalId || "") : "");
    return F.nyMelding(o.k, gid, ferdig, av, naa, "kontor");
  });
  S.ferdig = F.flettMeldinger(S.ferdig, nye);
  lagre();
  if (S.pushAngre) {
    const etter = F.vaskMeldinger(S.ferdig);
    const sett = (liste) => {
      // Angre gir ferske tidsstempler, så angringen vinner flettingen i SharePoint
      const t2 = new Date().toISOString();
      const ny = new Map(liste.map(m => [m.id, m]));
      const ut = [];
      for (const m of F.vaskMeldinger(S.ferdig)) {
        const mal = ny.get(m.id);
        ut.push(mal ? Object.assign({}, mal, { endret: t2 }) : Object.assign({}, m, { ferdig: false, endret: t2 }));
        ny.delete(m.id);
      }
      for (const m of ny.values()) ut.push(Object.assign({}, m, { endret: t2 }));
      S.ferdig = F.vaskMeldinger(ut); lagre(); oppdater();
    };
    S.pushAngre({ tekst: ferdig ? "Ferdigmeldt" : "Ikke ferdig", angre: () => sett(foer), gjenopprett: () => sett(etter) });
  }
  varsel(ferdig ? tn(nye.length, "{0} objekt ferdigmeldt.", "{0} objekter ferdigmeldt.") : tn(nye.length, "{0} objekt satt til ikke ferdig.", "{0} objekter satt til ikke ferdig."));
  oppdater();
  return nye.length;
}
// ✍️ 7B (runde 5, 23.11): ferdigmeld alt i et trinn med en valgt dato.
// tid = datoen det ble ferdig (kl. 12 lokal tid), endret = nå – så meldingen
// vinner flettingen i SharePoint selv om datoen ligger bakover i tid.
S.ferdigIkkeFerdig = async (etappeId) => {
  const r = await beregn();
  return r.rader.filter(x => x.trinn && x.trinn.id === etappeId && !x.ferdig).map(x => ({ k: x.k, gid: x.gid || "" }));
};
export function meldListe(liste, datoISO) {
  if (!liste || !liste.length) return 0;
  const naa = new Date().toISOString(), av = mittNavn();
  const d = /^\d{4}-\d{2}-\d{2}$/.test(datoISO || "") ? new Date(datoISO + "T12:00:00") : new Date();
  const tid = isNaN(d) ? naa : d.toISOString();
  const foer = F.vaskMeldinger(S.ferdig);
  const nye = liste.map(o => {
    const gid = o.gid || (slagFor(o.k) === "id" ? ((metaFor(Number(idFor(o.k))) || {}).globalId || "") : "");
    const m = F.nyMelding(o.k, gid, true, av, tid, "kontor");
    return m ? Object.assign(m, { endret: naa }) : null;
  }).filter(Boolean);
  S.ferdig = F.flettMeldinger(S.ferdig, nye);
  lagre();
  if (S.pushAngre) {
    const etter = F.vaskMeldinger(S.ferdig);
    const sett = (mal) => {
      const t2 = new Date().toISOString();
      const ny = new Map(mal.map(m => [m.id, m]));
      const ut = [];
      for (const m of F.vaskMeldinger(S.ferdig)) {
        const x = ny.get(m.id);
        ut.push(x ? Object.assign({}, x, { endret: t2 }) : Object.assign({}, m, { ferdig: false, endret: t2 }));
        ny.delete(m.id);
      }
      for (const m of ny.values()) ut.push(Object.assign({}, m, { endret: t2 }));
      S.ferdig = F.vaskMeldinger(ut); lagre(); oppdater();
    };
    S.pushAngre({ tekst: "Trinnet ferdigmeldt", angre: () => sett(foer), gjenopprett: () => sett(etter) });
  }
  varsel(tn(nye.length, "{0} objekt ferdigmeldt.", "{0} objekter ferdigmeldt."));
  oppdater();
  return nye.length;
}
S.ferdigMeldListe = meldListe;

// 10b: meldinger fra byggeplassen (byggeplass.js hentInnboks) — siste tid vinner
// Meldingene fra telefonen er { k, gid?, ferdig, tid, av }. Mangler GlobalId
// for et IFC-element, slås den opp her — ellers ville en melding på «id:12»
// og en eldre på «g:<GUID>» for samme element stått side om side.
// Svarer { antall, endret }: endret = objekter som faktisk skiftet status
// (melder basen noe som alt er ferdig på kontoret, endres ingenting).
S.ferdigFlett = async (meldinger) => {
  // GlobalId trengs for å treffe kontorets poster (g:<GUID>) — hent dem først
  try { await univers(); } catch (_) {}
  const foer = F.oppslag(S.ferdig);
  const nye = [];
  for (const m of meldinger || []) {
    if (!m || typeof m !== "object") continue;
    let gid = typeof m.gid === "string" ? m.gid : "";
    if (!gid && slagFor(m.k) === "id") gid = (metaFor(Number(idFor(m.k))) || {}).globalId || "";
    const x = F.nyMelding(String(m.k || ""), gid, m.ferdig !== false, m.av, m.tid, "bygg");
    if (x) nye.push(x);
  }
  if (!nye.length) return { antall: 0, endret: 0 };
  S.ferdig = F.flettMeldinger(S.ferdig, nye);
  const etter = F.oppslag(S.ferdig);
  let endret = 0;
  for (const x of nye) { const a = foer(x.k, x.gid), b = etter(x.k, x.gid); if (!!(a && a.ferdig) !== !!(b && b.ferdig)) endret++; }
  lagre(); oppdater();
  return { antall: nye.length, endret };
};
// 🏗 Til byggeplassen: kontorets tall (SAMME grunnlag som Rapport-fanen),
// så telefonen viser det samme som kontoret — ikke bare det som ligger i trinn.
S.ferdigStatusForByggeplass = async () => {
  try {
    const r = await beregn();
    return { n: r.n, ferdig: r.ferdig, pst: r.pst, tid: new Date().toISOString() };
  } catch (_) { return null; }
};
// 🏗 Til byggeplassen (Storm-Byggeplass): det som er ferdig nå, som nøkler.
// Telefonen farger det grønt og teller «x av y i planen».
S.ferdigForByggeplass = () => {
  const ut = [];
  for (const m of F.vaskMeldinger(S.ferdig)) {
    if (!m.ferdig) continue;
    let k = m.k;
    // Elementet kan ha fått ny ExpressID (ny revisjon): finn det på GlobalId
    if (m.gid && slagFor(k) === "id" && universBuffer) { const u = universBuffer.find(x => x.gid === m.gid); if (u) k = u.k; }
    ut.push(k);
  }
  return [...new Set(ut)].slice(0, 50000);
};

// ═══════════ PANELET (fanen «📊 Rapport») ═══════════
let sisteRapport = null, malerRunde = 0, farger = true;
const STATUS_FARGE = { gronn: "var(--ok)", gul: "var(--warn)", rod: "var(--danger)", gra: "var(--muted)" };
const p1 = (x) => (Math.round(x * 10) / 10).toLocaleString("no-NO");
const iDagISO = () => { const d = new Date(); const to = (n) => String(n).padStart(2, "0"); return d.getFullYear() + "-" + to(d.getMonth() + 1) + "-" + to(d.getDate()); };

// 🎯 RAPPORT FOR ETT FAG (Emil 26.11, prøvebilde C): fagknapper + «Egendefinert»
// (nedtrekkene fra Mengder). Valget huskes per modell i denne nettleseren.
// Skjermen, S-kurven, fargene og PDF/Excel følger utvalget. Status til Storm
// Prosjekter (skrivStatus) gjelder ALLTID hele bygget.
const FILTER_LS = "storm-ifc-rapportfilter::";
let filter = F.TOMT_FILTER, filterFil = null, visEgen = false;
let sisteUnivers = [];
let E = null;   // elements.js (materialGruppe, typeVisning, materialVisning) – lastes når den trengs
async function elMod() { if (!E) E = await import("./elements.js"); return E; }
export function gjeldendeFilter() {
  const fil = S.fileName || "";
  if (filterFil !== fil) {
    filterFil = fil;
    try { filter = F.vaskFilter(JSON.parse(localStorage.getItem(FILTER_LS + fil) || "null")); } catch (_) { filter = F.vaskFilter(null); }
    visEgen = !!(filter.type || filter.mat.startsWith("m:"));
  }
  return filter;
}
export function settFilter(f) {
  gjeldendeFilter();
  filter = F.vaskFilter(f);
  try {
    if (F.harFilter(filter)) localStorage.setItem(FILTER_LS + (S.fileName || ""), JSON.stringify(filter));
    else localStorage.removeItem(FILTER_LS + (S.fileName || ""));
  } catch (_) { /* uten lagring: gjelder til siden lukkes */ }
}

export async function beregn() {
  const u = await univers();
  sisteUnivers = u;
  const f = gjeldendeFilter();
  let utvalg = "", liste = u;
  if (F.harFilter(f)) {
    const E2 = await elMod();
    liste = F.filtrerUnivers(u, f, E2.materialGruppe);
    // Faget finnes ikke i modellen lenger (ny versjon): hele bygget
    if (!liste.length) { liste = u; settFilter(null); }
    else utvalg = F.filterNavn(f, E2.typeVisning, t);
  }
  sisteRapport = F.rapport(liste, S.ferdig, S.framdrift, iDagISO());
  if (utvalg) sisteRapport.utvalg = utvalg;
  return sisteRapport;
}
// Hele bygget, uansett filter (status til Storm Prosjekter)
async function beregnHele() { return F.rapport(await univers(), S.ferdig, S.framdrift, iDagISO()); }

function filterHtml(u, E2) {
  const f = gjeldendeFilter();
  const knapper = F.fagKnapper(u, E2.materialGruppe);
  const chip = (verdi, tekst, aktiv) => '<button type="button" class="fr-fag' + (aktiv ? " aktiv" : "") + '" data-fag="' + esc(verdi) + '">' + tekst + "</button>";
  let h = '<div class="fr-filter"><div class="set-hjelp fr-fag-tittel">' + esc(t("Rapport for")) + '</div><div class="fr-fagrad">' +
    chip("", esc(t("Hele bygget")), !visEgen && !F.harFilter(f)) +
    knapper.map(k => chip(k.mat, esc(t(k.navn)) + ' <span class="fr-fag-n">' + k.n + "</span>", !visEgen && f.mat === k.mat && !f.type)).join("") +
    '<button type="button" class="fr-fag' + (visEgen ? " aktiv" : "") + '" id="frFagEgen">' + ikon("innstillinger") + ' ' + esc(t("Egendefinert …")) + "</button></div>";
  if (visEgen) {
    const v = F.egendefinertValg(u, f, E2.materialGruppe);
    const matF = f.mat.startsWith("s:") ? "" : f.mat;
    h += '<div class="qty-filtre fr-egen"><label class="qty-type-velg">' + esc(t("Objekttype")) + '<select id="frFagType">' +
        '<option value="">' + esc(t("Alle typer ({0} stk)", v.alleTyper)) + "</option>" +
        v.typer.map(([ty, n]) => '<option value="' + esc(ty) + '"' + (ty === f.type ? " selected" : "") + ">" + esc(E2.typeVisning(ty)) + " (" + n + esc(t(" stk")) + ")</option>").join("") +
      "</select></label>" +
      '<label class="qty-type-velg">' + esc(t("Materiale")) + '<select id="frFagMat">' +
        '<option value="">' + esc(t("Alle materialer ({0} stk)", v.alleMat)) + "</option>" +
        (v.grupper.length ? '<optgroup label="' + esc(t("Materialgrupper")) + '">' + v.grupper.map(([g, n]) =>
          '<option value="g:' + esc(g) + '"' + ("g:" + g === matF ? " selected" : "") + ">" + esc(t(g)) + " (" + n + esc(t(" stk")) + ")</option>").join("") + "</optgroup>" : "") +
        (v.materialer.length ? '<optgroup label="' + esc(t("Enkeltmaterialer")) + '">' + v.materialer.map(([m, n]) =>
          '<option value="m:' + esc(m) + '"' + ("m:" + m === matF ? " selected" : "") + ">" + esc(E2.materialVisning(m)) + " (" + n + esc(t(" stk")) + ")</option>").join("") + "</optgroup>" : "") +
      "</select></label></div>";
  }
  const navn = F.harFilter(f) ? F.filterNavn(f, E2.typeVisning, t) : "";
  h += '<p class="set-hjelp fr-fag-hjelp">' + esc(navn
    ? t("Tallene, S-kurven, fargene, PDF og Excel gjelder bare {0}. Storm Prosjekter får fortsatt hele bygget.", navn)
    : t("Velg et fag for å lage rapporten bare for det – f.eks. til en underentreprenør.")) + "</p></div>";
  return h;
}
function koblFilter(el) {
  const tegnPåNytt = () => tegnRapport($("ferdigBody"));
  el.querySelectorAll("[data-fag]").forEach(b => b.onclick = () => { visEgen = false; settFilter({ mat: b.dataset.fag, type: "" }); tegnPåNytt(); });
  const egen = el.querySelector("#frFagEgen");
  if (egen) egen.onclick = () => { visEgen = !visEgen; tegnPåNytt(); };
  const ty = el.querySelector("#frFagType"), ma = el.querySelector("#frFagMat");
  if (ty) ty.onchange = () => { const f = gjeldendeFilter(); settFilter({ mat: f.mat.startsWith("s:") ? "" : f.mat, type: ty.value }); tegnPåNytt(); };
  if (ma) ma.onchange = () => { settFilter({ mat: ma.value, type: gjeldendeFilter().type }); tegnPåNytt(); };
}

function bar(pst, farge, plan) {
  return '<div class="fr-bar"><i style="width:' + Math.max(0, Math.min(100, pst)) + "%;background:" + farge + '"></i>' +
    (plan != null ? '<u style="left:' + Math.max(0, Math.min(100, plan)) + '%"></u>' : "") + "</div>";
}
function kurveSvg(r) {
  const k = r.kurve;
  if (!k.plan.length) return "";
  const B = 360, H = 110, a = k.a, b = Math.max(k.b, a + 1);
  const x = (d) => 8 + (d - a) / (b - a) * (B - 16), y = (p) => H - 8 - p / 100 * (H - 22);
  const linje = (pts) => pts.map(p => x(p[0]).toFixed(1) + "," + y(p[1]).toFixed(1)).join(" ");
  const dag = Date.UTC(...r.iDag.split("-").map((v, i) => i === 1 ? v - 1 : +v)) / 86400000;
  const xd = x(Math.min(b, Math.max(a, dag)));
  return '<svg class="fr-kurve" viewBox="0 0 ' + B + " " + H + '" width="100%"><text x="4" y="11" class="fr-kt">' + esc(t("S-kurve: plan (stiplet) mot ferdigmeldt")) + "</text>" +
    '<polyline points="' + linje(k.plan) + '" fill="none" stroke="var(--muted)" stroke-dasharray="4 3" stroke-width="2"/>' +
    '<polyline points="' + linje(k.faktisk) + '" fill="none" stroke="' + STATUS_FARGE[r.plan.status === "gra" ? "gronn" : r.plan.status] + '" stroke-width="3"/>' +
    '<line x1="' + xd + '" y1="14" x2="' + xd + '" y2="' + (H - 4) + '" stroke="var(--text)" stroke-width="1"/>' +
    '<text x="' + (xd + 3) + '" y="24" class="fr-kt">' + esc(t("i dag")) + "</text></svg>";
}
function bakTekst(r) {
  const d = r.plan.dagerBak;
  if (!r.plan.n) return t("Ingen objekter ligger i et trinn med dato ennå — sett Fra–Til i Plan-fanen for å få planen.");
  if (r.plan.avvik >= F.GRENSE.gul) return t("{0} %-poeng bak plan", p1(r.plan.avvik)) + (d > 0 ? " ≈ " + tn(d, "{0} arbeidsdag", "{0} arbeidsdager") : "");
  if (r.plan.avvik <= -F.GRENSE.gul) return t("{0} %-poeng foran plan", p1(-r.plan.avvik)) + (d < 0 ? " ≈ " + tn(-d, "{0} arbeidsdag", "{0} arbeidsdager") : "");
  return t("I rute");
}

// ═══════════ 🔁 BYTT TIL DE NYE (forslag 10A, Emil 03.11) ═══════════
// Taket eller blikket er regnet på nytt → platene har nye id-er. Én knapp
// bytter de gamle med de nye på samme sted (bytt-regn.js), i trinnene og i
// ferdigmeldingene. «Vis hvilke» viser lista først (gammel → ny per trinn).
export function bytter() {
  const liste = finnBytter(borteListe.map(b => b.k), finnesNaa);
  return liste.map(x => Object.assign({}, x, { hvor: (borteListe.find(b => b.k === x.fra) || {}).hvor || "" }));
}
const kortNavn = (k) => { const s = slagFor(k), id = idFor(k); return s === "tak" ? t("Plate") + " " + id.replace(/^t:/, "") : s === "blikk" ? t("Blikk") + " " + id : id; };
function bytteBoks() {
  const b = bytter();
  const nye = b.filter(x => x.til).length;
  let h = '<div class="fr-bytt"><div><b>' + esc(tn(borte, "{0} objekt finnes ikke lenger", "{0} objekter finnes ikke lenger")) + "</b> — " +
    esc(t("taket, blikket eller SW er regnet på nytt. De er ikke telt.")) + "</div>" +
    '<div class="prop-actions"><button id="frBytt" class="primary"' + (b.length ? "" : " disabled") + ">" + esc(t("Bytt til de nye ({0})", nye)) + "</button>" +
    '<button id="frByttVis">' + esc(visBytter ? t("Skjul lista") : t("Vis hvilke")) + "</button></div>";
  if (visBytter) {
    h += '<div class="fr-bytt-liste">';
    for (const x of b) {
      h += '<div class="fr-bytt-rad' + (x.til ? "" : " ingen") + '"><span>' + esc(x.hvor) + " · <b>" + esc(kortNavn(x.fra)) + "</b> → " +
        (x.til ? "<b>" + esc(kortNavn(x.til)) + "</b>" : esc(t("ingen"))) + "</span><span>" +
        esc(x.til ? (x.mm < 20 ? t("samme sted") : t("{0} cm unna", Math.round(x.mm / 10))) : t("tas ut")) + "</span></div>";
    }
    h += "</div>";
  }
  if (b.some(x => !x.til)) h += '<p class="set-hjelp">' + esc(t("Det som ikke har noen ny plate i nærheten (eller er et SW-element), tas ut av planen. Legg de nye inn i trinnet i Plan-fanen.")) + "</p>";
  return h + "</div>";
}
function koblBytteBoks(el) {
  const v = el.querySelector("#frByttVis");
  if (v) v.onclick = () => { visBytter = !visBytter; tegnRapport($("ferdigBody")); };
  const b = el.querySelector("#frBytt");
  if (b) b.onclick = () => byttTilDeNye();
}
// Gjør byttet: trinnene (framdrift.js) og ferdigmeldingene. Én angrepost.
export function byttTilDeNye() {
  const b = bytter();
  if (!b.length) return null;
  const kart = new Map(b.map(x => [x.fra, x.til]));
  const naa = new Date().toISOString();
  // Ferdigmeldingene: den gamle settes til «ikke ferdig» (telles ikke når den
  // er borte), og den nye plata arver meldingen — med fersk «endret», så den
  // vinner flettingen i SharePoint. Har den nye en egen melding, står den.
  const foerM = F.vaskMeldinger(S.ferdig);
  const finnes = new Map(foerM.map(m => [m.id, m]));
  const ut = foerM.map(m => (kart.has(m.k) && m.ferdig) ? Object.assign({}, m, { ferdig: false, endret: naa }) : m);
  let flyttetM = 0;
  for (const m of foerM) {
    const til = kart.get(m.k);
    if (!til || !m.ferdig) continue;
    const ny = F.nyMelding(til, "", true, m.av, m.tid, m.kilde);
    if (!ny || finnes.has(ny.id)) continue;
    ut.push(Object.assign(ny, { endret: naa }));
    flyttetM++;
  }
  S.ferdig = F.vaskMeldinger(ut);
  lagre();
  const plan = S.framdriftByttObjekter ? S.framdriftByttObjekter(kart) : { n: 0 };
  const etterM = F.vaskMeldinger(S.ferdig);
  if (S.pushAngre) {
    const settM = (liste) => {
      const t2 = new Date().toISOString();
      const mal = new Map(liste.map(m => [m.id, m]));
      const ny = [];
      for (const m of F.vaskMeldinger(S.ferdig)) { const x = mal.get(m.id); ny.push(x ? Object.assign({}, x, { endret: t2 }) : Object.assign({}, m, { ferdig: false, endret: t2 })); mal.delete(m.id); }
      for (const m of mal.values()) ny.push(Object.assign({}, m, { endret: t2 }));
      S.ferdig = F.vaskMeldinger(ny); lagre(); oppdater();
    };
    S.pushAngre({ tekst: "Byttet til de nye platene",
      angre: () => { settM(foerM); if (plan.foer && S.framdriftSettTilbake) S.framdriftSettTilbake(plan.foer); },
      gjenopprett: () => { settM(etterM); if (plan.etter && S.framdriftSettTilbake) S.framdriftSettTilbake(plan.etter); } });
  }
  const byttet = b.filter(x => x.til).length, ut2 = b.length - byttet;
  visBytter = false;
  varsel(t("Byttet {0} til de nye på samme sted", byttet) + (flyttetM ? " " + t("({0} ferdigmeldinger fulgte med)", flyttetM) : "") +
    (ut2 ? ". " + t("{0} uten ny i nærheten er tatt ut av planen.", ut2) : ".") + " " + t("Kan angres med Ctrl+Z."));
  oppdater();
  return { byttet, ut: ut2, meldinger: flyttetM, trinn: plan.n || 0 };
}
S.ferdigByttTilDeNye = byttTilDeNye;

const el2ok = (x) => !!(x && x.isConnected);
export async function tegnRapport(el) {
  if (!el) return;
  const runde = ++malerRunde;
  el.innerHTML = '<p class="hint">' + esc(t("Regner …")) + "</p>";
  const r = await beregn();
  statusSnart();   // tallene er regnet – Storm Prosjekter får dem (bare hvis noe er endret)
  if (runde !== malerRunde || !el.isConnected) return;
  const nValgt = valgte().length;
  const st = r.plan.status;
  const E2 = await elMod();
  if (runde !== malerRunde || !el2ok(el)) return;
  const tittel = r.utvalg ? r.utvalg.toLocaleUpperCase("nb-NO") + " · " + t("{0} OBJEKTER", r.n) : t("TOTALT PROSJEKTET");
  let h = filterHtml(sisteUnivers, E2) + '<div class="fr-tot"><div class="fr-totrad"><div><div class="set-hjelp">' + esc(tittel) + '</div><div class="fr-stor">' + p1(r.pst) + " %</div></div>" +
    (r.plan.n ? '<div style="text-align:right"><div class="set-hjelp">' + esc(t("PLAN I DAG")) + '</div><div class="fr-stor fr-plan">' + p1(r.plan.pst) + " %</div></div>" : "") + "</div>" +
    bar(r.plan.n ? r.plan.faktiskPst : r.pst, STATUS_FARGE[st === "gra" ? "gronn" : st], r.plan.n ? r.plan.pst : null) +
    '<div class="set-hjelp">' + esc(t("{0} av {1} ferdigmeldt", r.ferdig, r.n)) +
      (r.plan.n && r.uten.n ? " · " + esc(t("i planen: {0} % ferdig", p1(r.plan.faktiskPst))) : "") + "</div>" +
    '<span class="fr-pill" style="background:' + STATUS_FARGE[st] + '">' + esc(bakTekst(r)) + "</span></div>";
  for (const x of r.typer) {
    h += '<div class="fr-rad"><div class="fr-t"><span>' + esc(t(x.gruppe)) + "</span><span><b>" + p1(x.pst) + ' %</b> <span class="set-hjelp">' + x.ferdig + "/" + x.n + "</span></span></div>" +
      // Streken og planstreken på samme grunnlag: bare det som ligger i et trinn
      bar(x.planN ? x.faktiskPlanPst : x.pst, STATUS_FARGE[x.status === "gra" ? (x.ferdig ? "gronn" : "gra") : x.status], x.planN ? x.planPst : null) + "</div>";
  }
  if (borte) h += bytteBoks();
  if (r.uten.n && r.plan.n) h += '<p class="set-hjelp">' + esc(t("{0} objekter ligger ikke i noe trinn ({1} ferdig) — de er med i totalen, men har ingen plan.", r.uten.n, r.uten.ferdig)) + "</p>";
  h += '<div class="fr-leg"><span style="--c:var(--ok)">' + esc(t("I rute / ferdig")) + '</span><span style="--c:var(--warn)">' + esc(t("Litt bak / pågår")) + "</span>" +
    '<span style="--c:var(--danger)">' + esc(t("Forsinket")) + '</span><span style="--c:var(--text)">' + esc(t("Plan i dag")) + "</span></div>";
  h += kurveSvg(r);
  if (r.forsinket.length) h += '<p class="set-hjelp" style="color:var(--danger)">' + esc(tn(r.forsinket.length, "{0} objekt skulle vært ferdig etter planen.", "{0} objekter skulle vært ferdig etter planen.")) + "</p>";
  const vm = velgerAktiv();
  h += '<div class="prop-actions fr-knapper"><button id="frMeld" class="primary"' + (vm ? " disabled" : "") + ">" + ikon("hake") + " " + esc(vm ? t("Velger … ({0})", nValgt) : t("Ferdigmeld")) + "</button>" +
    '<button id="frIkke"' + (vm ? " disabled" : "") + ">" + esc(t("Ikke ferdig")) + "</button></div>" +
    '<label class="set-hjelp fp-vis"><input type="checkbox" id="frFarg"' + (farger ? " checked" : "") + "> " + esc(t("Farg modellen etter framdrift")) + "</label>" +
    // 👁 Visningen (Emil 02.11): slå lagene og det ferdige av og på
    '<div class="fr-visning"><span class="set-hjelp">' + esc(t("Vis i modellen:")) + "</span>" +
      [["sw", "SW-elementer"], ["blikk", "Blikk"], ["tak", "Takplater"], ["ferdig", "Ferdige"]].map(([k, n]) =>
        '<button class="fr-vis-knapp' + (VIS[k] !== false ? " aktiv" : "") + '" data-vis="' + k + '">' + esc(t(n)) + "</button>").join("") +
    '<span class="set-hjelp fr-vis-hjelp">' + esc(t("Rigg, materiell, terreng og markeringer er skjult mens Rapport er åpen.")) + "</span></div>" +
    '<div class="fr-last"><div class="set-hjelp"><b>' + esc(t("Intern (plan mot faktisk)")) + "</b> — " + esc(t("alt: typer, trinn, forsinkede og hvert objekt")) + "</div>" +
    '<div class="prop-actions"><button id="frIntPdf">' + ikon("lastned") + " PDF</button><button id=\"frIntXlsx\">" + ikon("lastned") + " Excel</button></div>" +
    '<div class="set-hjelp"><b>' + esc(t("Status (til mottaker)")) + "</b> — " + esc(t("bare % ferdig per elementtype og totalt")) + "</div>" +
    '<div class="prop-actions"><button id="frStPdf">' + ikon("lastned") + " PDF</button><button id=\"frStXlsx\">" + ikon("lastned") + " Excel</button></div></div>" +
    '<p class="set-hjelp">' + esc(t("Trykk «Ferdigmeld», trykk på det som er ferdig i modellen (shift + dra for mange) og trykk Lagre. Telles i antall objekter. Plan i dag regnes jevnt over hvert trinn fra Fra- til Til-dato.")) + "</p>";
  el.innerHTML = h;
  // Emil 02.11: «trykk Ferdigmeld → markeringsmodus → marker alt → Ferdig».
  // Er noe valgt fra før, er det med i utvalget når modusen starter.
  $("frMeld").onclick = () => { if (velgerAktiv()) return; S.startFerdigVelg(true); };
  $("frIkke").onclick = () => { if (velgerAktiv()) return; S.startFerdigVelg(false); };
  $("frFarg").onchange = (ev) => { farger = !!ev.target.checked; tegnFarger(); };
  el.querySelectorAll("[data-vis]").forEach(b => b.onclick = () => {
    const k = b.dataset.vis;
    VIS[k] = VIS[k] === false;
    b.classList.toggle("aktiv", VIS[k] !== false);
    tegnFarger();
  });
  koblBytteBoks(el);
  koblFilter(el);
  $("frIntPdf").onclick = () => last("pdf", "intern");
  $("frIntXlsx").onclick = () => last("xlsx", "intern");
  $("frStPdf").onclick = () => last("pdf", "status");
  $("frStXlsx").onclick = () => last("xlsx", "status");
  tegnFarger();
}

async function last(hva, slag) {
  const r = sisteRapport || await beregn();
  const R = await import("./ferdig-rapport.js");
  try {
    const fil = hva === "pdf" ? await R.lastNedPdf(r, slag) : await R.lastNedExcel(r, slag);
    if (fil) varsel(t("Lastet ned: {0}", fil));
  } catch (err) { varsel(t("Klarte ikke å lage rapporten: {0}", err.message)); }
}

// Panelet åpent på Rapport-fanen? (framdrift.js eier panelet)
const aktiv = () => { const p = $("framdriftPanel"); return !!(p && p.classList.contains("open") && S.fpFane === "rapport"); };
function oppdater() { if (aktiv()) tegnRapport($("ferdigBody")); else ryddFarger(); }
S.ferdigOppdater = oppdater;

// ═══════════ FARGENE I MODELLEN ═══════════
// IFC-elementene: en kopi av trekantene i fargen (som før). SW-elementer,
// takplater og blikk (Emil 02.11: «får ikke rød/grønn slik som bjelker og
// søyler»): hvert mesh i laget får en tvilling med SAMME geometri (delt, ikke
// kopiert) og fargen oppå, plassert med meshets matrixWorld.
const fargeGruppe = new THREE.Group();
fargeGruppe.name = "ferdigFarger";
scene.add(fargeGruppe);
// utenfor: det som ikke er med i «Rapport for» (fagfilteret) gråes ut (Emil 26.11)
const FARGE = { gronn: 0x3cb44b, gul: 0xe9a13b, rod: 0xef4444, gra: 0x8a929c, utenfor: 0xc9cdd3 };
const fargeMat = (f) => new THREE.MeshBasicMaterial({ color: FARGE[f], transparent: true, opacity: f === "gra" ? 0.35 : f === "utenfor" ? 0.88 : 0.8, side: THREE.DoubleSide,
  polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, depthWrite: false });
function ryddFargeMesh() {
  fargeGruppe.children.forEach(m => { if (!m.userData.delt) m.geometry.dispose(); m.material.dispose(); });
  fargeGruppe.clear();
}
// Kalles når fanen forlates / panelet lukkes: farger, skjuling og støy tilbake
export function ryddFarger() {
  fargeRunde++;
  ryddFargeMesh();
  visAltIgjen();
}

// ═══════════ VISNINGEN: BARE DET SOM HØRER TIL (Emil 02.11) ═══════════
// «samme funksjon som endringsmelding med at alt som ikke er relevant blir
// skjult + en egen liten tab som lar deg velge mellom å skjule og vise
// SW-elementer, blikk, takplater og ferdig-markerte objekter». Rigg,
// materiell, terreng, markeringer o.l. skjules mens Rapport-fanen er åpen
// (samme teknikk som Sammenlign, cmp-skjul.js). SW/tak/blikk og det ferdige
// kan slås av og på hver for seg.
export const VIS = { sw: true, blikk: true, tak: true, ferdig: true };
const stoyHoldt = new Map();
const objSkjult = new Set();       // SW/tak/blikk-objekter VI har skjult
let ifcSkjultAvOss = false;
let LAG = null;                     // lazy: { finnObjekter, settIfcSkjult, skjulStoy, visStoy, behold }
async function lag() {
  if (LAG) return LAG;
  const V = await import("./framdrift-vis.js");
  const C = await import("./cmp-skjul.js");
  const SC = await import("./scene.js");
  const { EKSTRA_LAG } = await import("./state.js");
  const holdes = (ch) => ch.isLight || ch.isCamera || ch === S.modelGroup || ch === fargeGruppe || ch === SC.selGroup ||
    ch === SC.axesGroup || ch === SC.measureGroup || ch === SC.koteGroup || ch === SC.grid ||
    EKSTRA_LAG.some(l => (l.id === "sw" || l.id === "tak") && l.gruppe === ch);
  LAG = { V, C, holdes };
  return LAG;
}
// Hvert bilde: støyen holdes skjult mens fanen er åpen (terrenget slår seg på selv)
frameHooks.push(() => {
  if (aktiv() && LAG) LAG.C.skjulStoy(scene, LAG.holdes, stoyHoldt);
  else if (stoyHoldt.size && LAG) LAG.C.visStoy(stoyHoldt);
});
function visAltIgjen() {
  for (const o of objSkjult) o.visible = true;
  objSkjult.clear();
  if (ifcSkjultAvOss && LAG) { LAG.V.settIfcSkjult(new Set()); ifcSkjultAvOss = false; }
  if (stoyHoldt.size && LAG) LAG.C.visStoy(stoyHoldt);
}
const SLAG_VIS = { sw: "sw", tak: "tak", blikk: "blikk" };
function slagSynlig(k) { const s = slagFor(k); return !(s in SLAG_VIS) || VIS[s] !== false; }

let fargeRunde = 0;
async function tegnFarger() {
  const runde = ++fargeRunde;
  ryddFargeMesh();
  if (!aktiv() || !sisteRapport) { visAltIgjen(); return; }
  const L = await lag();
  const E = await import("./elements.js");
  if (runde !== fargeRunde) return;
  // 1) Skjul: SW/tak/blikk som er slått av, og det ferdige når «Ferdige» er av
  for (const o of objSkjult) o.visible = true;
  objSkjult.clear();
  const objMap = L.V.finnObjekter();
  const ferdigK = new Set(sisteRapport.rader.filter(x => x.ferdig).map(x => x.k));
  const skjul = (o) => { if (o.visible) { o.visible = false; objSkjult.add(o); } };
  for (const [k, os] of objMap) {
    if (!(slagFor(k) in SLAG_VIS)) continue;
    if (!slagSynlig(k) || (VIS.ferdig === false && ferdigK.has(k))) os.forEach(skjul);
  }
  // Lapper og utsparingsmerking som hører til SW-objekter (fpEiere): borte når alle eierne er borte
  const { EKSTRA_LAG } = await import("./state.js");
  const borte = (k) => !slagSynlig(k) || (VIS.ferdig === false && ferdigK.has(k));
  for (const l of EKSTRA_LAG) {
    if (l.id !== "sw" || !l.gruppe) continue;
    for (const o of l.gruppe.children) { const e = o.userData.fpEiere; if (e && e.length && e.every(borte)) skjul(o); }
  }
  const ifcFerdig = new Set();
  if (VIS.ferdig === false) for (const k of ferdigK) if (slagFor(k) === "id") ifcFerdig.add(Number(idFor(k)));
  if (ifcFerdig.size || ifcSkjultAvOss) { L.V.settIfcSkjult(ifcFerdig); ifcSkjultAvOss = ifcFerdig.size > 0; }
  if (!farger) return;
  // 2) Fargene. I Ferdigmeld-modusen skal det valgte synes blått — ingen farge oppå
  const valgtK = new Set(velgerAktiv() && S.framdriftValgteRaa ? S.framdriftValgteRaa().map(o => o.k) : []);
  if (velgerAktiv() && S.currentPropID != null) valgtK.add("id:" + S.currentPropID);
  const v = new THREE.Vector3();
  // Rapport for ett fag: resten av bygget gråes ut, så modellen viser det samme som tallene
  const iRapport = new Set(sisteRapport.rader.map(x => x.k));
  const utenfor = sisteRapport.utvalg ? sisteUnivers.filter(u => !iRapport.has(u.k) && !valgtK.has(u.k)) : [];
  for (const f of ["gronn", "gul", "rod", "gra", "utenfor"]) {
    const rader = f === "utenfor" ? utenfor : sisteRapport.rader.filter(x => x.farge === f && !valgtK.has(x.k) && !(VIS.ferdig === false && x.ferdig));
    const ider = new Set(rader.filter(x => slagFor(x.k) === "id").map(x => Number(idFor(x.k))));
    if (ider.size) {
      const pos = [];
      E.forHverTrekant(ider, (pp, a, b, c, mtx) => { for (const i of [a, b, c]) { v.fromBufferAttribute(pp, i); if (mtx) v.applyMatrix4(mtx); pos.push(v.x, v.y, v.z); } });
      if (pos.length) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pos), 3));
        const mesh = new THREE.Mesh(geo, fargeMat(f));
        mesh.renderOrder = 989; mesh.raycast = () => {};
        fargeGruppe.add(mesh);
      }
    }
    // SW-elementer, takplater og blikk
    const mat = fargeMat(f);
    let brukt = false;
    for (const r of rader) {
      if (!(slagFor(r.k) in SLAG_VIS) || !slagSynlig(r.k)) continue;
      for (const o of objMap.get(r.k) || []) {
        if (!o.visible) continue;
        o.updateWorldMatrix(true, true);
        o.traverse(m => {
          if (!m.isMesh || !m.geometry || m.isSprite || !m.visible) return;
          const t2 = new THREE.Mesh(m.geometry, mat);
          t2.matrixAutoUpdate = false; t2.matrix.copy(m.matrixWorld);
          t2.userData.delt = true; t2.renderOrder = 989; t2.raycast = () => {};
          fargeGruppe.add(t2); brukt = true;
        });
      }
    }
    if (!brukt) mat.dispose();
  }
}
// Modusen (framdrift.js velgemodus) — knappen viser «Velger … (n)» så lenge den er på
const velgerAktiv = () => !!(S.ferdigVelgAktiv && S.ferdigVelgAktiv());
S.ferdigMeld = (ferdig) => meld(ferdig);
// Utvalget endret i modusen: telleren på knappen, og fargene gjøres om så det
// valgte (blått) ikke dekkes av den røde/grønne fargen oppå
let utvalgTid = 0;
S.ferdigVelgEndret = () => {
  const b = $("frMeld");
  if (b && velgerAktiv()) b.innerHTML = ikon("hake") + " " + esc(t("Velger … ({0})", valgte().length));
  clearTimeout(utvalgTid);
  utvalgTid = setTimeout(tegnFarger, 120);
};

// ═══════════ KROKER (kalles fra framdrift.js) ═══════════
export function lastFerdig() {
  universBuffer = null; sisteRapport = null;
  ryddFarger();
  S.ferdig = lesLokalt();
  hentFraSp();
}
export function ryddFerdig() { ryddFarger(); S.ferdig = []; universBuffer = null; sisteRapport = null; }
export function lagringsStatus() { return spStatus; }
