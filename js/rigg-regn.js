// 🏕 Rigg — den rene regningen. Ingen DOM, ingen three.js, ingen nettkall.
//
// Rigg er det man setter opp på byggeplassen før første søyle reises:
// brakker, toalett, container, strømskap, møteplass osv. Verktøyet legger
// enkle modeller av dem på tomta, så riggplanen kan vises og lastes ned.
//
// Grunnlag: «Storm IFC-Viewer handoff Rigg 2026-09-25.md» og Emils bestilling
// i Rigg/rigg verktøy 25.09.2026.txt. Trinn 1–2: de enkle objektene.
// Trinn 3–4: byggegjerdet (skjøter, paneler og porter). Trinn 5: pilene for
// trafikkflyt. PDF-en kommer i en egen runde.
//
// Alt her testes i Node (_test/test-rigg.mjs).

import { vaskStillasFelt, stillasMengder, stillasOmriss, STILLAS_STD } from "./stillas-regn.js";
import { vaskLofteplan } from "./kran-regn.js";

// ═══════════════════════ OBJEKTMALENE ═══════════════════════
//
// Alle mål i METER (L = lengde langs objektets egen x, B = bredde, H = høyde).
// Målene er forslag fra handoffen — Emil valgte å starte med dem 25.09.2026.
// De kan endres per objekt i skjemaet, så et feil forslag er ikke farlig.
// Kilde: ISO 668 for 20 fots container (6,058 × 2,438 × 2,591 m). De andre
// er typiske mål, ikke sjekket mot Storms leverandør {Source not found}.
//
// Fargene er objektets egen farge i 3D (og i tegnforklaringen på riggplanen
// senere). De er IKKE UI-farger, derfor ikke CSS-variabler.
export const RIGG_TYPER = {
  brakke: {
    label: "Brakkerigg", L: 6.0, B: 2.4, H: 2.6, farge: "#dfe3e8", logo: true,
    // En brakkerigg er moduler: side om side (moduler) og oppå hverandre
    // (etasjer, 1–3). Antallet er det man bestiller, så det telles i Mengder.
    moduler: true
  },
  hjulbrakke: { label: "Hjulbrakke", L: 5.0, B: 2.3, H: 2.6, farge: "#e8e2cf", logo: true },
  toalett:    { label: "Toalett", L: 1.1, B: 1.2, H: 2.3, farge: "#2f6fb3", logo: true },
  forstehjelp:{ label: "Førstehjelp", L: 0.7, B: 0.3, H: 2.2, farge: "#1e8e3e", logo: true },
  mote:       { label: "Møteområde", L: 3.0, B: 3.0, H: 2.5, farge: "#1f5fbf", logo: true },
  strom:      { label: "Strømskap", L: 0.6, B: 0.4, H: 1.4, farge: "#e67e22", logo: true },
  // 💧 Vannkran (Emil 15.10, valgte prøvebilde B «Stolpe med skilt»): stålstolpe
  // med blått VANN-skilt øverst, kran på 0,8 m, slangeopphenger med kveilet
  // slange og rist under. L × B er rista, H toppen av skiltet. Feltene
  // frostsikret, tilkobling og merknad står i skjemaet og i tegnforklaringen
  // {Source not found: typiske mål, ikke sjekket mot leverandør}.
  vann:       { label: "Vannkran", L: 0.6, B: 0.4, H: 1.8, farge: "#1f5fbf", vann: true },
  // 💡 Byggeplasslys (Emil 29.09): lyskaster på stativ — tre bein, mast og
  // to lyskastere på toppen. L × B er stativets fotavtrykk, H toppen av
  // lyskasterne {Source not found: typiske mål, ikke sjekket mot leverandør}.
  lys:        { label: "Byggeplasslys", L: 1.4, B: 1.4, H: 3.5, farge: "#fbc02d" },
  container:  { label: "Container 20 fot", L: 6.06, B: 2.44, H: 2.59, farge: "#2e6b4f", logo: true },
  hms:        { label: "HMS-kort-registrering", L: 0.8, B: 0.6, H: 1.5, farge: "#455a64", logo: true },
  soppel:     { label: "Søppelcontainer", L: 3.5, B: 1.9, H: 1.5, farge: "#2c5f8a", logo: true, avfall: true },
  // 🅿 Parkeringsområde (Emil 25.09): asfaltflate med oppmerkede plasser og
  // et P-skilt. L × B er hele området; plassene regnes ut av målene
  // (parkeringsPlasser), aldri skrives inn. H er skiltets høyde.
  parkering:  { label: "Parkeringsområde", L: 25, B: 16, H: 2.2, farge: "#6e757c", parkering: true, flate: true },
  // 🟦 Lagringsområde (Emil 25.09): en firkant på bakken, lys blå inni med
  // mørkeblå kant. Fargen kan endres i Rediger — kanten blir alltid en
  // mørkere utgave av den (toneFarge i rigg-vis.js), så flere områder i hver
  // sin farge kan bety hver sin ting (stål, betong, avfall …).
  // Emil 29.09: skilt i enden (bilde av lagret materiell + «LAGRINGSOMRÅDE»),
  // som vaskeplassen. H er nå SKILTETS høyde, som for vaskeplass og parkering.
  // Eldre lagrede områder har H = 0,05 (bare flaten) — de får skiltets
  // vanlige høyde i 3D (soneSkilt i rigg-modell.js), ingen ting må lagres om.
  lagring:    { label: "Lagringsområde", L: 10, B: 6, H: 2.2, farge: "#8ec5ff", flate: true },
  // 🚿 Vaskeområde (Emil 29.09): sonen der betongbilene vasker seg etter
  // levering. Settes ut som lagringsområdet (flate på bakken, valgfri farge,
  // mørkere kant), med et skilt i den ene enden: bilde av en betongbil som
  // vaskes og en tekstplate «VASKEPLASS» under. H er skiltets høyde, samme
  // som førstehjelpsskiltet. Målene er et forslag: en betongbil er ca. 10 m
  // lang {Source not found: ikke sjekket mot leverandør}.
  vaskeplass: { label: "Vaskeområde", L: 10, B: 4.5, H: 2.2, farge: "#b0b6bc", flate: true, kant: true },
  // 🚧 Byggegjerdet (trinn 3–4). L = PANELLENGDEN og H = panelhøyden — samme
  // felt som de andre objektene, så skjema, vasking og lagring er de samme.
  // B er foten (betongklossen) og brukes bare til tegningen.
  // Mål: mobilt anleggsgjerde ca. 3,5 × 2,0 m — forslaget fra handoffen, som
  // Emil valgte 25.09 {Source not found: ikke sjekket mot leverandør}.
  gjerde:     { label: "Byggegjerde", L: 3.5, B: 0.7, H: 2.0, farge: "#aab4bc", gjerde: true },
  // ➜ Piler for trafikkflyt (trinn 5, Emil: «piler man kan legge inn selv —
  // bra for å vise trafikkflyt»). Brukeren tegner dem selv, punkt for punkt.
  // To typer i hver sin farge, og gående er stiplet, så de kan skilles også
  // på en svart-hvitt-utskrift av riggplanen. B = bredden på pila; L og H
  // brukes ikke. Pilene telles ikke i Mengder — de bestilles ikke.
  // 🏗 Tårnkran (Emil 30.09 + skisse 01.10): mast, bom og motbom, og en
  // SVINGRADIUS på bakken. L × B er fundamentet, H er mastehøyden (krokhøyden
  // under bommen) — derfor tåler kranen høyere H enn de andre (KRAN_MAKS_H).
  // `radius` er bomlengden = hvor langt kranen rekker. Mange byggeplasser
  // tillater ikke 360° sving (naboer, vei, skole): sektorFra → sektorTil er
  // den TILLATTE delen, med klokka, i grader fra objektets egen nord. Like
  // verdier = hel sirkel. Målene er forslag {Source not found: typiske mål
  // for en mellomstor tårnkran, ikke sjekket mot Storms leverandør}.
  taarnkran:  { label: "Tårnkran", L: 4.5, B: 4.5, H: 32, farge: "#f2c200", kran: true },
  // 🚚 Kranbil (Emil 03.12): lastebil med knekkarmkran bak førerhuset (HIAB-typen).
  // Samme kran-felt som tårnkranen (rekkevidde, tillatt sektor, maks last og
  // løfteplanen) – rekkevidden og løfteplanen måles fra KRANSØYLA, som står i
  // objektets origo. L × B × H er lastebilen (H = høyden i kjørestilling).
  // Støttebeina (stotteB = bredden fra fot til fot) tegnes som et avtrykk på
  // bakken, så man ser plassen kranbilen trenger ved vei og gjerde.
  // Mål: typisk treakslet lastebil {Source not found: ikke sjekket mot leverandør}.
  kranbil:    { label: "Kranbil", L: 10.0, B: 2.55, H: 4.0, farge: "#c62828", kran: true, kranbil: true, kranR: 18 },
  // 🚬 Røykeområde (Emil 01.10): en sone på bakken som lagringsområdet, med
  // skilt, askebeger og benk. H er skiltets høyde.
  royk:       { label: "Røykeområde", L: 4, B: 3, H: 2.2, farge: "#cdbf9f", flate: true, kant: true },
  // 📋 HMS-tavle (Emil 01.10): oppslagstavle på to bein med tak — SHA-plan,
  // riggplan, nødnummer og beskjeder. Ikke det samme som HMS-kort-
  // registreringen (hms), som er der man registrerer seg. L × H er tavla.
  hmstavle:   { label: "HMS-tavle", L: 2.4, B: 0.5, H: 2.3, farge: "#1f5fbf" },
  // 🧱 Stillas (Emil 08.10): normalt (linje, som brakkeriggen) eller lukket
  // (omriss med skjøter, som byggegjerdet). L = feltlengden, B = bredden,
  // H = etasjehøyden. Regningen og delene bor i stillas-regn.js.
  stillas:    { label: "Stillas", L: STILLAS_STD.L, B: STILLAS_STD.B, H: STILLAS_STD.H, farge: "#c9a227", stillas: true },
  pilKjoretoy: { label: "Pil: kjøretøy", L: 1, B: 1.5, H: 0.05, farge: "#f57c00", pil: true },
  pilGaende:   { label: "Pil: gående", L: 1, B: 0.8, H: 0.05, farge: "#43a047", pil: true, stiplet: true }
};

// ♻ Avfallstypene på søppelcontaineren (Emil 29.09). Fraksjonene er de
// vanlige på en byggeplass; fargene er VÅRE EGNE for å skille skiltene fra
// hverandre, ikke en standard {Source not found}. `id` lagres — endre aldri en
// id, bare etiketten.
export const AVFALLSTYPER = [
  { id: "restavfall", label: "Restavfall", farge: "#37474f" },
  { id: "trevirke", label: "Trevirke", farge: "#8d5a2b" },
  { id: "metall", label: "Metall", farge: "#546e7a" },
  { id: "gips", label: "Gips", farge: "#7b6fa8" },
  { id: "betong", label: "Betong og tegl", farge: "#9e5b40" },
  { id: "papp", label: "Papp og papir", farge: "#1e7fb8" },
  { id: "plast", label: "Plast", farge: "#2e8b57" },
  { id: "isolasjon", label: "Isolasjon", farge: "#c28a00" },
  { id: "ee", label: "EE-avfall", farge: "#5e35b1" },
  { id: "farlig", label: "Farlig avfall", farge: "#c62828" }
];
export function avfallstype(id) { return AVFALLSTYPER.find(a => a.id === id) || null; }

// 💧 Hvor vannet til vannkranen kommer fra (Emil 15.10). `id` lagres — endre
// aldri en id, bare etiketten. Tom = ikke valgt.
export const VANN_TILKOBLINGER = [
  { id: "kommunal", label: "Kommunalt nett" },
  { id: "bronn", label: "Brønn" },
  { id: "tank", label: "Tank" }
];
export function vannTilkobling(id) { return VANN_TILKOBLINGER.find(a => a.id === id) || null; }
export const VANN_MERKNAD_MAKS = 200;
// Kort tekst om vannkranen til lista og tegnforklaringen: «frostsikret ·
// Kommunalt nett». `tr` oversetter. Tomt når ingenting er fylt ut.
export function vannTekst(o, tr) {
  const lab = tr || ((x) => x);
  if (!o || !RIGG_TYPER[o.type] || !RIGG_TYPER[o.type].vann) return "";
  const del = [lab(o.frostsikret ? "frostsikret" : "ikke frostsikret")];
  const tk = vannTilkobling(o.tilkobling);
  if (tk) del.push(lab(tk.label));
  return del.join(" · ");
}

// Objekter med skjøter ({ x, z }-punkter): gjerdet (lukket ring) og pilene
// (åpen linje).
export function harPunkter(type) { return !!(RIGG_TYPER[type] && (RIGG_TYPER[type].gjerde || RIGG_TYPER[type].pil)); }
export function erGjerde(o) { return !!(o && RIGG_TYPER[o.type] && RIGG_TYPER[o.type].gjerde); }
export function erStillas(o) { return !!(o && RIGG_TYPER[o.type] && RIGG_TYPER[o.type].stillas); }
export function erPil(o) { return !!(o && RIGG_TYPER[o.type] && RIGG_TYPER[o.type].pil); }
// Minste antall punkter: en ring trenger tre, en pil to.
export function minPunkter(o) { return erPil(o) ? 2 : 3; }

// Rekkefølgen knappene står i panelet — det man rigger først, først.
export const RIGG_REKKEFOLGE = ["gjerde", "pilKjoretoy", "pilGaende", "taarnkran", "kranbil", "brakke", "hjulbrakke", "toalett", "forstehjelp", "mote",
  "strom", "vann", "lys", "container", "hms", "hmstavle", "soppel", "parkering", "lagring", "vaskeplass", "royk", "stillas"];

// Kort forklaring per type. Står i panelet nå, og blir teksten i
// tegnforklaringen på riggplan-PDF-en (trinn 6).
export const RIGG_FORKLARING = {
  brakke: "Spisebrakke, garderobe og kontor",
  hjulbrakke: "Flyttbar brakke på hjul",
  toalett: "Toalett for arbeiderne",
  forstehjelp: "Førstehjelpsutstyr og båre",
  mote: "Møteplass ved alarm og for morgenmøte",
  strom: "Byggestrøm — tilkobling for verktøy og brakker",
  vann: "Vanntilgang for verktøy, vasking og rengjøring",
  lys: "Lyskaster på stativ for belysning av arbeidsområdet",
  container: "Lager for verktøy og materiell",
  hms: "Registrering av HMS-kort ved inngangen",
  soppel: "Avfall og kildesortering",
  parkering: "Parkering for ansatte og besøkende",
  lagring: "Område for lagring av materiell og utstyr",
  vaskeplass: "Vaskeplass for betongbiler etter levering",
  gjerde: "Byggegjerde rundt byggeplassen, med port for kjøretøy",
  pilKjoretoy: "Kjørevei for biler, lastebiler og maskiner",
  pilGaende: "Gangvei for de som går på byggeplassen",
  taarnkran: "Tårnkran — sirkelen er svingradiusen, grønt er der bommen får svinge",
  kranbil: "Kranbil — sirkelen er rekkevidden, oransje er plassen støttebeina trenger",
  royk: "Eget område for røyking, med askebeger",
  hmstavle: "Oppslag: SHA-plan, riggplan, nødnummer og beskjeder",
  stillas: "Fasadestillas — rammer eller Haki, med plater, rekkverk og trapp"
};

// 🏗 Kranens grenser. Radiusen er bomlengden (5–90 m dekker alt fra en
// hurtigmonteringskran til de største på norske byggeplasser {Source not
// found: grovt anslag}), mastehøyden opptil 80 m.
export const KRAN_MAKS_H = 80, KRAN_MIN_R = 5, KRAN_MAKS_R = 90, KRAN_STD_R = 40;
// Den minste sektoren som kan stilles inn: et smalere felt er ikke en
// arbeidssone, og håndtakene ville lagt seg oppå hverandre.
export const KRAN_MIN_SEKTOR = 5;
// 🚚 Kranbilen: kransøyla står KRANBIL_FRAM m bak fronten av bilen, støttebeina
// fra 2,6 m (bare bilens bredde) til 12 m mellom føttene. Standard 6,5 m
// {Source not found: typisk for en 20–30 tm lastebilkran, sjekk databladet}.
export const KRANBIL_FRAM = 2.9, KRANBIL_MIN_STOTTE = 2.6, KRANBIL_MAKS_STOTTE = 12, KRANBIL_STD_STOTTE = 6.5;
export const KRANBIL_STILLINGER = ["arbeid", "kjor"];

export const MAKS_ETASJER = 3;
export const MAKS_MODULER = 12;
export const ROT_STEG = 15;        // grader per trykk på roter-knappene

// ═══════════════════════ VASKING ═══════════════════════
//
// Riggen kommer fra localStorage, fra SharePoint (<modell>.rigg.json) og fra
// Workerens JSON på byggeplassen. En fil kan inneholde hva som helst — ukjente
// felt slipper ALDRI inn, og et tall som ikke er et tall blir standardverdien
// (en NaN i posisjonen ville sendt objektet ut av synsfeltet uten et eneste
// feilsymptom).

const tall = (v) => (typeof v === "number" && Number.isFinite(v)) ? v
  : (typeof v === "string" && v.trim() !== "" && Number.isFinite(Number(v))) ? Number(v) : null;
const tekst = (v, n) => String(v == null ? "" : v).slice(0, n || 80).trim();

// 0 og tomt felt betyr «ikke satt» — da gjelder standardverdien, ikke
// minstemålet (samme regel som materiell-vis.js).
function mal(v, min, maks, std) {
  const n = tall(v);
  if (n == null || n <= 0) return std;
  return Math.round(Math.max(min, Math.min(maks, n)) * 1000) / 1000;
}

function heltall(v, min, maks, std) {
  const n = tall(v);
  if (n == null) return std;
  return Math.max(min, Math.min(maks, Math.round(n)));
}

export function vaskFarge(v, std) {
  const s = String(v || "").trim();
  return /^#[0-9a-fA-F]{6}$/.test(s) ? s.toLowerCase() : (std || "#8fa3b8");
}

// Grader til [0, 360) med én desimal — rotasjonen MED KLOKKA sett ovenfra,
// som et kompass (samme retning som byggets rotasjon i terrenget).
export function normVinkel(g) {
  const v = ((Number(g) || 0) % 360 + 360) % 360;
  return Math.round(v * 10) / 10 % 360;
}

// ═══════════════════════ 🏗 KRANENS SEKTOR ═══════════════════════
// Vinklene er grader MED KLOKKA fra objektets egen nord (lokal −z), samme
// retning som rot. Retningen til en vinkel g i objektets rom: (sin g, −cos g).
export function kranSektor(o) {
  const fra = normVinkel(o && o.sektorFra), til = normVinkel(o && o.sektorTil != null ? o.sektorTil : fra);
  const full = fra === til;
  const bredde = full ? 360 : (til - fra + 360) % 360;
  return { full, fra, til, bredde, midt: normVinkel(fra + bredde / 2) };
}
// Vinkelen fra kranens midte til et punkt i objektets rom (x, z i meter)
export function vinkelTil(x, z) {
  return normVinkel(Math.atan2(x, -z) * 180 / Math.PI);
}
// Ligger vinkelen g innenfor den tillatte sektoren? Kanten regnes som inne.
export function iSektor(o, g) {
  const s = kranSektor(o);
  if (s.full) return true;
  return (normVinkel(g) - s.fra + 360) % 360 <= s.bredde + 1e-9;
}
// Ett håndtak er dratt til vinkelen `g`. `hvem` er "fra" eller "til".
// Fra hel sirkel ligger begge håndtakene i samme punkt (Emils skisse): det
// som dras ÅPNER et hull der det står — dras det med klokka, blir det
// starten på den grønne sektoren; mot klokka, slutten. Svaret er de nye
// { sektorFra, sektorTil, hvem } — eller null når sektoren ville blitt
// smalere enn KRAN_MIN_SEKTOR (da står håndtaket der det var).
export function draSektor(o, hvem, g) {
  const s = kranSektor(o), v = normVinkel(Math.round(g));
  if (s.full) {
    const d = ((v - s.fra + 540) % 360) - 180;          // −180 … 180, + = med klokka
    if (Math.abs(d) < 1) return null;
    return d > 0 ? { sektorFra: v, sektorTil: s.fra, hvem: "fra" } : { sektorFra: s.fra, sektorTil: v, hvem: "til" };
  }
  const fra = hvem === "fra" ? v : s.fra, til = hvem === "til" ? v : s.til;
  const bredde = (til - fra + 360) % 360;
  // Dratt helt rundt til det andre håndtaket: hel sirkel igjen
  if (bredde === 0 || bredde > 360 - 1) return { sektorFra: fra, sektorTil: fra, hvem };
  if (bredde < KRAN_MIN_SEKTOR) return null;
  return { sektorFra: fra, sektorTil: til, hvem };
}
// Kompassretningen (grader fra nord) til en vinkel i objektets rom: objektets
// rotasjon er med klokka, som vinklene — de legges sammen.
export function kranKompass(o, g, plassRot) {
  return normVinkel(g + (o && o.rot || 0) + (o && o.ramme === "bygg" ? (Number(plassRot) || 0) : 0));
}

// Posisjonen kan ligge i UTM33 (seks-sifrede tall) — grensen er vid med vilje,
// men ikke uendelig: noe utenfor Norge er en feil, ikke en tomt.
const MAKS_KOORD = 1e7;

export function vaskRiggObjekt(p) {
  if (!p || typeof p !== "object") return null;
  const M = RIGG_TYPER[p.type];
  if (!M) return null;
  const id = tekst(p.id, 40);
  if (!id || id === REF_ID) return null;
  const E = tall(p.E), N = tall(p.N);
  if (E == null || N == null || Math.abs(E) > MAKS_KOORD || Math.abs(N) > MAKS_KOORD) return null;
  const ut = {
    id, type: p.type,
    navn: tekst(p.navn, 80),
    farge: vaskFarge(p.farge, M.farge),
    L: mal(p.L, M.gjerde ? 0.5 : M.stillas ? 0.5 : 0.1, M.gjerde ? 10 : M.stillas ? 6 : M.flate ? 200 : 30, M.L),
    B: mal(p.B, M.stillas ? 0.5 : 0.1, M.stillas ? 3 : M.flate ? 200 : 30, M.B),
    H: mal(p.H, 0.1, M.kran ? KRAN_MAKS_H : 15, M.H),
    // "utm" = E/N er UTM33 i meter (riggen hører til TOMTA, Emil 25.09).
    // "bygg" = lagt inn før noe terreng fantes: E/N er byggrammen (E = x,
    // N = −z, meter fra modellens senter). Gjøres om til utm første gang
    // modellen står i et terreng (tilUtm).
    ramme: p.ramme === "bygg" ? "bygg" : "utm",
    E, N,
    rot: normVinkel(p.rot),
    skjult: p.skjult === true,
    av: tekst(p.av, 60),
    endret: tekst(p.endret, 40)
  };
  // 🏷 Logoen (Emil 29.09): per objekt, fordi brakkene på en byggeplass kan
  // tilhøre flere bedrifter. Filnavnet i SharePoint-mappa Logoer (samme mappe
  // som rapportlogoene) — tomt = ingen logo. Nytt felt: gamle lagrede rigger
  // har det ikke, og får tomt.
  if (M.logo) ut.logo = tekst(p.logo, 120);
  // 🚪 Brakkeriggen: døra på gavlen eller langsiden (Emil 29.09: «det varierer
  // fra brakke til brakke»). Gamle lagrede rigger har ikke feltet → gavl.
  if (M.moduler) ut.dorSide = p.dorSide === "langside" ? "langside" : "gavl";
  // …og hvilken endemodul døra står på (Emils skisse 29.09): venstre (−z)
  // eller høyre (+z). Riggen har ÉN dør per etasje.
  if (M.moduler) ut.dorEnde = p.dorEnde === "venstre" ? "venstre" : "hoyre";
  // ♻ Søppelcontaineren: avfallstypen (Emil 29.09) — kommer som et skilt på
  // containeren. Ukjent eller tom → ikke valgt (intet skilt).
  if (M.avfall) ut.avfall = AVFALLSTYPER.some(a => a.id === p.avfall) ? p.avfall : "";
  // 💧 Vannkranen (Emil 15.10): frostsikret ja/nei, tilkobling og merknad.
  // Bare true er ja — en fil med "ja" eller 1 er ikke frostsikret.
  if (M.vann) {
    ut.frostsikret = p.frostsikret === true;
    ut.tilkobling = VANN_TILKOBLINGER.some(a => a.id === p.tilkobling) ? p.tilkobling : "";
    ut.merknad = tekst(p.merknad, VANN_MERKNAD_MAKS);
  }
  if (M.moduler) {
    ut.etasjer = heltall(p.etasjer, 1, MAKS_ETASJER, 1);
    ut.moduler = heltall(p.moduler, 1, MAKS_MODULER, 1);
  }
  // 🏗 Radius og tillatt sektor. Gamle filer har ingen sektor → hel sirkel.
  if (M.kran) {
    ut.radius = mal(p.radius, KRAN_MIN_R, KRAN_MAKS_R, M.kranR || KRAN_STD_R);
    // 🚚 Kranbilen: støttebeina og om armen er ute (arbeid) eller lagt sammen (kjør)
    if (M.kranbil) {
      ut.stotteB = mal(p.stotteB, KRANBIL_MIN_STOTTE, KRANBIL_MAKS_STOTTE, KRANBIL_STD_STOTTE);
      ut.stilling = KRANBIL_STILLINGER.includes(p.stilling) ? p.stilling : "arbeid";
    }
    const fra = tall(p.sektorFra), til = tall(p.sektorTil);
    ut.sektorFra = fra == null ? 0 : normVinkel(Math.round(fra));
    ut.sektorTil = til == null ? ut.sektorFra : normVinkel(Math.round(til));
    // For smal sektor (kan bare komme fra en fil) → hel sirkel, ikke en strek
    const bredde = (ut.sektorTil - ut.sektorFra + 360) % 360;
    if (bredde && bredde < KRAN_MIN_SEKTOR) ut.sektorTil = ut.sektorFra;
    // 🏗 Løfteplan (runde 8, Emils valg 3A 30.10): lastkurve, løfteutstyr,
    // radius-måling og materialgruppene kranen løfter. Gamle filer har det
    // ikke → tom kurve (ingen kapasitet før den er skrevet inn).
    ut.lofteplan = vaskLofteplan(p.lofteplan);
    // 🏗 Maks last (Emil 30.10): ett tall i kranens felt, sammen med
    // svingradius = bomlengde. Kapasiteten er maks last helt ut til bommens
    // ende — det tallet databladet gir ytterst, altså på den sikre siden.
    // Kraner fra før med lastkurve: siste punktet (ytterst) blir maks last.
    {
      const m = Number(String(p.maksLast == null ? "" : p.maksLast).replace(/\s/g, "").replace(",", "."));
      const kurve = ut.lofteplan.kurve;
      ut.maksLast = Number.isFinite(m) && m > 0 ? Math.min(200000, Math.round(m)) : (kurve.length ? kurve[kurve.length - 1].kg : 0);
    }
  }
  if (M.stillas) {
    vaskStillasFelt(p, ut);
    if (ut.form === "lukket") {
      ut.punkter = vaskPunkter(p.punkter, MIN_SKJOTER);
      if (ut.punkter) ut.punkter.forEach(q => { delete q.port; });
      else ut.form = "linje";            // et lukket stillas uten gyldig omriss blir en linje, ikke borte
    }
  }
  if (M.gjerde || M.pil) {
    ut.punkter = vaskPunkter(p.punkter, M.pil ? 2 : MIN_SKJOTER);
    if (!ut.punkter) return null;
    // Pilene har ingen porter
    if (M.pil) ut.punkter.forEach(q => { delete q.port; });
  }
  return ut;
}

// ═══════════════════════ 🅿 PARKERING ═══════════════════════
//
// Standard personbilplass 2,5 × 5,0 m og kjørebane 6 m mellom to rader
// {Source not found: typiske mål, ikke sjekket mot kommunens parkeringsnorm}.
// Regelen: er området minst 2 × 5 + 6 = 16 m dypt, blir det to rader mot
// hverandre med kjørebanen i midten; er det minst 5 + 6 = 11 m, én rad med
// kjørebane foran; ellers én rad uten. Plassene ligger langs lengden (L).
export const P_PLASS_B = 2.5, P_PLASS_D = 5.0, P_KJOREBANE = 6.0;
export function parkeringsPlasser(L, B) {
  const perRad = Math.max(0, Math.floor((Number(L) || 0) / P_PLASS_B + 1e-9));
  const d = Number(B) || 0;
  const rader = d >= 2 * P_PLASS_D + P_KJOREBANE ? 2 : d >= P_PLASS_D ? 1 : 0;
  return { rader, perRad, totalt: rader * perRad };
}

// ═══════════════════════ 🚧 BYGGEGJERDET ═══════════════════════
//
// REGELEN (handoffen kap. 2, bekreftet av Emil 25.09 — «start trinn 3–4»):
//
//  · Gjerdet er en LUKKET RING AV SKJØTER. Hvert stykke mellom to skjøter er
//    ETT PANEL. Da er «dra i skjøten» det samme som å flytte ett punkt, og de
//    to panelene på hver side følger med.
//  · Skjøtene ligger i gjerdets EGEN ramme ({ x, z } i meter fra objektets
//    origo, x langs objektets lengderetning og z på tvers — samme ramme som
//    de andre objektenes 3D-modell). Da er gjerdet et helt vanlig rigg-objekt:
//    Flytt endrer E/N, roter endrer rot, og overgangen bygg → tomt (tilUtm)
//    virker uten en eneste særregel.
//  · Et panel har FAST lengde i virkeligheten. Blir et panel dratt lengre enn
//    panellengden (L), strekkes det ikke — det tegnes rødt og telles som et
//    varsel. Et kortere panel er lov: da overlapper det i skjøten.
//  · En PORT er to paneler ved siden av hverandre gjort om til ett stykke.
//    Den midterste skjøten forsvinner, og stykket merkes som port. Porten kan
//    gjøres tilbake til to paneler. Flaggen `port` står på skjøten stykket
//    STARTER i — da følger den med når skjøter legges til og fjernes foran.
//  · Mengder: paneler (stykker som ikke er port), føtter og klemmer (én per
//    skjøt) og porter.

export const MIN_SKJOTER = 3;
export const MAKS_SKJOTER = 400;
const MAKS_GJERDE_M = 2000;
// Litt slingring før et panel regnes som for langt: 1 cm er ingen feil, det
// er avrunding i musa.
const TOLERANSE_M = 0.01;

function vaskPunkter(liste, min) {
  if (!Array.isArray(liste)) return null;
  const ut = [];
  for (const q of liste.slice(0, MAKS_SKJOTER)) {
    if (!q || typeof q !== "object") continue;
    const x = tall(q.x), z = tall(q.z);
    if (x == null || z == null || Math.abs(x) > MAKS_GJERDE_M || Math.abs(z) > MAKS_GJERDE_M) continue;
    const p = { x: Math.round(x * 1000) / 1000, z: Math.round(z * 1000) / 1000 };
    if (q.port === true) p.port = true;
    ut.push(p);
  }
  return ut.length >= (min || MIN_SKJOTER) ? ut : null;
}

// Markeringsboksen → skjøtene langs omrisset. Hver side deles i så mange like
// paneler som trengs for at ingen blir lengre enn panellengden:
// ceil(side / panellengde). Rundt med klokka sett ovenfra, fra hjørnet (−x, −z).
export function gjerdeFraRektangel(hx, hz, panelL) {
  const P = Math.max(0.5, Number(panelL) || 3.5);
  const a = Math.abs(hx), b = Math.abs(hz);
  if (!(a > 0.25 && b > 0.25)) return null;
  const hjorner = [[-a, -b], [a, -b], [a, b], [-a, b]];
  const ut = [];
  for (let s = 0; s < 4; s++) {
    const [x0, z0] = hjorner[s], [x1, z1] = hjorner[(s + 1) % 4];
    const lengde = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.max(1, Math.ceil(lengde / P - 1e-9));
    for (let i = 0; i < n; i++) {
      const t = i / n;
      ut.push({ x: rund(x0 + (x1 - x0) * t), z: rund(z0 + (z1 - z0) * t) });
    }
  }
  return ut;
}

// Pilens lengde langs linja (meter).
export function pilLengde(o) {
  return gjerdeStykker(o).reduce((sum, s) => sum + s.l, 0);
}

// Punktene brukeren trykket på (byggrammen, meter) → pilens egne punkter med
// origo i første punkt. Punkter nærmere enn 0,3 m forrige slås sammen — et
// dobbeltklikk for å avslutte gir ellers to punkter oppå hverandre.
export const PIL_MIN_AVSTAND = 0.3;
export function pilFraPunkter(liste) {
  const ut = [];
  for (const q of liste || []) {
    if (!q || !Number.isFinite(q.x) || !Number.isFinite(q.z)) continue;
    const f = ut[ut.length - 1];
    if (f && Math.hypot(q.x - f.x, q.z - f.z) < PIL_MIN_AVSTAND) continue;
    ut.push({ x: q.x, z: q.z });
  }
  if (ut.length < 2) return null;
  const x0 = ut[0].x, z0 = ut[0].z;
  return { x0, z0, punkter: ut.map(q => ({ x: rund(q.x - x0), z: rund(q.z - z0) })) };
}

// Stykkene i ringen: { i, j, a, b, l, port, forLang }. i og j er skjøtene i
// hver ende (j = i + 1, og siste stykke går tilbake til skjøt 0).
export function gjerdeStykker(o) {
  const p = (o && o.punkter) || [];
  const P = o ? o.L : 3.5;
  const ut = [];
  // En pil er en ÅPEN linje: siste stykke går ikke tilbake til første punkt.
  const antall = erPil(o) ? p.length - 1 : p.length;
  for (let i = 0; i < antall; i++) {
    const j = (i + 1) % p.length;
    const a = p[i], b = p[j];
    const l = Math.hypot(b.x - a.x, b.z - a.z);
    const port = a.port === true;
    // En port er to paneler bred — lengre enn det er den for bred.
    const maks = (port ? 2 : 1) * P + TOLERANSE_M;
    ut.push({ i, j, a, b, l, port, forLang: !erPil(o) && l > maks });
  }
  return ut;
}

// 🏷 Hvor navnelappen på byggegjerdet står (Emil 29.09, runde 15a). Den sto
// over midtpunktet av alle skjøtene — midt på tomta, oppå bygget, langt fra
// gjerdet den hører til. Nå står den PÅ gjerdet, etter en fast regel:
//   1. Rette stykker som går samme vei etter hverandre er én side.
//   2. Lappen står på den LENGSTE siden — der er det best plass, og den er
//      lettest å se ovenfra.
//   3. Er to sider like lange (det er de alltid i en firkant), vinner den
//      SØRLIGSTE: den ligger nederst på riggplanen og nærmest den som ser på
//      tomta fra sør, og valget flytter seg ikke når kameraet snur.
//   4. Lappen står midt på siden, men aldri på en port: faller midten i en
//      port, flyttes den til midten av nærmeste vanlige panel på samme side.
// Svaret er i gjerdets EGNE koordinater (x, z i meter), som punktene.
const LIK_RETNING = 2 * Math.PI / 180;   // 2°: en skjøt som «nesten» er rett, er fortsatt samme side
const LIK_LENGDE = 0.05;                  // 5 cm: sider som er så like, er like lange
export function gjerdeLappPunkt(o) {
  const st = gjerdeStykker(o).filter(q => q.l > 1e-6);
  if (!st.length) return null;
  const vinkel = q => Math.atan2(q.b.z - q.a.z, q.b.x - q.a.x);
  const lik = (u, v) => { let d = Math.abs(vinkel(u) - vinkel(v)) % (2 * Math.PI); return Math.min(d, 2 * Math.PI - d) < LIK_RETNING; };
  // Ringen er lukket: start på et stykke som bøyer av fra det før, ellers
  // blir én side delt i to der lista tilfeldigvis begynner.
  let start = 0;
  for (let i = 0; i < st.length; i++) if (!lik(st[i], st[(i - 1 + st.length) % st.length])) { start = i; break; }
  const sider = [];
  for (let k = 0; k < st.length; k++) {
    const q = st[(start + k) % st.length];
    const siste = sider[sider.length - 1];
    if (siste && lik(siste[siste.length - 1], q)) siste.push(q); else sider.push([q]);
  }
  let best = null;
  for (const side of sider) {
    const vanlige = side.filter(q => !q.port);
    if (!vanlige.length) continue;   // en side som bare er port, får ingen lapp
    const lengde = side.reduce((a, q) => a + q.l, 0);
    // midt på siden: gå halve lengden langs stykkene
    let igjen = lengde / 2, midt = null, iPort = false;
    for (const q of side) {
      if (igjen <= q.l + 1e-9) { const t = igjen / q.l; midt = { x: q.a.x + (q.b.x - q.a.x) * t, z: q.a.z + (q.b.z - q.a.z) * t }; iPort = q.port; break; }
      igjen -= q.l;
    }
    if (!midt || iPort) {
      const m0 = midt || { x: side[0].a.x, z: side[0].a.z };
      const sentrum = q => ({ x: (q.a.x + q.b.x) / 2, z: (q.a.z + q.b.z) / 2 });
      midt = vanlige.map(sentrum).sort((u, v) => Math.hypot(u.x - m0.x, u.z - m0.z) - Math.hypot(v.x - m0.x, v.z - m0.z))[0];
    }
    const nord = lokalTilEN(o, midt.x, midt.z).N;
    if (!best || lengde > best.lengde + LIK_LENGDE || (Math.abs(lengde - best.lengde) <= LIK_LENGDE && nord < best.nord))
      best = { lengde, nord, x: midt.x, z: midt.z };
  }
  return best ? { x: best.x, z: best.z } : null;
}

export function gjerdeMengder(o) {
  const st = gjerdeStykker(o);
  const porter = st.filter(s => s.port).length;
  return {
    paneler: st.length - porter,
    fotter: st.length,        // én fot under hver skjøt, og ringen er lukket
    klemmer: st.length,       // én klemme i hver skjøt
    porter,
    forLange: st.filter(s => s.forLang).length,
    lengde: st.reduce((sum, s) => sum + s.l, 0)
  };
}

// To stykker ved siden av hverandre? Da deler de en skjøt: svaret er
// { forst, sist } (sist = forst + 1 rundt ringen), ellers null.
export function naboStykker(antall, i, j) {
  if (antall < 2 || i === j) return null;
  if ((i + 1) % antall === j) return { forst: i, sist: j };
  if ((j + 1) % antall === i) return { forst: j, sist: i };
  return null;
}

// «Gjør om til port»: to naboer uten port blir ett stykke med port-flagg.
// Skjøten mellom dem forsvinner. Minst tre skjøter må være igjen.
export function gjorOmTilPort(punkter, i, j) {
  const p = punkter || [];
  const n = naboStykker(p.length, i, j);
  if (!n || p.length - 1 < MIN_SKJOTER) return null;
  if (p[n.forst].port || p[n.sist].port) return null;
  const ut = p.map(q => Object.assign({}, q));
  ut[n.forst].port = true;
  ut.splice(n.sist, 1);          // skjøten mellom dem (starten på det andre stykket)
  return ut;
}

// «Gjør tilbake»: porten blir to paneler igjen, med en ny skjøt midt på.
export function gjorTilbake(punkter, i) {
  const p = punkter || [];
  if (!p[i] || !p[i].port || p.length + 1 > MAKS_SKJOTER) return null;
  const a = p[i], b = p[(i + 1) % p.length];
  const ut = p.map(q => Object.assign({}, q));
  delete ut[i].port;
  ut.splice(i + 1, 0, { x: rund((a.x + b.x) / 2), z: rund((a.z + b.z) / 2) });
  return ut;
}

// Ny skjøt i stykke i, i punktet (x, z). Et panel delt i to er to paneler;
// en port delt i to er to paneler (en port kan ikke ha skjøt på midten).
export function leggTilSkjot(punkter, i, x, z) {
  const p = punkter || [];
  if (!p[i] || p.length + 1 > MAKS_SKJOTER) return null;
  const ut = p.map(q => Object.assign({}, q));
  delete ut[i].port;
  ut.splice(i + 1, 0, { x: rund(x), z: rund(z) });
  return ut;
}

// Fjern skjøt k: de to stykkene på hver side blir ett. Var stykket FØR skjøten
// en port, er det fortsatt en port.
export function fjernSkjot(punkter, k, min) {
  const p = punkter || [];
  if (!p[k] || p.length - 1 < (min || MIN_SKJOTER)) return null;
  const ut = p.map(q => Object.assign({}, q));
  ut.splice(k, 1);
  return ut;
}

// Flere skjøter på én gang (shift-klikk, Emil 25.09): alle flyttes like
// langt, så formen mellom dem står. Ukjente indekser hoppes over.
export function flyttSkjoter(punkter, ider, dx, dz) {
  const p = punkter || [];
  const sett = new Set((ider || []).filter(k => p[k]));
  if (!sett.size) return null;
  return p.map((q, k) => sett.has(k) ? Object.assign({}, q, { x: rund(q.x + dx), z: rund(q.z + dz) }) : Object.assign({}, q));
}

// Fjern flere skjøter. Blir det færre enn tre igjen, fjernes ingenting —
// heller en beskjed enn et gjerde som ikke er en ring.
export function fjernSkjoter(punkter, ider, min) {
  const p = punkter || [];
  const sett = new Set((ider || []).filter(k => p[k]));
  if (!sett.size || p.length - sett.size < (min || MIN_SKJOTER)) return null;
  return p.filter((_, k) => !sett.has(k)).map(q => Object.assign({}, q));
}

export function flyttSkjot(punkter, k, x, z) {
  const p = punkter || [];
  if (!p[k]) return null;
  const ut = p.map(q => Object.assign({}, q));
  ut[k].x = rund(x); ut[k].z = rund(z);
  return ut;
}

// Gjerdets egen ramme ↔ objektets posisjonsramme (E, N). Samme dreining som
// fotavtrykket: x-retningen er (cos r, −sin r) og z-retningen (−sin r, −cos r).
// Matrisen er sin egen invers, så begge veier regnes likt.
export function lokalTilEN(o, x, z) {
  const r = (o.rot || 0) * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
  return { E: o.E + x * c - z * s, N: o.N - x * s - z * c };
}

export function enTilLokal(o, E, N) {
  const r = (o.rot || 0) * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
  const dE = E - o.E, dN = N - o.N;
  return { x: dE * c - dN * s, z: -dE * s - dN * c };
}

// ═══════════════════════ REFERANSEN ═══════════════════════
//
// Riggen står i UTM33. For å tegne den trengs terrengets plassering: hvor
// bygget står på tomta (E0, N0 og plass = { pE, pN, rot }, se «PLASSERING» i
// terreng-regn.js). Med terrenget lastet er den levende. Uten terreng — og på
// byggeplass-siden, som aldri laster terrenget — brukes siste kjente
// plassering, lagret som en egen post i samme liste. Da står riggen likt rundt
// bygget selv om terrenget ikke vises.
export const REF_ID = "_ref";

export function vaskRef(p) {
  if (!p || typeof p !== "object") return null;
  const E0 = tall(p.E0), N0 = tall(p.N0);
  if (E0 == null || N0 == null || Math.abs(E0) > MAKS_KOORD || Math.abs(N0) > MAKS_KOORD) return null;
  const pl = p.plass || {};
  const pE = tall(pl.pE) || 0, pN = tall(pl.pN) || 0;
  if (Math.abs(pE) > 5000 || Math.abs(pN) > 5000) return null;
  return { E0, N0, plass: { pE, pN, rot: normVinkel(tall(pl.rot) || 0) } };
}

export function likRef(a, b) {
  if (!a || !b) return !a && !b;
  const n = (x, y) => Math.abs(x - y) < 1e-6;
  return n(a.E0, b.E0) && n(a.N0, b.N0) && n(a.plass.pE, b.plass.pE) &&
    n(a.plass.pN, b.plass.pN) && n(a.plass.rot, b.plass.rot);
}

// Én post i lista: et objekt, en gravstein (slettet) eller referansen.
export function vaskRiggPost(p) {
  if (!p || typeof p !== "object") return null;
  if (p.id === REF_ID) {
    const r = vaskRef(p);
    return r ? Object.assign({ id: REF_ID }, r, { endret: tekst(p.endret, 40) }) : null;
  }
  if (p.slettet === true) {
    const id = tekst(p.id, 40);
    return id ? { id, slettet: true, endret: tekst(p.endret, 40) } : null;
  }
  return vaskRiggObjekt(p);
}

export function vaskRiggListe(liste) {
  return (Array.isArray(liste) ? liste : []).map(vaskRiggPost).filter(Boolean);
}

// Objektene som skal tegnes og telles: ikke gravsteiner, ikke referansen.
export function riggObjekter(liste) {
  return (liste || []).filter(p => p && p.id !== REF_ID && !p.slettet && RIGG_TYPER[p.type]);
}

export function riggRef(liste) {
  const r = (liste || []).find(p => p && p.id === REF_ID);
  return r ? vaskRef(r) : null;
}

// ═══════════════════════ RAMMENE ═══════════════════════
//
// Samme formler som terrengTilBygg/byggTilTerreng i terreng-regn.js — kopiert
// hit med vilje: byggeplass-siden (lett-main.js) skal kunne vise riggen uten å
// laste terrengkoden, og test-terreng vokter at den aldri gjør det.
// test-rigg sjekker at de to utgavene regner likt.
//
// Byggrammen: meter fra modellens senter, x langs scenens X, z langs scenens Z
// (z peker mot sør når rot = 0).

function tilBygg(E, N, ref) {
  const t = (ref.plass.rot || 0) * Math.PI / 180, c = Math.cos(t), s = Math.sin(t);
  const lx = E - ref.E0 - (ref.plass.pE || 0), lz = -(N - ref.N0 - (ref.plass.pN || 0));
  return { bx: lx * c + lz * s, bz: -lx * s + lz * c };
}

function fraBygg(bx, bz, ref) {
  const t = (ref.plass.rot || 0) * Math.PI / 180, c = Math.cos(t), s = Math.sin(t);
  const lx = bx * c - bz * s, lz = bx * s + bz * c;
  return { E: ref.E0 + (ref.plass.pE || 0) + lx, N: ref.N0 + (ref.plass.pN || 0) - lz };
}

// Hvor objektet står i byggrammen, og hvordan det er dreid i scenen.
//   bx, bz — meter fra modellens senter
//   rotY   — radianer rundt scenens Y (three.js: positiv = mot klokka ovenfra)
// null når objektet står i UTM og det ikke finnes noen referanse å regne med.
//
// Rotasjonen: objektets rot er med klokka i sin egen ramme. Terrenget er dreid
// +plass.rot (landGroup i terreng.js), så i scenen blir det (plass.rot − rot).
export function riggTilBygg(o, ref) {
  if (!o) return null;
  if (o.ramme === "bygg") return { bx: o.E, bz: -o.N, rotY: -(o.rot || 0) * Math.PI / 180 };
  if (!ref) return null;
  const b = tilBygg(o.E, o.N, ref);
  return { bx: b.bx, bz: b.bz, rotY: ((ref.plass.rot || 0) - (o.rot || 0)) * Math.PI / 180 };
}

// Fotavtrykket: de fire hjørnene som { E, N } i objektets egen ramme.
// Lengden ligger langs objektets x, som peker ØST ved rot = 0. Dreid r grader
// med klokka blir x-retningen (cos r, −sin r) og bredderetningen
// (−sin r, −cos r) i (E, N) — test-rigg sjekker at det stemmer med
// rotasjonen i scenen. Brakkeriggen er så bred som alle modulene til sammen.
export function riggFotavtrykk(o) {
  if (!o) return [];
  if (erStillas(o)) return stillasOmriss(o).map(q => lokalTilEN(o, q.x, q.z));
  if (o.punkter) return o.punkter.map(q => lokalTilEN(o, q.x, q.z));
  const r = (o.rot || 0) * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
  const bredde = RIGG_TYPER[o.type] && RIGG_TYPER[o.type].moduler ? o.B * (o.moduler || 1) : o.B;
  const hl = o.L / 2, hb = bredde / 2;
  return [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([a, b]) => ({
    E: o.E + a * hl * c + b * hb * -s,
    N: o.N + a * hl * -s + b * hb * -c
  }));
}

// Et punkt i byggrammen → posisjonsfeltene til et objekt. Med referanse havner
// det i UTM (tomta), uten i byggrammen.
export function byggTilRigg(bx, bz, ref) {
  if (!ref) return { ramme: "bygg", E: rund(bx), N: rund(-bz) };
  const p = fraBygg(bx, bz, ref);
  return { ramme: "utm", E: rund(p.E), N: rund(p.N) };
}

// Et objekt som ble lagt inn i byggrammen, flyttet over på tomta — samme sted
// og samme retning i scenen. Kalles første gang modellen står i et terreng.
export function tilUtm(o, ref) {
  if (!o || o.ramme !== "bygg" || !ref) return o;
  const p = fraBygg(o.E, -o.N, ref);
  return Object.assign({}, o, { ramme: "utm", E: rund(p.E), N: rund(p.N),
    rot: normVinkel((o.rot || 0) + (ref.plass.rot || 0)) });
}

// Rotasjon i scenen (radianer, Y) → objektets rot i dets ramme. Brukes når
// noe dreies i scenen og skal lagres.
export function rotFraScene(rotY, ramme, ref) {
  const grader = rotY * 180 / Math.PI;
  const plassRot = ramme === "utm" && ref ? (ref.plass.rot || 0) : 0;
  return normVinkel(plassRot - grader);
}

// ═══════════ 🏕 RIGGEN OG BYGGET PÅ TOMTA (Emil 23.11) ═══════════
// Riggen står i UTM (på tomta). Hentes et terreng et annet sted enn sist
// (bygget havner over 300 m unna der det sto), eller velger brukeren
// «Flytt riggen med bygget» etter å ha flyttet bygget, flyttes objektene slik
// at de står likt rundt bygget som før.
export const NY_TOMT_M = 300;
export const LANGT_UNNA_M = 1000;
export function byggPos(ref) {
  return ref ? { E: ref.E0 + (ref.plass.pE || 0), N: ref.N0 + (ref.plass.pN || 0) } : null;
}
export function nyTomt(a, b, grense) {
  const p = byggPos(a), q = byggPos(b);
  if (!p || !q) return false;
  return Math.hypot(p.E - q.E, p.N - q.N) > (grense || NY_TOMT_M);
}
// Samme plass og retning rundt bygget: fra referansen fraRef til tilRef.
export function flyttMedBygg(o, fraRef, tilRef) {
  if (!o || o.ramme !== "utm" || !fraRef || !tilRef) return o;
  const b = riggTilBygg(o, fraRef);
  const p = fraBygg(b.bx, b.bz, tilRef);
  return Object.assign({}, o, { E: rund(p.E), N: rund(p.N), rot: rotFraScene(b.rotY, "utm", tilRef) });
}
// Objekter i UTM som står over 1 km fra bygget – lagt inn med et annet terreng.
export function langtUnna(o, ref, grense) {
  if (!o || o.ramme !== "utm" || !ref) return false;
  const b = riggTilBygg(o, ref);
  return Math.hypot(b.bx, b.bz) > (grense || LANGT_UNNA_M);
}
// Hvilket terreng de bortkomne objektene ble lagt inn med: et lagret terreng
// (E0, N0) der de ligger innenfor 1,5 km av senteret. Bygget antas å ha stått
// midt i det terrenget (plass 0) – den vanlige plasseringen når det hentes.
// Finnes ingen, flyttes gruppa samlet så midten havner midt i bygget.
export function gammelRefFor(objekter, katalog) {
  if (!objekter.length) return null;
  const mE = objekter.reduce((a, o) => a + o.E, 0) / objekter.length;
  const mN = objekter.reduce((a, o) => a + o.N, 0) / objekter.length;
  let best = null, bestD = 1500;
  for (const k of katalog || []) {
    const E0 = Number(k && k.E0), N0 = Number(k && k.N0);
    if (!Number.isFinite(E0) || !Number.isFinite(N0)) continue;
    const d = Math.hypot(mE - E0, mN - N0);
    if (d < bestD) { bestD = d; best = { E0, N0, plass: { pE: 0, pN: 0, rot: 0 } }; }
  }
  return best ? { ref: best, kilde: "terreng" } : { ref: { E0: mE, N0: mN, plass: { pE: 0, pN: 0, rot: 0 } }, kilde: "midten" };
}

function rund(v) { return Math.round(v * 1000) / 1000; }

// ═══════════════════════ LAGRING ═══════════════════════
//
// Hvert objekt er én post med id; en sletting blir en gravstein. Da kan to som
// rigger samtidig flettes på id i sp-lager.js — nyeste `endret` vinner per
// objekt, og ingen sletter hverandres brakker.
//
// Må noe lastes opp etter at lista er lest fra SharePoint? Ja hvis en lokal
// post er nyere enn (eller mangler i) SharePoint — da ble noe endret uten
// innlogging eller uten nett, og det skal ikke bli liggende på én maskin.
export function trengerOpplasting(lokale, eksterne) {
  const ext = new Map((eksterne || []).filter(p => p && p.id).map(p => [p.id, p]));
  return (lokale || []).some(p => {
    if (!p || !p.id) return false;
    const e = ext.get(p.id);
    return !e || String(p.endret || "") > String(e.endret || "");
  });
}

// Det byggeplass-siden får: vasket, uten gravsteiner og uten skjulte objekter
// (montøren skal se det kontoret viser).
export function riggForByggeplassFra(liste, ref) {
  return {
    ref: ref ? { E0: ref.E0, N0: ref.N0, plass: Object.assign({}, ref.plass) } : null,
    objekter: riggObjekter(vaskRiggListe(liste)).filter(o => !o.skjult)
  };
}

// Byggeplass-siden leser det tilbake. Gamle filer har ikke feltet.
export function riggFraByggeplass(d) {
  if (!d || typeof d !== "object") return { ref: null, objekter: [] };
  return { ref: vaskRef(d.ref), objekter: riggObjekter(vaskRiggListe(d.objekter)) };
}

// ═══════════════════════ MENGDER ═══════════════════════
//
// Det som skal bestilles eller leies. En brakkerigg med 3 moduler i 2 etasjer
// er 6 brakkemoduler — det er det utleieren teller. Resten er ett stykk per
// objekt. Skjulte objekter telles ikke: de er tatt ut av planen.
export function riggAntall(o) {
  if (!o) return 0;
  if (erPil(o) || erStillas(o)) return 1;
  if (o.punkter) return gjerdeMengder(o).paneler;
  return RIGG_TYPER[o.type] && RIGG_TYPER[o.type].moduler
    ? (o.etasjer || 1) * (o.moduler || 1) : 1;
}

// Delene i et byggegjerde, slik de bestilles. Egne rader i Mengder, men IKKE
// egne objekter: gjerdet er ÉN post (handoffen, advarsel 4) — ellers ville
// hvert panel havnet i flervalg, grupper og Mengder hver for seg.
export const GJERDE_DELER = {
  panel: "Gjerdepanel", fot: "Gjerdefot", klemme: "Gjerdeklemme", port: "Byggeport"
};

// Én rad per ENHET (som materiell-vis.js), så «Antall» i Mengder og i Excel
// teller brakkemoduler og gjerdepaneler, ikke rigger. `tr` oversetter tekst.
// bakkeFor(o) (valgfri): bakken under stillaset — da telles benforlengerne.
export function riggMengdeRader(liste, tr, bakkeFor) {
  const lab = tr || ((x) => x);
  const ut = [];
  let n = 0;
  const rad = (key, navn, del, L, B, H) => {
    n++;
    ut.push({
      id: -(2000000 + n),     // syntetisk, kolliderer aldri med IFC-id-er eller materiell
      key, name: navn, objType: del,
      type: "Rigg", material: del,
      L, B, H, len: Math.max(L, B),
      vol: 0, area: L * B, flate: L * B, forskaling: 0,
      kg: 0, kgGeo: 0, kjentVekt: false, umuligVolum: false,
      vektKilde: "", profil: "", nomKgPerM: 0, avvik: null
    });
  };
  for (const o of riggObjekter(liste)) {
    if (o.skjult || erPil(o)) continue;     // pilene bestilles ikke
    if (erStillas(o)) {
      // 🧱 én rad per del, med målet i navnet — det stillasleverandøren teller
      const navn = o.navn || lab(RIGG_TYPER.stillas.label);
      for (const r of stillasMengder(o, bakkeFor ? bakkeFor(o) : null)) {
        const del = lab(r.navn) + (r.mal ? " " + r.mal : "");
        for (let i = 0; i < r.antall; i++) rad(navn + " · " + del, navn, del, 0, 0, 0);
      }
      continue;
    }
    if (o.punkter) {
      const m = gjerdeMengder(o), navn = o.navn || lab(RIGG_TYPER.gjerde.label);
      const del = (k) => lab(GJERDE_DELER[k]);
      for (let i = 0; i < m.paneler; i++) rad(navn + " · " + del("panel"), navn, del("panel"), o.L, 0.05, o.H);
      for (let i = 0; i < m.porter; i++) rad(navn + " · " + del("port"), navn, del("port"), o.L * 2, 0.05, o.H);
      for (let i = 0; i < m.fotter; i++) rad(navn + " · " + del("fot"), navn, del("fot"), o.B, 0.2, 0.15);
      for (let i = 0; i < m.klemmer; i++) rad(navn + " · " + del("klemme"), navn, del("klemme"), 0.1, 0.1, 0.1);
      continue;
    }
    const typeNavn = lab(RIGG_TYPER[o.type].label);
    const key = (o.navn || typeNavn) + " · " + typeNavn;
    for (let i = 0; i < riggAntall(o); i++) rad(key, o.navn || typeNavn, typeNavn, o.L, o.B, o.H);
  }
  return ut;
}

// Oppsummering per type, til panelet (og tegnforklaringen senere).
// Gjerdet gir fire linjer (paneler, porter, føtter, klemmer) med `del` satt.
export function riggTelling(liste) {
  const m = new Map();
  const gj = { panel: 0, port: 0, fot: 0, klemme: 0 };
  let harGjerde = false;
  for (const o of riggObjekter(liste)) {
    if (o.skjult || erPil(o)) continue;
    if (o.punkter && !erStillas(o)) {
      const g = gjerdeMengder(o);
      harGjerde = true;
      gj.panel += g.paneler; gj.port += g.porter; gj.fot += g.fotter; gj.klemme += g.klemmer;
      continue;
    }
    m.set(o.type, (m.get(o.type) || 0) + riggAntall(o));
  }
  const ut = [];
  for (const k of RIGG_REKKEFOLGE) {
    if (k === "gjerde") {
      if (harGjerde) for (const d of ["panel", "port", "fot", "klemme"])
        if (gj[d]) ut.push({ type: "gjerde", del: d, antall: gj[d] });
      continue;
    }
    if (m.has(k)) ut.push({ type: k, antall: m.get(k) });
  }
  return ut;
}

export function nyRiggId() {
  return "R-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7);
}


// ═══════════════════════ 📄 RIGGPLAN-PDF (trinn 6) ═══════════════════════
//
// Arket: A3 liggende (Emil 25.09). Alt i mm.
// Oppsett «C — presentasjon» (Emil 29.09, valgt av tre prøver): et toppbånd
// med logo, tittel, dato, målestokk og hvem som laget den; under det tomta
// sett rett ovenfra med NORD OPP, og til høyre «Hva er hva» som kort med
// ikon. Nederst en smal linje med forbehold og kartkilde. Tittelfeltet står
// ØVERST fordi det er det første leseren trenger (hvilket prosjekt, hvilken
// dato), og planen får hele høyden under.
//   ┌─────────────────────────────────────────────────────┐
//   │ logo │ Riggplan · prosjekt/adresse │ dato  målestokk  laget av │  toppH
//   ├──────────────────────────────────────┬──────────────┤  (rød strek)
//   │ tomta ovenfra, nord opp              │ Hva er hva   │
//   │                                      │ (kort)       │
//   ├──────────────────────────────────────┴──────────────┤
//   │ forbehold · kartkilde                  Storm Entreprenør AS │  bunnH
//   └─────────────────────────────────────────────────────┘
export const RIGGPLAN = {
  b: 420, h: 297, marg: 10,
  // 📐 26.10 (Emils valg A, felles oppsett): toppen og bunnen er malen fra
  // «Arbeidstider»-PDF-en — logo, infolinjer, strek, kicker og tittel øverst;
  // strek, logo, selskaper og forbehold nederst. Høyere enn før (22/7).
  toppH: 40,                   // toppen (hele bredden) — malTopp med logo, kicker og tittel
  bunnH: 13,                   // bunnen: strek, logo, selskaper + forbehold og kartkilde
  forklaringB: 100,            // «Hva er hva» (høyre)
  mellom: 4                    // luft mellom feltene
};
RIGGPLAN.bildeY = RIGGPLAN.marg + RIGGPLAN.toppH + RIGGPLAN.mellom;
RIGGPLAN.bildeB = RIGGPLAN.b - 2 * RIGGPLAN.marg - RIGGPLAN.mellom - RIGGPLAN.forklaringB;
RIGGPLAN.bildeH = RIGGPLAN.h - RIGGPLAN.marg - RIGGPLAN.bunnH - RIGGPLAN.bildeY;
RIGGPLAN.forklaringX = RIGGPLAN.marg + RIGGPLAN.bildeB + RIGGPLAN.mellom;

// Målestokkene en riggplan tegnes i. Planen tegnes i en RUND målestokk — da
// kan den måles på med linjal, og målestokken i tittelfeltet stemmer.
// 1:5000 er største: A3 dekker da 1,5 × 1,2 km — mer enn noen byggeplass.
// Større målestokk ga et hvitt ark (Emils funn 25.09: 1:20 000, der tomta
// ble en prikk og bildet sto midt i ingenting).
export const MALESTOKKER = [100, 200, 250, 500, 750, 1000, 1500, 2000, 2500, 5000];

// Valget i panelet: «auto» eller en av målestokkene. Alt annet → auto.
export function vaskMalestokkValg(v) {
  const n = Number(v);
  return MALESTOKKER.includes(n) ? n : "auto";
}

// Hvor mye av tomta bildet dekker i en gitt målestokk (meter).
export function riggplanDekning(malestokk) {
  return { b: RIGGPLAN.bildeB * malestokk / 1000, h: RIGGPLAN.bildeH * malestokk / 1000 };
}

// Hvor langt fra bygget et rigg-objekt kan stå og fortsatt telle med når
// planen rammes inn. Et objekt 200 km unna (f.eks. lagret i feil ramme) skal
// ikke dra planen ut til 1:5000 og sette bygget i kanten av arket.
export const MAKS_AVSTAND_M = 1000;

// Minste målestokk der området (bM × hM meter) får plass på bildefeltet.
export function velgMalestokk(bM, hM, bMm, hMm) {
  for (const s of MALESTOKKER) if (bM * 1000 / s <= bMm && hM * 1000 / s <= hMm) return s;
  return MALESTOKKER[MALESTOKKER.length - 1];
}

// Skalastreken: en rund lengde som blir høyst maksMm lang på arket.
const STREKER = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000];
export function skalaStrek(malestokk, maksMm) {
  let m = STREKER[0];
  for (const l of STREKER) if (l * 1000 / malestokk <= maksMm) m = l;
  const mm = m * 1000 / malestokk;
  return { m, mm, deler: m % 5 === 0 || m === 25 || m === 250 ? 5 : m % 2 === 0 ? 4 : 2 };
}

export function riggplanFilnavn(modell, iso) {
  const navn = String(modell || "modell").replace(/\.(ifc|glb)$/i, "").replace(/[\\/:*?"<>|]/g, "_").trim() || "modell";
  return "Riggplan " + navn + " " + (iso || "") + ".pdf";
}

// Tegnforklaringen: én rad per type som står på planen (ikke skjult), i
// panelets rekkefølge, nummerert 1, 2, 3 … Nummeret står også i en ring ved
// hvert objekt på planen. `tr` oversetter tekstene.
export function riggplanTegnforklaring(liste, tr) {
  const lab = tr || ((x) => x);
  const obj = riggObjekter(liste).filter(o => !o.skjult);
  const ut = [];
  const rad = (r) => ut.push(Object.assign({ nr: ut.length + 1, stiplet: false, pil: false, kant: null }, r));
  for (const k of RIGG_REKKEFOLGE) {
    const av = obj.filter(o => o.type === k);
    if (!av.length) continue;
    const M = RIGG_TYPER[k];
    // Fargen i tegnforklaringen er fargen objektet faktisk har på planen —
    // ikke malens, som brukeren kan ha endret.
    const farge = av[0].farge || M.farge;
    if (M.gjerde) {
      const g = av.reduce((a, o) => { const m = gjerdeMengder(o); a.p += m.paneler; a.port += m.porter; a.l += m.lengde; return a; }, { p: 0, port: 0, l: 0 });
      rad({ type: k, label: lab(M.label), farge,
        antall: lab("{0} paneler · {1} porter").replace("{0}", g.p).replace("{1}", g.port) + " · " + Math.round(g.l) + " m",
        forklaring: lab(RIGG_FORKLARING[k] || "") });
      // 🚪 Portene i gjerdet er et eget punkt (Emil 25.09) — det er der
      // kjøretøyene kommer inn, og det skal kunne pekes ut på planen.
      if (g.port) rad({ type: "gjerdePort", label: lab("Byggeport"), farge: PORT_FARGE,
        antall: g.port + " " + lab("stk"), forklaring: lab("Port i byggegjerdet for kjøretøy og varelevering") });
      continue;
    }
    if (k === "lagring") {
      // Ett punkt per farge (og navn): et blått og et grønt lagringsområde
      // er to forskjellige ting, og skal stå som to punkter.
      const grupper = new Map();
      for (const o of av) {
        const nokkel = o.farge + "|" + (o.navn || "");
        if (!grupper.has(nokkel)) grupper.set(nokkel, []);
        grupper.get(nokkel).push(o);
      }
      for (const [nokkel, gr] of grupper) {
        const areal = gr.reduce((a, o) => a + o.L * o.B, 0);
        rad({ type: "lagring", gruppe: nokkel, label: gr[0].navn || lab(M.label), farge: gr[0].farge, kant: true,
          antall: gr.length + " " + lab("stk") + " · " + Math.round(areal) + " m²",
          forklaring: lab(RIGG_FORKLARING[k] || "") });
      }
      continue;
    }
    let antall, ekstraForklaring = "";
    if (M.pil) {
      antall = av.length + " " + lab("stk") + " · " + Math.round(av.reduce((a, o) => a + pilLengde(o), 0)) + " m";
    } else if (M.kran) {
      // Radiusen og sektoren står i tegnforklaringen — det er det man skal vite
      antall = av.length + " " + lab("stk") + " · R " + av.map(o => Math.round(o.radius)).join("/") + " m";
      // Begrenset sving står i forklaringen: «tillatt sving 160°» (hele
      // sirkelen sier ingenting ekstra)
      const delvis = av.map(o => kranSektor(o)).filter(q => !q.full);
      if (delvis.length) ekstraForklaring = " · " + lab("tillatt sving {0}").replace("{0}", delvis.map(q => q.bredde + "°").join(" / "));
    } else if (M.vann) {
      // 💧 Frostsikret og tilkobling per vannkran: «Vannkran 1: frostsikret ·
      // Kommunalt nett». Merknaden står ikke på arket — den er for panelet.
      antall = av.length + " " + lab("stk");
      ekstraForklaring = av.map((o, i) => " · " + (av.length > 1 ? (o.navn || lab(M.label) + " " + (i + 1)) + ": " : "") + vannTekst(o, lab)).join("");
    } else if (M.parkering) {
      const pl = av.reduce((a, o) => a + parkeringsPlasser(o.L, o.B).totalt, 0);
      antall = lab("{0} plasser").replace("{0}", pl);
    } else {
      antall = av.reduce((a, o) => a + riggAntall(o), 0) + " " + lab("stk");
    }
    rad({ type: k, label: lab(M.label), farge, stiplet: !!M.stiplet, pil: !!M.pil, kant: !!M.kant, antall,
      forklaring: lab(RIGG_FORKLARING[k] || "") + ekstraForklaring });
  }
  return ut;
}

// Hvilket nummer et objekt har i tegnforklaringen.
export function riggplanNummer(forklaring, o) {
  const r = o.type === "lagring"
    ? forklaring.find(x => x.type === "lagring" && x.gruppe === o.farge + "|" + (o.navn || ""))
    : forklaring.find(x => x.type === o.type);
  return r ? r.nr : null;
}

// Portens farge i 3D og på planen (gul, som i rigg-vis.js).
export const PORT_FARGE = "#f2b705";

// ═══════════════════════ 📍 MERKENE PÅ PLANEN ═══════════════════════
//
// Nummermerkene («nålene») må kunne leses også der mange objekter står tett.
// Faste regler, samme rigg gir samme plan hver gang (alt i mm på arket):
//   1. Like numre som står tett (tre søppelcontainere på rad) blir ETT merke
//      med én ledelinje til hvert objekt — tre like «14» ved siden av
//      hverandre er bare støy. «Tett» er innenfor MERKE_SAMLE_MM av et annet
//      objekt med samme nummer, i kjede.
//   2. Et merke står aldri oppå et annet merke, et annet objekts punkt, et
//      lite objekt (under MERKE_LITE × merkets bredde — da ville merket
//      skjult det det skulle vise fram), nordpila eller skalastreken.
//   3. Hodet prøves rett over punktet først, så i ringer lenger og lenger ut
//      i fast vinkelrekkefølge. Første ledige plass vinner, og en linje går
//      fra hodet ned til en prikk på objektet.
//   4. Er alt tatt, står merket på punktet sitt (heller et merke for mye enn
//      et objekt uten nummer).
export const MERKE_R = 2.6;            // radius på hodet (mm)
export const MERKE_SAMLE_MM = 14;
export const MERKE_LITE = 3;
export const MERKE_AVSTANDER = [2.3, 3.2, 4.3, 5.8, 7.8, 10];     // × radius
// Grader i arkets retning (y nedover): −90 er rett opp.
export const MERKE_VINKLER = [-90, -45, -135, 0, 180, -68, -112, -22, -158, 45, 135, 90];

// punkt: { nr, x, y, rekt?: {x,y,b,h} } → { nr, x, y, mål: [{x,y}], rekter }
export function samleLikeMerker(liste) {
  const ut = [], brukt = new Set();
  (liste || []).forEach((a, i) => {
    if (brukt.has(i)) return;
    const gr = [a]; brukt.add(i);
    for (let k = 0; k < gr.length; k++)
      liste.forEach((b, j) => {
        if (!brukt.has(j) && b.nr === a.nr && Math.hypot(b.x - gr[k].x, b.y - gr[k].y) <= MERKE_SAMLE_MM) { gr.push(b); brukt.add(j); }
      });
    const x = gr.reduce((s, b) => s + b.x, 0) / gr.length, y = gr.reduce((s, b) => s + b.y, 0) / gr.length;
    ut.push(Object.assign({}, a, { x, y, mål: gr.map(b => ({ x: b.x, y: b.y })) }));
  });
  return ut;
}

// punkter: som over. o: { r, ramme: {x,y,b,h}, hindre: [{x,y,b,h}] }
// Svar: ett merke per gruppe, { nr, mx, my, mål, leder, port … }.
export function plasserMerker(punkter, o) {
  const r = (o && o.r) || MERKE_R, R = o.ramme, hin = (o && o.hindre) || [];
  const luft = 0.8;
  const grupper = samleLikeMerker(punkter);
  const smaa = (punkter || []).filter(p => p.rekt && Math.max(p.rekt.b, p.rekt.h) < MERKE_LITE * 2 * r).map(p => p.rekt);
  const utenfor = (x, y, h) => x + r < h.x || x - r > h.x + h.b || y + r < h.y || y - r > h.y + h.h;
  const ut = [];
  const fri = (x, y) =>
    x - r >= R.x + 1 && x + r <= R.x + R.b - 1 && y - r >= R.y + 1 && y + r <= R.y + R.h - 1 &&
    ut.every(m => Math.hypot(m.mx - x, m.my - y) >= 2 * r + luft) &&
    grupper.every(g => g.mål.every(p => Math.hypot(p.x - x, p.y - y) >= r + 0.6)) &&
    hin.every(h => utenfor(x, y, h)) && smaa.every(h => utenfor(x, y, h));
  for (const g of grupper) {
    let plass = null;
    for (const d of MERKE_AVSTANDER) {
      for (const v of MERKE_VINKLER) {
        const x = g.x + d * r * Math.cos(v * Math.PI / 180), y = g.y + d * r * Math.sin(v * Math.PI / 180);
        if (fri(x, y)) { plass = { mx: x, my: y, leder: true }; break; }
      }
      if (plass) break;
    }
    ut.push(Object.assign({}, g, plass || { mx: g.x, my: g.y, leder: false }));
  }
  return ut;
}

// ═══════════════════════ 🎨 FARGENE I PDF-BILDENE ═══════════════════════
// Lineær → sRGB, som oppslagstabell for 8-bits piksler. Et WebGLRenderTarget
// får IKKE fargeomregningen skjermen får (three.js skriver lineære verdier
// til et render target). Uten den ble riggplanens bilder mørke og grumsete
// (Emils første prøve 25.09 — den oransje pila ble brun), og det ble lappet
// med et ekstra lys. Med omregningen blir fargene de samme som på skjermen.
export const SRGB_TABELL = (() => {
  const t = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    const v = i / 255;
    t[i] = Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055));
  }
  return t;
})();

// 📷 Oversiktsbildene (side 2): fire skrå bilder mot byggeplassen, ett fra
// hver himmelretning (Emil 25.09). Retningen er der KAMERAET står: «fra sør»
// står sør for plassen og ser nordover. `hoyde` er vinkelen ned mot bakken.
export const OVERSIKTSBILDER = [
  { id: "sor", navn: "Sett fra sør", fra: { e: 0, n: -1 } },
  { id: "vest", navn: "Sett fra vest", fra: { e: -1, n: 0 } },
  { id: "ost", navn: "Sett fra øst", fra: { e: 1, n: 0 } },
  { id: "nord", navn: "Sett fra nord", fra: { e: 0, n: 1 } }
];
export const OVERSIKT_VINKEL = 35;     // grader ned fra vannrett
export const OVERSIKT_FOV = 40;        // kameraets synsvinkel (loddrett)

// Hvor langt unna kameraet må stå for at en sirkel med radius r (meter) skal
// få plass i bildet, gitt synsvinkel og bildeforhold. Litt luft rundt.
export function oversiktAvstand(r, fovGrader, aspekt) {
  const v = (fovGrader || OVERSIKT_FOV) * Math.PI / 360;
  const h = Math.atan(Math.tan(v) * (aspekt || 1));
  return 1.15 * r / Math.sin(Math.min(v, h));
}

// Nord i scenen, gitt byggets rotasjon på tomta (samme som nordRetning i
// terreng-regn.js, kopiert av samme grunn som rammene over), og øst 90° med
// klokka fra nord sett ovenfra.
export function nordOgOst(rot) {
  const t = (Number(rot) || 0) * Math.PI / 180;
  const n = { x: -Math.sin(t), z: -Math.cos(t) };
  return { nord: n, ost: { x: -n.z, z: n.x } };
}

// ═══════════════════════ 💾 LAGREDE RIGGPLANER ═══════════════════════
//
// Emil 25.09: «lagre og hente fram forskjellige riggplaner, akkurat som
// veggelement i SW-generator». En lagret riggplan er et ØYEBLIKKSBILDE av
// objektene på tomta, med et navn. Det er noe annet enn den løpende riggen
// (IFC-modeller/Rigg), som alltid er «slik det står nå».

export const RIGGPLAN_NAVN_MAKS = 60;

// Det som lagres: objektene (uten gravsteiner) og referansen. `endret` og
// `av` tas ikke med — de sier noe om den løpende riggen, ikke om planen.
export function riggOyeblikk(liste) {
  const obj = riggObjekter(liste).map(o => {
    const k = JSON.parse(JSON.stringify(o));
    delete k.endret;
    return k;
  });
  const ref = riggRef(liste);
  return { objekter: obj, ref: ref ? Object.assign({ id: REF_ID }, ref) : null };
}

// Den nye løpende lista når en lagret plan hentes fram.
//   · objekter som står nå men ikke finnes i planen, blir GRAVSTEINER — ellers
//     kom de tilbake ved neste fletting med SharePoint (se sp-lager.js)
//   · planens objekter stemples med ny `endret`, så de vinner flettingen
//   · referansen (hvor bygget står på tomta) beholdes fra NÅ hvis den finnes:
//     den hører til terrenget som er lastet, ikke til planen. Uten en slik
//     brukes planens, så riggen havner der den sto da den ble lagret.
export function riggFraLagret(naa, oyeblikk, tid) {
  const stempel = tid || new Date().toISOString();
  const planObj = vaskRiggListe((oyeblikk && oyeblikk.objekter) || [])
    .filter(p => p.id !== REF_ID && !p.slettet);
  const iPlan = new Set(planObj.map(p => p.id));
  const ut = [];
  for (const p of riggObjekter(naa)) {
    if (!iPlan.has(p.id)) ut.push({ id: p.id, slettet: true, endret: stempel });
  }
  // gamle gravsteiner beholdes, så flettingen fortsatt vet at de er borte
  for (const p of (naa || [])) {
    if (p && p.slettet && p.id !== REF_ID && !iPlan.has(p.id) && !ut.some(u => u.id === p.id)) ut.push(p);
  }
  for (const p of planObj) ut.push(Object.assign({}, p, { endret: stempel }));
  const refNaa = (naa || []).find(p => p && p.id === REF_ID && vaskRef(p));
  const refPlan = oyeblikk && oyeblikk.ref && vaskRef(oyeblikk.ref) ? Object.assign({}, oyeblikk.ref, { id: REF_ID }) : null;
  const ref = refNaa || refPlan;
  if (ref) ut.push(ref);
  return ut;
}

// Kort beskrivelse i lista: «6 objekter · 1 gjerde».
export function riggplanSammendrag(oyeblikk) {
  const obj = (oyeblikk && oyeblikk.objekter) || [];
  return { objekter: obj.length, gjerder: obj.filter(p => p && p.punkter && RIGG_TYPER[p.type] && RIGG_TYPER[p.type].gjerde).length };
}
