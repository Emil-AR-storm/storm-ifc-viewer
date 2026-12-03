// ☑ SJEKKLISTE-MARKERINGER PÅ BYGGEPLASSEN (BYGGEPLAN 02.12.2026, del 2 – valg A+C)
//
// Bare med ANSATTKODEN (rolle «ansatt»). Montørkoden ser ingenting av dette, og
// Workeren gir 403 uansett (krevAnsatt).
//
// Lett på telefonen (Emils krav):
//   · Ved åpning av modellen: ETT lite kall, GET /bp/sjekklister → den korte lista
//     (id, posisjon, tittel, status). Ingen punkter, svar eller bilder.
//   · Panelet (js/bp-sjekkliste-panel.js) lastes først når noen trykker på en
//     markering eller i lista – oppstarten av bygg.html blir ikke tyngre.
//   · Ingen kall i bakgrunnen. Lista hentes på nytt bare når den åpnes, og når
//     et panel lukkes.
//
// C: knappen «☑ Sjekklister» i toppen → liste med statusfarge, trykk = åpne (A),
//    📍 = fly til markeringen i modellen.
// A: trykk på en sjekkliste-markering i modellen → arket glir opp over modellen.
import * as THREE from "three";
import { ikon } from "./state.js";   // egne ikoner i stedet for emoji (02.12)
import { $, S, esc } from "./state.js";
import { t } from "./i18n.js";
import { scene, camera, flyTil as flyTilScene } from "./scene.js";

// grå = ikke påbegynt, gul = pågående, grønn = fullført, rød = avvik
export const FARGER = { ikke: "#8a94a3", pagaar: "#e0a400", ferdig: "#2e9b4f", avvik: "#d23b3b" };
export function fargeFor(m) {
  if (!m) return FARGER.ikke;
  if (m.status === "Fullført" || m.status === "Lukket") return FARGER.ferdig;
  if (m.avvik > 0) return FARGER.avvik;
  if (m.status === "Pågående") return FARGER.pagaar;
  return FARGER.ikke;
}
export function statusTekst(m) {
  if (!m) return "";
  if (m.status === "Fullført" || m.status === "Lukket") return t("fullført");
  if (m.avvik > 0) return t("avvik") + " (" + m.avvik + ")";
  if (m.status === "Pågående") return t("pågår");
  return t("ikke påbegynt");
}

const gruppe = new THREE.Group();
gruppe.name = "bp-sjekklister";
// Enkel skjuler alt i scenen som ikke står på lista si (bp-modus.js). Uten dette merket
// ble nålene skjult hvert bilde i Enkel – og blinket når bryteren slo dem på igjen.
gruppe.userData.enkelBehold = true;
let feil = "";   // v28.1: hvorfor lista ikke kom (vises i lista i stedet for å tie)
let liste = [], prosjekt = "", aktiv = false, kontor = null;   // kontor: { apne(m) } (js/sjekkliste-kontor.js)
const teksturer = new Map();

function tekstur(farge, ferdig) {
  const k = farge + (ferdig ? "f" : "a");
  if (teksturer.has(k)) return teksturer.get(k);
  const c = document.createElement("canvas"); c.width = c.height = 128;   // dobbel oppløsning: skarpere, mindre flimmer
  const x = c.getContext("2d"); x.scale(2, 2);
  x.fillStyle = "#fff"; x.beginPath(); x.arc(32, 32, 30, 0, Math.PI * 2); x.fill();
  x.fillStyle = farge; x.beginPath(); x.arc(32, 32, 26, 0, Math.PI * 2); x.fill();
  // Eget symbol (ikke emoji): en avkrysningsrute, eller bare haken når lista er fullført
  x.strokeStyle = "#fff"; x.lineWidth = 4; x.lineCap = "round"; x.lineJoin = "round";
  if (!ferdig) { x.beginPath(); x.roundRect ? x.roundRect(19, 19, 26, 26, 5) : x.rect(19, 19, 26, 26); x.stroke(); }
  x.beginPath(); x.moveTo(24, 33); x.lineTo(30, 39); x.lineTo(41, 26); x.stroke();
  const tx = new THREE.CanvasTexture(c);
  teksturer.set(k, tx);
  return tx;
}
// Størrelsen (Emil 03.12): ~30 px på skjermen når du er nær, men aldri større enn
// MAKS_M meter i modellen – som navnelappene på materiell (LAPP_MAKS_M i scene.js).
// Zoomer du langt ut, krymper nålene sammen med bygget i stedet for å dekke det,
// men aldri under MIN_PX, så de alltid kan sees og trykkes på.
const PX = 30, MIN_PX = 10, MAKS_M = 1.2;
const hoydePx = () => { const el = document.getElementById("viewer"); return Math.max(1, (el && el.clientHeight) || innerHeight); };
export function nalStorrelse(avstand, fovGrader, hoyde, enhetSkala) {
  const perPx = 2 * Math.max(1e-9, avstand) * Math.tan((fovGrader * Math.PI / 180) / 2) / Math.max(1, hoyde);   // modellenheter per piksel
  const maks = MAKS_M / (enhetSkala || 1);
  return Math.max(MIN_PX * perPx, Math.min(PX * perPx, maks));
}
function skaler(sprite, cam) {
  const s = nalStorrelse(cam.position.distanceTo(sprite.position), cam.fov, hoydePx(), S.enhetSkala);
  sprite.scale.set(s, s, 1);
  // Blinking (Emil 02.12): størrelsen må gjelde i SAMME bilde – ellers tegnes nåla
  // med forrige bildes størrelse og hopper når man zoomer fort
  sprite.updateMatrixWorld(true);
}
function tegn() {
  for (const c of [...gruppe.children]) { gruppe.remove(c); if (c.material) c.material.dispose(); }
  for (const m of liste) {
    const ferdig = m.status === "Fullført" || m.status === "Lukket";
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tekstur(fargeFor(m), ferdig), depthTest: false, depthWrite: false }));
    sp.position.set(m.x, m.y, m.z);
    sp.renderOrder = 999;
    sp.userData.sid = m.sid;
    sp.onBeforeRender = (r, sc, cam) => skaler(sp, cam);
    sp.frustumCulled = false;   // ellers kan den bli «skåret bort» et bilde med gammel størrelse → blink
    gruppe.add(sp);
  }
  if (!gruppe.parent) scene.add(gruppe);
  // ⭕▭ områdene (sirkel/firkant) får samme farge som nåla
  S.sjekklisteFarger = Object.fromEntries(liste.map(m => [m.sid, fargeFor(m)]));
  if (!kontor) tegnOmrader();
  oppdaterKnapp();
}

// Byggeplassen: sjekkliste-markeringene står ikke i S.comments – områdene tegnes fra lista
let omrIder = [];
function tegnOmrader() {
  import("./markers.js").then(M => {
    for (const id of omrIder) M.fjernOmradeFor(id);
    omrIder = [];
    for (const m of liste) if (m.omrade) { const id = "sj:" + m.id; omrIder.push(id); M.tegnOmradeFor({ id, type: "sjekkliste", sjekklisteId: m.sid, omrade: m.omrade }); }
  }).catch(() => {});
}

// Treff innenfor 24 px på skjermen (brukes før vanlige markeringer i lett-main.js)
export function velgVed(x, y) {
  if (!aktiv || !gruppe.visible || !liste.length) return null;
  const r = $("viewer") ? $("viewer").getBoundingClientRect() : { left: 0, top: 0, width: innerWidth, height: innerHeight };
  let best = null, bestD = 24 * 24;
  const v = new THREE.Vector3();
  for (const m of liste) {
    v.set(m.x, m.y, m.z).project(camera);
    if (v.z > 1) continue;
    const sx = r.left + (v.x + 1) / 2 * r.width, sy = r.top + (1 - v.y) / 2 * r.height;
    const d = (sx - x) ** 2 + (sy - y) ** 2;
    if (d < bestD) { bestD = d; best = m; }
  }
  return best;
}

// ---------- C: knappen og lista ----------
function oppdaterKnapp() {
  let b = $("bpSjKnapp");
  if (!aktiv || kontor) { if (b) b.remove(); return; }
  if (!b) {
    const topp = $("topbar");
    if (!topp) return;
    b = document.createElement("button");
    b.id = "bpSjKnapp"; b.type = "button"; b.className = "bp-sj-knapp";
    b.addEventListener("click", visListe);
    topp.appendChild(b);
  }
  const apne = liste.filter(m => m.status !== "Fullført" && m.status !== "Lukket").length;
  b.innerHTML = ikon("sjekkliste") + " <span>" + esc(t("Sjekklister")) + "</span>" + (apne ? ' <b class="bp-sj-tall">' + apne + "</b>" : "") + (feil ? " " + ikon("advarsel") : "");
  b.title = t("Sjekklister i modellen");
}
export async function visListe() {
  lukkListe();
  try { (await import("./bp-sjekkliste-panel.js")).stil(); } catch (_) {}
  const bak = document.createElement("div");
  bak.id = "bpSjListe"; bak.className = "bp-sj-bak";
  bak.innerHTML = '<div class="bp-sj-ark" role="dialog" aria-modal="true"><div class="bp-sj-hode"><h3>' + ikon("sjekkliste") + ' ' + esc(t("Sjekklister i modellen")) +
    '</h3><button type="button" class="bp-sj-x" aria-label="' + esc(t("Lukk")) + '">✕</button></div>' +
    '<p class="bp-sj-hjelp">' + esc(t("Trykk for å fylle ut · nålen til høyre viser den i modellen")) + '</p><div class="bp-sj-rader"><p class="bp-sj-hjelp">' + esc(t("Henter …")) + "</p></div>" +
    '<p class="bp-sj-hjelp">' + esc(t("Grå = ikke påbegynt · gul = pågår · grønn = fullført · rød = avvik")) + "</p></div>";
  document.body.appendChild(bak);
  bak.addEventListener("click", (e) => { if (e.target === bak || e.target.closest(".bp-sj-x")) lukkListe(); });
  await hent();
  const rader = bak.querySelector(".bp-sj-rader");
  if (!rader) return;
  if (!liste.length) { rader.innerHTML = feil ? '<p class="bp-sj-feil">' + ikon("advarsel") + ' ' + esc(t("Fikk ikke hentet sjekklistene:")) + " " + esc(feil) + "</p>" : '<p class="bp-sj-hjelp">' + esc(t("Ingen sjekklister er satt ut i modellen ennå.")) + "</p>"; return; }
  rader.innerHTML = liste.map(m => '<div class="bp-sj-rad" data-sid="' + esc(m.sid) + '"><span class="bp-sj-prikk" style="background:' + fargeFor(m) + '"></span>' +
    '<button type="button" class="bp-sj-apne"><b>' + esc(m.tittel || m.sid) + '</b><span>' + esc(statusTekst(m)) + "</span></button>" +
    '<button type="button" class="bp-sj-vis" aria-label="' + esc(t("Vis i modellen")) + '">' + ikon("markering") + '</button></div>').join("");
  rader.querySelectorAll(".bp-sj-rad").forEach(el => {
    const m = liste.find(x => x.sid === el.dataset.sid);
    el.querySelector(".bp-sj-apne").addEventListener("click", () => { lukkListe(); apne(m); });
    el.querySelector(".bp-sj-vis").addEventListener("click", () => { lukkListe(); flyTil(m); });
  });
}
export function lukkListe() { const el = $("bpSjListe"); if (el) el.remove(); }
function flyTil(m) {
  try { flyTilScene(new THREE.Vector3(m.x, m.y, m.z)); } catch (_) {}
}

// ---------- A: panelet (lastes ved behov) ----------
export async function apne(m) {
  if (!m) return;
  if (kontor) return kontor.apne(m);
  const P = await import("./bp-sjekkliste-panel.js");
  P.apne({ prosjekt, markering: m, vedLukk: () => hent().then(tegn) });
}

// ---------- start ----------
async function hent() {
  try {
    const r = await fetch("/bp/sjekklister?prosjekt=" + encodeURIComponent(prosjekt), { credentials: "same-origin", cache: "no-store" });
    if (r.status === 403) { aktiv = false; liste = []; return; }
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { feil = j.feil || ("HTTP " + r.status); return; }
    feil = "";
    liste = Array.isArray(j.markeringer) ? j.markeringer : [];
  } catch (_) { /* uten nett: lista vi hadde, står */ }
}
// Kalles fra lett-main.js når modellen er åpnet
export async function start(nr) {
  prosjekt = String(nr || "");
  if (!/^\d{5}$/.test(prosjekt)) return;
  aktiv = true;
  // Bilder fra fotomodus som ikke ble sendt sist (uten nett): send dem nå. Køfila
  // lastes bare når det faktisk ligger noe i køen.
  try { if (Number(localStorage.getItem("bp_bildeko_n") || 0) > 0) import("./bp-bildeko.js").then(Q => Q.toem()).catch(() => {}); } catch (_) {}
  await hent();
  if (!aktiv) { oppdaterKnapp(); return; }
  tegn();
  oppdaterKnapp();   // også når lista er tom eller feilet: knappen viser at funksjonen er der
  // Følger av/på for markeringer i Enkel (bp-modus.js). Bare en sjekk av et flagg, ingen nettverk.
  // Enkel (Emil 02.12): nålene kommer når «Markeringer» skrus på, og telles med i tallet
  S.sjekklisteAntall = () => liste.length;
  import("./bp-modus.js").then(B => {
    const sett = () => { gruppe.visible = B.markeringerSynlige(); };
    const gml = S.settMarkeringerSynlig;
    S.settMarkeringerSynlig = (pa) => { if (gml) gml(pa); gruppe.visible = !!pa; };
    sett(); setInterval(sett, 700);
    if (B.oppdater) B.oppdater();
  }).catch(() => {});
  S.sjekklisteVed = velgVed;
  S.sjekklisteApne = apne;
}

// ---------- kontoret (Storm IFC) ----------
// Samme nåler, men lista kommer fra markeringene (S.comments) og statusen fra
// SharePoint (js/sjekkliste-kontor.js). Følger av/på for markeringene.
export function settListe(nyListe, o) {
  kontor = o || kontor || {};
  aktiv = true;
  liste = Array.isArray(nyListe) ? nyListe : [];
  tegn();
  S.sjekklisteVed = velgVed;
  S.sjekklisteApne = apne;
  if (!kontor._synlig) {
    kontor._synlig = true;
    import("./scene.js").then(Sc => setInterval(() => { gruppe.visible = Sc.markerGroup ? Sc.markerGroup.visible !== false : true; }, 700)).catch(() => {});
  }
}
export const listeNa = () => liste.slice();
