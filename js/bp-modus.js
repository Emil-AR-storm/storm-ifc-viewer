// ◐ ENKEL | FULL PÅ BYGGEPLASSEN (Emil 04.11, valg E + av/på for Markeringer).
//
// «70 % vil bare se på modellen.» Modellen åpnes derfor i ENKEL: bare modellen,
// og fem verktøy i en linje — Mål, Kjedemål, Snitt, Gjennomsiktig og Grupper —
// pluss Markeringer med egen av/på-bryter (står av) og et rødt tall for hvor
// mange som finnes. Bryteren «Enkel | Full» oppe til høyre gir siden slik den
// var før. Grå tekst «mer info her →» peker på bryteren og forklarer begge.
//
// Knappene nederst trykker på de ekte knappene i verktøylinja (som bare er
// skjult, aldri fjernet), så alt verktøyene gjør er nøyaktig som i Full.
// Den aktive knappen lyser, og en kort linje over sier hva du gjør nå.
//
// Valget huskes IKKE: hver åpning starter i Enkel (Emils ønske).
// Kun byggeplassen (importeres fra lett-main.js).
import { $, S, esc, ikon } from "./state.js";
import { t } from "./i18n.js";
import { axesGroup, grid, koteGroup, markerGroup, measureGroup, omradeGroup, scene, selGroup } from "./scene.js";
import { maalGroup } from "./maal.js";
import { skjulStoy, visStoy } from "./cmp-skjul.js";

// [knapp-id i Enkel, ekte knapp, ikon, tekst, hjelpelinje]
const VERKTOY = [
  ["bpeMaal", "btnMeasure", "maal", "Mål", "Mål: trykk to punkter i modellen"],
  ["bpeKjede", "btnKjede", "kjede", "Kjedemål", "Kjedemål: trykk punkt etter punkt langs det du vil måle"],
  ["bpeSnitt", "btnClip", "snitt", "Snitt", "Snitt: dra i glideren for å flytte snittet"],
  ["bpeGjenn", "btnGhost", "transparent", "Gjennomsiktig", "Gjennomsiktig: trykk på et element for å se det tydelig"],
  // 🎯 Grupper (Emil 07.12): gruppene fra kontoret var bare å nå via Full.
  // Det er en visning, ikke en modus — knappen lyser mens panelet er åpent.
  ["bpeGrupper", "btnGrupper", "fokus", "Grupper", "Grupper: trykk på en gruppe for å vise bare den"]
];
// Knapper som åpner et panel: «på» betyr at panelet er åpent (knappen selv får aldri .active)
const PANEL = { btnGrupper: "grupperPanel" };
const erPa = (ekte) => {
  if (PANEL[ekte]) { const p = $(PANEL[ekte]); return !!(p && p.classList.contains("open")); }
  const k = $(ekte);
  return !!(k && k.classList.contains("active"));
};
// Mål og kjedemål er moduser (Esc avbryter); snitt og gjennomsiktig er visninger
const ESC = new Set(["btnMeasure", "btnKjede"]);

const rot = document.documentElement;
let modus = "enkel";
let markeringerPa = false;   // gjelder Enkel; i Full vises de som før

export const modusNa = () => modus;
export const markeringerSynlige = () => modus === "full" || markeringerPa;

function lagBryter() {
  const topp = $("topbar");
  if (!topp || $("bpmBryter")) return;
  const info = document.createElement("button");
  info.type = "button";
  info.id = "bpmInfo";
  info.className = "bpm-info";
  info.innerHTML = '<span data-i18n>mer info her</span> →';
  info.onclick = (e) => { e.stopPropagation(); visInfo(); };
  const b = document.createElement("div");
  b.id = "bpmBryter";
  b.className = "bpm-bryter";
  b.setAttribute("role", "group");
  b.innerHTML = '<button type="button" data-bpm="enkel" data-i18n>Enkel</button><button type="button" data-bpm="full" data-i18n>Full</button>';
  b.querySelectorAll("[data-bpm]").forEach(k => k.onclick = () => settModus(k.dataset.bpm));
  const før = $("btnInnlogging");
  topp.insertBefore(info, før || null);
  topp.insertBefore(b, før || null);
}

function lagLinje() {
  if ($("bpEnkel")) return;
  const l = document.createElement("div");
  l.id = "bpEnkel";
  l.innerHTML = '<div id="bpeHjelp" class="bpe-hjelp" style="display:none"></div>' +
    '<div id="bpeEtasjer" class="bpe-etasjer" style="display:none"></div>' +
    '<div class="bpe-rad">' +
    VERKTOY.map(([id, , ik, tekst]) => '<button type="button" id="' + id + '">' + ikon(ik) + '<span data-i18n>' + tekst + '</span></button>').join("") +
    // 🏢 Etasjeknappen (Emil 08.12, valg C): synes bare på liggende telefon (CSS),
    // der brikkene under linja lå oppå modellen. Den åpner den samme lista.
    '<button type="button" id="bpeEtasjeKnapp" class="bpe-etasje-knapp">' + ikon("etasjer") +
    '<span id="bpeEtasjeNavn">Alle</span></button>' +
    '<span class="bpe-skille"></span>' +
    '<button type="button" id="bpeMerk" class="bpe-merk" role="switch" aria-checked="false">' + ikon("markeringer") +
    // ☑ Sjekkliste-ikonet (Emil 02.12): vises når byggeplassen har sjekkliste-markeringer (ansattkoden)
    '<span id="bpeSjIkon" class="bpe-sj-ikon" style="display:none">' + ikon("sjekkliste") + '</span>' +
    '<span class="bpe-merk-t"><span class="bpe-merk-navn" data-i18n>Markeringer</span><span class="bpe-sw"></span></span>' +
    '<span class="bpe-antall" id="bpeAntall" style="display:none"></span></button>' +
    '</div>';
  document.body.appendChild(l);
  for (const [id, ekte] of VERKTOY) $(id).onclick = () => { const k = $(ekte); if (k) k.click(); oppdater(); };
  $("bpeMerk").onclick = () => { markeringerPa = !markeringerPa; brukMarkeringer(); oppdater(); };
  $("bpeEtasjeKnapp").onclick = (e) => { e.stopPropagation(); visEtasjeliste(!$("bpeEtasjer").classList.contains("apen")); };
  // Trykk utenfor lista lukker den
  document.addEventListener("pointerdown", (e) => {
    const boks = $("bpeEtasjer");
    if (boks && boks.classList.contains("apen") && !boks.contains(e.target) && !$("bpeEtasjeKnapp").contains(e.target)) visEtasjeliste(false);
  });
}

// Lista legges rett ved siden av knappen (høyden følger knappen i stripa)
function visEtasjeliste(apen) {
  const boks = $("bpeEtasjer"), k = $("bpeEtasjeKnapp");
  if (!boks || !k) return;
  boks.classList.toggle("apen", apen);
  if (apen) {
    // Ved siden av knappen — men løftes så hele lista får plass over bunnen
    // (knappen står langt nede i stripa på en liggende telefon)
    rot.style.setProperty("--etasje-topp", "8px");
    const h = boks.scrollHeight;
    const topp = Math.min(Math.round(k.getBoundingClientRect().top), window.innerHeight - h - 8);
    rot.style.setProperty("--etasje-topp", Math.max(8, topp) + "px");
  }
  k.setAttribute("aria-expanded", apen ? "true" : "false");
}

// 🙈 BARE IFC-MODELLEN I ENKEL (Emil 04.11: «den skal kun vise IFC modellen +
// markeringer hvis du skrur det på»). Rigg, terreng, materiell, SW-elementer,
// TRP-plater, blikk, ringmur, betonggulv, støpeplan, framdrift, vær …
// ligger hver i sin gruppe rett i scenen. Samme grep som sammenligningen
// (cmp-skjul.js): rett før hvert bilde skjules alt som ikke står i lista
// under, så et lag som slår seg på igjen selv også holdes skjult. Gruppene
// huskes og settes tilbake i Full. Markeringene styres av bryteren nederst.
const stoyHoldt = new Map();
const beholdes = (ch) => ch.isLight || ch.isCamera || ch === S.modelGroup || ch === grid ||
  ch === markerGroup || ch === omradeGroup || ch === measureGroup || ch === koteGroup ||
  ch === selGroup || ch === axesGroup || ch === maalGroup ||
  !!(ch.userData && ch.userData.sammenlign) ||   // målepekeren o.l. (merket for sammenligningen)
  !!(ch.userData && ch.userData.enkelBehold);   // ☑ sjekkliste-nålene: følger Markeringer-bryteren selv (rettet 02.12)
export function oppdaterStoy() {
  if (modus === "enkel" && S.modelGroup) {
    skjulStoy(scene, beholdes, stoyHoldt);
    for (const g of stoyHoldt.keys()) if (g.userData) g.userData.enkelSkjult = true;
  } else if (stoyHoldt.size) {
    for (const g of stoyHoldt.keys()) if (g.userData) delete g.userData.enkelSkjult;
    visStoy(stoyHoldt);
  }
}
function kobleStoy() {
  // compare.js har allerede sin egen krok her — vi legger oss etter, ikke over
  const forrige = scene.onBeforeRender;
  scene.onBeforeRender = function (...a) {
    if (typeof forrige === "function") forrige.apply(this, a);
    oppdaterStoy();
  };
}

// 🏢 ETASJER (Emils valg 1B 05.11): brikker rett under linja — «Alle» og én
// per etasje i modellen. Ett trykk velger (clip.js S.velgEtasje). Har modellen
// færre enn to etasjer, vises ingen brikker. Lista bygges når modellen er åpen.
let etasjeFor = null, etasjeHentes = false;
async function lagEtasjer() {
  const boks = $("bpeEtasjer");
  if (!boks || !S.modelGroup || !S.sikreEtasjeliste) return;
  if (etasjeHentes) return;
  etasjeHentes = true;
  etasjeFor = S.modelGroup;
  let liste = [];
  try { liste = await S.sikreEtasjeliste(); } catch (_) { liste = []; }
  etasjeHentes = false;
  const knapp = $("bpeEtasjeKnapp");
  if (!liste || liste.length < 2) {
    boks.innerHTML = ""; boks.style.display = "none";
    if (knapp) knapp.removeAttribute("data-har");
    return;
  }
  if (knapp) knapp.dataset.har = "1";
  boks.innerHTML = '<button type="button" data-etasje="-1" data-i18n>Alle</button>' +
    liste.map((e, i) => '<button type="button" data-etasje="' + i + '">' + esc(e.name || "") + "</button>").join("");
  boks.querySelectorAll("[data-etasje]").forEach(b => b.onclick = async () => {
    if (S.velgEtasje) await S.velgEtasje(Number(b.dataset.etasje));
    visEtasjeliste(false);
    oppdater();
  });
  boks.style.display = "";
  oppdater();
}
function merkEtasjer() {
  const boks = $("bpeEtasjer");
  if (!boks) return;
  // Ny modell: lista i clip.js er nullstilt — bygg brikkene på nytt
  if (S.modelGroup && S.modelGroup !== etasjeFor && !etasjeHentes) { lagEtasjer(); return; }
  const valgt = S.storeyOn ? S.storeyIdx : -1;
  let navn = "";
  boks.querySelectorAll("[data-etasje]").forEach(b => {
    const p = Number(b.dataset.etasje) === valgt;
    b.classList.toggle("akt", p);
    b.setAttribute("aria-pressed", p ? "true" : "false");
    if (p) navn = b.textContent;
  });
  // Knappen i stripa viser etasjen som er valgt, og lyser når den filtrerer
  const k = $("bpeEtasjeKnapp"), n = $("bpeEtasjeNavn");
  if (k && n) {
    n.textContent = (valgt >= 0 && navn ? navn : t("Alle")) + " ▾";
    k.classList.toggle("akt", valgt >= 0);
    k.title = t("Etasjer");
  }
}

// Markeringene av/på i 3D (markers.js eier gruppene)
function brukMarkeringer() {
  const pa = markeringerSynlige();
  if (S.settMarkeringerSynlig) S.settMarkeringerSynlig(pa);
}

function antallMarkeringer() {
  const alle = (S.comments || []).length + (S.sjekklisteAntall ? S.sjekklisteAntall() : 0);   // ☑ sjekkliste-nålene telles med
  const skjulte = S.skjulteMarkeringerAntall ? S.skjulteMarkeringerAntall() : 0;
  return Math.max(0, alle - skjulte);
}

// Tegner knappene, hjelpelinja og bryteren i takt med de ekte knappene
export function oppdater() {
  const enkel = modus === "enkel";
  rot.dataset.bpModus = modus;
  document.querySelectorAll("#bpmBryter [data-bpm]").forEach(k => {
    const p = k.dataset.bpm === modus;
    k.classList.toggle("akt", p);
    k.setAttribute("aria-pressed", p ? "true" : "false");
  });
  let hjelp = "";
  for (const [id, ekte, , , linje] of VERKTOY) {
    const b = $(id);
    const pa = erPa(ekte);
    if (b) { b.classList.toggle("akt", pa); b.setAttribute("aria-pressed", pa ? "true" : "false"); }
    // Mål/kjedemål går foran snitt og gjennomsiktig: det er der du holder på
    if (pa && (!hjelp || ESC.has(ekte))) hjelp = t(linje) + (ESC.has(ekte) && !erTelefon() ? " · " + t("Esc avbryter") : "");
  }
  merkEtasjer();
  const h = $("bpeHjelp");
  if (h) { h.textContent = hjelp; h.style.display = hjelp ? "" : "none"; }
  const m = $("bpeMerk");
  if (m) { m.classList.toggle("pa", markeringerPa); m.setAttribute("aria-checked", markeringerPa ? "true" : "false"); }
  const n = antallMarkeringer(), a = $("bpeAntall");
  const sjI = $("bpeSjIkon");
  if (sjI) sjI.style.display = (S.sjekklisteAntall && S.sjekklisteAntall() > 0) ? "" : "none";
  if (a) { a.textContent = n > 99 ? "99+" : String(n); a.style.display = n ? "" : "none"; }
  if (m) m.title = t("Markeringer: {0}", n) + " — " + (markeringerPa ? t("vises") : t("skjult"));
  // Linja står ØVERST (Emil 04.11, valg A): nederst dekket den objektinfoen.
  // Den legges rett under toppbaren, og kuben (Topp/Front) flyttes under linja.
  plasserBryter();
  tilpassInfo();
  const l = $("bpEnkel"), topp = $("topbar");
  const start = Math.round((topp ? topp.getBoundingClientRect().bottom : 50) + 6);
  rot.style.setProperty("--enkel-start", start + "px");
  rot.style.setProperty("--enkel-h", "0px");   // ingenting nederst trenger å flyttes lenger
  if (enkel && l && l.offsetHeight) rot.style.setProperty("--enkel-topp", (start + l.offsetHeight + 8) + "px");
  else rot.style.removeProperty("--enkel-topp");
}

// «mer info her →» skal alltid synes helt (Emil 04.11: «hvis den ikke får plass
// så krymper tekststørrelsen»). Toppbaren ruller sidelengs på telefon når den
// er for bred; da krympes teksten et halvt punkt om gangen til alt får plass
// (ned til 7 px). Kjøres når siden endrer bredde, språk eller modus.
export function tilpassInfo() {
  const topp = $("topbar"), i = $("bpmInfo");
  if (!topp || !i) return;
  i.style.fontSize = "";
  i.classList.remove("to-linjer");
  topp.classList.remove("bpm-trang");
  if (!i.offsetWidth) return;   // skjult (før modellen er åpen, eller Full på telefon)
  const forBred = () => topp.scrollWidth > topp.clientWidth + 1;
  const krymp = (fra, til) => {
    let px = fra;
    while (forBred() && px > til) { px -= 0.5; i.style.fontSize = px + "px"; }
  };
  // 1) mindre tekst, ned til 9 px  2) to linjer («mer info / her →»), ned til 7 px
  krymp(parseFloat(window.getComputedStyle(i).fontSize) || 12, 9);
  if (forBred()) { i.classList.add("to-linjer"); i.style.fontSize = "11px"; krymp(11, 7); }
  // 3) fortsatt for trangt (smal telefon, langt språk): tettere toppbar
  if (forBred()) { topp.classList.add("bpm-trang"); i.style.fontSize = "10px"; krymp(10, 7); }
}

// Telefon: bryteren står fast oppe til høyre (CSS), og toppbaren skal slutte
// der bryteren begynner, så ingen knapp kan gjemme seg bak den (Emil 09.11).
function plasserBryter() {
  const br = $("bpmBryter"), topp = $("topbar");
  if (!br || !topp) return;
  // PÅ TELEFON BOR BRYTEREN I <body>, IKKE I TOPPBAREN (Emil 09.11, iPhone):
  // Safari klipper et fast (fixed) element som ligger inne i en boks som
  // ruller sidelengs – toppbaren ble kortere, men bryteren forsvant, og det
  // fantes ingen vei tilbake til Enkel. På PC står den i toppbaren som før.
  if (erTelefon()) { if (br.parentNode !== document.body) document.body.appendChild(br); }
  else if (br.parentNode !== topp) topp.insertBefore(br, $("btnInnlogging") || null);
  const fast = br.offsetWidth > 0 && window.getComputedStyle(br).position === "fixed";
  // 16.11 (Emil, iPhone): toppbaren slutter der bryteren begynner, så bak
  // bryteren sto modellen og ikke linjas bakgrunn. #bpmBak fyller den biten.
  let bak = $("bpmBak");
  if (!fast) { rot.style.removeProperty("--bpm-plass"); rot.style.removeProperty("--bpm-topp"); rot.style.removeProperty("--bpm-hoyde"); if (bak) bak.hidden = true; return; }
  rot.style.setProperty("--bpm-plass", (br.offsetWidth + 12) + "px");
  const r = topp.getBoundingClientRect();
  rot.style.setProperty("--bpm-topp", Math.round(r.top + (r.height - br.offsetHeight) / 2) + "px");
  rot.style.setProperty("--bpm-hoyde", Math.round(r.bottom) + "px");
  if (!bak) { bak = document.createElement("div"); bak.id = "bpmBak"; bak.setAttribute("aria-hidden", "true"); document.body.insertBefore(bak, br); }
  bak.hidden = false;
}

const erTelefon = () => typeof window !== "undefined" && window.innerWidth <= 640;

// Bytt modus. Til Enkel: verktøy som ikke finnes der lukkes, så ingenting
// står igjen som man ikke kan nå.
export function settModus(ny) {
  modus = ny === "full" ? "full" : "enkel";
  if (modus === "enkel") {
    document.querySelectorAll(".panel.open").forEach(p => {
      if (["propPanel", "clipPanel", "grupperPanel"].includes(p.id)) return;   // Grupper har knapp i Enkel (07.12)
      const x = p.querySelector("[data-lukk]");
      if (x) x.click(); else p.classList.remove("open");
    });
    // Klikkmoduser som ikke har knapp i Enkel (markering, kote, vinkel …)
    if (S.mode && !["measure", "kjede"].includes(S.mode) && S.avsluttKlikkModus) S.avsluttKlikkModus("bpEnkel");
  }
  lukkInfo();
  brukMarkeringer();
  oppdaterStoy();
  S.miniSkitten = true;
  oppdater();
  // Full ↔ Enkel: verktøygruppene måles på nytt («Mer» i Full, Emil 16.11)
  try { window.dispatchEvent(new Event("resize")); } catch (_) { /* gammel nettleser */ }
}

// «mer info her →»: kort forklaring under bryteren
function visInfo() {
  if ($("bpmInfoBoble")) { lukkInfo(); return; }
  const b = document.createElement("div");
  b.id = "bpmInfoBoble";
  b.className = "bpm-boble";
  b.setAttribute("role", "dialog");
  b.innerHTML =
    '<div class="bpm-kort' + (modus === "enkel" ? " akt" : "") + '" data-bpm="enkel"><b>' + t("Enkel") + '</b><small>' + t("Bare modellen: mål, kjedemål, snitt, gjennomsiktig og grupper. Markeringene slås på med bryteren i linja.") + '</small></div>' +
    '<div class="bpm-kort' + (modus === "full" ? " akt" : "") + '" data-bpm="full"><b>' + t("Full") + '</b><small>' + t("Alt fra kontoret: markeringer, framdriftsplan, støpeplan, ferdigmelding, vær og resten av verktøyene.") + '</small></div>';
  b.querySelectorAll("[data-bpm]").forEach(k => k.onclick = () => settModus(k.dataset.bpm));
  document.body.appendChild(b);
  const br = $("bpmBryter");
  const r = br ? br.getBoundingClientRect() : { right: window.innerWidth - 8, bottom: 50 };
  const bredde = Math.min(320, window.innerWidth - 16);
  b.style.width = bredde + "px";
  b.style.left = Math.max(8, Math.min(r.right - bredde, window.innerWidth - bredde - 8)) + "px";
  b.style.top = (r.bottom + 8) + "px";
  setTimeout(() => document.addEventListener("pointerdown", utenfor, true), 0);
}
function lukkInfo() {
  const b = $("bpmInfoBoble");
  if (b) b.remove();
  document.removeEventListener("pointerdown", utenfor, true);
}
function utenfor(e) {
  const b = $("bpmInfoBoble");
  if (b && !b.contains(e.target) && !(e.target.closest && e.target.closest("#bpmInfo"))) lukkInfo();
}

// Følg med på de ekte knappene (andre moduler slår dem av og på) og på
// markeringstelleren (endres når markeringene hentes eller nye kommer)
function folg() {
  const MO = (typeof window !== "undefined" && window.MutationObserver) || null;
  if (!MO) return;
  const mo = new MO(() => oppdater());
  for (const [, ekte] of VERKTOY) {
    const k = $(PANEL[ekte] || ekte);   // panel-knappene følger panelet, ikke knappen
    if (k) mo.observe(k, { attributes: true, attributeFilter: ["class"] });
  }
  // Etasjer-knappen i Full (og snittet, som slår etasjen av) — brikkene følger med
  const st = $("btnStorey");
  if (st) mo.observe(st, { attributes: true, attributeFilter: ["class"] });
  const c = $("commentCount");
  if (c) mo.observe(c, { childList: true, characterData: true, subtree: true });
  // Teksten byttes ved språkbytte, og toppbaren vises når modellen er åpen
  const mo2 = new MO(() => oppdater());
  const i = $("bpmInfo");
  if (i) mo2.observe(i, { childList: true, characterData: true, subtree: true });
  if (document.body) mo2.observe(document.body, { attributes: true, attributeFilter: ["class"] });
  window.addEventListener("resize", () => oppdater());
  // Hjelpelinja under linja kommer og går — kuben skal følge med
  const l = $("bpEnkel");
  if (l && window.ResizeObserver) new window.ResizeObserver(() => oppdater()).observe(l);
}

export function start() {
  lagBryter();
  lagLinje();
  folg();
  kobleStoy();
  settModus("enkel");
}
S.bpModus = { settModus, oppdater, modusNa };

if (typeof document !== "undefined" && rot.dataset.lett === "1") start();
