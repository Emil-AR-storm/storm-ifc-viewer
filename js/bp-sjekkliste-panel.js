// ☑ SJEKKLISTE-PANELET PÅ BYGGEPLASSEN (A: arket over modellen) – lastes først
// når noen åpner en sjekkliste (js/bp-sjekkliste.js). BYGGEPLAN 02.12.2026.
//
//   · Alt går gjennom Workeren (/bp/…) med ansattkaka. SharePoint er fasiten.
//   · «Utført av» = navnet du valgte (som ved innsjekk, bp_navn_<nr>), merket
//     «fra byggeplassen». «Ikke meg» bytter navn.
//   · Lås og live mens panelet er åpent: rommet sl:<omr>:<item-id>, felt
//     «punkt:<id>» (samme som Storm Prosjekter). Rommet lukkes når panelet lukkes
//     eller fanen skjules. Uten live: hentes lista hvert 30. sekund mens den er
//     åpen og synlig – ellers ingenting i bakgrunnen.
//   · Uten nett: svaret legges i kø på telefonen og sendes når nettet er tilbake
//     (fletting med start-verdiene, som ellers).
//   · Kan ikke lage, flytte eller slette markeringer eller sjekklister.
//   · v28.35 (16.12): blyanten ved overskriften gir sjekklista nytt navn (Title), også når
//     den er fullført. Ikke for endringsmeldinger. Feltet «tittel» i rommet låses mens
//     vinduet er åpent. Uten nett på byggeplassen: navnet sendes når nettet er tilbake.
import { $, esc } from "./state.js";
import { ikon } from "./state.js";   // egne ikoner i stedet for emoji (02.12)
import { t } from "./i18n.js";
import { varsel } from "./varsel.js";
import { apneRom } from "./rom.js";
import { enhetId, mittNavn, huskNavn } from "./bp-oppmote.js";
import { fargeFor, statusTekst } from "./bp-sjekkliste.js";
import { komprimer, bildeTid } from "./bp-bilde.js";

const KO = "bp_sj_ko";
const KO_NAVN = "bp_sj_navnko";   // v28.35: nye navn som venter på nett (én per sjekkliste)
const POLL_MS = 30000;
const SIG_MAKS = 60000;
const VALG = {
  ja_nei_ia: [["YES", "Ja"], ["NO", "Nei"], ["NA", "IR"]],
  ok_avvik_ia: [["OK", "OK"], ["DEVIATION", "Avvik"], ["NA", "IR"]]
};
const TEKST = ["tekst", "linje", "tall", "dato"];

let P = null;   // det åpne panelet: { prosjekt, m, sj, rom, poll, vedLukk, apneKommentar:Set, K }

// 🔌 KILDEN. Byggeplassen (standard) går gjennom Workeren (/bp/…). Kontoret
// (js/sjekkliste-sp.js) gir en kilde med samme svar, men rett mot SharePoint med
// Microsoft-innloggingen. Svar fra kall: { status, j }. Uten nett: kast.
const jsonSvar = async (r) => ({ status: r.status, j: await r.json().catch(() => ({})) });
const post = (url, body) => fetch(url, { method: "POST", headers: { "content-type": "application/json" }, credentials: "same-origin", body: JSON.stringify(body) }).then(jsonSvar);
export const BYGGEPLASS = {
  byggeplass: true,
  hent: (prosjekt, sid) => fetch("/bp/sjekkliste?prosjekt=" + prosjekt + "&sid=" + encodeURIComponent(sid), { credentials: "same-origin", cache: "no-store" }).then(jsonSvar),
  svar: (b) => post("/bp/sjekkliste/svar", b),
  fullfor: (b) => post("/bp/sjekkliste/fullfor", b),
  endreNavn: (b) => post("/bp/sjekkliste/navn", b),
  bilde: (fd) => fetch("/bp/sjekkliste/bilde", { method: "POST", body: fd, credentials: "same-origin" }).then(jsonSvar),
  miniatyr: (prosjekt, sid, b) => "/bp/sjekkliste/miniatyr?prosjekt=" + prosjekt + "&sid=" + encodeURIComponent(sid) + "&id=" + encodeURIComponent(b.id),
  rom: (o) => ({ opt: { worker: location.origin, enhet: "storm-byggeplass", meg: "bp:" + o.enhet }, avh: {
    token: async () => "byggeplass",
    fetch: (url, init) => String(url).endsWith("/rom/billett") ? fetch("/bp/rom/billett", { method: "POST", headers: { "content-type": "application/json" }, credentials: "same-origin", body: JSON.stringify({ prosjekt: o.prosjekt, sid: o.sid, navn: o.navn, enhet: o.enhet }) }) : fetch(url, init) } })
};
const K = () => (P && P.K) || BYGGEPLASS;

// 📤 Bildekøen på byggeplassen (js/bp-bildeko.js): lastes når panelet åpnes på
// byggeplassen. Hvert bilde går gjennom køen, så det virker likt med og uten nett.
let Q = null;
async function ko() {
  if (Q) return Q;
  Q = await import("./bp-bildeko.js");
  await Q.klar();
  Q.lytt((h) => {
    if (!P || P.K || !P.sj) return;
    if (h.hva === "sendt" && h.post.sid === P.sj.sid) {
      if (h.j && h.j.svar) { P.sj.svar[h.post.punktId] = h.j.svar; if (P.sj.status === "Ikke påbegynt") P.sj.status = "Pågående"; }
      tegn(); fmOppdater();
    } else if (h.hva === "avvist") {
      if (h.status === 409 && h.j && h.j.laast) { varsel(t("Sjekklista er fullført") + " – " + t("bildet ble ikke lagret.")); if (P.sj.sid === h.post.sid) hent(); }
      else varsel(t((h.j && h.j.feil) || "Fikk ikke sendt bildet."));
      tegn(); fmOppdater();
    } else if (h.hva === "pause" && h.status === 429) varsel(t((h.j && h.j.feil) || "For mange lagringer. Prøv igjen om en stund."));
    else if (h.hva === "endret") { tegn(); fmOppdater(); }
  });
  return Q;
}
// Fotomodus (js/bp-fotomodus.js) – lastes først når noen trykker «Ta bilder»
let FM = null;
const fmApen = () => !!(FM && FM.erApen());
const fmOppdater = () => { if (fmApen()) FM.oppdater(); };
// Bilder på et punkt: lagret i SharePoint + i køen på telefonen
const antallBilder = (pid) => (((P && P.sj && P.sj.svar[pid]) || {}).bilder || []).length + (Q && P && !P.K && P.sj ? Q.venterPaa(P.sj.sid, pid) : 0);

// ---------- køen (uten nett) ----------
const lesKo = () => { try { return JSON.parse(localStorage.getItem(KO) || "[]") || []; } catch (_) { return []; } };
const skrivKo = (l) => { try { localStorage.setItem(KO, JSON.stringify(l.slice(-200))); } catch (_) {} };
const lesNavnKo = () => { try { return JSON.parse(localStorage.getItem(KO_NAVN) || "[]") || []; } catch (_) { return []; } };
const skrivNavnKo = (l) => { try { localStorage.setItem(KO_NAVN, JSON.stringify(l.slice(-50))); } catch (_) {} };
let toemmer = false;
export async function toemKo() {
  if (toemmer || !navigator.onLine) return;
  toemmer = true;
  try {
    for (const post of lesKo()) {
      let r;
      try { r = await BYGGEPLASS.svar(post); }
      catch (_) { break; }   // fortsatt uten nett
      if (r.status === 409) {
        if (r.j.konflikter && r.j.konflikter.length) {
          const valg = await velgKonflikter(r.j.konflikter);
          if (valg) { post.valg = valg; const r2 = await BYGGEPLASS.svar(post).catch(() => null); if (!r2) break; }
        } else if (r.j.laast) varsel(t("Sjekklista er fullført") + " – " + t("svaret ditt ble ikke lagret."));
      } else if (r.status >= 500 || r.status === 429) break;
      skrivKo(lesKo().filter(x => x.id !== post.id));
    }
    // v28.35: nye navn som ble satt uten nett
    for (const post of lesNavnKo()) {
      let r;
      try { r = await BYGGEPLASS.endreNavn(post); }
      catch (_) { break; }
      if (r.status >= 500 || r.status === 429) break;
      if (r.status !== 200) varsel(t((r.j && r.j.feil) || "Fikk ikke lagret navnet – prøv igjen."));
      skrivNavnKo(lesNavnKo().filter(x => x.id !== post.id));
    }
  } finally { toemmer = false; }
  if (P && !P.K) hent();
}
addEventListener("online", toemKo);

// ---------- hjelpere ----------
const tom = (v) => v == null || v === "" || (Array.isArray(v) && !v.some(x => !tom(x))) || (typeof v === "object" && !Array.isArray(v) && !Object.values(v).some(x => !tom(x)));
function synlig(p, punkter, svar, d) {
  if (!p.visHvis || !p.visHvis.punktId) return true;
  if ((d || 0) > 20) return false;
  const q = punkter.find(x => x.id === p.visHvis.punktId);
  if (q && !synlig(q, punkter, svar, (d || 0) + 1)) return false;
  const v = svar[p.visHvis.punktId] ? svar[p.visHvis.punktId].verdi : "";
  return Array.isArray(v) ? v.map(String).includes(String(p.visHvis.svar)) : String(v) === String(p.visHvis.svar);
}
// Bilder punktet skal ha i fotomodus (malen, eller endret med − / + på denne enheten)
function fmAnt(p, sid) {
  let lok = ""; try { lok = localStorage.getItem("bp_fm_ant_" + sid + "_" + p.id) || ""; } catch (_) {}
  const v = lok !== "" ? Number(lok) : p.antallBilder != null ? Number(p.antallBilder) : 1;
  return isFinite(v) ? Math.max(0, Math.min(10, Math.round(v))) : 1;
}
// Med i fotomodus: synlig, eller venter på svaret over (som fmStatus i SP)
function synligFm(p, sj, d) {
  if (!p.visHvis || !p.visHvis.punktId) return true;
  if ((d || 0) > 20) return false;
  const q = sj.punkter.find(x => x.id === p.visHvis.punktId);
  if (!q || !synligFm(q, sj, (d || 0) + 1)) return false;
  const v = sj.svar[q.id] ? sj.svar[q.id].verdi : "";
  if (tom(v)) return true;
  return synlig(p, sj.punkter, sj.svar) || q.type === "flervalg";
}
const besvart = (p, s) => !!s && (p.type === "bilde" ? (s.bilder || []).length > 0 : !tom(s.verdi));
function mangler(sj) {
  return sj.punkter.filter(p => p.obligatorisk && synlig(p, sj.punkter, sj.svar) && !besvart(p, sj.svar[p.id]));
}
const altTekst = (a) => typeof a === "string" ? a : (a && (a.tekst || a.navn || a.verdi)) || "";
const kl = (iso) => { const d = new Date(iso); return isNaN(d) ? "" : d.toLocaleString("nb-NO", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }); };

// ---------- navnet ----------
async function sikreNavn(prosjekt, tving) {
  const har = mittNavn(prosjekt);
  if (har && !tving) return har;
  let navn = [];
  try { const r = await fetch("/oppmote?prosjekt=" + prosjekt, { credentials: "same-origin" }); if (r.ok) navn = ((await r.json()).personer || []).map(p => p.navn).filter(Boolean); } catch (_) {}
  return new Promise((svar) => {
    const bak = document.createElement("div");
    bak.className = "bp-sj-bak bp-sj-navnbak";
    bak.innerHTML = '<div class="bp-sj-ark" role="dialog" aria-modal="true"><div class="bp-sj-hode"><h3>' + ikon("person") + ' ' + esc(t("Hvem fyller ut?")) + '</h3><button type="button" class="bp-sj-x">✕</button></div>' +
      '<p class="bp-sj-hjelp">' + esc(t("Velg navnet ditt. Det står som «utført av» på svarene dine.")) + "</p>" +
      '<div class="bp-sj-navnliste">' + navn.map(n => '<button type="button" class="bp-sj-navn">' + esc(n) + "</button>").join("") + "</div>" +
      // et skjema: «Gå»/Enter på telefonens tastatur bruker navnet (rettet 02.12 – før skjedde ingenting)
      '<form class="bp-sj-annet"><input type="text" maxlength="80" autocomplete="name" enterkeyhint="done" placeholder="' + esc(t("Skriv navnet ditt")) + '"><button type="submit" class="primary">' + esc(t("Bruk")) + "</button></form>" +
      '<p class="bp-sj-feil bp-sj-navnfeil" hidden>' + esc(t("Skriv minst to bokstaver.")) + "</p></div>";
    document.body.appendChild(bak);
    const ferdig = (n) => { bak.remove(); if (n) huskNavn(prosjekt, n); svar(n || ""); };
    bak.querySelector(".bp-sj-x").onclick = () => ferdig("");
    bak.querySelectorAll(".bp-sj-navn").forEach(b => b.onclick = () => ferdig(b.textContent));
    const inp = bak.querySelector("input");
    bak.querySelector(".bp-sj-annet").onsubmit = (e) => {
      e.preventDefault();
      const n = inp.value.trim().replace(/\s+/g, " ");
      if (n.length >= 2) ferdig(n); else { bak.querySelector(".bp-sj-navnfeil").hidden = false; inp.focus(); }
    };
    if (!navn.length) setTimeout(() => { try { inp.focus(); } catch (_) {} }, 50);
  });
}

// ---------- konflikt ----------
async function velgKonflikter(konflikter) {
  const K = await import("./konflikt.js");
  const navn = { verdi: t("Svaret"), kommentar: t("Kommentar"), bilder: t("Bilder") };
  const v = await K.velg(konflikter.map(k => ({ felt: k.felt, min: k.din, server: k.server, tekst: k.tekst })), { navn: (k) => navn[k.felt] || k.felt });
  if (!v) return null;
  const ut = {};
  konflikter.forEach((k, i) => { ut[k.felt] = v[i] === "server" ? k.server : v[i] === "begge" ? [k.server, k.din].filter(x => !tom(x)).join("\n") : k.din; });
  return ut;
}

// ---------- åpne / lukke ----------
export async function apne(o) {
  lukk();
  // Utseendet FØR navnevelgeren: første gang (trykk rett på en nål) var stilen ikke
  // lastet, og velgeren havnet usynlig nederst på siden (rettet 02.12)
  stil();
  const kilde = o.kilde || BYGGEPLASS;
  const navn = kilde.navn ? await kilde.navn() : await sikreNavn(o.prosjekt);
  if (!navn) return;
  stil();
  P = { prosjekt: o.prosjekt, m: o.markering, sj: null, rom: null, romT: null, poll: null, vedLukk: o.vedLukk, apneKomm: new Set(), venter: new Set(), K: o.kilde || null, navn, ekstra: o.ekstra || null, navnEndret: o.navnEndret || null };
  const bak = document.createElement("div");
  bak.id = "bpSjPanel"; bak.className = "bp-sj-panel";
  bak.innerHTML = '<div class="bp-sj-hode"><div><div class="bp-sj-tittel"><h3>' + esc(o.markering.tittel || o.markering.sid) + '</h3><button type="button" class="bp-sj-lenke bp-sj-endre" hidden aria-label="' + esc(t("Endre navn")) + '" title="' + esc(t("Endre navn")) + '">' + ikon("rediger") + '</button></div><div class="bp-sj-under"></div></div><button type="button" class="bp-sj-x" aria-label="' + esc(t("Lukk")) + '">✕</button></div>' +
    '<div class="bp-sj-meg"></div><div class="bp-sj-live"></div><div class="bp-sj-innhold"><p class="bp-sj-hjelp">' + esc(t("Henter sjekklista …")) + "</p></div>";
  document.body.appendChild(bak);
  bak.querySelector(".bp-sj-x").onclick = lukk;
  bak.querySelector(".bp-sj-endre").onclick = () => endreNavn();
  bak.addEventListener("focusin", (e) => laas(e.target));
  bak.addEventListener("pointerdown", (e) => laas(e.target));
  bak.addEventListener("focusout", (e) => { const p = e.target.closest && e.target.closest("[data-pid]"); if (p && P && P.rom) setTimeout(() => { if (P && P.rom && !bak.contains(document.activeElement)) P.rom.slipp("punkt:" + p.dataset.pid); }, 300); });
  document.addEventListener("visibilitychange", synligEndret);
  tegnMeg();
  if (!P.K) { await toemKo(); try { await ko(); Q.toem(); } catch (_) {} }
  await hent();
  kobleRom();
  P && (P.poll = setInterval(() => { if (P && !document.hidden && (!P.romT || P.romT.status !== "live")) hent(); }, POLL_MS));
}
export function lukk() {
  document.removeEventListener("visibilitychange", synligEndret);
  if (fmApen()) FM.lukk();
  if (!P) { const el = $("bpSjPanel"); if (el) el.remove(); return; }
  try { P.rom && P.rom.lukk(); } catch (_) {}
  clearInterval(P.poll);
  const ferdig = P.vedLukk;
  P = null;
  const el = $("bpSjPanel"); if (el) el.remove();
  try { ferdig && ferdig(); } catch (_) {}
}
// Fanen skjult: rommet lukkes (ingen åpen forbindelse). Synlig igjen: hent og koble på nytt.
function synligEndret() {
  if (!P) return;
  if (document.hidden) { try { P.rom && P.rom.lukk(); } catch (_) {} P.rom = null; P.romT = null; tegnLive(); }
  else { hent(); kobleRom(); }
}

// ---------- data ----------
async function hent() {
  if (!P) return;
  const sid = P.m.sid;
  try {
    const r = await K().hent(P.prosjekt, sid, P.m);
    const j = r.j || {};
    if (!P || P.m.sid !== sid) return;
    if (r.status !== 200) { innhold('<p class="bp-sj-feil">' + esc(r.status === 403 || r.status === 404 ? t(j.feil || "Ingen tilgang") : t("Fikk ikke hentet sjekklista – prøv igjen.")) + "</p>"); return; }
    P.sj = j.sjekkliste;
    // v28.35: et nytt navn som venter på nett, vises til det er sendt
    const navnVenter = P.K ? null : lesNavnKo().filter(x => x.sid === sid).pop();
    if (navnVenter) { P.sj.tittel = navnVenter.tittel; P.sj.navnVenter = true; }
    // Det som står i køen (uten nett), vises som ditt svar til det er sendt
    for (const post of (P.K ? [] : lesKo()).filter(x => x.sid === sid)) {
      const s = P.sj.svar[post.punktId] = Object.assign({}, P.sj.svar[post.punktId] || {}, post.felter);
      s.venter = true;
    }
    tegn();
    fmOppdater();   // lukker fotomodus med beskjed hvis lista er låst underveis
  } catch (_) {
    if (!P.sj) innhold('<p class="bp-sj-feil">' + esc(t("Uten nett – sjekklista kan ikke åpnes nå.")) + "</p>");
  }
}
function kobleRom() {
  if (!P || !P.sj || P.sj.laast || P.rom || document.hidden || !P.sj.rom) return;
  const r = K().rom({ enhet: enhetId(), navn: P.navn, prosjekt: P.prosjekt, sid: P.sj.sid }) || {};
  P.rom = apneRom(P.sj.rom, Object.assign({
    endret: (tilstand) => { if (!P) return; P.romT = tilstand; tegnLaaser(); tegnLive(); },
    lagret: (felt) => { if (felt.some(f => String(f).startsWith("punkt:") || f === "tittel")) hent(); }
  }, r.opt || {}), r.avh);
}
function laas(el) {
  const p = el && el.closest && el.closest("[data-pid]");
  if (!p || !P || !P.rom) return;
  P.rom.laas("punkt:" + p.dataset.pid);
}

// Lagre ett punkt. felter: { verdi?, kommentar?, bilder? }
async function lagre(pid, felter) {
  if (!P || !P.sj || P.sj.laast) return;
  const gml = P.sj.svar[pid] || {};
  const start = {};
  for (const k of Object.keys(felter)) start[k] = gml[k] === undefined ? (k === "bilder" ? [] : "") : gml[k];
  const post = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), prosjekt: P.prosjekt, sid: P.sj.sid, punktId: pid, felter, start, navn: P.navn, enhet: enhetId() };
  // Vis med en gang
  P.sj.svar[pid] = Object.assign({}, gml, felter, { utfortAvNavn: post.navn, utfortFra: P.K ? "" : "byggeplass", utfortTid: new Date().toISOString() });
  tegn();
  await send(post, pid);
}
async function send(post, pid) {
  let r;
  try { r = await K().svar(post); }
  catch (_) {
    if (P && P.K) { varsel(t("Fikk ikke lagret – prøv igjen.")); return hent(); }
    skrivKo(lesKo().concat([post]));
    if (P && P.sj && P.sj.svar[pid]) P.sj.svar[pid].venter = true;
    varsel(t("Uten nett – svaret sendes når du har dekning igjen."));
    tegn(); return;
  }
  const j = r.j || {};
  if (r.status === 200) { if (P && P.sj) { P.sj.svar[pid] = j.svar; if (P.sj.status === "Ikke påbegynt") P.sj.status = "Pågående"; tegn(); } return; }
  if (r.status === 409 && j.konflikter) {
    // Konfliktvinduet vises ikke over kameraet – først når fotomodus er lukket
    if (fmApen() && P) { P.utsatt = (P.utsatt || []).concat([{ post, pid, konflikter: j.konflikter }]); return; }
    const valg = await velgKonflikter(j.konflikter);
    if (valg) { post.valg = valg; return send(post, pid); }
    return hent();
  }
  if (r.status === 409 && j.laast) { if (!fmApen()) varsel(t("Sjekklista er fullført")); return hent(); }
  if (r.status === 429) varsel(t(j.feil || "For mange lagringer. Prøv igjen om en stund."));
  else if (r.status === 403) varsel(t("Skriv koden først"));
  else varsel(t(j.feil || "Fikk ikke lagret – prøv igjen."));
  hent();
}

// Bildet gjøres mindre (1600 px, 0.8) og får datostempel før det sendes (js/bp-bilde.js).
// Byggeplassen: gjennom køen (fest=1 – bildet legges inn på punktet i samme kall).
// Kontoret: rett til SharePoint, så inn i «Bilder» med flettingen.
async function leggTilBilde(pid, fil, ferdig) {
  if (!P || !P.sj || P.sj.laast) return false;
  let blob = fil;
  if (!ferdig) { try { blob = await komprimer(fil, await bildeTid(fil)); } catch (_) { varsel(t("Fikk ikke lest bildet.")); return false; } }
  if (!P || !P.sj) return false;
  if (!P.K) {
    await ko();
    await Q.leggTil({ prosjekt: P.prosjekt, sid: P.sj.sid, punktId: pid, navn: P.navn, enhet: enhetId(), blob });
    if (!navigator.onLine) varsel(t("Uten nett – bildet sendes når du har dekning igjen."));
    tegn();
    return true;
  }
  P.venter.add(pid); tegn();
  try {
    const fd = new FormData();
    for (const [n, v] of Object.entries({ prosjekt: P.prosjekt, sid: P.sj.sid, punktId: pid, navn: P.navn, enhet: enhetId() })) fd.set(n, v);
    fd.set("fil", blob, "bilde.jpg");
    const r = await K().bilde(fd, blob);
    const j = r.j || {};
    if (r.status !== 200) { varsel(t(j.feil || "Fikk ikke sendt bildet.")); return false; }
    if (!P || !P.sj) return true;
    const gml = (P.sj.svar[pid] && P.sj.svar[pid].bilder) || [];
    P.venter.delete(pid);
    await lagre(pid, { bilder: gml.concat([j]) });
    return true;
  } catch (_) { varsel(t("Fikk ikke sendt bildet.")); return false; }
  finally { if (P) { P.venter.delete(pid); tegn(); } }
}

// ---------- fotomodus ----------
async function apneFotomodus() {
  if (!P || !P.sj || P.sj.laast) return;
  try { FM = FM || await import("./bp-fotomodus.js"); }
  catch (_) { varsel(t("Fikk ikke startet kameraet – prøv igjen.")); return; }
  if (!P || !P.sj) return;
  P.utsatt = [];
  await FM.apne({
    nokkel: P.sj.sid,
    sj: () => P && P.sj,
    antall: (pid) => antallBilder(pid),
    bilde: (pid, blob) => leggTilBilde(pid, blob, true),
    lagre: (pid, felter) => lagre(pid, felter),
    vedLukk: async () => {
      if (!P) return;
      tegn();
      // Konflikter fra «Svar først» o.l. vises nå, etter at kameraet er lukket
      const utsatt = P.utsatt || []; P.utsatt = [];
      for (const u of utsatt) {
        const valg = await velgKonflikter(u.konflikter);
        if (valg && P) { u.post.valg = valg; await send(u.post, u.pid); } else if (P) hent();
      }
    }
  });
}

// ---------- v28.35: nytt navn på sjekklista ----------
// Kan endres når som helst, også fullført/lukket (Emil 16.12). Ikke for endringsmeldinger.
const kanEndreNavn = () => !!(P && P.sj && !P.sj.em && K().endreNavn);
async function endreNavn() {
  if (!kanEndreNavn()) return;
  const holder = P.romT && P.romT.laaser && P.romT.laaser.tittel;
  if (holder) { varsel(t("{0} endrer navnet nå", holder.navn)); return; }
  try { P.rom && P.rom.laas("tittel"); } catch (_) {}
  const ny = await navnVindu(P.sj.tittel);
  try { P && P.rom && P.rom.slipp("tittel"); } catch (_) {}
  if (!ny || !P || !P.sj || ny === P.sj.tittel) return;
  await lagreNavn(ny);
}
function navnVindu(gammelt) {
  return new Promise((svar) => {
    const bak = document.createElement("div");
    bak.className = "bp-sj-bak bp-sj-navnbak";
    bak.innerHTML = '<div class="bp-sj-ark" role="dialog" aria-modal="true"><div class="bp-sj-hode"><h3>' + ikon("rediger") + " " + esc(t("Endre navn på sjekklista")) + '</h3><button type="button" class="bp-sj-x">✕</button></div>' +
      '<p class="bp-sj-hjelp">' + esc(t("Navnet vises i Storm IFC, Storm Prosjekter og når sjekklista sendes til byggherren.")) + "</p>" +
      '<form class="bp-sj-navnskjema"><input type="text" maxlength="250" enterkeyhint="done" class="bp-sj-tekst" value="' + esc(gammelt || "") + '">' +
      '<p class="bp-sj-feil bp-sj-navnfeil" hidden>' + esc(t("Navnet kan ikke være tomt")) + "</p>" +
      '<div class="bp-sj-knapper"><button type="button" class="bp-sj-avbryt">' + esc(t("Avbryt")) + '</button><button type="submit" class="primary">' + esc(t("Lagre")) + "</button></div></form></div>";
    document.body.appendChild(bak);
    const inp = bak.querySelector("input");
    const ferdig = (v) => { bak.remove(); svar(v); };
    bak.querySelector(".bp-sj-x").onclick = () => ferdig("");
    bak.querySelector(".bp-sj-avbryt").onclick = () => ferdig("");
    bak.querySelector("form").onsubmit = (e) => {
      e.preventDefault();
      const v = inp.value.replace(/\s+/g, " ").trim();
      if (!v) { bak.querySelector(".bp-sj-navnfeil").hidden = false; inp.focus(); return; }
      ferdig(v.slice(0, 250));
    };
    setTimeout(() => { try { inp.focus(); inp.select(); } catch (_) {} }, 50);
  });
}
async function lagreNavn(ny) {
  if (!P || !P.sj) return;
  const post = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), prosjekt: P.prosjekt, sid: P.sj.sid, tittel: ny, navn: P.navn, enhet: enhetId() };
  let r;
  try { r = await K().endreNavn(post); }
  catch (_) {
    if (!P) return;
    if (P.K) { varsel(t("Fikk ikke lagret navnet – prøv igjen.")); return; }
    skrivNavnKo(lesNavnKo().filter(x => x.sid !== post.sid).concat([post]));
    P.sj.tittel = ny; P.sj.navnVenter = true; P.m.tittel = ny;
    varsel(t("Uten nett – navnet sendes når du har dekning igjen."));
    tegn(); return;
  }
  const j = r.j || {};
  if (r.status !== 200) { varsel(t(j.feil || "Fikk ikke lagret navnet – prøv igjen.")); return hent(); }
  if (!P || !P.sj) return;
  P.sj.tittel = j.tittel || ny; P.sj.navnVenter = false; P.m.tittel = P.sj.tittel;
  if (P.K) { try { P.rom && P.rom.lagret(["tittel"]); } catch (_) {} }   // byggeplassen: Workeren sier fra til rommet
  tegn();
  varsel(j.bildemappe === "beholdt" ? t("Navnet er endret. Bildemappa beholder det gamle navnet.") : t("Navnet er endret."));
  try { P.navnEndret && P.navnEndret(P.m, P.sj.tittel); } catch (_) {}
}

// ---------- fullfør (med signatur) ----------
async function fullfor() {
  if (!P || !P.sj) return;
  const mgl = mangler(P.sj);
  if (mgl.length) { varsel(t("Svar på alle obligatoriske punkter først:") + " " + mgl.map(p => p.nr || p.id).join(", ")); return; }
  const sig = await signatur(P.navn);
  if (!sig) return;
  try {
    const r = await K().fullfor({ prosjekt: P.prosjekt, sid: P.sj.sid, navn: P.navn, enhet: enhetId(), signatur: sig });
    const j = r.j || {};
    if (r.status === 200) { varsel(t("Sjekklista er fullført.")); try { P.rom && P.rom.lukk(); } catch (_) {} P.rom = null; return hent(); }
    if (j.mangler && j.mangler.punkter && j.mangler.punkter.length) varsel(t("Svar på alle obligatoriske punkter først:") + " " + j.mangler.punkter.join(", "));
    else varsel(t(j.feil || "Fikk ikke fullført – prøv igjen."));
    hent();
  } catch (_) { varsel(t("Fullføring krever nett.")); }
}
function signatur(navn) {
  return new Promise((svar) => {
    const bak = document.createElement("div");
    bak.className = "bp-sj-bak";
    bak.innerHTML = '<div class="bp-sj-ark"><div class="bp-sj-hode"><h3>' + ikon("signatur") + ' ' + esc(t("Signer")) + '</h3><button type="button" class="bp-sj-x">✕</button></div>' +
      '<p class="bp-sj-hjelp">' + esc(navn) + " · " + esc(t("fra byggeplassen")) + '</p><canvas class="bp-sj-sig" width="600" height="220"></canvas>' +
      '<div class="bp-sj-knapper"><button type="button" class="bp-sj-tom">' + esc(t("Tøm")) + '</button><button type="button" class="primary bp-sj-ok">' + esc(t("Signer og fullfør")) + "</button></div></div>";
    document.body.appendChild(bak);
    const c = bak.querySelector("canvas"), x = c.getContext("2d");
    x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.lineWidth = 3; x.lineCap = "round"; x.strokeStyle = "#11161d";
    let tegner = false, strek = 0;
    const pkt = (e) => { const r = c.getBoundingClientRect(); return [(e.clientX - r.left) * c.width / r.width, (e.clientY - r.top) * c.height / r.height]; };
    c.addEventListener("pointerdown", (e) => { tegner = true; c.setPointerCapture(e.pointerId); const [a, b] = pkt(e); x.beginPath(); x.moveTo(a, b); });
    c.addEventListener("pointermove", (e) => { if (!tegner) return; const [a, b] = pkt(e); x.lineTo(a, b); x.stroke(); strek++; });
    c.addEventListener("pointerup", () => { tegner = false; });
    c.style.touchAction = "none";
    const ferdig = (v) => { bak.remove(); svar(v); };
    bak.querySelector(".bp-sj-x").onclick = () => ferdig(null);
    bak.querySelector(".bp-sj-tom").onclick = () => { x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); strek = 0; };
    bak.querySelector(".bp-sj-ok").onclick = () => {
      if (strek < 5) { varsel(t("Tegn signaturen din først.")); return; }
      let d = c.toDataURL("image/png");
      if (d.length > SIG_MAKS) d = c.toDataURL("image/jpeg", 0.7);
      if (d.length > SIG_MAKS) d = c.toDataURL("image/jpeg", 0.4);
      ferdig(d);
    };
  });
}

// ---------- tegning ----------
function innhold(html) { const el = document.querySelector("#bpSjPanel .bp-sj-innhold"); if (el) el.innerHTML = html; }
function tegnMeg() {
  const el = document.querySelector("#bpSjPanel .bp-sj-meg");
  if (!el || !P) return;
  el.innerHTML = ikon("person") + " " + esc(t("Du fyller ut som")) + " <b>" + esc(P.navn) + "</b>" + (P.K ? "" : ' <button type="button" class="bp-sj-lenke">' + esc(t("Ikke meg")) + "</button>") +
    (P.ekstra ? P.ekstra.html : "");
  if (P.ekstra && P.ekstra.koble) P.ekstra.koble(el);
  if (P.K) return;
  el.querySelector("button").onclick = async () => { const n = await sikreNavn(P.prosjekt, true); if (n && P) { P.navn = n; try { P.rom && P.rom.lukk(); } catch (_) {} P.rom = null; tegnMeg(); kobleRom(); } };
}
function tegnLive() {
  const el = document.querySelector("#bpSjPanel .bp-sj-live");
  if (!el || !P) return;
  const T = P.romT;
  if (P.sj && P.sj.laast) { el.textContent = ""; return; }
  if (T && T.status === "live") el.innerHTML = '<span class="bp-sj-livepunkt pa"></span>' + esc(t("Live – kontoret ser svarene med en gang")) + (T.andre && T.andre.length ? " · " + esc(t("Også inne:")) + " " + T.andre.map(d => esc(d.navn)).join(", ") : "");
  else el.innerHTML = '<span class="bp-sj-livepunkt"></span>' + esc(t("Live er av – lista hentes hvert 30. sekund"));
}
function tegnLaaser() {
  const panel = $("bpSjPanel");
  if (!panel || !P) return;
  const l = (P.romT && P.romT.laaser) || {};
  panel.querySelectorAll("[data-pid]").forEach(el => {
    const x = l["punkt:" + el.dataset.pid];
    el.classList.toggle("bp-sj-laast", !!x);
    if (x) el.setAttribute("inert", ""); else el.removeAttribute("inert");
    const merke = el.querySelector(".bp-sj-laasmerke");
    if (merke) merke.innerHTML = x ? ikon("laas") + " " + esc(x.navn + " " + t("skriver her nå")) : "";
  });
}
function punktHtml(p, s, laast) {
  const v = s ? s.verdi : "";
  let felt = "";
  if (!p.kanFylles) felt = '<p class="bp-sj-hjelp">' + esc(t("Fyll ut i Storm Prosjekter")) + "</p>";
  else if (p.type === "info") felt = "";
  else if (VALG[p.type]) felt = '<div class="bp-sj-valg">' + VALG[p.type].map(([k, n]) => '<button type="button" data-v="' + k + '" class="' + (v === k ? "på " + (k === "DEVIATION" || k === "NO" ? "rød" : k === "NA" ? "grå" : "grønn") : "") + '"' + (laast ? " disabled" : "") + ">" + esc(t(n)) + "</button>").join("") + "</div>";
  else if (p.type === "enkeltvalg" || p.type === "flervalg") {
    const valgt = p.type === "flervalg" ? (Array.isArray(v) ? v : []) : [v];
    felt = '<div class="bp-sj-valg bp-sj-alt">' + p.alternativer.map(altTekst).filter(Boolean).map(a => '<button type="button" data-a="' + esc(a) + '" class="' + (valgt.includes(a) ? "på grønn" : "") + '"' + (laast ? " disabled" : "") + ">" + esc(a) + "</button>").join("") + "</div>";
  } else if (TEKST.includes(p.type)) {
    const type = p.type === "dato" ? "date" : "text";
    felt = p.type === "tekst" ? '<textarea rows="2" class="bp-sj-tekst"' + (laast ? " disabled" : "") + ">" + esc(v || "") + "</textarea>"
      : '<input class="bp-sj-tekst" type="' + type + '"' + (p.type === "tall" ? ' inputmode="decimal"' : "") + ' value="' + esc(v || "") + '"' + (laast ? " disabled" : "") + ">";
  }
  const bilder = (s && s.bilder) || [];
  const lokale = Q && !P.K ? Q.venter(P.sj.sid).filter(x => x.punktId === p.id) : [];
  const bildeHtml = (p.bilder || bilder.length || lokale.length) ? '<div class="bp-sj-bilder">' + bilder.map(b => { const u = K().miniatyr(P.prosjekt, P.sj.sid, b); return '<img loading="lazy" alt="" data-bid="' + esc(b.id) + '"' + (typeof u === "string" ? ' src="' + esc(u) + '"' : "") + ">"; }).join("") +
    lokale.map(x => '<span class="bp-sj-lokal" title="' + esc(t("venter på nett")) + '"><img alt="" src="' + esc(x.url) + '"><span>' + esc(navigator.onLine ? t("Sender …") : t("venter på nett")) + "</span></span>").join("") +
    (p.bilder && !laast ? '<label class="bp-sj-foto">' + ikon("kamera") + ' ' + esc(P.venter.has(p.id) ? t("Sender …") : t("Ta bilde")) + '<input type="file" accept="image/*" capture="environment" hidden></label>' : "") + "</div>" : "";
  const komm = s && s.kommentar;
  const kommHtml = p.kanFylles && p.type !== "info" ? (P.apneKomm.has(p.id) || komm ? '<textarea rows="2" class="bp-sj-komm" placeholder="' + esc(t("Kommentar")) + '"' + (laast ? " disabled" : "") + ">" + esc(komm || "") + "</textarea>"
    : (laast ? "" : '<button type="button" class="bp-sj-lenke bp-sj-kommknapp">' + ikon("svar") + ' ' + esc(t("Kommentar")) + "</button>")) : "";
  const hvem = s && s.utfortAvNavn ? '<div class="bp-sj-hvem">' + esc(t("Utført av")) + " " + esc(s.utfortAvNavn) + (s.utfortFra === "byggeplass" ? " · " + esc(t("fra byggeplassen")) : "") + (s.utfortTid ? " · " + esc(kl(s.utfortTid)) : "") + (s.venter ? " · " + esc(t("venter på nett")) : "") + "</div>" : "";
  return '<div class="bp-sj-p" data-pid="' + esc(p.id) + '"><b>' + esc((p.nr ? p.nr + ". " : "") + p.tekst) + (p.obligatorisk ? "" : ' <span class="bp-sj-valgfri">(' + esc(t("valgfritt")) + ")</span>") + "</b>" +
    (p.hjelpetekst ? '<div class="bp-sj-hjelp">' + esc(p.hjelpetekst) + "</div>" : "") + felt + bildeHtml + kommHtml + hvem + '<div class="bp-sj-laasmerke"></div></div>';
}
function tegn() {
  const panel = $("bpSjPanel");
  if (!panel || !P || !P.sj) return;
  const sj = P.sj, laast = sj.laast;
  const m = { status: sj.status, avvik: Object.values(sj.svar).filter(s => s && s.verdi === "DEVIATION").length };
  panel.querySelector("h3").textContent = sj.tittel + (sj.navnVenter ? " · " + t("venter på nett") : "");
  const blyant = panel.querySelector(".bp-sj-endre"); if (blyant) blyant.hidden = !kanEndreNavn();
  const bes = sj.punkter.filter(p => p.type !== "info" && synlig(p, sj.punkter, sj.svar) && besvart(p, sj.svar[p.id])).length;
  const alle = sj.punkter.filter(p => p.type !== "info" && synlig(p, sj.punkter, sj.svar)).length;
  panel.querySelector(".bp-sj-under").innerHTML = '<span class="bp-sj-prikk" style="background:' + fargeFor(m) + '"></span>' + esc({ SE: "Storm Entreprenør", SB: "Storm Betong", SS: "Storm Stål" }[sj.omr] || sj.omr) + " · " + esc(statusTekst(m)) + " · " + bes + " " + esc(t("av")) + " " + alle + " " + esc(t("punkter"));
  const fokus = document.activeElement && panel.contains(document.activeElement) && document.activeElement.closest("[data-pid]");
  if (fokus && /TEXTAREA|INPUT/.test(document.activeElement.tagName)) { tegnLaaser(); return; }   // ikke tegn over det du skriver
  let html = "";
  // 📷 «Ta bilder (N punkter)» – bare når lista ikke er låst og noen punkter skal ha bilder
  if (!laast) {
    const n = sj.punkter.filter(p => (p.bilder || p.type === "bilde") && fmAnt(p, sj.sid) > 0 && synligFm(p, sj)).length;
    if (n) html += '<button type="button" class="bp-sj-fotomodus">' + ikon("kamera") + " " + esc(t("Ta bilder ({0} punkter)", n)) + "</button>";
  }
  if (laast) html += '<p class="bp-sj-ferdig">' + ikon("hake") + ' ' + esc(t("Sjekklista er fullført")) + (sj.fullfortAvNavn ? " – " + esc(sj.fullfortAvNavn) + (sj.fullfortFra === "byggeplass" ? " (" + esc(t("fra byggeplassen")) + ")" : "") : "") + "</p>";
  for (const side of sj.sider) {
    const pk = sj.punkter.filter(p => p.side === side.id && synlig(p, sj.punkter, sj.svar));
    if (!pk.length) continue;
    html += '<h4 class="bp-sj-side">' + esc(side.tittel) + "</h4>" + pk.map(p => punktHtml(p, sj.svar[p.id], laast)).join("");
  }
  if (!laast) {
    const mgl = mangler(sj);
    html += '<button type="button" class="primary bp-sj-fullfor"' + (mgl.length ? " disabled" : "") + ">" + esc(t("Fullfør sjekkliste")) + "</button>" +
      (mgl.length ? '<p class="bp-sj-hjelp">' + esc(t("Mangler:")) + " " + esc(mgl.map(p => p.nr || p.id).join(", ")) + "</p>" : "");
  }
  innhold(html);
  koble(panel);
  // Kontoret: miniatyrene kommer som løfter (Graph gir korte, ferdig signerte adresser)
  if (P.K) panel.querySelectorAll("img[data-bid]:not([src])").forEach(img => {
    const b = { id: img.dataset.bid };
    Promise.resolve(K().miniatyr(P.prosjekt, P.sj.sid, b)).then(u => { if (u) img.src = u; }).catch(() => {});
  });
  tegnLaaser(); tegnLive();
}
function koble(panel) {
  panel.querySelectorAll("[data-pid]").forEach(el => {
    const pid = el.dataset.pid, p = P.sj.punkter.find(x => x.id === pid);
    el.querySelectorAll(".bp-sj-valg button[data-v]").forEach(b => b.onclick = () => lagre(pid, { verdi: (P.sj.svar[pid] || {}).verdi === b.dataset.v ? "" : b.dataset.v }));
    el.querySelectorAll(".bp-sj-alt button[data-a]").forEach(b => b.onclick = () => {
      const a = b.dataset.a, v = (P.sj.svar[pid] || {}).verdi;
      if (p.type === "flervalg") { const l = Array.isArray(v) ? v.slice() : []; const i = l.indexOf(a); if (i >= 0) l.splice(i, 1); else l.push(a); lagre(pid, { verdi: l }); }
      else lagre(pid, { verdi: v === a ? "" : a });
    });
    const tx = el.querySelector(".bp-sj-tekst");
    if (tx) tx.addEventListener("change", () => { const ny = tx.value; if (ny !== ((P.sj.svar[pid] || {}).verdi || "")) lagre(pid, { verdi: ny }); });
    const km = el.querySelector(".bp-sj-komm");
    if (km) km.addEventListener("change", () => { if (km.value !== ((P.sj.svar[pid] || {}).kommentar || "")) lagre(pid, { kommentar: km.value }); });
    const kk = el.querySelector(".bp-sj-kommknapp");
    if (kk) kk.onclick = () => { P.apneKomm.add(pid); tegn(); const n = panel.querySelector('[data-pid="' + CSS.escape(pid) + '"] .bp-sj-komm'); if (n) n.focus(); };
    const fil = el.querySelector(".bp-sj-foto input");
    if (fil) fil.addEventListener("change", () => { const f = fil.files && fil.files[0]; if (f) leggTilBilde(pid, f); });
  });
  const fb = panel.querySelector(".bp-sj-fullfor");
  if (fb) fb.onclick = fullfor;
  const fm = panel.querySelector(".bp-sj-fotomodus");
  if (fm) fm.onclick = apneFotomodus;
}

let stilLagt = false;
export function stil() {
  if (stilLagt) return; stilLagt = true;
  const s = document.createElement("style");
  // 🌗 Lyst og mørkt tema (Emil 02.12): fargene står som variabler og følger
  // html[data-tema] (js/tema.js) både på kontoret og på byggeplassen. Knapper,
  // felt og etiketter nullstilles her, så storm.css sine temafarger ikke gir
  // mørk tekst på mørk knapp (som «Avbryt» i malvelgeren).
  s.textContent = `
.bp-sj-panel,.bp-sj-bak .bp-sj-ark{--sj-bg:#fff;--sj-tx:#11161d;--sj-mut:#5b6573;--sj-svak:#8a94a3;--sj-kant:#c9d0d9;--sj-linje:#e3e7ec;--sj-felt:#fff;--sj-knapp:#fff;--sj-info:#eef3f8;--sj-ok-bg:#e8f6ec;--sj-ok-tx:#1d6b35;--sj-mork:#11161d;--sj-mork-tx:#fff}
html[data-tema="mork"] .bp-sj-panel,html[data-tema="mork"] .bp-sj-bak .bp-sj-ark{--sj-bg:#1b222c;--sj-tx:#e6ebf1;--sj-mut:#9aa6b5;--sj-svak:#7d8896;--sj-kant:#3a4554;--sj-linje:#2c3542;--sj-felt:#11161d;--sj-knapp:#232b36;--sj-info:#232b36;--sj-ok-bg:#163522;--sj-ok-tx:#7fd69b;--sj-mork:#e6ebf1;--sj-mork-tx:#11161d}
.bp-sj-panel{position:fixed;left:0;right:0;bottom:0;max-height:72vh;z-index:60;background:var(--sj-bg);color:var(--sj-tx);border-radius:16px 16px 0 0;box-shadow:0 -6px 24px #0006;display:flex;flex-direction:column;padding:12px 14px calc(12px + env(safe-area-inset-bottom));font:15px system-ui,sans-serif}
.bp-sj-panel .bp-sj-innhold{overflow:auto;flex:1;-webkit-overflow-scrolling:touch}
.bp-sj-hode{display:flex;justify-content:space-between;align-items:flex-start;gap:8px}.bp-sj-hode h3{margin:0;font-size:17px;color:var(--sj-tx)}
.bp-sj-tittel{display:flex;align-items:center;gap:4px}.bp-sj-panel .bp-sj-endre{padding:4px 6px;text-decoration:none;color:var(--sj-mut)}.bp-sj-navnskjema .bp-sj-tekst{font-size:16px}
.bp-sj-under,.bp-sj-hjelp,.bp-sj-hvem,.bp-sj-live,.bp-sj-side{color:var(--sj-mut);font-size:13px}.bp-sj-hvem{margin-top:4px}.bp-sj-live{font-size:12px;margin-bottom:6px}
.bp-sj-meg{background:var(--sj-info);color:var(--sj-tx);border-radius:8px;padding:6px 10px;font-size:13px;margin:8px 0 4px}
.bp-sj-p{border-top:1px solid var(--sj-linje);padding:10px 0}.bp-sj-p>b{display:block;margin-bottom:6px;font-weight:600;color:var(--sj-tx)}
.bp-sj-side{margin:12px 0 2px;font-size:14px}
/* knappene: én nullstilling, så de spesielle */
.bp-sj-panel button,.bp-sj-bak .bp-sj-ark button{background:var(--sj-knapp);color:var(--sj-tx);border:1px solid var(--sj-kant);border-radius:8px;padding:8px 12px;font:inherit;cursor:pointer;box-shadow:none;text-shadow:none}
.bp-sj-panel button:disabled,.bp-sj-bak .bp-sj-ark button:disabled{opacity:.45;cursor:default}
.bp-sj-panel .bp-sj-x,.bp-sj-bak .bp-sj-ark .bp-sj-x,.bp-sj-panel .bp-sj-lenke,.bp-sj-bak .bp-sj-ark .bp-sj-lenke,.bp-sj-bak .bp-sj-ark .bp-sj-apne,.bp-sj-bak .bp-sj-ark .bp-sj-vis{background:none;border:0;color:var(--sj-tx)}
.bp-sj-x{font-size:20px;padding:4px 8px}.bp-sj-panel .bp-sj-lenke,.bp-sj-bak .bp-sj-ark .bp-sj-lenke{text-decoration:underline;padding:2px 4px}
.bp-sj-panel .primary,.bp-sj-bak .bp-sj-ark .primary,.bp-sj-panel .bp-sj-fullfor{background:var(--sj-mork);color:var(--sj-mork-tx);border:0;font-weight:600}
.bp-sj-fullfor{width:100%;margin-top:12px;padding:12px;border-radius:10px;text-align:center}
.bp-sj-valg{display:flex;gap:6px;flex-wrap:wrap}.bp-sj-panel .bp-sj-valg button{flex:1;min-width:64px;padding:10px 0;font-weight:600;font-size:15px;text-align:center;justify-content:center}
.bp-sj-panel .bp-sj-valg button.på.grønn{background:#2e9b4f;border-color:#2e9b4f;color:#fff}.bp-sj-panel .bp-sj-valg button.på.rød{background:#d23b3b;border-color:#d23b3b;color:#fff}.bp-sj-panel .bp-sj-valg button.på.grå{background:#8a94a3;border-color:#8a94a3;color:#fff}
/* felt */
.bp-sj-panel input,.bp-sj-panel textarea,.bp-sj-panel select,.bp-sj-bak .bp-sj-ark input,.bp-sj-bak .bp-sj-ark textarea,.bp-sj-bak .bp-sj-ark select{background:var(--sj-felt);color:var(--sj-tx);border:1px solid var(--sj-kant);border-radius:8px;padding:8px;font:inherit;box-sizing:border-box}
.bp-sj-tekst,.bp-sj-komm{width:100%;margin-top:6px}
.sj-ny-felt{display:block;margin:10px 0 4px;color:var(--sj-mut);font-size:13px}.sj-ny-felt input,.sj-ny-felt select{display:block;width:100%;margin-top:4px;font-size:15px}
.sj-ny-maler{max-height:42vh;overflow:auto}
.bp-sj-bilder{display:flex;gap:6px;flex-wrap:wrap;margin-top:6px}.bp-sj-bilder img{width:64px;height:64px;object-fit:cover;border-radius:6px;background:var(--sj-linje)}
.bp-sj-foto{display:inline-flex;align-items:center;gap:4px;border:1px dashed var(--sj-kant);border-radius:8px;padding:8px 10px;font-size:13px;color:var(--sj-tx)}
.bp-sj-laast{opacity:.55}.bp-sj-laasmerke{font-size:12px;color:#d98a00}
.bp-sj-ferdig{background:var(--sj-ok-bg);color:var(--sj-ok-tx);border-radius:8px;padding:8px 10px}
.bp-sj-feil{color:#e5484d}.bp-sj-valgfri{font-weight:400;color:var(--sj-svak);font-size:12px}
.bp-sj-livepunkt{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:6px;background:var(--sj-svak)}.bp-sj-livepunkt.pa{background:#2e9b4f}
.bp-sj-panel .ikon,.bp-sj-bak .ikon,.bp-sj-knapp .ikon{width:1.05em;height:1.05em;vertical-align:-.15em}
.bp-sj-prikk{display:inline-block;width:12px;height:12px;border-radius:50%;margin-right:6px;vertical-align:-1px}
.bp-sj-bak{position:fixed;inset:0;z-index:70;background:#0008;display:flex;align-items:flex-end;justify-content:center}
.bp-sj-bak .bp-sj-ark{background:var(--sj-bg);color:var(--sj-tx);width:100%;max-width:560px;max-height:86vh;overflow:auto;border-radius:16px 16px 0 0;padding:14px;font:15px system-ui,sans-serif;box-sizing:border-box}
@media (min-width:700px){.bp-sj-bak{align-items:center}.bp-sj-bak .bp-sj-ark{border-radius:14px}}
.bp-sj-navnliste{display:flex;flex-direction:column;gap:6px;margin:8px 0}.bp-sj-bak .bp-sj-ark .bp-sj-navn{padding:12px;text-align:left;font-size:15px}
.bp-sj-bak .bp-sj-ark .bp-sj-navn.på{border-color:#e5484d;box-shadow:inset 0 0 0 1px #e5484d}
.bp-sj-annet{display:flex;gap:6px}.bp-sj-annet input{flex:1}
.bp-sj-sig{width:100%;height:auto;border:1px solid var(--sj-kant);border-radius:8px;background:#fff;margin:8px 0}
.bp-sj-knapper{display:flex;gap:8px;justify-content:flex-end;margin-top:10px}
.bp-sj-rad{display:flex;align-items:center;gap:8px;border-top:1px solid var(--sj-linje);padding:10px 0}.bp-sj-apne{flex:1;text-align:left;font:inherit;display:flex;flex-direction:column}.bp-sj-apne span{font-size:12px;color:var(--sj-mut)}.bp-sj-vis{font-size:20px}
.bp-sj-kontor{margin-top:4px}
.bp-sj-panel .bp-sj-fotomodus{display:flex;align-items:center;justify-content:center;gap:6px;width:100%;margin:6px 0 8px;padding:12px;border-radius:10px;font-weight:600;background:var(--sj-mork);color:var(--sj-mork-tx);border:0}
.bp-sj-lokal{position:relative;display:inline-block;width:64px;height:64px}.bp-sj-lokal img{opacity:.6}.bp-sj-lokal span{position:absolute;left:2px;right:2px;bottom:2px;font-size:10px;line-height:1.2;text-align:center;background:#000a;color:#fff;border-radius:4px;padding:1px 2px}
.bp-sj-knapp{margin-left:6px}.bp-sj-tall{background:#e0a400;color:#fff;border-radius:9px;padding:0 6px;font-size:12px}
`;
  document.head.appendChild(s);
}
