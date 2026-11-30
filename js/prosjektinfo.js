// 🗂 Prosjektinfo — felles felt i Innstillinger som alle verktøy leser.
//
// Byggeplan: «Storm IFC-Viewer byggeplan Vaer og Prosjektinfo PLAN 2026-10-09».
// Emil 09.10: «velg logo i innstillinger, så kommer den logoen opp på alt som
// har med logo å gjøre, i stedet for at du må legge det inn selv på hvert
// eneste rigg-objekt, PDF osv.». Feltene (valgt 09.10): prosjektnavn,
// prosjektnummer, byggherre, prosjektleder og telefon, adresse og logo.
//
// Lagres PER MODELL: lokalt (storm-ifc-prosjektinfo::<fil>) og i SharePoint
// (Prosjektinfo/<fil>.prosjektinfo.json), så kollegaene ser det samme.
// Reglene for hva som gjelder står i prosjektinfo-regn.js. Verktøyene leser
// alltid gjennom S.prosjektInfo() — ingen importerer denne fila, så den kan
// ikke lage importsløyfer.
import { $, S, esc, writePrefs } from "./state.js";
import { t } from "./i18n.js";
import { LETT } from "./lett.js";
import { fmtKote, gjeldende, koteForskyv, koteStatus, lesKoteTall, tomInfo, vaskAdresseInfo, vaskKote, vaskProsjektInfo } from "./prosjektinfo-regn.js";
import { adresseUrl, tilTM, vaskAdresseSvar } from "./terreng-regn.js";
import { spLes, spPaalogget, spSkriv } from "./sp-lager.js";
import { hentLogoer } from "./tegninger.js";
import { ryddLogonavn } from "./rapport.js";
import { lettNavn } from "./lite.js";
import { feltKilde, fyllFraSp, jobbFolk, spProsjektinfo, vaskKontakter, vaskMannskap } from "./utfylling-regn.js";
import { ANSATTE } from "./config.js";

const SP_MAPPE = "Prosjektinfo";
let info = vaskProsjektInfo({});
let fraLett = null;               // byggeplass-siden: det kontoret sendte ut
let spStatus = "av", lagreTid = 0, sokTreff = [], sokMelding = "";

const lsNokkel = () => "storm-ifc-prosjektinfo::" + (S.fileName || "");
const spFil = () => (S.fileName || "modell") + ".prosjektinfo.json";

function bpNummer() {
  try {
    const kart = JSON.parse(localStorage.getItem("storm-bp-kart") || "{}");
    return kart[lettNavn(S.fileName || "")] || "";
  } catch (_) { return ""; }
}

// ═══════════════════════ DET VERKTØYENE LESER ═══════════════════════
export function prosjektInfo() {
  if (LETT) {
    const f = fraLett || {};
    return Object.assign({ navn: "", nummer: S.lettProsjekt || "", byggherre: "", leder: "", telefon: "", logo: "",
      adresse: "", kommune: "", E: null, N: null, lat: null, lon: null, fra: {} }, f, { nummer: f.nummer || S.lettProsjekt || "" });
  }
  let ter = null;
  try { ter = S.terrengRef ? S.terrengRef() : null; } catch (_) { ter = null; }
  return gjeldende(info, { lettProsjekt: S.lettProsjekt, bpNummer: bpNummer(), terreng: ter, rapLogo: S.settings && S.settings.rapLogo });
}
S.prosjektInfo = prosjektInfo;

// ▲ KOTE (Emil 24.11): forskyvningen som gjør modellens koter til moh. Kote-
// verktøyet (main.js, lett-main.js), terrenget og byggeplassen leser denne.
S.koteForskyv = () => { const g = prosjektInfo(); return Number(g.koteForskyv) || 0; };
S.koteInfo = () => (LETT ? null : info.kote || null);
S.koteStatus = () => koteStatus(LETT ? null : info.kote, S.koteBunnRaa ? S.koteBunnRaa() : null);
// Lagre (eller fjerne, k = null) koten for modellen – med angre.
S.settKote = (k) => {
  if (LETT || !S.fileName) return;
  const før = info.kote ? JSON.parse(JSON.stringify(info.kote)) : null;
  const ny = k ? vaskKote(Object.assign({}, k, { av: innlogget(), endret: new Date().toISOString() })) : null;
  const sett = (v) => { if (v) info.kote = v; else delete info.kote; lagre(); gjenTegn(); if (S.koteEndret) S.koteEndret(); };
  sett(ny);
  if (S.pushAngre) S.pushAngre({ tekst: "Kote for modellen", angre: () => sett(før), gjenopprett: () => sett(ny) });
};
function innlogget() {
  try { const a = S.msalApp && S.msalApp.getActiveAccount(); return (a && (a.name || a.username)) || ""; } catch (_) { return ""; }
}
// Feltet i Innstillinger → Prosjektinfo
function koteFeltHtml() {
  const bunn = S.koteBunnRaa ? S.koteBunnRaa() : null;
  const st = koteStatus(info.kote, bunn);
  const k = info.kote || null;
  const f = koteForskyv(k);
  const tall = fmtKote;
  const merke = st === "bekreftet" || st === "satt" ? ' <span class="pi-hentet">✓ ' + esc(st === "satt" ? t("satt") : t("bekreftet")) + "</span>"
    : st === "usikker" ? ' <span class="pi-kote-sp">? ' + esc(t("usikker")) + "</span>"
    : st === "sannsynlig" ? ' <span class="pi-endret">~ ' + esc(t("ser ut som moh.")) + "</span>" : "";
  const hint = st === "satt" ? t("Satt fra «{0}» = {1} av {2} (modellen flyttet {3} m)", k.punkt || t("et punkt"), tall(k.kote != null ? k.kote : 0), k.av || "?", tall(f))
    : st === "bekreftet" ? t("Kotene i modellen er bekreftet riktige av {0}.", k.av || "?")
    : st === "usikker" ? t("Bygget starter på {0}. Er det riktig høyde over havet, eller er kotene målt fra bygget?", tall(bunn))
    : st === "sannsynlig" ? t("Bygget starter på {0}. Det ser ut som meter over havet – bekreft eller sett riktig kote.", tall(bunn))
    : t("Åpne en modell for å se kotene.");
  return '<label class="pi-felt">' + esc(t("Kote nederst i bygget (moh.)")) + merke +
      '<input type="text" id="piKote" inputmode="decimal" ' + (bunn == null ? "disabled " : "") + 'value="' + (bunn == null ? "" : esc(tall(bunn + f))) + '" placeholder="' + esc(t("f.eks. 12,350")) + '"></label>' +
    '<p class="hint pi-kote-hint">' + esc(hint) + "</p>" +
    '<div class="pi-kote-kn"><button type="button" id="piKoteVelg">▲ ' + esc(t("Velg punkt i modellen")) + "</button>" +
    (st !== "bekreftet" && st !== "satt" && bunn != null ? '<button type="button" id="piKoteRiktig">' + esc(t("Kotene er riktige")) + "</button>" : "") +
    (k ? '<button type="button" id="piKoteFjern" class="lenke">' + esc(t("Fjern")) + "</button>" : "") + "</div>";
}
function koblKoteFelt() {
  const inp = $("piKote");
  if (inp) inp.onchange = () => {
    const v = lesKoteTall(inp.value);
    const bunn = S.koteBunnRaa ? S.koteBunnRaa() : null;
    if (v == null || bunn == null) { gjenTegn(); return; }
    S.settKote({ forskyv: v - bunn, kote: v, punktKote: bunn, punkt: t("Nederst i bygget") });
  };
  if ($("piKoteVelg")) $("piKoteVelg").onclick = () => { if (S.koteVelgPunkt) S.koteVelgPunkt(); };
  if ($("piKoteRiktig")) $("piKoteRiktig").onclick = () => S.settKote({ bekreftet: true });
  if ($("piKoteFjern")) $("piKoteFjern").onclick = () => S.settKote(null);
}
S.standardLogoFil = () => prosjektInfo().logo || "";

// Rapportmenyen og sjekklista har ikke et eget logovalg — de viser «standarden».
// Bytter brukeren der, er det prosjektets logo som byttes når den er satt
// (ellers den globale fra rapportmenyen, som før).
S.settStandardLogo = (fil) => {
  if (info.logo) { info.logo = String(fil || ""); lagre(); }
  else if (S.settings) { S.settings.rapLogo = String(fil || ""); writePrefs(); }
};

function meld() {
  try { document.dispatchEvent(new CustomEvent("storm-prosjektinfo")); } catch (_) {}
}

// ═══════════════════════ LAGRING ═══════════════════════
function lesLokalt() {
  try { return vaskProsjektInfo(JSON.parse(localStorage.getItem(lsNokkel()) || "{}")); } catch (_) { return vaskProsjektInfo({}); }
}
function lagreLokalt() {
  try { localStorage.setItem(lsNokkel(), JSON.stringify(info)); } catch (_) {}
}
function lagre() {
  info.endret = new Date().toISOString();
  info = vaskProsjektInfo(info);
  lagreLokalt();
  meld();
  clearTimeout(lagreTid);
  lagreTid = setTimeout(skrivSp, 700);
}
async function skrivSp() {
  if (!spPaalogget()) { spStatus = "av"; visStatus(); return; }
  const forFil = S.fileName;
  const res = await spSkriv(SP_MAPPE, spFil(), [Object.assign({ id: "info" }, info)], (p) => String(p && p.id || ""));
  if (S.fileName !== forFil) return;
  spStatus = res.ok ? "ok" : "feil";
  visStatus();
}
// 🔴 endringsvarsel.js (24.11): sier fra når noen andre har lagret denne fila
if (!LETT) (S.delteFiler = S.delteFiler || []).push({ id: "prosjektinfo", navn: "Prosjektinfo", mappe: SP_MAPPE, fil: spFil, hent: hentFraSp });
async function hentFraSp() {
  if (LETT || !spPaalogget()) { spStatus = "av"; return; }
  const forFil = S.fileName;
  const res = await spLes(SP_MAPPE, spFil());
  if (S.fileName !== forFil) return;
  spStatus = (res.status === "ok" || res.status === "tom") ? "ok" : "feil";
  const der = (res.liste || []).find(p => p && p.id === "info");
  // Nyeste vinner — samme regel som de andre delte listene.
  if (der && String(der.endret || "") > String(info.endret || "")) {
    info = vaskProsjektInfo(der);
    lagreLokalt();
    meld();
  }
  if (!tomInfo(info) || der) gjenTegn();
  hentFraStormProsjekter(false);
}

// ═══════════ ✍️ 1B · PROSJEKTINFO FRA STORM PROSJEKTER (runde 5, Emil 23.11) ═══════════
// Prosjektet modellen er koblet til (Modell-feltet i lista Prosjekter, ellers
// byggeplassnummeret) fyller navn, nummer, byggherre, prosjektleder, telefon
// og adresse. Et felt fylles når det er tomt eller fortsatt er det vi hentet
// sist; har du skrevet noe annet, står det som «✎ endret her» og røres ikke.
// «↺ Hent på nytt fra Storm Prosjekter» overskriver alt (kan angres).
let spHentStatus = "";   // "" | "henter" | "ok" | "ingen" | "feil" | "ingen-selskap"
export async function hentFraStormProsjekter(alle) {
  if (LETT || !S.fileName || !spPaalogget()) return false;
  const forFil = S.fileName;
  spHentStatus = "henter";
  try {
    const sp = await import("./sharepoint.js");
    const G = await import("./legg-i-prosjekt-graph.js");
    const LR = await import("./legg-i-prosjekt-regn.js");
    const token = await sp.spTokenSilent();
    if (!token) { spHentStatus = ""; return false; }
    const fil = S.fileName || "";
    const å = { ifc: S.kildeIfc && S.kildeIfc.fil === fil ? S.kildeIfc.ifc : (/\.ifc$/i.test(fil) ? fil : ""), fil,
      gruppe: S.aktivModellgruppe && S.aktivModellgruppe.fil === fil ? S.aktivModellgruppe.id : "" };
    // 🔗 B2 (24.11): bare jobben hentes (den huskede koblingen), ikke hele lista
    const J = await import("./sp-jobb.js");
    const svar = await J.hentJobb(token, å, { nummer: bpNummer() || info.nummer, tunge: true }, G);
    const jobb = svar.jobb;
    const rad = LR.foreslåProsjekt(jobb, "annet", å);
    if (S.fileName !== forFil) return false;
    if (!rad) { spHentStatus = "ingen"; gjenTegn(); return false; }
    const felt = svar.komplett ? (rad.fields || {}) : await G.hentProsjektFelt(token, rad);
    if (S.fileName !== forFil) return false;
    // Prosjektlederen gjelder per selskap: raden modellen hører til, ellers den
    // første i jobben som er fylt ut (SE → SB → SS) – SVAR fra Storm Prosjekter 23.11.
    const spInfo = spProsjektinfo(Object.assign({}, rad.fields || {}, felt), LR.sorterProsjekter([...jobb]));
    // 3A: folkene på jobben (kolonnen Mannskap, lik på alle hovedprosjektene i jobben)
    // + kontaktene på jobben som er Storms ansatte (kolonnen Kontakter, felles per jobb)
    const rader2 = [felt, rad.fields].concat(jobb.map(r => r && r.fields));
    const mRad = rader2.find(f => f && f.Mannskap) || null, kRad = rader2.find(f => f && f.Kontakter) || null;
    const mannskap = mRad ? vaskMannskap(mRad.Mannskap) : null, kontakter = kRad ? vaskKontakter(kRad.Kontakter) : [];
    settMannskap(jobbFolk(mannskap, kontakter, ANSATTE));
    // Hvor «På jobben» kommer fra – vises når du holder over Ansvarlig, så vi ser hvorfor noen mangler.
    S.jobbFolkKilde = { mannskap: !mRad ? "tom" : mannskap ? mannskap.personer.length : "ugyldig", kontakter: kontakter.length };
    console.info("Folkene på jobben fra Storm Prosjekter:", S.jobbFolkKilde);
    const forrige = info.sp || null;
    const ny = fyllFraSp(info, spInfo, forrige, !!alle);
    // Tidspunktet for hentingen (sp.hentet) er ingen endring i seg selv. Før ble
    // Prosjektinfo skrevet på nytt hver gang NOEN åpnet modellen, og alle andre
    // fikk en rød prikk uten at noe var endret (Emil 30.11).
    const utenTid = (x) => JSON.stringify(Object.assign({}, x, { sp: x.sp ? Object.assign({}, x.sp, { hentet: "" }) : x.sp }));
    const før = JSON.stringify(info), førUtenTid = utenTid(info);
    Object.assign(info, ny);
    // Adressen: Lat/Lon fra Storm Prosjekter brukes direkte når de finnes,
    // ellers søkes Adresse opp hos Kartverket (samme søk som feltet). En adresse
    // du har valgt selv, røres ikke (bare ved «Hent på nytt»).
    const adrTekst = spInfo.adresse || spInfo.koordAdresse;
    if (adrTekst && (!info.adresse || alle)) {
      if (spInfo.lat != null && spInfo.lon != null) {
        const p = tilTM(spInfo.lat, spInfo.lon, "25833");
        const a = vaskAdresseInfo({ tekst: utenKoord(adrTekst) || adrTekst, E: p.E, N: p.N });
        if (a) info.adresse = a;
      } else if (spInfo.adresse) {
        try {
          const l = await sok(spInfo.adresse);
          if (l.length && S.fileName === forFil) { const a = vaskAdresseInfo(l[0]); if (a) info.adresse = a; }
        } catch (_) { /* uten adresse – feltet står som før */ }
      }
    }
    info.sp = Object.assign({}, spInfo, { nokkel: (rad.fields || {}).Nokkel || "", hentet: new Date().toISOString() });
    info.sp.adresse = utenKoord(adrTekst || "");
    for (const k of ["kolonner", "lat", "lon", "koordAdresse", "epost"]) delete info.sp[k];
    spHentStatus = "ok";
    if (utenTid(info) !== førUtenTid) {
      const etter = JSON.parse(JSON.stringify(info)), forrigeInfo = JSON.parse(før);
      lagre();
      if (alle) meldPiAngre("Hentet fra Storm Prosjekter", () => { info = vaskProsjektInfo(forrigeInfo); lagre(); gjenTegn(); }, () => { info = vaskProsjektInfo(etter); lagre(); gjenTegn(); });
    }
    gjenTegn();
    return true;
  } catch (err) {
    console.warn("Prosjektinfo fra Storm Prosjekter:", err && err.message);
    // Selskapsdeling (25.11): ikke med i noe selskap → egen, tydelig melding
    spHentStatus = err && err.constructor && err.constructor.name === "IngenSelskap" ? "ingen-selskap" : "feil"; gjenTegn();
    return false;
  }
}
S.hentProsjektinfoFraSp = hentFraStormProsjekter;

// 3A: folkene på jobben. Huskes per modell, så lista virker også uten nett.
const mannskapNokkel = () => "storm-ifc-mannskap::" + (S.fileName || "");
function settMannskap(m) {
  S.jobbMannskap = m || null;
  try { if (m) localStorage.setItem(mannskapNokkel(), JSON.stringify(m)); else localStorage.removeItem(mannskapNokkel()); } catch (_) {}
}
function lesMannskap() {
  try { S.jobbMannskap = vaskMannskap(localStorage.getItem(mannskapNokkel()) || ""); } catch (_) { S.jobbMannskap = null; }
}

// afterLoad (ifc.js): lokalt først, så SharePoint i bakgrunnen.
S.lastProsjektinfo = () => {
  if (LETT) return;
  if (S.nullstillVaer3D) S.nullstillVaer3D();   // 🌦 ikke vis forrige modells vær
  info = lesLokalt();
  lesMannskap();
  sokTreff = []; sokMelding = "";
  meld();
  hentFraSp();
};
// bygg.html: kommer i <fil>.markeringer.json (feltet prosjektInfo).
S.settProsjektinfoFraLett = (d) => {
  fraLett = d && typeof d === "object" ? d : null;
  meld();
};

// ═══════════════════════ LOGOEN ═══════════════════════
// Når prosjektets logo velges, nullstilles verktøyenes egne logovalg til
// «prosjektets logo». Det er hele poenget: velg én gang, så står den på alt.
function brukLogoOveralt(fil) {
  if (!S.settings) return;
  S.settings.stopeLogo = null;
  S.settings.riggLogo = null;
  S.settings.framdriftLogo = null;
  // Global standard for modeller som ikke har Prosjektinfo ennå
  if (fil) S.settings.rapLogo = fil;
  writePrefs();
  if (S.nullstillSwLogo) S.nullstillSwLogo();
}

let logoListe = null;
async function fyllLogo(velg) {
  if (!velg) return;
  const valgt = info.logo;
  const opt = (v, tx) => { const o = document.createElement("option"); o.value = v; o.textContent = tx; return o; };
  velg.innerHTML = "";
  velg.appendChild(opt("", t("Innebygd Storm-logo")));
  if (valgt) velg.appendChild(opt(valgt, ryddLogonavn(valgt)));
  velg.value = valgt;
  if (!spPaalogget()) return;
  if (!logoListe) logoListe = hentLogoer().catch(() => []);
  const liste = await logoListe;
  if (!liste.length) { logoListe = null; return; }
  if (!velg.isConnected) return;
  for (const l of liste) if (l.fil !== valgt) velg.appendChild(opt(l.fil, ryddLogonavn(l.fil)));
  velg.value = valgt;
}

// ═══════════════════════ ADRESSESØKET ═══════════════════════
// Samme søk som Terreng (Geonorge, UTM33): eksakt først, fuzzy bare som
// andre forsøk — fuzzy gjorde «Storgata 14 Vikersund» til Egersund.
async function sok(tekst) {
  const hent = async (fuzzy) => {
    const r = await fetch(adresseUrl(tekst, fuzzy));
    if (!r.ok) throw new Error("Kartverket " + r.status);
    return vaskAdresseSvar(await r.json());
  };
  let l = await hent(false);
  if (!l.length) l = await hent(true);
  return l;
}
async function startSok() {
  const tekst = (($("piAdresseSok") || {}).value || "").trim();
  if (!tekst) return;
  sokMelding = t("Søker etter adressen …"); sokTreff = []; gjenTegn();
  try {
    const l = await sok(tekst);
    if (l.length === 1) { velgAdresse(l[0]); return; }
    sokTreff = l.slice(0, 5);
    sokMelding = l.length ? t("Velg riktig adresse:") : t("Fant ingen adresse. Prøv med postnummer eller poststed.");
  } catch (_) {
    sokMelding = t("Fikk ikke kontakt med Kartverket. Sjekk nettet og prøv igjen.");
  }
  gjenTegn();
}
function velgAdresse(a) {
  const v = vaskAdresseInfo(a);
  if (!v) return;
  const før = info.adresse || null;
  info.adresse = v;
  sokTreff = []; sokMelding = "";
  lagre();
  gjenTegn();
  meldPiAngre("Adresse valgt", () => settAdresse(før), () => settAdresse(v));
}

// ═══════════════════════ ↩ ANGRE ═══════════════════════
// Adressen og logoen er valg man gjør med ett trykk — og angrer på med ett
// trykk. Tekstfeltene har nettleserens egen angre mens man skriver.
function meldPiAngre(tekst, angre, gjenopprett) {
  if (S.pushAngre) S.pushAngre({ tekst, angre, gjenopprett });
}
function settAdresse(a) {
  info.adresse = a ? Object.assign({}, a) : null;
  sokTreff = []; sokMelding = "";
  lagre();
  gjenTegn();
}
// Logovalget nullstiller verktøyenes egne valg (brukLogoOveralt). Angre skal
// legge tilbake det som sto der, ikke bare prosjektets logo — ellers hadde
// riggplanen mistet logoen sin for godt etter et feiltrykk.
const LOGO_VALG = ["stopeLogo", "riggLogo", "framdriftLogo", "rapLogo"];
function logoTilstand() {
  const s = S.settings || {};
  return { logo: info.logo || "", valg: Object.fromEntries(LOGO_VALG.map(k => [k, s[k] === undefined ? null : s[k]])) };
}
function settLogoTilstand(x) {
  info.logo = x.logo || "";
  if (S.settings) { for (const k of LOGO_VALG) S.settings[k] = x.valg[k]; writePrefs(); }
  if (S.nullstillSwLogo) S.nullstillSwLogo();
  lagre();
  gjenTegn();
}

// ═══════════════════════ SEKSJONEN I INNSTILLINGER ═══════════════════════
const KILDE_TEKST = { terreng: "fra Terreng", byggeplass: "fra Storm-Byggeplass", rapport: "fra rapportmenyen" };
function statusTekst() {
  if (spStatus === "ok") return t("Lagres i SharePoint — alle med tilgang ser det samme.");
  if (spStatus === "feil") return t("Får ikke kontakt med SharePoint. Lagres bare på denne maskinen inntil videre.");
  return t("Lagres bare på denne maskinen. Trykk på den røde prikken øverst til høyre og logg inn for å dele med de andre.");
}
function visStatus() { const el = $("piStatus"); if (el) el.textContent = statusTekst(); }

function felt(id, navn, verdi, reserve, kilde, spFelt) {
  const ph = reserve ? reserve + (kilde ? " (" + t(KILDE_TEKST[kilde] || kilde) + ")" : "") : "";
  const k = spFelt ? feltKilde(info, info.sp, spFelt) : "";
  const merke = k === "hentet" ? ' <span class="pi-hentet">✓ ' + esc(t("hentet")) + "</span>" : k === "endret" ? ' <span class="pi-endret">✎ ' + esc(t("endret her")) + "</span>" : "";
  return '<label class="pi-felt">' + esc(t(navn)) + merke +
    '<input type="text" id="' + id + '" value="' + esc(verdi || "") + '" placeholder="' + esc(ph) + '"></label>';
}

// Adressen slik den vises i feltet: uten koordinater på slutten, med
// postnummer og sted når de ikke står i teksten allerede.
const utenKoord = (x) => String(x || "").replace(/\s*\(?-?\d{1,3}[.,]\d+\s*[,;]\s*-?\d{1,3}[.,]\d+\)?\s*$/, "").trim();
export function adresseVis(adr) {
  if (!adr) return "";
  const tekst = utenKoord(adr.tekst);
  const post = [adr.postnummer, adr.poststed].filter(Boolean).join(" ").trim();
  return post && !tekst.includes(post) ? tekst + ", " + post : tekst;
}
function adresseMerke(adr) {
  const sp = info.sp && info.sp.adresse ? utenKoord(info.sp.adresse) : "";
  if (!adr || !sp) return "";
  return utenKoord(adr.tekst) === sp
    ? ' <span class="pi-hentet">✓ ' + esc(t("hentet")) + "</span>"
    : ' <span class="pi-endret">✎ ' + esc(t("endret her")) + "</span>";
}

export function prosjektinfoHtml() {
  if (LETT) return "";
  const g = prosjektInfo();
  const merke = S.fileName ? (g.navn || g.nummer ? " · " + esc([g.nummer, g.navn].filter(Boolean).join(" ")) : ' <span style="color:var(--warn)">(' + esc(t("ikke fylt ut")) + ")</span>") : "";
  let inni = "";
  if (!S.fileName) {
    inni = '<p class="hint">' + esc(t("Åpne en modell først — prosjektinfo lagres per modell.")) + "</p>";
  } else {
    const adr = info.adresse;
    inni +=
      '<p style="color:var(--muted);font-size:11px;margin:0 0 6px">' +
        esc(t("Fylles inn automatisk i Rapport, Sjekkliste, Støpeplan, Riggplan, Framdriftsplan, SW-tegning, rigg-objektene og Vis vær. Det du skriver i et verktøy, gjelder bare der.")) + "</p>" +
      felt("piNavn", "Prosjektnavn", info.navn, "", "", "navn") +
      felt("piNummer", "Prosjektnummer", info.nummer, info.nummer ? "" : (g.fra.nummer !== "info" ? g.nummer : ""), g.fra.nummer, "nummer") +
      felt("piByggherre", "Byggherre / kunde", info.byggherre, "", "", "byggherre") +
      felt("piLeder", "Prosjektleder / kontakt", info.leder, "", "", "leder") +
      felt("piTelefon", "Telefon", info.telefon, "", "", "telefon") +
      // Byggeplassens adresse ser ut som de andre feltene (Emil 23.11): ett
      // tekstfelt med «✓ hentet» / «✎ endret her». Enter eller å gå ut av
      // feltet søker hos Kartverket; tømmer du feltet, fjernes adressen.
      '<label class="pi-felt">' + esc(t("Byggeplassens adresse")) + adresseMerke(adr) +
        '<input type="text" id="piAdresseSok" value="' + esc(adresseVis(adr)) + '" placeholder="' +
        esc(!adr && g.adresse ? t("Bruker {0} ({1}) til du velger en egen.", g.adresse, t(KILDE_TEKST[g.fra.adresse] || "")) : t("Gate og nummer, sted – trykk Enter for å søke")) + '"></label>' +
      (sokMelding ? '<p class="hint">' + esc(sokMelding) + "</p>" : "") +
      sokTreff.map((a, i) => '<button class="pi-treff" data-i="' + i + '">' + esc(a.tekst + ", " + a.postnummer + " " + a.poststed) + "</button>").join("") +
      // ▲ Kote (Emil 24.11)
      koteFeltHtml() +
      '<label class="pi-felt">' + esc(t("Logo på PDF-er, Excel-ark og rigg-objekter")) + ' <select id="piLogo"></select></label>' +
      // ✍️ 1B: hentet fra Storm Prosjekter
      '<div class="pi-sp">' + (info.sp && info.sp.hentet
        ? '<span class="hint">' + esc(t("Hentet fra Storm Prosjekter {0}", new Date(info.sp.hentet).toLocaleString("no-NO", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }))) + "</span>"
        : spHentStatus === "ingen" ? '<span class="hint">' + esc(t("Fant ikke prosjektet modellen hører til i Storm Prosjekter.")) + "</span>"
        : spHentStatus === "feil" ? '<span class="hint">' + esc(t("Fikk ikke hentet fra Storm Prosjekter.")) + "</span>"
        : spHentStatus === "ingen-selskap" ? '<span class="hint">' + esc(t("Du er ikke lagt inn i noe selskap i SharePoint")) + "</span>" : "") +
        ' <button id="piHentSp" class="lenke">↺ ' + esc(spHentStatus === "henter" ? t("Henter …") : t("Hent på nytt fra Storm Prosjekter")) + "</button></div>" +
      '<p id="piStatus" style="color:var(--muted);font-size:11px;margin:6px 0 0">' + esc(statusTekst()) + "</p>";
  }
  return '<details id="piSeksjon"' + (apen ? " open" : "") + '><summary><h4 style="display:inline">' + esc(t("Prosjektinfo")) + "</h4>" + merke + "</summary>" + inni + "</details>";
}
S.prosjektinfoHtml = prosjektinfoHtml;

let apen = false;
export function koblProsjektinfo() {
  const sek = $("piSeksjon");
  if (!sek) return;
  sek.ontoggle = () => { apen = sek.open; };
  const tekstFelt = { piNavn: "navn", piNummer: "nummer", piByggherre: "byggherre", piLeder: "leder", piTelefon: "telefon" };
  for (const [id, k] of Object.entries(tekstFelt)) {
    const el = $(id);
    if (el) el.oninput = () => { info[k] = el.value; lagre(); };
  }
  if ($("piHentSp")) $("piHentSp").onclick = () => { spHentStatus = "henter"; gjenTegn(); hentFraStormProsjekter(true); };
  koblKoteFelt();
  const af = $("piAdresseSok");
  if (af) {
    const endre = () => {
      const v = af.value.trim();
      if (v === adresseVis(info.adresse)) return;          // ikke endret
      if (!v) {                                             // tømt: adressen fjernes
        if (!info.adresse) return;
        const før = info.adresse;
        info.adresse = null; sokTreff = []; sokMelding = ""; lagre(); gjenTegn();
        meldPiAngre("Adresse fjernet", () => settAdresse(før), () => settAdresse(null));
        return;
      }
      startSok();
    };
    af.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); endre(); } };
    af.onchange = endre;
  }
  sek.querySelectorAll(".pi-treff").forEach(b => b.onclick = () => velgAdresse(sokTreff[Number(b.dataset.i)]));
  const lv = $("piLogo");
  if (lv) {
    fyllLogo(lv);
    lv.onchange = () => {
      const før = logoTilstand();
      info.logo = lv.value || ""; brukLogoOveralt(info.logo); lagre();
      const etter = logoTilstand();
      meldPiAngre("Logo valgt", () => settLogoTilstand(før), () => settLogoTilstand(etter));
    };
  }
}
S.koblProsjektinfo = koblProsjektinfo;

function gjenTegn() {
  const sek = $("piSeksjon");
  if (!sek) return;
  apen = sek.open;
  const ny = document.createElement("div");
  ny.innerHTML = prosjektinfoHtml();
  sek.replaceWith(ny.firstChild);
  koblProsjektinfo();
}
