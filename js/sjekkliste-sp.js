// ☑ SJEKKLISTE-MARKERINGER PÅ KONTORET – SharePoint-kilden (BYGGEPLAN 02.12.2026, del 2b)
//
// Storm IFC (og 3D-fanen i Storm Prosjekter, som er Storm IFC innebygd) leser og
// skriver sjekklistene rett i SharePoint med brukerens egen Microsoft-innlogging.
// Samme lister, kolonner og regler som Storm Prosjekter (SVAR fra SP 02.12):
//   Sjekklister + SjekklisteSvar i selskapet (SE/SB/SS), SjekklisteMaler i StormProsjekter.
// Fletting: flett3 + SL_REGLER (kopiert fra SP, js/samtidig.js), If-Match, 412 → les på nytt.
// Panelet er det samme som på byggeplassen (js/bp-sjekkliste-panel.js); denne fila
// gir det en «kilde» med samme svar som Workerens /bp/-ruter.
import { S } from "./state.js";
import { flett3 } from "./samtidig.js";
import { SELSKAPSDELING } from "./config.js";
import { dokInnstilling, slutterPaaBibliotek } from "./legg-i-prosjekt-regn.js";
import { MAPPER, GAMMELT_NAVN, velgUndermappe } from "./mapper.js";

const GRAPH = "https://graph.microsoft.com/v1.0";
const HOST = "stormentrepreno.sharepoint.com";
const STEDER = { SE: "/sites/StormEntreprenor", SB: "/sites/StormBetong", SS: "/sites/StormStal", SP: "/sites/StormProsjekter" };
const PREFER = { Prefer: "HonorNonIndexedQueriesWarningMayFailRandomly" };
export const LAAST = ["Fullført", "Lukket"];
const ENKLE = ["ja_nei_ia", "ok_avvik_ia", "tekst", "linje", "dato", "tall", "enkeltvalg", "flervalg", "bilde", "info"];
const FASTE = { ja_nei_ia: ["YES", "NO", "NA"], ok_avvik_ia: ["OK", "DEVIATION", "NA"] };
const SVAR_VALG = { OK: "OK", DEVIATION: "Avvik", NA: "IR" };
const SL_REGLER = { Bilder: { json: true, liste: b => b.id }, UtfortAvEpost: "min", UtfortAvNavn: "min", UtfortTid: "min", Kommentar: "tekst" };
const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";
const lesJ = (v, std) => { if (v == null || v === "") return std === undefined ? null : std; if (typeof v !== "string") return v; try { return JSON.parse(v); } catch (_) { return std === undefined ? null : std; } };
// Samme regel som trygtMappenavn i Storm Prosjekter (graph.js)
export const mappenavn = (s) => String(s || "").replace(/["*:<>?\/\\|#%]/g, "-").replace(/\s+/g, " ").trim().replace(/\.+$/, "");

// ---------- innlogging og kall ----------
let tokenFn = null;
export const _tokenFor = (fn) => { tokenFn = fn; for (const k of Object.keys(steder)) delete steder[k]; for (const k of Object.keys(disker)) delete disker[k]; malBuffer = null; };   // testene
async function token() { if (tokenFn) return tokenFn(); const sp = await import("./sharepoint.js"); const t = await sp.spToken(); if (!t) throw new Error("Logg inn på SharePoint først."); return t; }
export function konto() {
  try { const a = S.msalApp && S.msalApp.getActiveAccount(); return { navn: (a && (a.name || a.username)) || "", epost: (a && a.username) || "" }; }
  catch (_) { return { navn: "", epost: "" }; }
}
async function kall(metode, sti, body, ekstra) {
  const tok = await token();
  const h = Object.assign({ Authorization: "Bearer " + tok }, ekstra || {});
  const raa = body instanceof Blob || body instanceof ArrayBuffer;
  if (body !== undefined && !raa) h["content-type"] = "application/json";
  return fetch(/^https:/.test(sti) ? sti : GRAPH + sti, { method: metode, headers: h, body: body === undefined ? undefined : raa ? body : JSON.stringify(body) });
}
const steder = {};
// Prosjektbiblioteket i selskapet. Visningsnavnet er «Storm Betong prosjekter» o.l.,
// så det finnes på ADRESSEN (…/Prosjektdokumenter), ikke på navnet (rettet 02.12).
const disker = {};
// Flyttingen 03.12: står selskapet i SELSKAPSDELING.dokumenter, ligger mappene på
// dokumentnettstedet (samme regel som dokDisk i legg-i-prosjekt-graph.js). Aldri tilbake
// til det gamle biblioteket.
async function disk(omr) {
  if (disker[omr]) return disker[omr];
  const dok = dokInnstilling(SELSKAPSDELING.dokumenter, omr);
  if (dok) {
    const navn = dok.navn || (SELSKAPSDELING.mapper && SELSKAPSDELING.mapper[omr]) || omr;
    const ingen = () => Object.assign(new Error("Du har ikke tilgang til dokumentnettstedet til " + navn), { status: 403 });
    const s = await kall("GET", "/sites/" + HOST + ":" + dok.site + "?$select=id");
    if (s.status === 401 || s.status === 403 || s.status === 404) throw ingen();
    if (!s.ok) throw new Error("Graph " + s.status);
    const r2 = await kall("GET", "/sites/" + (await s.json()).id + "/drives?$select=id,webUrl");
    if (r2.status === 401 || r2.status === 403) throw ingen();
    if (!r2.ok) throw new Error("Graph " + r2.status);
    const d2 = ((await r2.json()).value || []).find(x => slutterPaaBibliotek(x.webUrl, dok.bibliotek));
    if (!d2) throw new Error("Fant ikke biblioteket «" + dok.bibliotek + "» på dokumentnettstedet til " + navn);
    return (disker[omr] = d2.id);
  }
  const r = await kall("GET", "/sites/" + await sted(omr) + "/drives?$select=id,webUrl");
  if (!r.ok) throw new Error("Graph " + r.status);
  const d = ((await r.json()).value || []).find(x => { let u = String(x.webUrl || ""); try { u = decodeURIComponent(u); } catch (_) {} return /\/prosjektdokumenter$/i.test(u.replace(/\/+$/, "")); });
  if (!d) throw new Error("Fant ikke prosjektbiblioteket (…/Prosjektdokumenter)");
  return (disker[omr] = d.id);
}
export async function sted(omr) {
  if (steder[omr]) return steder[omr];
  const r = await kall("GET", "/sites/" + HOST + ":" + STEDER[omr] + "?$select=id");
  if (r.status === 403 || r.status === 404) throw Object.assign(new Error("Du har ikke tilgang til " + omr), { status: 403 });
  if (!r.ok) throw new Error("Graph " + r.status);
  return (steder[omr] = (await r.json()).id);
}
export async function liste(siteId, navn, felt, filter, maksSider) {
  let url = "/sites/" + siteId + "/lists/" + navn + "/items?$expand=fields($select=" + felt + ")" + (filter ? "&$filter=" + encodeURIComponent(filter) : "") + "&$top=200";
  const ut = [];
  for (let i = 0; url && i < (maksSider || 3); i++) {
    const r = await kall("GET", url, undefined, PREFER);
    if (r.status === 404) break;
    if (!r.ok) throw Object.assign(new Error("Graph " + r.status), { status: r.status });
    const j = await r.json();
    for (const x of j.value || []) ut.push({ id: String(x.id), eTag: x.eTag || (x.fields && x.fields["@odata.etag"]) || "", endret: x.lastModifiedDateTime || "", f: x.fields || {} });
    url = j["@odata.nextLink"] || null;
  }
  return ut;
}
async function skriv(siteId, navn, itemId, felt, eTag) {
  return itemId
    ? kall("PATCH", "/sites/" + siteId + "/lists/" + navn + "/items/" + encodeURIComponent(itemId) + "/fields", felt, eTag ? { "If-Match": eTag } : undefined)
    : kall("POST", "/sites/" + siteId + "/lists/" + navn + "/items", { fields: felt });
}

// ---------- malene og ny sjekkliste ----------
let malBuffer = null;
// Malvelgeren: Aktiv, selskapet eller SE/Alle/tom, ikke EM-STORM og ikke avviksskjema (som SP)
export async function hentMaler(omr) {
  if (!malBuffer) {
    const rader = await liste(await sted("SP"), "SjekklisteMaler", "Title,MalId,Arbeidsomrade,Fag,Aktiv,Versjon,Punkter", "", 5);
    malBuffer = rader.map(r => r.f).filter(f => f.MalId && f.Aktiv !== false && f.MalId !== "EM-STORM" && !String(f.Punkter || "").includes('"av_beskrivelse"'));
  }
  return malBuffer.filter(f => !f.Arbeidsomrade || ["Alle", "SE", omr].includes(f.Arbeidsomrade))
    .sort((a, b) => String(a.Title || "").localeCompare(String(b.Title || ""), "nb"));
}
// Lager raden i Sjekklister slik SP gjør det. rad = hovedprosjektet (Prosjekter) i selskapet.
export async function lagSjekkliste(omr, rad, mal, tittel) {
  const f = (rad && (rad.fields || rad)) || {};
  const k = konto();
  const sid = "K" + Date.now().toString(36).toUpperCase();
  const felt = { Title: String(tittel || mal.Title || "Sjekkliste").slice(0, 250), SjekklisteId: sid, MalId: mal.MalId, MalVersjon: Number(mal.Versjon || 1),
    MalSnapshot: typeof mal.Punkter === "string" ? mal.Punkter : JSON.stringify(mal.Punkter || {}),
    Arbeidsomrade: omr, ProsjektNokkel: f.Nokkel || "", ProsjektNr: String(f.ProsjektNr || ""), Status: "Ikke påbegynt",
    AnsvarligEpost: k.epost, OpprettetAvEpost: k.epost };
  const r = await skriv(await sted(omr), "Sjekklister", null, felt);
  if (!r.ok) throw new Error("Fikk ikke laget sjekklista (Graph " + r.status + ")");
  return { sid, tittel: felt.Title };
}

// ---------- status til nålene (få kall: 15 id-er om gangen) ----------
export async function statusFor(markeringer) {
  const perOmr = {};
  for (const m of markeringer) (perOmr[m.omr] = perOmr[m.omr] || new Set()).add(m.sid);
  const ut = {}, spurt = [];
  for (const [omr, sett] of Object.entries(perOmr)) {
    let s; try { s = await sted(omr); } catch (_) { continue; }
    for (const x of sett) spurt.push(omr + ":" + x);
    const ids = [...sett];
    for (let i = 0; i < ids.length; i += 15) {
      const f = ids.slice(i, i + 15).map(x => "fields/SjekklisteId eq " + q(x)).join(" or ");
      for (const r of await liste(s, "Sjekklister", "SjekklisteId,Title,Status", f, 2)) ut[omr + ":" + r.f.SjekklisteId] = { status: r.f.Status || "Ikke påbegynt", tittel: r.f.Title || "", avvik: new Set() };
      for (const r of await liste(s, "SjekklisteSvar", "SjekklisteId,PunktId,Svar", "fields/Svar eq 'Avvik' and (" + f + ")", 3)) { const x = ut[omr + ":" + r.f.SjekklisteId]; if (x) x.avvik.add(r.f.PunktId); }
    }
  }
  for (const x of Object.values(ut)) x.avvik = x.avvik.size;
  // Spurt etter, men finnes ikke lenger: slettet i Storm Prosjekter (kallene lyktes – ellers hadde vi kastet)
  for (const n of spurt) if (!ut[n]) ut[n] = { slettet: true };
  return ut;
}

// ---------- én sjekkliste (samme form som Workerens /bp/sjekkliste) ----------
const omrFor = new Map();   // sid → omr (settes når lista hentes)
async function lesListe(omr, sid, bareRad) {
  const s = await sted(omr);
  const it = (await liste(s, "Sjekklister", "SjekklisteId,Title,Status,MalId,MalSnapshot,ProsjektNokkel,Underprosjekt,SignaturNavn,SignaturBilde,FullfortAvNavn,FullfortAvEpost,FullfortTid,FullfortFra", "fields/SjekklisteId eq " + q(sid), 1))[0];
  if (!it) throw Object.assign(new Error("Sjekklista er slettet i Storm Prosjekter."), { status: 404 });
  let mal = lesJ(it.f.MalSnapshot);
  if (!mal || !Array.isArray(mal.sider)) {
    const m = it.f.MalId ? (await liste(await sted("SP"), "SjekklisteMaler", "MalId,Punkter", "fields/MalId eq " + q(it.f.MalId), 1))[0] : null;
    mal = m ? lesJ(m.f.Punkter) : null;
  }
  if (!mal || !Array.isArray(mal.sider)) mal = { sider: [] };
  const l = { item: it, mal, svar: {}, signaturer: [] };
  if (bareRad) return l;
  for (const r of await liste(s, "SjekklisteSvar", "SjekklisteId,PunktId,Svar,Verdi,Kommentar,Bilder,UtfortAvNavn,UtfortTid,UtfortFra", "fields/SjekklisteId eq " + q(sid), 5)) {
    const p = String(r.f.PunktId || ""); if (!p) continue;
    if (p.startsWith("_sig_")) { const v = lesJ(r.f.Verdi) || {}; l.signaturer.push({ navn: String(v.navn || ""), tid: String(v.tid || "") }); continue; }
    const g = l.svar[p]; if (!g || String(r.endret) >= String(g.endret)) l.svar[p] = r;
  }
  if (it.f.SignaturBilde || it.f.SignaturNavn) l.signaturer.push({ navn: String(it.f.SignaturNavn || ""), tid: "" });
  return l;
}
const punkterAv = (mal) => { const ut = []; for (const s of (mal && mal.sider) || []) if (!s.intern) for (const p of s.punkter || []) ut.push(Object.assign({ _side: s.id }, p)); return ut; };
const verdi = (r) => r ? lesJ(r.f.Verdi, "") : "";
function synlig(p, alle, svar, d) {
  if (!p.visHvis || !p.visHvis.punktId) return true;
  if ((d || 0) > 20) return false;
  const x = alle.find(y => y.id === p.visHvis.punktId);
  if (x && !synlig(x, alle, svar, (d || 0) + 1)) return false;
  const v = verdi(svar[p.visHvis.punktId]);
  return Array.isArray(v) ? v.map(String).includes(String(p.visHvis.svar)) : String(v) === String(p.visHvis.svar);
}
const har = (x) => x != null && x !== "" && (Array.isArray(x) ? x.some(har) : typeof x === "object" ? Object.values(x).some(har) : String(x).trim() !== "");
const besvart = (p, r) => !!r && (p.type === "bilde" ? (lesJ(r.f.Bilder, []) || []).length > 0 : har(verdi(r)));
function mangler(l) {
  const alle = punkterAv(l.mal);
  return { punkter: alle.filter(p => p.type !== "info" && p.obligatorisk !== false && synlig(p, alle, l.svar) && !besvart(p, l.svar[p.id])).map(p => p.id), signatur: !l.signaturer.length };
}
const svarUt = (r) => ({ verdi: verdi(r), svar: r.f.Svar || null, kommentar: String(r.f.Kommentar || ""), bilder: lesJ(r.f.Bilder, []) || [],
  utfortAvNavn: String(r.f.UtfortAvNavn || ""), utfortTid: r.f.UtfortTid || "", utfortFra: r.f.UtfortFra || "" });
function listeUt(l, omr) {
  const it = l.item.f, status = it.Status || "Ikke påbegynt", laast = LAAST.includes(status), mgl = mangler(l);
  const svar = {}; for (const [p, r] of Object.entries(l.svar)) svar[p] = svarUt(r);
  return { sid: it.SjekklisteId, omr, tittel: String(it.Title || ""), em: it.MalId === "EM-STORM", status, laast, rom: "sl:" + omr + ":" + l.item.id,
    sider: ((l.mal && l.mal.sider) || []).filter(s => !s.intern).map(s => ({ id: s.id, tittel: String(s.tittel || "") })),
    punkter: punkterAv(l.mal).map(p => ({ id: String(p.id), nr: String(p.nr || ""), tekst: String(p.tekst || ""), type: String(p.type || ""), side: p._side,
      alternativer: Array.isArray(p.alternativer) ? p.alternativer : [], hjelpetekst: String(p.hjelpetekst || ""), obligatorisk: p.type !== "info" && p.obligatorisk !== false,
      bilder: !!p.bilder || p.type === "bilde", antallBilder: p.antallBilder == null || p.antallBilder === "" ? 1 : Math.max(0, Math.min(10, Math.round(Number(p.antallBilder)) || 0)), visHvis: p.visHvis || null, kanFylles: ENKLE.includes(p.type) })),
    svar, signaturer: l.signaturer, fullfortAvNavn: it.FullfortAvNavn || "", fullfortTid: it.FullfortTid || "", fullfortFra: it.FullfortFra || "",
    kanFullfores: !laast && !mgl.punkter.length, mangler: mgl };
}
function tilFelt(p, felter) {
  const ut = {};
  if (!felter) return ut;
  if ("verdi" in felter) {
    const v = felter.verdi;
    if (v === "" || v == null) ut.Verdi = "";
    else if (FASTE[p.type]) { if (!FASTE[p.type].includes(v)) throw new Error("Ugyldig svar"); ut.Verdi = JSON.stringify(v); }
    else if (p.type === "flervalg") ut.Verdi = Array.isArray(v) && v.length ? JSON.stringify(v.map(String)) : "";
    else ut.Verdi = JSON.stringify(String(v).slice(0, 4000));
  }
  if ("kommentar" in felter) ut.Kommentar = String(felter.kommentar == null ? "" : felter.kommentar).slice(0, 4000);
  if ("bilder" in felter) ut.Bilder = JSON.stringify(felter.bilder || []);
  return ut;
}
// ---------- v28.35: bildemappa og nytt navn ----------
// Bildemappa heter «<Title> <SjekklisteId>» under «10 Sjekklister og KS/Bilder» (eller den gamle «07 …»,
// i et underprosjekt «Sjekklister og KS/Bilder»). Navnet kan være endret – her, på byggeplassen eller i
// Storm Prosjekter – så mappa finnes på « <sid>» på slutten (id-en er unik), ikke på tittelen.
// lag = true: finnes ingen, lages den med navnet fra tittelen. Svar: { disk, id, navn } eller null.
async function bildemappe(omr, l, lag) {
  const sid = String(l.item.f.SjekklisteId || ""), slutt = " " + sid;
  const s = await sted(omr);
  const pr = (await liste(s, "Prosjekter", "Nokkel,ProsjektmappeId,ForelderNokkel", "fields/Nokkel eq " + q(l.item.f.ProsjektNokkel || ""), 1))[0];
  if (!pr || !pr.f.ProsjektmappeId) { if (lag) throw Object.assign(new Error("Prosjektet har ingen prosjektmappe ennå"), { status: 409 }); return null; }
  const d = await disk(omr), pm = pr.f.ProsjektmappeId;
  const onsket = mappenavn((l.item.f.Title || "") + " " + sid);
  const sti = (...deler) => deler.join("/").split("/").map(encodeURIComponent).join("/");
  const topper = pr.f.ForelderNokkel ? ["Sjekklister og KS"] : [MAPPER.sjekkliste, GAMMELT_NAVN[MAPPER.sjekkliste]];
  for (const topp of topper) {
    const b = await kall("GET", "/drives/" + d + "/items/" + pm + ":/" + sti(topp, "Bilder") + ":?$select=id,folder");
    if (!b.ok) continue;
    const bid = (await b.json()).id;
    const rett = await kall("GET", "/drives/" + d + "/items/" + bid + ":/" + encodeURIComponent(onsket) + ":?$select=id,name,folder");
    if (rett.ok) { const j = await rett.json(); if (j.folder) return { disk: d, id: j.id, navn: j.name }; }
    let url = "/drives/" + d + "/items/" + bid + "/children?$select=id,name,folder&$top=999";
    for (let i = 0; url && i < 10; i++) {
      const r = await kall("GET", url);
      if (!r.ok) break;
      const j = await r.json();
      const x = (j.value || []).find(y => y.folder && String(y.name || "").endsWith(slutt));
      if (x) return { disk: d, id: x.id, navn: x.name };
      url = j["@odata.nextLink"] || "";
    }
  }
  if (!lag) return null;
  // 16.12: «10 Sjekklister og KS», eller den gamle «07 …» så lenge den ikke er omdøpt (js/mapper.js)
  const topp = pr.f.ForelderNokkel ? "Sjekklister og KS" : await velgUndermappe(MAPPER.sjekkliste, async (navn) => {
    const r = await kall("GET", "/drives/" + d + "/items/" + pm + ":/" + encodeURIComponent(navn) + ":?$select=id,folder");
    return r.ok && !!(await r.json()).folder;
  });
  let mappe = pm;
  for (const seg of [topp, "Bilder", onsket]) {
    let r = await kall("GET", "/drives/" + d + "/items/" + mappe + ":/" + encodeURIComponent(seg) + ":?$select=id");
    if (r.status === 404) r = await kall("POST", "/drives/" + d + "/items/" + mappe + "/children", { name: seg, folder: {}, "@microsoft.graph.conflictBehavior": "fail" });
    if (r.status === 409) r = await kall("GET", "/drives/" + d + "/items/" + mappe + ":/" + encodeURIComponent(seg) + ":?$select=id");
    if (!r.ok) throw Object.assign(new Error("Fikk ikke laget bildemappa"), { status: r.status });
    mappe = (await r.json()).id;
  }
  return { disk: d, id: mappe, navn: onsket };
}
// Navnet på en sjekkliste (Title): trimmet, uten kontrolltegn, maks 250 tegn (som SP og Workeren)
export const vaskTittel = (s) => String(s == null ? "" : s).replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 250).trim();
// Bildemappa får det nye navnet: "omdopt", "ingen" (ingen bilder ennå) eller "beholdt" (gikk ikke –
// ufarlig, mappa finnes uansett på « <sid>»).
async function nyttMappenavn(omr, l, nyTittel) {
  try {
    const bm = await bildemappe(omr, l, false);
    if (!bm) return "ingen";
    const navn = mappenavn(nyTittel + " " + l.item.f.SjekklisteId);
    if (bm.navn === navn) return "omdopt";
    const r = await kall("PATCH", "/drives/" + bm.disk + "/items/" + encodeURIComponent(bm.id), { name: navn, "@microsoft.graph.conflictBehavior": "fail" });
    return r.ok ? "omdopt" : "beholdt";
  } catch (_) { return "beholdt"; }
}

const svarOk = (j) => ({ status: 200, j });
const feil = (status, j) => ({ status, j });

// ---------- kilden til panelet ----------
export const KONTOR = {
  navn: async () => konto().navn || "Storm IFC",
  async hent(prosjekt, sid, m) {
    try {
      const omr = (m && m.omr) || omrFor.get(sid);
      omrFor.set(sid, omr);
      return svarOk({ sjekkliste: listeUt(await lesListe(omr, sid), omr) });
    } catch (e) { return feil(e.status || 502, { feil: e.message }); }
  },
  async svar(post) {
    const omr = omrFor.get(post.sid), k = konto();
    try {
      let l = await lesListe(omr, post.sid);
      if (LAAST.includes(l.item.f.Status)) return feil(409, { feil: "Sjekklista er fullført", laast: true });
      const p = punkterAv(l.mal).find(x => x.id === post.punktId);
      if (!p) return feil(400, { feil: "Fant ikke punktet" });
      const mine = tilFelt(p, post.felter), start = post.start ? tilFelt(p, post.start) : null, valg = post.valg ? tilFelt(p, post.valg) : {};
      const s = await sted(omr);
      for (let forsok = 0; forsok < 3; forsok++) {
        const rad = l.svar[p.id] || null;
        const server = rad ? { Verdi: rad.f.Verdi ?? "", Kommentar: rad.f.Kommentar ?? "", Bilder: rad.f.Bilder ?? "" } : {};
        const f = flett3(start, mine, server, SL_REGLER);
        Object.assign(f.resultat, valg);
        const igjen = f.konflikter.filter(x => !(x.felt in valg));
        const tlf = { Verdi: "verdi", Kommentar: "kommentar", Bilder: "bilder" };
        if (igjen.length) return feil(409, { feil: "Noen andre har endret det samme", konflikter: igjen.map(x => ({ felt: tlf[x.felt] || x.felt, din: x.felt === "Verdi" ? lesJ(x.min, "") : x.min, server: x.felt === "Verdi" ? lesJ(x.server, "") : x.server, tekst: !!x.tekst })) });
        const felt = Object.assign({}, f.resultat, { UtfortAvNavn: k.navn, UtfortAvEpost: k.epost, UtfortTid: new Date().toISOString() });
        if ("Verdi" in felt) felt.Svar = SVAR_VALG[lesJ(felt.Verdi, "")] || null;
        const r = rad ? await skriv(s, "SjekklisteSvar", rad.id, felt, rad.eTag)
          : await skriv(s, "SjekklisteSvar", null, Object.assign({ Title: p.id, SjekklisteId: post.sid, PunktId: p.id }, felt));
        if (r.ok) {
          if ((l.item.f.Status || "Ikke påbegynt") === "Ikke påbegynt") await skriv(s, "Sjekklister", l.item.id, { Status: "Pågående" }, l.item.eTag).catch(() => {});
          return svarOk({ ok: true, svar: svarUt({ f: Object.assign({}, rad ? rad.f : {}, felt) }) });
        }
        if (r.status !== 412) return feil(r.status, { feil: "SharePoint svarte " + r.status });
        l = await lesListe(omr, post.sid);
      }
      return feil(409, { feil: "Sjekklista ble endret mange ganger samtidig – prøv igjen" });
    } catch (e) { return feil(e.status || 502, { feil: e.message }); }
  },
  async fullfor(b) {
    const omr = omrFor.get(b.sid), k = konto();
    try {
      const l = await lesListe(omr, b.sid);
      if (LAAST.includes(l.item.f.Status)) return feil(409, { feil: "Sjekklista er fullført", laast: true });
      const mgl = mangler(l);
      if (mgl.punkter.length) return feil(409, { feil: "Noen obligatoriske punkter er ikke besvart", mangler: mgl });
      const s = await sted(omr), naa = new Date().toISOString();
      if (b.signatur) {
        const pid = "_sig_" + Math.random().toString(36).slice(2, 10);
        const r = await skriv(s, "SjekklisteSvar", null, { Title: pid, SjekklisteId: b.sid, PunktId: pid, Verdi: JSON.stringify({ navn: k.navn, bilde: b.signatur, tid: naa }), UtfortAvNavn: k.navn, UtfortAvEpost: k.epost, UtfortTid: naa });
        if (!r.ok) return feil(r.status, { feil: "Fikk ikke lagret signaturen" });
      } else if (mgl.signatur) return feil(409, { feil: "Sjekklista må signeres", mangler: mgl });
      let felt = { Status: "Fullført", FullfortAvEpost: k.epost, FullfortAvNavn: k.navn, FullfortTid: naa };
      let r = await skriv(s, "Sjekklister", l.item.id, felt, l.item.eTag);
      if (r.status === 400) { delete felt.FullfortAvNavn; r = await skriv(s, "Sjekklister", l.item.id, felt, l.item.eTag); }   // kolonnen finnes ikke ennå
      if (!r.ok) return feil(r.status === 412 ? 409 : r.status, { feil: r.status === 412 ? "Noen andre endret sjekklista – prøv igjen" : "Fikk ikke fullført" });
      return svarOk({ ok: true });
    } catch (e) { return feil(e.status || 502, { feil: e.message }); }
  },
  async bilde(fd, blob) {
    const sid = String(fd.get("sid")), punktId = String(fd.get("punktId")), omr = omrFor.get(sid);
    try {
      const l = await lesListe(omr, sid, true);
      const p = punkterAv(l.mal).find(x => x.id === punktId) || { id: punktId };
      const bm = await bildemappe(omr, l, true);
      const d = { id: bm.disk }, mappe = bm.id;
      const n = new Date(), to = (x) => String(x).padStart(2, "0");
      const navn = (p.nr || p.id) + " " + n.getFullYear() + "-" + to(n.getMonth() + 1) + "-" + to(n.getDate()) + "-" + to(n.getHours()) + "-" + to(n.getMinutes()) + "-" + to(n.getSeconds()) + "-" + Math.random().toString(36).slice(2, 6) + ".jpg";
      const r = await kall("PUT", "/drives/" + d.id + "/items/" + mappe + ":/" + encodeURIComponent(navn) + ":/content?@microsoft.graph.conflictBehavior=rename", blob, { "content-type": "image/jpeg" });
      if (!r.ok) return feil(r.status, { feil: "Fikk ikke sendt bildet" });
      const j = await r.json();
      return svarOk({ id: j.id, navn: j.name, url: j.webUrl, tid: n.toISOString() });
    } catch (e) { return feil(e.status || 502, { feil: e.message }); }
  },
  // v28.35: nytt navn – også når lista er fullført eller lukket (Emil 16.12), aldri for endringsmeldinger
  async endreNavn(b) {
    const omr = omrFor.get(b.sid);
    try {
      const ny = vaskTittel(b.tittel);
      if (!ny) return feil(400, { feil: "Navnet kan ikke være tomt" });
      let l = await lesListe(omr, b.sid, true);
      if (l.item.f.MalId === "EM-STORM") return feil(403, { feil: "Endringsmeldinger får ikke nytt navn her" });
      const s = await sted(omr);
      if (String(l.item.f.Title || "") !== ny) {
        let r = await skriv(s, "Sjekklister", l.item.id, { Title: ny }, l.item.eTag);
        if (r.status === 412) { l = await lesListe(omr, b.sid, true); r = await skriv(s, "Sjekklister", l.item.id, { Title: ny }, l.item.eTag); }
        if (!r.ok) return feil(r.status === 412 ? 409 : r.status, { feil: r.status === 412 ? "Noen andre endret sjekklista – prøv igjen" : "Fikk ikke lagret navnet" });
      }
      return svarOk({ ok: true, tittel: ny, bildemappe: await nyttMappenavn(omr, l, ny) });
    } catch (e) { return feil(e.status || 502, { feil: e.message }); }
  },
  async miniatyr(prosjekt, sid, b) {
    try {
      const r = await kall("GET", "/drives/" + await disk(omrFor.get(sid)) + "/items/" + encodeURIComponent(b.id) + "/thumbnails/0/medium");
      return r.ok ? (await r.json()).url : "";
    } catch (_) { return ""; }
  },
  rom: () => ({})   // vanlig MS-billett (rom.js)
};

// Slett sjekklista helt, som SP: svarene, bildemappa og raden
export async function slettSjekkliste(omr, sid) {
  const s = await sted(omr);
  const l = await lesListe(omr, sid, true);
  for (const r of await liste(s, "SjekklisteSvar", "SjekklisteId", "fields/SjekklisteId eq " + q(sid), 10))
    await kall("DELETE", "/sites/" + s + "/lists/SjekklisteSvar/items/" + r.id);
  try {
    // v28.35: bildemappa finnes på « <sid>» (navnet kan være endret); to runder i tilfelle den ligger både under 10 og 07
    for (let i = 0; i < 2; i++) {
      const bm = await bildemappe(omr, l, false);
      if (!bm) break;
      const r = await kall("DELETE", "/drives/" + bm.disk + "/items/" + bm.id);
      if (!r.ok) break;
    }
  } catch (_) { /* bildemappa er ikke viktig nok til å stoppe slettingen */ }
  const r = await kall("DELETE", "/sites/" + s + "/lists/Sjekklister/items/" + l.item.id);
  if (!r.ok && r.status !== 404) throw new Error("Fikk ikke slettet sjekklista (Graph " + r.status + ")");
}
export const _omrFor = omrFor;
