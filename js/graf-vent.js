// ⏳ «SHAREPOINT BER OSS VENTE» (sikkerhet og ytelse 2.3, 01.12.2026, som SP 4.77.1)
//
// 1. Alle kall til Microsoft Graph går gjennom fetch. Ved 429 eller 503 prøves
//    det igjen, opptil 6 forsøk i alt, og Retry-After respekteres (høyst 60 s).
//    Én melding: «SharePoint ber oss vente litt – prøver igjen av seg selv …»
//    (ikke oftere enn én gang i minuttet).
// 2. ID-ene til nettsteder, disker og lister huskes i 12 timer (localStorage),
//    så de ikke slås opp ved hver åpning. Svarer Graph 403 eller 404 på en
//    adresse med en husket ID, glemmes alle (de er kanskje flyttet).
// Installeres én gang, når sharepoint.js lastes (kontoret og byggeplassen).
const GRAPH_RE = /^https:\/\/graph\.microsoft\.com\//;
export const MAKS_FORSOK = 6, MAKS_VENT_MS = 60000;
const ID_NOKKEL = "storm-ifc-graf-id", ID_MS = 12 * 3600e3;
let sistMeldt = 0;

export function ventetid(svar, forsok) {
  let ra = NaN;
  try { ra = Number(svar && svar.headers && svar.headers.get ? svar.headers.get("Retry-After") : NaN); } catch (_) {}
  const ms = isFinite(ra) && ra >= 0 ? ra * 1000 : Math.pow(2, forsok) * 1000;
  return Math.max(300, Math.min(MAKS_VENT_MS, ms));
}
function meld() {
  if (Date.now() - sistMeldt < 60000) return;
  sistMeldt = Date.now();
  import("./varsel.js").then(v => import("./i18n.js").then(i => v.varsel(i.t("SharePoint ber oss vente litt – prøver igjen av seg selv …")))).catch(() => {});
}

// ---------- ID-ene (12 timer) ----------
const ER_ID_STI = [/^\/sites\/[^/?]+:\/sites\/[^/?]+(\?\$select=id)?$/, /^\/sites\/[^/?]+\/lists\/[^/?]+\/drive(\?.*)?$/, /^\/sites\/[^/?]+\/drives(\?.*)?$/];
export const erIdSti = (sti) => ER_ID_STI.some(re => re.test(String(sti || "")));
function lesId() { try { return JSON.parse(localStorage.getItem(ID_NOKKEL) || "{}") || {}; } catch (_) { return {}; } }
function skrivId(o) { try { localStorage.setItem(ID_NOKKEL, JSON.stringify(o)); } catch (_) {} }
export function idHent(sti) {
  if (!erIdSti(sti)) return null;
  const x = lesId()[sti];
  return x && Date.now() - (x.tid || 0) < ID_MS ? x.v : null;
}
export function idLagre(sti, v) {
  if (!erIdSti(sti) || !v) return;
  const o = lesId(); o[sti] = { tid: Date.now(), v }; skrivId(o);
}
export function idGlem() { try { localStorage.removeItem(ID_NOKKEL); } catch (_) {} }
function brukerHusketId(url) {
  const o = lesId();
  for (const x of Object.values(o)) {
    const v = x && x.v;
    const ider = [v && v.id].concat(Array.isArray(v && v.value) ? v.value.map(d => d && d.id) : []).filter(Boolean);
    if (ider.some(id => url.includes(id) || url.includes(encodeURIComponent(id)))) return true;
  }
  return false;
}

// ---------- fetch ----------
export function installer() {
  const g = typeof globalThis !== "undefined" ? globalThis : null;
  if (!g || typeof g.fetch !== "function" || g.__stormGrafVent) return;
  g.__stormGrafVent = true;
  const ekte = g.fetch.bind(g);
  g.fetch = async function (inn, valg) {
    const url = typeof inn === "string" ? inn : (inn && inn.url) || "";
    // Bare Graph, og bare når forespørselen kan sendes på nytt (ikke Request/strøm)
    const kanPaaNytt = typeof inn === "string" && !(valg && valg.body && typeof valg.body.getReader === "function");
    if (!GRAPH_RE.test(url)) return ekte(inn, valg);
    let svar;
    for (let i = 0; i < MAKS_FORSOK; i++) {
      svar = await ekte(inn, valg);
      if ((svar.status !== 429 && svar.status !== 503) || !kanPaaNytt || i === MAKS_FORSOK - 1) break;
      meld();
      await new Promise(r => setTimeout(r, ventetid(svar, i)));
    }
    // 403 på noe med en husket ID, eller 404 på selve nettstedet/disken (ikke en fil
    // som ikke finnes – det er vanlig): glem ID-ene og slå opp på nytt neste gang
    const filSti = /:\/|\/items\//.test(url.replace(GRAPH_RE, ""));
    if ((svar.status === 403 || (svar.status === 404 && !filSti)) && brukerHusketId(url)) idGlem();
    return svar;
  };
}
