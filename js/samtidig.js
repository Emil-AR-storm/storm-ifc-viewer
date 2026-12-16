// 🤝 SAMTIDIG REDIGERING – FLETTING VED LAGRING (BYGGEPLAN 30.11.2026, del 1)
//
// KJERNEN ER KOPIERT UENDRET fra Storm Prosjekter 4.76 (samtidig.js), så
// begge appene fletter likt: smNorm, smLik, smFlettListe, flett3, smBrukValg.
// Rediger den ikke her – endringer gjøres i Storm Prosjekter og kopieres hit.
//
// Storm IFC legger til (under kjernen):
//   · flettPoster(start, min, server, oppsett) – de delte JSON-filene er LISTER
//     av poster (rapporter, markeringer, trinn). Hver post på id flettes med
//     flett3, felt for felt.
//   · REGLER for de fire filene (dagsrapporter, markeringer, framdrift,
//     storm-ifc-dokumenter), like i begge appene.
// Ren logikk: ingen nett, ingen DOM.

/* ---------------- Sammenligning ---------------- */

/** Tom = null. Objekter med sorterte nøkler, så rekkefølgen ikke betyr noe. */
function smNorm(v) {
  if (v === undefined || v === null || v === '') return null;
  if (Array.isArray(v)) return v.map(smNorm);
  if (typeof v === 'object') { const ut = {}; Object.keys(v).sort().forEach(k => { const x = smNorm(v[k]); if (x !== null) ut[k] = x; }); return Object.keys(ut).length ? ut : null; }
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  const t = String(v);
  return /^\d{4}-\d{2}-\d{2}T00:00:00(\.000)?Z$/.test(t) ? t.slice(0, 10) : t;   // dato fra SharePoint = dato fra skjemaet
}
const smLik = (a, b) => JSON.stringify(smNorm(a)) === JSON.stringify(smNorm(b));
const smJson = (v, std) => { if (typeof v !== 'string') return v ?? std; try { return v ? JSON.parse(v) : std; } catch (_) { return std; } };

/* ---------------- Fletting ---------------- */

/** Tre-veis fletting av en liste med nøkkel. Gir { liste, konflikt }.
    konflikt = samme element er endret ulikt av begge. */
function smFlettListe(start, min, server, nokkel) {
  const S = new Map((start || []).map(x => [nokkel(x), x]));
  const M = new Map((min || []).map(x => [nokkel(x), x]));
  const V = new Map((server || []).map(x => [nokkel(x), x]));
  const ut = [], sett = new Set();
  let konflikt = false;
  const velg = k => {
    const s = S.get(k), m = M.get(k), v = V.get(k);
    if (smLik(m, s)) return v;                 // jeg har ikke rørt elementet
    if (smLik(v, s) || smLik(v, m)) return m;  // bare jeg har endret (eller likt)
    if (m === undefined) return v;             // jeg slettet, en annen endret: endringen beholdes (ingenting går tapt)
    if (v === undefined) return m;             // en annen slettet, jeg endret: min endring beholdes
    konflikt = true; return v;
  };
  // serverens rekkefølge først, så mine nye
  for (const k of [...V.keys(), ...M.keys()]) {
    if (sett.has(k)) continue; sett.add(k);
    const x = velg(k);
    if (x !== undefined) ut.push(x);
  }
  return { liste: ut, konflikt };
}

/**
 * flett3(start, min, server, regler) → { resultat, konflikter }
 *  start  : verdiene da brukeren åpnet (null = ukjent → min vinner, som før)
 *  min    : feltene brukeren vil lagre (bare disse vurderes)
 *  server : det som ligger lagret nå
 *  regler : { felt: 'min' }                 alltid min (metadata: endret, endretAv …)
 *           { felt: 'tekst' }               konflikt kan løses med «behold begge»
 *           { felt: { liste: x => x.id } }  liste flettes på nøkkel
 *           { felt: { objekt: {…regler} } } objekt flettes nøkkel for nøkkel
 *           json: true på liste/objekt      verdien er lagret som JSON-tekst
 * resultat inneholder bare feltene i min, ferdig flettet.
 */
function flett3(start, min, server, regler = {}) {
  const resultat = {}, konflikter = [];
  for (const k of Object.keys(min || {})) {
    const r = regler[k];
    const m = min[k];
    if (r === 'min' || !start) { resultat[k] = m; continue; }
    const json = r && typeof r === 'object' && r.json;
    const s = json ? smJson(start[k], null) : start[k];
    const mm = json ? smJson(m, null) : m;
    const v = json ? smJson(server?.[k], null) : server?.[k];
    const ut = x => (json && x !== null && x !== undefined && typeof x !== 'string') ? JSON.stringify(x) : x;
    if (smLik(mm, s)) { resultat[k] = server && k in server ? server[k] : m; continue; }   // jeg har ikke endret feltet
    if (smLik(v, s) || smLik(v, mm)) { resultat[k] = m; continue; }                       // bare jeg har endret
    if (r && typeof r === 'object' && r.liste) {
      const f = smFlettListe(s || [], mm || [], v || [], r.liste);
      if (!f.konflikt) { resultat[k] = ut(f.liste); continue; }
    }
    if (r && typeof r === 'object' && r.objekt && (mm && typeof mm === 'object') && (v && typeof v === 'object')) {
      const f = flett3(s || {}, mm, v, r.objekt);
      const samlet = { ...v, ...f.resultat };
      Object.keys(v).forEach(n => { if (!(n in mm) && (s && n in s)) delete samlet[n]; });   // nøkkel jeg fjernet
      if (!f.konflikter.length) { resultat[k] = ut(samlet); continue; }
      f.konflikter.forEach(x => konflikter.push({ ...x, felt: `${k}.${x.felt}`, forelder: k }));
      resultat[k] = ut(samlet);   // det som kunne flettes; konfliktene avgjøres under
      continue;
    }
    konflikter.push({ felt: k, start: s, min: mm, server: v, tekst: r === 'tekst' });
    resultat[k] = server?.[k];
  }
  return { resultat, konflikter };
}

/** Legger valgte konfliktverdier inn i resultatet (også «felt.underfelt» i objekter). */
function smBrukValg(resultat, valg, regler = {}) {
  for (const [felt, verdi] of Object.entries(valg)) {
    const i = felt.indexOf('.');
    if (i < 0) { const r = regler[felt]; resultat[felt] = (r && r.json && verdi !== null && typeof verdi !== 'string') ? JSON.stringify(verdi) : verdi; continue; }
    const f = felt.slice(0, i), sti = felt.slice(i + 1).split('.'), r = regler[f];
    const o = (r && r.json) ? smJson(resultat[f], {}) : { ...(resultat[f] || {}) };
    let x = o;
    sti.slice(0, -1).forEach(n => { x[n] = (x[n] && typeof x[n] === 'object') ? { ...x[n] } : {}; x = x[n]; });
    x[sti[sti.length - 1]] = verdi;
    resultat[f] = (r && r.json) ? JSON.stringify(o) : o;
  }
  return resultat;
}

export { smNorm, smLik, smFlettListe, flett3, smBrukValg };

// ---------- tid i begge formatene appene skriver ----------
// «12.11.2026, 10:15» (markeringene) og ISO (resten). Ukjent → 0.
export function tidVerdi(s) {
  const t = String(s == null ? "" : s).trim();
  if (!t) return 0;
  const m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})(?:[,\s]+(?:kl\.?\s*)?(\d{1,2})[.:](\d{2})(?:[.:](\d{2}))?)?/.exec(t);
  if (m) return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]), Number(m[4] || 0), Number(m[5] || 0), Number(m[6] || 0)).getTime();
  const iso = Date.parse(t);
  return isFinite(iso) ? iso : 0;
}

// ---------- Lister av poster (Storm IFC sine JSON-filer) ----------
// flettPoster(start, min, server, oppsett) → { resultat, konflikter, beholdt }
//   oppsett: { id: (post) → nøkkel, regler: flett3-regler for feltene,
//              laast(post): posten i SharePoint røres ikke (signert dagsrapport),
//              delvis: true = poster som mangler i `min`, er ikke slettet (du
//                      sender bare posten du har endret),
//              tid(post): uten grunnlinje for posten vinner den nyeste (som før) }
// Hver konflikt får `id` = postens nøkkel i tillegg til flett3 sine felt.
// oppsett.utvid(post)/tilbake(post): gjør om posten før/etter flettingen (en
// liste av skjema → objekt på skjema-id, så hvert svar flettes for seg).
// oppsett.regler kan være en funksjon (s, m, v) → regler, når reglene avhenger
// av innholdet (svarene i et skjema: hvilke er ordrelinjer, hvilke er fritekst).
// oppsett.etter(post): regn ut avledede felt på nytt etter flettingen (EM-sum).
const liten = (v) => String(v == null ? "" : v).trim().toLowerCase();
const kopiJ = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
function reglerFor(o, s, m, v) { return (typeof o.regler === "function" ? o.regler(s, m, v) : o.regler) || {}; }
export function flettPoster(start, min, server, oppsett) {
  const o = oppsett || {};
  const id = typeof o.id === "function" ? o.id : (p) => String(p && p.id != null ? p.id : "");
  const tid = typeof o.tid === "function" ? o.tid : (p) => String((p && p.endret) || "");
  const kart = (l) => { const k = new Map(); for (const x of (Array.isArray(l) ? l : [])) if (x && id(x)) k.set(id(x), x); return k; };
  const S = start == null ? null : kart(start), M = kart(min), V = kart(server);
  const ut = { resultat: [], konflikter: [], beholdt: [] };
  const brukt = new Set();
  for (const [k, v] of V) {
    brukt.add(k);
    const m = M.get(k), s = S ? S.get(k) : undefined;
    if (!m) {
      if (o.delvis) { ut.resultat.push(v); continue; }
      if (s !== undefined && smLik(v, s)) continue;          // du slettet, ingen har endret den siden
      ut.resultat.push(v); continue;                          // du slettet, en annen endret: beholdes
    }
    if (smLik(m, v)) { ut.resultat.push(v); continue; }
    if (typeof o.laast === "function" && o.laast(v) && !o.laast(m)) { ut.beholdt.push(k); ut.resultat.push(v); continue; }
    if (s === undefined) { ut.resultat.push(tid(m) > tid(v) ? m : v); continue; }   // ingen grunnlinje: nyeste
    const U = (x) => (o.utvid ? o.utvid(kopiJ(x)) : x);
    const su = U(s), mu = U(m), vu = U(v);
    const f = flett3(su, mu, vu, reglerFor(o, su, mu, vu));
    let post = Object.assign({}, vu, f.resultat);
    // Felt jeg har fjernet (fantes i starten), og som ingen andre har endret
    for (const n of Object.keys(vu)) if (!(n in mu) && su && n in su && smLik(vu[n], su[n])) delete post[n];
    if (o.tilbake) post = o.tilbake(post);
    if (o.etter) post = o.etter(post) || post;
    ut.resultat.push(post);
    for (const kf of f.konflikter) ut.konflikter.push(Object.assign({ id: k }, kf));
  }
  for (const [k, m] of M) {
    if (brukt.has(k)) continue;
    const s = S ? S.get(k) : undefined;
    if (s !== undefined && smLik(m, s)) continue;             // slettet der, uendret her
    ut.resultat.push(m);
  }
  return ut;
}
// Bruk et valg fra konfliktvinduet på posten med id i lista (ny liste).
// valg: "min" | "server" | "begge" (begge: deres først, så ditt – som SP).
export function verdiFor(k, valg) {
  if (valg === "server") return k.server;
  if (valg === "begge" && k.tekst) return [String(k.server || "").trim(), String(k.min || "").trim()].filter(Boolean).join("\n");
  return k.min;
}
// Ett valg på én post (med utvid/tilbake og etter, som flettingen)
export function brukValg(post, k, valg, oppsett) {
  const o = oppsett || {};
  const u = o.utvid ? o.utvid(kopiJ(post)) : kopiJ(post);
  let r = smBrukValg(u, { [k.felt]: verdiFor(k, valg) }, reglerFor(o, u, u, u));
  if (o.tilbake) r = o.tilbake(r);
  if (o.etter) r = o.etter(r) || r;
  return r;
}
export function brukValgPaaPost(liste, k, valg, oppsett) {
  const o = oppsett || {};
  const id = typeof o.id === "function" ? o.id : (p) => String(p && p.id != null ? p.id : "");
  return (liste || []).map(p => (p && id(p) === k.id ? brukValg(p, k, valg, o) : p));
}

// ---------- Skjema (sjekklister og EM-skjema) ----------
// Hvert svar (punkt-id) er et felt. Ordrelinjer (lister av objekter) flettes på
// rad-id; rader uten id kjennes på produkt, post og enhet. Lange svar
// (fritekst) kan «beholde begge». Signert/låst skjema overskrives aldri.
export const radNokkel = (x) => (x && x.id) || ("p:" + liten(x && x.produkt) + "|" + liten(x && x.post) + "|" + liten(x && x.enhet));
export function svarRegler(...svarObjekter) {
  const r = {};
  for (const sv of svarObjekter) if (sv && typeof sv === "object") for (const k of Object.keys(sv)) {
    const v = sv[k];
    if (Array.isArray(v) && v.some(x => x && typeof x === "object")) r[k] = { liste: radNokkel };
    else if (!r[k] && typeof v === "string" && (v.length > 30 || /\n/.test(v))) r[k] = "tekst";
  }
  return r;
}
export function skjemaRegler(...skjemaer) {
  return { svar: { objekt: svarRegler(...skjemaer.map(x => x && x.svar)) } };
}

// ---------- REGLENE FOR DE DELTE FILENE (like i Storm IFC og Storm Prosjekter) ----------
const META = { endret: "min", endretAv: "min", kilde: "min" };
export const REGLER = {
  // Dagsrapporter/<nr>.dagsrapporter.json – én post per rapport-versjon (id «2026-11-30-v1»).
  // Listene flettes på rad-id; rader uten id (laget før 30.11) kjennes på innholdet.
  // En signert post overskrives aldri.
  dagsrapport: {
    id: (p) => String((p && p.id) || ""), delvis: true,
    laast: (p) => !!(p && p.signert),
    tid: (p) => tidVerdi(p && p.endret),
    regler: Object.assign({}, META, {
      laget: "min", lagetAv: "min",
      utfort: "tekst", hindringer: "tekst", vaerMerknad: "tekst",
      bemanning: { liste: (r) => (r && r.id) || ("f:" + liten(r && r.firma) + "|" + liten(r && r.fag)) },
      mannskap: { liste: (r) => (r && r.id) || ("n:" + liten(r && r.navn)) },
      kjoretoy: { liste: (r) => (r && r.id) || ("k:" + liten(r && r.navn) + "|" + liten(r && r.skilt)) },
      bilder: { liste: (b) => String((b && b.fil) || "") },
      markeringer: { liste: (m) => String((m && m.id) || "") },
      vaer: { objekt: {} }
    })
  },
  // Markeringer/<modell>.markeringer.json – hver markering × felt, svar som liste på id
  // Sjekklistene på markeringen (c.skjema = liste av skjema) flettes skjema for
  // skjema og svar for svar: lista gjøres om til et objekt på skjema-id først.
  markeringer: {
    id: (c) => String(c && c.id != null ? c.id : ""),
    tid: (c) => tidVerdi(c && (c.endret || c.date)),
    laast: () => false,
    utvid: (c) => {
      if (c && Array.isArray(c.skjema)) {
        c._skjemaRekke = c.skjema.map(x => String(x && x.id));
        c.skjema = Object.fromEntries(c.skjema.filter(x => x && x.id != null).map(x => [String(x.id), x]));
      }
      return c;
    },
    tilbake: (c) => {
      if (c && c.skjema && !Array.isArray(c.skjema) && typeof c.skjema === "object") {
        const rekke = Array.isArray(c._skjemaRekke) ? c._skjemaRekke : [];
        const l = Object.values(c.skjema).filter(Boolean);
        const plass = (x) => { const i = rekke.indexOf(String(x.id)); return i < 0 ? 1e9 : i; };
        l.sort((a, b) => plass(a) - plass(b));
        c.skjema = l;
      }
      if (c) delete c._skjemaRekke;
      return c;
    },
    regler: (s, m, v) => {
      const sk = {};
      const ider = new Set([s, m, v].flatMap(x => (x && x.skjema && typeof x.skjema === "object" ? Object.keys(x.skjema) : [])));
      for (const id of ider) {
        // Et signert skjema endres aldri (en ny versjon får ny id)
        const sp = (x) => x && x.skjema && x.skjema[id];
        sk[id] = (v && sp(v) && sp(v).laast) ? "server" : { objekt: skjemaRegler(sp(s), sp(m), sp(v)) };
      }
      return Object.assign({}, META, { _skjemaRekke: "min", text: "tekst", svar: { liste: (x) => String(x && x.id != null ? x.id : "") }, skjema: { objekt: sk } });
    }
  },
  // Framdriftsplan/<modell>.framdrift – hver aktivitet × felt; 3D-objektene (IFC eier) som mengde
  framdrift: {
    id: (e) => String((e && e.id) || ""),
    tid: (e) => tidVerdi(e && e.endret),
    regler: Object.assign({}, META, { spEndret: "min", objEndret: "min", objekter: { liste: (o) => String(o && o.k != null ? o.k : o) } })
  },
  // Endringsmeldinger/<prosjekt>.json – hver EM × felt. Skjemaet (endringsmelding-
  // v1/v2) svar for svar, ordrelinjene på rad-id, endringene (fra modellen) på
  // key, historikken legges sammen. Signert/låst EM overskrives aldri.
  em: {
    id: (e) => String((e && e.id) || ""),
    tid: (e) => tidVerdi(e && e.endret),
    laast: (e) => !!(e && e.skjema && e.skjema.laast),
    regler: (s, m, v) => Object.assign({}, META, {
      tittel: "tekst",
      skjema: { objekt: skjemaRegler(s && s.skjema, m && m.skjema, v && v.skjema) },
      endringer: { liste: (x) => String((x && x.key) || (x && x.navn) || "") },
      historikk: { liste: (h) => [h && h.tid, h && h.av, h && h.hva].join("|") },
      kontrakt: { objekt: {} }, varsel: { objekt: {} }
    })
  },
  // Endringsmeldinger/<prosjekt>.kontrakt.json – kontrakten felt for felt, hjemlene per varseltype
  kontrakt: { id: (k) => String((k && k.id) || ""), tid: (k) => tidVerdi(k && k.endret),
    regler: Object.assign({}, META, { hjemler: { objekt: {} } }) },
  // 03 Prosjektinfo (før 00 Prosjektprofil)/storm-ifc-dokumenter.json – hver oppføring på id
  dokumenter: { id: (d) => String((d && d.id) || ""), tid: (d) => tidVerdi(d && d.lagt), regler: {} }
};
