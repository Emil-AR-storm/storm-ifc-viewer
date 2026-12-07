// 🎯 Objektgrupper — lagre et flervalg av IFC-elementer med navn, og hente
// det fram igjen: alt annet skjules og kameraet glir til 3 meter unna gruppa.
//
// Lastes av BÅDE main.js og lett-main.js:
//  · Kontoret lagrer grupper (fra shift-klikk/markeringsboks-utvalget) og de
//    følger prosjektet ut via Byggeplass-knappen (grupper-feltet i
//    .markeringer.json — samme reise som materiellet).
//  · Byggeplassen (lettmodus) henter dem fra Workerens JSON og kan trykke på
//    dem — alt annet skjules og kameraet flyr dit, akkurat som på kontoret
//    (skjuling i sammenslått geometri: synkMergedSkjuling i display.js).
//
// Lagring lokalt: én localStorage-nøkkel per modellfil, samme mønster som
// materiellet. Vasking: alt som kommer utenfra (Worker-JSON) går gjennom
// vaskGruppe — ukjente felter slipper aldri inn.
import * as THREE from "three";
import { $, S, apnePanel, esc, ikon, på, tomPanelHtml } from "./state.js";
import { t } from "./i18n.js";
import { camera, controls } from "./scene.js";
import { allElementBoxes } from "./elements.js";
import { hiddenIDs, hideElements, showElements } from "./display.js";
import { mmTilScene } from "./materiell-vis.js";
// 📁 Lagrede grupper ligger i SharePoint, ikke bare i denne nettleseren.
// Se js/sp-lager.js for hvorfor, og for flettingen.
import { flettPaaId, spLes, spPaalogget, spSkriv } from "./sp-lager.js";
import { varsel } from "./varsel.js";
import { navnForslag } from "./utfylling-regn.js";

const LETT = document.documentElement.dataset.lett === "1";
export const GRUPPE_MAKS_ELEMENTER = 5000;

// ---------- Vasking ----------
export function vaskGruppe(g) {
  if (!g || typeof g !== "object") return null;
  if (!g.id || typeof g.id !== "string") return null;
  const navn = String(g.navn || "").slice(0, 80).trim();
  if (!navn) return null;
  // Synkfeltene: `endret` avgjør hvem som vinner ved fletting, `av` viser hvem
  // som lagret. Begge er tekst og vaskes som tekst — de kommer fra en fil i
  // SharePoint, og en fil kan inneholde hva som helst.
  const endret = String(g.endret || "").slice(0, 40);
  const av = String(g.av || "").slice(0, 60);
  // 🪦 En GRAVSTEIN har ingen elementer, og skal likevel slippe gjennom: uten
  // den kommer en slettet gruppe tilbake ved neste fletting fra SharePoint.
  // Se js/sp-lager.js. Den filtreres bort overalt der grupper VISES.
  if (g.slettet === true) return { id: g.id.slice(0, 40), navn, slettet: true, endret };
  // > 0, ikke bare «et tall»: Number(null) og Number("") er 0, og 0 er en
  // gyldig ExpressID å slå opp. En gruppe med en null i lista fikk derfor med
  // seg element 0 — et element brukeren aldri hadde valgt. ExpressID-er
  // begynner på 1, så terskelen koster ingenting ekte.
  const ids = Array.isArray(g.ids)
    ? g.ids.map(Number).filter(n => Number.isFinite(n) && n > 0).slice(0, GRUPPE_MAKS_ELEMENTER)
    : [];
  if (!ids.length) return null;
  return { id: g.id.slice(0, 40), navn, ids, endret, av };
}

export function vaskGruppeListe(liste) {
  return (Array.isArray(liste) ? liste : []).map(vaskGruppe).filter(Boolean);
}

// Det byggeplassen skal ha: bare ekte grupper, og bare feltene den bruker.
// Gravsteiner og synkfelt hører hjemme i lagringen, ikke i Workerens JSON.
export function grupperForEksport() {
  return vaskGruppeListe(S.grupper)
    .filter(g => !g.slettet)
    .map(g => ({ id: g.id, navn: g.navn, ids: g.ids }));
}

// Det som skal LAGRES: alt, gravsteiner og synkfelt inkludert.
export function grupperForLagring() { return vaskGruppeListe(S.grupper); }

// Det panelet skal VISE.
function synligeGrupper() { return vaskGruppeListe(S.grupper).filter(g => !g.slettet); }

// ---------- Lagring (kontor) ----------
function lagringsNokkel() { return "storm-ifc-grupper::" + S.fileName; }

const GR_SP_MAPPE = "Grupper";
// 🖼 Lett kopi åpnet fra innebygd modus: gruppene hører til IFC-navnet, så de
// er de samme som når IFC-en åpnes (ExpressID-ene er de samme i den lette kopien).
function grSpFil() {
  const k = S.kildeIfc;
  return (k && k.fil === S.fileName ? k.ifc : S.fileName) + ".grupper.json";
}

// "av" | "ok" | "feil" — vises i panelet, så brukeren vet om gruppa havner
// hos kollegaene eller bare på denne maskinen.
let grSpStatus = "av";

function lagreLokalt() {
  if (LETT) return;   // på byggeplassen eies dataene av Workeren
  try { localStorage.setItem(lagringsNokkel(), JSON.stringify(grupperForLagring())); } catch (_) {}
}

// Lokalt FØRST, så SharePoint: har du ikke dekning, skal gruppa likevel være
// lagret når du lukker fanen.
function lagreBeggeSteder() {
  lagreLokalt();
  if (LETT) return;
  if (!spPaalogget()) { grSpStatus = "av"; return; }
  const sendt = JSON.stringify(grupperForLagring());
  spSkriv(GR_SP_MAPPE, grSpFil(), grupperForLagring(), (g) => String(g && g.id || "")).then(res => {
    grSpStatus = res.ok ? "ok" : "feil";
    // Svaret er flettet fra lista slik den var da vi SENDTE. Rakk brukeren å
    // slette, lagre eller trykke Ctrl+Z mens svaret var på vei, ville en ren
    // utskifting spist den endringen (samme feil som Emil så i Rigg). Derfor
    // flettes svaret inn i lista slik den er NÅ (nyeste `endret` vinner), og
    // er den endret siden vi sendte, lagres den på nytt.
    if (res.ok && res.liste) {
      const lokaltEndret = JSON.stringify(grupperForLagring()) !== sendt;
      S.grupper = vaskGruppeListe(flettPaaId(grupperForLagring(), vaskGruppeListe(res.liste)));
      lagreLokalt();
      if (lokaltEndret) lagreBeggeSteder();
    }
    if (erApen()) tegnPanel();
  });
}

// Hentes når en modell åpnes. Nyeste `endret` vinner — ikke «skya vinner», for
// da ville en gruppe du lagret uten dekning blitt spist av en eldre utgave.
// 🔴 endringsvarsel.js (24.11): sier fra når noen andre har lagret denne fila
if (!LETT) (S.delteFiler = S.delteFiler || []).push({ id: "grupper", navn: "Gruppene", mappe: GR_SP_MAPPE, fil: grSpFil, hent: hentGrupperFraSp });
async function hentGrupperFraSp() {
  if (LETT || !spPaalogget()) { grSpStatus = "av"; return; }
  const forFil = S.fileName;
  const res = await spLes(GR_SP_MAPPE, grSpFil());
  if (S.fileName !== forFil) return;      // brukeren byttet modell underveis
  grSpStatus = (res.status === "ok" || res.status === "tom") ? "ok" : "feil";
  if (grSpStatus === "ok") {
    S.grupper = vaskGruppeListe(flettPaaId(grupperForLagring(), vaskGruppeListe(res.liste)));
    lagreLokalt();
  }
  if (erApen()) tegnPanel();
}

// Hvem som lagret, så kollegaen ser hvor gruppa kommer fra.
function mittNavn() {
  try {
    const acc = S.msalApp && S.msalApp.getActiveAccount();
    return (acc && (acc.name || acc.username)) || "";
  } catch (_) { return ""; }
}

function grLagringsTekst() {
  if (grSpStatus === "ok") return t("Lagres i SharePoint — alle med tilgang ser det samme.");
  if (grSpStatus === "feil") return t("Får ikke kontakt med SharePoint. Lagres bare på denne maskinen inntil videre.");
  return t("Lagres bare på denne maskinen. Trykk på den røde prikken øverst til høyre og logg inn for å dele med de andre.");
}

function lesLokalt() {
  try { return vaskGruppeListe(JSON.parse(localStorage.getItem(lagringsNokkel()) || "[]")); }
  catch (_) { return []; }
}

// ---------- Kroker mot resten av appen ----------
// Kalles av afterLoad (ifc.js) når en modell er åpnet — kontoret leser fra
// localStorage; byggeplassen får dem via S.settGrupperFraLett (markers.js).
S.lastGrupper = () => {
  if (LETT) return;
  S.grupper = lesLokalt();
  if (erApen()) tegnPanel();
  hentGrupperFraSp();   // i bakgrunnen — modellen skal stå på skjermen straks
};

S.settGrupperFraLett = (liste) => {
  S.grupper = vaskGruppeListe(liste);
  if (erApen()) tegnPanel();
};

// ---------- Kameraglidningen ----------
let anim = 0;

// Glir kamera + siktepunkt dit på ~0,6 sek med myk inn/ut. Et nytt kall
// avbryter det forrige, så to raske trykk ikke slåss om kameraet.
function flyTil(posMal, targetMal) {
  const fraP = camera.position.clone(), fraT = controls.target.clone();
  const start = performance.now(), DUR = 600;
  cancelAnimationFrame(anim);
  const steg = (naa) => {
    const u = Math.min(1, (naa - start) / DUR);
    const e = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2;
    camera.position.lerpVectors(fraP, posMal, e);
    controls.target.lerpVectors(fraT, targetMal, e);
    if (u < 1) anim = requestAnimationFrame(steg);
  };
  anim = requestAnimationFrame(steg);
}

// ---------- Aktivering ----------
// Alt annet skjules (kontor) og kameraet ender 3 m fra gruppas overflate,
// i samme retning som du sto — du mister ikke orienteringen.
export function aktiverGruppe(g) {
  if (!S.modelGroup) return;
  const bokser = allElementBoxes();
  const iGruppen = new Set(g.ids);
  const boks = new THREE.Box3();
  let funnet = 0;
  for (const id of g.ids) {
    const b = bokser.get(id);
    if (b) { boks.union(b); funnet++; }
  }
  if (!funnet) { varsel(t("Fant ikke elementene i denne modellen.")); return; }
  // GRUPPAS EGNE ELEMENTER HENTES ALLTID FRAM FØRST. Forrige gruppe kan ha
  // skjult nettopp dem: «Fundamenter» skjuler armeringen, og trykket på
  // «Armering» etterpå viste da ingenting — armeringen var fortsatt skjult
  // fra forrige gruppe (Emils funn 31.08). Bare gruppas elementer vises igjen,
  // ikke alt (typer skjult i 🎨 Utseende skal forbli som brukeren satte dem);
  // resten skjules uansett i neste steg.
  const skjulteIGruppen = g.ids.filter(id => hiddenIDs.has(id));
  if (skjulteIGruppen.length) showElements(skjulteIGruppen);
  // Skjuling virker nå også i lettmodus (synkMergedSkjuling i display.js
  // kollapser trekantene i den sammenslåtte geometrien) — montøren får
  // samme fokusvisning som kontoret.
  const andre = [];
  for (const id of bokser.keys()) if (!iGruppen.has(id)) andre.push(id);
  if (andre.length) hideElements(andre);   // angre-post lages der
  const c = boks.getCenter(new THREE.Vector3());
  const radius = boks.getSize(new THREE.Vector3()).length() / 2;
  let dir = camera.position.clone().sub(c);
  if (dir.lengthSq() < 1e-6) dir.set(1, 0.7, 1);
  dir.normalize().multiplyScalar(radius + mmTilScene(3000));
  flyTil(c.clone().add(dir), c);
}

// ---------- Lagre / slette ----------
function valgteIder() {
  if (S.multiSel && S.multiSel.size) return [...S.multiSel.keys()];
  if (S.currentPropID != null) return [S.currentPropID];
  return [];
}

function nyId() {
  return "G-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7);
}

// Samme gruppe med `endret` = nå. Brukes når angre/gjenopprett legger en
// gammel utgave tilbake — den skal vinne over gravsteinen den erstatter.
export function nyttStempel(g) {
  return Object.assign({}, g, { endret: new Date().toISOString() });
}

function leggTil(g, medAngre) {
  // Samme id på nytt er en OPPDATERING, ikke en kopi: angre-av-en-sletting
  // legger gruppa tilbake, og da skal gravsteinen byttes ut, ikke få selskap.
  S.grupper = (S.grupper || []).filter(x => x.id !== g.id).concat([g]);
  lagreBeggeSteder();
  tegnPanel();
  // Gjenopprett legger gruppa tilbake med FERSKT stempel: med den gamle
  // `endret` ville gravsteinen fra angre vunnet flettingen mot SharePoint
  // (nyeste vinner), og gruppa forsvunnet igjen ved neste lagring.
  if (medAngre && S.pushAngre) S.pushAngre({
    tekst: "Gruppe lagret",
    angre: () => fjern(g.id, false),
    gjenopprett: () => leggTil(nyttStempel(g), false)
  });
}

// Sletting setter en GRAVSTEIN (se js/sp-lager.js): fjernet vi gruppa helt,
// ville den kommet tilbake ved neste fletting fra SharePoint.
function fjern(id, medAngre) {
  const g = (S.grupper || []).find(x => x.id === id);
  if (!g) return;
  S.grupper = (S.grupper || []).map(x => x.id === id
    ? { id: x.id, navn: x.navn, slettet: true, endret: new Date().toISOString() } : x);
  lagreBeggeSteder();
  tegnPanel();
  if (medAngre && S.pushAngre) S.pushAngre({
    tekst: "Gruppe slettet",
    // Ferskt stempel, ellers vinner gravsteinen (nyere `endret`) ved flettingen
    angre: () => leggTil(nyttStempel(g), false),
    gjenopprett: () => fjern(id, false)
  });
}

// ---------- Panelet ----------
function erApen() {
  const p = $("grupperPanel");
  return !!(p && p.classList.contains("open"));
}

function tegnPanel() {
  const body = $("grupperBody");
  if (!body) return;
  const valgte = valgteIder();
  let html = "";
  if (!LETT) {
    html += '<label>' + t("Navn på gruppen") +
      '<input type="text" id="grNavn" maxlength="80" placeholder="' + t("f.eks. Søyler akse 3") + '"></label>' +
      '<div class="prop-actions"><button id="grLagre" class="primary"' + (valgte.length ? "" : " disabled") + ">" +
      ikon("lagre") + " " + t("Lagre valgte som gruppe") + (valgte.length ? " (" + valgte.length + ")" : "") + "</button></div>" +
      (valgte.length ? "" :
        '<p style="color:var(--muted);font-size:12px">' + t("Velg elementer først: shift-klikk eller shift-dra i modellen.") + "</p>") +
      // Hvor det lagres, sagt rett ut — forskjellen på «alle ser det» og «bare
      // denne maskinen» er hele poenget med at det ligger i SharePoint.
      '<p style="color:var(--muted);font-size:11px;margin:2px 0 0">' + esc(grLagringsTekst()) + '</p>';
  }
  const liste = synligeGrupper();
  html += '<h4 style="margin:12px 0 4px">' + t("Lagrede grupper") +
    ' <span style="color:var(--muted);font-size:11px">(' + liste.length + ')</span></h4>';
  if (!liste.length) {
    html += tomPanelHtml("fokus", t("Ingen grupper ennå"), LETT
      ? t("Grupper laget på kontoret kommer hit når Byggeplass-knappen trykkes på nytt.")
      : t("Velg elementer med shift + trykk, skriv et navn over og trykk «Lagre»."));
  } else {
    html += liste.map(g =>
      '<div class="qty-row"><div class="n" data-gr-vis="' + esc(g.id) + '" style="cursor:pointer">' +
      ikon("fokus") + " " + esc(g.navn) +
      ' <span style="color:var(--muted);font-size:11px">' + g.ids.length + t(" stk") +
      (g.av ? " · " + esc(g.av) : "") + "</span></div>" +
      '<div class="c">' + (LETT ? "" :
      '<button data-gr-slett="' + esc(g.id) + '" title="' + t("Slett") + '" style="padding:3px 8px">' + ikon("slett") + "</button>") +
      "</div></div>").join("") +
      '<p style="color:var(--muted);font-size:11px;margin-top:6px">' +
      t("Trykk på en gruppe: alt annet skjules og kameraet flyr dit. «Vis alle» henter tilbake resten.") + "</p>";
  }
  // 🎯 Byggeplassen i Enkel (07.12): verktøylinja med «Vis alle» er skjult der,
  // så knappen står i panelet — ellers fantes ingen vei tilbake fra en gruppe.
  if (LETT && hiddenIDs.size) {
    html += '<div class="prop-actions"><button id="grVisAlle">' + ikon("vis") + " " + t("Vis alle") + "</button></div>";
  }
  body.innerHTML = html;
  const inp = $("grNavn"), knapp = $("grLagre");
  // ✍️ 9C (runde 5, 23.11): grått navneforslag ut fra det som er valgt – Tab
  // tar det, og «Lagre» med tomt felt bruker det.
  if (inp && valgte.length) {
    import("./etasje-hjelp.js").then(H => H.beskriv(valgte.slice(0, 2000))).then(b => {
      const f = navnForslag(b.elementer.map(x => ({ typeName: x.typeName, name: x.name, etasje: x.etasjeNavn })));
      if (!f || !inp.isConnected) return;
      inp.dataset.forslag = f;
      inp.placeholder = f + "   (" + t("Tab for å bruke") + ")";
    }).catch(() => {});
    inp.addEventListener("keydown", (ev) => {
      if (ev.key === "Tab" && !inp.value.trim() && inp.dataset.forslag) { ev.preventDefault(); inp.value = inp.dataset.forslag; }
    });
  }
  if (knapp) knapp.onclick = () => {
    const navn = (inp.value || "").trim() || inp.dataset.forslag || "";
    if (!navn) { varsel(t("Gi gruppen et navn først.")); return; }
    const ids = valgteIder();
    if (!ids.length) return;
    leggTil({ id: nyId(), navn: navn.slice(0, 80), ids,
      endret: new Date().toISOString(), av: mittNavn() }, true);
  };
  body.querySelectorAll("[data-gr-vis]").forEach(d =>
    d.onclick = () => {
      const g = synligeGrupper().find(x => x.id === d.dataset.grVis);
      if (g) aktiverGruppe(g);
      if (LETT && erApen()) tegnPanel();   // «Vis alle» dukker opp
    });
  const visAlle = $("grVisAlle");
  if (visAlle) visAlle.onclick = () => { const k = $("btnShowAll"); if (k) k.click(); tegnPanel(); };
  body.querySelectorAll("button[data-gr-slett]").forEach(b =>
    b.onclick = () => fjern(b.dataset.grSlett, true));
}

på("btnGrupper", "click", () => {
  const panel = $("grupperPanel");
  if (panel.classList.contains("open")) { panel.classList.remove("open"); return; }
  if (!S.modelGroup) { varsel(t("Åpne en modell først.")); return; }
  tegnPanel();
  apnePanel("grupperPanel");
});

// Til testene: ingen logikk her.
export const __grupper = { leggTil, fjern };
