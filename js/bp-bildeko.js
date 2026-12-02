// 📤 BILDEKØEN PÅ BYGGEPLASSEN (fotomodus uten nett) – BYGGEPLAN 02.12.2026, del B.6.
//
//   · Hvert bilde legges først i køen på telefonen (IndexedDB «storm-bp-bilder»)
//     med tiden det ble tatt, og sendes så i rekkefølge: POST /bp/sjekkliste/bilde
//     med fest=1 (Workeren legger det inn i «Bilder» på svarraden i samme kall).
//   · Uten nett blir bildene liggende og vises med en gang (lokalt), merket
//     «venter på nett». De sendes når nettet er tilbake – bare mens siden er åpen.
//   · Står det bilder igjen når siden lukkes, spør nettleseren først.
//   · Uten IndexedDB (privat fane o.l.): køen ligger bare i minnet.
//   · localStorage «bp_bildeko_n» = antall i køen, så byggeplassen ved oppstart vet
//     om denne fila trengs (den lastes ellers ikke).
const DB = "storm-bp-bilder", LAGER = "ko", TELLER = "bp_bildeko_n";

let liste = null;              // [{ id, prosjekt, sid, punktId, navn, enhet, blob, tid }]
let db = null;
const urler = new Map();       // id → objekt-URL (lokal visning)
const lyttere = new Set();
let sender = false;

function apneDb() {
  return new Promise((ok) => {
    try {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(LAGER, { keyPath: "id" });
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ok(null);
      r.onblocked = () => ok(null);
    } catch (_) { ok(null); }
  });
}
const tx = (modus, f) => new Promise((ok) => {
  if (!db) return ok(null);
  try {
    const t = db.transaction(LAGER, modus), s = t.objectStore(LAGER);
    const r = f(s);
    t.oncomplete = () => ok(r && "result" in r ? r.result : true);
    t.onerror = t.onabort = () => ok(null);
  } catch (_) { ok(null); }
});
function tell() {
  try { if (liste.length) localStorage.setItem(TELLER, String(liste.length)); else localStorage.removeItem(TELLER); } catch (_) {}
  for (const f of lyttere) { try { f({ hva: "endret" }); } catch (_) {} }
}

let klarP = null;
export function klar() {
  if (!klarP) klarP = (async () => {
    db = await apneDb();
    const alle = (await tx("readonly", (s) => s.getAll())) || [];
    liste = alle.sort((a, b) => a.tid - b.tid);
    tell();
    return liste;
  })();
  return klarP;
}
export const harKo = () => { try { return Number(localStorage.getItem(TELLER) || 0) > 0; } catch (_) { return false; } };
export const antall = () => (liste ? liste.length : 0);

// Bildene som venter for én sjekkliste: [{ id, punktId, url }]
export function venter(sid) {
  return (liste || []).filter((x) => x.sid === sid).map((x) => {
    if (!urler.has(x.id)) urler.set(x.id, URL.createObjectURL(x.blob));
    return { id: x.id, punktId: x.punktId, url: urler.get(x.id), lokal: true };
  });
}
export const venterPaa = (sid, pid) => (liste || []).filter((x) => x.sid === sid && x.punktId === pid).length;

export function lytt(f) { lyttere.add(f); return () => lyttere.delete(f); }

export async function leggTil(post) {
  await klar();
  const x = Object.assign({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7), tid: Date.now() }, post);
  liste.push(x);
  await tx("readwrite", (s) => s.put(x));
  tell();
  toem();
  return x.id;
}
async function fjern(id) {
  liste = liste.filter((x) => x.id !== id);
  const u = urler.get(id); if (u) { setTimeout(() => URL.revokeObjectURL(u), 30000); urler.delete(id); }
  await tx("readwrite", (s) => s.delete(id));
  tell();
}
// Når en sjekkliste er låst (fullført): bildene til den kan ikke sendes – kastes
export async function kastFor(sid) {
  await klar();
  for (const x of liste.filter((y) => y.sid === sid)) await fjern(x.id);
}

// Send i rekkefølge. Stopper ved første nettfeil / fartsgrense / SharePoint-feil.
export async function toem() {
  await klar();
  if (sender || !liste.length || (typeof navigator !== "undefined" && navigator.onLine === false)) return;
  sender = true;
  try {
    while (liste.length) {
      const x = liste[0];
      const fd = new FormData();
      for (const n of ["prosjekt", "sid", "punktId", "navn", "enhet"]) fd.set(n, String(x[n] || ""));
      fd.set("fest", "1");
      fd.set("fil", x.blob, "bilde.jpg");
      let r, j = {};
      try {
        r = await fetch("/bp/sjekkliste/bilde", { method: "POST", body: fd, credentials: "same-origin" });
        j = await r.json().catch(() => ({}));
      } catch (_) { break; }   // fortsatt uten nett
      if (r.status === 429 || r.status >= 500) { melde({ hva: "pause", status: r.status, j, post: x }); break; }
      // Eldre Worker, eller flettingen gikk ikke: legg bildet inn på punktet selv (vanlig svar)
      if (r.status === 200 && !j.festet && j.id) {
        try {
          const s = await fetch("/bp/sjekkliste/svar", { method: "POST", headers: { "content-type": "application/json" }, credentials: "same-origin",
            body: JSON.stringify({ prosjekt: x.prosjekt, sid: x.sid, punktId: x.punktId, felter: { bilder: [{ id: j.id, navn: j.navn, url: j.url, tid: j.tid }] }, start: { bilder: [] }, navn: x.navn, enhet: x.enhet }) });
          const sj = await s.json().catch(() => ({}));
          if (s.ok && sj.svar) j = Object.assign({}, j, { festet: true, svar: sj.svar });
        } catch (_) {}
      }
      await fjern(x.id);
      melde({ hva: r.status === 200 ? "sendt" : "avvist", status: r.status, j, post: x });
      if (r.status === 409 && j.laast) await kastFor(x.sid);
    }
  } finally { sender = false; }
}
function melde(h) { for (const f of lyttere) { try { f(h); } catch (_) {} } }

if (typeof addEventListener === "function") {
  addEventListener("online", () => { toem(); });
  // Bilder som ikke er sendt: spør før siden lukkes (nettleseren viser sin egen tekst)
  addEventListener("beforeunload", (e) => {
    if (liste && liste.length) { e.preventDefault(); e.returnValue = liste.length + " bilder er ikke sendt ennå – lukke likevel?"; return e.returnValue; }
  });
}
