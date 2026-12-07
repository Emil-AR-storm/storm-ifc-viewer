// ⏱ TIMER PÅ PROSJEKT OG ENDRINGSMELDINGER VED UTSJEKK (Storm Byggeplass, 07.12.2026)
//
// BYGGEPLAN-timer-pa-underprosjekter-2026-12-07.md, del A1. Etter «Sjekk ut» åpnes
// «Før timer for i dag»: én linje per prosjekt (hovedprosjektet = «Ordinært arbeid»,
// så åpne underprosjekter/EM i eget selskap) med − / + (0,5 t), valgfri tekst per
// linje og en felles tekst for dagen (påkrevd, minst 10 tegn). Forslaget er tid
// inne minus 30 min pause (over 5,5 t), lagt på hovedprosjektet.
//   • Selskapet kommer fra Bemanning (Workeren). Mangler det, spør vinduet én gang,
//     og valget huskes på telefonen (bp_selskap_<navn>) og i Workeren.
//   • «Senere»: knappen «Før timer» står på startskjermen resten av dagen og til
//     kl. 12 neste dag (bp_timer_utsatt_<nr>).
//   • Uten nett: lagres i køen bp_timer_ko og sendes når nettet er tilbake.
// LASTES BARE VED BEHOV (import() fra bp-oppmote.js). Utseendet står i storm.css (.ti-*).
import { $, esc, ikon } from "./state.js";
import { t } from "./i18n.js";
import { hentMedFrist, tegnNettBanner } from "./nett.js";

const KO = "bp_timer_ko";
const les = (k, std) => { try { const v = localStorage.getItem(k); return v == null ? std : JSON.parse(v); } catch (_) { return std; } };
const skriv = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) { /* privat modus */ } };
const nk = (n) => String(n || "").toLowerCase().replace(/\s+/g, " ").trim();
const SR = typeof window !== "undefined" ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;
const SELSKAP = { SE: "Storm Entreprenør", SB: "Storm Betong", SS: "Storm Stål" };
export const osloDato = (ms) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Oslo" }).format(new Date(ms == null ? Date.now() : ms));
const osloTime = () => Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Oslo", hour: "2-digit", hourCycle: "h23" }).format(new Date()));
// 7.5 → «7,5»
export const tall = (x) => String(Math.round(x * 100) / 100).replace(".", ",");
// 7.5 → «7 t 30 min»
export function varighet(h) {
  const min = Math.round((Number(h) || 0) * 60), tt = Math.floor(min / 60), m = min % 60;
  return m ? t("{0} t {1} min", tt, m) : t("{0} t", tt);
}
// «7,3» / «7.3» / «7» → 7.25 (nærmeste kvarter, 0–24). Ugyldig → null
export function lesTimer(s) {
  const v = Number(String(s == null ? "" : s).replace(",", ".").trim());
  if (!isFinite(v)) return null;
  return Math.max(0, Math.min(24, Math.round(v * 4) / 4));
}

// ---------- køen (uten nett) ----------
export const timerKo = () => les(KO, []);
function leggIKo(post) {
  const k = timerKo().filter(x => !(x.prosjekt === post.prosjekt && nk(x.navn) === nk(post.navn) && x.dato === post.dato));
  k.push(post); skriv(KO, k.slice(-30));
  try { tegnNettBanner(); } catch (_) {}
}
export async function sendTimerKo() {
  const k = timerKo(); if (!k.length) return { sendt: 0, igjen: 0 };
  const igjen = []; let sendt = 0;
  for (const p of k) {
    try {
      const r = await hentMedFrist("/oppmote/timer", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(p) });
      if (r.ok) sendt++;
      else if (r.status === 429 || r.status >= 500) igjen.push(p);     // 4xx kastes (f.eks. for gammel dato)
    } catch (_) { igjen.push(p); }
  }
  skriv(KO, igjen);
  try { tegnNettBanner(); } catch (_) {}
  return { sendt, igjen: igjen.length };
}

// ---------- «Senere»: knappen på startskjermen ----------
const UTSATT = (nr) => "bp_timer_utsatt_" + nr;
export function utsattFor(nr, navn) {
  const u = les(UTSATT(nr), null);
  if (!u || nk(u.navn) !== nk(navn)) return null;
  if (u.dato === osloDato()) return u.dato;
  if (u.dato === osloDato(Date.now() - 864e5) && osloTime() < 12) return u.dato;
  return null;
}
const glemUtsatt = (nr) => { try { localStorage.removeItem(UTSATT(nr)); } catch (_) {} };

// ---------- vinduet ----------
let V = null;   // { nr, navn, dato, data, rader: [{ linje, timer, tekst, åpen }], felles, feil, tekstFeil, lagret, opptatt, påLukk }
function rot() {
  let el = $("bpTimer");
  if (!el) { el = document.createElement("div"); el.id = "bpTimer"; el.className = "op-bak ti-bak"; document.body.appendChild(el); }
  return el;
}
export function lukkTimer() { const el = $("bpTimer"); if (el) el.remove(); const f = V && V.påLukk; V = null; if (f) f(); }

export async function visTimer({ nr, navn, dato, påLukk }) {
  V = { nr, navn, dato: dato || osloDato(), data: null, rader: [], felles: "", feil: "", tekstFeil: "", lagret: null, opptatt: false, påLukk, laster: true };
  tegn();
  await last();
}
async function last(selskap) {
  const v = V; if (!v) return;
  const mitt = selskap || les("bp_selskap_" + nk(v.navn), "");
  const q = "/oppmote/prosjekter?prosjekt=" + encodeURIComponent(v.nr) + "&navn=" + encodeURIComponent(v.navn) + "&dato=" + v.dato + (mitt ? "&selskap=" + mitt : "");
  const cache = "bp_timer_data_" + v.nr + "_" + nk(v.navn);
  let d = null;
  try {
    const r = await hentMedFrist(q, { cache: "no-store" });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.feil || ("HTTP " + r.status)), { http: true });
    d = j;
    if (d.selskap) skriv(cache, { selskap: d.selskap, selskapKilde: d.selskapKilde, linjer: d.linjer, merknad: d.merknad });
    if (d.selskap && d.selskapKilde === "valgt") skriv("bp_selskap_" + nk(v.navn), d.selskap);
  } catch (err) {
    const c = les(cache, null);
    if (c) d = Object.assign({ dato: v.dato, tidInne: null, forslag: null, inn: "", ut: "", timer: null, uteNett: true }, c);
    else { v.feil = err && err.http ? String(err.message) : t("Trenger nett for å hente prosjektene første gang. Trykk «Før timer» senere."); v.laster = false; if (V === v) tegn(); return; }
  }
  if (V !== v) return;
  v.data = d; v.laster = false; v.feil = "";
  // Startverdier: det som er lagret, ellers forslaget på hovedprosjektet
  const lagret = d.timer && Array.isArray(d.timer.rader) ? new Map(d.timer.rader.map(x => [x.nokkel, x])) : null;
  v.rader = (d.linjer || []).map((l, i) => {
    const x = lagret && lagret.get(l.nokkel);
    return { linje: l, timer: lagret ? (x ? Number(x.timer) || 0 : 0) : (i === 0 && d.forslag != null ? d.forslag : 0), tekst: (x && x.tekst) || "", åpen: !!(x && x.tekst) };
  });
  if (d.timer && d.timer.tekst) v.felles = d.timer.tekst;
  tegn();
}

const sum = () => (V ? V.rader.reduce((a, r) => a + (Number(r.timer) || 0), 0) : 0);
function avvikTekst() {
  const d = V.data; if (!d || d.forslag == null) return "";
  const diff = Math.round((sum() - d.forslag) * 100) / 100;
  if (Math.abs(diff) < 0.01) return "";
  return diff > 0 ? t("{0} t mer enn tid inne", tall(diff)) : t("{0} t mindre enn tid inne", tall(-diff));
}
function linjeNavn(l) {
  // «317 EM-3» + «EM-3 Ekstra utsparinger» → «317 EM-3 Ekstra utsparinger» (ikke EM-3 to ganger)
  let nr = String(l.nr || ""), navn = String(l.navn || "");
  const d = nr.split(" ");
  for (let i = 1; i < d.length; i++) if (navn.toLowerCase().startsWith(d.slice(i).join(" ").toLowerCase())) { nr = d.slice(0, i).join(" "); break; }
  const n = [nr, navn].filter(Boolean).join(" ");
  return l.type === "hoved" ? t("Ordinært arbeid – {0}", n) : n;
}

function tegn() {
  const v = V; if (!v) return;
  const el = rot();
  const datoTekst = v.dato.split("-").reverse().join(".");
  const topp = '<div class="op-topp"><b>' + esc(v.lagret ? t("Timene er lagret") : t("Før timer for i dag")) + '</b><span>' + esc(datoTekst) + '</span></div>';
  if (v.laster) { el.innerHTML = '<div class="op-kort ti-kort">' + topp + '<p class="op-liten">' + esc(t("Henter prosjektene …")) + '</p></div>'; return; }
  if (v.feil && !v.data) {
    el.innerHTML = '<div class="op-kort ti-kort">' + topp + '<div class="op-feil">' + esc(v.feil) + '</div><div class="op-kn"><button class="op-knapp" id="tiSenere">' + esc(t("Senere")) + '</button></div></div>';
    $("tiSenere").onclick = senere; return;
  }
  const d = v.data;
  // Selskapet er ukjent: spør én gang
  if (!d.selskap) {
    el.innerHTML = '<div class="op-kort ti-kort">' + topp + '<p class="ti-spm"><b>' + esc(t("Hvilket Storm-selskap jobber du i?")) + '</b></p>' +
      '<p class="op-liten">' + esc(t("Telefonen husker valget.")) + '</p>' +
      Object.entries(SELSKAP).map(([k, n]) => '<button class="op-stor" data-sel="' + k + '">' + esc(n) + '</button>').join("") +
      '<div class="op-kn"><button class="op-knapp" id="tiSenere">' + esc(t("Senere")) + '</button></div></div>';
    el.querySelectorAll("[data-sel]").forEach(b => b.onclick = () => { skriv("bp_selskap_" + nk(v.navn), b.dataset.sel); v.laster = true; tegn(); last(b.dataset.sel); });
    $("tiSenere").onclick = senere; return;
  }
  // Kvitteringen
  if (v.lagret) {
    el.innerHTML = '<div class="op-kort ti-kort">' + topp +
      '<div class="op-kvittering">✓ ' + esc(v.lagret.ko ? t("Lagret på telefonen – sendes når nettet er tilbake.") : t("Timene er lagret")) + '</div>' +
      '<div class="ti-oppsum">' + v.rader.filter(r => r.timer > 0 || r.tekst).map(r => '<div><b>' + esc(tall(r.timer)) + ' t</b> ' + esc(linjeNavn(r.linje)) + (r.tekst ? '<small>' + esc(r.tekst) + '</small>' : "") + '</div>').join("") +
      '<div class="ti-sum">' + esc(t("Sum: {0} t", tall(sum()))) + '</div><p class="ti-felles-vis">' + esc(v.felles) + '</p></div>' +
      '<div class="op-kn"><button class="op-knapp primary" id="tiLukk">' + esc(t("Lukk")) + '</button></div></div>';
    $("tiLukk").onclick = lukkTimer; return;
  }
  const tidInne = d.tidInne != null && d.tidInne > 0
    ? '<p class="ti-tid">' + esc((d.inn && d.ut ? d.inn + "–" + d.ut + " · " : "") + t("Tid inne: {0}", varighet(d.tidInne))) +
      (d.forslag != null ? " " + esc(t("(forslag {0} etter pause)", varighet(d.forslag))) : "") + '</p>'
    : (d.uteNett ? '<p class="op-liten">' + esc(t("Ingen nett – tid inne vises når nettet er tilbake.")) + '</p>' : "");
  const rader = v.rader.map((r, i) =>
    '<div class="ti-rad" data-i="' + i + '"><div class="ti-navn">' + esc(linjeNavn(r.linje)) + '</div>' +
    '<div class="ti-styr"><button class="ti-pm" data-minus="' + i + '" aria-label="' + esc(t("0,5 t mindre")) + '">−</button>' +
    '<input class="ti-timer" data-timer="' + i + '" inputmode="decimal" value="' + esc(tall(r.timer)) + '" aria-label="' + esc(t("Timer")) + '">' +
    '<button class="ti-pm" data-pluss="' + i + '" aria-label="' + esc(t("0,5 t mer")) + '">+</button></div>' +
    (r.åpen ? '<textarea class="ti-linjetekst" data-tekst="' + i + '" maxlength="500" rows="2" placeholder="' + esc(t("Tekst for denne linja (valgfritt)")) + '">' + esc(r.tekst) + '</textarea>'
      : '<button class="op-lenke" data-apne="' + i + '">+ ' + esc(t("tekst")) + '</button>') + '</div>').join("");
  const avvik = avvikTekst();
  el.innerHTML = '<div class="op-kort ti-kort">' + topp + tidInne +
    (d.merknad ? '<div class="op-feil">' + esc(d.merknad) + '</div>' : "") +
    (v.rader.length ? '<div class="ti-rader">' + rader + '</div>' : '<div class="op-feil">' + esc(t("Fant ingen prosjekter å føre timer på.")) + '</div>') +
    '<div class="ti-sumlinje"><span>' + esc(t("Sum fordelt: {0} t", tall(sum()))) + '</span>' + (avvik ? '<span class="ti-avvik">' + esc(avvik) + '</span>' : "") + '</div>' +
    '<label class="ti-felles"><b>' + esc(t("Hva har du gjort i dag?")) + ' *</b>' +
    '<div class="ti-felles-rad"><textarea id="tiFelles" maxlength="2000" rows="3">' + esc(v.felles) + '</textarea>' +
    (SR ? '<button class="ti-mic" id="tiMic" type="button" aria-label="' + esc(t("Snakk inn teksten")) + '">' + ikon("mikrofon") + '</button>' : "") + '</div></label>' +
    (v.tekstFeil ? '<div class="op-feil" id="tiTekstFeil">' + esc(v.tekstFeil) + '</div>' : "") +
    (v.feil ? '<div class="op-feil">' + esc(v.feil) + '</div>' : "") +
    '<div class="op-kn"><button class="op-knapp" id="tiSenere">' + esc(t("Senere")) + '</button>' +
    '<button class="op-knapp primary" id="tiOk"' + (v.opptatt || !v.rader.length ? " disabled" : "") + '>' + esc(t("OK")) + '</button></div></div>';
  const sett = (i, x) => { v.rader[i].timer = Math.max(0, Math.min(24, Math.round(x * 4) / 4)); tegn(); };
  el.querySelectorAll("[data-minus]").forEach(b => b.onclick = () => sett(+b.dataset.minus, v.rader[+b.dataset.minus].timer - 0.5));
  el.querySelectorAll("[data-pluss]").forEach(b => b.onclick = () => sett(+b.dataset.pluss, v.rader[+b.dataset.pluss].timer + 0.5));
  el.querySelectorAll("[data-timer]").forEach(inp => inp.onchange = () => { const x = lesTimer(inp.value); sett(+inp.dataset.timer, x == null ? v.rader[+inp.dataset.timer].timer : x); });
  el.querySelectorAll("[data-apne]").forEach(b => b.onclick = () => { v.rader[+b.dataset.apne].åpen = true; tegn(); const tx = el.querySelector('[data-tekst="' + b.dataset.apne + '"]'); if (tx) tx.focus(); });
  el.querySelectorAll("[data-tekst]").forEach(tx => tx.oninput = () => { v.rader[+tx.dataset.tekst].tekst = tx.value.slice(0, 500); });
  $("tiFelles").oninput = (e) => { v.felles = e.target.value.slice(0, 2000); if (v.tekstFeil && v.felles.trim().length >= 10) { v.tekstFeil = ""; const f = $("tiTekstFeil"); if (f) f.remove(); } };
  const mic = $("tiMic"); if (mic) mic.onclick = () => snakk(mic);
  $("tiSenere").onclick = senere;
  $("tiOk").onclick = lagre;
}

function senere() {
  if (V && !V.lagret) skriv(UTSATT(V.nr), { navn: V.navn, dato: V.dato });
  lukkTimer();
}

async function lagre() {
  const v = V; if (!v || v.opptatt) return;
  // et felt som er skrevet i, men ikke forlatt (onchange har ikke gått)
  v.felles = String(($("tiFelles") || {}).value || v.felles || "");
  if (v.felles.trim().length < 10) { v.tekstFeil = t("Skriv kort hva du har gjort – det er et krav for dokumentasjonen."); tegn(); const f = $("tiFelles"); if (f) f.focus(); return; }
  const rader = v.rader.filter(r => r.timer > 0 || r.tekst.trim()).map(r => Object.assign({ nokkel: r.linje.nokkel, timer: r.timer }, r.tekst.trim() ? { tekst: r.tekst.trim() } : {}));
  if (!rader.length) rader.push({ nokkel: v.rader[0].linje.nokkel, timer: 0 });
  const post = { prosjekt: v.nr, navn: v.navn, dato: v.dato, selskap: v.data.selskap, rader, tekst: v.felles.trim() };
  v.opptatt = true; v.feil = ""; tegn();
  try {
    const r = await hentMedFrist("/oppmote/timer", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(post) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      if (r.status === 429 || r.status >= 500) throw new Error("nett");
      v.opptatt = false;
      if (j.felt === "tekst") v.tekstFeil = j.feil; else v.feil = j.feil || ("HTTP " + r.status);
      tegn(); return;
    }
    v.lagret = { tid: j.lagret };
  } catch (_) {
    leggIKo(Object.assign({}, post, { tidKlient: new Date().toISOString() }));
    v.lagret = { ko: true };
  }
  v.opptatt = false;
  glemUtsatt(v.nr);
  tegn();
}

// Mikrofonen: teksten legges til i den felles teksten
let tale = null;
function snakk(knapp) {
  if (!SR) return;
  if (tale) { try { tale.stop(); } catch (_) {} return; }
  const r = new SR();
  r.lang = ({ no: "nb-NO", en: "en-US", pl: "pl-PL", lt: "lt-LT" })[(document.documentElement.lang || "no").slice(0, 2)] || "nb-NO";
  r.interimResults = false;
  r.onresult = (e) => {
    const tekst = Array.from(e.results).map(x => x[0].transcript).join(" ").trim();
    if (tekst && V) { V.felles = (V.felles ? V.felles.trim() + " " : "") + tekst; const f = $("tiFelles"); if (f) f.value = V.felles; }
  };
  r.onend = () => { tale = null; knapp.classList.remove("aktiv"); };
  tale = r; knapp.classList.add("aktiv");
  try { r.start(); } catch (_) { tale = null; knapp.classList.remove("aktiv"); }
}
