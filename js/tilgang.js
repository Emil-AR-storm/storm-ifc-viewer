// 🔒 TILGANG: gratisdel, engangskode og enhetskort (post 11, steg 1 — 14.10.2026)
//
// Byggeplan: «Storm IFC-Viewer byggeplan engangskode og tilgang PLAN 2026-10-14.md»,
// avsnitt 2 (gratis og låst), 3b (kodeboksen) og 3c (oppdelingen i main.js).
// Utseendet på kodeboksen: «Storm IFC-Viewer kodeboks valgt B hva du faar 2026-10-14.png».
//
// SLIK HENGER DET SAMMEN
//   · Alle kan åpne kontorsiden og bruke gratisdelen: åpne lokal IFC,
//     Måleverktøy, Visning, minikartet, Søk og Markeringer.
//   · Resten krever et ENHETSKORT. Emil lager en engangskode i adminpanelet,
//     personen skriver den inn én gang her, og Worker-en svarer med en
//     kortnøkkel (32 tilfeldige byte) som huskes i localStorage. Etter det
//     virker alt som før, uten passord.
//   · main.js spør sjekkKort() FØR de låste modulene lastes. Uten kort lastes
//     de aldri — knappene står der med 🔒 og åpner kodeboksen.
//   · Worker-en sjekker kortet ved HVERT kall (hvemErDet i worker.js). Låsen
//     her er brukervennlighet; dørvakten er Worker-en (og fullt ut i steg 3).
//
// HVORFOR localStorage OG IKKE EN KAKE: kontorsiden ligger på github.io og
// Worker-en på workers.dev — ulike domener. En kake fra Worker-en ville ikke
// blitt sendt med. Det rettes i steg 3, når Worker-en serverer kontorsiden.
//
// STORM-BYGGEPLASS (bygg.html) LASTER ALDRI DENNE FILA. Montørene merker ingenting.
import { $, S, esc } from "./state.js";
import { ikon } from "./state.js";   // egne ikoner i stedet for emoji (02.12)
import { TJENESTER } from "./config.js";
import { lesInnebygd } from "./innebygd-regn.js";
import { varsel } from "./varsel.js";
import { bekreft } from "./sporsmal.js";
import { nettTimer } from "./synlig.js";

// Tekstene her er bare på norsk foreløpig. Ordbøkene i js/sprak/ ligger i
// byggeplassens service worker; endres de, får montørene «ny versjon»-varsel.
// Oversettelser legges til i en egen runde (husk verktoy/lag-sw-liste.mjs).
const norsk = (s, ...a) => a.reduce((r, v, i) => r.split("{" + i + "}").join(v), s);

// Endres versjonen, må alle med kort godta vilkårene på nytt ved neste oppstart
// (vilkårsutkastet 14.10, «Til den som bygger»).
export const VILKAR_VERSJON = "1.0";
export const KONTAKT_EPOST = "emil@stormentreprenor.no";

// _test/kjor-alle.sh setter denne til true i TEMP-KOPIEN, så de gamle testene
// (som trykker på låste knapper) ser hele appen. test-tilgang.mjs setter
// globalThis.__STORM_TEST_LÅS = true for å teste låsen. Skal være false her.
const TESTKOPI = false;
const testÅpent = () => TESTKOPI && !globalThis.__STORM_TEST_LÅS;

// ---------- Hva er låst (byggeplanen avsnitt 2) ----------
// Låsen settes PER KNAPP, fordi Bygg Info er delvis gratis (Søk og Markeringer).
export const LÅSTE_KNAPPER = [
  // Bygg Info
  "btnQty", "btnPris", "btnGrupper", "btnLaster", "btnCompare", "btnEm", "btnLag", "btnFdv",
  // Planlegging
  "btnTerreng", "btnRigg", "btnStopeplan", "btnFramdrift", "btnVaer",
  // Storm-Byggeplass
  "btnByggeplass", "btnMateriell", "btnSW", "btnTak", "btnShare", "btnHistorikk",
  // Dokumentasjon
  "btnRapport", "btnDokStope", "btnDokRigg", "btnDokLofte", "btnDokSW", "btnDokBcf", "btnDokBcfImport", "btnSaveLite", "btnForsidebilde",
  // Biblioteket (SharePoint) — kort + Microsoft-innlogging som i dag
  "btnLib", "btnLibSplash"
];
// Grupper der ALT er låst: gruppeknappen får 🔒 og åpner kodeboksen.
export const LÅSTE_GRUPPER = ["plan", "bygg", "dok"];

// ---------- Lagring ----------
const KORT_KEY = "storm-kort";              // localStorage: { nøkkel, id, navn, firma, storm }
const SJEKK_KEY = "storm-kort-sjekk";       // sessionStorage: svaret fra /kort/sjekk i denne økta
const ADMIN_KEY = "storm-bp-token";         // sessionStorage: ADMIN_TOKEN (samme nøkkel som før)
const ADMIN_TIDSAVBRUDD = 15 * 60 * 1000;   // logger ut etter 15 min uten aktivitet

const lesLS = (k) => { try { return localStorage.getItem(k); } catch (_) { return null; } };
const lesSS = (k) => { try { return sessionStorage.getItem(k); } catch (_) { return null; } };
const settSS = (k, v) => { try { sessionStorage.setItem(k, v); } catch (_) {} };
const fjernSS = (k) => { try { sessionStorage.removeItem(k); } catch (_) {} };

// ADMIN_TOKEN lå i localStorage fram til 6. aug 2026 (se byggeplass.js). Ryddes
// fortsatt bort her, så den aldri blir liggende på disk.
try {
  const gml = localStorage.getItem(ADMIN_KEY);
  if (gml) { settSS(ADMIN_KEY, gml); localStorage.removeItem(ADMIN_KEY); }
} catch (_) {}

// 🖼 INNEBYGD MODUS (Storm Prosjekter, v21): Microsoft-innloggingen gir et
// økt-bevis «ms1.…» fra /kort/ms-inn. Det lagres for seg (ikke i KORT_KEY), så
// et ekte kort i samme nettleser aldri overskrives, og brukes bare i innebygd
// modus. Det virker i 12 timer; Workeren sjekker «Sperret» ved hvert kall.
const MS_KEY = "storm-kort-ms";
const erInnebygd = () => { try { return lesInnebygd(location.search).innebygd; } catch (_) { return false; } };
export function lagreMsKort(k) {
  try { localStorage.setItem(MS_KEY, JSON.stringify(k)); } catch (_) {}
  fjernSS(SJEKK_KEY);
}
function lesMsKort() {
  if (!erInnebygd()) return null;
  try {
    const k = JSON.parse(lesLS(MS_KEY) || "null");
    // Ett minutt slingring: et bevis som går ut midt i en lasting gir bare
    // en ny innlogging, ikke en halvveis åpnet modell.
    if (!k || !/^ms1\./.test(k.nøkkel || "") || !(Number(k.utløper) > Date.now() + 60000)) return null;
    return k;
  } catch (_) { return null; }
}

export function lesKort() {
  try {
    const k = JSON.parse(lesLS(KORT_KEY) || "null");
    if (k && /^[0-9a-f]{64}$/.test(k.nøkkel || "")) return k;
  } catch (_) { /* faller til Microsoft-beviset */ }
  return lesMsKort();
}
function lagreKort(k) { try { localStorage.setItem(KORT_KEY, JSON.stringify(k)); } catch (_) {} }
export function fjernKort() {
  try { localStorage.removeItem(KORT_KEY); } catch (_) {}
  try { localStorage.removeItem(MS_KEY); } catch (_) {}
  fjernSS(SJEKK_KEY);
}

export function adminNøkkel() { return lesSS(ADMIN_KEY) || ""; }
export function erAdmin() { return !!adminNøkkel(); }
export function settAdminNøkkel(v) { settSS(ADMIN_KEY, v); sistAktiv = Date.now(); }
export function glemAdminNøkkel() { fjernSS(ADMIN_KEY); }

// Nøkkelen Worker-kallene sender i x-token: ADMIN_TOKEN hvis Emil har limt den
// inn i denne økta (da virker også prosjektene fra før v13, som eies av Admin),
// ellers kortet.
export function tilgangsNøkkel() {
  const a = adminNøkkel();
  if (a) return a;
  const k = lesKort();
  return k ? k.nøkkel : "";
}

// Tilstanden etter sjekkKort(): "ok" | "ingen" | "sperret" | "vilkar"
let tilstand = "ingen";
let kortSvar = null;

export function harKort() { return testÅpent() || erAdmin() || tilstand === "ok"; }
export function kortNavn() {
  if (erAdmin() && tilstand !== "ok") return "Admin";
  const k = kortSvar || lesKort();
  return k ? k.navn || "" : "";
}
export function kortInfo() { return kortSvar || lesKort(); }

// ---------- Oppstart: gjelder kortet fortsatt? ----------
// Svaret huskes for økta. Er nettet nede, men et kort finnes, godtas kortet
// lokalt — Worker-en sjekker det uansett ved hvert kall.
export async function sjekkKort() {
  if (testÅpent()) { tilstand = "ok"; return true; }
  const k = lesKort();
  if (!k) { tilstand = "ingen"; return erAdmin(); }
  const husket = (() => { try { return JSON.parse(lesSS(SJEKK_KEY) || "null"); } catch (_) { return null; } })();
  let svar = husket;
  if (!svar) {
    try {
      const ctl = typeof AbortController !== "undefined" ? new AbortController() : null;
      const tid = ctl ? setTimeout(() => ctl.abort(), 5000) : null;
      const r = await fetch(TJENESTER.worker + "/kort/sjekk", { headers: { "x-token": k.nøkkel }, signal: ctl ? ctl.signal : undefined });
      if (tid) clearTimeout(tid);
      const j = await r.json().catch(() => ({}));
      if (r.ok) { svar = j; settSS(SJEKK_KEY, JSON.stringify(j)); }
      else if (r.status === 403 && j.sperret) svar = { sperret: true };
      else if (r.status === 403 && j.ukjent) { fjernKort(); tilstand = "ingen"; return erAdmin(); }
      // 429 eller noe annet: godta lokalt, som ved nett nede
    } catch (_) { /* nett nede — godta lokalt */ }
  }
  if (svar && svar.sperret) { tilstand = "sperret"; return erAdmin(); }
  kortSvar = Object.assign({}, k, svar || {});
  delete kortSvar.nøkkel;
  meldKort();   // ⬇ v28.22: rollen på kortet styrer nedlasting (meg.js lytter)
  if (svar && (svar.vilkar || "") < VILKAR_VERSJON) { tilstand = "vilkar"; return erAdmin(); }
  tilstand = "ok";
  return true;
}
// ⬇ Tilgang per rolle (09.12): si fra at kortet (med rolle og kan.lastNed fra
// /kort/sjekk) er kjent. meg.js setter nedlasting og Admin-knappen ut fra det.
function meldKort() { try { window.dispatchEvent(new CustomEvent("storm-kort")); } catch (_) {} }

// ---------- Kodeboksen (alternativ B, «Hva du får») ----------
const FORDELER = [
  ["mengder", "Mengder og priskalkulasjon", "Mengder rett fra modellen, og Excel med formler."],
  ["framdrift", "Planlegging", "Terreng, rigg og stillas, støpeplan, framdrift og vær."],
  ["laster", "Snø og vindlast", "Laster fra kommunen, rett på taket og veggene."],
  ["lastned", "Storm-Byggeplass", "Modellen ut til montørene med QR-kode, uten innlogging."],
  ["tegning", "Dokumentasjon", "Rapport, riggplan, SW-tegning og BCF."]
];

const KODE_TEGN = /[^ABCDEFGHJKMNPQRSTUVWXYZ23456789]/g;
export function formaterKode(s) {
  const r = String(s || "").toUpperCase().replace(KODE_TEGN, "").slice(0, 8);
  return r.length > 4 ? r.slice(0, 4) + "-" + r.slice(4) : r;
}

function lukkKodeboks() {
  const b = $("kodeboks");
  if (b) b.remove();
  document.removeEventListener("keydown", escLukker, true);
}
function escLukker(e) { if (e.key === "Escape") { e.stopPropagation(); lukkKodeboks(); } }

export function krevKort() {
  if (harKort()) return true;
  if (tilstand === "vilkar") visVilkarBoks(); else visKodeboks();
  return false;
}

// 🔑 v28.4 (Emil 03.12, valg A + B, prøve A): FANER i høyre del.
//   «Logg inn»            brukernavn + egen kode → ny enhet (de andre blir stående)
//   «Har du fått en kode?» engangskode fra Emil, ELLER koden fra «Logg inn på en
//                          annen enhet» (10 min) – samme felt, Workeren kjenner dem
// «Logg inn» er valgt når nettleseren har sett et brukernavn før.
const BRUKER_KEY = "storm-brukernavn";       // localStorage: sist brukte brukernavn (ikke koden)
const EGEN_SPURT = "storm-egen-kode-spurt";  // sessionStorage: «Velg egen kode» vist i denne økta
export function enhetsnavn() {
  const ua = (typeof navigator !== "undefined" && navigator.userAgent) || "";
  const hva = /iPad/.test(ua) ? "iPad" : /iPhone/.test(ua) ? "iPhone" : /Android/.test(ua) ? (/Mobile/.test(ua) ? "Android-telefon" : "Android-nettbrett") :
    /Windows/.test(ua) ? "PC" : /Mac OS X/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : "Enhet";
  const nl = /Edg\//.test(ua) ? "Edge" : /CriOS|Chrome\//.test(ua) ? "Chrome" : /FxiOS|Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "";
  return hva + (nl ? " – " + nl : "");
}
const lesBruker = () => lesLS(BRUKER_KEY) || "";
const lagreBruker = (b) => { try { if (b) localStorage.setItem(BRUKER_KEY, b); } catch (_) {} };
// Innlogget (fra /kort/los-inn eller /kort/logg-inn): husk kortet og last siden på nytt
function innlogget(j) {
  lagreKort({ nøkkel: j.nøkkel, id: j.id, navn: j.navn, firma: j.firma, storm: !!j.storm });
  settSS(SJEKK_KEY, JSON.stringify({ navn: j.navn, firma: j.firma, storm: !!j.storm, id: j.id, vilkar: j.vilkar || VILKAR_VERSJON,
    harKode: !!j.harKode, brukernavn: j.brukernavn || "", forslag: j.forslag || "", enhet: j.enhet || "" }));
  if (j.brukernavn) lagreBruker(j.brukernavn);
  fjernSS(EGEN_SPURT);
  // Last siden på nytt, så de låste modulene lastes i riktig rekkefølge (3c).
  // Uten egen kode spør siden om den etter omlastingen (visEgenKodeBoks).
  location.reload();
}

export function visKodeboks(fane) {
  if ($("kodeboks")) return;
  const k = lesKort();
  const start = fane || (lesBruker() && tilstand !== "sperret" ? "logg" : "kode");
  const bak = document.createElement("div");
  bak.id = "kodeboks";
  bak.className = "kodeboks-bak";
  bak.innerHTML =
    '<div class="kodeboks" role="dialog" aria-modal="true" aria-labelledby="kbTittel">' +
      '<div class="kb-venstre">' +
        '<h2 id="kbTittel">' + esc(norsk("Lås opp hele Storm IFC")) + '</h2>' +
        '<p class="kb-under">' + esc(norsk("Du bruker gratisversjonen: måling, visning, søk og markeringer. Med kode får du i tillegg:")) + '</p>' +
        '<ul class="kb-liste">' + FORDELER.map(([ik, tit, linje]) =>
          '<li><span class="kb-ikon">' + ikon(ik) + '</span><span><b>' + esc(norsk(tit)) + '</b><br><span>' + esc(norsk(linje)) + '</span></span></li>').join("") +
        '</ul>' +
        '<div class="kb-bunn"><span>' + esc(norsk("Har du ikke kode?")) + '</span>' +
          '<button type="button" id="kbBeOm">' + ikon("epost") + ' ' + esc(norsk("Be om tilgang")) + '</button></div>' +
      '</div>' +
      '<div class="kb-hoyre">' +
        '<div class="kb-hode"><h3>Storm IFC</h3>' +
          '<button type="button" class="kb-lukk" id="kbLukk" title="' + esc(norsk("Lukk")) + '" aria-label="' + esc(norsk("Lukk")) + '">✕</button></div>' +
        '<div class="kb-faner" role="tablist">' +
          '<button type="button" role="tab" id="kbFaneLogg" aria-selected="' + (start === "logg") + '">' + esc(norsk("Logg inn")) + '</button>' +
          '<button type="button" role="tab" id="kbFaneKode" aria-selected="' + (start === "kode") + '">' + esc(norsk("Har du fått en kode?")) + '</button></div>' +
        (tilstand === "sperret" ? '<p class="kb-feil">' + esc(norsk("Kortet på denne enheten er sperret. Be om en ny kode.")) + '</p>' : "") +
        // Fane 1: egen kode
        '<form class="kb-fane" id="kbLogg"' + (start === "logg" ? "" : " hidden") + '>' +
          '<label class="kb-etikett" for="kbBruker">' + esc(norsk("Brukernavn (e-post)")) + '</label>' +
          '<input id="kbBruker" class="kb-felt" autocomplete="username" autocapitalize="none" spellcheck="false" value="' + esc(lesBruker()) + '">' +
          '<label class="kb-etikett" for="kbEgen">' + esc(norsk("Egen kode")) + '</label>' +
          '<input id="kbEgen" class="kb-felt" type="password" autocomplete="current-password">' +
          '<p class="kb-feil" id="kbLoggFeil" role="alert"></p>' +
          '<button type="submit" class="kb-las-opp" id="kbLoggInn">' + esc(norsk("Logg inn")) + '</button>' +
          '<p class="kb-hint">' + esc(norsk("Første gang? Trykk «Har du fått en kode?» og skriv engangskoden fra Emil.")) + '</p>' +
          '<p class="kb-hint">' + esc(norsk("Glemt koden?")) + ' <a href="#" id="kbGlemt">' + esc(norsk("Be om ny engangskode")) + '</a></p>' +
        '</form>' +
        // Fane 2: engangskode eller kode fra annen enhet (som før)
        '<div class="kb-fane" id="kbKodeFane"' + (start === "kode" ? "" : " hidden") + '>' +
        '<label class="kb-etikett" for="kbKode">' + esc(norsk("Engangskode eller kode fra din andre enhet")) + '</label>' +
        '<input id="kbKode" class="kb-kode" autocomplete="off" autocapitalize="characters" spellcheck="false" maxlength="9" placeholder="XXXX-XXXX">' +
        '<p class="kb-feil" id="kbFeil" role="alert"></p>' +
        '<div class="kb-rad">' +
          '<label><span class="kb-etikett">' + esc(norsk("Navn")) + '</span><input id="kbNavn" autocomplete="name" value="' + esc(k && k.navn || "") + '"></label>' +
          '<label><span class="kb-etikett">' + esc(norsk("Firma")) + '</span><input id="kbFirma" autocomplete="organization" value="' + esc(k && k.firma || "") + '"></label>' +
        '</div>' +
        '<label class="kb-vilkar"><input type="checkbox" id="kbVilkar"> ' + esc(norsk("Jeg godtar")) +
          ' <a href="vilkar.html" target="_blank" rel="noopener">' + esc(norsk("vilkårene for bruk")) + '</a></label>' +
        '<button type="button" class="kb-las-opp" id="kbLasOpp" disabled>' + esc(norsk("Lås opp")) + '</button>' +
        '<p class="kb-personvern">' + esc(norsk("Vi lagrer navn, firma og e-post for å gi deg tilgang og kunne følge opp. Si fra til {0} hvis du vil bli slettet.", KONTAKT_EPOST)) + '</p>' +
        '</div>' +
      '</div>' +
    '</div>';
  document.body.appendChild(bak);

  const kode = $("kbKode"), knapp = $("kbLasOpp"), feil = $("kbFeil"), vilkar = $("kbVilkar");
  const velgFane = (f) => {
    $("kbFaneLogg").setAttribute("aria-selected", String(f === "logg"));
    $("kbFaneKode").setAttribute("aria-selected", String(f === "kode"));
    $("kbLogg").hidden = f !== "logg";
    $("kbKodeFane").hidden = f !== "kode";
    setTimeout(() => { const el = f === "logg" ? ($("kbBruker").value ? $("kbEgen") : $("kbBruker")) : kode; if (el) el.focus(); }, 30);
  };
  $("kbFaneLogg").onclick = () => velgFane("logg");
  $("kbFaneKode").onclick = () => velgFane("kode");
  const oppdater = () => { knapp.disabled = kode.value.replace("-", "").length !== 8 || !vilkar.checked; };
  kode.addEventListener("input", () => {
    const pos = kode.value.length;
    kode.value = formaterKode(kode.value);
    if (pos >= kode.value.length) kode.setSelectionRange(kode.value.length, kode.value.length);
    feil.textContent = "";
    oppdater();
  });
  vilkar.addEventListener("change", oppdater);
  kode.addEventListener("keydown", (e) => { if (e.key === "Enter" && !knapp.disabled) knapp.click(); });
  $("kbLukk").onclick = lukkKodeboks;
  bak.addEventListener("pointerdown", (e) => { if (e.target === bak) lukkKodeboks(); });
  document.addEventListener("keydown", escLukker, true);
  const epost = (emne, tekst) => { location.href = "mailto:" + KONTAKT_EPOST + "?subject=" + encodeURIComponent(emne) + "&body=" + encodeURIComponent(tekst); };
  $("kbBeOm").onclick = () => {
    const navn = $("kbNavn").value.trim(), firma = $("kbFirma").value.trim();
    epost("Tilgang til Storm IFC", "Hei Emil!\n\nJeg vil gjerne ha tilgang til Storm IFC.\n\n" +
      "Navn: " + navn + "\nFirma: " + firma + "\nE-post: \nTelefon: \n\nHva jeg vil bruke det til: \n");
  };
  $("kbGlemt").onclick = (e) => {
    e.preventDefault();
    epost("Glemt koden til Storm IFC", "Hei Emil!\n\nJeg har glemt den egne koden min til Storm IFC og trenger en ny engangskode.\n\nBrukernavn: " + $("kbBruker").value.trim() + "\n");
  };
  // Logg inn med brukernavn og egen kode
  $("kbLogg").onsubmit = async (e) => {
    e.preventDefault();
    const lf = $("kbLoggFeil"), lk = $("kbLoggInn");
    const bruker = $("kbBruker").value.trim(), egen = $("kbEgen").value;
    lf.textContent = "";
    if (!bruker) { $("kbBruker").focus(); return; }
    if (egen.length < 8) { lf.textContent = norsk("Koden har minst 8 tegn."); $("kbEgen").focus(); return; }
    lk.disabled = true;
    const forrige = lk.textContent; lk.textContent = norsk("Logger inn …");
    try {
      const r = await fetch(TJENESTER.worker + "/kort/logg-inn", { method: "POST", headers: { "content-type": "application/json" },
        body: JSON.stringify({ brukernavn: bruker, kode: egen, enhet: enhetsnavn() }) });
      const j = await r.json().catch(() => ({}));
      if (r.status === 429) throw new Error(j.feil || norsk("For mange forsøk. Prøv igjen om en time."));
      if (r.status === 403 && j.sperret) throw new Error(norsk("Kortet er sperret. Be Emil om en ny engangskode."));
      if (!r.ok || !j.nøkkel) throw new Error(norsk("Feil brukernavn eller kode."));
      lagreBruker(bruker.toLowerCase());
      innlogget(j);
    } catch (err) {
      lf.textContent = err && err.name !== "TypeError" ? err.message : norsk("Fikk ikke kontakt med tjenesten. Sjekk nettet og prøv igjen.");
      lk.textContent = forrige; lk.disabled = false;
    }
  };
  knapp.onclick = async () => {
    knapp.disabled = true;
    feil.textContent = "";
    const forrige = knapp.textContent;
    knapp.textContent = norsk("Låser opp …");
    try {
      const r = await fetch(TJENESTER.worker + "/kort/los-inn", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ kode: kode.value, navn: $("kbNavn").value.trim(), firma: $("kbFirma").value.trim(), vilkar: VILKAR_VERSJON, enhet: enhetsnavn() })
      });
      const j = await r.json().catch(() => ({}));
      if (r.status === 429) throw new Error(norsk("For mange forsøk. Prøv igjen om en time."));
      if (!r.ok || !j.nøkkel) throw new Error(norsk("Koden er feil, brukt eller utløpt"));
      innlogget(j);
    } catch (err) {
      feil.textContent = err && err.name !== "TypeError" ? err.message : norsk("Fikk ikke kontakt med tjenesten. Sjekk nettet og prøv igjen.");
      knapp.textContent = forrige;
      oppdater();
    }
  };
  velgFane(start);
}

// 🔐 «Velg din egen kode» (prøve A, skjerm 2): rett etter engangskoden, og én gang
// per økt for kort som ble løst inn før 03.12. «Senere» lukker. Også fra
// Innstillinger → Tilgang («Bytt egen kode»).
export function visEgenKodeBoks(bytt) {
  if ($("kodeboks")) return;
  const k = kortInfo() || {};
  const bak = document.createElement("div");
  bak.id = "kodeboks";
  bak.className = "kodeboks-bak";
  bak.innerHTML = '<form class="kodeboks kb-smal" role="dialog" aria-modal="true" id="kbEgenSkjema"><div class="kb-hoyre">' +
    '<div class="kb-hode"><h3>' + esc(bytt ? norsk("Bytt egen kode") : norsk("Velg din egen kode")) + '</h3>' +
    '<button type="button" class="kb-lukk" id="kbLukk" aria-label="' + esc(norsk("Lukk")) + '">✕</button></div>' +
    (bytt ? "" : '<p class="kb-hint">' + esc(norsk("Med din egen kode kan du logge inn på telefonen, en ny PC eller nettbrettet – uten å spørre Emil. Enhetene du alt bruker, blir værende innlogget.")) + '</p>') +
    '<label class="kb-etikett" for="kbNyBruker">' + esc(norsk("Brukernavn")) + '</label>' +
    '<input id="kbNyBruker" class="kb-felt" autocomplete="username" autocapitalize="none" spellcheck="false" value="' + esc(k.brukernavn || k.forslag || "") + '">' +
    '<p class="kb-hint">' + esc(norsk("Gjerne e-posten din. Den skriver du når du logger inn.")) + '</p>' +
    '<label class="kb-etikett" for="kbNyKode">' + esc(norsk("Egen kode (minst 8 tegn)")) + '</label>' +
    '<input id="kbNyKode" class="kb-felt" type="password" autocomplete="new-password" minlength="8">' +
    '<div class="kb-styrke" aria-hidden="true"><i id="kbStyrke"></i></div>' +
    '<label class="kb-etikett" for="kbNyKode2">' + esc(norsk("Skriv koden én gang til")) + '</label>' +
    '<input id="kbNyKode2" class="kb-felt" type="password" autocomplete="new-password">' +
    '<p class="kb-feil" id="kbEgenFeil" role="alert"></p>' +
    '<button type="submit" class="kb-las-opp" id="kbEgenLagre">' + esc(norsk("Lagre og fortsett")) + '</button>' +
    (bytt ? "" : '<button type="button" class="kb-senere" id="kbSenere">' + esc(norsk("Senere")) + '</button>') +
    '<p class="kb-personvern">' + esc(norsk("Koden lagres bare som et fingeravtrykk – heller ikke Emil kan se den. Glemt koden? Be Emil om en ny engangskode.")) + '</p>' +
    '</div></form>';
  document.body.appendChild(bak);
  settSS(EGEN_SPURT, "1");
  $("kbLukk").onclick = lukkKodeboks;
  if ($("kbSenere")) $("kbSenere").onclick = lukkKodeboks;
  document.addEventListener("keydown", escLukker, true);
  const kode = $("kbNyKode");
  kode.addEventListener("input", () => {
    const v = kode.value;
    const poeng = Math.min(4, (v.length >= 8) + (v.length >= 12) + (/[0-9]/.test(v) && /[a-zæøå]/i.test(v)) + (/[^0-9a-zæøå]/i.test(v) || /[A-ZÆØÅ]/.test(v) && /[a-zæøå]/.test(v)));
    const s = $("kbStyrke"); s.style.width = (poeng * 25) + "%"; s.style.background = poeng >= 3 ? "#2e9b4f" : poeng === 2 ? "#e0a400" : "#d23b3b";
  });
  $("kbEgenSkjema").onsubmit = async (e) => {
    e.preventDefault();
    const f = $("kbEgenFeil"), b = $("kbEgenLagre");
    const bruker = $("kbNyBruker").value.trim(), v = kode.value, v2 = $("kbNyKode2").value;
    f.textContent = "";
    if (bruker.length < 3) { f.textContent = norsk("Skriv et brukernavn (gjerne e-posten din)."); $("kbNyBruker").focus(); return; }
    if (v.length < 8) { f.textContent = norsk("Koden må ha minst 8 tegn."); kode.focus(); return; }
    if (v !== v2) { f.textContent = norsk("Kodene er ikke like."); $("kbNyKode2").focus(); return; }
    b.disabled = true;
    try {
      const r = await fetch(TJENESTER.worker + "/kort/egen-kode", { method: "POST",
        headers: { "content-type": "application/json", "x-token": tilgangsNøkkel() }, body: JSON.stringify({ brukernavn: bruker, kode: v }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.feil || norsk("Klarte ikke å lagre koden."));
      lagreBruker(j.brukernavn || bruker.toLowerCase());
      if (kortSvar) { kortSvar.harKode = true; kortSvar.brukernavn = j.brukernavn || bruker.toLowerCase(); }
      try { const s = JSON.parse(lesSS(SJEKK_KEY) || "null"); if (s) { s.harKode = true; s.brukernavn = j.brukernavn || bruker.toLowerCase(); settSS(SJEKK_KEY, JSON.stringify(s)); } } catch (_) {}
      lukkKodeboks();
      varsel(norsk("Egen kode lagret. Logg inn på andre enheter med brukernavnet {0}.", j.brukernavn || bruker.toLowerCase()));
    } catch (err) {
      f.textContent = err && err.name !== "TypeError" ? err.message : norsk("Fikk ikke kontakt med tjenesten. Sjekk nettet og prøv igjen.");
      b.disabled = false;
    }
  };
  setTimeout(() => (($("kbNyBruker").value ? kode : $("kbNyBruker"))).focus(), 30);
}

// 📱 «Logg inn på en annen enhet» (prøve A, skjerm 3): koden (10 min, én gang)
// og lista «Dine enheter», der hver enhet kan logges ut.
export async function visAnnenEnhet() {
  if ($("kodeboks")) return;
  const bak = document.createElement("div");
  bak.id = "kodeboks";
  bak.className = "kodeboks-bak";
  bak.innerHTML = '<div class="kodeboks kb-smal" role="dialog" aria-modal="true"><div class="kb-hoyre">' +
    '<div class="kb-hode"><h3>' + esc(norsk("Logg inn på en annen enhet")) + '</h3>' +
    '<button type="button" class="kb-lukk" id="kbLukk" aria-label="' + esc(norsk("Lukk")) + '">✕</button></div>' +
    '<p class="kb-hint">' + esc(norsk("Skriv denne koden på telefonen eller den andre PC-en, under «Har du fått en kode?». Denne enheten blir logget inn som før.")) + '</p>' +
    '<div class="kb-storkode" id="kbEnhetKode">…</div><p class="kb-nedtell" id="kbNedtell"></p>' +
    '<p class="kb-feil" id="kbEnhetFeil" role="alert"></p>' +
    '<div class="kb-enheter"><b>' + esc(norsk("Dine enheter")) + '</b><div id="kbEnheter"><p class="kb-hint">' + esc(norsk("Henter …")) + '</p></div></div>' +
    '</div></div>';
  document.body.appendChild(bak);
  let tikk = null;
  const lukk = () => { clearInterval(tikk); lukkKodeboks(); };
  $("kbLukk").onclick = lukk;
  bak.addEventListener("pointerdown", (e) => { if (e.target === bak) lukk(); });
  document.addEventListener("keydown", escLukker, true);
  const hdr = () => ({ "content-type": "application/json", "x-token": (lesKort() || {}).nøkkel || "" });
  try {
    const r = await fetch(TJENESTER.worker + "/kort/enhet-kode", { method: "POST", headers: hdr(), body: "{}" });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j.kode) throw new Error(j.feil || norsk("Klarte ikke å lage koden."));
    $("kbEnhetKode").textContent = j.kode;
    const slutt = Date.parse(j.utløper);
    const vis = () => {
      const ms = slutt - Date.now();
      if (!$("kbNedtell")) { clearInterval(tikk); return; }
      if (ms <= 0) { $("kbNedtell").textContent = norsk("Koden er utløpt. Lukk og åpne på nytt for en ny."); $("kbEnhetKode").classList.add("kb-utlopt"); clearInterval(tikk); return; }
      const m = Math.floor(ms / 60000), s = Math.floor(ms / 1000) % 60;
      $("kbNedtell").textContent = norsk("Virker i {0} · bare én gang", m + ":" + String(s).padStart(2, "0"));
    };
    vis(); tikk = setInterval(vis, 1000);
  } catch (err) {
    $("kbEnhetKode").textContent = "—";
    $("kbEnhetFeil").textContent = err && err.name !== "TypeError" ? err.message : norsk("Fikk ikke kontakt med tjenesten.");
  }
  const tegnEnheter = async () => {
    const el = $("kbEnheter"); if (!el) return;
    try {
      const r = await fetch(TJENESTER.worker + "/kort/enheter", { headers: hdr() });
      const j = await r.json();
      const dag = (d) => { if (!d) return ""; const i = new Date().toISOString().slice(0, 10); if (d.slice(0, 10) === i) return norsk("i dag");
        const g = new Date(Date.now() - 864e5).toISOString().slice(0, 10); if (d.slice(0, 10) === g) return norsk("i går");
        const x = new Date(d); return isNaN(x) ? "" : String(x.getDate()).padStart(2, "0") + "." + String(x.getMonth() + 1).padStart(2, "0"); };
      el.innerHTML = (j.enheter || []).map(e => '<div class="kb-enhet"><span>' + esc(e.navn) + (e.denne ? ' <i>(' + esc(norsk("denne")) + ')</i>' : "") + '</span><span>' + esc(dag(e.sistBrukt || e.laget)) +
        ' <button type="button" class="kb-lenke" data-ut="' + esc(e.id) + '">' + esc(norsk("Logg ut")) + '</button></span></div>').join("") ||
        '<p class="kb-hint">' + esc(norsk("Ingen andre enheter.")) + '</p>';
      el.querySelectorAll("[data-ut]").forEach(b => b.onclick = async () => {
        const denne = (j.enheter || []).find(x => x.id === b.dataset.ut && x.denne);
        if (!await bekreft(denne ? norsk("Logge ut denne enheten? Du må logge inn igjen med egen kode eller en kode.") : norsk("Logge ut «{0}»?", b.closest(".kb-enhet").firstChild.textContent))) return;
        const r2 = await fetch(TJENESTER.worker + "/kort/logg-ut-enhet", { method: "POST", headers: hdr(), body: JSON.stringify({ id: b.dataset.ut }) });
        if (!r2.ok) { varsel(norsk("Klarte ikke å logge ut enheten.")); return; }
        if (denne) { fjernKort(); location.reload(); return; }
        tegnEnheter();
      });
    } catch (_) { el.innerHTML = '<p class="kb-hint">' + esc(norsk("Fikk ikke hentet enhetene.")) + '</p>'; }
  };
  tegnEnheter();
}

// Nye vilkår siden kortet ble løst inn: vis dem og be om «Godta».
function visVilkarBoks() {
  if ($("kodeboks")) return;
  const bak = document.createElement("div");
  bak.id = "kodeboks";
  bak.className = "kodeboks-bak";
  bak.innerHTML = '<div class="kodeboks kb-smal" role="dialog" aria-modal="true">' +
    '<div class="kb-hoyre"><div class="kb-hode"><h3>' + esc(norsk("Vilkårene er oppdatert")) + '</h3>' +
    '<button type="button" class="kb-lukk" id="kbLukk" aria-label="' + esc(norsk("Lukk")) + '">✕</button></div>' +
    '<p>' + esc(norsk("Les vilkårene for bruk (versjon {0}) og godta dem for å bruke de låste verktøyene igjen.", VILKAR_VERSJON)) + '</p>' +
    '<p><a href="vilkar.html" target="_blank" rel="noopener">' + esc(norsk("Les vilkårene for bruk")) + '</a></p>' +
    '<p class="kb-feil" id="kbFeil"></p>' +
    '<button type="button" class="kb-las-opp" id="kbGodta">' + esc(norsk("Godta")) + '</button></div></div>';
  document.body.appendChild(bak);
  $("kbLukk").onclick = lukkKodeboks;
  document.addEventListener("keydown", escLukker, true);
  $("kbGodta").onclick = async () => {
    const k = lesKort();
    try {
      const r = await fetch(TJENESTER.worker + "/kort/godta-vilkar", { method: "POST",
        headers: { "content-type": "application/json", "x-token": k ? k.nøkkel : "" },
        body: JSON.stringify({ vilkar: VILKAR_VERSJON }) });
      if (!r.ok) throw new Error("HTTP " + r.status);
      fjernSS(SJEKK_KEY);
      location.reload();
    } catch (err) {
      $("kbFeil").textContent = norsk("Klarte ikke å lagre: ") + err.message;
    }
  };
}

// ---------- Hengelåsene ----------
function erLåstKnapp(b) {
  if (!b) return false;
  if (b.id && LÅSTE_KNAPPER.includes(b.id)) return true;
  return !!(b.dataset && b.dataset.velg && LÅSTE_GRUPPER.includes(b.dataset.velg));
}

function merkLås(b) {
  if (!b || b.classList.contains("laast")) return;
  b.classList.add("laast");
  // Ikke aria-disabled: knappen VIRKER — den åpner kodeboksen.
  const s = document.createElement("span");
  s.className = "laas-ikon";
  s.setAttribute("aria-hidden", "true");
  s.innerHTML = ikon("laas");
  b.appendChild(s);
}

function merkAlleLåste() {
  LÅSTE_KNAPPER.forEach(id => merkLås($(id)));
  document.querySelectorAll("#verktoygrupper button[data-velg]").forEach(b => { if (erLåstKnapp(b)) merkLås(b); });
}

// Fanger trykket FØR knappens egne lyttere (capture-fasen). Gjelder også
// hurtigtastene og hjelpekortene, som trykker knappene med .click().
function fangLåsteTrykk(e) {
  if (harKort()) return;
  const b = e.target && e.target.closest ? e.target.closest("button") : null;
  if (!erLåstKnapp(b)) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  krevKort();
}

// ---------- Merkelappen og Admin-knappen i toppbaren ----------
function byggToppknapper() {
  const topp = $("topbar");
  if (!topp) return;
  const foran = $("btnInnlogging");
  const sett = (el) => { if (foran && foran.parentNode === topp) topp.insertBefore(el, foran); else topp.appendChild(el); };
  if (!harKort() && !$("btnGratis")) {
    const g = document.createElement("button");
    g.id = "btnGratis";
    g.className = "gratis-merke";
    g.title = norsk("Du bruker gratisversjonen — trykk for å låse opp med kode");
    g.textContent = norsk("Gratisversjon");
    g.onclick = () => visKodeboks();
    sett(g);
  }
  oppdaterAdminKnapp();
}

export function oppdaterAdminKnapp(antallVenter) {
  const topp = $("topbar");
  if (!topp) return;
  let a = $("btnAdmin");
  if (!erAdmin() && !erFirmaAdmin()) { if (a) a.remove(); return; }
  if (!a) {
    a = document.createElement("button");
    a.id = "btnAdmin";
    a.className = "admin-knapp";
    a.title = norsk("Adminpanel: koder, godkjenning og brukere");
    a.innerHTML = ikon("skjold") + "<span class='btn-t'>Admin</span><span class='admin-tall' hidden></span>";
    a.onclick = åpneAdmin;
    const foran = $("btnInnlogging");
    if (foran && foran.parentNode === topp) topp.insertBefore(a, foran); else topp.appendChild(a);
  }
  if (antallVenter != null) {
    const tall = a.querySelector(".admin-tall");
    tall.textContent = antallVenter;
    tall.hidden = !antallVenter;
  }
}

// 🛡 v28.22: firma-admin (rollen fra /sp/meg) får sitt eget adminpanel med
// Microsoft-innlogging – Brukere og Byggeplass-prosjekter i eget selskap.
// ADMIN_TOKEN (Emil) går alltid foran.
export function erFirmaAdmin() { return !!(S.meg && S.meg.kan && S.meg.kan.firmaadmin && S.meg.rolle === "firmaadmin"); }
async function åpneAdmin() {
  if (!erAdmin() && erFirmaAdmin()) {
    try { (await import("./admin-firma.js")).visFirmaAdmin(); }
    catch (err) { console.error(err); varsel(norsk("Klarte ikke å åpne adminpanelet: ") + err.message); }
    return;
  }
  if (!erAdmin()) return;
  try {
    const m = await import("./admin.js");
    m.visAdmin();
  } catch (err) {
    console.error(err);
    varsel(norsk("Klarte ikke å åpne adminpanelet: ") + err.message);
  }
}

// Antall som venter (det røde tallet på Admin-knappen), uten å laste admin.js
async function hentVenterAntall() {
  if (!erAdmin()) return;
  try {
    const r = await fetch(TJENESTER.worker + "/admin/venter", { headers: { "x-token": adminNøkkel() } });
    if (r.ok) oppdaterAdminKnapp((await r.json()).length);
    else if (r.status === 403) { glemAdminNøkkel(); oppdaterAdminKnapp(); }
  } catch (_) {}
}

// ---------- 15 minutter uten aktivitet → admin logges ut ----------
let sistAktiv = Date.now();
function følgAktivitet() {
  const merk = () => { sistAktiv = Date.now(); };
  ["pointerdown", "keydown", "wheel", "touchstart"].forEach(h => document.addEventListener(h, merk, { passive: true, capture: true }));
  setInterval(() => {
    if (erAdmin() && Date.now() - sistAktiv > ADMIN_TIDSAVBRUDD) loggUtAdmin(norsk("Logget ut av admin etter 15 minutter uten aktivitet."));
  }, 30000);
  nettTimer(hentVenterAntall, 120000);   // O3: ikke når fanen er skjult
}

export function loggUtAdmin(melding) {
  glemAdminNøkkel();
  const p = $("adminPanel");
  if (p) p.remove();
  oppdaterAdminKnapp();
  if (melding) varsel(melding);
}

// ---------- Innstillinger → Tilgang ----------
// Settes inn via S.prosjektinfoHtml (ui.js kaller den), så ui.js — som også
// lastes av bygg.html — ikke trenger å endres. Prosjektinfo vises bare med kort.
function tilgangHtml() {
  const k = kortInfo();
  let html = '<h4>' + esc(norsk("Tilgang")) + '</h4>';
  if (tilstand === "ok" && k) {
    const ms = /^ms1\./.test((lesKort() || {}).nøkkel || "");
    html += '<div class="set-row"><span class="n">' + esc(norsk("Kortet tilhører")) + '</span><span>' +
      esc(k.navn || "") + (k.firma ? " · " + esc(k.firma) : "") + '</span></div>' +
      (ms ? "" : '<div class="set-row"><span class="n">' + esc(norsk("Brukernavn")) + '</span><span>' + (k.harKode ? esc(k.brukernavn || "") : '<i>' + esc(norsk("ingen egen kode ennå")) + '</i>') + '</span></div>') +
      '<div class="prop-actions">' + (ms ? "" :
        '<button id="tgAnnen" class="primary">' + ikon("person") + ' ' + esc(norsk("Logg inn på en annen enhet")) + '</button>' +
        '<button id="tgEgen">' + ikon("nokkel") + ' ' + esc(k.harKode ? norsk("Bytt egen kode") : norsk("Velg egen kode")) + '</button>') +
        '<button id="tgFjern">' + esc(norsk("Logg ut denne enheten")) + '</button></div>';
  } else if (erAdmin() || document.body.classList.contains("har-kort")) {
    // Åpent uten eget kort: enten admin-nøkkelen nå, eller admin-nøkkelen
    // som ble logget ut etter 15 min (verktøyene er lastet og står åpne til
    // siden lastes på nytt — vi laster ikke om selv, det kan koste ulagret arbeid).
    html += '<p style="font-size:12px; margin:0 0 6px; color:' + (erAdmin() ? 'var(--ok)">' + ikon("skjold") + ' ' +
        esc(norsk("Åpnet med admin-nøkkelen. Alle verktøy er tilgjengelige i denne fanen.")) :
        'var(--warn)">' + esc(norsk("Admin-nøkkelen er logget ut. Verktøyene er åpne til siden lastes på nytt."))) + '</p>' +
      '<p style="color:var(--muted); font-size:11px; margin:0 0 6px">' +
        esc(norsk("Uten eget kort låses verktøyene igjen når fanen lukkes. Løs inn en Storm-kode for å bli husket på denne PC-en.")) + '</p>' +
      '<div class="prop-actions"><button id="tgLasOpp">' + ikon("nokkel") + ' ' + esc(norsk("Løs inn eget kort")) + '</button></div>';
  } else {
    html += '<p style="color:var(--muted); font-size:12px; margin:0 0 6px">' +
      esc(tilstand === "sperret" ? norsk("Kortet på denne PC-en er sperret.") :
          tilstand === "vilkar" ? norsk("Vilkårene er oppdatert og må godtas.") :
          norsk("Gratisversjon: måling, visning, søk og markeringer.")) + '</p>' +
      '<div class="prop-actions"><button id="tgLasOpp" class="primary">' + ikon("laas") + ' ' + esc(tilstand === "vilkar" ? norsk("Les og godta vilkårene") : norsk("Lås opp med kode")) + '</button>' +
      (lesKort() ? '<button id="tgFjern">' + esc(norsk("Fjern kortet fra denne PC-en")) + '</button>' : "") + '</div>';
  }
  html += '<details' + (erAdmin() ? " open" : "") + '><summary><span style="font-size:12px">' + esc(norsk("Administrator")) + '</span></summary>';
  if (erAdmin()) {
    html += '<p style="font-size:12px; color:var(--ok); margin:6px 0">' + ikon("skjold") + ' ' + esc(norsk("Admin-nøkkelen er aktiv i denne fanen. Logges ut etter 15 minutter uten aktivitet.")) + '</p>' +
      '<div class="prop-actions"><button id="tgAdminUt">' + esc(norsk("Logg ut av admin")) + '</button></div>';
  } else {
    html += '<div class="set-row" style="gap:6px"><input type="password" id="tgAdmin" autocomplete="off" placeholder="ADMIN_TOKEN" style="flex:1; min-width:0">' +
      '<button id="tgAdminInn">' + esc(norsk("Bruk")) + '</button></div>' +
      '<p class="kb-feil" id="tgAdminFeil"></p>';
  }
  html += '</details>';
  return html;
}

function koblTilgang() {
  if ($("tgLasOpp")) $("tgLasOpp").onclick = () => { if (tilstand === "vilkar") visVilkarBoks(); else visKodeboks(); };
  if ($("tgAnnen")) $("tgAnnen").onclick = () => visAnnenEnhet();
  if ($("tgEgen")) $("tgEgen").onclick = () => visEgenKodeBoks(!!(kortInfo() || {}).harKode);
  if ($("tgFjern")) $("tgFjern").onclick = async () => {
    const harKode = !!(kortInfo() || {}).harKode;
    if (!await bekreft(harKode ? norsk("Logge ut denne enheten? Du logger inn igjen med brukernavn og egen kode.")
      : norsk("Logge ut denne enheten? Du har ingen egen kode ennå, så du trenger en ny kode for å låse opp igjen."))) return;
    // Workeren glemmer enheten (de andre enhetene blir stående)
    const k = lesKort(), j = kortSvar || {};
    if (k && !/^ms1\./.test(k.nøkkel)) {
      try { await fetch(TJENESTER.worker + "/kort/logg-ut-enhet", { method: "POST", headers: { "content-type": "application/json", "x-token": k.nøkkel }, body: JSON.stringify({ id: j.enhet || "hoved" }) }); } catch (_) {}
    }
    fjernKort();
    location.reload();
  };
  if ($("tgAdminUt")) $("tgAdminUt").onclick = () => { loggUtAdmin(); location.reload(); };
  if ($("tgAdminInn")) $("tgAdminInn").onclick = async () => {
    const v = ($("tgAdmin").value || "").trim();
    const feil = $("tgAdminFeil");
    if (!v) return;
    try {
      const r = await fetch(TJENESTER.worker + "/admin/tall", { headers: { "x-token": v } });
      if (r.status === 429) throw new Error(norsk("For mange forsøk. Prøv igjen om en time."));
      if (!r.ok) throw new Error(norsk("Nøkkelen ble ikke godtatt."));
      settAdminNøkkel(v);
      // Last på nytt: med admin-nøkkelen lastes også de låste verktøyene
      location.reload();
    } catch (err) {
      feil.textContent = err && err.name !== "TypeError" ? err.message : norsk("Fikk ikke kontakt med tjenesten.");
    }
  };
}

function koblInnstillinger() {
  const html = S.prosjektinfoHtml, kobl = S.koblProsjektinfo;
  S.prosjektinfoHtml = () => tilgangHtml() + (harKort() && html ? html() : "");
  S.koblProsjektinfo = () => { koblTilgang(); if (harKort() && kobl) kobl(); };
}

// ---------- Kalles av main.js når ALLE moduler er lastet ----------
export function startTilgang() {
  koblInnstillinger();
  byggToppknapper();
  følgAktivitet();
  if (erAdmin()) hentVenterAntall();
  if (harKort()) {
    document.body.classList.add("har-kort");
    // v28.4: kort uten egen kode → «Velg din egen kode» én gang per økt (ikke admin, ikke Microsoft i Storm Prosjekter)
    const ks = kortSvar, kn = lesKort();
    if (tilstand === "ok" && ks && ks.harKode === false && kn && !/^ms1\./.test(kn.nøkkel) && !lesSS(EGEN_SPURT)) setTimeout(() => visEgenKodeBoks(false), 600);
    return;
  }
  document.body.classList.add("gratisversjon");
  document.addEventListener("click", fangLåsteTrykk, true);
  merkAlleLåste();
  // Gruppeknappene bygges av verktoygrupper.js (lastes via ui.js) — de finnes
  // nå. Uten kort starter vi i Måleverktøy (byggeplanen 3b).
  const mal = document.querySelector('#verktoygrupper button[data-velg="mal"]');
  const valgt = document.querySelector("#verktoygrupper button.active");
  if (mal && (!valgt || LÅSTE_GRUPPER.includes(valgt.dataset.velg) || valgt.dataset.velg === "info")) mal.click();
  // Knapper som bygges senere (f.eks. Historikk) får låsen når de dukker opp
  if (typeof MutationObserver !== "undefined") {
    let venter = false;
    new MutationObserver(() => {
      if (venter) return;
      venter = true;
      Promise.resolve().then(() => { venter = false; merkAlleLåste(); });
    }).observe(document.body, { childList: true, subtree: true });
  }
}
