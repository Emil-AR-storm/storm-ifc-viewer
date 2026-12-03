// 📦 Materiell — VISNINGEN. Parametriske 3D-objekter for vareleveranser
// (forskalingskassetter, TRP-takplater, sandwichpanel) som legges inn i
// modellen så alle ser hvor materiellet skal ligge når leverandøren kommer.
//
// DENNE FILA LASTES AV BÅDE main.js OG lett-main.js: montøren på byggeplassen
// skal SE objektene, men ikke kunne flytte dem. Selve verktøyet (dialog,
// plassering, bibliotek) ligger i js/materiell.js og lastes kun av main.js.
//
// Dataflyten er den samme som for markeringene:
//  · kontor: plasseringene lagres lokalt per modellfil (localStorage), og
//    følger med ut i <fil>.markeringer.json når Byggeplass-knappen trykkes
//  · byggeplass: markers.js leser samme fil og kaller S.settMateriellFraLett
//
// Geometrien bygges som rene tallfunksjoner (trpProfil, ribbonPosisjoner …)
// uten three.js, så mønsterreglene kan testes i Node uten skjerm.
import * as THREE from "three";
import { $, EKSTRA_LAG, S, apnePanel, esc, ikon, registrerEkstraGruppe } from "./state.js";
import { t } from "./i18n.js";
import { LETT } from "./lett.js";
import { camera, canvas, flyTil, frameHooks, makeLabel, raycaster, scene, skalerLapperMedTak } from "./scene.js";
import { FV_PER_STABEL, FV_STRO_MM, STRO_MM, fagverkBunkeDybde, fagverkOffset, perLag, stalBunkeDybde, stalOffset } from "./stalbunker-regn.js";
import { gruppeFlate, registrerMaaleflate } from "./pek-eier.js";

// ---------- Objektmalene ----------
// Alle mål i MILLIMETER i lagret form; regnes om til sceneenheter ved bygging.
// `deling`/`profil` er mønsterregelen: den repeteres uansett hvilken dimensjon
// brukeren setter — antall bølger regnes ut, aldri skrives inn.
export const MALTYPER = {
  trp: {
    label: "TRP takplate",
    fast: false,                 // lengde × bredde settes fritt
    deling: 250, profilHoyde: 45,
    tykkelse: 45,                // «tykkelsen» til én plate i en stabel
    stabling: 55,                // mm per plate i stabelen (profil + klaring)
    standard: { lengde: 5000, bredde: 6000, farge: "#8fa3b8" }
  },
  sandwich: {
    label: "Sandwichpanel",
    fast: false,
    deling: 250, profilHoyde: 3, // mikroprofil i blikket på begge sider
    tykkelse: 150,               // settes fritt av brukeren
    stabling: 5,                 // mm klaring per panel i stabelen (+ tykkelsen)
    standard: { lengde: 6000, bredde: 1000, tykkelse: 150, farge: "#dfe5ec" }
  },
  armering: {
    label: "Armering",
    fast: false,
    tykkelse: 12,               // overstyres av vaskingen: Ø (nett: 2 × Ø)
    stabling: 5,                // mm klaring per lag i bunten (+ tykkelsen)
    standard: { lengde: 6000, bredde: 2150, farge: "#8a6d3b" }
  },
  // 🔩 BESLAG (Emil 21.09): «legg inn blikk som et materiell i Materiell-
  // verktøyet — der skal vi ha 3 typer: L-beslag, U-beslag og hatprofil.»
  //
  // ÉN maltype med tre underkategorier, ikke tre maltyper. Det er samme grep
  // som armeringen fikk: de tre deler lengde, tykkelse, farge og stabling, og
  // skiller seg bare i tverrsnittet. Tre maltyper ville betydd tre nesten
  // like blokker i byggEnhet, vaskMateriell og skjemaet — og da glir de fra
  // hverandre første gang én av dem endres.
  //
  // Målene: `lengde` er stanglengden, `bredde` hovedmålet på tvers (L: benet
  // på veggflaten, U: bunnen, hatt: toppen), `tykkelse` profilhøyden (L og U:
  // det andre benet, hatt: hatthøyden) og `flens` hattens flenser.
  beslag: {
    label: "Beslag / blikk",
    fast: false,
    tykkelse: 100,               // profilhøyden, settes fritt
    stabling: 20,                // mm per beslag i bunten — de ligger i hverandre
    standard: { lengde: 2000, bredde: 200, tykkelse: 100, flens: 25, farge: "#b9c4cf" }
  },
  // 🔩 STÅLPROFIL (Emil 01.10, stålbunker): søyler og bjelker fra
  // stålmodellen, pakket i bunker rundt bygget av js/stalbunker.js. Lages
  // ALDRI for hånd (`generert`: står ikke i «Nytt materiell»). `bredde` er
  // flensbredden b og `tykkelse` profilhøyden h (mm); `profil`, `del` og
  // `form` følger med. Stablingen står i stalbunker-regn.js.
  stal: {
    label: "Stålprofil",
    fast: false, generert: true,
    tykkelse: 200,
    stabling: STRO_MM,
    standard: { lengde: 6000, bredde: 100, tykkelse: 200, farge: "#6f7b85" }
  },
  // 🔺 FAGVERKHALVDEL (Emil 01.10): et fagverk fra modellen, delt midt på og
  // levert nesten ferdig sammensatt. `staver` er [u0, v0, u1, v1, bMm, profil]
  // i mm i fagverkets eget plan; `lengde` er halvdelens lengde, `bredde` dens
  // høyde (ligger flatt — høyden blir bredden i bunken) og `tykkelse` den
  // tykkeste staven. Lages bare av stalbunker.js.
  fagverk: {
    label: "Fagverk halvdel",
    fast: false, generert: true,
    tykkelse: 220,
    stabling: FV_STRO_MM,
    standard: { lengde: 9000, bredde: 1800, tykkelse: 220, farge: "#6f7b85" }
  },
  // 🧱 HULLDEKKE (Emil 03.12): forspente hulldekker i stabler med strøer. Bredden
  // er 1200 mm (kan kappes smalere), lengden fritt, tykkelsen et av HD-målene.
  // Hullene i endene tegnes, så de ikke forveksles med massive elementer.
  // `stabling` = strøhøyden mellom lagene (og under det nederste).
  hulldekke: {
    label: "Hulldekke",
    fast: false,
    tykkelse: 265,
    stabling: 75,
    standard: { lengde: 8000, bredde: 1200, tykkelse: 265, farge: "#bdb9b0" }
  },
  kassett: {
    label: "Kassett forskaling",
    fast: true,                  // fast mål: 600 mm × 3000 mm
    lengde: 3000, bredde: 600,
    tykkelse: 120,               // plate 21 mm + planker 98 mm
    stabling: 125,
    deling: 300,                 // vertikal planke hver 300 mm
    standard: { farge: "#c9a86a" }
  }
};

export const MATERIELL_MAKS_ANTALL = 500;
// 🧱 Hulldekkene: tykkelsene og egenvekten (kg/m², uten fugemørtel) fra NOBI sitt
// tverrsnittark «Tverrsnitt Hulldekke» (nobi.no). Antall hull per element er et
// typisk tall for tegningen, ikke fra et datablad {Source not found}.
export const HD_TYKKELSER = [200, 265, 320, 400, 500];
export const HD_KG_M2 = { 200: 255, 265: 370, 320: 400, 400: 504, 500: 614 };
export const HD_HULL = { 200: 7, 265: 6, 320: 5, 400: 4, 500: 4 };
export const HD_STRO_MM = 75;
// Vekten av ETT element (kg): kg/m² × lengde × bredde
export function hulldekkeKg(p) {
  const kgm2 = HD_KG_M2[Number(p && p.tykkelse)] || 0;
  return Math.round(kgm2 * (Number(p.lengde) || 0) / 1000 * (Number(p.bredde) || 0) / 1000);
}
export const STAL_FORMER = ["I", "RHS", "CHS", "U", "L", "T", "rekt"];
export const FV_MAKS_STAVER = 200;

// 🩻 Armering: de to underkategoriene. Ø-dimensjonene er stangdiameter i mm
// (Ø12 = 12 mm tykk stang) — bare de handelsvanlige dimensjonene godtas.
export const ARM_TYPER = {
  nett:   { label: "Armeringsnett" },
  stang:  { label: "Stang" },
  ubojle: { label: "U-bøyle" },
  ukrok:  { label: "U-bøyle med endekrok" },
  bojle:  { label: "Armeringsbøyle" },
  vinkel: { label: "90 graders vinkel armering" }
};
export const ARM_DIM = [6, 8, 10, 12, 16, 20, 25, 32];

// De tre beslagformene Emil bestiller. Nøklene er de SAMME som sw-blikk.js
// grupperer stykkene sine i (BESLAG_FORM), så en bunke og et blikkstykke
// aldri kan hete forskjellige ting.
export const BESLAG_TYPER = {
  l:   { label: "L-beslag" },
  u:   { label: "U-beslag" },
  hat: { label: "Hatprofil" }
};

// Visningsnavnet for et materiell-objekt uten eget navn: maltypen — og for
// armering også underkategorien og Ø-en, så «Stang Ø12» og «Stang Ø25» aldri
// leses som samme vare (hele poenget med navnelappene).
export function materiellTypeLabel(p) {
  if (p.maltype === "armering") {
    const at = ARM_TYPER[p.armType] || ARM_TYPER.nett;
    return t(at.label) + " Ø" + p.diameter;
  }
  if (p.maltype === "beslag")
    return t((BESLAG_TYPER[p.beslagType] || BESLAG_TYPER.l).label);
  if (p.maltype === "stal") return t(p.del === "soyle" ? "Søyle" : "Bjelke") + " " + (p.profil || "");
  if (p.maltype === "fagverk") return t("Fagverk halvdel");
  if (p.maltype === "hulldekke") return "HD" + p.tykkelse;
  return t(MALTYPER[p.maltype].label);
}

// ---------- Vasking ----------
// Plasseringene kommer fra localStorage, fra SharePoint-biblioteket og fra
// Workerens JSON på byggeplassen. Ukjente felter slipper aldri inn — samme
// prinsipp som vaskMarkering i markers.js.
function tall(v, min, maks, std) {
  const n = Number(v);
  // 0 og tomt felt betyr «ikke satt» — da gjelder standardverdien, ikke
  // minstemålet. En bredde på 0 skal ikke bli en plate på 10 cm.
  if (!isFinite(n) || n <= 0) return std;
  return Math.max(min, Math.min(maks, n));
}

export function vaskFarge(v) {
  const s = String(v || "").trim();
  return /^#[0-9a-fA-F]{6}$/.test(s) ? s.toLowerCase() : "#8fa3b8";
}

export function vaskMateriell(p) {
  if (!p || typeof p !== "object") return null;
  const mal = MALTYPER[p.maltype];
  if (!mal) return null;
  const ut = {
    id: String(p.id || "").slice(0, 40),
    maltype: p.maltype,
    navn: String(p.navn || "").slice(0, 80),
    farge: vaskFarge(p.farge),
    // faste mål kan ikke overstyres — en kassett ER 600 × 3000
    lengde: mal.fast ? mal.lengde : tall(p.lengde, 100, 30000, mal.standard.lengde),
    bredde: mal.fast ? mal.bredde : tall(p.bredde, 100, 30000, mal.standard.bredde),
    tykkelse: mal.fast ? mal.tykkelse
      : (p.maltype === "sandwich" ? tall(p.tykkelse, 30, 500, mal.tykkelse)
      // Beslagets profilhøyde er et ekte mål brukeren setter, ikke en fast
      // maltype-egenskap: et toppbeslag på 100 mm og et på 300 er samme vare
      // i ulik høyde.
      : (p.maltype === "beslag" ? tall(p.tykkelse, 10, 1000, mal.tykkelse) : mal.tykkelse)),
    antall: Math.round(tall(p.antall, 1, MATERIELL_MAKS_ANTALL, 1)),
    x: Number(p.x) || 0, y: Number(p.y) || 0, z: Number(p.z) || 0,
    rot: Number(p.rot) || 0,
    // 🏗 Vekt for hele objektet/bunken slik kranen løfter det (Løfteplan,
    // Emil 30.10). 0 = ukjent. Skrives inn i Løfteplan-lista i tårnkranen.
    vektKg: Math.max(0, Math.min(200000, Math.round(Number(p.vektKg) || 0))),
    // skjult = midlertidig ute av visningen (vises igjen fra panelet).
    // Feltet følger med i eksporten, så byggeplassen viser det samme som deg.
    skjult: p.skjult === true
  };
  if (p.maltype === "beslag") {
    ut.beslagType = BESLAG_TYPER[p.beslagType] ? p.beslagType : "l";
    ut.flens = tall(p.flens, 5, 500, mal.standard.flens);
  }
  if (p.maltype === "stal") {
    // Små profiler (CFSHS 80) er smalere enn de 100 mm de andre maltypene har
    // som minstemål — stålet får sine egne grenser
    ut.bredde = tall(p.bredde, 10, 2000, mal.standard.bredde);
    ut.tykkelse = tall(p.tykkelse, 10, 2000, mal.standard.tykkelse);
    ut.profil = String(p.profil || "").slice(0, 40);
    ut.del = p.del === "soyle" ? "soyle" : "bjelke";
    ut.form = STAL_FORMER.includes(p.form) ? p.form : "rekt";
    ut.godstykkelse = Math.max(0, Math.min(200, Number(p.godstykkelse) || 0));
  }
  if (p.maltype === "fagverk") {
    ut.bredde = tall(p.bredde, 100, 6000, mal.standard.bredde);
    ut.tykkelse = tall(p.tykkelse, 10, 1000, mal.standard.tykkelse);
    // Stavene: bare tall innenfor halvdelen, og maks FV_MAKS_STAVER
    ut.staver = (Array.isArray(p.staver) ? p.staver : []).slice(0, FV_MAKS_STAVER).map(q => {
      if (!Array.isArray(q)) return null;
      const n = q.slice(0, 5).map(Number);
      if (!n.every(Number.isFinite) || n.slice(0, 4).some(x => Math.abs(x) > 40000)) return null;
      return [n[0], n[1], n[2], n[3], Math.max(10, Math.min(1000, n[4])), String(q[5] || "").slice(0, 40)];
    }).filter(Boolean);
    ut.kgHalv = Math.max(0, Number(p.kgHalv) || 0);
    // Bunkens nøkkel (stalbunker-regn.js): en flyttet bunke finner plassen sin igjen
    ut.nokkel = String(p.nokkel || "").slice(0, 200);
    if (!ut.staver.length) return null;
  }
  if (p.maltype === "hulldekke") {
    const tt = Number(p.tykkelse);
    ut.tykkelse = HD_TYKKELSER.includes(tt) ? tt : MALTYPER.hulldekke.tykkelse;
    ut.bredde = tall(p.bredde, 300, 1200, 1200);         // kappet smalere, aldri bredere enn 1200
    ut.lengde = tall(p.lengde, 1000, 20000, 8000);
  }
  if (p.maltype === "armering") {
    ut.armType = ARM_TYPER[p.armType] ? p.armType : "nett";
    ut.diameter = ARM_DIM.includes(Number(p.diameter)) ? Number(p.diameter) : 12;
    // «tykkelsen» til ett lag i bunten: et nett er to kryssende stanglag
    ut.tykkelse = ut.armType === "nett" ? ut.diameter * 2 : ut.diameter;
  }
  if (!ut.id) return null;
  return ut;
}

export function vaskMateriellListe(liste) {
  return (Array.isArray(liste) ? liste : []).map(vaskMateriell).filter(Boolean);
}

// Det som sendes ut til byggeplassen (og lagres lokalt) — vasket, aldri rått.
export function materiellForEksport() {
  return vaskMateriellListe(S.materiell);
}

// ---------- Mønsterreglene (rene tall, testbare uten three.js) ----------

// Hele bølger, alltid: antall perioder rundes til nærmeste, minst 1, og
// perioden strekkes så mønsteret fyller bredden NØYAKTIG. En TRP på 6000 mm
// med deling 250 får 24 hele bølger; en på 6100 får 24 litt bredere.
export function antallPerioder(breddeMm, delingMm) {
  return Math.max(1, Math.round((Number(breddeMm) || 0) / (Number(delingMm) || 250)));
}

// Trapesprofilen som polylinje: [x, y]-punkter i mm, x fra 0 til bredde.
// Per periode: bunn → skrå opp → topp → skrå ned → bunn.
export function trpProfil(breddeMm, delingMm, hoydeMm) {
  const n = antallPerioder(breddeMm, delingMm);
  const T = breddeMm / n;
  const pkt = [[0, 0]];
  for (let i = 0; i < n; i++) {
    const x0 = i * T;
    pkt.push([x0 + 0.30 * T, 0], [x0 + 0.40 * T, hoydeMm],
             [x0 + 0.60 * T, hoydeMm], [x0 + 0.70 * T, 0], [x0 + T, 0]);
  }
  return pkt;
}

// 🔩 Beslagets tverrsnitt som polylinje: [x, y]-punkter i mm, sentrert om
// x = 0 slik ribbonMesh forventer profiler. Formene er de samme som
// js/veggelement/blikk.js brekker på bygget (tvsnHjorneBein, tvsnTopp,
// tvsnHat) — her ligger de bare flatt som en vare i en bunke.
//
//   L   ett ben opp, ett ut            U   bunn med ben på begge sider
//   hat flens — opp — hatt — ned — flens
//
// Ren tallfunksjon, ingen three.js: testes i Node som trpProfil.
export function beslagProfil(beslagType, breddeMm, hoydeMm, flensMm) {
  const b = Math.max(1, Number(breddeMm) || 0);
  const h = Math.max(1, Number(hoydeMm) || 0);
  const f = Math.max(0, Number(flensMm) || 0);
  // Punktene går fra x = 0 og OPPOVER, aldri sentrert: ribbonPosisjoner
  // sentrerer selv om `bredde/2`, og den leser bredden av SISTE punkt. Et
  // ferdig sentrert profil ville blitt forskjøvet en gang til — samme
  // kontrakt som trpProfil holder.
  if (beslagType === "u") {
    // bunnen ligger på underlaget, bena står opp
    return [[0, h], [0, 0], [b, 0], [b, h]];
  }
  if (beslagType === "hat") {
    return [[0, 0], [f, 0], [f, h], [f + b, h], [f + b, 0], [f + b + f, 0]];
  }
  // L: det liggende benet er bredden, det stående er høyden
  return [[0, 0], [b, 0], [b, h]];
}

// 🩻 Armeringens geometri som rene SEGMENTER: [[x1,y1,z1],[x2,y2,z2]] i mm.
// Alle formene ligger flatt på bakken slik de leveres, sentrert om origo,
// med senterlinja løftet én radius (r = Ø/2) så stanga hviler PÅ underlaget.
// Ren tallfunksjon — testes i Node uten three.js.
export function armeringSegmenter(armType, lengdeMm, breddeMm, diamMm) {
  const L = Number(lengdeMm) || 0, B = Number(breddeMm) || 0, d = Number(diamMm) || 12;
  const r = d / 2, seg = [];
  const s = (x1, y1, z1, x2, y2, z2) => seg.push([[x1, y1, z1], [x2, y2, z2]]);
  if (armType === "stang") {
    s(-L / 2, r, 0, L / 2, r, 0);
  } else if (armType === "nett") {
    // standardnett: maskevidde 150 mm. På ekstreme mål økes steget så et
    // nett aldri blir mer enn ~40 stenger per retning i scenen.
    const steg = (dim) => Math.max(150, Math.ceil(dim / 40 / 50) * 50);
    const sX = steg(L), sZ = steg(B);
    // langsgående stenger (langs x) nederst, tverrstenger oppå (kryss-lag)
    for (let i = 0; i <= Math.floor(B / sZ); i++) {
      const z = -B / 2 + i * sZ;
      s(-L / 2, r, z, L / 2, r, z);
    }
    for (let i = 0; i <= Math.floor(L / sX); i++) {
      const x = -L / 2 + i * sX;
      s(x, 3 * r, -B / 2, x, 3 * r, B / 2);
    }
  } else if (armType === "ubojle" || armType === "ukrok") {
    // U-en ligger flatt: bunnen (bredden) i den ene enden, bena langs lengden
    s(-B / 2, r, -L / 2, B / 2, r, -L / 2);
    s(-B / 2, r, -L / 2, -B / 2, r, L / 2);
    s(B / 2, r, -L / 2, B / 2, r, L / 2);
    if (armType === "ukrok") {
      // endekrok: 90° innover i enden av hvert ben, lengde 8 × Ø
      const k = Math.min(8 * d, B / 2);
      s(-B / 2, r, L / 2, -B / 2 + k, r, L / 2);
      s(B / 2, r, L / 2, B / 2 - k, r, L / 2);
    }
  } else if (armType === "bojle") {
    // lukket rektangel (bøyle) — fire sider
    s(-L / 2, r, -B / 2, L / 2, r, -B / 2);
    s(-L / 2, r, B / 2, L / 2, r, B / 2);
    s(-L / 2, r, -B / 2, -L / 2, r, B / 2);
    s(L / 2, r, -B / 2, L / 2, r, B / 2);
  } else if (armType === "vinkel") {
    // 90°-vinkel: to ben
    s(-L / 2, r, -B / 2, L / 2, r, -B / 2);
    s(-L / 2, r, -B / 2, -L / 2, r, B / 2);
  }
  return seg;
}

// Profilen ekstrudert til et bånd: posisjoner (ikke-indeksert, to trekanter
// per segment) for en plate der profilen går på tvers (z = BREDDEN) og
// lengden langs x — SAMME akser som boksene (sokkel og kassett), der x alltid
// er lengden. Første utgave hadde dette byttet om, og da lå plata 90° feil i
// forhold til sin egen stabel-sokkel (Emils bilder 19.08).
// Alt i METER inn, meter ut. Sentrert om origo i x/z, y fra 0 og opp.
export function ribbonPosisjoner(profilM, lengdeM) {
  const ut = [];
  const x0 = -lengdeM / 2, x1 = lengdeM / 2;
  const bredde = profilM[profilM.length - 1][0];
  for (let i = 0; i < profilM.length - 1; i++) {
    const [az, ay] = profilM[i], [bz, by] = profilM[i + 1];
    const z0 = az - bredde / 2, z1 = bz - bredde / 2;
    // to trekanter: (x0,a)-(x0,b)-(x1,b) og (x0,a)-(x1,b)-(x1,a)
    ut.push(x0, ay, z0, x0, by, z1, x1, by, z1,
            x0, ay, z0, x1, by, z1, x1, ay, z0);
  }
  return ut;
}

// Stabelens totale høyde i mm: alle enhetene under + den øverste i full høyde.
export function stabelHoydeMm(maltype, antall, tykkelseMm) {
  const mal = MALTYPER[maltype];
  if (!mal) return 0;
  const n = Math.max(1, Math.round(Number(antall) || 1));
  const tyktLag = maltype === "sandwich" || maltype === "armering";
  const enhet = tyktLag
    ? (Number(tykkelseMm) || mal.tykkelse) + mal.stabling
    : mal.stabling;
  const topp = tyktLag ? (Number(tykkelseMm) || mal.tykkelse) : mal.tykkelse;
  return (n - 1) * enhet + topp;
}

// Millimeter → sceneenheter. Scenen står i MODELLENS enhet (mm-modell teller
// i mm), så 1 meter = 1 / S.enhetSkala sceneenheter.
export function mmTilScene(mm) {
  return (Number(mm) || 0) / 1000 / (S.enhetSkala || 1);
}

// ---------- Mengder ----------
// Rader til computeQuantities i elements.js — én rad PER ENHET, så «Antall» i
// panelet og i CSV-en teller plater, ikke stabler. Tallene er PARAMETRISKE
// (fra målene brukeren satte), ikke gjettet fra geometri.
let mengdeTeller = 0;
export function materiellMengdeRader() {
  const ut = [];
  mengdeTeller = 0;
  const takBunker = S.takBunkeIder ? S.takBunkeIder() : new Set();
  // 🟫 Blikkbunkene likeså — men BARE når blikket på bygget faktisk telles
  // (det er tegnet). Ellers ville blikket forsvinne helt fra Mengder.
  if (S.blikkBunkeIder && S.blikkMengdeRader && S.blikkMengdeRader().length)
    for (const id of S.blikkBunkeIder()) takBunker.add(id);
  // 🧱 SW-generatorens leveransestabler er SW-elementene på bygget, pakket om.
  // De telles der (leggSwIMengder), ikke en gang til her (Emil 13.10).
  if (S.swBunkeIder) for (const id of S.swBunkeIder()) takBunker.add(id);
  for (const p of vaskMateriellListe(S.materiell)) {
    // 🔩 Stålbunkene er stålet I MODELLEN, pakket om. Det står allerede i
    // Mengder (fra IFC-en) — telles det her også, bestilles det to ganger.
    // Mengdelista for bunkene ligger i Materiell-panelet.
    if (p.maltype === "stal" || p.maltype === "fagverk") continue;
    // 🏔 Takets egne TRP-bunker er platene som står på taket — de telles der
    // (takMengdeRader i veggelement/tak.js), ikke en gang til her (12.10).
    if (takBunker.has(p.id)) continue;
    const label = materiellTypeLabel(p);
    const L = p.lengde / 1000, B = p.bredde / 1000, H = p.tykkelse / 1000;
    const key = (p.navn || label) + " · " + label;
    for (let i = 0; i < p.antall; i++) {
      mengdeTeller++;
      ut.push({
        id: -(1000000 + mengdeTeller),   // syntetisk, kolliderer aldri med IFC-id-er
        matId: p.id,                     // 💰 objektet raden kom fra («Vis i modellen», 12.10)
        key, name: p.navn || label, objType: label,
        type: "Materiell", material: label,
        L, B, H, len: Math.max(L, B, H),
        vol: 0, area: L * B, forskaling: 0,
        // 🧱 Hulldekker: vekten fra tabellen (kg/m² × areal), per element
        kg: p.maltype === "hulldekke" ? hulldekkeKg(p) : 0, kgGeo: 0, kjentVekt: p.maltype === "hulldekke", umuligVolum: false,
        vektKilde: p.maltype === "hulldekke" ? "tabell" : "", profil: "", nomKgPerM: 0, avvik: null
      });
    }
  }
  return ut;
}

// Legger materiell-radene inn i mengde-uttaket. Kalles fra computeQuantities —
// muterer groups/rows på samme form som hovedløkka, så resten av panelet
// (filter, CSV, sum) virker uten å vite at radene ikke kom fra IFC-en.
export function leggMateriellIMengder(groups, rows) {
  for (const r of materiellMengdeRader()) {
    if (!groups.has(r.key)) groups.set(r.key,
      { count: 0, length: 0, vol: 0, area: 0, flate: 0, forskaling: 0, kg: 0, kgGeo: 0,
        utenVekt: 0, umulige: 0, nominelle: 0, type: r.type, material: r.material });
    const g = groups.get(r.key);
    // 📦 Materiell har parametriske mål, ikke geometri å gruppere i plan.
    // «Største flate» er da den samme flata som arealet allerede er regnet av,
    // så de to kolonnene får samme tall – og ingen av dem blir tomme.
    if (r.flate === undefined) r.flate = r.area;
    g.count++; g.length += r.len; g.area += r.area; g.flate += r.flate;
    if (r.kg > 0) { g.kg += r.kg; g.nominelle = (g.nominelle || 0) + 1; } else g.utenVekt++;
    rows.push(r);
  }
}

// ---------- three.js-bygging ----------
export const materiellGroup = new THREE.Group();
scene.add(materiellGroup);
// Laget melder inn hva det kan (se EKSTRA_LAG i js/state.js). Gjennomsiktig
// trenger bare gruppa; «Vis alle» trenger å vite om noe er skjult og å kunne
// hente det fram igjen — materiellet har TO skjulinger: per maltype (🎨
// Utseende) og per objekt (p.skjult, fra 📦-panelet). Begge må med, ellers
// står «Vis alle» der og ser ut som den ikke virker.
registrerEkstraGruppe(materiellGroup, {
  id: "materiell",
  navn: "Materiell",
  noeSkjult: () => skjulteMaltyper.size > 0 ||
    (S.materiell || []).some(p => p && p.skjult),
  visAlt() {
    if (!this.noeSkjult()) return;
    skjulteMaltyper.clear();
    for (const p of (S.materiell || [])) if (p) p.skjult = false;
    tegnMateriell();
    lagreMateriellLokalt();
    S.qtyCache = null;
    if (S.tegnMateriellPanel) S.tegnMateriellPanel();
  },
  skjulTilstand: () => ({
    maltyper: [...skjulteMaltyper],
    ider: (S.materiell || []).filter(p => p && p.skjult).map(p => p.id)
  }),
  settSkjulTilstand(v) {
    const t = v || {};
    skjulteMaltyper.clear();
    for (const k of (t.maltyper || [])) skjulteMaltyper.add(k);
    const skjulte = new Set(t.ider || []);
    for (const p of (S.materiell || [])) if (p) p.skjult = skjulte.has(p.id);
    tegnMateriell();
    lagreMateriellLokalt();
    S.qtyCache = null;
    if (S.tegnMateriellPanel) S.tegnMateriellPanel();
  },

  // 📊 Mengder: radene sto før som et navngitt kall i elements.js. Samme
  // funksjon, bare meldt inn som en evne.
  mengder: (groups, rows) => leggMateriellIMengder(groups, rows),

  // 🔎 Elementsøk. Objektene har ingen ExpressID og lå derfor utenfor
  // søkeindeksen — søkte du på navnet du selv ga en leveranse, fikk du null
  // treff. Skjulte objekter er med: de skal kunne finnes igjen.
  sokRader: () => vaskMateriellListe(S.materiell).map(p => {
    const label = t(MALTYPER[p.maltype].label);
    const under = [label, p.lengde + "×" + p.bredde + " mm",
      p.antall > 1 ? p.antall + t(" stk") : ""].filter(Boolean).join(" · ");
    return {
      id: p.id, navn: p.navn || label, under,
      s: ((p.navn || "") + " " + label + " " + p.id).toLowerCase()
    };
  }),
  // 🎨 Utseende: radene bor lenger nede i fila (S.materiellUtseendeRader) fordi
  // de trenger skjulteMaltyper. Her meldes bare evnen inn, så BEGGE utgavene av
  // fargepanelet får radene — kontoret og byggeplassen.
  utseendeRader(body) { if (S.materiellUtseendeRader) S.materiellUtseendeRader(body); },
  gaTil(id) {
    const o = materiellGroup.children.find(x => x.userData.materiellId === id);
    if (!o) return;
    const boks = new THREE.Box3().setFromObject(o);
    flyTil(boks.getCenter(new THREE.Vector3()),
           boks.getSize(new THREE.Vector3()).length());
    S.materiellValgtId = id;
    oppdaterMateriellValgEffekt();
  }
});

// ═══════════ 📱 BYGGEPLASS: TRYKK PÅ EN BUNKE FOR Å SE HVA DET ER ═══════════
//
// Emil 30.09: bunkene fra SW-, blikk- og tak-generatoren «går ikke an å trykke
// på for å se info i storm byggeplass». På kontoret eier materiell.js valget
// (egne lyttere), men den lastes ikke på byggeplassen — der hadde laget ingen
// «plukk» i det hele tatt. Nå får det det, BARE på byggeplassen: lett-main.js
// spør pickEkstra, og da vinner det som ligger nærmest fingeren (modell,
// SW-element, takplate eller bunke). Kontorets kontrakt er urørt.
const _mNdc = new THREE.Vector2();
function materiellLag() { return EKSTRA_LAG.find(l => l.gruppe === materiellGroup); }
if (LETT) Object.assign(materiellLag() || {}, {
  plukk(cx, cy) {
    if (!materiellGroup.visible || !materiellGroup.children.length) return null;
    const r = canvas.getBoundingClientRect();
    _mNdc.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(_mNdc, camera);
    const treff = raycaster.intersectObjects(materiellGroup.children, true);
    for (const h of treff) {
      if (h.object.isSprite) continue;           // navnelappen er ikke bunken
      let o = h.object;
      while (o && o.userData.materiellId === undefined) o = o.parent;
      if (o) return { id: o.userData.materiellId, avstand: h.distance };
    }
    return null;
  },
  velg(ider) {
    S.materiellValgtId = (ider && ider[0]) || null;
    oppdaterMateriellValgEffekt();
  },
  valgte: () => (S.materiellValgtId ? [S.materiellValgtId] : []),
  // «Skjul» fra flervalget: bare i denne visningen (dataene eies av Workeren).
  skjul(ider) {
    const sett = new Set((ider || []).map(String));
    for (const p of (S.materiell || [])) if (p && sett.has(String(p.id))) p.skjult = true;
    tegnMateriell();
    // Samme lagring som visAlt/settSkjulTilstand, så skjulingen og ↩ Angre av
    // den står likt (lagreMateriellLokalt gjør ingenting på byggeplassen,
    // der Workeren eier dataene — dette laget kjører bare der i dag).
    lagreMateriellLokalt();
    S.qtyCache = null;
    if ($("propPanel")) $("propPanel").classList.remove("open");
  },
  visEgenskaper(id) {
    const p = vaskMateriellListe(S.materiell).find(x => x.id === id);
    if (!p || !$("propTitle")) return;
    const rad = (k, v, navn) => '<div class="prop-row"' + (navn ? " data-navn" : "") + '><div class="k">' + esc(k) +
      '</div><div class="v">' + esc(String(v)) + '</div></div>';
    $("propTitle").textContent = materiellTypeLabel(p);
    $("propBody").innerHTML =
      rad(t("Navn"), p.navn || materiellTypeLabel(p), true) +
      rad(t("Antall"), p.antall + t(" stk")) +
      rad(t("Lengde"), p.lengde + " mm") +
      rad(t("Bredde"), p.bredde + " mm") +
      (p.maltype === "sandwich" || p.maltype === "beslag" ? rad(t("Tykkelse"), p.tykkelse + " mm") : "");
    apnePanel("propPanel");
  }
});

// Navnelappene: konstant størrelse på skjermen nært, men med TAK langt unna
// (maks 0.9 m i virkeligheten, skjult under 7 px) — samme regel som riggen.
// Emil 25.09: uten taket vokste lappene når man zoomet ut og dekket bygget.
// 📱 Byggeplassen (Emil 30.09: «viser ikke navn med tekstboks»): med taket på
// 0,9 m ble lappene 7–10 px høye på en telefon et stykke unna — eller skjult
// helt. Der får de dobbelt så høyt tak (1,8 m). Kontoret er som før.
export const LAPP_MAKS_BYGG_M = 1.8;
frameHooks.push(() => skalerLapperMedTak(materiellGroup, LETT ? LAPP_MAKS_BYGG_M : undefined));

function lambert(farge) {
  return new THREE.MeshLambertMaterial({ color: farge, side: THREE.DoubleSide });
}

function ribbonMesh(profilMm, lengdeMm, farge) {
  const profilM = profilMm.map(([x, y]) => [mmTilScene(x), mmTilScene(y)]);
  const pos = ribbonPosisjoner(profilM, mmTilScene(lengdeMm));
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pos), 3));
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, lambert(farge));
}

function boks(bMm, hMm, lMm, farge) {
  const m = new THREE.Mesh(
    new THREE.BoxGeometry(mmTilScene(bMm), mmTilScene(hMm), mmTilScene(lMm)),
    lambert(farge));
  return m;
}

// Mørkere utgave av objektfargen til stabel-sokkelen, så toppen skiller seg ut.
export function morkere(hex) {
  const f = vaskFarge(hex);
  const n = parseInt(f.slice(1), 16);
  const k = (v) => Math.max(0, Math.round(v * 0.72));
  return "#" + [k(n >> 16 & 255), k(n >> 8 & 255), k(n & 255)]
    .map(v => v.toString(16).padStart(2, "0")).join("");
}

// Én enhet av malen, med origo i underkant. Returnerer en gruppe.
// Én armeringsstang: sylinder fra punkt a til punkt b (mm), Ø = dMm.
// 8 radialsegmenter er nok — armering leses på farge, form og lapp, ikke
// på rundheten, og en bunt på 50 nett skal ikke koste hundretusen trekanter.
function stang3D(a, b, dMm, farge) {
  const p1 = new THREE.Vector3(mmTilScene(a[0]), mmTilScene(a[1]), mmTilScene(a[2]));
  const p2 = new THREE.Vector3(mmTilScene(b[0]), mmTilScene(b[1]), mmTilScene(b[2]));
  const len = p1.distanceTo(p2);
  const r = mmTilScene(dMm / 2);
  const m = new THREE.Mesh(
    new THREE.CylinderGeometry(r, r, len, 8),
    new THREE.MeshLambertMaterial({ color: farge })
  );
  m.position.copy(p1).add(p2).multiplyScalar(0.5);
  const dir = p2.clone().sub(p1).normalize();
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
  return m;
}

// 🔩 Ett stålprofil som ligger: tverrsnittet (I, hulprofil, rør, U, L eller
// massiv firkant) trukket ut langs lengden (x). Underkanten står i y = 0 og
// midten i z = 0, som de andre enhetene. Godstykkelsen er tegnet tykkere enn
// den er når den er ukjent — det er et bilde av bunken, ikke en beregning.
function stalForm(p) {
  const b = p.bredde, h = p.tykkelse, tt = Math.max(4, p.godstykkelse || Math.min(b, h) * 0.08);
  const sh = new THREE.Shape();
  const rekt = (form, x0, y0, x1, y1) => { form.moveTo(x0, y0); form.lineTo(x1, y0); form.lineTo(x1, y1); form.lineTo(x0, y1); form.lineTo(x0, y0); };
  if (p.form === "I") {
    const tw = Math.max(4, tt * 0.65);
    sh.moveTo(-b / 2, 0); sh.lineTo(b / 2, 0); sh.lineTo(b / 2, tt); sh.lineTo(tw / 2, tt); sh.lineTo(tw / 2, h - tt);
    sh.lineTo(b / 2, h - tt); sh.lineTo(b / 2, h); sh.lineTo(-b / 2, h); sh.lineTo(-b / 2, h - tt); sh.lineTo(-tw / 2, h - tt);
    sh.lineTo(-tw / 2, tt); sh.lineTo(-b / 2, tt); sh.lineTo(-b / 2, 0);
  } else if (p.form === "U") {
    sh.moveTo(-b / 2, 0); sh.lineTo(b / 2, 0); sh.lineTo(b / 2, tt); sh.lineTo(-b / 2 + tt, tt); sh.lineTo(-b / 2 + tt, h - tt);
    sh.lineTo(b / 2, h - tt); sh.lineTo(b / 2, h); sh.lineTo(-b / 2, h); sh.lineTo(-b / 2, 0);
  } else if (p.form === "L") {
    sh.moveTo(-b / 2, 0); sh.lineTo(b / 2, 0); sh.lineTo(b / 2, tt); sh.lineTo(-b / 2 + tt, tt); sh.lineTo(-b / 2 + tt, h); sh.lineTo(-b / 2, h); sh.lineTo(-b / 2, 0);
  } else if (p.form === "T") {
    const tw = Math.max(4, tt * 0.9);
    sh.moveTo(-tw / 2, 0); sh.lineTo(tw / 2, 0); sh.lineTo(tw / 2, h - tt); sh.lineTo(b / 2, h - tt); sh.lineTo(b / 2, h);
    sh.lineTo(-b / 2, h); sh.lineTo(-b / 2, h - tt); sh.lineTo(-tw / 2, h - tt); sh.lineTo(-tw / 2, 0);
  } else if (p.form === "CHS") {
    sh.absarc(0, h / 2, b / 2, 0, Math.PI * 2, false);
    const hull = new THREE.Path(); hull.absarc(0, h / 2, Math.max(1, b / 2 - tt), 0, Math.PI * 2, true); sh.holes.push(hull);
  } else {
    rekt(sh, -b / 2, 0, b / 2, h);
    if (p.form === "RHS") { const hull = new THREE.Path(); hull.moveTo(-b / 2 + tt, tt); hull.lineTo(-b / 2 + tt, h - tt); hull.lineTo(b / 2 - tt, h - tt); hull.lineTo(b / 2 - tt, tt); hull.lineTo(-b / 2 + tt, tt); sh.holes.push(hull); }
  }
  return sh;
}
function stalMesh(p) {
  const geo = new THREE.ExtrudeGeometry(stalForm(p), { depth: p.lengde, bevelEnabled: false, curveSegments: 10 });
  // Uttrekket går langs +z i formens rom: dreies så lengden ligger langs x
  geo.translate(0, 0, -p.lengde / 2);
  geo.rotateY(Math.PI / 2);
  const s = mmTilScene(1);
  geo.scale(s, s, s);
  return new THREE.Mesh(geo, lambert(p.farge));
}
// Strøene under hvert lag: tre treklosser på tvers av bunken.
function stalStroer(gruppe, p) {
  const dybde = stalBunkeDybde(p.antall, p.bredde) + 200;
  const lag = Math.ceil(p.antall / perLag(p.antall));
  for (let l = 0; l < lag; l++) for (const f of [-0.38, 0, 0.38]) {
    const s = boks(STRO_MM, STRO_MM, dybde, "#a0784a");
    s.position.set(mmTilScene(f * p.lengde), mmTilScene(l * (p.tykkelse + STRO_MM) + STRO_MM / 2), 0);
    gruppe.add(s);
  }
}

// Strøene under hver halvdel i fagverkbunken: tre på tvers, i hver stabel.
function fagverkStroer(gruppe, p) {
  const stabler = Math.ceil(p.antall / FV_PER_STABEL);
  for (let st = 0; st < stabler; st++) {
    const iSt = Math.min(FV_PER_STABEL, p.antall - st * FV_PER_STABEL);
    const [, side] = fagverkOffset(p.antall, p.bredde, p.tykkelse, st * FV_PER_STABEL);
    for (let l = 0; l < iSt; l++) for (const f of [-0.4, 0, 0.4]) {
      const s = boks(FV_STRO_MM, FV_STRO_MM, p.bredde + 200, "#a0784a");
      s.position.set(mmTilScene(f * p.lengde), mmTilScene(l * (p.tykkelse + FV_STRO_MM) + FV_STRO_MM / 2), mmTilScene(side));
      gruppe.add(s);
    }
  }
}

// 🧱 Hulldekkets tverrsnitt: fasede kanter nede, fugekant (smalere topp) på
// langsidene, og hullene – runde på de tynne, avlange på de tykke. Ekstrudert
// langs lengden, så hullene går tvers gjennom og synes i endene.
export function hulldekkeHull(bredde, tykkelse) {
  const n = HD_HULL[tykkelse] || Math.max(3, Math.round(bredde / 180));
  const antall = Math.max(1, Math.round(n * Math.min(1, bredde / 1200)));
  const steg = bredde / antall;
  const h = tykkelse * (tykkelse <= 265 ? 0.68 : 0.72);
  const b = Math.min(steg * 0.8, tykkelse <= 265 ? h : steg * 0.78);
  return Array.from({ length: antall }, (_, i) => ({ x: -bredde / 2 + steg * (i + 0.5), y: tykkelse / 2, b, h }));
}
function hulldekkeMesh(p) {
  const b = p.bredde, h = p.tykkelse, f = 10, kant = 15;
  const sh = new THREE.Shape();
  sh.moveTo(-b / 2 + f, 0); sh.lineTo(b / 2 - f, 0); sh.lineTo(b / 2, f);
  sh.lineTo(b / 2, h * 0.75); sh.lineTo(b / 2 - kant, h * 0.85); sh.lineTo(b / 2 - kant, h);
  sh.lineTo(-b / 2 + kant, h); sh.lineTo(-b / 2 + kant, h * 0.85); sh.lineTo(-b / 2, h * 0.75);
  sh.lineTo(-b / 2, f); sh.lineTo(-b / 2 + f, 0);
  for (const q of hulldekkeHull(b, h)) {
    const hull = new THREE.Path(), r = Math.min(q.b, q.h) / 2;
    if (Math.abs(q.b - q.h) < 1) hull.absarc(q.x, q.y, r, 0, Math.PI * 2, true);
    else {
      // avlangt: to halvsirkler oppe og nede med rette sider
      const rr = q.b / 2, y0 = q.y - q.h / 2 + rr, y1 = q.y + q.h / 2 - rr;
      hull.absarc(q.x, y1, rr, 0, Math.PI, false);
      hull.absarc(q.x, y0, rr, Math.PI, Math.PI * 2, false);
    }
    sh.holes.push(hull);
  }
  const geo = new THREE.ExtrudeGeometry(sh, { depth: p.lengde, bevelEnabled: false, curveSegments: 8 });
  geo.translate(0, 0, -p.lengde / 2);
  geo.rotateY(Math.PI / 2);
  const s = mmTilScene(1);
  geo.scale(s, s, s);
  return new THREE.Mesh(geo, lambert(p.farge));
}

function byggEnhet(p) {
  const g = new THREE.Group();
  const mal = MALTYPER[p.maltype];
  if (p.maltype === "trp") {
    g.add(ribbonMesh(trpProfil(p.bredde, mal.deling, mal.profilHoyde), p.lengde, p.farge));
  } else if (p.maltype === "sandwich") {
    // kjerne (isolasjonen) i lys grå — endene viser at det ER en sandwich.
    // x = lengden, z = bredden — samme akser som båndene og sokkelen.
    const kjerne = boks(p.lengde - 4, p.tykkelse - 8, p.bredde - 4, "#e8e4da");
    kjerne.position.y = mmTilScene(p.tykkelse / 2);
    g.add(kjerne);
    // blikk med mikroprofil på begge sider, i objektets farge
    const topp = ribbonMesh(trpProfil(p.bredde, mal.deling, mal.profilHoyde), p.lengde, p.farge);
    topp.position.y = mmTilScene(p.tykkelse - mal.profilHoyde);
    const bunn = ribbonMesh(trpProfil(p.bredde, mal.deling, mal.profilHoyde), p.lengde, p.farge);
    bunn.scale.y = -1;   // profilen bøyer NED på undersiden
    bunn.position.y = mmTilScene(mal.profilHoyde);
    g.add(topp, bunn);
  } else if (p.maltype === "beslag") {
    // Tynnplate: ribbonen ER beslaget. Ingen bokser å gi det tykkelse med —
    // 1 mm stål tegnet som en boks blir usynlig uansett, og en flate leses
    // riktig fra alle kanter fordi materialet er DoubleSide.
    g.add(ribbonMesh(beslagProfil(p.beslagType, p.bredde, p.tykkelse, p.flens), p.lengde, p.farge));
  } else if (p.maltype === "armering") {
    // hver stang er en lav-poly sylinder (8 sider) langs sitt segment
    for (const [a, b] of armeringSegmenter(p.armType, p.lengde, p.bredde, p.diameter))
      g.add(stang3D(a, b, p.diameter, p.farge));
  } else if (p.maltype === "stal") {
    g.add(stalMesh(p));
  } else if (p.maltype === "fagverk") {
    // Liggende halvdel: u langs lengden (x), v på tvers (z), staven så tykk
    // som profilet er bredt. Midt i (0, 0) som de andre enhetene.
    for (const [u0, v0, u1, v1, b] of p.staver) {
      const a = new THREE.Vector3(mmTilScene(u0 - p.lengde / 2), mmTilScene(b / 2), mmTilScene(v0 - p.bredde / 2));
      const c = new THREE.Vector3(mmTilScene(u1 - p.lengde / 2), mmTilScene(b / 2), mmTilScene(v1 - p.bredde / 2));
      const v = new THREE.Vector3().subVectors(c, a), l = v.length();
      if (!(l > 0)) continue;
      const m = new THREE.Mesh(new THREE.BoxGeometry(mmTilScene(b), mmTilScene(b), l), lambert(p.farge));
      m.position.copy(a).addScaledVector(v, 0.5);
      m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), v.normalize());
      g.add(m);
    }
  } else if (p.maltype === "hulldekke") {
    // to strøer under (ca. 1/5 inn fra endene), elementet oppå med hullene i endene
    for (const f of [-0.3, 0.3]) {
      const st = boks(100, HD_STRO_MM, p.bredde + 150, "#a0784a");
      st.position.set(mmTilScene(f * p.lengde), mmTilScene(HD_STRO_MM / 2), 0);
      g.add(st);
    }
    const el = hulldekkeMesh(p);
    el.position.y = mmTilScene(HD_STRO_MM);
    g.add(el);
  } else if (p.maltype === "kassett") {
    // ligger med plankesiden ned: planker 98 mm + plate 21 mm øverst
    const plankeH = 98, plateH = 21;
    const plate = boks(p.lengde, plateH, p.bredde, p.farge);
    plate.position.y = mmTilScene(plankeH + plateH / 2);
    g.add(plate);
    const plankeFarge = morkere(p.farge);
    // ramme langs begge langsider
    for (const s of [-1, 1]) {
      const rail = boks(p.lengde, plankeH, 48, plankeFarge);
      rail.position.set(0, mmTilScene(plankeH / 2), s * mmTilScene(p.bredde / 2 - 24));
      g.add(rail);
    }
    // vertikal planke hver 300 mm (medregnet endene)
    const n = Math.round(p.lengde / mal.deling);
    for (let i = 0; i <= n; i++) {
      const x = -p.lengde / 2 + Math.min(p.lengde - 24, Math.max(24, i * mal.deling));
      const v = boks(48, plankeH, p.bredde - 96, plankeFarge);
      v.position.set(mmTilScene(x), mmTilScene(plankeH / 2), 0);
      g.add(v);
    }
  }
  return g;
}

// Over så mange lag tegnes ikke hver enhet lenger — da blir det sokkel +
// detaljert topp. 50 dekker alle virkelige bunter; grensa finnes for at et
// tastet «500» ikke skal bli 6500 småbokser i scenen.
export const MAKS_DETALJLAG = 50;

// mm fra underkanten av ett lag til underkanten av det neste i stabelen
export function lagTykkelseMm(maltype, tykkelseMm) {
  const mal = MALTYPER[maltype];
  if (!mal) return 0;
  return (maltype === "sandwich" || maltype === "armering" || maltype === "stal" || maltype === "fagverk" || maltype === "hulldekke")
    ? (Number(tykkelseMm) || mal.tykkelse) + mal.stabling
    : mal.stabling;
}

// ---------- Stablingslogikken (Emils regler 21.08.2026) ----------
// · TRP takplate: som før — én stabel rett opp.
// · Armeringsstang: HORISONTALT først — 10 stenger i bredden per rad, så ny
//   rad oppå (16 stenger = 10 nederst + 6 oppå) → en bunt, ikke et tårn.
// · Kassett og sandwichpanel: 10 i høyden, så NY BUNKE ved siden av.
// · Øvrig armering (nett, bøyler, vinkler): 20 i høyden, så ny bunke ved siden.
export const STABEL_PER_BUNKE = { kassett: 10, sandwich: 10, armering: 20, beslag: 20, hulldekke: 8 };
export const STANG_PER_RAD = 10;
export const BUNKE_KLARING = 50;   // mm luft mellom to bunker

// Ren og testbar: [opp, sideveis] i mm for enhet nr i (0-basert).
// «Sideveis» er på tvers av lengderetningen (z før rotasjon).
export function stabelOffset(p, i) {
  if (p.maltype === "stal") return stalOffset(p.antall, p.bredde, p.tykkelse, i);
  if (p.maltype === "fagverk") return fagverkOffset(p.antall, p.bredde, p.tykkelse, i);
  const lag = lagTykkelseMm(p.maltype, p.tykkelse);
  if (p.maltype === "trp") return [i * lag, 0];
  if (p.maltype === "armering" && p.armType === "stang") {
    const rad = Math.floor(i / STANG_PER_RAD), kol = i % STANG_PER_RAD;
    // senteravstand = Ø + klaringen; raden sentreres om objektets midtlinje
    return [rad * lag, (kol - (STANG_PER_RAD - 1) / 2) * lag];
  }
  const per = STABEL_PER_BUNKE[p.maltype] || 10;
  return [(i % per) * lag, Math.floor(i / per) * (bunkeDybdeMm(p) + BUNKE_KLARING)];
}

// Hvor dyp er ÉN bunke i sideretningen (z)? For de fleste formene er det
// bredden — men U-bøylene ligger med BENA langs z (lengden), så der er det
// lengden. Feil dybde ga Emils bilde 21.08: endekrok-bunkene inni hverandre
// (lengde 800 > bredde 200) og U-bøylene langt fra hverandre.
export function bunkeDybdeMm(p) {
  if (p.maltype === "stal") return stalBunkeDybde(p.antall, p.bredde);
  if (p.maltype === "fagverk") return fagverkBunkeDybde(p.antall, p.bredde);
  if (p.maltype === "armering" && (p.armType === "ubojle" || p.armType === "ukrok"))
    return p.lengde;
  // Hatprofilen er bredere enn `bredde`: flensene stikker ut på begge sider.
  // Uten dette ville to hattebunker stått inni hverandre, nøyaktig som
  // endekrok-bunkene gjorde 21.08.
  if (p.maltype === "beslag" && p.beslagType === "hat")
    return (Number(p.bredde) || 0) + 2 * (Number(p.flens) || 0);
  return p.bredde;
}

// Hele det plasserte objektet: hver enhet tegnes for seg etter
// stablingsreglene over. Armeringsstenger tegnes ALLTID enkeltvis (billige
// sylindre); for de andre typene gjelder MAKS_DETALJLAG — over grensa tegnes
// hver bunke som én tett boks med en detaljert enhet på toppen, så et tastet
// «500» aldri blir tusenvis av småbokser.
export function byggMateriellObjekt(p) {
  const gruppe = new THREE.Group();
  // Stål tegnes alltid profil for profil (som stengene): en bunke er sjelden
  // mer enn 50, og en sokkelboks ville skjult hvilket profil det er.
  const stang = (p.maltype === "armering" && p.armType === "stang") || p.maltype === "stal" || p.maltype === "fagverk";
  const lag = lagTykkelseMm(p.maltype, p.tykkelse);
  let toppUnderkantMm = 0;
  if (stang || p.antall <= MAKS_DETALJLAG) {
    for (let i = 0; i < p.antall; i++) {
      const [opp, side] = stabelOffset(p, i);
      const enhet = byggEnhet(p);
      enhet.position.y = mmTilScene(opp);
      enhet.position.z = mmTilScene(side);
      // 📅 Enhetens nummer i bunken (0 = nederst). Brukes BARE av
      // framdriftsplanen, som skjuler enhetene ovenfra etter hvert som de
      // monteres (js/framdrift-kilde.js). Tegningen ellers bryr seg ikke.
      enhet.userData.fpEnhet = [i, i + 1];
      gruppe.add(enhet);
      if (opp > toppUnderkantMm) toppUnderkantMm = opp;
    }
  } else {
    // TRP beholder én sammenhengende stabel (per = alle); bunke-typene får
    // én boks per bunke — samme fotavtrykk som bunkene i detaljert visning.
    const per = p.maltype === "trp" ? p.antall : (STABEL_PER_BUNKE[p.maltype] || 10);
    for (let b = 0; b < Math.ceil(p.antall / per); b++) {
      const iBunken = Math.min(per, p.antall - b * per);
      const side = mmTilScene(b * (bunkeDybdeMm(p) + BUNKE_KLARING));
      const sokkelMm = (iBunken - 1) * lag;
      const fra = b * per;      // 📅 enhetene denne bunken står for (framdriftsplanen)
      if (sokkelMm > 0) {
        const sokkel = boks(p.lengde, sokkelMm, p.bredde, morkere(p.farge));
        sokkel.position.y = mmTilScene(sokkelMm / 2);
        sokkel.position.z = side;
        sokkel.userData.fpEnhet = [fra, fra + iBunken];
        gruppe.add(sokkel);
      }
      const enhet = byggEnhet(p);
      enhet.position.y = mmTilScene(sokkelMm);
      enhet.position.z = side;
      enhet.userData.fpEnhet = [fra, fra + iBunken];
      gruppe.add(enhet);
      if (sokkelMm > toppUnderkantMm) toppUnderkantMm = sokkelMm;
    }
  }
  const sokkelMm = toppUnderkantMm;   // navnelappen står over øverste enhet
  if (p.maltype === "stal") stalStroer(gruppe, p);
  if (p.maltype === "fagverk") fagverkStroer(gruppe, p);

  // Navnelappen — samme utseende som aksesystemets etiketter, i objektets
  // farge, med antallet når det er en stabel.
  const tekst = (p.navn || materiellTypeLabel(p)) + (p.antall > 1 ? "  ×" + p.antall : "");
  const lapp = makeLabel(tekst, p.farge);
  lapp.userData.px = 26;
  lapp.userData.aspect = lapp.scale.x / lapp.scale.y;
  // Framdriftsplanens glider teller ned antallet på lappen (framdrift-vis.js)
  if (p.antall > 1) lapp.userData.fpLapp = { navn: p.navn || materiellTypeLabel(p), farge: p.farge };
  lapp.position.y = mmTilScene(sokkelMm + p.tykkelse) + mmTilScene(600);
  gruppe.add(lapp);

  gruppe.position.set(p.x, p.y, p.z);
  gruppe.rotation.y = p.rot || 0;
  gruppe.userData.materiellId = p.id;
  gruppe.userData.maltype = p.maltype;
  return gruppe;
}

// ---------- Tegn alt på nytt fra S.materiell ----------
function fjernAlle() {
  materiellGroup.children.slice().forEach(o => {
    o.traverse(m => { if (m.geometry) m.geometry.dispose(); });
    materiellGroup.remove(o);
  });
}

export function tegnMateriell() {
  fjernAlle();
  for (const p of vaskMateriellListe(S.materiell)) {
    if (skjulteMaltyper.has(p.maltype) || p.skjult) continue;
    materiellGroup.add(byggMateriellObjekt(p));
  }
  // markeringseffekten (blått valg) må på igjen etter hver omtegning —
  // objektene er nye instanser hver gang. På kontoret gjør materiell.js det
  // (kroken tegner også knapperaden); i lettmodus finnes ikke materiell.js,
  // og da males effekten direkte her.
  if (S.etterTegnMateriell) S.etterTegnMateriell();
  else oppdaterMateriellValgEffekt();
  // Objektene er nye instanser med ferske materialer. Sto Gjennomsiktig på,
  // ville de ellers kommet ut solide midt i en gjennomsiktig modell.
  if (S.ghostPaaNytt) S.ghostPaaNytt();
}

export function finnObjekt(id) {
  return materiellGroup.children.find(o => o.userData.materiellId === id) || null;
}

// ---------- 🔵 Markeringseffekten (blått valg) ----------
// Samme blå som elementvalget i modellen (selMat i elements.js), så «valgt»
// ser likt ut uansett hva man har trykket på. Bor HER og ikke i materiell.js
// fordi flervalget (shift-klikk og markeringsboksen i elements.js) også skal
// virke på byggeplassen — og bygg.html laster aldri materiell.js.
const SEL_FARGE = 0x3b82f6, SEL_EMISSIVE = 0x1d4ed8;

export function settValgEffekt(gruppe, paa) {
  gruppe.traverse(m => {
    if (m.isSprite || !m.isMesh || !m.material) return;
    if (paa) {
      if (!m.userData.matOrig) m.userData.matOrig = m.material;
      if (!m.userData.matSel) {
        const s = m.userData.matOrig.clone();
        s.color.set(SEL_FARGE);
        if (s.emissive) s.emissive.set(SEL_EMISSIVE);
        m.userData.matSel = s;
      }
      m.material = m.userData.matSel;
    } else if (m.userData.matOrig) {
      m.material = m.userData.matOrig;
    }
  });
}

// Maler effekten på ALLE objektene ut fra hele valget: enkeltvalget
// (S.materiellValgtId, satt av materiell.js) OG flervalget (S.multiSelMat,
// fylt av shift-klikk/markeringsboksen i elements.js). Én funksjon eier
// effekten — da kan ikke enkeltvalg og flervalg viske ut hverandre.
export function oppdaterMateriellValgEffekt() {
  materiellGroup.children.forEach(o => settValgEffekt(o,
    o.userData.materiellId === S.materiellValgtId ||
    (S.multiSelMat ? S.multiSelMat.has(o.userData.materiellId) : false)));
}

// ---------- Lagring (kontor) ----------
// Samme mønster som markeringene: én localStorage-nøkkel per modellfil.
function lagringsNokkel() { return "storm-ifc-materiell::" + S.fileName; }

export function lagreMateriellLokalt() {
  if (LETT) return;   // på byggeplassen eies dataene av Workeren
  try { localStorage.setItem(lagringsNokkel(), JSON.stringify(materiellForEksport())); } catch (_) {}
  if (S.modellDelingEndret) S.modellDelingEndret();   // 🤝 delt med de andre (modell-deling.js, 30.11)
}

function lesMateriellLokalt() {
  try { return vaskMateriellListe(JSON.parse(localStorage.getItem(lagringsNokkel()) || "[]")); }
  catch (_) { return []; }
}

// ---------- Kroker mot resten av appen ----------

// Kalles av afterLoad (ifc.js) når en modell er åpnet. På kontoret leses
// plasseringene fra localStorage; på byggeplassen kommer de fra Workerens
// JSON via S.settMateriellFraLett (markers.js kaller den).
S.lastMateriell = () => {
  if (LETT) return;
  S.materiell = lesMateriellLokalt();
  tegnMateriell();
};

// Kalles av markers.js (lettmodus) med `materiell`-feltet fra
// <fil>.markeringer.json. Gamle filer har ikke feltet — da er lista tom.
S.settMateriellFraLett = (liste) => {
  S.materiell = vaskMateriellListe(liste);
  tegnMateriell();
};

// Kalles av nullstillModellState når modellen byttes.
S.ryddMateriell = () => { fjernAlle(); };

// ---------- 🎨 Utseende: egne rader i fargepanelet ----------
// Fargen settes per objekt (det er hele poenget), så radene her har bare
// skjul/vis per maltype — de tegnes av renderColorPanel via denne kroken.
const skjulteMaltyper = new Set();

export function maltypeSkjult(key) { return skjulteMaltyper.has(key); }

S.materiellUtseendeRader = (body) => {
  if (!body) return;
  const typer = new Map();
  for (const p of vaskMateriellListe(S.materiell)) {
    typer.set(p.maltype, (typer.get(p.maltype) || 0) + p.antall);
  }
  if (!typer.size) return;
  const boksEl = document.createElement("div");
  let html = '<div class="qty-row" style="margin-top:10px"><div class="n" style="font-weight:700">' +
    t("Materiell (leveranser)") + '</div><div class="c"></div></div>';
  for (const [key, antall] of typer) {
    html += '<div class="qty-row"><div class="n">' + esc(t(MALTYPER[key].label)) +
      ' <span style="color:var(--muted);font-size:11px">(' + antall + ')</span></div>' +
      '<div class="c"><button data-materiell-hide="' + key + '" title="' + t("Skjul/vis") + '" style="padding:3px 8px">' +
      ikon(skjulteMaltyper.has(key) ? "skjul" : "vis") + '</button></div></div>';
  }
  boksEl.innerHTML = html;
  body.appendChild(boksEl);
  boksEl.querySelectorAll("button[data-materiell-hide]").forEach(btn => {
    btn.onclick = (e) => {
      const key = e.currentTarget.dataset.materiellHide;
      if (skjulteMaltyper.has(key)) skjulteMaltyper.delete(key);
      else skjulteMaltyper.add(key);
      e.currentTarget.innerHTML = ikon(skjulteMaltyper.has(key) ? "skjul" : "vis");
      tegnMateriell();
      if (S.oppdaterVisAlle) S.oppdaterVisAlle();   // «Vis alle» skal dukke opp
    };
  });
};

// 📏 Mål, kote og markering kan treffe materiellet — på begge sidene (pek-eier.js)
registrerMaaleflate("materiell", gruppeFlate(materiellGroup));
