// 🤝 DET SOM STÅR I MODELLEN DELES (Emil 30.11, valg A)
//
// «Jeg vil at begge brukerne skal se det bruker 1 får opp når de åpner
// modellen.» SW-elementene, takplatene, blikket og materiellet slik de står i
// modellen NÅ lå bare i nettleseren til den som laget dem (localStorage). Nå
// ligger de også i SharePoint, som riggen:
//   IFC-modeller/Modelloppsett/<modell>.oppsett.json
// Postene: { id: "sw" } (SW-resultatet med tak og blikk), { id: "inner" }
// (innerveggene) og én post per materiellbunke { id: "m:<id>" }. Slettet =
// gravstein ({ slettet: true }), som de andre delte filene.
//
//   · Når modellen åpnes, hentes den delte. Valg A: SharePoint gjelder. Har
//     denne nettleseren en egen, ULIK versjon fra før (første gang), lagres
//     den som et resultat «Min lokale (dato)» i SW-generatoren – ingenting går
//     tapt – og materiellet tas vare på i nettleseren.
//   · Finnes ingen delt fil ennå, deles det som står her (første bruker).
//   · Endringer lagres av seg selv noen sekunder etter siste endring, flettet
//     felt for felt mot det du startet med (samtidig.js). Det andre har endret
//     i mellomtiden, beholdes. Samme felt → «Konflikter å avgjøre».
//   · Rød prikk når andre har endret (endringsvarsel.js), «Hent endringene».
// Bare kontoret. Byggeplassen får det fortsatt med Storm-Byggeplass.
import { S } from "./state.js";
import { t } from "./i18n.js";
import { LETT } from "./lett.js";
import { spLes, spPaalogget, spSkriv } from "./sp-lager.js";
import { smLik } from "./samtidig.js";
import * as KF from "./konflikt.js";

export const MAPPE = "Modelloppsett";
export const filFor = (modell) => modell + ".oppsett.json";
const fil = () => filFor(S.fileName || "");
const NOK = { sw: (f) => "storm-ifc-sw::" + f, inner: (f) => "storm-ifc-sw-inner::" + f, mat: (f) => "storm-ifc-materiell::" + f };
const SYNKET = "storm-ifc-modelldeling::";       // denne nettleseren har hentet den delte for modellen
const BACKUP = "storm-ifc-modelldeling-lokal::"; // det som sto her før (valg A)
export const VENT_MS = 2500;

const les = (k) => { try { return JSON.parse(localStorage.getItem(k) || "null"); } catch (_) { return null; } };
const skriv = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} };

// ---------- lokalt ⇄ poster (rene funksjoner, prøves i testen) ----------
export function tilPoster(sw, inner, materiell) {
  const ut = [];
  if (sw && typeof sw === "object") ut.push(Object.assign({}, sw, { id: "sw", type: "sw" }));
  if (inner && typeof inner === "object") ut.push(Object.assign({}, inner, { id: "inner", type: "inner" }));
  for (const m of Array.isArray(materiell) ? materiell : []) if (m && m.id != null) ut.push(Object.assign({}, m, { id: "m:" + m.id, mid: m.id, type: "materiell" }));
  return ut;
}
export function fraPoster(poster) {
  const aktive = (poster || []).filter(p => p && !p.slettet);
  const ren = (p) => { const x = Object.assign({}, p); delete x.type; delete x.endret; delete x.endretAv; return x; };
  const sw = aktive.find(p => p.id === "sw"), inner = aktive.find(p => p.id === "inner");
  return {
    sw: sw ? (({ id, ...r }) => r)(ren(sw)) : null,
    inner: inner ? (({ id, ...r }) => r)(ren(inner)) : null,
    materiell: aktive.filter(p => p.type === "materiell").map(p => { const x = ren(p); x.id = x.mid; delete x.mid; return x; })
  };
}
// Det som er borte her siden grunnlinjen, sendes som gravstein
export function medGravsteiner(poster, base, naa, av) {
  const her = new Set(poster.map(p => p.id));
  const ut = poster.slice();
  for (const b of base || []) if (b && !b.slettet && !her.has(b.id)) ut.push({ id: b.id, type: b.type, slettet: true, endret: naa, endretAv: av || "" });
  return ut;
}
const harInnhold = (l) => {
  const d = fraPoster(l);
  return !!((d.sw && ((d.sw.vegger || []).length || (d.sw.tak && d.sw.tak.pa))) || (d.inner && (d.inner.serier || []).length) || d.materiell.length);
};

// ---------- tilstanden ----------
let base = null, baseFil = "", tid = 0, aktiv = false;
function lokalt(f) { return tilPoster(les(NOK.sw(f)), les(NOK.inner(f)), les(NOK.mat(f)) || []); }
function navn() {
  try { const a = S.msalApp && S.msalApp.getActiveAccount(); return (a && a.name) || ""; } catch (_) { return ""; }
}

// Legg den delte inn her og tegn på nytt (samme vei som når modellen åpnes)
function brukDelt(f, poster) {
  const d = fraPoster(poster);
  aktiv = false;                                  // ikke send det vi nettopp hentet tilbake
  try {
    skriv(NOK.sw(f), d.sw); skriv(NOK.inner(f), d.inner); skriv(NOK.mat(f), d.materiell);
    if (S.fileName !== f) return;
    if (S.lastMateriell) S.lastMateriell();
    if (S.lastSW) S.lastSW();
  } finally { aktiv = true; }
}

// Valg A: det som sto her (og er ulikt), tas vare på før den delte legges inn
async function taVarePaaLokalt(f, lok) {
  const dato = new Date().toLocaleDateString("nb-NO");
  skriv(BACKUP + f, { tid: new Date().toISOString(), poster: lok });
  const d = fraPoster(lok);
  if (d.sw && (d.sw.vegger || []).length) {
    try {
      const T = await import("./veggelement/tilstand.js");
      const liste = T.lesLagredeRaa();
      const navnet = t("Min lokale ({0})", dato);
      const naa = new Date().toISOString();
      const data = { oppsett: d.sw.oppsett, vegger: d.sw.vegger || [], gulv: d.sw.gulv || null, ringmur: d.sw.ringmur || [], fasader: d.sw.fasader || [],
        okBetong: d.sw.okBetong || 0, baseY: d.sw.baseY, skjul: d.sw.skjul || {},
        blikk: d.sw.blikk || { pa: false, just: {}, ekstra: [], nesteNr: 1 } };
      const i = liste.findIndex(x => x && x.navn === navnet);
      const post = { navn: navnet, dato: naa.slice(0, 10), endret: naa, av: navn(), antall: (d.sw.vegger || []).filter(v => !v.skjult).length, data };
      if (i >= 0) liste[i] = post; else liste.push(post);
      T.lagreBeggeSteder(liste);
    } catch (_) { /* resultatet kunne ikke lagres – kopien i nettleseren finnes */ }
  }
}

// Kalles av afterLoad (ifc.js) etter at SW og materiell er lest lokalt
export async function hentDelt() {
  if (LETT || !S.fileName || !spPaalogget()) return;
  const f = S.fileName;
  baseFil = f; base = null; aktiv = false;
  const r = await spLes(MAPPE, filFor(f));
  if (S.fileName !== f) return;
  if (r.status !== "ok" && r.status !== "tom") return;    // offline/feil: jobb lokalt, prøv neste gang
  const delt = (r.liste || []).filter(Boolean);
  const lok = lokalt(f);
  if (r.status === "tom" || !harInnhold(delt)) {
    // Ingen har delt ennå: det som står her, deles (første bruker)
    base = [];
    aktiv = true;
    if (harInnhold(lok)) await lagreNa();
  } else {
    const deltAktiv = delt.filter(p => !p.slettet);
    if (!les(SYNKET + f) && harInnhold(lok) && !smLik(lok.map(rens), deltAktiv.map(rens))) await taVarePaaLokalt(f, lok);
    base = JSON.parse(JSON.stringify(delt));
    if (!smLik(lok.map(rens), deltAktiv.map(rens))) brukDelt(f, delt);
    aktiv = true;
  }
  skriv(SYNKET + f, { tid: new Date().toISOString() });
}
const rens = (p) => { const x = Object.assign({}, p); delete x.endret; delete x.endretAv; return x; };

// Noe er endret her (skrivLagret / skrivInner / lagreMateriellLokalt)
export function endret() {
  if (!aktiv || LETT || baseFil !== (S.fileName || "")) return;
  clearTimeout(tid);
  tid = setTimeout(() => { lagreNa().catch(() => {}); }, VENT_MS);
}
S.modellDelingEndret = endret;

export async function lagreNa() {
  if (LETT || !spPaalogget() || base == null) return { ok: false };
  const f = baseFil;
  if (f !== S.fileName) return { ok: false };
  const naa = new Date().toISOString(), av = navn();
  const lok = lokalt(f);
  // Bare postene som er ulike grunnlinjen, får nytt tidsstempel
  const bKart = new Map((base || []).map(p => [p.id, p]));
  const poster = lok.map(p => { const b = bKart.get(p.id); return b && smLik(rens(p), rens(b)) ? b : Object.assign({}, p, { endret: naa, endretAv: av }); });
  const sendes = medGravsteiner(poster, base, naa, av);
  if (smLik(sendes, base)) return { ok: true, uendret: true };
  const res = await spSkriv(MAPPE, filFor(f), sendes, (p) => String(p && p.id || ""),
    { samtidig: { start: base, oppsett: { id: (p) => String(p && p.id || ""), delvis: true, regler: { endret: "min", endretAv: "min" } } } });
  if (!res.ok) return res;
  // Grunnlinjen er det DU har sendt: det andre har endret og du ikke har hentet,
  // regnes ikke som din endring neste gang (det overskrives aldri)
  if (S.fileName === f) base = JSON.parse(JSON.stringify(sendes));
  if (res.konflikter && res.konflikter.length)
    KF.behandle("fil", MAPPE + "|" + filFor(f), res.konflikter, { interaktiv: false, hvem: "", dokument: t("SW, tak, blikk og materiell") });
  return res;
}

// «Hent endringene» (endringsvarsel.js) og den røde prikken
if (!LETT) (S.delteFiler = S.delteFiler || []).push({ id: "modelloppsett", navn: "SW, tak, blikk og materiell", mappe: MAPPE, fil, hent: async () => {
  const f = S.fileName;
  const r = await spLes(MAPPE, filFor(f));
  if (r.status !== "ok" || S.fileName !== f) throw new Error("ikke hentet");
  // Det du har endret og ikke fått lagret ennå, sendes først (flettet)
  clearTimeout(tid); await lagreNa();
  const r2 = await spLes(MAPPE, filFor(f));
  if (r2.status !== "ok" || S.fileName !== f) throw new Error("ikke hentet");
  base = JSON.parse(JSON.stringify(r2.liste || []));
  brukDelt(f, r2.liste || []);
} });

S.lastModellDeling = () => { hentDelt().catch(() => {}); };
S.ryddModellDeling = () => { clearTimeout(tid); base = null; baseFil = ""; aktiv = false; };
export const _tilstand = () => ({ base, baseFil, aktiv });
