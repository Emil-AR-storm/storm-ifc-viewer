// 🔒 LÅS OG LIVE (samtidig redigering, del 3, 30.11.2026)
//
// BYGGEPLAN-Storm-IFC-og-Worker-samtidig-redigering-2026-11-30.md og
// SVAR-Storm-Prosjekter-til-Storm-IFC-rom-lås-og-live-2026-11-30.md.
// Koblingen til Workerens rom (Durable Object «Dokumentrom»). Samme nøkler og
// feltnavn som Storm Prosjekter 4.77, så en i SP og en i IFC ser hverandre:
//   dagsrapport  dr:<byggeplassnr>:<ÅÅÅÅ-MM-DD>  mannskap, kjoretoy, vaerMerknad, utfort, hindringer, bilder
//   markering    mk:<modellfil>                  <id>.status, <id>.owner, <id>.due, <id>.svar
// Ingen nøkler mellom SP og IFC: billetten lages av Workeren fra brukerens egen
// Microsoft-innlogging (ID-token i x-ms-token) og varer i 60 sekunder.
// Rommet lagrer ikke innhold. Uten nett eller Worker: «Live er av – endringene
// flettes når du lagrer» (del 1, samtidig.js, virker alene).
//
// Bruk: const rom = apneRom(nokkel, { endret: (tilstand) => … })
//   rom.laas(felt)  rom.slipp(felt)  rom.utkast(felt, verdi)  rom.lagret([felt], etag)  rom.lukk()
//   rom.tilstand() → { status: "kobler"|"live"|"av", deltakere, laaser, utkast }
import { TJENESTER } from "./config.js";

export const PING_MS = 20000;          // Workeren slipper låsen etter 60 s uten ping
export const SLIPP_MS = 30000;         // som SP: slipp selv etter 30 s uten aktivitet i feltet
export const UTKAST_MS = 1000;         // høyst ett utkast i sekundet
const VENT = [2000, 5000, 10000, 30000, 60000];

// ---------- rene hjelpere (prøves i test-rom) ----------
export const nokkel = {
  dagsrapport: (nr, dato) => (nr && /^\d{4}-\d{2}-\d{2}$/.test(String(dato || ""))) ? "dr:" + String(nr).trim() + ":" + dato : "",
  markering: (modell) => modell ? "mk:" + String(modell) : ""
};
// Hvilket felt (SP-navnet) et element i dagsrapporten hører til
export function dagsrapportFelt(el) {
  const d = (el && el.dataset) || {};
  if (d.tekst === "utfort" || d.tekst === "hindringer") return d.tekst;
  if (d.vm) return "vaerMerknad";
  if (d.kj != null || d.kjFjern != null) return "kjoretoy";
  if (d.bt != null || d.bfjern != null || (el && el.id === "drBildeFil")) return "bilder";
  if (d.bm != null || d.msMed != null || d.msTimer != null || d.msFag != null || d.msFjern != null ||
      (el && /^drNy(Navn|Firma|Stilling)$/.test(el.id || ""))) return "mannskap";
  return "";
}
export const DAGSRAPPORT_FELT = ["mannskap", "kjoretoy", "vaerMerknad", "utfort", "hindringer", "bilder"];
export const markeringFelt = (id, felt) => String(id) + "." + felt;   // felt: status | owner | due | svar
export const initialer = (navn) => String(navn || "").trim().split(/\s+/).filter(Boolean).slice(0, 2).map(x => x[0].toUpperCase()).join("") || "?";
// «Også inne: Kari Ås og Per Lien» – de andre, ikke deg selv
export function ogsaaInne(deltakere, meg, og) {
  const sett = new Set();
  const andre = (deltakere || []).filter(d => d && d.oid && d.oid !== meg && !sett.has(d.oid) && sett.add(d.oid)).map(d => d.navn || "?");
  if (!andre.length) return "";
  return andre.length === 1 ? andre[0] : andre.slice(0, -1).join(", ") + " " + (og || "og") + " " + andre[andre.length - 1];
}
// oid fra ID-tokenet (bare til å kjenne igjen egne meldinger – tokenet sendes til Workeren, ikke hit)
export function oidFraToken(idToken) {
  try {
    const d = String(idToken || "").split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return String(JSON.parse(decodeURIComponent(escape(atob(d)))).oid || "");
  } catch (_) { return ""; }
}

// ---------- koblingen ----------
// avhengigheter kan byttes i testen: { token, fetch, WebSocket, now, setTimeout, clearTimeout, setInterval, clearInterval }
export function apneRom(nok, opt, avh) {
  const o = opt || {};
  const A = Object.assign({
    token: async () => { const sp = await import("./sharepoint.js"); return sp.msIdToken({ stille: true }); },
    fetch: (...a) => fetch(...a), WebSocket: typeof WebSocket !== "undefined" ? WebSocket : null,
    now: () => Date.now(), setTimeout: (f, ms) => setTimeout(f, ms), clearTimeout: (t) => clearTimeout(t),
    setInterval: (f, ms) => setInterval(f, ms), clearInterval: (t) => clearInterval(t)
  }, avh || {});
  const worker = String(o.worker || TJENESTER.worker || "").replace(/\/+$/, "");
  const T = { status: "kobler", deltakere: [], laaser: {}, utkast: {}, meg: "" };
  const mine = new Map();                   // felt → sist aktiv (ms)
  let ws = null, ping = null, forsok = 0, gjenTid = null, lukket = false;
  const sistUtkast = new Map(), ventUtkast = new Map();
  const meld = () => { try { o.endret && o.endret(tilstand()); } catch (_) {} };
  const tilstand = () => ({ status: T.status, meg: T.meg, deltakere: T.deltakere.slice(), laaser: Object.assign({}, T.laaser), utkast: Object.assign({}, T.utkast),
    andre: ogsaaInne(T.deltakere, T.meg), mine: [...mine.keys()] });
  const send = (m) => { if (ws && ws.readyState === 1) { try { ws.send(JSON.stringify(m)); return true; } catch (_) {} } return false; };
  const av = () => { T.status = "av"; T.deltakere = []; T.laaser = {}; T.utkast = {}; meld(); };

  async function kobl() {
    if (lukket) return;
    if (!nok || !worker || !A.WebSocket) { av(); return; }
    T.status = "kobler"; meld();
    let tok = null;
    try { tok = await A.token(); } catch (_) {}
    if (!tok || lukket) { av(); return; }        // ikke innlogget: ingen nye forsøk (skjemaet åpnes på nytt etter innlogging)
    T.meg = o.meg || oidFraToken(tok);   // byggeplassen (02.12): «bp:<enhet>», ikke et MS-token
    let billett = "";
    try {
      const r = await A.fetch(worker + "/rom/billett", { method: "POST", headers: { "content-type": "application/json", "x-ms-token": tok }, body: JSON.stringify({ nokkel: nok }) });
      if (!r.ok) throw new Error(String(r.status));
      billett = (await r.json()).billett || "";
    } catch (_) { av(); gjen(); return; }
    if (lukket) return;
    try { ws = new A.WebSocket(worker.replace(/^http/, "ws") + "/rom/" + encodeURIComponent(nok) + "?billett=" + encodeURIComponent(billett)); }
    catch (_) { av(); gjen(); return; }
    ws.onopen = () => {
      forsok = 0; T.status = "live";
      send({ type: "hei", enhet: o.enhet || "storm-ifc" });
      // Låser du hadde før et brudd, tas igjen
      for (const f of mine.keys()) send({ type: "laas", felt: f });
      A.clearInterval(ping);
      ping = A.setInterval(() => {
        send({ type: "ping" });
        const naa = A.now();
        for (const [f, sist] of [...mine]) if (naa - sist > SLIPP_MS) slipp(f);
      }, PING_MS);
      meld();
    };
    ws.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch (_) { return; } motta(m); };
    ws.onclose = () => { A.clearInterval(ping); ws = null; if (!lukket) { av(); gjen(); } };
    ws.onerror = () => { try { ws && ws.close(); } catch (_) {} };
  }
  function gjen() {
    if (lukket) return;
    A.clearTimeout(gjenTid);
    gjenTid = A.setTimeout(kobl, VENT[Math.min(forsok++, VENT.length - 1)]);
  }
  function motta(m) {
    const type = m.type || m.t || m.hva;
    const egen = m.oid && m.oid === T.meg;
    if (type === "laaser") { T.laaser = {}; for (const [f, l] of Object.entries(m.laaser || {})) if (l.oid !== T.meg) T.laaser[f] = l; }
    else if (type === "deltakere") T.deltakere = Array.isArray(m.deltakere) ? m.deltakere : [];
    else if (type === "laast") { if (!egen) T.laaser[m.felt] = { oid: m.oid, navn: m.navn, siden: A.now() }; }
    else if (type === "sluppet") { if (T.laaser[m.felt] && T.laaser[m.felt].oid === m.oid) delete T.laaser[m.felt]; delete T.utkast[m.felt]; }
    else if (type === "opptatt") { mine.delete(m.felt); T.laaser[m.felt] = { oid: m.oid, navn: m.navn, siden: A.now() }; try { o.opptatt && o.opptatt(m.felt, m.navn); } catch (_) {} }
    else if (type === "utkast") { if (!egen) T.utkast[m.felt] = { verdi: m.verdi, navn: m.navn, oid: m.oid }; }
    else if (type === "lagret") { if (!egen) { for (const f of m.felt || []) delete T.utkast[f]; try { o.lagret && o.lagret(m.felt || [], m.etag, m.navn); } catch (_) {} } }
    else return;
    meld();
  }

  // ---------- det du gjør ----------
  function laas(felt) {
    if (!felt) return false;
    if (T.laaser[felt]) return false;                        // en annen skriver her
    const ny = !mine.has(felt);
    mine.set(felt, A.now());
    if (ny) send({ type: "laas", felt });
    return true;
  }
  function slipp(felt) {
    if (!mine.has(felt)) return;
    // Det siste du skrev før du gikk ut av feltet, sendes før låsen slippes
    if (ventUtkast.has(felt)) { A.clearTimeout(ventUtkast.get(felt)); ventUtkast.delete(felt); sendUtkast(felt); }
    mine.delete(felt);
    send({ type: "slipp", felt });
    meld();
  }
  // Bare i et felt du har låst (fokus). Høyst ett i sekundet – det som sendes
  // etter pausen, er det SISTE du skrev, ikke det som sto der da pausen startet.
  const sisteVerdi = new Map(), sendt = new Map();
  function sendUtkast(felt) {
    const j = JSON.stringify(sisteVerdi.get(felt) === undefined ? null : sisteVerdi.get(felt));
    if (sendt.get(felt) === j) return;                 // det samme som sist – ingenting nytt å vise
    sendt.set(felt, j);
    send({ type: "utkast", felt, verdi: sisteVerdi.get(felt) });
  }
  function utkast(felt, verdi) {
    if (!felt || T.laaser[felt] || !mine.has(felt)) return;
    mine.set(felt, A.now());
    sisteVerdi.set(felt, verdi);
    const naa = A.now(), sist = sistUtkast.get(felt) || 0;
    const gjor = () => { sistUtkast.set(felt, A.now()); ventUtkast.delete(felt); if (mine.has(felt)) sendUtkast(felt); };
    if (naa - sist >= UTKAST_MS) gjor();
    else if (!ventUtkast.has(felt)) ventUtkast.set(felt, A.setTimeout(gjor, UTKAST_MS - (naa - sist)));
  }
  function lagret(felt, etag) { send({ type: "lagret", felt: (felt || []).filter(Boolean), etag: etag || "" }); }
  function lukk() {
    lukket = true;
    for (const f of [...mine.keys()]) slipp(f);
    A.clearInterval(ping); A.clearTimeout(gjenTid);
    for (const t of ventUtkast.values()) A.clearTimeout(t);
    try { ws && ws.close(1000, "lukket"); } catch (_) {}
    ws = null;
  }
  kobl();
  return { laas, slipp, utkast, lagret, lukk, tilstand, _motta: motta };
}
