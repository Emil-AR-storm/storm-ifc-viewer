// 📁 Navngitte resultater i SharePoint — delt lager for SW-resultater og Grupper.
//
// HVORFOR DENNE FILA FINNES. Både «Lagrede SW-resultater» og «Lagrede grupper»
// lå i localStorage, én nøkkel per modellfil. Det betyr: på DENNE maskinen, i
// DENNE nettleseren. Emil lagret et resultat på kontoret og Simen fant det
// aldri — det fantes ikke noe sted han kunne lete. Modellbiblioteket, de delte
// markeringene og de personlige innstillingene ligger allerede i SharePoint med
// samme innlogging; dette er den fjerde tingen som skulle ligget der.
//
// TO LISTER SOM ER LIKE NOK TIL Å DELE KODE. Begge er en liste av poster med et
// NAVN som nøkkel, begge lagres per modellfil, begge skrives når brukeren
// trykker Lagre. Skrev vi det to ganger, ville flettingen og 412-håndteringen
// drevet fra hverandre første gang noe ble rettet i den ene.
//
// LOKALT ER HURTIGBUFFER, SHAREPOINT ER FASIT. Verktøyet starter og virker
// fullt ut uten innlogging — du får bare ikke se kollegaenes lister, og dine
// egne blir liggende til du logger inn.
import { S } from "./state.js";
import { GRAPH, SP, authHeaders, graphGet, spTokenSilent } from "./sharepoint.js";
// Reglene for hvem som vinner og hva som ryddes bort er RENE
// tallfunksjoner uten nett og uten nettleser — de bor i sin egen fil og
// prøves i _test/test-splager.mjs.
import { flett, ryddGravsteiner } from "./sp-flett.js";
import { brukValg, flettPoster, smLik } from "./samtidig.js";
import * as KF from "./konflikt.js";
import { navnFor, sporet } from "./lagring-status.js";

export function spPaalogget() {
  try { return !!(S.msalApp && S.msalApp.getActiveAccount()); } catch (_) { return false; }
}

function filSti(mappe, fil) {
  return "/drive/root:/" + SP.folder.split("/").map(encodeURIComponent).join("/") +
    "/" + encodeURIComponent(mappe) + "/" + encodeURIComponent(fil);
}

async function omradeId(token) {
  if (!S.spSiteId) {
    const site = await graphGet("/sites/" + SP.hostname + ":" + SP.sitePath, token);
    S.spSiteId = site.id;
  }
  return S.spSiteId;
}

// Mappa opprettes første gang noen lagrer, som Innstillinger-mappa gjør.
// conflictBehavior=replace på en mappe som finnes er en no-op, ikke en sletting.
async function sikreMappe(token, sid, mappe) {
  const forelder = "/drive/root:/" + SP.folder.split("/").map(encodeURIComponent).join("/");
  await fetch(GRAPH + "/sites/" + sid + forelder + ":/children", {
    method: "POST",
    headers: authHeaders(token, { "Content-Type": "application/json" }, "sp-lager"),
    body: JSON.stringify({ name: mappe, folder: {}, "@microsoft.graph.conflictBehavior": "replace" })
  }).catch(() => {});
}

// Svaret sier hva som SKJEDDE, ikke bare hva som kom:
//   "av"   – ikke innlogget. Ikke en feil; verktøyet skal virke uten.
//   "tom"  – innlogget, men fila finnes ikke ennå (første gang).
//   "ok"   – lista ligger i `liste`, og `etag` brukes ved neste skriving.
//   "feil" – noe gikk galt, og da skal vi IKKE late som lista er tom.
// Uten det skillet ville en nettfeil sett ut som «ingen har lagret noe», og
// neste skriving ville tørket ut kollegaenes poster.
// 🤝 Samtidig redigering (30.11, tillegg «alle skjema»): det vi sist leste eller
// skrev per fil er GRUNNLINJEN. Lagrer et verktøy uten egne regler, flettes det
// felt for felt mot den (samtidig.js) i stedet for «nyeste post vinner».
const grunnlinjer = new Map();   // "mappe/fil" → liste
const nokkelFor = (mappe, fil) => mappe + "/" + fil;
export function grunnlinjeFor(mappe, fil) { return grunnlinjer.has(nokkelFor(mappe, fil)) ? grunnlinjer.get(nokkelFor(mappe, fil)) : null; }
export async function spLes(mappe, fil) {
  const r = await lesRaa(mappe, fil);
  if (r.status === "ok" || r.status === "tom") grunnlinjer.set(nokkelFor(mappe, fil), JSON.parse(JSON.stringify(r.liste || [])));
  return r;
}
async function lesRaa(mappe, fil) {
  const token = await spTokenSilent();
  if (!token) return { status: "av", liste: [] };
  try {
    const sid = await omradeId(token);
    const r = await fetch(GRAPH + "/sites/" + sid + filSti(mappe, fil) + ":/content",
      { headers: authHeaders(token, null, "sp-lager") });
    if (r.status === 404) return { status: "tom", liste: [] };
    if (!r.ok) throw new Error("Graph " + r.status);
    const d = await r.json();
    return { status: "ok", liste: Array.isArray(d) ? d : (Array.isArray(d && d.liste) ? d.liste : []) };
  } catch (err) {
    console.warn("Kunne ikke lese " + mappe + "/" + fil + ":", err.message);
    return { status: "feil", liste: [] };
  }
}

async function lesEtag(token, sid, mappe, fil) {
  const r = await fetch(GRAPH + "/sites/" + sid + filSti(mappe, fil) + "?$select=id,eTag",
    { headers: authHeaders(token, null, "sp-lager") });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error("Graph " + r.status);
  return (await r.json()).eTag || null;
}

// ---------- Skriving med fletting ----------
// HELE LISTA LIGGER I ÉN FIL, og det er med vilje: da kan en kollega se alt du
// har lagret uten å bla i hundre småfiler. Prisen er at to som lagrer samtidig
// skriver i samme fil. Derfor leses fila på nytt rett før skriving, og postene
// flettes på navn — lagrer Simen «Gavl vest» mens du lagrer «Langvegg sør»,
// beholdes begge. Er navnet det samme, vinner den som lagret sist; det er hva
// Lagre betyr, og versjonshistorikken i SharePoint har den forrige.
//
// eTag + If-Match fanger den siste lille sprekken: rakk noen å skrive MELLOM
// lesingen og skrivingen vår, svarer Graph 412, og vi går én runde til. Én
// gang, ikke i evig løkke — går det galt to ganger, skal brukeren få vite det.
// opt.behold(lokal, ekstern): se flett(). Svaret har da beholdt: [nøkler].
async function spSkrivIntern(mappe, fil, poster, nokkel, opt) {
  const token = await spTokenSilent();
  if (!token) return { ok: false, grunn: "av" };
  try {
    const sid = await omradeId(token);
    // 412 → les, flett og prøv på nytt, høyst 3 ganger (samtidig redigering 30.11)
    for (let forsok = 0; forsok < 3; forsok++) {
      const fra = await lesRaa(mappe, fil);
      if (fra.status === "feil") return { ok: false, grunn: "feil" };
      let beholdt = [], konflikter = [], samlet;
      if (opt && opt.samtidig) {
        // 🤝 Samtidig redigering (30.11): treveis, felt for felt, med grunnlinjen
        // (det du startet med). Konfliktene står med serverens verdi og avgjøres
        // av den som kaller (konfliktvinduet / «Konflikter å avgjøre»).
        const st = typeof opt.samtidig.start === "function" ? opt.samtidig.start() : opt.samtidig.start;
        const f = flettPoster(st, poster, fra.liste, opt.samtidig.oppsett);
        samlet = ryddGravsteiner(f.resultat); beholdt = f.beholdt; konflikter = f.konflikter;
      } else if (!(opt && (opt.flett || opt.behold)) && grunnlinjeFor(mappe, fil)) {
        // 🤝 Alle andre verktøy (rigg, støpeplan, priskalkulasjon, FDV, grupper,
        // Prosjektinfo …): felt for felt mot det vi sist leste/skrev. Har noen
        // andre endret samme felt, står deres verdi, og ditt svar går til
        // «Konflikter å avgjøre» (med varsel).
        const idFn = nokkel || ((p) => String(p && p.navn || ""));
        const f = flettPoster(grunnlinjeFor(mappe, fil), poster, fra.liste, { id: idFn, delvis: true, regler: GENERISK });
        samlet = ryddGravsteiner(f.resultat); konflikter = f.konflikter;
        if (konflikter.length) meldKonflikter(mappe, fil, konflikter, fra.liste, idFn);
      } else {
        // opt.flett(lokale, eksterne): egen flettefunksjon (framdriften, steg 7)
        samlet = ryddGravsteiner(opt && typeof opt.flett === "function" ? opt.flett(poster, fra.liste)
          : flett(poster, fra.liste, nokkel, opt && opt.behold, beholdt));
      }
      // Ingenting nytt å skrive: la fila ligge (Emil 30.11: en lagring med likt
      // innhold ga de andre en rød prikk «modellen er endret»)
      if (fra.status === "ok" && smLik(samlet, fra.liste)) { settGrunnlinje(mappe, fil, samlet, konflikter, poster, nokkel); return { ok: true, liste: samlet, beholdt, konflikter, server: fra.liste, uendret: true }; }
      const etag = fra.status === "ok" ? await lesEtag(token, sid, mappe, fil) : null;
      const hoder = { "Content-Type": "application/json" };
      if (etag) hoder["If-Match"] = etag;
      let r = await fetch(GRAPH + "/sites/" + sid + filSti(mappe, fil) + ":/content", {
        method: "PUT",
        headers: authHeaders(token, hoder, "sp-lager"),
        body: JSON.stringify(samlet)
      });
      if (r.status === 404 && !etag) {            // mappa fantes ikke
        await sikreMappe(token, sid, mappe);
        r = await fetch(GRAPH + "/sites/" + sid + filSti(mappe, fil) + ":/content", {
          method: "PUT",
          headers: authHeaders(token, { "Content-Type": "application/json" }, "sp-lager"),
          body: JSON.stringify(samlet)
        });
      }
      if (r.status === 412) continue;             // noen kom oss i forkjøpet – les på nytt
      if (!r.ok) throw new Error("Graph " + r.status);
      settGrunnlinje(mappe, fil, samlet, konflikter, poster, nokkel);
      return { ok: true, liste: samlet, beholdt, konflikter, server: fra.liste };
    }
    return { ok: false, grunn: "opptatt" };
  } catch (err) {
    console.warn("Kunne ikke lagre " + mappe + "/" + fil + ":", err.message);
    return { ok: false, grunn: "feil" };
  }
}

// Det som nå ligger i fila er neste grunnlinje. Felt i konflikt settes til DIN
// verdi i grunnlinjen: verktøyet har fortsatt din verdi i minnet, og neste
// lagring skal ikke regne den som en ny endring og skrive over deres. Den
// avgjøres i «Konflikter å avgjøre».
const GENERISK = { endret: "min", endretAv: "min" };
function settGrunnlinje(mappe, fil, samlet, konflikter, poster, nokkel) {
  let g = JSON.parse(JSON.stringify(samlet || []));
  if (konflikter && konflikter.length) {
    const idFn = nokkel || ((p) => String(p && p.navn || ""));
    for (const k of konflikter) g = g.map(p => (p && idFn(p) === k.id ? brukValg(p, k, "min", { regler: GENERISK }) : p));
  }
  grunnlinjer.set(nokkelFor(mappe, fil), g);
}
function meldKonflikter(mappe, fil, konflikter, server, idFn) {
  const p = (server || []).find(x => x && idFn(x) === konflikter[0].id) || {};
  try { KF.behandle("fil", mappe + "|" + fil, konflikter, { interaktiv: false, hvem: p.endretAv || p.av || "", dokument: navnFor(mappe, fil) }); } catch (_) {}
}
// Valgene fra «Konflikter å avgjøre»: les fersk, sett verdiene, skriv (flettet)
KF.registrer("fil", async (ks, valg) => {
  const [mappe, fil] = String(ks[0].nokkel || "").split("|");
  if (!mappe || !fil) return;
  const fra = await lesRaa(mappe, fil);
  if (fra.status !== "ok") throw new Error("Graph");
  const idAv = (p) => (p && p.id != null && ks.some(k => k.id === String(p.id)) ? String(p.id) : String(p && p.navn || ""));
  const endrede = new Map();
  ks.forEach((k, i) => {
    const p = endrede.get(k.id) || (fra.liste || []).find(x => x && idAv(x) === k.id);
    if (p) endrede.set(k.id, brukValg(p, k, valg[i], { regler: GENERISK }));
  });
  if (!endrede.size) return;
  const r = await spSkrivIntern(mappe, fil, [...endrede.values()], idAv, { samtidig: { start: fra.liste, oppsett: { id: idAv, delvis: true, regler: GENERISK } } });
  if (!r.ok) throw new Error(r.grunn || "?");
});

// ---------- Binære filer som skrives ÉN gang ----------
// ⛰ Terrengets høydegrid (Float32, noen MB). Det går ikke gjennom lista over:
// det er ikke JSON, og det skal ALDRI endres (spesifikasjonen, regel 1) — et
// nytt utsnitt får ny id og ny fil. Derfor ingen fletting og ingen eTag, men
// If-None-Match: * — finnes fila alt, svarer Graph 412, og da er det samme
// id og samme innhold: det teller som lagret.
//
// Står HER og ikke i terreng.js: byggeplanen advarte mot en tredje lagringsvei.
// Mappe, område og innlogging er de samme som for lista, og de skal bare
// finnes ett sted.
async function spSkrivBinIntern(mappe, fil, data, type) {
  const token = await spTokenSilent();
  if (!token) return { ok: false, grunn: "av" };
  try {
    const sid = await omradeId(token);
    const put = () => fetch(GRAPH + "/sites/" + sid + filSti(mappe, fil) + ":/content", {
      method: "PUT",
      headers: authHeaders(token, { "Content-Type": type || "application/octet-stream", "If-None-Match": "*" }, "sp-lager-bin"),
      body: data
    });
    let r = await put();
    if (r.status === 404) { await sikreMappe(token, sid, mappe); r = await put(); }
    if (r.status === 412 || r.status === 409) return { ok: true, fantes: true };
    if (!r.ok) throw new Error("Graph " + r.status);
    return { ok: true };
  } catch (err) {
    console.warn("Kunne ikke lagre " + mappe + "/" + fil + ":", err.message);
    return { ok: false, grunn: "feil" };
  }
}

// Samme tre svar som spLes: "av", "tom" (finnes ikke) og "ok" med `data`
// (ArrayBuffer), eller "feil".
export async function spLesBin(mappe, fil) {
  const token = await spTokenSilent();
  if (!token) return { status: "av", data: null };
  try {
    const sid = await omradeId(token);
    const r = await fetch(GRAPH + "/sites/" + sid + filSti(mappe, fil) + ":/content",
      { headers: authHeaders(token, null, "sp-lager-bin") });
    if (r.status === 404) return { status: "tom", data: null };
    if (!r.ok) throw new Error("Graph " + r.status);
    return { status: "ok", data: await r.arrayBuffer() };
  } catch (err) {
    console.warn("Kunne ikke lese " + mappe + "/" + fil + ":", err.message);
    return { status: "feil", data: null };
  }
}

// 🎞 Stor fil som SKAL erstatte den forrige (framdriftsvideoen, Emil 01.10).
// Ulik spSkrivBin, som aldri overskriver. Svarer med webUrl — lenken
// SharePoint selv viser fila på, den QR-koden på PDF-en peker til.
// Enkel opplasting tåler filer opp til 250 MB i Graph; en video på et par
// minutter i 720p er 20–60 MB.
async function spLastOppIntern(mappe, fil, data, type) {
  const token = await spTokenSilent();
  if (!token) return { ok: false, grunn: "av" };
  try {
    const sid = await omradeId(token);
    const put = () => fetch(GRAPH + "/sites/" + sid + filSti(mappe, fil) + ":/content?@microsoft.graph.conflictBehavior=replace", {
      method: "PUT",
      headers: authHeaders(token, { "Content-Type": type || "application/octet-stream" }, "sp-lager-opplast"),
      body: data
    });
    let r = await put();
    if (r.status === 404) { await sikreMappe(token, sid, mappe); r = await put(); }
    if (!r.ok) throw new Error("Graph " + r.status);
    const j = await r.json().catch(() => ({}));
    return { ok: true, webUrl: j.webUrl || "" };
  } catch (err) {
    console.warn("Kunne ikke laste opp " + mappe + "/" + fil + ":", err.message);
    return { ok: false, grunn: "feil" };
  }
}
// Finnes fila, og hva er lenken? { status: "ok"|"tom"|"av"|"feil", webUrl, endret }
export async function spFilInfo(mappe, fil) {
  const token = await spTokenSilent();
  if (!token) return { status: "av", webUrl: "" };
  try {
    const sid = await omradeId(token);
    const r = await fetch(GRAPH + "/sites/" + sid + filSti(mappe, fil), { headers: authHeaders(token, null, "sp-lager-info") });
    if (r.status === 404) return { status: "tom", webUrl: "" };
    if (!r.ok) throw new Error("Graph " + r.status);
    const j = await r.json();
    return { status: "ok", webUrl: j.webUrl || "", endret: j.lastModifiedDateTime || "" };
  } catch (err) {
    console.warn("Kunne ikke slå opp " + mappe + "/" + fil + ":", err.message);
    return { status: "feil", webUrl: "" };
  }
}

export { flett, flettFramdrift, flettPaaId, flettPaaNavn, ryddGravsteiner } from "./sp-flett.js";

// ☁ Forslag 6C (03.11): hver skriving melder seg i lagringsstatusen, så ringen
// rundt SharePoint-prikken og lista bak den viser hva som lagres, er lagret
// og har feilet — for alle verktøyene på én gang.
export function spSkriv(mappe, fil, poster, nokkel, opt) {
  return sporet(navnFor(mappe, fil), () => spSkrivIntern(mappe, fil, poster, nokkel, opt));
}
export function spSkrivBin(mappe, fil, data, type) {
  return sporet(navnFor(mappe, fil), () => spSkrivBinIntern(mappe, fil, data, type));
}
export function spLastOpp(mappe, fil, data, type) {
  return sporet(navnFor(mappe, fil), () => spLastOppIntern(mappe, fil, data, type));
}
// 🖼 B2: det automatiske forsidebildet lastes opp i det stille — det skal
// ikke vises i lagringsstatusen, og en feil står bare i konsollen.
export function spLastOppStille(mappe, fil, data, type) {
  return spLastOppIntern(mappe, fil, data, type);
}
