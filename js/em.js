// 📝 ENDRINGSMELDING FRA MODELLEN — panelet (byggeplan runde 3, verktøy 2;
// bygget 26.10.2026, Emils valg A: sidepanel med tre steg).
//
//   1 Kilde: siste Sammenligning (rev. A → B), eller valgte elementer.
//   2 Mengder og prisanslag: én linje per IFC-type, med avkrysning, enhet
//     (lm/m²/m³/stk/kg) og pris fra Priskalkulasjon (kan overstyres).
//   3 Tittel, EM-nummer (manuelt i V1) og frist.
//   «Lag EM-utkast» → EM-skjemaet (endringsmelding-v1) forhåndsutfylt: dato,
//   varselnummer, begrunnelse, ordrelinjer og vedlegg. Skjemaet er et UTKAST —
//   brukeren går gjennom, signerer og laster ned PDF.
//
// 🔒 26.10 (Emil: PDF C, lagring A, Godkjent/Avvist): EM-en er IKKE en markering
// lenger — markeringer reiser ut til byggeplassen. Den lagres internt i
// SharePoint-mappa Endringsmeldinger (em-lager.js), og panelet har to faner:
// «Ny endringsmelding» og «Endringsmeldinger» (lista: Opprettet → Sendt →
// Fullført · godkjent/avvist). Bildene tas automatisk, ett før/etter-par per
// endring med bare de elementene synlige (em-bilder.js), og står på egne
// liggende sider bakerst i PDF-en (em-pdf.js).
//
// Regningen ligger i js/em-regn.js.
import { $, på, S, apnePanel, esc, ikon, loadingEl, loadingText, tomPanelHtml } from "./state.js";
import { t } from "./i18n.js";
import { varsel } from "./varsel.js";
import { sammenligningForEm } from "./compare.js";
import { allElementBoxes, lastNedXlsxFlere, quantitiesForSet, visElementUtenPanel, visPunkt } from "./elements.js";
import { metaFor, typeFor } from "./ifcrpc.js";
import { spLes, spPaalogget } from "./sp-lager.js";
import { fraLagret, prislisteNokkel } from "./priskalk-regn.js";
import { apneSkjema, hentMaler, iDagISO, nyttSkjema, ordreSum, vaskSkjema } from "./sjekkliste.js";
import { innloggetNavn } from "./markers.js";
import { hentBilde, huskBilde, lagreEm, lastOppBilde, lesEm, slettEm } from "./em-lager.js";
import { taEndringsbilder } from "./em-bilder.js";
import { tegnEmSider } from "./em-pdf.js";
import * as R from "./em-regn.js";
import { erKoordinering, forslagNokkel, revitNr } from "./em-paring.js";
import { detaljerFor } from "./em-detalj.js";
import * as K from "./em-kontrakt.js";
import { bekreft } from "./sporsmal.js";
import { REGLER, brukValg } from "./samtidig.js";
import * as KF from "./konflikt.js";

// v2 har «Kontrakt og varsel» (1.4–1.10, runde 2). Finnes den ikke i
// SharePoint ennå, brukes v1 — med en melding om at v2 må lastes opp.
export const EM_MAL_ID = "endringsmelding-v2";
export const EM_MAL_V1 = "endringsmelding-v1";

const tilstand = {
  kilde: "sammenligning", enheter: {}, egnePriser: {}, av: new Set(),
  // 📏 kg/m per profil (linje|profil → tall) og linjene der profilene er åpnet
  kgPerM: {}, apne: new Set(),
  // 📜 steg 0: kontrakten (huskes per prosjekt) og varselet (per EM)
  kontrakt: K.vaskKontrakt({}), varsel: K.vaskVarsel({}), kontraktStatus: "", revForslag: "",
  // 🧾 runde 3: kontraktspost per linje, og følgekostnadene (med: null = standard)
  post: {}, folge: { omarbeid: { med: null, pris: "", post: "" }, vrak: { med: null, pris: "", post: "" },
    tegninger: { med: false, timer: "", pris: "", post: "" }, paslag: { med: false, prosent: "", post: "" } },
  tittel: "", emNr: "", oppdaget: "", fristDager: 3,
  poster: [], prisStatus: "", egenRetning: false,
  // 🔗 forslagene «mulig samme element» brukeren har krysset av (nøkkel → true),
  // og linjene som er krysset av automatisk som koordineringsobjekt én gang
  forslagValgt: new Set(), koordSett: new Set(),
  // 👁 blaing: hvilken liste og hvilket element som vises nå, og per type i tabellen
  bla: null, typeBla: {},
  // 🔒 fanen «Endringsmeldinger»
  fane: "ny", filter: "alle", sok: "", liste: [], listeStatus: ""
};
export const _tilstand = tilstand;   // testene

// ---------- Data ----------
function utvalgsIder() {
  return (S.multiSel && S.multiSel.size) ? [...S.multiSel.keys()].map(Number)
    : (S.currentPropID != null ? [Number(S.currentPropID)] : []);
}
function typeAv(id) {
  if (S.glbActive || (S.glbProps && S.glbProps.size)) { const p = S.glbProps && S.glbProps.get(id); if (p && p[2]) return p[2]; }
  return typeFor(id) || "";
}
function utvalgSomResultat() {
  const ider = utvalgsIder().filter(n => n > 0);
  if (!ider.length) return null;
  const boxes = allElementBoxes(), q = quantitiesForSet(new Set(ider));
  const ny = [];
  for (const id of ider) {
    const b = boxes.get(id); if (!b) continue;
    const c = [(b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2, (b.min.z + b.max.z) / 2];
    const d = [b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z];
    const m = metaFor(id), p = S.glbProps && S.glbProps.get(id);
    ny.push({ id, type: typeAv(id), name: (m && m.name) || (p && p[0]) || "", c, d, v: ((q.get(id) || {}).vol) || 0 });
  }
  return { res: { ny, slettet: [], endret: [] }, utvalg: true, modell: S.fileName || "" };
}
export function kildeData() {
  if (tilstand.kilde !== "sammenligning") return utvalgSomResultat();
  const k = sammenligningForEm();
  if (!k) return k;
  // 🔗 Avkryssede forslag: samme element — det gamle blir «fra» på det nye, og begge
  // forsvinner fra fjernet/ny. Ikke avkrysset: står som før (fjernet + ny).
  const valgt = (k.res.forslag || []).filter(f => tilstand.forslagValgt.has(forslagNokkel(f)));
  if (valgt.length) {
    const ut = new Set(valgt.map(f => f.fra)), inn = new Set(valgt.map(f => f.til));
    k.res.slettet = k.res.slettet.filter(e => !ut.has(e));
    k.res.ny = k.res.ny.filter(e => !inn.has(e));
    k.res.endret = k.res.endret.concat(valgt.map(f => Object.assign({}, f.til, { fra: f.fra, nyId: "forslag" })));
  }
  return k;
}
// kg/m huskes per profilnavn på maskinen — CFSHS100x6 veier det samme i alle prosjekter
const KG_LAGER = "storm.em.kgPerM";
export function husketKg() {
  try { const v = JSON.parse(localStorage.getItem(KG_LAGER) || "{}"); return v && typeof v === "object" ? v : {}; } catch (_) { return {}; }
}
function huskKg(profil, verdi) {
  try {
    const v = husketKg();
    if (verdi == null) delete v[profil]; else v[profil] = verdi;
    localStorage.setItem(KG_LAGER, JSON.stringify(v));
  } catch (_) {}
}
export function linjer() {
  const k = kildeData();
  if (!k) return [];
  let l = R.mengdeDiff(k.res, { toM: S.enhetSkala || 1, enheter: tilstand.enheter, kgPerM: tilstand.kgPerM, kgPerMProfil: husketKg() });
  // 🔁 Produsert/levert/montert: det fjernede trekkes ikke fra (runde 3)
  if (erProdusert()) l = l.map(R.utenFradrag);
  return R.prisAnslag(l, tilstand.poster, tilstand.egnePriser);
}
const erProdusert = () => R.PRODUSERT.includes(tilstand.varsel.arbeidet);

// 🧾 Følgekostnadene slik de står i panelet nå — antallene fra linjene som er med
export function folgeValg(L) {
  const med = (L || linjer()).filter(l => !tilstand.av.has(l.key));
  const endret = med.reduce((s, l) => s + (l.endret || 0), 0), fjernet = med.reduce((s, l) => s + (l.slettet || 0), 0);
  const f = tilstand.folge, prod = erProdusert();
  return {
    endret, fjernet, produsert: prod,
    omarbeid: Object.assign({}, f.omarbeid, { med: endret > 0 && (f.omarbeid.med == null ? true : f.omarbeid.med), antall: endret }),
    vrak: Object.assign({}, f.vrak, { med: prod && fjernet > 0 && (f.vrak.med == null ? true : f.vrak.med), antall: fjernet }),
    tegninger: Object.assign({}, f.tegninger), paslag: Object.assign({}, f.paslag)
  };
}
export function folgeLinjer(L) { return R.folgelinjer(folgeValg(L)); }
const valgte = () => linjer().filter(l => !tilstand.av.has(l.key));

export async function hentPriser() {
  const info = S.prosjektInfo ? S.prosjektInfo() : {};
  const n = prislisteNokkel(info, S.fileName);
  const r = await spLes("Priskalkulasjon", n.fil);
  tilstand.prisStatus = r.status;
  tilstand.poster = (r.status === "ok") ? fraLagret(r.liste).poster : [];
  return tilstand.poster;
}

// ---------- Panelet ----------
const kr = (v) => v == null ? "—" : R.tallTekst(v) + " kr";
function html() {
  const s = sammenligningForEm(), utv = utvalgsIder().length;
  // Kilden byttes ALDRI av seg selv. Før ble den byttet til «Valgte elementer»
  // når sammenligningen var borte og ett element var valgt (det som ble vist
  // med «Vis») — og EM-test 4 ble én bjelke i stedet for hele endringen.
  const L = linjer(), sum = R.sumAnslag(L, l => !tilstand.av.has(l.key));
  const iDag = iDagISO();
  if (!tilstand.oppdaget) tilstand.oppdaget = iDag;
  const frist = R.emFrist(tilstand.varsel.mottatt || tilstand.oppdaget, tilstand.fristDager);
  const sek = (n, tekst) => '<div class="em-sek"><span class="em-n">' + n + '</span>' + esc(t(tekst)) + '</div>';
  let h = steg0Html(s) + sek(1, "Kilde") + '<div class="em-kilder">' +
    '<button class="em-kilde' + (tilstand.kilde === "sammenligning" ? " valgt" : "") + '" data-kilde="sammenligning"' + (s ? "" : " disabled") + '>' +
      (s ? esc(t("Sammenligning {0} → {1}", kortNavn(s.fra), kortNavn(s.til))) : esc(t("Ingen sammenligning — bruk Sammenlign først"))) + '</button>' +
    '<button class="em-kilde' + (tilstand.kilde === "utvalg" ? " valgt" : "") + '" data-kilde="utvalg"' + (utv ? "" : " disabled") + '>' +
      esc(t("Valgte elementer ({0})", utv)) + '</button></div>';
  if (s && s.usikker && tilstand.kilde === "sammenligning")
    h += '<p class="em-hjelp em-mangler">' + ikon("advarsel") + ' ' + esc(t("Under halvparten av elementene lot seg parre (gjenkjent på {0}). Er dette to revisjoner av samme modell? Mellom ulike modeller blir nesten alt «ny» og «fjernet», og «endret» kan være to forskjellige elementer.", t(s.metode || ""))) + '</p>';
  if (!s && tilstand.kilde === "sammenligning")
    h += '<p class="em-hjelp em-mangler">' + ikon("advarsel") + ' ' + esc(t("Sammenligningen er ikke aktiv. Åpne Sammenlign (den er ikke avsluttet før du trykker «Avslutt»), eller velg elementer og trykk «Valgte elementer».")) + '</p>';
  h += sek(2, "Mengder og prisanslag");
  if (!L.length) h += '<p class="em-hjelp">' + esc(s || utv ? t("Ingen endringer å telle.") : t("Sammenlign to revisjoner, eller velg elementer i modellen (shift-klikk), og kom tilbake hit.")) + '</p>';
  else {
    h += '<table class="em-tab"><tr><th></th><th>' + esc(t("Type")) + '</th><th>' + esc(t("Ny / fjernet / endret")) + '</th><th class="r">' + esc(t("Endring")) + '</th><th>' + esc(t("Enhet")) + '</th><th class="r">' + esc(t("Pris")) + '</th><th class="r">' + esc(t("Sum")) + '</th></tr>';
    for (const l of L) {
      const koord = erKoordinering(l.type, l.undertekst);
      if (koord && !tilstand.koordSett.has(l.key)) { tilstand.koordSett.add(l.key); tilstand.av.add(l.key); }
      const av = tilstand.av.has(l.key);
      const apen = tilstand.apne.has(l.key), np = (l.profiler || []).length;
      h += '<tr class="em-rad' + (av ? " av" : "") + '" data-key="' + esc(l.key) + '">' +
        '<td><input type="checkbox" class="em-med"' + (av ? "" : " checked") + '></td>' +
        '<td><b>' + esc(t(l.navn)) + '</b>' +
        (np ? ' <button class="em-prof-knapp" data-prof="' + esc(l.key) + '" title="' + esc(t("Vis profilene (dimensjonene) i linja")) + '">' + (apen ? "▾" : "▸") + ' ' + esc(np === 1 ? t("{0} profil", np) : t("{0} profiler", np)) + '</button>' : '') +
        (koord ? ' <span class="em-koord">' + esc(t("koordineringsobjekt – sjekk før det prises")) + '</span>' : '') + '<div class="em-under">' + esc(l.undertekst) + '</div>' +
        '<label class="em-post">' + esc(t("Post")) + ' <input class="em-post-inn" maxlength="30" value="' + esc(tilstand.post[l.key] || "") + '" placeholder="—" title="' + esc(t("Punktet i kontraktens prisliste")) + '"></label></td>' +
        '<td class="em-tall">+' + l.ny + ' / −' + l.slettet + ' / ' + l.endret + '</td>' +
        '<td class="r ' + (l.mengde < 0 ? "neg" : "pos") + '">' + esc(R.mengdeTekst(l).replace(" " + l.enhet, "")) + '</td>' +
        '<td><select class="em-enhet">' + R.EM_ENHETER.map(e => '<option' + (e === l.enhet ? " selected" : "") + '>' + e + '</option>').join("") + '</select></td>' +
        '<td class="r"><input class="em-pris" inputmode="decimal" value="' + (l.pris == null ? "" : esc(String(l.pris).replace(".", ","))) + '" placeholder="' + esc(t("mangler pris")) + '"></td>' +
        '<td class="r em-sum">' + esc(kr(l.sum)) + '</td></tr>';
      if (apen) h += profilRader(l, av);
    }
    const fl = folgeLinjer(L), fs = R.folgeSum(L.filter(l => !tilstand.av.has(l.key)), fl);
    h += '<tr class="em-sumrad"><td></td><td colspan="5">' + esc(t("Mengder (eks. mva)")) +
      (sum.manglerPris ? ' · <span class="em-mangler">' + esc(t("{0} linjer mangler pris", sum.manglerPris)) + '</span>' : "") + '</td><td class="r">' + esc(kr(sum.sum)) + '</td></tr></table>';
    h += folgeHtml(L) +
      '<div class="em-totalt"><span>' + esc(t("Prisanslag (eks. mva)")) + (fs.manglerPris ? ' · <span class="em-mangler">' + esc(t("{0} følgekostnader mangler pris", fs.manglerPris)) + '</span>' : '') +
      '</span><b>' + esc(kr(sum.sum + fs.sum)) + '</b></div>';
    h += '<p class="em-hjelp">' + esc(tilstand.prisStatus === "ok" ? t("Prisene er hentet fra Priskalkulasjon for prosjektet. Skriv inn pris der den mangler.")
      : tilstand.prisStatus === "av" ? t("Logg inn for å hente priser fra Priskalkulasjon.") : t("Ingen prisliste i Priskalkulasjon for prosjektet ennå — skriv inn prisene her.")) + '</p>';
  }
  h += paringHtml();
  h += sek(3, "Tittel, bilder og frist") +
    '<input id="emTittel" class="em-felt" maxlength="120" placeholder="' + esc(t("Tittel, f.eks. «Rev. B: nye søyler akse C»")) + '" value="' + esc(tilstand.tittel) + '">' +
    '<input id="emNr" class="em-felt" maxlength="30" placeholder="' + esc(t("EM-nummer (fra Storm Prosjektoversikt), f.eks. EM-14")) + '" value="' + esc(tilstand.emNr) + '">' +
    '<p class="em-hjelp">' + ikon("kamera") + ' ' + esc(t("Bildene tas automatisk når du lager utkastet: ett før- og ett etter-bilde per endring, der bare elementene i endringen vises. De står på egne sider bakerst i PDF-en.")) + '</p>' +
    '<label class="em-valg"><input type="checkbox" id="emEgenRetning"' + (tilstand.egenRetning ? " checked" : "") + '> ' +
      esc(t("Ta bildene fra retningen jeg ser modellen fra nå (ellers skrått ovenfra)")) + '</label>' +
    '<div class="em-frist">' + ikon("advarsel") + '<div>' + esc(t("Oppdaget")) + ' <input type="date" id="emOppdaget" value="' + esc(tilstand.oppdaget) + '"> · ' +
      esc(t("frist")) + ' <b>' + esc(frist.split("-").reverse().join(".")) + '</b> (' + esc(t("{0} dager", tilstand.fristDager)) +
      (tilstand.varsel.mottatt ? " " + esc(t("fra modell mottatt")) : "") + ')' +
      '<br><span class="em-hjelp">' + esc(t("Varsle uten ugrunnet opphold. Storms EM-flyt: frist 3 dager etter at endringen ble kjent.")) + '</span></div></div>';
  h += sjekklisteHtml(L);
  return h;
}

// ---------- 🧾 Følgekostnader og fradrag/vrak (runde 3) ----------
function folgeHtml(L) {
  const v = folgeValg(L), f = tilstand.folge;
  const inn = (type, felt, verdi, ph, bredde) => '<input class="em-f-inn" data-folge="' + type + '" data-felt="' + felt + '" inputmode="decimal" style="width:' + (bredde || 54) + 'px" value="' + esc(verdi || "") + '" placeholder="' + esc(t(ph)) + '">';
  const kryss = (type, med, ok) => '<input type="checkbox" data-folge="' + type + '" data-felt="med"' + (med ? " checked" : "") + (ok === false ? " disabled" : "") + '>';
  const postInn = (type) => '<span class="em-hjelp">' + esc(t("post")) + '</span> ' + '<input class="em-f-inn" data-folge="' + type + '" data-felt="post" maxlength="30" style="width:46px" value="' + esc(f[type].post || "") + '" placeholder="—">';
  let h = '<div class="em-folge"><b>' + esc(t("Følgekostnader")) + '</b>';
  if (v.endret) h += '<label class="em-f-rad">' + kryss("omarbeid", v.omarbeid.med) + ' <span>' + esc(v.endret === 1 ? t("Omarbeid av 1 endret element") : t("Omarbeid av {0} endrede elementer", v.endret)) + '</span> <span class="em-hjelp">stk ×</span> ' +
    inn("omarbeid", "pris", f.omarbeid.pris, "kr/stk", 64) + ' ' + postInn("omarbeid") + '</label>';
  if (v.produsert && v.fjernet) h += '<label class="em-f-rad">' + kryss("vrak", v.vrak.med) + ' <span>' + esc(t("Vrak / håndtering av {0} fjernede elementer", v.fjernet)) + '</span> <span class="em-hjelp">stk ×</span> ' +
    inn("vrak", "pris", f.vrak.pris, "kr/stk", 64) + ' ' + postInn("vrak") + '</label>';
  h += '<label class="em-f-rad">' + kryss("tegninger", f.tegninger.med) + ' <span>' + esc(t("Revisjon av verkstedtegninger")) + '</span> ' + inn("tegninger", "timer", f.tegninger.timer, "timer", 46) +
    ' <span class="em-hjelp">' + esc(t("timer ×")) + '</span> ' + inn("tegninger", "pris", f.tegninger.pris, "kr/time", 64) + ' ' + postInn("tegninger") + '</label>';
  h += '<label class="em-f-rad">' + kryss("paslag", f.paslag.med) + ' <span>' + esc(t("Påslag / administrasjon")) + '</span> ' + inn("paslag", "prosent", f.paslag.prosent, "%", 46) + ' <span class="em-hjelp">%</span> ' + postInn("paslag") + '</label>';
  // Fradrag eller ikke — styres av «Arbeidet er …» i steg 0
  if (v.fjernet) h += '<p class="em-hjelp' + (tilstand.varsel.arbeidet ? "" : " em-mangler") + '">' + esc(
    v.produsert ? t("Arbeidet er {0}: fjernet stål er allerede laget og trekkes ikke fra. Vrak/håndtering kan prises over.", t(tilstand.varsel.arbeidet).toLowerCase())
    : tilstand.varsel.arbeidet ? t("Arbeidet er ikke produsert: fjernet stål trekkes fra (fradrag, minus i mengdene).")
    : t("Velg «Arbeidet som endres er» i steg 0 — det avgjør om fjernet stål er fradrag eller ikke.")) + '</p>';
  return h + '</div>';
}

// ---------- 📜 Steg 0: kontrakt og varsel (prøve A) ----------
function steg0Html(s) {
  const k = tilstand.kontrakt, v = tilstand.varsel;
  // Revisjonene forhåndsutfylles fra filnavnene i sammenligningen — én gang, kan rettes
  if (s) {
    const forslag = kortNavn(s.fra) + ">" + kortNavn(s.til);
    if (tilstand.revForslag !== forslag) { tilstand.revForslag = forslag; v.revFor = v.revFor || kortNavn(s.fra); v.revEtter = v.revEtter || kortNavn(s.til); }
  }
  const info = S.prosjektInfo ? S.prosjektInfo() : {};
  const felt = (id, navn, inn, kl) => '<label class="em-k-felt' + (kl ? " " + kl : "") + '"><span>' + esc(t(navn)) + '</span>' + inn + '</label>';
  const tx = (id, verdi, ph, ekstra) => '<input id="' + id + '" class="em-felt" maxlength="160" value="' + esc(verdi) + '"' + (ph ? ' placeholder="' + esc(t(ph)) + '"' : '') + (ekstra || "") + '>';
  const sel = (id, liste, verdi, tom) => '<select id="' + id + '" class="em-felt"><option value="">' + esc(t(tom)) + '</option>' +
    liste.map(x => '<option value="' + esc(x) + '"' + (x === verdi ? " selected" : "") + '>' + esc(t(x)) + '</option>').join("") + '</select>';
  const hj = (k.hjemler[v.type] || []);
  return '<div class="em-sek"><span class="em-n">0</span>' + esc(t("Kontrakt og varsel")) +
      ' <span class="em-husk">' + esc(info && info.nummer ? t("huskes for prosjekt {0}", info.nummer) : t("huskes for prosjektet")) + '</span></div>' +
    '<div class="em-k-grid">' +
      felt("emKontrakt", "Kontrakt", tx("emKontrakt", k.kontrakt, "f.eks. Totalentreprise 2025-14"), k.kontrakt ? "" : "tom") +
      felt("emStandard", "Standard", sel("emStandard", K.STANDARDER, k.standard, "velg …"), k.standard ? "" : "tom") +
      felt("emBilag", "Avviksbilag", tx("emBilag", k.avviksbilag, "f.eks. Bilag 3 – endringer")) +
      felt("emMottaker", "Mottaker (byggherrens representant)", tx("emMottaker", k.mottaker, "Navn, firma"), k.mottaker ? "" : "tom") +
      felt("emType", "Type varsel", sel("emType", K.VARSELTYPER, v.type, "velg …"), v.type ? "" : "tom") +
      felt("emHjemmel", "Hjemmel (punkt i kontrakten)", tx("emHjemmel", v.hjemmel, "skriv punktet fra kontrakten", ' list="emHjemler"') +
        '<datalist id="emHjemler">' + hj.map(x => '<option value="' + esc(x) + '">').join("") + '</datalist>', v.hjemmel ? "" : "tom") +
    '</div><div class="em-k-grid tre">' +
      felt("emRevFor", "Revisjon før", tx("emRevFor", v.revFor, "f.eks. R06")) +
      felt("emRevEtter", "Revisjon etter", tx("emRevEtter", v.revEtter, "f.eks. R07")) +
      felt("emMottatt", "Modell mottatt (fristen starter)", '<input type="date" id="emMottatt" class="em-felt" value="' + esc(v.mottatt) + '">') +
    '</div><div class="em-k-grid">' +
      felt("emArbeidet", "Arbeidet som endres er", sel("emArbeidet", K.ARBEIDET, v.arbeidet, "velg …")) +
    '</div>' +
    '<p class="em-hjelp">' + esc(t("Hjemmelen skriver du selv fra kontrakten. Verktøyet foreslår aldri punktnummer eller frister fra NS-standardene.")) +
      (tilstand.kontraktStatus === "av" ? " " + esc(t("Logg inn for å huske kontrakten for prosjektet.")) : "") + '</p>';
}

function endredeIValgte(L) {
  return (L || []).filter(l => !tilstand.av.has(l.key)).reduce((s, l) => s + (l.endret || 0), 0);
}
export function sjekkPunkter(L) {
  const LL = L || linjer(), v = folgeValg(LL);
  const med = LL.filter(l => !tilstand.av.has(l.key));
  return K.sjekkliste(tilstand.kontrakt, tilstand.varsel, { emNr: tilstand.emNr, endret: endredeIValgte(LL),
    omarbeidMed: v.omarbeid.med, omarbeidPris: Number(String(tilstand.folge.omarbeid.pris).replace(",", ".")) > 0,
    postMangler: med.filter(l => !String(tilstand.post[l.key] || "").trim()).length, linjer: med.length,
    usikker: tilstand.kilde === "sammenligning" && !!(sammenligningForEm() || {}).usikker });
}
function sjekklisteHtml(L) {
  const p = sjekkPunkter(L), okN = p.filter(x => x.niva === "ok").length, rode = K.rodePunkter(p);
  const merke = { ok: "✓", gul: "!", rod: "✕" };
  return '<div class="em-sjekk"><b>' + esc(t("Klar til sending? {0} av {1}", okN, p.length)) + '</b>' +
    p.map(x => '<div class="em-sj ' + x.niva + '" data-sjekk="' + x.id + '"><span>' + merke[x.niva] + '</span> ' + esc(t(x.tekst)) + '</div>').join("") +
    (rode.length ? '<p class="em-hjelp em-mangler">' + esc(t("{0} — utkastet lages, men merkes «ikke sendeklar», og det kan ikke signeres før det er fylt inn.", rode.map(x => t(x.tekst).split(" — ")[0]).join(", "))) + '</p>' : '') +
    '</div>';
}
// 📏 Underlinjene: én per profil. I kg skrives kg/m inn (grått = anslag fra
// modellen); linja blir summen av lengde × kg/m — som Revits stålskjema.
function profilRader(l, av) {
  const kg = l.enhet === "kg";
  let h = "";
  for (const p of l.profiler) {
    const fraModell = p.kgPerMKilde === "modell";
    h += '<tr class="em-prof' + (av ? " av" : "") + '" data-key="' + esc(l.key) + '" data-profil="' + esc(p.key) + '" data-profilnavn="' + esc(p.navn) + '">' +
      '<td></td><td class="em-prof-navn">' + esc(p.navn) + '<div class="em-under">' + esc(t("{0} lm", R.tallTekst(p.lm, 2))) + '</div></td>' +
      '<td class="em-tall">+' + p.ny + ' / −' + p.slettet + ' / ' + p.endret + (p.byttetFra ? '<div class="em-under">' + esc(t("{0} byttet til annen profil", p.byttetFra)) + '</div>' : '') + '</td>' +
      '<td class="r ' + (p.mengde < 0 ? "neg" : "pos") + '">' + esc(R.mengdeTekst({ mengde: p.mengde, enhet: l.enhet }).replace(" " + l.enhet, "")) + '</td>' +
      (kg ? '<td colspan="2"><input class="em-kgm' + (fraModell ? " modell" : "") + '" inputmode="decimal" value="' + (p.kgPerM == null ? "" : esc(String(p.kgPerM).replace(".", ","))) + '"' +
          ' title="' + esc(fraModell ? t("Anslag fra modellen (volum × 7 850 / lengde). Skriv inn kg/m fra profiltabellen.") : t("kg per løpemeter")) + '" placeholder="kg/m"> <span class="em-hjelp">kg/m' + (fraModell ? " · " + esc(t("modell")) : "") + '</span></td>'
        : '<td colspan="2" class="em-hjelp">' + esc(l.enhet) + '</td>') +
      '<td class="r em-sum">' + esc(l.pris == null ? "" : kr(Math.round(p.mengde * l.pris))) + '</td></tr>';
  }
  if (!kg) h += '<tr class="em-prof em-prof-hjelp" data-key="' + esc(l.key) + '"><td></td><td colspan="6" class="em-hjelp">' + esc(t("Velg kg som enhet for å prise stål per profil: lengde × kg/m.")) + '</td></tr>';
  return h;
}

// 👁 Bla gjennom «samme element» / «mulig samme element» uten å lukke panelet
function blaListe(liste) {
  const k = tilstand.kilde === "sammenligning" ? sammenligningForEm() : null;
  if (!k) return [];
  return (liste === "forslag" ? k.res.forslag : k.res.uendretNyId) || [];
}
export function blaTil(liste, i) {
  const arr = blaListe(liste);
  if (!arr.length) return;
  tilstand.bla = { liste, i: Math.max(0, Math.min(i, arr.length - 1)) };
  const p = arr[tilstand.bla.i];
  try { if (!visElementUtenPanel(p.til.id)) visPunkt(p.til.c, p.til.d); } catch (_) {}
  tegn();
}

// 🔗 Prøve A (Emil 26.10): to bokser under mengdetabellen
// «Flat Bars:Flattstål 120x8:235953» → «Bjelke Flattstål 120x8»
const kortEl = (e) => { const d = String(e.name || "").split(":"); return (typeNavnKort(e.type) + " " + (d.length > 1 ? d[d.length - 2] : d[0])).trim(); };
const typeNavnKort = (type) => t(R.typeNavn(type));
// Hva er forskjellen på forslaget? «flyttet 25 mm» var senteret — en søyle som
// er forlenget 50 mm i toppen flytter senteret 25 mm (Emil, EM-test 5, 26.10).
// Nå står den korte teksten fra detaljene: «lengde +50 mm i toppen».
export function forslagTekst(f) {
  const el = (x) => ({ c: x.c, d: x.d, v: x.v, navn: x.name, r: x.r, L: x.L });
  let d = null;
  try { d = detaljerFor(Object.assign(el(f.til), { fra: el(f.fra) }), { toM: S.enhetSkala || 1, akser: S.akseLinjer }); } catch (_) { d = null; }
  const p = (d && d.punkter || []).filter(x => x.k !== "liten");
  if (!p.length) return t("flyttet {0} mm", f.avstandMm);
  const kort = p.map(x => {
    if (x.k === "lengde") { const m = /\(([^)]*)\)\s*$/.exec(x.tekst); return "lengde " + (m ? m[1] : ""); }
    return x.tekst.replace(/\s*\([^)]*\)\s*$/, "");
  }).join(", ");
  return kort.charAt(0).toLowerCase() + kort.slice(1);
}

function paringHtml() {
  const k = tilstand.kilde === "sammenligning" ? sammenligningForEm() : null;
  if (!k) return "";
  const samme = k.res.uendretNyId || [], forslag = k.res.forslag || [], dobbelt = k.res.dobbelt || [];
  let h = "";
  // 👁 «Viser nå: … ◀ 3 av 14 ▶» — bla uten at panelet lukkes
  const blaLinje = (liste, arr) => {
    const b = tilstand.bla;
    if (!b || b.liste !== liste || !arr.length) return "";
    const i = Math.min(b.i, arr.length - 1), p = arr[i];
    return '<div class="em-bla"><button data-bla-steg="-1" data-bla-liste="' + liste + '" title="' + esc(t("Forrige")) + '">◀</button>' +
      '<span>' + esc(t("Viser {0} av {1}: {2}", i + 1, arr.length, kortEl(p.til) + (R.akseFor(p.til.c, S.akseLinjer) ? " · " + R.akseFor(p.til.c, S.akseLinjer) : ""))) + '</span>' +
      '<button data-bla-steg="1" data-bla-liste="' + liste + '" title="' + esc(t("Neste")) + '">▶</button></div>';
  };
  if (samme.length) {
    h += '<div class="em-par"><div class="em-par-topp">' + ikon("hake") + ' <b>' + esc(t("Samme element, ny ID")) + '</b> <span class="em-antall-gra">' + samme.length + '</span>' +
      '<span class="em-hjelp"> — ' + esc(t("prises ikke")) + '</span></div>';
    h += blaLinje("samme", samme);
    for (const [i, p] of samme.slice(0, 4).entries()) h += '<div class="em-par-rad' + (tilstand.bla && tilstand.bla.liste === "samme" && tilstand.bla.i === i ? " aktiv" : "") + '"><span class="em-under">' + esc(kortEl(p.til)) + (R.akseFor(p.til.c, S.akseLinjer) ? ' · ' + esc(R.akseFor(p.til.c, S.akseLinjer)) : '') + '</span>' +
      '<span class="em-hjelp">' + esc(p.grunn === "revit" ? t("Revit-nr. {0}", revitNr(p.til.name)) : t("samme sted")) + '</span>' +
      '<button data-bla="samme:' + i + '">' + esc(t("Vis")) + '</button></div>';
    if (samme.length > 4) h += '<div class="em-hjelp">' + esc(t("+ {0} til — alle står i PDF-en og Excel", samme.length - 4)) + '</div>';
    h += '</div>';
  }
  if (forslag.length) {
    h += '<div class="em-par forslag"><div class="em-par-topp">? <b>' + esc(t("Mulig samme element")) + '</b> <span class="em-antall-gra">' + forslag.length + '</span>' +
      '<span class="em-hjelp"> — ' + esc(t("kryss av hvis det er samme stål")) + '</span></div>';
    h += blaLinje("forslag", forslag);
    for (const [i, f] of forslag.entries()) {
      const key = forslagNokkel(f);
      h += '<label class="em-par-rad' + (tilstand.bla && tilstand.bla.liste === "forslag" && tilstand.bla.i === i ? " aktiv" : "") + '"><input type="checkbox" data-forslag="' + esc(key) + '"' + (tilstand.forslagValgt.has(key) ? " checked" : "") + '>' +
        '<span>' + esc(kortEl(f.til)) + (R.akseFor(f.til.c, S.akseLinjer) ? ' · ' + esc(R.akseFor(f.til.c, S.akseLinjer)) : '') + '</span>' +
        '<span class="em-blaa">' + esc(forslagTekst(f)) + '</span>' +
        '<button data-bla="forslag:' + i + '">' + esc(t("Vis")) + '</button></label>';
    }
    h += '</div>';
  }
  if (dobbelt.length) h += '<p class="em-hjelp em-mangler">' + ikon("advarsel") + ' ' + esc(t("{0} nye elementer står oppå et annet likt element — mulig dobbeltelement i modellen. Sjekk før det prises.", dobbelt.length)) + '</p>';
  return h;
}

const kortNavn = (f) => String(f || "").replace(/\.(ifc|glb)$/i, "").slice(0, 28);

// ---------- 🔒 Fanen «Endringsmeldinger» ----------
const dato = (iso) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || "")); return m ? m[3] + "." + m[2] + "." + m[1] : ""; };
const finn = (id) => tilstand.liste.find(e => e.id === id && !e.slettet);
const STATUS_KLASSE = { opprettet: "o", sendt: "s", godkjent: "g", avvist: "a" };

function faneHtml() {
  const n = R.tellStatus(tilstand.liste).alle;
  return '<div class="em-faner">' +
    '<button data-fane="ny" class="' + (tilstand.fane === "ny" ? "valgt" : "") + '">' + esc(t("Ny endringsmelding")) + '</button>' +
    '<button data-fane="liste" class="' + (tilstand.fane === "liste" ? "valgt" : "") + '">' + esc(t("Endringsmeldinger")) +
      (n ? ' <span class="em-antall">' + n + '</span>' : "") + '</button></div>';
}

function kortHtml(e) {
  const ant = e.endringer.reduce((s, x) => s + (x.antall || 0), 0);
  const knapp = (h, tekst, kl) => '<button data-handling="' + h + '"' + (kl ? ' class="' + kl + '"' : "") + '>' + esc(t(tekst)) + '</button>';
  let k = knapp("skjema", "Åpne skjema") + knapp("pdf", "PDF") + knapp("excel", "Excel");
  // 🔒 «Merk som sendt» først når skjemaet er signert (B6)
  if (e.status === "opprettet") k += (e.skjema && e.skjema.laast) ? knapp("sendt", "Merk som sendt")
    : '<button data-handling="sendt" disabled title="' + esc(t("Signer skjemaet først (Åpne skjema → Fullfør). Mangler påkrevde felt, kan det ikke signeres.")) + '">' + esc(t("Merk som sendt")) + '</button>';
  else if (e.status === "sendt") k += knapp("godkjent", "Godkjent", "em-ok") + knapp("avvist", "Avvist", "em-nei");
  else k += knapp("kopier", "Kopier til ny");
  k += '<button data-handling="slett" class="em-slett" title="' + esc(t("Slett")) + '">' + ikon("slett") + '</button>';
  return '<div class="em-kort" data-em="' + esc(e.id) + '">' +
    '<div class="em-kort-topp"><b>' + esc(e.nr || "EM") + '</b><span class="em-kort-tittel">' + esc(e.tittel) + '</span>' +
      '<span class="em-kort-sum">' + esc(e.sum == null ? "—" : R.tallTekst(e.sum) + " kr") + '</span></div>' +
    '<div class="em-kort-meta"><span class="em-st ' + STATUS_KLASSE[e.status] + '">' + esc(t(R.STATUS_NAVN[e.status])) + '</span> · ' +
      esc(t("laget {0} av {1}", dato(e.laget), e.av || t("ukjent"))) + ' · ' + esc(t("frist {0}", dato(e.frist))) + ' · ' +
      esc(t("{0} endringer · {1} elementer", e.endringer.length, ant)) + '</div>' +
    '<div class="em-kort-knapper">' + k + '</div></div>';
}

function listeRader() {
  const vis = R.filtrerEm(tilstand.liste, { filter: tilstand.filter, sok: tilstand.sok });
  if (tilstand.listeStatus === "henter" && !tilstand.liste.length) return '<p class="em-hjelp">' + esc(t("Henter endringsmeldingene fra SharePoint …")) + '</p>';
  if (tilstand.listeStatus === "av") return '<p class="em-hjelp">' + esc(t("Logg inn for å se endringsmeldingene. De ligger bare i SharePoint.")) + '</p>';
  if (tilstand.listeStatus === "feil") return '<p class="em-hjelp em-mangler">' + esc(t("Klarte ikke å hente endringsmeldingene fra SharePoint. Prøv igjen om litt.")) + '</p>';
  if (!vis.length) return tilstand.liste.some(e => !e.slettet)
    ? '<p class="em-hjelp">' + esc(t("Ingen endringsmeldinger passer søket.")) + '</p>'
    : tomPanelHtml("rediger", t("Ingen endringsmeldinger ennå"), t("Lag den første i fanen «Ny endringsmelding»."));
  return vis.map(kortHtml).join("");
}

function listeHtml() {
  const n = R.tellStatus(tilstand.liste);
  const chip = (f, tekst) => '<button class="em-chip' + (tilstand.filter === f ? " valgt" : "") + '" data-filter="' + f + '">' + esc(t(tekst)) + ' ' + n[f] + '</button>';
  return '<div class="em-intern">' + ikon("laas") + ' ' + esc(t("Internt. Lagres i SharePoint (Endringsmeldinger) og sendes aldri ut til byggeplassen.")) + '</div>' +
    '<input id="emSok" class="em-felt" placeholder="' + esc(t("Søk i nr. eller tittel …")) + '" value="' + esc(tilstand.sok) + '">' +
    '<div class="em-chips">' + chip("alle", "Alle") + chip("opprettet", "Opprettet") + chip("sendt", "Sendt") + chip("fullfort", "Fullført") + '</div>' +
    '<div id="emListe">' + listeRader() + '</div>';
}

function koblListe(body) {
  body.querySelectorAll("[data-filter]").forEach(b => b.onclick = () => { tilstand.filter = b.dataset.filter; tegn(); });
  const sok = $("emSok");
  if (sok) sok.oninput = () => { tilstand.sok = sok.value; const l = $("emListe"); if (l) { l.innerHTML = listeRader(); koblKort(l); } };
  koblKort(body);
}
function koblKort(rot) {
  rot.querySelectorAll(".em-kort [data-handling]").forEach(b => {
    b.onclick = () => {
      const id = b.closest(".em-kort").dataset.em, h = b.dataset.handling;
      if (h === "skjema") apneEmSkjema(id);
      else if (h === "pdf") lastNedEmPdf(id).catch(err => varsel(t("Klarte ikke å lage PDF-en: {0}", err.message)));
      else if (h === "excel") lastNedEmExcel(id).catch(err => varsel(err.message));
      else if (h === "sendt" || h === "godkjent" || h === "avvist") settStatus(id, h);
      else if (h === "kopier") kopierTilNy(id);
      else if (h === "slett") slett(id);
    };
  });
}

export async function lastListe() {
  tilstand.listeStatus = "henter"; tegn();
  const r = await lesEm();
  tilstand.listeStatus = r.status;
  if (r.status === "ok" || r.status === "tom") tilstand.liste = r.liste;
  tegn();
  return tilstand.liste;
}

export function tegn() {
  const body = $("emBody"); if (!body) return;
  const panel = $("emPanel");
  if (panel) panel.classList.toggle("em-fane-liste", tilstand.fane === "liste");
  body.innerHTML = faneHtml() + (tilstand.fane === "liste" ? listeHtml() : html());
  body.querySelectorAll("[data-fane]").forEach(b => b.onclick = () => {
    tilstand.fane = b.dataset.fane; tegn();
    if (tilstand.fane === "liste" && tilstand.listeStatus !== "henter") lastListe();
  });
  const sum = $("emSumApne");
  if (sum) sum.textContent = t("Sum åpne (opprettet + sendt): {0} kr eks. mva", R.tallTekst(R.sumApne(tilstand.liste)));
  if (tilstand.fane === "liste") { koblListe(body); return; }

  // Tallfeltene markeres ved trykk, så det du skriver erstatter det som står (Emil 27.10)
  body.onfocusin = (e) => { const x = e.target;
    if (x && x.matches && x.matches(".em-pris, .em-kgm, .em-f-inn, .em-post-inn")) {
      try { x.select(); } catch (_) {}
      x.addEventListener("mouseup", (m) => m.preventDefault(), { once: true });
    } };
  body.querySelectorAll("[data-kilde]").forEach(b => b.onclick = () => { tilstand.kilde = b.dataset.kilde; tegn(); });
  body.querySelectorAll(".em-rad").forEach(rad => {
    const key = rad.dataset.key;
    rad.querySelector(".em-med").onchange = (e) => { if (e.target.checked) tilstand.av.delete(key); else tilstand.av.add(key); tegn(); };
    rad.querySelector(".em-enhet").onchange = (e) => { tilstand.enheter[key] = e.target.value; delete tilstand.egnePriser[key]; tegn(); };
    rad.querySelector(".em-pris").onchange = (e) => {
      const v = String(e.target.value).replace(/\s/g, "").replace(",", ".");
      if (v === "") delete tilstand.egnePriser[key]; else if (isFinite(Number(v))) tilstand.egnePriser[key] = Number(v);
      tegn();
    };
    // Trykk på typen → vis elementene ett for ett (hvert trykk = neste), panelet blir stående
    rad.querySelector("td:nth-child(2)").onclick = () => {
      const l = linjer().find(x => x.key === key);
      if (!l || !l.ider.length) return;
      const i = ((tilstand.typeBla[key] == null ? -1 : tilstand.typeBla[key]) + 1) % l.ider.length;
      tilstand.typeBla[key] = i;
      try { visElementUtenPanel(l.ider[i]); } catch (_) {}
    };
  });
  // 🧾 post per linje og følgekostnadene
  body.querySelectorAll(".em-rad").forEach(rad => { const p = rad.querySelector(".em-post-inn"); if (p) {
    p.onclick = (ev) => ev.stopPropagation();
    p.oninput = () => { tilstand.post[rad.dataset.key] = p.value; oppdaterSjekk(); }; } });
  body.querySelectorAll("[data-folge]").forEach(inp => {
    const sett = () => { const f = tilstand.folge[inp.dataset.folge]; if (!f) return;
      f[inp.dataset.felt] = inp.type === "checkbox" ? inp.checked : inp.value; };
    if (inp.type === "checkbox") inp.onchange = () => { sett(); tegn(); };
    else { inp.oninput = () => { sett(); oppdaterSjekk(); }; inp.onchange = () => { sett(); tegn(); }; }
  });
  body.querySelectorAll("[data-prof]").forEach(b => b.onclick = (ev) => {
    ev.stopPropagation();
    const k = b.dataset.prof;
    if (tilstand.apne.has(k)) tilstand.apne.delete(k); else tilstand.apne.add(k);
    tegn();
  });
  // Trykk på profilnavnet → elementene i profilen ett for ett
  body.querySelectorAll(".em-prof[data-profil] .em-prof-navn").forEach(td => td.onclick = () => {
    const rad = td.closest(".em-prof"), l = linjer().find(x => x.key === rad.dataset.key);
    const p = l && l.profiler.find(x => x.key === rad.dataset.profil);
    if (!p || !p.ider.length) return;
    const i = ((tilstand.typeBla[p.key] == null ? -1 : tilstand.typeBla[p.key]) + 1) % p.ider.length;
    tilstand.typeBla[p.key] = i;
    try { visElementUtenPanel(p.ider[i]); } catch (_) {}
  });
  body.querySelectorAll(".em-prof .em-kgm").forEach(inp => inp.onchange = () => {
    const rad = inp.closest(".em-prof"), key = rad.dataset.profil, navn = rad.dataset.profilnavn;
    const v = String(inp.value).replace(/\s/g, "").replace(",", ".");
    if (v === "") { delete tilstand.kgPerM[key]; huskKg(navn, null); }
    else if (isFinite(Number(v)) && Number(v) > 0) { tilstand.kgPerM[key] = Number(v); huskKg(navn, Number(v)); }
    tegn();
  });
  // 📜 steg 0 — tekstfeltene tegner ikke panelet på nytt mens man skriver (fokus),
  // bare sjekklisten; valgene og datoen tegner på nytt
  const kv = (id, felt, hvor) => { const el = $(id); if (!el) return;
    const sett = () => { tilstand[hvor][felt] = el.value; oppdaterSjekk(); };
    if (el.tagName === "SELECT" || el.type === "date") el.onchange = () => { sett(); tegn(); };
    else { el.oninput = sett; el.onchange = () => { sett(); tegn(); }; } };
  kv("emKontrakt", "kontrakt", "kontrakt"); kv("emStandard", "standard", "kontrakt"); kv("emBilag", "avviksbilag", "kontrakt");
  kv("emMottaker", "mottaker", "kontrakt"); kv("emType", "type", "varsel"); kv("emHjemmel", "hjemmel", "varsel");
  kv("emRevFor", "revFor", "varsel"); kv("emRevEtter", "revEtter", "varsel"); kv("emMottatt", "mottatt", "varsel"); kv("emArbeidet", "arbeidet", "varsel");
  const tt = $("emTittel"); if (tt) tt.oninput = () => { tilstand.tittel = tt.value; };
  const nr = $("emNr"); if (nr) nr.oninput = () => { tilstand.emNr = nr.value; oppdaterSjekk(); };
  const od = $("emOppdaget"); if (od) od.onchange = () => { tilstand.oppdaget = od.value || iDagISO(); tegn(); };
  const er = $("emEgenRetning"); if (er) er.onchange = () => { tilstand.egenRetning = er.checked; };
  body.querySelectorAll("[data-forslag]").forEach(cb => cb.onchange = () => {
    if (cb.checked) tilstand.forslagValgt.add(cb.dataset.forslag); else tilstand.forslagValgt.delete(cb.dataset.forslag);
    tegn();
  });
  body.querySelectorAll(".em-par [data-bla]").forEach(b => b.onclick = (ev) => {
    ev.preventDefault();
    const [liste, i] = b.dataset.bla.split(":");
    blaTil(liste, Number(i));
  });
  body.querySelectorAll("[data-bla-steg]").forEach(b => b.onclick = (ev) => {
    ev.preventDefault();
    const liste = b.dataset.blaListe, n = blaListe(liste).length;
    if (!n) return;
    const i = tilstand.bla && tilstand.bla.liste === liste ? tilstand.bla.i : -1;
    blaTil(liste, (i + Number(b.dataset.blaSteg) + n) % n);
  });
  const harLinjer = linjer().some(l => !tilstand.av.has(l.key));
  if ($("emLag")) $("emLag").disabled = !harLinjer;
  if ($("emExcel")) $("emExcel").disabled = !harLinjer;
}

// Sjekklisten oppdateres uten å tegne panelet på nytt (ellers mister feltet fokus)
function oppdaterSjekk() {
  const gammel = document.querySelector("#emBody .em-sjekk");
  if (!gammel) return;
  const ny = document.createElement("div"); ny.innerHTML = sjekklisteHtml(linjer());
  gammel.replaceWith(ny.firstChild);
}

export async function hentKontrakt() {
  try {
    const r = await K.lesKontrakt();
    tilstand.kontraktStatus = r.status;
    if (r.status === "ok" || r.status === "tom") {
      // det som alt er skrevet i panelet vinner over det lagrede
      const k = tilstand.kontrakt, lagret = r.kontrakt;
      tilstand.kontrakt = K.vaskKontrakt({ kontrakt: k.kontrakt || lagret.kontrakt, standard: k.standard || lagret.standard,
        avviksbilag: k.avviksbilag || lagret.avviksbilag, mottaker: k.mottaker || lagret.mottaker, hjemler: lagret.hjemler });
    }
  } catch (_) { tilstand.kontraktStatus = "feil"; }
  return tilstand.kontrakt;
}

// ---------- Excel ----------
export async function lastNedExcel() {
  const k = kildeData() || {};
  const rader = R.excelRader(valgte(), { fra: kortNavn(k.fra), til: kortNavn(k.til) });
  const navn = ((S.prosjektInfo && S.prosjektInfo().nummer) ? S.prosjektInfo().nummer + " " : "") +
    t("Endringsmelding mengder") + " " + iDagISO() + ".xlsx";
  await lastNedXlsxFlere(navn, [{ navn: t("Endringsmelding"), rader }]);
}
export async function lastNedOversikt() {
  const navn = ((S.prosjektInfo && S.prosjektInfo().nummer) ? S.prosjektInfo().nummer + " " : "") +
    t("Endringsmeldinger") + " " + iDagISO() + ".xlsx";
  await lastNedXlsxFlere(navn, [{ navn: t("Endringsmeldinger"), rader: R.oversiktRader(tilstand.liste) }]);
}

// ---------- Lagring ----------
const naa = () => new Date().toISOString();
const hendelse = (hva) => ({ tid: naa(), av: innloggetNavn() || "", hva });

// 🤝 Samtidig redigering (30.11, tillegg): start = EM-en slik den lå i lista
// før denne endringen (eller da skjemaet ble åpnet). Etter flettingen regnes
// summen på nytt fra ordrelinjene. Konflikter → konfliktvinduet med en gang.
const regnSum = (e) => { const s = skjemaSum(e && e.skjema); return s ? Object.assign({}, e, { sum: s.sum, manglerPris: s.manglerPris }) : e; };
const EM_OPPSETT = Object.assign({}, REGLER.em, { delvis: true, etter: regnSum });
async function lagre(em, feilTekst, start) {
  const st = start !== undefined ? start : (tilstand.liste.find(e => e.id === em.id) || null);
  const r = await lagreEm(em, st, regnSum);
  if (!r.ok) {
    varsel(feilTekst || (r.grunn === "av" ? t("Logg inn for å lagre endringsmeldingen.") : t("Klarte ikke å lagre endringsmeldingen i SharePoint. Prøv igjen.")));
    return null;
  }
  tilstand.liste = r.liste; tilstand.listeStatus = "ok";
  tegn();
  if ((r.beholdt || []).includes(em.id)) {
    varsel(t("Endringsmeldingen ble signert av {0} i mellomtiden. Den signerte står – endringene dine er ikke lagret.", r.hvem || t("en annen")));
    return null;
  }
  if (r.konflikter.length) await KF.behandle("em", em.id, r.konflikter, { interaktiv: true, hvem: r.hvem, naar: r.naar,
    dokument: (r.post.nr || "EM") + " " + (r.post.tittel || ""), navn: emFeltNavn });
  return r.post;
}
const EM_FELT = { tittel: "Tittel", status: "Status", frist: "Frist", oppdaget: "Oppdaget", skjema: "Skjema", endringer: "Endringene", varsel: "Varsel", kontrakt: "Kontrakt" };
function emFeltNavn(k) {
  const d = String(k.felt).split(".");
  if (d[0] === "skjema" && d[1] === "svar") return t("Skjema") + " – " + (d[2] === "okonomi" ? t("ordrelinjer") : d.slice(2).join(" – "));
  return t(EM_FELT[d[0]] || d[0]) + (d.length > 1 ? " – " + d.slice(1).join(" – ") : "");
}
// Valgene fra konfliktvinduet / «Konflikter å avgjøre»: settes på EM-en og lagres
KF.registrer("em", async (ks, valg) => {
  let em = tilstand.liste.find(e => e.id === ks[0].id);
  if (!em) throw new Error(t("Fant ikke endringsmeldingen."));
  const start = em;
  ks.forEach((k, i) => { em = brukValg(em, k, valg[i], EM_OPPSETT); });
  await lagre(em, null, start);
});

export async function settStatus(id, ny) {
  const em = finn(id); if (!em || em.status === ny) return null;
  if (ny === "sendt" && !(em.skjema && em.skjema.laast)) { varsel(t("Signer skjemaet først (Åpne skjema → Fullfør). Mangler påkrevde felt, kan det ikke signeres.")); return null; }
  const forrige = em.status;
  const lagret = await lagre(Object.assign({}, em, { status: ny,
    historikk: em.historikk.concat(hendelse(t("Status: {0}", t(R.STATUS_NAVN[ny])))) }));
  if (lagret && S.pushAngre) S.pushAngre({ tekst: t("Status på {0}", em.nr || em.tittel),
    angre: () => { const x = finn(id); if (x) lagre(Object.assign({}, x, { status: forrige, historikk: x.historikk.concat(hendelse(t("Status tilbake: {0}", t(R.STATUS_NAVN[forrige])))) })); },
    gjenopprett: () => { const x = finn(id); if (x) lagre(Object.assign({}, x, { status: ny })); } });
  return lagret;
}

export async function slett(id) {
  const em = finn(id); if (!em) return null;
  if (!await bekreft(t("Slette {0} «{1}»? Du kan angre med Ctrl+Z.", em.nr || "EM", em.tittel))) return null;
  const r = await slettEm(em);
  if (!r.ok) { varsel(t("Klarte ikke å slette i SharePoint. Prøv igjen.")); return null; }
  tilstand.liste = r.liste; tegn();
  if (S.pushAngre) S.pushAngre({ tekst: t("Slett {0}", em.nr || em.tittel),
    angre: () => lagre(Object.assign({}, em, { slettet: false })),
    gjenopprett: () => { const x = finn(id); if (x) slettEm(x).then(rr => { if (rr.ok) { tilstand.liste = rr.liste; tegn(); } }); } });
  return true;
}

function kopierTilNy(id) {
  const em = finn(id); if (!em) return;
  tilstand.tittel = em.tittel; tilstand.emNr = "";
  tilstand.fane = "ny"; tegn();
  varsel(t("Tittelen er kopiert. Velg kilde og linjer for den nye endringsmeldingen."));
}

// ---------- Skjemaet og PDF-en ----------
// malId: malen et lagret skjema ble laget fra (gamle EM-er er v1). Uten: v2,
// og v1 hvis v2 ikke er lastet opp ennå.
async function emMal(malId) {
  const maler = await hentMaler();
  const l = (maler && maler.maler) || [];
  const finnM = (id) => l.find(m => m.id === id);
  let mal = malId ? finnM(malId) : null;
  if (!mal && !malId) {
    mal = finnM(EM_MAL_ID);
    if (!mal && finnM(EM_MAL_V1)) { mal = finnM(EM_MAL_V1); varsel(t("Skjemaet med «Kontrakt og varsel» (endringsmelding-v2.json) er ikke lastet opp i SharePoint ennå. Bruker v1 — mottaker og hjemmel står da bare i begrunnelsen.")); }
  }
  if (!mal && malId) mal = finnM(EM_MAL_ID) || finnM(EM_MAL_V1);
  if (!mal) varsel(maler && maler.feil === "IKKE_INNLOGGET" ? t("Logg inn for å hente EM-skjemaet fra SharePoint.")
    : t("Fant ikke EM-skjemaet (Sjekklister/endringsmelding-v2.json) i SharePoint."));
  return mal || null;
}
const referanse = (em) => (em.nr ? em.nr + " · " : "") + em.tittel;

// Bildene hentes FØR PDF-en tegnes (tegningen er synkron)
export function ekstraSider(id) {
  return async () => {
    const em = finn(id);
    if (!em || !em.endringer.length) return null;
    const bilder = [];
    for (const e of em.endringer) bilder.push({ for: await hentBilde(e.bilder.for), etter: await hentBilde(e.bilder.etter) });
    return (d, ctx) => tegnEmSider(d, em, bilder, { logo: ctx.logo, avsender: ctx.m && ctx.m.avsender ? ctx.m.avsender.navn : "" });
  };
}

// Summen på kortet følger 2.4 i skjemaet (sum eks. mva, salgspris). Før sto
// prisanslaget fra panelet der for alltid — 442 076 kr på kortet mot 8,2 mill.
// i skjemaet (stresstest 3, 27.10).
export function skjemaSum(skjema) {
  const rader = skjema && skjema.svar && Array.isArray(skjema.svar.okonomi) ? skjema.svar.okonomi : null;
  if (!rader) return null;
  const s = ordreSum(rader);
  return { sum: Math.round(s.eksMva), manglerPris: rader.filter(r => r && String(r.enhet).trim() !== "%" && !(Number(r.enhetspris) > 0)).length };
}
async function lagreSkjemaEm(id, nytt, startSkjema) {
  let em = finn(id);
  // Slettet mens skjemaet sto åpent? Da hentes den fram igjen i stedet for at
  // signeringen forsvinner uten et ord.
  if (!em) {
    const gravlagt = tilstand.liste.find(e => e.id === id && e.slettet);
    if (!gravlagt) { varsel(t("Fant ikke endringsmeldingen. Skjemaet ble ikke lagret.")); return; }
    em = Object.assign({}, gravlagt, { slettet: false });
    varsel(t("Endringsmeldingen var slettet. Den er hentet fram igjen og lagret med skjemaet."));
  }
  const rent = vaskSkjema(nytt);
  const signert = rent && rent.laast && !(em.skjema && em.skjema.laast);
  const sum = skjemaSum(rent);
  // Grunnlinjen er EM-en slik den var da skjemaet ble ÅPNET (andre kan ha
  // lagret i mellomtiden – det de endret i andre felt, beholdes)
  await lagre(Object.assign({}, em, { skjema: rent }, sum ? { sum: sum.sum, manglerPris: sum.manglerPris } : {}, {
    historikk: signert ? em.historikk.concat(hendelse(t("Signert av {0}", rent.signertAv || ""))) : em.historikk }), null,
    startSkjema && startSkjema.id === em.id ? startSkjema : undefined);
}

export async function apneEmSkjema(id, malInn) {
  const em = finn(id); if (!em) return;
  const mal = malInn || await emMal(em.skjema && em.skjema.malId); if (!mal) return;
  const skjema = vaskSkjema(em.skjema) || nyttSkjema(mal);
  const startEm = JSON.parse(JSON.stringify(em));   // 🤝 grunnlinjen for flettingen
  // Skjemaet åpnes i samme vindu som på markeringene, men «markeringen» her
  // er bare en bærer for tittel, forfatter og frist — den lagres aldri.
  const c = { id: em.id, text: referanse(em), author: em.av, date: dato(em.laget), owner: "", due: em.frist,
    bilder: [], bilderEtter: [], lyd: [], tegninger: [], svar: [] };
  await apneSkjema(c, mal, Object.assign({}, skjema, { svar: Object.assign({}, skjema.svar) }),
    (_c, nytt) => lagreSkjemaEm(id, nytt, startEm),
    { referanse: referanse(em), utenMarkering: true, ekstraSider: ekstraSider(id),
      kontekst: (k) => Object.assign(k, { lenke: "", emId: em.nr || "" }) });
}

async function hentValgtLogo() {
  try {
    const { valgtLogoFil } = await import("./excel-logo.js");
    const fil = valgtLogoFil(); if (!fil) return null;
    const { hentLogoer, hentLogo } = await import("./tegninger.js");
    const l = ((await hentLogoer()) || []).find(x => x.fil === fil);
    return l ? await hentLogo(l.itemId) : null;
  } catch (_) { return null; }
}

// 📊 Mengdelista til en lagret EM — vedlegget skjemaet nevner (Emil 26.10)
export async function lastNedEmExcel(id) {
  const em = finn(id); if (!em) return null;
  const { emExcelArk } = await import("./em-detalj.js");
  const { ordreUtad } = await import("./skjema-pdf.js");
  const ordre = em.skjema && em.skjema.svar ? ordreUtad(em.skjema.svar.okonomi) : null;
  const navn = ((S.prosjektInfo && S.prosjektInfo().nummer) ? S.prosjektInfo().nummer + " " : "") +
    (em.nr ? em.nr + " " : "") + t("Mengdeliste") + " " + iDagISO() + ".xlsx";
  await lastNedXlsxFlere(navn.replace(/[\\/:*?"<>|]/g, "-"), emExcelArk(em, ordre));
  return navn;
}

export async function lastNedEmPdf(id) {
  const em = finn(id); if (!em) return null;
  const mal = await emMal(em.skjema && em.skjema.malId); if (!mal) return null;
  const skjema = vaskSkjema(em.skjema) || nyttSkjema(mal);
  const mod = await import("./skjema-pdf.js");
  return mod.lastNedSkjema({ mal, skjema, prosjekt: (S.prosjektInfo && S.prosjektInfo().nummer) || "",
    referanse: referanse(em), iDag: iDagISO(), hentLogo: hentValgtLogo, ekstraSider: ekstraSider(id) });
}

// ---------- Lag EM-utkast ----------
const kompakteAkser = (a) => a ? { tol: a.tol, x: (a.x || []).slice(0, 80).map(l => ({ c: l.c, navn: l.navn })), z: (a.z || []).slice(0, 80).map(l => ({ c: l.c, navn: l.navn })) } : null;

export async function lagUtkast() {
  const L = valgte();
  if (!L.length) { varsel(t("Kryss av minst én linje først.")); return null; }
  if (!spPaalogget()) { varsel(t("Logg inn for å lagre endringsmeldingen. Den lagres bare internt i SharePoint, aldri på byggeplassen.")); return null; }
  const mal = await emMal(); if (!mal) return null;
  const k = kildeData() || { res: { ny: [], slettet: [], endret: [] } };
  const utvalg = !!k.utvalg;
  // Aksenavnene («mot akse D») — lages stille hvis aksene ikke er slått på
  if (!S.akseLinjer && S.sikreAkseLinjer) { try { await S.sikreAkseLinjer(); } catch (_) {} }
  const endringer = R.endringerFra(k.res, L, { toM: S.enhetSkala || 1, akser: S.akseLinjer, utvalg });
  const id = "em" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const iDag = iDagISO(), frist = R.emFrist(tilstand.varsel.mottatt || tilstand.oppdaget || iDag, tilstand.fristDager);
  const v2 = mal.id === EM_MAL_ID, kon = tilstand.kontrakt, vs = K.vaskVarsel(tilstand.varsel);
  const tittel = String(tilstand.tittel || "").trim() || t("Endringsmelding fra modellen");
  const oppdagetTekst = String(tilstand.oppdaget || iDag).split("-").reverse().join(".");

  // Bildene: ett før/etter-par per endring, bare de elementene synlige
  let bildeFeil = 0;
  loadingEl.classList.add("open");
  try {
    for (let i = 0; i < endringer.length; i++) {
      loadingText.textContent = t("Tar bilder av endring {0} av {1} …", i + 1, endringer.length);
      let b = { for: null, etter: null };
      try { b = await taEndringsbilder(endringer[i], { egenRetning: tilstand.egenRetning, utvalg }); } catch (err) { console.warn("EM-bildet feilet:", err); }
      for (const hva of ["for", "etter"]) {
        if (!b[hva]) continue;
        const navn = R.bildeFil(id, i, hva);
        const r = await lastOppBilde(navn, b[hva]);
        if (r.ok) { endringer[i].bilder[hva] = navn; huskBilde(navn, b[hva]); } else bildeFeil++;
      }
    }
  } finally { loadingEl.classList.remove("open"); }

  const skjema = nyttSkjema(mal);
  skjema.svar = {
    oversendtDato: iDag,
    varselnummer: (String(tilstand.emNr || "").trim() ? String(tilstand.emNr).trim() + " – " : "") + tittel,
    begrunnelse: R.faktablokk(L, { fra: vs.revFor || kortNavn(k.fra), til: vs.revEtter || kortNavn(k.til), metode: k.metode,
      utvalg: k.utvalg, modell: kortNavn(k.modell), oppdaget: oppdagetTekst, nyId: (k.res.uendretNyId || []).length,
      // v2: hjemmelen har sitt eget felt (1.7). v1: står i begrunnelsen hvis den er skrevet
      hjemmel: v2 ? null : (vs.hjemmel || ""), utenFradrag: erProdusert() && L.some(l => l.slettet), arbeidet: vs.arbeidet }),
    okonomi: R.ordrelinjer(L, { post: tilstand.post }).concat(folgeLinjer(L)),
    ...(v2 ? {
      mottaker: kon.mottaker, kontrakt: K.kontraktTekst(kon), typeVarsel: vs.type, hjemmel: vs.hjemmel,
      revisjon: K.revisjonTekst(vs), modellMottatt: vs.mottatt, arbeidet: vs.arbeidet,
      // Mengdene er anslag fra modellen — kravet er foreløpig til det er spesifisert
      okonomiKartlagt: K.FORELOPIG
    } : {}),
    annet: [t("Vedlegg:"), "• " + t("Før- og etter-bilder fra 3D-modellen og mål for hvert endret element (bakerst i dokumentet)"), "• " + t("Mengdeliste (Excel) fra Storm IFC-Viewer, sendes som egen fil sammen med dette dokumentet")].join("\n")
  };
  const sum0 = R.sumAnslag(L), fs = R.folgeSum(L, folgeLinjer(L));
  const sum = { sum: sum0.sum + fs.sum, manglerPris: sum0.manglerPris + fs.manglerPris };
  const em = R.vaskEm({
    id, nr: String(tilstand.emNr || "").trim(), tittel, status: "opprettet", laget: naa(), av: innloggetNavn() || "",
    oppdaget: tilstand.oppdaget || iDag, frist, sum: sum.sum, manglerPris: sum.manglerPris,
    modell: S.fileName || "", fra: kortNavn(k.fra), til: kortNavn(k.til || S.fileName), metode: k.metode || "",
    utvalg, toM: S.enhetSkala || 1, akser: kompakteAkser(S.akseLinjer), endringer, skjema: vaskSkjema(skjema),
    nyIdAndre: R.nyIdUtenEndring(k.res, endringer, { akser: S.akseLinjer }),
    kontrakt: { mottaker: kon.mottaker, kontrakt: K.kontraktTekst(kon) }, varsel: vs,
    historikk: [hendelse(t("Laget"))]
  });
  const lagret = await lagre(em);
  if (!lagret) return null;
  // 📜 Kontrakten og hjemmelen huskes for prosjektet (neste EM har dem ferdig)
  tilstand.kontrakt = K.huskHjemmel(K.vaskKontrakt(tilstand.kontrakt), vs.type, vs.hjemmel);
  try { await K.lagreKontrakt(tilstand.kontrakt); } catch (_) {}
  // 🚫 Ingen angre-post for «laget»: Ctrl+Z i skjemaet (eller i modellen like
  // etterpå) slettet hele EM-en, og «Fullfør og signer» lagret da ingenting
  // (Emils stresstest 3, 27.10). Slett gjøres med søppelkassa, som kan angres.
  tilstand.fane = "liste"; tegn();
  varsel(t("EM-utkastet er lagret internt i Endringsmeldinger. Gå gjennom skjemaet, signer og last ned PDF.") +
    (bildeFeil ? " " + t("{0} bilder ble ikke lastet opp.", bildeFeil) : ""));
  try { await apneEmSkjema(id, mal); } catch (_) {}
  return finn(id);
}

// ---------- Knapper ----------
på("btnEm", "click", async () => {
  const p = $("emPanel");
  if (p && p.classList.contains("open")) { p.classList.remove("open"); return; }
  if (!S.modelGroup) { varsel(t("Åpne en modell først.")); return; }
  apnePanel("emPanel");
  tegn();
  try { await hentPriser(); } catch (_) {}
  try { await hentKontrakt(); } catch (_) {}
  tegn();
  lastListe().catch(() => {});
});
på("emLag", "click", async () => {
  const b = $("emLag"); if (b) b.disabled = true;
  try { await lagUtkast(); } finally { tegn(); }
});
på("emExcel", "click", () => { lastNedExcel().catch(err => varsel(err.message)); });
på("emOversikt", "click", () => { lastNedOversikt().catch(err => varsel(err.message)); });
