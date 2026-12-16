// ☑ SJEKKLISTE-MARKERINGER PÅ KONTORET (BYGGEPLAN 02.12.2026, del 2b)
//
// Storm IFC og 3D-fanen i Storm Prosjekter (Storm IFC innebygd):
//   · Eget verktøy «☑ Sjekkliste» ved siden av Markering (Emil 02.12): trykk i modellen, velg selskap/prosjekt i jobben, mal
//     (søk, som i SP) og navn (forslag: malnavnet). Sjekklista lages i Storm
//     Prosjekter (lista Sjekklister i selskapet), og markeringen lagres med
//     { type: "sjekkliste", omr, sjekklisteId, malId, tittel } i markeringsfila.
//   · Nålene har samme farger som på byggeplassen (status fra SharePoint).
//   · Trykk på nålen: samme panel som på byggeplassen, med kontorets innlogging,
//     lås og live. «Åpne i Storm Prosjekter» og «Slett markering».
//   · Sletting spør: bare markeringen (standard) eller også sjekklista.
// Kontoret bare (importeres fra main.js). Ingenting av dette lastes på byggeplassen.
import { $, S, esc } from "./state.js";
import { ikon } from "./state.js";   // egne ikoner i stedet for emoji (02.12)
import { t } from "./i18n.js";
import { varsel } from "./varsel.js";

const SP_APP = "https://wonderful-tree-047b03e03.5.azurestaticapps.net";
const NAVN = { SE: "Storm Entreprenør", SB: "Storm Betong", SS: "Storm Stål" };
const STATUS_MS = 30000;
let statusBuffer = { tid: 0, data: {}, nokkel: "" };

const sjMarkeringer = () => (S.comments || []).filter(c => c.type === "sjekkliste")
  .map(c => ({ id: c.id, sid: c.sjekklisteId, omr: c.omr, tittel: c.tittel || c.text || "", x: c.x, y: c.y, z: c.z }));

// ---------- nålene ----------
let ventOppdater = null;
export function oppdater(tving) {
  clearTimeout(ventOppdater);
  ventOppdater = setTimeout(() => tegnNaaler(tving), 300);
}
async function tegnNaaler(tving) {
  const l = sjMarkeringer();
  const B = await import("./bp-sjekkliste.js");
  // Først uten status (grå), så med status fra SharePoint
  const nokkel = l.map(m => m.omr + ":" + m.sid).sort().join(",");
  const med = (d) => l.filter(m => !(d[m.omr + ":" + m.sid] || {}).slettet).map(m => { const s = d[m.omr + ":" + m.sid]; return Object.assign({}, m, s ? { status: s.status, avvik: s.avvik, tittel: s.tittel || m.tittel } : { status: "Ikke påbegynt", avvik: 0 }); });
  B.settListe(med(statusBuffer.data), { apne });
  if (!l.length) return;
  if (!tving && statusBuffer.nokkel === nokkel && Date.now() - statusBuffer.tid < STATUS_MS) return;
  try {
    const SP = await import("./sjekkliste-sp.js");
    const d = await SP.statusFor(l);
    statusBuffer = { tid: Date.now(), data: d, nokkel };
    B.settListe(med(d), { apne });
    // ⭕▭ områdene får statusfargen (S.sjekklisteFarger settes av bp-sjekkliste.js)
    const M0 = await import("./markers.js");
    for (const c of (S.comments || []).filter(c => c.type === "sjekkliste" && c.omrade)) M0.tegnOmradeFor(c);
    // Slettet i Storm Prosjekter (Emil 02.12): markeringen fjernes her også
    const borte = l.filter(m => (d[m.omr + ":" + m.sid] || {}).slettet);
    if (borte.length) {
      const M = await import("./markers.js");
      for (const m of borte) M.fjernSjekklisteMarkering(m.id);
      varsel(borte.length === 1 ? t("Sjekklista «{0}» er slettet i Storm Prosjekter – markeringen er fjernet.", borte[0].tittel)
        : t("{0} sjekklister er slettet i Storm Prosjekter – markeringene er fjernet.", borte.length));
    }
  } catch (_) { /* ikke innlogget: grå nåler */ }
}

// ---------- panelet ----------
async function apne(m) {
  const [P, SP] = await Promise.all([import("./bp-sjekkliste-panel.js"), import("./sjekkliste-sp.js")]);
  SP._omrFor.set(m.sid, m.omr);
  P.apne({
    prosjekt: "", markering: m, kilde: SP.KONTOR, vedLukk: () => oppdater(true),
    // v28.35: nytt navn → markeringen(e) i modellen får det også (markeringsfila deles via SharePoint)
    navnEndret: (mk, ny) => navnEndret(mk.sid, ny),
    ekstra: {
      html: '<div class="bp-sj-kontor"><a class="bp-sj-lenke" target="_blank" rel="noopener" href="' + SP_APP + "/#/s/" + encodeURIComponent(m.sid) + '">' + esc(t("Åpne i Storm Prosjekter")) + "</a>" +
        '<button type="button" class="bp-sj-lenke bp-sj-slett">' + ikon("slett") + ' ' + esc(t("Slett markering")) + "</button></div>",
      koble: (el) => { const b = el.querySelector(".bp-sj-slett"); if (b) b.onclick = () => slett(m); }
    }
  });
}

async function navnEndret(sid, ny) {
  const treff = (S.comments || []).filter(c => c.type === "sjekkliste" && c.sjekklisteId === sid);
  if (!treff.length) return;
  for (const c of treff) { if (c.text === c.tittel) c.text = ny; c.tittel = ny; }
  const M = await import("./markers.js");
  M.lagreOgSynk();
  statusBuffer.tid = 0;
  oppdater(true);
}

// ---------- sletting ----------
function spor(m) {
  return new Promise((svar) => {
    const bak = document.createElement("div");
    bak.className = "bp-sj-bak";
    bak.innerHTML = '<div class="bp-sj-ark" role="dialog" aria-modal="true"><div class="bp-sj-hode"><h3>' + ikon("slett") + ' ' + esc(t("Slette sjekkliste-markeringen?")) + "</h3></div>" +
      '<p class="bp-sj-hjelp">«' + esc(m.tittel) + "» · " + esc(NAVN[m.omr] || m.omr) + "</p>" +
      '<div class="bp-sj-navnliste"><button type="button" class="bp-sj-navn" data-v="markering"><b>' + esc(t("Bare markeringen")) + "</b><br><span class=\"bp-sj-hjelp\">" + esc(t("Sjekklista med svarene blir liggende i Storm Prosjekter.")) + "</span></button>" +
      '<button type="button" class="bp-sj-navn" data-v="alt"><b>' + esc(t("Markeringen og sjekklista")) + "</b><br><span class=\"bp-sj-hjelp\">" + esc(t("Sjekklista, svarene og bildene slettes i Storm Prosjekter.")) + "</span></button>" +
      '<button type="button" class="bp-sj-navn" data-v="">' + esc(t("Avbryt")) + "</button></div></div>";
    document.body.appendChild(bak);
    bak.querySelectorAll("button[data-v]").forEach(b => b.onclick = () => { bak.remove(); svar(b.dataset.v); });
  });
}
async function slett(m) {
  const valg = await spor(m);
  if (!valg) return;
  if (valg === "alt") {
    try { const SP = await import("./sjekkliste-sp.js"); await SP.slettSjekkliste(m.omr, m.sid); }
    catch (e) { varsel(t("Fikk ikke slettet sjekklista: {0}", e.message)); return; }
  }
  (await import("./bp-sjekkliste-panel.js")).lukk();
  (await import("./markers.js")).fjernSjekklisteMarkering(m.id);
  varsel(valg === "alt" ? t("Markeringen og sjekklista er slettet.") : t("Markeringen er slettet. Sjekklista ligger fortsatt i Storm Prosjekter."));
}

// ---------- ny sjekkliste-markering ----------
async function jobbRader() {
  const sp = await import("./sharepoint.js");
  const token = await sp.spToken();
  if (!token) throw new Error(t("Logg inn på SharePoint først."));
  const [J, G, R] = await Promise.all([import("./sp-jobb.js"), import("./legg-i-prosjekt-graph.js"), import("./legg-i-prosjekt-regn.js")]);
  const fil = S.fileName || "";
  const å = { ifc: S.kildeIfc && S.kildeIfc.fil === fil ? S.kildeIfc.ifc : (/\.ifc$/i.test(fil) ? fil : ""), fil,
    gruppe: S.aktivModellgruppe && S.aktivModellgruppe.fil === fil ? S.aktivModellgruppe.id : "" };
  const svar = await J.hentJobb(token, å, {}, G);
  return R.finnJobb(svar.jobb, å);
}
const radOmr = (r) => { const f = (r && (r.fields || r)) || {}; return String((r && r._omr) || (String(r && r.id || "").split(":")[0].length === 2 ? String(r.id).split(":")[0] : "") || f.Arbeidsomrade || "").toUpperCase(); };

export async function nySjekkliste(punkt, omrade) {
  if (!punkt) return;
  const P = await import("./bp-sjekkliste-panel.js"); P.stil();
  const bak = document.createElement("div");
  bak.className = "bp-sj-bak"; bak.id = "sjNyBak";
  bak.innerHTML = '<div class="bp-sj-ark" role="dialog" aria-modal="true"><div class="bp-sj-hode"><h3>' + ikon("sjekkliste") + ' ' + esc(t("Ny sjekkliste i modellen")) + '</h3><button type="button" class="bp-sj-x">✕</button></div>' +
    '<div class="sj-ny-innhold"><p class="bp-sj-hjelp">' + esc(t("Henter prosjektene i jobben …")) + "</p></div></div>";
  document.body.appendChild(bak);
  // ⭕▭ forhåndsvisningen av området står til dialogen lukkes (som Markering)
  const lukk = () => { bak.remove(); import("./markers.js").then(M => M.fjernOmrForhandsvisning()).catch(() => {}); };
  bak.querySelector(".bp-sj-x").onclick = lukk;
  const inn = bak.querySelector(".sj-ny-innhold");
  let rader;
  try { rader = (await jobbRader()).filter(r => ["SE", "SB", "SS"].includes(radOmr(r))); }
  catch (e) { inn.innerHTML = '<p class="bp-sj-feil">' + esc(e.message || String(e)) + "</p>"; return; }
  if (!rader.length) { inn.innerHTML = '<p class="bp-sj-feil">' + esc(t("Modellen er ikke koblet til en jobb i Storm Prosjekter. Bruk «Legg i prosjekt» først.")) + "</p>"; return; }
  const f = (r) => (r.fields || r);
  inn.innerHTML = '<label class="sj-ny-felt">' + esc(t("Selskap og prosjekt")) + '<select class="sj-ny-pr">' + rader.map((r, i) => '<option value="' + i + '">' + esc((NAVN[radOmr(r)] || radOmr(r)) + " · " + (f(r).ProsjektNr || "") + " " + (f(r).Title || "")) + "</option>").join("") + "</select></label>" +
    '<label class="sj-ny-felt">' + esc(t("Mal")) + '<input type="search" class="sj-ny-sok" placeholder="' + esc(t("Søk i malene …")) + '"></label><div class="sj-ny-maler bp-sj-navnliste"><p class="bp-sj-hjelp">' + esc(t("Henter malene …")) + "</p></div>" +
    '<label class="sj-ny-felt">' + esc(t("Navn på sjekklista")) + '<input type="text" class="sj-ny-navn" maxlength="200"></label>' +
    '<div class="bp-sj-knapper"><button type="button" class="sj-ny-avbryt">' + esc(t("Avbryt")) + '</button><button type="button" class="primary sj-ny-lag" disabled>' + esc(t("Lag sjekkliste")) + "</button></div>";
  bak.querySelector(".sj-ny-avbryt").onclick = lukk;
  const SP = await import("./sjekkliste-sp.js");
  let maler = [], valgt = null;
  const prSel = inn.querySelector(".sj-ny-pr"), sok = inn.querySelector(".sj-ny-sok"), malEl = inn.querySelector(".sj-ny-maler"), navnEl = inn.querySelector(".sj-ny-navn"), lag = inn.querySelector(".sj-ny-lag");
  const tegnMaler = () => {
    const s = sok.value.trim().toLowerCase();
    const vis = maler.filter(m => !s || String(m.Title || "").toLowerCase().includes(s) || String(m.Fag || "").toLowerCase().includes(s)).slice(0, 60);
    malEl.innerHTML = vis.length ? vis.map(m => '<button type="button" class="bp-sj-navn' + (valgt === m ? " på" : "") + '" data-mal="' + esc(m.MalId) + '">' + (valgt === m ? "✓ " : "") + esc(m.Title || m.MalId) + (m.Fag ? ' <span class="bp-sj-hjelp">· ' + esc(m.Fag) + "</span>" : "") + "</button>").join("")
      : '<p class="bp-sj-hjelp">' + esc(t("Ingen maler funnet.")) + "</p>";
    malEl.querySelectorAll("[data-mal]").forEach(b => b.onclick = () => {
      valgt = maler.find(m => m.MalId === b.dataset.mal);
      if (!navnEl.dataset.endret) navnEl.value = String(valgt.Title || "");
      lag.disabled = false; tegnMaler();
      // Emil 02.12: bla ned til «Lag sjekkliste» av seg selv når malen er valgt
      try { lag.scrollIntoView({ behavior: "smooth", block: "end" }); } catch (_) { lag.scrollIntoView(false); }
    });
  };
  const hentMaler = async () => {
    try { maler = await SP.hentMaler(radOmr(rader[Number(prSel.value)])); tegnMaler(); }
    catch (e) { malEl.innerHTML = '<p class="bp-sj-feil">' + esc(t("Fikk ikke hentet malene: {0}", e.message)) + "</p>"; }
  };
  prSel.onchange = () => { valgt = null; lag.disabled = true; hentMaler(); };
  sok.oninput = tegnMaler;
  navnEl.oninput = () => { navnEl.dataset.endret = "1"; };
  await hentMaler();
  lag.onclick = async () => {
    if (!valgt) return;
    lag.disabled = true; lag.textContent = t("Lager …");
    const rad = rader[Number(prSel.value)], omr = radOmr(rad);
    try {
      const ny = await SP.lagSjekkliste(omr, rad, valgt, navnEl.value.trim() || valgt.Title);
      const M = await import("./markers.js");
      M.leggTilSjekklisteMarkering({ id: M.nyId(), type: "sjekkliste", omr, sjekklisteId: ny.sid, malId: valgt.MalId, tittel: ny.tittel,
        text: ny.tittel, author: M.innloggetNavn(), date: new Date().toLocaleString("nb-NO"), status: "Åpen", kilde: "kontor", svar: [],
        x: punkt.x, y: punkt.y, z: punkt.z, ...(omrade ? { omrade } : {}) });
      lukk();
      varsel(t("Sjekklista er laget og satt ut i modellen."));
      oppdater(true);
    } catch (e) { lag.disabled = false; lag.textContent = t("Lag sjekkliste"); varsel(e.message || String(e)); }
  };
}

S.sjekklisteKontorOppdater = () => oppdater(false);
// ⭕▭ Sjekkliste med område (markers.js kaller denne når volumet er tegnet)
S.sjekklisteNyMedOmrade = (punkt, omrade) => {
  import("./modes.js").then(M => { if (S.mode === "sjekkliste") M.setMode("sjekkliste"); });
  nySjekkliste(punkt, Object.assign({}, omrade));
};
