// Innlasting av modeller: IFC (full og lav kvalitet) og lett kopi (.glb).
import * as THREE from "three";
import { $, på, S, esc, loadingEl, loadingText, lukkPaneler, nullstillModellState, statusEl, velgEnhetSkala, writePrefs } from "./state.js";
import { t } from "./i18n.js";
import { harWorker, kall, metaFor, tømMeta, tømQto } from "./ifcrpc.js";
import { byggLettKopi, lettNavn } from "./lite.js";
import { hiddenIDs, typeSkjultLett } from "./display.js";
import { clearSelection } from "./elements.js";
import { loadComments, renderCommentList, ryddOmrader } from "./markers.js";
import { miniCanvas, renderMiniMap } from "./minimap.js";
import { oppdaterOutline } from "./outline.js";
import { restoreAppearance } from "./prefs.js";
import { axesGroup, fitToModel, koteGroup, markerGroup, measureGroup, renderer, scene } from "./scene.js";
import { SP, spOpenFile } from "./sharepoint.js";
import { tomTegningsbuffer } from "./tegninger.js";
import { varsel } from "./varsel.js";
import { bekreft } from "./sporsmal.js";

// ---------- IFC ----------
// Selve IFC-motoren (web-ifc + wasm) lever nå i js/ifc-worker.js. Hovedtråden
// laster den ikke i det hele tatt – det sparer 3 MB wasm og all parsing.
// `ifcReady` beholdes som et løst løfte, siden lastekoden ventet på det før.
export const ifcReady = Promise.resolve();

// Åpner en fil fra disk – brukes både av 📂 Åpne-knappen og av dra-og-slipp.
// `handle` er et FileSystemFileHandle når nettleseren gir oss et; det lagres av
// recent.js slik at «▶ Fortsett med …» kan lese filen på nytt senere.
export async function openLocalFile(file, handle) {
  if (!file) return;
  if (!/\.(ifc|glb)$/i.test(file.name)) {
    varsel(t("Dette ser ikke ut som en IFC- eller lett kopi-fil ({0}). Velg en fil som slutter på .ifc eller .glb", file.name));
    return;
  }
  S.fileName = file.name;
  loadingEl.classList.add("open");
  try {
    const isGlb = /\.glb$/i.test(file.name);
    if (!isGlb) {
      loadingText.textContent = t("Starter IFC-motor …");
      await ifcReady;
    }
    loadingText.textContent = t("Leser {0} …", file.name);
    const buffer = new Uint8Array(await file.arrayBuffer());
    await new Promise(r => setTimeout(r, 30));
    S.lastBuffer = buffer;
    setLoadFlag({ name: file.name, light: S.lightMode });
    if (isGlb) await loadGlb(buffer); else await loadModel(buffer);
    afterLoad();
    clearLoadFlag();
    if (S.rememberModel) S.rememberModel({ kind: "local", name: file.name, size: file.size, handle: handle || null });
  } catch (err) {
    console.error(err);
    clearLoadFlag();
    // Filer som bare finnes i skya (OneDrive «frigjør plass») kan ikke leses direkte
    const msg = /permission|not.*readable|NotReadableError|NotFoundError/i.test(err.name + " " + err.message)
      ? t("Klarte ikke å lese fila. Ligger den i OneDrive og er merket «bare på nett»? Høyreklikk fila i Utforsker → «Behold alltid på denne enheten», og prøv igjen.")
      : t("Klarte ikke å lese IFC-filen: ") + err.message;
    if (!(await offerLightRetry(err))) varsel(msg);
  } finally {
    loadingEl.classList.remove("open");
  }
}

document.getElementById("fileInput").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  await openLocalFile(file);
  e.target.value = "";
});

// 📂 Åpne: bruker showOpenFilePicker der den finnes, så vi får et filhåndtak og
// kan tilby «▶ Fortsett med …» neste gang. Ellers den vanlige filvelgeren.
export async function pickFile() {
  if (!window.showOpenFilePicker) { $("fileInput").click(); return; }
  let handle = null;
  try {
    [handle] = await window.showOpenFilePicker({
      id: "storm-ifc",                 // nettleseren husker sist brukte mappe
      multiple: false,
      types: [{ description: t("IFC-modell eller lett kopi"), accept: { "application/octet-stream": [".ifc", ".glb"] } }]
    });
  } catch (err) {
    if (err && err.name === "AbortError") return;   // brukeren avbrøt
    $("fileInput").click();                          // noe uventet – fall tilbake
    return;
  }
  try {
    await openLocalFile(await handle.getFile(), handle);
  } catch (err) {
    varsel(t("Klarte ikke å lese filen: ") + err.message);
  }
}

["btnOpen", "btnOpenSplash"].forEach(id => {
  const b = $(id);
  if (b) b.addEventListener("click", pickFile);
});

// ---------- Dra og slipp ----------
// Slipp en .ifc/.glb rett i vinduet. Nyttig når Windows-dialogen filtrerer bort
// filer, og raskere enn å lete seg fram i mapper.
(function enableDrop() {
  const hint = document.createElement("div");
  hint.id = "dropHint";
  // data-i18n + data-no: oversettDom() oversetter den ved oppstart og språkbytte
  hint.setAttribute("data-i18n", "");
  hint.dataset.no = "Slipp IFC- eller .glb-fila her";
  hint.textContent = t("Slipp IFC- eller .glb-fila her");
  document.body.appendChild(hint);
  let depth = 0;
  const show = (on) => hint.classList.toggle("open", on);
  window.addEventListener("dragenter", (e) => {
    if (!e.dataTransfer || ![...e.dataTransfer.types].includes("Files")) return;
    e.preventDefault(); depth++; show(true);
  });
  window.addEventListener("dragover", (e) => {
    if (!e.dataTransfer || ![...e.dataTransfer.types].includes("Files")) return;
    e.preventDefault(); e.dataTransfer.dropEffect = "copy";
  });
  window.addEventListener("dragleave", () => { depth = Math.max(0, depth - 1); if (!depth) show(false); });
  // ---------------------------------------------------------------------
  // SLIPPET. Tre ting her er rettelser etter at det sto helt stille i drift:
  // rammen kom opp, «+ kopiering» sto på markøren, og når fila ble sluppet
  // skjedde INGENTING — ingen melding, ingen linje i konsollen.
  //
  // 1. preventDefault() KALLES ALLTID, med en gang. Før lå den etter en
  //    sjekk på om det fantes filer i det hele tatt. Var lista tom, gikk
  //    slippet videre til nettleseren, som gjorde sitt eget med fila —
  //    stille. Det så nøyaktig ut som at ingenting skjedde.
  //
  // 2. FILA HENTES PÅ TRE MÅTER. dataTransfer.files er tom oftere enn man
  //    tror: en fil som bare finnes i skya (OneDrive «bare på nett»), eller
  //    som dras fra Outlook, Teams, en zip-mappe eller en nettside, melder
  //    seg som «Files» under draget og leverer ingenting ved slippet.
  //    Da prøver vi items[0].getAsFile() og til slutt filhåndtaket.
  //
  // 3. ALT SOM LESES FRA dataTransfer, LESES SYNKRONT. Objektet tømmes så
  //    snart hendelsen er over, og etter et `await` er items[] tomt. Derfor
  //    startes getAsFileSystemHandle() før vi venter på noe som helst.
  // ---------------------------------------------------------------------
  window.addEventListener("drop", async (e) => {
    const dt = e.dataTransfer;
    if (!dt) return;
    e.preventDefault(); depth = 0; show(false);
    // 🧅 Sluppet i Lag-panelets rute — der blir fila et lag (js/lag.js)
    if (e.lagHåndtert) return;

    const item = dt.items && dt.items[0];
    let file = (dt.files && dt.files[0]) || null;
    if (!file && item && item.kind === "file" && item.getAsFile) {
      try { file = item.getAsFile(); } catch (_) {}
    }
    // Løftet hentes NÅ, mens dataTransfer fortsatt lever
    let handleLøfte = null;
    try {
      if (item && item.getAsFileSystemHandle) handleLøfte = item.getAsFileSystemHandle();
    } catch (_) {}

    let handle = null;
    try {
      const h = handleLøfte ? await handleLøfte : null;
      if (h && h.kind === "file") {
        handle = h;
        if (!file && h.getFile) file = await h.getFile();
      }
    } catch (_) {}

    if (!file) {
      varsel(t("Nettleseren fikk ingen fil ut av det du slapp. Det skjer når fila bare finnes i skya (OneDrive «bare på nett»), eller når den dras fra Outlook, Teams, en zip-mappe eller en nettside. Høyreklikk fila i Utforsker → «Behold alltid på denne enheten» og prøv igjen — eller bruk Velg IFC-fil."));
      return;
    }
    await openLocalFile(file, handle);
  });
})();

export function afterLoad() {
  $("splash").style.display = "none";
  // Toppbarens modell-knapper (gruppene, markeringstelleren, Vis hele modellen)
  // vises først nå. Se css/storm.css — de gjør ingenting uten en modell.
  document.body.classList.add("har-modell");
  $("hint").style.display = "block";
  $("toolbar").classList.add("open");
  loadComments();
  if (S.lastProsjektinfo) S.lastProsjektinfo(); // 🗂 prosjektinfo for denne modellen — FØR verktøyene som leser den
  if (S.lastMateriell) S.lastMateriell(); // 📦 materiell plassert i denne modellen
  if (S.lastGrupper) S.lastGrupper();     // 🎯 objektgrupper lagret for denne modellen
  if (S.lastStopeplan) S.lastStopeplan(); // 🧱 støpeplanen for denne modellen
  if (S.lastFramdrift) S.lastFramdrift(); // 📅 framdriftsplanen for denne modellen
  if (S.lastTerreng) S.lastTerreng();     // ⛰ terrenget denne modellen er plassert i
  if (S.lastRigg) S.lastRigg();           // 🏕 riggen på tomta (tegnes om når terrenget kommer)
  if (S.lastSW) S.lastSW();               // 🧱 genererte veggelementer for denne modellen
  if (S.lastModellDeling) S.lastModellDeling(); // 🤝 SW, tak, blikk og materiell fra SharePoint (delt, 30.11)
  restoreAppearance(); // legger på lagret fargelegging/skjuling/transparent
  oppdaterOutline();   // ▣ kantlinjer, hvis de sto på da forrige modell ble lukket
  if (S.visForsteHjelp) S.visForsteHjelp(); // ❓ gjennomgangen, første gang på byggeplass
  if (S.onModelLoaded) S.onModelLoaded(); // 🔄 sammenligning, hvis et avtrykk er tatt
  if (S.onSharedReady) S.onSharedReady(); // ⛓ delt visning, hvis lenka hadde en
}

function clearModel() {
  // three.js: fjern og frigi geometrien til forrige modell
  if (S.modelGroup) {
    scene.remove(S.modelGroup);
    S.modelGroup.traverse(o => { if (o.geometry) o.geometry.dispose(); });
  }
  markerGroup.clear();
  ryddOmrader();          // ⭕▭ markeringenes områder hører til modellen som lukkes
  if (S.ryddSW) S.ryddSW();   // 🧱 genererte veggelementer likeså
  if (S.ryddModellDeling) S.ryddModellDeling();
  if (S.ryddLag) S.ryddLag(); // 🧅 lagene hører til hovedmodellen som lukkes
  measureGroup.clear();
  koteGroup.clear();
  axesGroup.clear();
  axesGroup.visible = false;

  // be IFC-tråden lukke modellen FØR tilstanden nullstilles
  if (S.modelID !== null) kall("close").catch(() => {});
  tømMeta();
  tømQto();               // 📐 også den pågående jobben, så svaret fra forrige modell ikke lander her

  // all S-tilstand som hører til modellen – samlet på ETT sted (state.js).
  // Nye modell-felter legges i modellStartverdier(), ikke i en liste her.
  nullstillModellState();

  // DOM: paneler, knapper og markører hører også til forrige modell
  lukkPaneler();
  document.getElementById("setMenu").classList.remove("open");
  ["btnAxes", "btnStorey", "btnGhost", "btnClip"].forEach(id =>
    document.getElementById(id).classList.remove("active"));
  document.getElementById("btnShowAll").style.display = "none";
  miniCanvas.style.display = "none";
  renderer.domElement.style.cursor = "";
  renderer.clippingPlanes = [];
  hiddenIDs.clear();
  typeSkjultLett.clear();
  tomTegningsbuffer();      // tegninger hører til forrige modell
  renderCommentList();
  clearSelection();
}

const matCache = new Map();

function getMaterial(c) {
  const key = [c.x.toFixed(3), c.y.toFixed(3), c.z.toFixed(3), c.w.toFixed(3)].join("|");
  if (!matCache.has(key)) {
    matCache.set(key, new THREE.MeshLambertMaterial({
      color: new THREE.Color(c.x, c.y, c.z),
      transparent: c.w < 1,
      opacity: c.w,
      side: THREE.DoubleSide
    }));
  }
  return matCache.get(key);
}

// Åpner modellen i IFC-tråden og bygger geometrien fra porsjonene den sender.
// Hovedtråden gjør bare mesh-bygging, som er raskt – derfor blir fanen brukbar
// mens en stor modell åpnes, og prosenten er en faktisk måling.
export async function loadModel(buffer) {
  clearModel();
  S.lightLoaded = S.lightMode;
  renderer.setPixelRatio(S.lightLoaded ? 1 : Math.min(window.devicePixelRatio, 2));
  S.modelGroup = new THREE.Group();

  const t0 = performance.now();
  visFramdrift(t("Åpner IFC-filen …"), 0, 0);

  // Bufferen OVERFØRES til tråden – ingen kopi. Tråden beholder den, så vi kan
  // få den tilbake ved behov (🪶-omlasting). Før holdt vi filen i to utgaver
  // samtidig, som på en 200 MB-modell var nettopp det som tok knekken på fanen.
  const ab = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
  S.lastBuffer = null;
  S.bufferITråd = true;
  // Stort prosjekt (byggeplass.js) kan overstyre lettverdiene for én omlasting;
  // testnøklene i localStorage gjelder ellers, og standarden til slutt.
  const lettMinst = (S.lettOverstyr && S.lettOverstyr.minst) ||
    Number(localStorage.getItem("storm-ifc-test-minst")) || 0.15;
  const lettSirkel = (S.lettOverstyr && S.lettOverstyr.sirkel) ||
    Number(localStorage.getItem("storm-ifc-test-sirkel")) || 6;
  const info = await kall("open", {
    buffer: ab,
    light: S.lightLoaded,
    minst: lettMinst,
    sirkel: lettSirkel
  }, null, [ab]);
  // så Byggeplass-knappen kan se om modellen ALT står med riktige verdier
  S.lettParametreBrukt = { minst: lettMinst, sirkel: lettSirkel, light: S.lightLoaded };
  const tApnet = performance.now();
  S.modelID = 1;   // «en modell er åpen» – all lesing går nå gjennom IFC-tråden

  if (info.coordMatrix) {
    S.coordMatrix = new THREE.Matrix4().fromArray(info.coordMatrix);
    S.koteMatrixInv = S.coordMatrix.clone().invert();
  } else { S.koteMatrixInv = null; S.coordMatrix = null; }

  const res = S.lightLoaded ? await byggLett(info) : await byggFull(info);
  const tGeo = performance.now();
  // 🧭 Den RIKTIGE flyttingen til origo kommer først etter geometrien (se
  // cmdOpen i ifc-worker.js). Før 28.10 ble enhetsmatrisen fra «open» brukt,
  // og da viste Kote høyder målt fra modellens første element — ikke de ekte
  // kotene — og et Lag fra samme Revit-prosjekt havnet noen meter feil.
  if (Array.isArray(res.coordMatrix) && res.coordMatrix.length === 16) {
    S.coordMatrix = new THREE.Matrix4().fromArray(res.coordMatrix);
    S.koteMatrixInv = S.coordMatrix.clone().invert();
  }

  // Etterarbeidet (samlet boks over alle mesh, innramming, minikart) tar flere
  // sekunder på en modell med tusenvis av elementer. Uten denne linja sto
  // prosenten stille på 98 % og det så ut som om den hang.
  loadingText.textContent = t("Fullfører …");
  await pust();

  scene.add(S.modelGroup);
  statusEl.textContent = res.shown + t(" elementer") +
    (S.lightLoaded ? t(" · lav kvalitet") + (res.skipped ? " (" + res.skipped + t(" små utelatt)") : "") : "");
  S.modelBox = new THREE.Box3().setFromObject(S.modelGroup);
  S.modelSize = S.modelBox.getSize(new THREE.Vector3()).length() || 10;
  // Enheten avgjøres HER, ett sted, rett etter at størrelsen er kjent. Før lå
  // den samme gjetningen skrevet ut i elements.js (to steder) og axes.js, mens
  // måling, kote og snitt ikke skalerte i det hele tatt – så samme modell ga
  // to forskjellige svar avhengig av hvilket panel du så i.
  S.enhetSkala = velgEnhetSkala(S.modelSize);

  // Elementdata (navn/type/GlobalId) og aksekilder hentes IKKE her. De leses
  // første gang noe trenger dem – ellers betaler hver åpning for arbeid du
  // kanskje ikke skal bruke. Se sikreMeta() i ifcrpc.js og sikreAxisRaw() i axes.js.

  fitToModel();
  renderMiniMap();
  // Tidsbruk per fase, så vi kan se HVOR tiden går på store modeller i stedet
  // for å gjette. Les den i konsollen (F12) etter at en modell er åpnet.
  const ms = (a, b) => Math.round(b - a) + " ms";
  console.log("Modell åpnet i " + Math.round(performance.now() - t0) + " ms" +
    (harWorker() ? " (egen tråd)" : " (hovedtråden – " + (S.workerFeil || "ingen tråd") + ")") +
    "\n  1. web-ifc åpner filen:      " + ms(t0, tApnet) +
    "\n  2. geometri + mesh-bygging:  " + ms(tApnet, tGeo) +
    "\n  3. boks, innramming, kart:   " + ms(tGeo, performance.now()) +
    "\n  elementer: " + res.shown + (res.skipped ? ", utelatt: " + res.skipped : ""));
}

// Bufferen ligger i IFC-tråden etter lasting. Denne henter den tilbake når
// noe trenger den (omlasting i annen kvalitet).
export async function hentBuffer() {
  if (S.lastBuffer) return S.lastBuffer;
  if (!S.bufferITråd) return null;
  try {
    const svar = await kall("buffer");
    return svar && svar.buffer ? new Uint8Array(svar.buffer) : null;
  } catch(_) { return null; }
}

// «Leser … 42 %» eller «… 1 240 av 3 100 elementer»
function visFramdrift(tekst, gjort, av) {
  if (!av) { loadingText.textContent = tekst; return; }
  const pst = Math.min(99, Math.round(gjort / av * 100));
  loadingText.textContent = tekst + " " + pst + " %";
}

// Alle element-id-er i modellen (også i sammenslått geometri)
export function alleElementIder() {
  const ids = new Set();
  if (!S.modelGroup) return ids;
  S.modelGroup.children.forEach(m => {
    if (m.userData.merged) (m.userData.ranges || []).forEach(r => ids.add(r.id));
    else if (m.userData.expressID !== undefined) ids.add(m.userData.expressID);
  });
  return ids;
}

// Lar nettleseren tegne mellom porsjonene
const pust = () => new Promise(r => setTimeout(r, 0));

// Full kvalitet: ett objekt per element
// Porsjonene bygges med en gang de kommer inn, ikke samlet til slutt – ellers
// ville vi holdt hele modellen i to utgaver i minnet samtidig.
async function byggFull(info) {
  let count = 0;
  const svar = await kall("geometryFull", info, (m) => {
    if (m.type === "progress") { visFramdrift(t("Leser geometrien …"), m.done, m.total); return; }
    if (m.type !== "geo") return;
    for (const e of m.batch) {
      for (const p of e.parts) {
        const mesh = new THREE.Mesh(bufferGeo(p), getMaterial(p.color));
        mesh.applyMatrix4(new THREE.Matrix4().fromArray(p.matrix));
        mesh.userData.expressID = e.id;
        mesh.userData.origMat = mesh.material;
        S.modelGroup.add(mesh);
      }
      count++;
    }
    visFramdrift(t("Leser geometrien …"), m.done, m.total);
  });
  return { shown: svar.shown || count, skipped: svar.skipped || 0, coordMatrix: svar.coordMatrix };
}

// 🪶 Lav kvalitet: tråden har alt slått sammen per farge
async function byggLett(info) {
  const svar = await kall("geometryLight", info, (m) => {
    if (m.type === "progress") { visFramdrift(t("Forenkler geometri …"), m.done, m.total); return; }
    if (m.type !== "bucket") return;
    const bg = new THREE.BufferGeometry();
    bg.setAttribute("position", new THREE.BufferAttribute(m.pos, 3));
    bg.setAttribute("normal", new THREE.BufferAttribute(m.norm, 3));
    bg.setIndex(new THREE.BufferAttribute(m.idx, 1));
    const mesh = new THREE.Mesh(bg, getMaterial(m.color));
    mesh.userData.merged = true;
    mesh.userData.ranges = m.ranges;
    mesh.userData.origMat = mesh.material;
    S.modelGroup.add(mesh);
    visFramdrift(t("Setter sammen geometrien …"), m.nr + 1, m.av);
  });
  return svar;
}

function bufferGeo(p) {
  const bg = new THREE.BufferGeometry();
  bg.setAttribute("position", new THREE.BufferAttribute(p.pos, 3));
  bg.setAttribute("normal", new THREE.BufferAttribute(p.norm, 3));
  bg.setIndex(new THREE.BufferAttribute(p.idx, 1));
  return bg;
}

// Geometrien bygges av byggFull()/byggLett() lenger opp, fra porsjonene
// IFC-tråden sender. Den gamle koden som leste web-ifc her er borte.

// Bounding box per element i sammenslått geometri (🪶 lav kvalitet og 💾 lett
// kopi). Bruker `ranges`, så den trenger ingen IFC-data.
const _lv = new THREE.Vector3();

export function lightElementBoxes(idSet, out) {
  const boxes = out || new Map();
  if (!S.modelGroup) return boxes;
  S.modelGroup.children.forEach(m => {
    if (!m.userData.merged) return;
    const p = m.geometry.getAttribute("position").array;
    // origIndex finnes når noe er skjult (synkMergedSkjuling) — boksene skal
    // ALLTID regnes fra hele elementet, ikke fra den kollapsede indeksen
    const ix = m.userData.origIndex || m.geometry.getIndex().array;
    for (const r of (m.userData.ranges || [])) {
      if (idSet && !idSet.has(r.id)) continue;
      let b = boxes.get(r.id);
      if (!b) { b = new THREE.Box3(); boxes.set(r.id, b); }
      for (let i = r.start; i < r.start + r.count; i++) {
        const vi = ix[i] * 3;
        _lv.set(p[vi], p[vi + 1], p[vi + 2]);
        b.expandByPoint(_lv);
      }
    }
  });
  return boxes;
}

// ---------- 💾 Lett kopi (.glb) ----------

export async function loadGlb(buffer) {
  const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
  const ab = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength);
  const gltf = await new Promise((res, rej) => new GLTFLoader().parse(ab, "", res, rej));
  clearModel();
  S.lightLoaded = true;
  S.glbActive = true;
  renderer.setPixelRatio(1);
  S.modelGroup = new THREE.Group();
  let lite = null;
  gltf.scene.updateMatrixWorld(true);
  const meshes = [];
  gltf.scene.traverse(o => {
    if (o.userData && o.userData.stormLite) lite = o.userData.stormLite;
    if (o.isMesh) meshes.push(o);
  });
  const idSet = new Set();
  meshes.forEach(m => {
    m.geometry.applyMatrix4(m.matrixWorld);
    m.position.set(0, 0, 0); m.quaternion.identity(); m.scale.set(1, 1, 1);
    m.updateMatrix();
    if (!m.geometry.getAttribute("normal")) m.geometry.computeVertexNormals();
    if (m.material) m.material.side = THREE.DoubleSide;
    m.userData.merged = true;
    m.userData.origMat = m.material;
    (m.userData.ranges || []).forEach(r => idSet.add(r.id));
    S.modelGroup.add(m);
  });
  if (lite) {
    S.koteMatrixInv = lite.kote ? new THREE.Matrix4().fromArray(lite.kote) : null;
    S.glbColumns = new Set(lite.columns || []);
    S.glbStoreys = lite.storeys || null;
    S.glbProps = new Map(Object.entries(lite.props || {}).map(([k, v]) => [Number(k), v]));
  } else {
    S.glbColumns = new Set();
    S.glbStoreys = null;
    S.glbProps = new Map();
  }
  scene.add(S.modelGroup);
  statusEl.textContent = idSet.size + t(" elementer · lett kopi");
  S.modelBox = new THREE.Box3().setFromObject(S.modelGroup);
  S.modelSize = S.modelBox.getSize(new THREE.Vector3()).length() || 10;
  // Enheten avgjøres HER, ett sted, rett etter at størrelsen er kjent. Før lå
  // den samme gjetningen skrevet ut i elements.js (to steder) og axes.js, mens
  // måling, kote og snitt ikke skalerte i det hele tatt – så samme modell ga
  // to forskjellige svar avhengig av hvilket panel du så i.
  S.enhetSkala = velgEnhetSkala(S.modelSize);
  fitToModel();
  renderMiniMap();
}

på("btnSaveLite", "click", async () => {
  if (!S.modelGroup) return;
  if (S.glbActive) { varsel(t("Denne modellen er allerede en lett kopi.")); return; }
  loadingEl.classList.add("open");
  try {
    // Kopien bygges fra geometrien som alt ligger i scenen – modellen lastes
    // IKKE om igjen i lav kvalitet, slik den måtte før.
    const { bytes, ids, utelatt } = await byggLettKopi((t) => { loadingText.textContent = t; });
    const blob = new Blob([bytes], { type: "model/gltf-binary" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = lettNavn(S.fileName);
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
    statusEl.textContent = ids.size + t(" elementer i lett kopi") +
      (utelatt ? " (" + utelatt + t(" små/festemidler utelatt)") : "");
  } catch (err) {
    console.error(err);
    varsel(t("Klarte ikke å lage lett kopi: ") + err.message);
  } finally {
    loadingEl.classList.remove("open");
  }
});

// ---------- 🪶 Lav kvalitet: bryter, krasjflagg og retry ----------

export function setLoadFlag(info) {
  S.lastLoadInfo = info;
  try { localStorage.setItem("storm-ifc-loadflag", JSON.stringify(info)); } catch(_){}
}

export function clearLoadFlag() {
  try { localStorage.removeItem("storm-ifc-loadflag"); } catch(_){}
}

function setLight(on) {
  S.lightMode = on;
  writePrefs();
  if (S.syncPrefs) S.syncPrefs();
  $("btnLight").classList.toggle("active", on);
}

setLight(S.lightMode);

på("btnLight", "click", async () => {
  setLight(!S.lightMode);
  if (S.modelGroup && (S.lastBuffer || S.bufferITråd) && S.lightMode !== S.lightLoaded &&
      await bekreft(t("Laste modellen på nytt i {0} kvalitet?", S.lightMode ? t("lav") : t("full")))) {
    loadingEl.classList.add("open");
    loadingText.textContent = t("Laster på nytt …");
    await new Promise(r => setTimeout(r, 30));
    try {
      setLoadFlag(Object.assign({}, S.lastLoadInfo || { name: S.fileName }, { light: S.lightMode }));
      const buf = await hentBuffer();
      if (!buf) throw new Error(t("Fant ikke modellfilen igjen – åpne den på nytt"));
      await loadModel(buf);
      afterLoad();   // leser markeringer, materiell og grupper tilbake (samme glipp som i stort prosjekt)
      clearLoadFlag();
    } catch (err) {
      clearLoadFlag();
      varsel(t("Klarte ikke å laste på nytt: ") + err.message);
    } finally {
      loadingEl.classList.remove("open");
    }
  }
});

// Tilbud om nytt forsøk i lav kvalitet når lasting feiler
export async function offerLightRetry(err) {
  if (S.lightMode || !(S.lastBuffer || S.bufferITråd)) return false;
  if (!await bekreft(t("Klarte ikke å laste modellen ({0}).\n\nPrøve på nytt i lav kvalitet?", (err && err.message) || err))) return false;
  setLight(true);
  loadingEl.classList.add("open");
  loadingText.textContent = t("Prøver i lav kvalitet …");
  await new Promise(r => setTimeout(r, 30));
  try {
    setLoadFlag(Object.assign({}, S.lastLoadInfo || { name: S.fileName }, { light: true }));
    const buf = await hentBuffer();
    if (!buf) throw new Error(t("Fant ikke modellfilen igjen"));
    await loadModel(buf);
    afterLoad();
    clearLoadFlag();
  } catch (e2) {
    clearLoadFlag();
    varsel(t("Gikk ikke i lav kvalitet heller: ") + e2.message);
  } finally {
    loadingEl.classList.remove("open");
  }
  return true;
}

// Krasjet nettleseren under forrige lasting? (flagget ble aldri ryddet bort)
(function crashCheck() {
  let info = null;
  try { info = JSON.parse(localStorage.getItem("storm-ifc-loadflag")); } catch(_){}
  if (!info) return;
  clearLoadFlag();
  const b = $("crashBanner");
  b.style.display = "block";
  b.innerHTML = t("Forrige forsøk på å åpne <b>{0}</b> ser ut til å ha krasjet nettleseren.", esc(String(info.name || "modellen"))) +
    (info.light
      ? t(" Den var allerede i lav kvalitet – modellen er trolig for stor for denne enheten.")
      : "<br><button id='crashRetry' class='primary' style='margin-top:10px'>" + t("Prøv igjen i lav kvalitet") + "</button>");
  const btn = $("crashRetry");
  if (btn) btn.onclick = () => {
    setLight(true);
    b.style.display = "none";
    if (info.libId) spOpenFile({ id: info.libId, name: info.name, size: info.size });
    else varsel(t("Velg «{0}» på nytt – den åpnes nå i lav kvalitet.", info.name || "filen"));
  };
})();
