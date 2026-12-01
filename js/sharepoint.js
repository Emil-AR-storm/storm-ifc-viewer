// Microsoft Graph: innlogging og modellbibliotek fra SharePoint.
import { $, på, S, esc, ikon, loadingEl, loadingText, lukkPaneler } from "./state.js";
import { t } from "./i18n.js";
import { LETT } from "./lett.js";
import { afterLoad, clearLoadFlag, ifcReady, loadGlb, loadModel, offerLightRetry, setLoadFlag } from "./ifc.js";
import { varsel } from "./varsel.js";
import { bekreft } from "./sporsmal.js";
import * as LS from "./lagring-status.js";
import { idHent, idLagre, installer as installerGrafVent } from "./graf-vent.js";
installerGrafVent();   // 2.3: 429/503 → vent og prøv igjen (alle Graph-kall)

// ---------- SharePoint-bibliotek (Microsoft Graph) ----------
export const SP = {
  clientId: "4470b31d-c68d-4c64-a3b1-c450c47c292a",  // app-registrering: Storm IFC-Viewer
  tenantId: "4daa24b2-8144-4c77-b00d-5a91bf914e73",  // Storm Entreprenør AS
  hostname: "stormentrepreno.sharepoint.com",        // SharePoint-adressen
  sitePath: "/sites/StormProsjektTegninger",         // området med modellene
  folder: "IFC-modeller",                            // mappe i Dokumenter-biblioteket
  // 💾 lette kopier (.glb). AVLEDET av folder, ikke skrevet ut – ellers peker
  // den mot Storms egen mappe hos en kunde som kaller biblioteksrota noe annet.
  // Getter og ikke konstant, så den også følger med hvis folder settes ved kjøring.
  get lightFolder() { return this.folder + "/Lette kopier"; }
};

// Biblioteket har to faner, så fulle modeller og lette kopier ikke ligger i
// samme liste. Filtypen bestemmer hvilken fane en fil hører til – en .glb som
// ligger løst i hovedmappa vises derfor under 🪶 Lette kopier, med en merknad.
export const LIB_FANER = [
  { key: "full", tittel: "Modeller", ikonNavn: "boks", mappe: () => SP.folder, filtype: /\.ifc$/i },
  { key: "lett", tittel: "Lette kopier", ikonNavn: "lav", mappe: () => SP.lightFolder, filtype: /\.glb$/i }
];

export const GRAPH = "https://graph.microsoft.com/v1.0";

const SP_SCOPES = ["Sites.Read.All", "Files.Read.All", "Files.ReadWrite.All"];

// 19.11: e-posten til sist innloggede konto huskes som HINT (localStorage),
// så en ny fane kan logge inn stille ved oppstart. Bare adressen – ingen token
// eller hemmelighet; selve innloggingen ligger fortsatt i sessionStorage
// (sikkerhetsrunden 19.10).
export const SIST_KONTO = "storm-ifc-sist-konto";
function settKonto(konto) {
  S.msalApp.setActiveAccount(konto);
  if (konto && konto.username) { try { localStorage.setItem(SIST_KONTO, String(konto.username).toLowerCase().slice(0, 120)); } catch (_) {} }
}
export function glemSistKonto() { try { localStorage.removeItem(SIST_KONTO); } catch (_) {} }

async function msalInit() {
  if (S.msalApp) return S.msalApp;
  if (!window.msal) throw new Error(t("Innloggings-biblioteket (MSAL) lastet ikke – sjekk nettforbindelsen"));
  S.msalApp = new msal.PublicClientApplication({
    auth: {
      clientId: SP.clientId,
      authority: "https://login.microsoftonline.com/" + SP.tenantId,
      redirectUri: location.origin + location.pathname
    },
    // 🛡 sessionStorage, ikke localStorage (sikkerhetsrunden 19.10): da ligger
    // innloggingen (også refresh-tokenet) bare i DENNE fanen og forsvinner når
    // den lukkes. Et skript som skulle snike seg inn i en annen fane får ikke
    // tak i den. Prisen: en ny fane må logge inn på nytt — som regel stille,
    // uten at brukeren merker noe, fordi Microsoft-økta fortsatt lever.
    cache: { cacheLocation: "sessionStorage", storeAuthStateInCookie: false }
  });
  await S.msalApp.initialize();
  const res = await S.msalApp.handleRedirectPromise();
  if (res && res.account) settKonto(res.account);
  else {
    const accs = S.msalApp.getAllAccounts();
    if (accs.length) settKonto(accs[0]);
  }
  // 19.11 (BYGGEPLAN-Storm-IFC-stille-innlogging-felles-innstillinger): ny fane
  // = tom sessionStorage = ingen konto. Da kom språk, tema og oppsett først når
  // en modell ble åpnet. Nå prøves en STILLE innlogging (skjult ramme mot
  // Microsoft-økta) med den husket e-posten. Aldri vindu, aldri omdirigering.
  // Feiler den (f.eks. blokkerte tredjeparts informasjonskapsler), er alt som før.
  if (!S.msalApp.getActiveAccount() && !LETT && !iRamme) {
    let hint = null; try { hint = localStorage.getItem(SIST_KONTO); } catch (_) {}
    if (hint) {
      try {
        const r = await S.msalApp.ssoSilent({ scopes: SP_SCOPES, loginHint: hint });
        if (r && r.account) settKonto(r.account);
      } catch (e) { console.info("Stille innlogging gikk ikke:", (e && (e.errorCode || e.message)) || e); }
    }
  }
  // Er vi logget inn? Hent brukerens personlige oppsett fra SharePoint.
  if (S.msalApp.getActiveAccount() && S.onSignedIn) S.onSignedIn();
  // 🟢/🔴 Prikken i toppbaren. Ikke await: den skal ikke holde igjen
  // biblioteket eller markeringene som venter på msalInit.
  sjekkInnlogging();
  // Kom vi nettopp tilbake fra innlogging? Fortsett der brukeren var.
  if (S.msalApp.getActiveAccount()) {
    const after = sessionStorage.getItem("storm-ifc-open-lib");
    if (after) {
      sessionStorage.removeItem("storm-ifc-open-lib");
      if (after === "markeringer") $("commentPanel").classList.add("open");
      // «ingen»: innloggingen ble startet fra prikken i toppbaren. Da var det
      // bare innloggingen hun ville ha — ikke å få Biblioteket i fanget.
      else if (after !== "ingen") openLibrary();
    }
  }
  return S.msalApp;
}

// ---------- Popup eller omdirigering? ----------
// Omdirigering sender hele siden til Microsoft og tilbake igjen – da må
// modellen åpnes på nytt, og brukeren mister det hun holdt på med. Popup gjør
// det samme i et lite vindu som lukker seg selv, så siden aldri forlates.
//
// Popup krever at vinduet åpnes rett fra et museklikk. Alle stedene vi ber om
// token er knappetrykk, så det holder. På telefon er popup upålitelig (Safari
// og innebygde nettlesere i Teams/Outlook blokkerer den), og der er omdirigering
// fortsatt riktig – siden lastes uansett raskt på nytt på en liten skjerm.
export function brukPopup() {
  try {
    if (!window.open) return false;
    if (window.innerWidth <= 640) return false;
    // grovt, men treffer: en skjerm uten presis peker er en berøringsskjerm
    if (window.matchMedia && !window.matchMedia("(pointer: fine)").matches) return false;
    return true;
  } catch(_) { return false; }
}

// Brukeren lukket vinduet selv – da skal vi IKKE sende henne videre til en
// omdirigering. Det ville vært å overstyre et nei.
// Blokkert popup (popup_window_error, empty_window_error) treffer IKKE her –
// det er ikke et nei fra brukeren, og da skal vi prøve omdirigering i stedet.
export function avbruttAvBruker(err) {
  const kode = String((err && (err.errorCode || err.message)) || "");
  return /user_cancelled|user_canceled|access_denied/i.test(kode);
}

// Henter token med popup, og faller tilbake til omdirigering hvis popup ikke
// går. `metode` er "login" (ingen konto ennå) eller "token" (ny tillatelse).
// 🖼 Inne i en ramme (Storm Prosjekter) nekter MSAL omdirigering
// («redirect_in_iframe», Emil 10.11). Der prøves bare popup, og går ikke det,
// gir vi null – innebygd.js viser da en knapp, så popupen kommer fra et klikk.
const iRamme = (() => { try { return window.top !== window.self; } catch (_) { return true; } })();
async function loggInn(scopes, o, metode) {
  if (iRamme) {
    try {
      const r = metode === "login" || !S.msalApp.getActiveAccount()
        ? await S.msalApp.loginPopup({ scopes, loginHint: S.msHint || undefined })
        : await S.msalApp.acquireTokenPopup({ scopes, account: S.msalApp.getActiveAccount() });
      if (r && r.account) { settKonto(r.account); visInnlogging("inne", r.account); }
      const tk = r && r.accessToken;
      if (tk && String(tk).trim()) return tk;
    } catch (err) {
      console.warn("Innlogging i rammen gikk ikke (trenger et klikk):", (err && (err.errorCode || err.message)) || err);
    }
    return null;   // aldri omdirigering i en ramme
  }
  if (brukPopup()) {
    try {
      const r = metode === "login"
        ? await S.msalApp.loginPopup({ scopes })
        : await S.msalApp.acquireTokenPopup({ scopes, account: S.msalApp.getActiveAccount() });
      if (r && r.account) settKonto(r.account);
      if (metode === "login" && S.onSignedIn) S.onSignedIn();
      if (r && r.account) visInnlogging("inne", r.account);
      const tk = r && r.accessToken;
      if (tk && String(tk).trim()) return tk;      // ← kalleren fortsetter med én gang
    } catch (err) {
      if (avbruttAvBruker(err)) return null;
      console.warn("Popup-innlogging gikk ikke, faller tilbake til omdirigering:", (err && err.message) || err);
    }
  }
  // Omdirigering: her forlater vi siden, så nå er advarselen på sin plass
  if (o.confirmFirst && !await bekreft(typeof o.confirmFirst === "function" ? o.confirmFirst() : o.confirmFirst)) return null;
  sessionStorage.setItem("storm-ifc-open-lib", o.after || "lib");
  if (metode === "login") await S.msalApp.loginRedirect({ scopes });
  else await S.msalApp.acquireTokenRedirect({ scopes });
  return null;
}

// Token for et vilkårlig sett Graph-tillatelser. Egne scope-sett gir
// «inkrementell samtykke»: brukeren spør bare om Planner-tilgang den dagen
// hun faktisk lager en Planner-oppgave.
//   silent: true  → gir null i stedet for å be brukeren logge inn
//   after: "lib" | "markeringer" → hva som skal åpnes hvis vi MÅ omdirigere
export async function graphToken(scopes, opts) {
  const o = opts || {};
  await msalInit();
  let account = S.msalApp.getActiveAccount();
  // 🖼 Innebygd: e-posten fra Storm Prosjekter gir stille innlogging (ssoSilent)
  // også når beviset fra en tidligere økt slapp oss forbi selve innloggingen.
  // Prøves én gang per hint – et mislykket ssoSilent kan ta sekunder.
  if (!account && S.msHint && S.msHintPrøvd !== S.msHint) {
    S.msHintPrøvd = S.msHint;
    try {
      const r = await S.msalApp.ssoSilent({ scopes, loginHint: S.msHint });
      if (r && r.account) { settKonto(r.account); visInnlogging("inne", r.account); account = r.account; }
    } catch (err) { console.info("ssoSilent mot SharePoint gikk ikke (" + ((err && (err.errorCode || err.message)) || err) + ")"); }
  }
  if (!account) {
    if (o.silent) return null;
    return loggInn(scopes, o, "login");
  }
  try {
    const t = (await S.msalApp.acquireTokenSilent({ scopes, account })).accessToken;
    // MSAL kan svare med tom streng når en hurtigbufret oppføring er utløpt.
    // Da må vi be om nytt token, ikke sende et tomt.
    if (t && String(t).trim()) { visInnlogging("inne", account); return t; }
    console.warn("MSAL ga tomt token for " + scopes.join(", ") + " – ber om nytt");
    if (o.silent) return null;
    return loggInn(scopes, o, "token");
  } catch (_) {
    if (o.silent) return null;
    return loggInn(scopes, o, "token");
  }
}

// LETTMODUS (bygg.html): aldri start innlogging. Dette er den ENESTE linja
// i hele kodebasen som starter MSAL av seg selv – den gates, ikke fjernes.
if (!LETT && !SP.clientId.startsWith("FYLL")) msalInit().catch(() => { visInnlogging("feil"); });

// 🖼 Microsoft ID-token til /kort/ms-inn (innebygd modus, v21). Workeren
// sjekker det mot Storm IFC sin app-registrering og kortlista.
//   stille: true → aldri vindu; null hvis ingen er logget inn
//   velgKonto: true → Microsoft spør hvilken konto (etter «ikke tilgang»)
// fersk henting (forceRefresh): et ID-token lever en time, og et gammelt fra
// hurtigbufferen ville blitt avvist av Workeren.
export async function msIdToken(o) {
  const v = o || {};
  await msalInit();
  const konto = S.msalApp.getActiveAccount();
  if (konto && !v.velgKonto) {
    try {
      const r = await S.msalApp.acquireTokenSilent({ scopes: SP_SCOPES, account: konto, forceRefresh: true });
      if (r && r.idToken) { visInnlogging("inne", konto); return r.idToken; }
    } catch (_) { /* må logge inn på nytt */ }
  }
  if (v.stille) return null;
  if (brukPopup() || v.popup) {
    // 🖼 B3: loginHint = e-posten fra Storm Prosjekter, så kontoen er ferdig valgt.
    const r = await S.msalApp.loginPopup({ scopes: SP_SCOPES, prompt: v.velgKonto ? "select_account" : undefined,
      loginHint: v.velgKonto ? undefined : (v.loginHint || undefined) });
    if (r && r.account) { settKonto(r.account); visInnlogging("inne", r.account); }
    return (r && r.idToken) || null;
  }
  // Telefon i egen fane: omdirigering. Siden lastes på nytt, og den stille
  // veien over henter tokenet. «ingen»: ikke åpne Biblioteket etterpå.
  sessionStorage.setItem("storm-ifc-open-lib", "ingen");
  await S.msalApp.loginRedirect({ scopes: SP_SCOPES });
  return null;
}

// 🖼 B3: stille innlogging med hint (ssoSilent) — ingen vinduer. Virker når
// nettleseren slipper Microsoft-informasjonskapselen gjennom i rammen (Edge og
// Chrome som regel). Gir ID-tokenet, eller null når det trengs et klikk.
export async function msSsoStille(loginHint) {
  if (!loginHint) return null;
  await msalInit();
  try {
    const r = await S.msalApp.ssoSilent({ scopes: SP_SCOPES, loginHint });
    if (r && r.account) { settKonto(r.account); visInnlogging("inne", r.account); }
    return (r && r.idToken) || null;
  } catch (err) {
    console.info("ssoSilent gikk ikke (" + ((err && (err.errorCode || err.message)) || err) + ") – viser «Fortsett».");
    return null;
  }
}

export async function spToken() {
  return graphToken(SP_SCOPES, { after: "lib" });
}

// Stille token-henting: brukes av bakgrunns-synk (delte markeringer).
// Sender ALDRI brukeren til innlogging – gir null hvis vi ikke er logget inn.
export async function spTokenSilent() {
  return graphToken(SP_SCOPES, { silent: true });
}

// ═══════════════ 🟢/🔴 INNLOGGINGSPRIKKEN I TOPPBAREN ═══════════════
// Biblioteket, delte markeringer, Planner og lagring av terreng og rigg virker
// bare når brukeren er logget inn mot SharePoint. Før dette sto det ingen
// steder om hun var det — hun fant det ut først når noe ikke ble lagret
// (Emil 30.09.2026). Prikken svarer på det med ett blikk: grønn = logget inn,
// rød = ikke logget inn. Trykk på rød logger inn, trykk på grønn viser hvem.
//
// HVORFOR EN GRÅ TILSTAND I TILLEGG: MSAL trenger et øyeblikk på å lese
// innloggingen fra nettleseren. Startet prikken rød, ville den blinket rødt →
// grønt på hver eneste sidelasting for alle som ER logget inn — og rødt betyr
// «noe er galt». Grå betyr «sjekker», og varer til MSAL har svart.
//
// HVORFOR BARE SP-SCOPENE AVGJØR RØDT: et Planner-token kan mangle fordi
// brukeren ikke har gitt Planner-tillatelse ennå. Det er ikke det samme som å
// være logget ut, og skal ikke gjøre prikken rød. Et token som KOM, uansett
// scope, beviser derimot at hun er innlogget — derfor grønt fra graphToken.

// Ren logikk (testes uten nettleser).
//   msalLastet: false når innloggings-biblioteket ikke kom (nett, blokkert CDN)
//   konto:      aktiv MSAL-konto eller null
//   tokenOk:    true/false fra et stille SP-token, null = ikke sjekket ennå
export function innloggingTilstand(o) {
  const v = o || {};
  if (v.msalLastet === false) return "feil";
  if (!v.konto) return "ute";
  if (v.tokenOk === false) return "utlopt";
  if (v.tokenOk === true) return "inne";
  return "sjekker";
}

// Er prikken grønn? Bare «inne» — alt annet betyr at SharePoint-funksjonene
// ikke vil virke nå.
export function erInnlogget(tilstand) { return tilstand === "inne"; }

export function kontoNavn(konto) {
  if (!konto) return "";
  const navn = String(konto.name || "").trim();
  const bruker = String(konto.username || "").trim();
  if (navn && bruker && navn !== bruker) return navn + " (" + bruker + ")";
  return navn || bruker;
}

export function innloggingTekst(tilstand, konto) {
  switch (tilstand) {
    case "inne": return t("Logget inn som {0}. Bibliotek, delte markeringer og lagring i SharePoint virker.", kontoNavn(konto));
    case "utlopt": return t("Innloggingen er utløpt. Trykk for å logge inn igjen — ellers blir ingenting lagret i SharePoint.");
    case "feil": return t("Innloggingen kunne ikke startes (sjekk nettforbindelsen). Bibliotek, delte markeringer og lagring i SharePoint virker ikke nå.");
    case "sjekker": return t("Sjekker innloggingen …");
    default: return t("Ikke logget inn. Trykk for å logge inn med Microsoft-kontoen — Bibliotek, delte markeringer og lagring i SharePoint krever det.");
  }
}

let innNå = "sjekker";
let innKonto = null;

export function innloggingNå() { return { tilstand: innNå, konto: innKonto }; }

export function visInnlogging(tilstand, konto) {
  innNå = tilstand || "ute";
  innKonto = konto || null;
  S.innlogging = innNå;
  const k = $("btnInnlogging");
  if (!k) return;
  k.dataset.tilstand = innNå;
  const tekst = innloggingTekst(innNå, innKonto);
  k.title = tekst;
  k.setAttribute("aria-label", tekst);
  const info = $("innloggingInfo");
  if (info && info.classList.contains("open")) tegnInfo();
}

// Stille sjekk: leser innloggingen uten å sende brukeren noe sted.
export async function sjekkInnlogging() {
  if (LETT) return innNå;
  if (!window.msal) { visInnlogging("feil"); return innNå; }
  const konto = S.msalApp && S.msalApp.getActiveAccount();
  if (!konto) { visInnlogging("ute"); return innNå; }
  let tokenOk = false;
  try { tokenOk = !!(await spTokenSilent()); } catch (_) { tokenOk = false; }
  visInnlogging(innloggingTilstand({ msalLastet: true, konto, tokenOk }), konto);
  return innNå;
}

S.tegnInnloggingInfo = () => tegnInfo();
function tegnInfo() {
  const info = $("innloggingInfo");
  if (!info) return;
  // ☁ 6C (Emil 03.11): under hvem som er logget inn — lagringen per verktøy
  const liste = LS.liste();
  const farge = { ok: "var(--ok)", lagrer: "#d97706", feil: "var(--danger)", lokal: "#d97706" };
  info.innerHTML = '<div class="innlogging-topp"><span class="innlogging-prikk" data-tilstand="' + esc(innNå) + '"></span>' +
    '<span>' + esc(innloggingTekst(innNå, innKonto)) + '</span></div>' +
    // 🔴 Endringer fra andre i modellen (endringsvarsel.js, 24.11)
    (S.endringerHtml ? S.endringerHtml() : "") +
    // 🤝 Konflikter å avgjøre (samtidig redigering, 30.11)
    (S.konflikterHtml ? S.konflikterHtml() : "") +
    '<div class="lagring-liste"><b>' + esc(t("Lagring i SharePoint")) + '</b>' +
    (liste.length
      ? "<ul>" + liste.map(s => '<li><span>' + esc(t(s.navn)) + '</span><span style="color:' + (farge[s.tilstand] || "inherit") + '">' +
          (s.tilstand === "ok" ? "✓ " : s.tilstand === "feil" ? "✕ " : "") + esc(LS.tilstandTekst(s)) + "</span></li>").join("") + "</ul>"
      : '<p class="set-hjelp">' + esc(t("Ingenting er lagret i denne økta ennå.")) + "</p>") +
    '<div class="prop-actions"><button type="button" id="lagreAltNa" class="primary">' + esc(t("Lagre alt nå")) + "</button></div></div>";
  if (S.koblEndringer) S.koblEndringer(info);
  if (S.koblKonflikter) S.koblKonflikter(info);
  const knapp = info.querySelector("#lagreAltNa");
  if (knapp) knapp.onclick = (e) => {
    e.stopPropagation();
    const n = LS.lagreAltNa();
    varsel(n ? t("Prøver å lagre {0} på nytt …", n) : t("Alt er allerede lagret i SharePoint."));
  };
}

// ☁ Ringen rundt prikken: grønn = alt lastet opp, gul = laster opp nå,
// rød = noe feilet. Ingen ring før noe er lagret i økta.
function visLagringsring() {
  const k = $("btnInnlogging");
  if (k) k.dataset.lagring = LS.samlet();
  const info = $("innloggingInfo");
  if (info && info.classList.contains("open")) tegnInfo();
}
if (!LETT) LS.vedEndring(visLagringsring);

function lukkInfo() {
  const info = $("innloggingInfo");
  if (info) info.classList.remove("open");
}

async function trykkPrikk(e) {
  if (e) e.stopPropagation();
  const info = $("innloggingInfo");
  if (erInnlogget(innNå)) {
    // Grønn: vis hvem som er logget inn. Ingen utlogging her — det er ikke
    // bedt om, og en knapp som logger ut ved et feiltrykk er verre enn ingen.
    if (!info) return;
    const åpen = info.classList.toggle("open");
    if (åpen) tegnInfo();
    return;
  }
  lukkInfo();
  // Rød eller grå: logg inn. graphToken velger popup på PC og omdirigering på
  // telefon (se brukPopup), akkurat som Biblioteket.
  try {
    const tk = await graphToken(SP_SCOPES, {
      after: "ingen",
      confirmFirst: () => t("Du sendes til Microsoft for å logge inn og kommer tilbake hit etterpå. En modell som er åpen, må åpnes på nytt.")
    });
    if (tk) visInnlogging("inne", S.msalApp.getActiveAccount());
    else await sjekkInnlogging();
  } catch (_) {
    visInnlogging(window.msal ? "ute" : "feil");
  }
}

if (!LETT) {
  på("btnInnlogging", "click", trykkPrikk);
  // Trykk utenfor lukker boksen med navnet.
  document.addEventListener("click", (e) => {
    const info = $("innloggingInfo");
    if (!info || !info.classList.contains("open")) return;
    if (info.contains(e.target)) return;
    lukkInfo();
  });
  // Kommer brukeren tilbake til fanen etter en natt, kan innloggingen ha gått
  // ut. Sjekken er stille og bruker MSAL sin hurtigbuffer, så den koster lite.
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && S.msalApp) sjekkInnlogging();
  });
  // Språkbytte: title-teksten er bygd i JS og må bygges på nytt.
  const forrigeSprak = S.rebuildInnlogging;
  S.rebuildInnlogging = () => { if (forrigeSprak) forrigeSprak(); visInnlogging(innNå, innKonto); };
}

// Alle Graph-kall skal gå gjennom denne. Sender vi et tomt token, svarer Graph
// «InvalidAuthenticationToken: Access token is empty» – en ubrukelig melding for
// den som står der. Vi stopper før det, sier hva som mangler, og logger hvilken
// forespørsel det gjaldt.
export const IKKE_INNLOGGET =
  t("Du er ikke innlogget mot SharePoint (eller innloggingen er utløpt). Trykk på den røde prikken øverst til høyre for å logge inn, og prøv igjen.");

export function authHeaders(token, ekstra, hva) {
  if (!token || !String(token).trim()) {
    console.warn("Graph-kall stoppet uten token" + (hva ? " (" + hva + ")" : ""));
    throw new Error(IKKE_INNLOGGET);
  }
  return Object.assign({ Authorization: "Bearer " + token }, ekstra || {});
}

export async function graphGet(path, token) {
  const husket = idHent(path);            // 2.3: nettsteds-/disk-ID-er huskes i 12 timer
  if (husket) return husket;
  const r = await fetch(GRAPH + path, { headers: authHeaders(token, null, path) });
  if (!r.ok) {
    const kropp = (await r.text()).slice(0, 200);
    if (r.status === 401 || /InvalidAuthenticationToken/.test(kropp)) {
      console.warn("Graph 401 på " + path);
      visInnlogging("utlopt", S.msalApp && S.msalApp.getActiveAccount());
      throw new Error(IKKE_INNLOGGET);
    }
    throw new Error("Graph " + r.status + ": " + kropp);
  }
  const j = await r.json();
  idLagre(path, j);
  return j;
}

// Leser én mappe. Mangler mappa (404) svarer vi med tom liste i stedet for feil –
// «Lette kopier» finnes ikke i alle prosjekter.
async function spFetchFolder(mappe, token) {
  const folderPath = mappe.split("/").map(encodeURIComponent).join("/");
  try {
    const data = await graphGet("/sites/" + S.spSiteId + "/drive/root:/" + folderPath +
      ":/children?$top=999&$select=id,name,size,lastModifiedDateTime,file,eTag,cTag", token);
    return (data.value || []).filter(f => f.file);
  } catch (err) {
    if (/Graph 404/.test(err.message)) return [];
    throw err;
  }
}

// Eksportert for 🧅 Lag-verktøyet (runde 5): samme liste som biblioteket.
export async function spFetchList(fane) {
  const token = await spToken();
  if (!token) return null; // på vei til innlogging
  if (!S.spSiteId) {
    const site = await graphGet("/sites/" + SP.hostname + ":" + SP.sitePath, token);
    S.spSiteId = site.id;
  }
  const f = LIB_FANER.find(x => x.key === fane) || LIB_FANER[0];
  const egne = (await spFetchFolder(f.mappe(), token)).filter(x => f.filtype.test(x.name));
  // Lette kopier som ligger løst i hovedmappa skal ikke bli usynlige – de vises
  // i lett-fanen, merket, så de kan brukes og etter hvert ryddes på plass.
  let løse = [];
  if (f.key === "lett") {
    løse = (await spFetchFolder(SP.folder, token))
      .filter(x => f.filtype.test(x.name))
      .map(x => Object.assign({}, x, { løs: true }));
  }
  return egne.concat(løse).sort((a, b) => a.name.localeCompare(b.name, "no"));
}

på("btnLib", "click", () => {
  const panel = $("libPanel");
  if (panel.classList.contains("open")) { panel.classList.remove("open"); return; }
  lukkPaneler("libPanel");
  openLibrary();
});

på("btnLibSplash", "click", openLibrary);

async function openLibrary() {
  const body = $("libBody");
  $("libPanel").classList.add("open");
  if (SP.clientId.startsWith("FYLL")) {
    body.innerHTML = '<p style="color:var(--muted)">' + t("Biblioteket er ikke satt opp ennå – client-ID mangler i konfigurasjonen.") + '</p>';
    return;
  }
  const fane = LIB_FANER.find(x => x.key === S.libFane) || LIB_FANER[0];
  const faneHtml = '<div class="prop-actions lib-faner">' + LIB_FANER.map(f =>
    '<button data-fane="' + f.key + '"' + (f.key === fane.key ? ' class="active"' : "") + '>' +
    ikon(f.ikonNavn) + ' ' + esc(t(f.tittel)) + '</button>').join("") + '</div>';
  const kobleFaner = () => {
    body.querySelectorAll("[data-fane]").forEach(b => {
      b.onclick = () => { if (b.dataset.fane !== S.libFane) { S.libFane = b.dataset.fane; openLibrary(); } };
    });
  };

  body.innerHTML = faneHtml + '<p style="color:var(--muted)">' + t("Henter fil-liste fra SharePoint …") + '</p>';
  kobleFaner();
  try {
    const files = await spFetchList(fane.key);
    if (files === null) {
      body.innerHTML = faneHtml + '<p style="color:var(--muted)">' + t("Sender deg til Microsoft-innlogging …") + '</p>';
      kobleFaner();
      return;
    }
    S.spFiles = files;
    body.innerHTML = faneHtml +
      '<input type="search" id="libSearch" placeholder="' + t("Søk etter modell …") + '" autocomplete="off">' +
      '<div id="libList"></div>';
    kobleFaner();
    $("libSearch").addEventListener("input", () => renderLibList($("libSearch").value));
    renderLibList("");
  } catch (err) {
    body.innerHTML = faneHtml + '<p style="color:var(--danger)">' + t("Feil: ") + esc(err.message) + '</p>' +
      '<p style="color:var(--muted); font-size:11px; margin-top:8px">' + t("Sjekk at mappen «{0}» finnes på {1} og at du har tilgang.", esc(fane.mappe()), esc(SP.sitePath)) + '</p>';
    kobleFaner();
  }
}

function renderLibList(filter) {
  const listEl = $("libList");
  const fane = LIB_FANER.find(x => x.key === S.libFane) || LIB_FANER[0];
  const q = filter.trim().toLowerCase();
  const list = (S.spFiles || []).filter(f => f.name.toLowerCase().includes(q));
  if (!S.spFiles || !S.spFiles.length) {
    listEl.innerHTML = '<p style="color:var(--muted)">' + t("Ingen filer i «{0}» ennå.", esc(fane.mappe())) +
      (fane.key === "lett"
        ? t(" Lag en med Lett kopi-knappen og legg .glb-filen i denne mappa.")
        : '') + '</p>';
    return;
  }
  if (!list.length) {
    listEl.innerHTML = '<p style="color:var(--muted)">' + t("Ingen treff på «{0}».", esc(filter)) + '</p>';
    return;
  }
  listEl.innerHTML = list.map(f => {
    const mb = f.size ? (f.size / 1048576).toFixed(1) + " MB" : "";
    const d = f.lastModifiedDateTime ? new Date(f.lastModifiedDateTime).toLocaleDateString("no-NO") : "";
    return '<div class="lib-item" data-id="' + esc(f.id) + '">' +
      '<div class="n">' + esc(f.name) + '</div>' +
      '<div class="m">' + mb + (d ? " · " + d : "") +
      (f.løs ? t(" · <span style=\"color:var(--accent2)\">ligger i {0}</span>", esc(SP.folder)) : "") +
      '</div></div>';
  }).join("");
  listEl.querySelectorAll(".lib-item").forEach(el => {
    el.addEventListener("click", () => {
      const f = S.spFiles.find(x => x.id === el.dataset.id);
      if (f) spOpenFile(f);
    });
  });
}

// ⚡ B4: «<navn>.gz» i samme mappe som fila (ett lite kall). null = finnes ikke.
async function finnGz(meta, token) {
  try {
    const p = meta.parentReference || {};
    if (!p.driveId || !p.id) return null;
    return await graphGet("/drives/" + p.driveId + "/items/" + p.id + ":/" + encodeURIComponent(meta.name + ".gz"), token);
  } catch (_) { return null; }
}

// ⚡ B4: legger en fil ved siden av en annen (samme mappe), i det stille.
// Brukes til «<navn>.glb.gz». Enkel PUT tåler opptil 250 MB.
export async function spLastOppVed(meta, navn, data, type) {
  try {
    const p = (meta && meta.parentReference) || {};
    if (!p.driveId || !p.id) return { ok: false, grunn: "mappe" };
    if (data.byteLength > 250e6) return { ok: false, grunn: "for stor" };
    const token = await spTokenSilent();
    if (!token) return { ok: false, grunn: "av" };
    const r = await fetch(GRAPH + "/drives/" + p.driveId + "/items/" + p.id + ":/" + encodeURIComponent(navn) +
      ":/content?@microsoft.graph.conflictBehavior=replace", {
      method: "PUT", headers: authHeaders(token, { "Content-Type": type || "application/octet-stream" }, "lett-gz"), body: data
    });
    return r.ok ? { ok: true } : { ok: false, grunn: "Graph " + r.status };
  } catch (err) { return { ok: false, grunn: (err && err.message) || "feil" }; }
}

export async function spOpenFile(item) {
  $("libPanel").classList.remove("open");
  loadingEl.classList.add("open");
  try {
    loadingText.textContent = t("Laster ned {0} …", item.name);
    const token = await spToken();
    if (!token) return;
    if (!S.spSiteId) {
      const site = await graphGet("/sites/" + SP.hostname + ":" + SP.sitePath, token);
      S.spSiteId = site.id;
    }
    const meta = await graphGet("/sites/" + S.spSiteId + "/drive/items/" + item.id, token);
    // ⚡ B4: lokal kopi (samme cTag) → komprimert .gz → vanlig nedlasting.
    // Målingen står i konsollen og i S.sistLasting (innebygd modus viser den).
    const L = await import("./modell-lager.js");
    const LR = await import("./modell-lager-regn.js");
    const tag = LR.versjon(meta);
    const måling = { kilde: "nett", bytes: 0, nedBytes: 0, nedMs: 0, tolkMs: 0, tegnMs: 0, gzFersk: false };
    const t0 = performance.now();
    let buf = await L.lesLokal(item.id, tag);
    if (buf) {
      måling.kilde = "lokal";
    } else {
      let fil = meta, pakket = false;
      if (/\.glb$/i.test(item.name) && typeof DecompressionStream !== "undefined" && meta.parentReference) {
        const gz = await finnGz(meta, token);
        if (gz && LR.brukGz(meta, gz)) { fil = gz; pakket = true; måling.gzFersk = true; }
      }
      const url = fil["@microsoft.graph.downloadUrl"];
      if (!url) throw new Error(t("Fikk ingen nedlastingslenke fra SharePoint"));
      const resp = await fetch(url);
      if (!resp.ok) throw new Error(t("Nedlasting feilet ({0})", resp.status));
      const total = Number(resp.headers.get("Content-Length")) || fil.size || (pakket ? 0 : item.size) || 0;
      // «Laster ned» sier tydelig at dette er nedlastingen fra SharePoint, og
      // ikke selve lesingen av modellen. To prosentvisninger etter hverandre
      // så ut som om modellen ble lastet to ganger.
      const r = await L.lesStrøm(resp, total, (pst) => {
        loadingText.textContent = t("Laster ned {0} … {1} %", item.name, pst);
        if (S.lasteFremdrift) S.lasteFremdrift(pst, total);   // 🖼 B4 valg C (innebygd.js)
      }, pakket);
      buf = r.buf;
      måling.nedBytes = r.nedBytes;
      måling.kilde = pakket ? "gz" : "nett";
    }
    måling.nedMs = performance.now() - t0;
    måling.bytes = buf.byteLength;
    const isGlb = /\.glb$/i.test(item.name);
    loadingText.textContent = t("Leser {0} …", item.name);
    if (!isGlb) await ifcReady;
    await new Promise(r => setTimeout(r, 30));
    S.fileName = item.name;
    S.lastBuffer = buf;
    setLoadFlag({ name: item.name, size: item.size, light: S.lightMode, libId: item.id });
    const t1 = performance.now();
    if (isGlb) await loadGlb(buf); else await loadModel(buf);
    måling.tolkMs = performance.now() - t1;
    afterLoad();
    clearLoadFlag();
    // Første bilde: to rammer etter at modellen er lagt i scenen.
    const t2 = performance.now();
    await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)));
    måling.tegnMs = performance.now() - t2;
    S.sistLasting = Object.assign({ navn: item.name }, måling);
    console.info("⏱ " + item.name + ": " + LR.måleLinje(måling));
    if (S.etterMåling) S.etterMåling(S.sistLasting);
    // Lagres lokalt etter at modellen vises – brukeren venter ikke på det.
    if (måling.kilde !== "lokal") L.lagreLokal(item.id, tag, item.name, buf);
    if (S.rememberModel) S.rememberModel({ kind: "lib", name: item.name, size: item.size, id: item.id });
    if (S.etterSpModell) S.etterSpModell(item, meta);  // 🖼 B2: forsidebilde automatisk (innebygd.js)
  } catch (err) {
    console.error(err);
    clearLoadFlag();
    if (!(await offerLightRetry(err))) varsel(t("Klarte ikke å åpne fra biblioteket: ") + err.message);
  } finally {
    loadingEl.classList.remove("open");
  }
}
