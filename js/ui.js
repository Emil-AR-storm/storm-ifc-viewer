// ⚙ Innstillingsmeny og hurtigtaster.
import { $, DEFAULT_APPEAR, DEFAULT_KEYS, DEFAULT_SETTINGS, på, S, esc, gjettEnhetSkala, ikon, lukkPaneler, panelListe, velgEnhetSkala, writePrefs } from "./state.js";
import { SPRAK, setLang, t } from "./i18n.js";
import { LETT, montorNavn, settMontorNavn } from "./lett.js";
import { OPPSETT_FELT, OPPSETT_FIL, OPPSETT_STATUS } from "./oppsett.js";
import { angre, gjenopprett } from "./angre.js";
import { ANSATTE, FRISTER } from "./config.js";
import { FAG, STANDARD_DAGER, vaskStandarder } from "./utfylling-regn.js";
import { vaskGrenser } from "./frist.js";
import { renderCommentList, tegnAlleMarkeringerPaNytt } from "./markers.js";
import { applyAxisFont } from "./axes.js";
import { showClipBar, stopFacePick } from "./clip.js";
import { DEFAULT_BG, renderColorPanel, resetColors } from "./display.js";
import { refreshNumbers } from "./elements.js";
import { oppdaterLengdeEtiketter } from "./measure.js";
import { erApen as hjelpApen, lukkHjelp } from "./hjelp.js";
import { applyMiniSize, setMini } from "./minimap.js";
import { TYKK_MAKS, TYKK_MIN, oppdaterOutline, settTykkelse, vaskTykkelse } from "./outline.js";
import { applyCubePos, setCube, setCubePos } from "./viewcube.js";
import { setMode } from "./modes.js";
import { saveAppear, saveBg, saveSettings } from "./prefs.js";
import { scene } from "./scene.js";

// ---------- ⚙ Innstillingsmeny + hurtigtaster ----------
// Åpnes med høyreklikk i modellen eller ⚙-knappen i verktøylinja.
const ACTIONS = {
  marker:   { label: "Markering",  run: () => $("btnMarker").click() },
  measure:  { label: "Mål",        run: () => $("btnMeasure").click() },
  kote:     { label: "Kote",       run: () => $("btnKote").click() },
  axes:     { label: "Akser",      run: () => $("btnAxes").click() },
  clip:     { label: "Snitt",      run: () => $("btnClip").click() },
  storey:   { label: "Etasjer",    run: () => $("btnStorey").click() },
  search:   { label: "Søk",        run: () => $("btnSearch").click() },
  ghost:    { label: "Gjennomsiktig",run: () => $("btnGhost").click() },
  qty:      { label: "Mengder",    run: () => $("btnQty").click() },
  fit:      { label: "Vis alt",    run: () => $("btnFit").click() },
  // De tre nederste finnes ikke på begge sidene: bygg.html har ingen
  // SW-knapp, og index.html og bygg.html deler denne fila. Derfor ?. – en
  // tast som ikke har noe å trykke på skal gjøre ingenting, ikke kaste.
  sw:       { label: "SW-generator", run: () => $("btnSW")?.click() },
  materiell:{ label: "Materiell",  run: () => $("btnMateriell")?.click() },
  grupper:  { label: "Grupper",    run: () => $("btnGrupper")?.click() },
  // 🧱 Støpeplanen: B åpner/lukker panelet, N lager en ny etappe (og åpner
  // panelet først om det er lukket, så etappen synes med en gang). På
  // byggeplass-siden er knappen skjult når prosjektet ikke har støpeplan —
  // da gjør tasten ingenting, i stedet for å åpne et tomt panel.
  stope:    { label: "Støpeplan",  run: () => { const b = $("btnStopeplan"); if (b && !(LETT && b.style.display === "none")) b.click(); } },
  nyEtappe: { label: "Ny etappe",  run: () => { if (!LETT && S.stopeNyEtappe) S.stopeNyEtappe(); } },
  settings: { label: "Innstillinger", run: () => openSettings() }
};

function openSettings(x, y) {
  const menu = $("setMenu");
  renderSettings();
  menu.classList.add("open");
  const w = menu.offsetWidth || 320, h = menu.offsetHeight || 420;
  const left = (x == null) ? Math.max(8, innerWidth - w - 14) : Math.min(Math.max(8, x), innerWidth - w - 8);
  const top  = (y == null) ? 100 : Math.min(Math.max(56, y), Math.max(56, innerHeight - h - 8));
  menu.style.left = left + "px";
  menu.style.top = top + "px";
}

function closeSettings() {
  $("setMenu").classList.remove("open");
  S.keyWaitFor = null;
}

// ▣ Klarte ikke kantlinjene å laste motoren sin, skal det stå i menyen – ikke
// bare i konsollen. Kroken settes her fordi outline.js ikke kjenner menyen.
S.onOutlineFeil = () => { if ($("setMenu").classList.contains("open")) renderSettings(); };

på("btnSettings", "click", () => {
  const menu = $("setMenu");
  if (menu.classList.contains("open")) closeSettings(); else openSettings();
});

// klikk utenfor lukker menyen
document.addEventListener("pointerdown", (e) => {
  const menu = $("setMenu");
  if (!menu.classList.contains("open")) return;
  if (menu.contains(e.target) || e.target.id === "btnSettings") return;
  // 🔍 «Vis forstørret» (Utseende PDF) ligger utenfor menyen, men hører til
  // den: ✕ eller et klikk der skal lukke BARE vinduet (Emil 26.10).
  if (e.target.closest && e.target.closest("#puStor")) return;
  if (e.button === 2) return; // høyreklikk flytter menyen i stedet (contextmenu-håndtereren)
  closeSettings();
}, true);

function keyLabel(k) {
  if (!k) return "–";
  if (k === " ") return t("Mellomrom");
  if (k === "Escape") return "Esc";
  return k.length === 1 ? k.toUpperCase() : k;
}

// Forteller om oppsettet følger brukeren (SharePoint) eller bare denne nettleseren
function syncStatusText() {
  const acc = S.msalApp && S.msalApp.getActiveAccount();
  if (!acc) return '<span style="color:var(--muted)">' + t("Lagres bare i denne nettleseren. Trykk på den røde prikken øverst til høyre og logg inn, så følger oppsettet deg på alle maskiner.") + '</span>';
  if (S.prefsCloudOK) return '<span style="color:var(--ok)">' + ikon("hake") + ' ' + t("Følger kontoen din ({0})", esc(acc.username || "")) + '</span>';
  return '<span style="color:var(--accent2)">' + t("Prøver å lagre til SharePoint …") + '</span>';
}

// ---------- Firmaoppsett: hva fant vi i oppsett.json? ----------
//
// HVORFOR DENNE SEKSJONEN FINNES. Fila leses med «if (o.felt)» — mangler et
// felt, brukes standardverdien og alt ser normalt ut. Det er riktig oppførsel,
// men det gjorde at «frister» manglet i SharePoint i tre uker uten at noen
// merket det: standardverdiene var tilfeldigvis de samme, så fargene stemte.
// Hadde noen endret grensa i fila, ville ingenting skjedd — helt stille.
//
// Her står det svart på hvitt hva fila faktisk inneholdt. Ikke som en feil,
// men som en liste: dette leser jeg, dette fant jeg, dette bruker jeg
// standardverdien for.
//
// BARE I DET INTERNE VERKTØYET. Byggeplassen har ingen SharePoint og henter
// aldri fila — der ville seksjonen bare vært et spørsmål uten svar.
function firmaoppsettHtml() {
  if (LETT) return "";

  const st = OPPSETT_STATUS;
  const rad = (tegn, farge, tekst, forklaring) =>
    '<div class="set-row"><span class="n" style="color:' + farge + '">' + tegn + ' ' + esc(tekst) +
    '</span><span style="color:var(--muted); font-size:11px">' + esc(forklaring) + '</span></div>';

  let inni = "";
  if (!st.lest) {
    inni = '<p style="color:var(--warn); font-size:12px; margin:0 0 8px">' +
      esc(t("{0} er ikke lest ennå. Logg inn i Biblioteket – da hentes den.", OPPSETT_FIL)) + '</p>';
  } else {
    if (st.feil) {
      inni += '<p style="color:var(--danger); font-size:12px; margin:0 0 8px">' +
        esc(t("Siste henting feilet: {0}", st.feil)) + '</p>';
    }
    if (st.fraBuffer) {
      inni += '<p style="color:var(--muted); font-size:11px; margin:0 0 8px">' +
        esc(t("Vist fra lagret kopi på denne maskinen – ikke hentet fra SharePoint i denne økten.")) + '</p>';
    }
    inni += OPPSETT_FELT.map(f => st.funnet.indexOf(f.navn) !== -1
      ? rad("✓", "var(--ok)", f.navn, t(f.hva))
      : rad("–", f.viktig ? "var(--danger)" : "var(--warn)", f.navn,
          (f.viktig ? t("MANGLER") + " · " : t("standardverdi") + " · ") + t(f.hva))
    ).join("");
  }

  // Overskriften bærer tallet, så du ser at noe mangler uten å åpne seksjonen.
  const antMangler = st.lest ? st.mangler.length : 0;
  const merke = !st.lest ? " " + ikon("advarsel")
    : antMangler ? ' <span style="color:var(--warn)">(' + antMangler + ')</span>' : "";

  return '<details><summary><h4 style="display:inline">' + t("Firmaoppsett") + merke + '</h4></summary>' +
    inni +
    '<p style="color:var(--muted); font-size:11px; margin-top:8px">' +
    t("Feltene over leses fra oppsett.json i SharePoint-mappa med modellene. Et felt som mangler er ikke en feil – da brukes standardverdien i koden – men da har du heller ikke kontroll på tallet fra fila. Merk at kopien i prosjektmappa ikke er den verktøyet leser.") +
    '</p></details>';
}

function renderSettings() {
  const bgVal = "#" + scene.background.getHexString();
  let html = "";
  // 👷 Byggeplass-siden: navnet på markeringer og ferdigmeldinger (forslag 2,
  // 02.11). Skrives i kodeboksen første gang — endres her.
  if (LETT) html += '<h4>' + t("Navnet ditt") + '</h4>' +
    '<div class="set-row"><input type="text" id="stNavn" maxlength="40" autocomplete="name" style="flex:1" value="' + esc(montorNavn()) + '"></div>' +
    '<p class="set-hjelp">' + t("Står på markeringene, bildene og ferdigmeldingene dine.") + '</p>' +
    // 🔆 Hold skjermen våken (Emil 16.11): på som standard, slipper etter 10 min uten berøring
    '<div class="set-row"><span class="n">' + t("Hold skjermen våken") + '</span>' +
    '<input type="checkbox" id="stVaaken"' + (S.settings.holdVaaken === false ? "" : " checked") + '></div>' +
    '<p class="set-hjelp">' + t("Skjermen slukker ikke mens modellen er åpen. Etter 10 minutter uten berøring får den slukke igjen, så batteriet spares.") + '</p>';
  html += '<h4>' + t("Kamera") + '</h4>' +
    '<div class="set-row"><span class="n">' + t("Rotasjonshastighet") + '</span>' +
    '<input type="range" id="stRot" min="0.3" max="3" step="0.1" value="' + S.settings.rotSpeed + '"></div>' +
    '<div class="set-row"><span class="n">' + t("Zoomhastighet") + '</span>' +
    '<input type="range" id="stZoom" min="0.3" max="3" step="0.1" value="' + S.settings.zoomSpeed + '"></div>' +
    '<div class="set-row"><span class="n">' + t("Invertér zoom") + '</span>' +
    '<input type="checkbox" id="stInv"' + (S.settings.invertZoom ? " checked" : "") + '></div>' +
    '<div class="set-row"><span class="n">' + t("Evig zoom") + '</span>' +
    '<input type="checkbox" id="stEvig"' + (S.settings.evigZoom ? " checked" : "") + '></div>' +
    '<p class="set-hjelp">' + t("Zoomen stopper normalt 20 cm fra punktet du ser på. Med evig zoom fortsetter du framover i stedet — helt inn i og gjennom modellen.") + '</p>' +
    // 👁 Tegneavstand (Emil 30.09) — regelen står ved TEGNEAVSTAND i scene.js
    '<div class="set-row"><span class="n">' + t("Tegneavstand") + '</span>' +
    '<select id="stTegne">' + [["kort", "Kort (1 km) — skarpest"], ["normal", "Normal (anbefalt)"], ["lang", "Lang (5 km)"], ["svartLang", "Svært lang (20 km)"]].map(([k, navn]) =>
      '<option value="' + k + '"' + ((S.settings.tegneavstand || "normal") === k ? " selected" : "") + '>' + t(navn) + '</option>').join("") + '</select></div>' +
    '<p class="set-hjelp">' + t("Hvor langt unna modellen, riggen og terrenget tegnes. Kortere tegneavstand gir skarpere vinduer, gjerder og kanter når du zoomer ut, men terreng og kart langt ute blir kuttet. Ser noe skravert eller stripete ut på avstand, velg en kortere avstand.") + '</p>';

  html += '<h4>' + t("Visning") + '</h4>' +
    '<div class="set-row"><span class="n">' + t("Språk") + '</span>' +
    '<select id="stLang">' + SPRAK.map(([k, navn]) =>
      '<option value="' + k + '"' + (S.lang === k ? " selected" : "") + '>' + navn + '</option>').join("") + '</select></div>' +
    // Bare språket telefonen står i forhåndslagres av service workeren. Bytter
    // montøren til polsk nede i kjelleren, finnes ikke den ordboka på telefonen
    // og teksten blir stående på norsk. Derfor står det her og ikke i en
    // hjelpefil ingen leser.
    '<p class="set-hjelp">' + t("Bytt språk før du drar et sted uten dekning. Språket telefonen står i lagres ved installasjon; de andre hentes første gang du velger dem.") + '</p>' +
    '<div class="set-row"><span class="n">' + t("Måleenhet") + '</span>' +
    '<select id="stUnit"><option value="m"' + (S.settings.unit === "m" ? " selected" : "") + '>' + t("Meter (m)") + '</option>' +
    '<option value="mm"' + (S.settings.unit === "mm" ? " selected" : "") + '>' + t("Millimeter (mm)") + '</option></select></div>' +
    '<div class="set-row"><span class="n">' + t("Desimaler i mål og mengder") + '</span>' +
    '<select id="stDec">' + [0, 1, 2, 3, 4].map(d =>
      '<option value="' + d + '"' + (S.settings.decimals === d ? " selected" : "") + '>' + d +
      (d === 0 ? t(" (hele meter)") : d === 3 ? t(" (mm)") : "") + '</option>').join("") + '</select></div>' +
    '<div class="set-row"><span class="n">' + t("Elementer i lista") + '</span>' +
    '<select id="stListLimit">' + [50, 100, 250, 500, 1000, 2500, 5000, 0].map(n =>
      '<option value="' + n + '"' + (S.settings.listLimit === n ? " selected" : "") + '>' +
      (n === 0 ? t("Alle") : n) + '</option>').join("") + '</select></div>' +
    '<div class="set-row"><span class="n">' + t("Bakgrunnsfarge") + '</span>' +
    '<input type="color" id="stBg" value="' + bgVal + '"></div>' +
    '<div class="set-row"><span class="n">' + t("Kantlinjer") + '</span>' +
    '<input type="checkbox" id="stOutline"' + (S.settings.outline ? " checked" : "") + '></div>' +
    '<div class="set-row"><span class="n">' + t("Linjetykkelse") + ' <span id="stOutlineV" style="color:var(--muted)">' +
    vaskTykkelse(S.settings.outlineTykkelse) + ' px</span></span>' +
    '<input type="range" id="stOutlineTykk" min="' + TYKK_MIN + '" max="' + TYKK_MAKS + '" step="1" value="' +
    vaskTykkelse(S.settings.outlineTykkelse) + '"></div>' +
    '<p class="set-hjelp">' + t("Kantlinjer trekker en strek langs kantene på geometrien, så to objekt som ligger inntil hverandre lar seg skille fra hverandre. Avkryssingen gjelder hele modellen — vil du ha det på bare én elementtype, står knappen i Utseende.") + '</p>' +
    (S.outlineFeil ? '<p class="set-hjelp" style="color:var(--danger)">' +
      t("Kantlinjene lot seg ikke tegne — linjemotoren kunne ikke lastes. Er du uten dekning, prøv igjen når du har nett.") + '</p>' : '') +
    '<div class="set-row"><span class="n">' + t("Lav kvalitet") + '</span>' +
    '<input type="checkbox" id="stLight"' + (S.lightMode ? " checked" : "") + '></div>' +
    '<div class="set-row"><span class="n">' + t("Skriftstørrelse akser") + '</span>' +
    '<input type="range" id="stAxFont" min="40" max="250" step="10" value="' + Math.round(S.axisFontF * 100) + '"></div>';

  // ⛰ Terrenget på byggeplass-siden (terreng-vis.js). Bare der: på kontoret
  // har Terreng-panelet sin egen «Skjul terrenget».
  if (LETT) html += '<div class="set-row"><span class="n">' + t("Vis terreng") + '</span>' +
    '<input type="checkbox" id="stTerreng"' + (S.settings.terrengBygg !== false ? " checked" : "") + '></div>' +
    '<p class="set-hjelp">' + t("Terrenget og kartet rundt bygget, slik prosjektlederen satte det opp på kontoret. Slå det av hvis telefonen blir treg.") + '</p>';

  html += '<h4>' + t("Minikart") + '</h4>' +
    '<div class="set-row"><span class="n">' + t("Vis minikart") + '</span>' +
    '<input type="checkbox" id="stMini"' + (S.miniOn ? " checked" : "") + '></div>' +
    '<div class="set-row"><span class="n">' + t("Størrelse") + ' <span id="stMiniV" style="color:var(--muted)">' +
    Math.round(S.settings.miniSize) + ' px</span></span>' +
    '<input type="range" id="stMiniSz" min="100" max="400" step="10" value="' + S.settings.miniSize + '"></div>';

  // ---------- Fristgrenser ----------
  // Merket «gjelder hele Storm» med vilje: verdiene ligger i oppsett.json, ikke
  // i det personlige oppsettet. Hadde hver enkelt hatt sine egne grenser, ville
  // to personer sett på samme modell og vært uenige om hva som brenner.
  //
  // Endringen her er derfor MIDLERTIDIG for denne økta — den varer til
  // oppsett.json hentes på nytt. Det står i hjelpeteksten, så ingen tror de har
  // lagret noe de ikke har lagret.
  html += '<h4>' + t("Frister") + '</h4>' +
    '<div class="set-row"><span class="n">' + t("Gul ring fra (dager igjen)") + '</span>' +
    '<input type="number" id="stFristGul" min="0" max="365" step="1" value="' + FRISTER.gul + '"></div>' +
    '<div class="set-row"><span class="n">' + t("Rød ring fra (dager igjen)") + '</span>' +
    '<input type="number" id="stFristRod" min="0" max="365" step="1" value="' + FRISTER.rod + '"></div>' +
    '<p style="color:var(--muted); font-size:11px; margin:4px 0 0">' +
    t("Gjelder hele Storm. Varig endring gjøres i oppsett.json i SharePoint — her gjelder den bare til siden lastes på nytt.") + '</p>';

  // Sammenleggbar: 11 tastrader gjorde menyen så lang at knappene nederst havnet
  // utenfor synlig område uten at man skjønte at man måtte rulle.
  html += '<details' + (S.keyWaitFor ? " open" : "") + '><summary><h4 style="display:inline">' + t("Hurtigtaster") + '</h4>' +
    ' <span style="color:var(--muted); font-size:11px">(' + Object.keys(ACTIONS).length + ')</span></summary>';
  for (const k in ACTIONS) {
    html += '<div class="set-row"><span class="n">' + t(ACTIONS[k].label) + '</span>' +
      '<button class="keybtn' + (S.keyWaitFor === k ? " wait" : "") + '" data-key="' + k + '">' +
      (S.keyWaitFor === k ? t("Trykk tast …") : keyLabel(S.settings.keys[k])) + '</button></div>';
  }
  html += '<p style="color:var(--muted); font-size:11px; margin-top:8px">' +
    t("Esc avbryter modus og lukker paneler. Trykk på en tast-knapp og deretter ønsket tast for å endre.") + '</p></details>';

  // Også sammenleggbar, og bevisst plassert ETTER hurtigtastene: menyen skal
  // ikke bli lengre enn den var før kuben kom. Testen «få rader før
  // hurtigtastene» vokter nettopp dette.
  // Sammenleggbar, og etter hurtigtastene av samme grunn som ViewCube:
  // menyen skal ikke bli lengre enn før. Testen «få rader før hurtigtastene»
  // vokter det, og vi lå allerede på grensa.
  const gjettet = gjettEnhetSkala(S.modelSize) === 0.001 ? t("millimeter") : t("meter");
  // ✍️ 3A (runde 5, 23.11): standard ansvarlig og frist for nye markeringer per fag
  if (!LETT) {
    const std = vaskStandarder(S.settings.markStandard);
    html += '<details id="stNyeMark"><summary><h4 style="display:inline">' + t("Nye markeringer") + '</h4></summary>' +
      '<p style="color:var(--muted);font-size:11px;margin:2px 0 6px">' + t("Fylles inn i «Ny markering» ut fra elementet du trykker på. Uten standard brukes den du valgte sist.") + '</p>' +
      FAG.map(f => '<div class="set-row nm-rad"><span class="n">' + t(f) + '</span>' +
        '<select data-nm-ans="' + f + '"><option value="">' + t("(sist brukt)") + '</option>' +
          ANSATTE.map(a => '<option value="' + esc(a.navn) + '"' + (std[f] && std[f].ansvarlig === a.navn ? " selected" : "") + '>' + esc(a.navn) + '</option>').join("") +
          (std[f] && std[f].ansvarlig && !ANSATTE.some(a => a.navn === std[f].ansvarlig) ? '<option selected value="' + esc(std[f].ansvarlig) + '">' + esc(std[f].ansvarlig) + '</option>' : "") +
        '</select>' +
        '<input type="number" min="0" max="365" step="1" data-nm-dager="' + f + '" placeholder="' + STANDARD_DAGER + '" value="' + (std[f] && "dager" in std[f] ? std[f].dager : "") + '" title="' + esc(t("Frist om antall dager")) + '"> <span class="hint">' + t("dager") + '</span></div>').join("") +
      '</details>';
  }

  html += '<details><summary><h4 style="display:inline">' + t("Enheter") + '</h4></summary>' +
    '<div class="set-row"><span class="n">' + t("Modellens enhet") + '</span>' +
    '<select id="stModellEnhet">' + [
      ["auto", t("Automatisk") + (S.modelGroup ? " (" + gjettet + ")" : "")],
      ["mm", t("Millimeter (mm)")], ["cm", t("Centimeter (cm)")],
      ["m", t("Meter (m)")], ["ft", t("Fot (ft)")]
    ].map(([k, navn]) =>
      '<option value="' + k + '"' + ((S.settings.modellEnhet || "auto") === k ? " selected" : "") + '>' +
      esc(navn) + '</option>').join("") + '</select></div>' +
    '<p style="color:var(--muted); font-size:11px; margin-top:8px">' +
    // Én linje med vilje: test-sprak leter etter oversettelseskall med et regulært uttrykk
    // og ser ikke en streng som er satt sammen over flere linjer.
    t("Hvilken enhet modellen er TEGNET i. Automatisk gjetter ut fra størrelsen og treffer nesten alltid – men bommer på små modeller i millimeter og på anlegg over en kilometer i meter. Står målene tusen ganger for høyt eller lavt, er det denne du skal endre.") + '</p></details>';

  html += '<details><summary><h4 style="display:inline">ViewCube</h4></summary>' +
    '<div class="set-row"><span class="n">' + t("Vis ViewCube") + '</span>' +
    '<input type="checkbox" id="stCube"' + (S.settings.cubeOn === false ? "" : " checked") + '></div>' +
    '<div class="set-row"><span class="n">' + t("Plassering") + '</span>' +
    '<select id="stCubePos">' + [
      ["tv", "Oppe til venstre"], ["th", "Oppe til høyre"],
      ["nv", "Nede til venstre"], ["nh", "Nede til høyre"]
    ].map(([k, navn]) =>
      '<option value="' + k + '"' + (S.settings.cubePos === k ? " selected" : "") + '>' +
      t(navn) + '</option>').join("") + '</select></div></details>';

  // 🎨 Utseende PDF (pdf-utseende-ui.js): farger og selskaper i alle PDF-er
  if (S.pdfUtseendeHtml) html += S.pdfUtseendeHtml();
  // 🗂 Prosjektinfo (prosjektinfo.js): felles felt alle verktøy leser
  if (S.prosjektinfoHtml) html += S.prosjektinfoHtml();
  html += firmaoppsettHtml();

  html += '<h4>' + t("Lagring") + '</h4>' +
    '<p style="color:var(--muted); font-size:11px; margin:0 0 6px">' +
    t("Alt over – pluss fargelegging, egne typefarger, skjulte typer, gjennomsiktighet, snap og lav kvalitet – lagres automatisk og legges på neste gang du åpner en modell.") + '</p>' +
    '<p style="font-size:11px; margin:0 0 6px" id="stSync">' + syncStatusText() + '</p>' +
    '<div class="prop-actions" style="margin-top:10px"><button id="stReset">' + ikon("nullstill") + ' ' + t("Tilbakestill alt") + '</button></div>';

  $("setBody").innerHTML = html;
  if ($("stNavn")) $("stNavn").onchange = (e) => { const n = settMontorNavn(e.target.value); if (n) e.target.value = n; else e.target.value = montorNavn(); };
  if (S.koblProsjektinfo) S.koblProsjektinfo();
  if (S.koblPdfUtseende) S.koblPdfUtseende();

  $("stLang").onchange = async (e) => {
    // await: ordboka for det nye språket hentes fra js/sprak/ og er ikke på
    // plass med en gang. Tegnes menyen før den er det, står den på norsk til
    // neste gang den åpnes.
    await setLang(e.target.value);
    const sv = $("sprakVelg");
    if (sv) sv.value = S.lang;   // hold startskjerm-velgeren i takt
    if (S.merkSprak) S.merkSprak();   // byggeplass: språkknappene på kodeskjermen
    renderSettings();
  };
  $("stRot").oninput = (e) => { S.settings.rotSpeed = Number(e.target.value); saveSettings(); };
  $("stZoom").oninput = (e) => { S.settings.zoomSpeed = Number(e.target.value); saveSettings(); };
  $("stInv").onchange = (e) => { S.settings.invertZoom = e.target.checked; saveSettings(); };
  $("stEvig").onchange = (e) => { S.settings.evigZoom = e.target.checked; saveSettings(); };
  if ($("stVaaken")) $("stVaaken").onchange = (e) => { S.settings.holdVaaken = e.target.checked; saveSettings(); if (S.vaaken) S.vaaken.oppdater(); };
  if ($("stTerreng")) $("stTerreng").onchange = (e) => {
    S.settings.terrengBygg = e.target.checked; saveSettings();
    if (S.oppdaterTerrengBygg) S.oppdaterTerrengBygg();
  };
  // Tas i bruk i neste bilde (rammekroken i scene.js) — ingen omlasting.
  $("stTegne").onchange = (e) => { S.settings.tegneavstand = e.target.value; saveSettings(); };
  $("stUnit").onchange = (e) => {
    S.settings.unit = e.target.value; saveSettings();
    if (S.syncPrefs) S.syncPrefs();
    byttEnhet();   // gamle mål- og kotelapper må tegnes om, ikke bare de neste
  };
  $("stDec").onchange = (e) => {
    S.settings.decimals = Number(e.target.value);
    saveSettings();
    refreshNumbers();
    if (S.clipOn && S.clipMode === "face") showClipBar();
  };
  // Hvor mange elementer lista i egenskapspanelet viser før den kortes av.
  // «Alle» (0) kan bli tregt på flere tusen elementer, men summene er uansett riktige.
  $("stListLimit").onchange = (e) => {
    S.settings.listLimit = Number(e.target.value);
    saveSettings();
    refreshNumbers();
  };
  $("stBg").oninput = (e) => {
    scene.background.set(e.target.value);
    saveBg(e.target.value);
  };
  $("stLight").onchange = () => $("btnLight").click();
  // ▣ Den globale bryteren låser knappene per type i 🎨 Utseende, så panelet
  // må tegnes på nytt hvis det står åpent. Uten det ville knappene sett
  // trykkbare ut mens de ikke lenger bestemte noe.
  $("stOutline").onchange = (e) => {
    S.settings.outline = e.target.checked;
    saveSettings();
    oppdaterOutline();
    if ($("colorPanel").classList.contains("open") && S.typeInfo) renderColorPanel();
  };
  // Tykkelsen bor på ETT delt materiale: slideren treffer alle strekene med én
  // gang, uten at noe bygges om. Derfor tåler den oninput per piksel man drar.
  $("stOutlineTykk").oninput = (e) => {
    S.settings.outlineTykkelse = vaskTykkelse(e.target.value);
    $("stOutlineV").textContent = S.settings.outlineTykkelse + " px";
    settTykkelse();
    saveSettings();
  };
  $("stAxFont").oninput = (e) => {
    S.axisFontF = e.target.value / 100;
    writePrefs();
    if (S.syncPrefs) S.syncPrefs();
    applyAxisFont();
  };
  $("stMini").onchange = (e) => setMini(e.target.checked);
  $("stModellEnhet").onchange = (e) => {
    S.settings.modellEnhet = e.target.value;
    saveSettings();
    if (S.syncPrefs) S.syncPrefs();
    byttEnhet();
  };
  $("stCube").onchange = (e) => setCube(e.target.checked);
  $("stCubePos").onchange = (e) => setCubePos(e.target.value);
  $("stMiniSz").oninput = (e) => {
    S.settings.miniSize = Number(e.target.value);
    $("stMiniV").textContent = S.settings.miniSize + " px";
    applyMiniSize(); saveSettings();
  };
  // onchange, ikke oninput: et tallfelt gir mellomtilstander mens man skriver
  // («1» på vei mot «14»), og hver av dem ville tegnet alle markeringene på nytt.
  const settFrist = () => {
    const g = vaskGrenser({ gul: $("stFristGul").value, rod: $("stFristRod").value });
    FRISTER.gul = g.gul; FRISTER.rod = g.rod;
    // vaskGrenser kan ha byttet om på dem — vis hva som faktisk gjelder
    $("stFristGul").value = g.gul; $("stFristRod").value = g.rod;
    tegnAlleMarkeringerPaNytt();
    renderCommentList();
  };
  $("stFristGul").onchange = settFrist;
  // 3A: standard per fag
  const lagreNm = () => {
    const ny = {};
    for (const f of FAG) {
      const a = document.querySelector('[data-nm-ans="' + f + '"]'), d = document.querySelector('[data-nm-dager="' + f + '"]');
      ny[f] = { ansvarlig: a ? a.value : "", dager: d ? d.value : "" };
    }
    S.settings.markStandard = vaskStandarder(ny); saveSettings();
  };
  document.querySelectorAll("[data-nm-ans], [data-nm-dager]").forEach(el => el.onchange = lagreNm);
  $("stFristRod").onchange = settFrist;
  $("setBody").querySelectorAll("button[data-key]").forEach(b => {
    b.onclick = () => { S.keyWaitFor = b.dataset.key; renderSettings(); };
  });
  $("stReset").onclick = () => {
    S.settings = Object.assign({}, DEFAULT_SETTINGS, { keys: Object.assign({}, DEFAULT_KEYS) });
    saveSettings();
    applyMiniSize();
    applyCubePos();
    // utseende, snap, aksefont og bakgrunn tilbake til standard
    S.axisFontF = 1;
    S.snapOn = true; S.snapPx = 18;
    writePrefs();
    applyAxisFont();
    setMini(true);
    oppdaterOutline();   // ▣ kantlinjene av igjen (outline: false i DEFAULT_SETTINGS)
    if (S.typeInfo) resetColors(); else { scene.background.set(DEFAULT_BG); saveBg(DEFAULT_BG); S.appear = Object.assign({}, DEFAULT_APPEAR, { colors: {}, hiddenTypes: [] }); saveAppear(); }
    renderSettings();
  };
}

// Alt som viser en lengde må regnes om når enheten endres – ellers ser
// innstillingen halvveis ødelagt ut: nye tall stemmer, gamle gjør ikke.
function byttEnhet() {
  S.enhetSkala = velgEnhetSkala(S.modelSize);
  oppdaterLengdeEtiketter();                              // mål og koter i 3D
  if (S.clipOn && S.clipMode === "face") showClipBar();   // snittavstanden
  if (S.qtyCache) { S.qtyCache = null; }                  // mengdene regnes på nytt
  try { refreshNumbers(); } catch(_) {}
  if (S.axesBuilt && S.rebuildAxes) S.rebuildAxes();      // aksemålene er i mm
}

// Husk bakgrunnsfargen mellom økter
try { if (S.bg) scene.background.set(S.bg); } catch(_) {}

// Felt der man SKRIVER tekst, og der nettleserens egen angre (skrivingen)
// derfor skal få Ctrl+Z. Alt annet (avkrysning, glider, farge, nedtrekk,
// knapper) har ingen tekst å angre, og der går Ctrl+Z til visningen.
const TEKST_TYPER = new Set(["text", "number", "search", "email", "url", "tel", "password",
  "date", "time", "datetime-local", "month", "week"]);
export function erTekstfelt(el) {
  if (!el) return false;
  if (el.isContentEditable) return true;
  if (el.tagName === "TEXTAREA") return true;
  if (el.tagName !== "INPUT") return false;
  // .type, ikke attributtet: en ukjent eller manglende type ER et tekstfelt
  // for nettleseren, og .type gir da "text".
  return TEKST_TYPER.has(String(el.type || "text").toLowerCase());
}

window.addEventListener("keydown", (e) => {
  // venter vi på ny hurtigtast?
  if (S.keyWaitFor) {
    e.preventDefault();
    if (e.key !== "Escape") {
      const k = e.key.length === 1 ? e.key.toUpperCase() : e.key;
      for (const a in S.settings.keys) if (S.settings.keys[a] === k && a !== S.keyWaitFor) S.settings.keys[a] = "";
      S.settings.keys[S.keyWaitFor] = k;
      saveSettings();
    }
    S.keyWaitFor = null;
    renderSettings();
    return;
  }
  const t = e.target;
  // ↩ Ctrl+Z/Ctrl+Y overlates til nettleseren BARE i ekte tekstfelt — der
  // betyr de «angre skrivingen». Før ble de sperret i ALLE skjemafelt, også
  // avkrysningsbokser, glidere, fargevelgere og nedtrekkslister. Da var
  // fokuset fortsatt på feltet du nettopp brukte, og Ctrl+Z gjorde ingenting
  // — det så ut som angre var ødelagt.
  const angreTast = (e.ctrlKey || e.metaKey) && !e.altKey && /^[zy]$/i.test(e.key || "");
  if (angreTast ? erTekstfelt(t) : (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable))) return;

  // ↩ Angre og gjenopprett. MÅ ligge foran ctrl-sperren under – uten dette
  // slippes ingen Ctrl-kombinasjon gjennom i det hele tatt. Ctrl+Shift+Z er
  // med fordi det er gjenopprett på Mac og Linux, der Ctrl+Y ofte er noe annet.
  if (e.ctrlKey || e.metaKey) {
    if (!e.altKey) {
      const k = e.key.length === 1 ? e.key.toUpperCase() : e.key;
      if (k === "Z" && !e.shiftKey) { e.preventDefault(); angre(); return; }
      if (k === "Y" || (k === "Z" && e.shiftKey)) { e.preventDefault(); gjenopprett(); return; }
    }
    return;
  }
  if (e.altKey) return;

  if (e.key === "Escape") {
    // ❓ Hjelpekortene ligger øverst på skjermen og skal derfor lukkes først.
    // Sto de bakerst i denne rekka, ville Esc lukket et panel BAK sløret mens
    // kortene ble stående — og da ser Esc ut som om den ikke virker.
    if (hjelpApen()) { lukkHjelp(); return; }
    // 🔍 Det forstørrede PDF-vinduet lukker seg selv (pdf-utseende-ui.js);
    // Innstillinger under skal bli stående.
    if ($("puStor")) return;
    // via cancelComment, ikke bare classList: ⭕▭-forhåndsvisningen og
    // pendingPoint/pendingOmrade skal ryddes når dialogen forlates med Esc
    if ($("commentDialog").classList.contains("open")) { if (window.cancelComment) window.cancelComment(); else $("commentDialog").classList.remove("open"); return; }
    if ($("setMenu").classList.contains("open")) { closeSettings(); return; }
    // 🔎 Bugtest 08.10: «Last ned PDF»-menyen under Dokumentasjon lukket seg
    // bare ved klikk utenfor — Esc gjorde ingenting, mens ⚙ Innstillinger,
    // som er bygd likt, lukkes med Esc. Nå oppfører de seg likt.
    if ($("rapMeny") && $("rapMeny").classList.contains("open")) { lukkRapMeny(); return; }
    if (S.clipPickFace) { stopFacePick(); showClipBar(); return; }
    if (S.mode) { setMode(S.mode); return; } // slår av gjeldende modus

    // ESC SKRELLER AV ETT LAG OM GANGEN. Sto det et panel åpent, er det nok å
    // lukke det. Var det ingen paneler igjen, skrus ETT aktivt visningsverktøy
    // av — og bare ett, så et bortkommet Esc aldri river bort hele visningen.
    //
    // Før stoppet Esc etter lukkingen. Snittet, etasjefilteret og aksene ble
    // stående på med panelet borte, og for Akser ble tilstanden i tillegg
    // uryddig: knappen så aktiv ut, aksene sto i modellen, men panelet var
    // vekk — og neste Esc gjorde ingenting (Emils funn 15.09).
    //
    // Knappene trykkes i stedet for at tilstanden settes her: hver knapp eier
    // sin egen avslutning (snittplanene ryddes, kontrollinja fjernes,
    // angre-steget skrives). En kopi av den logikken her ville skilt lag med
    // originalen første gang en av dem endres.
    const noeVarApent = [...panelListe()].some(el => el.classList.contains("open"));
    lukkPaneler();
    if (noeVarApent) return;
    for (const [pa, knapp] of [[S.clipOn, "btnClip"], [S.storeyOn, "btnStorey"], [S.axesOn, "btnAxes"]])
      if (pa && $(knapp)) { $(knapp).click(); return; }
    return;
  }
  const key = e.key.length === 1 ? e.key.toUpperCase() : e.key;
  for (const a in ACTIONS) {
    if (S.settings.keys[a] && S.settings.keys[a] === key) {
      e.preventDefault();
      try { ACTIONS[a].run(); } catch(_) {}
      return;
    }
  }
});

// høyreklikk i modellen åpner denne menyen (kobles opp av scene.js)
S.onContextMenu = openSettings;



// ---------- Statusrapport som PDF ----------
//
// Menyen henger under Rapport-knappen og virker som ⚙ Innstillinger: .open
// styrer visningen, klikk utenfor lukker. Selve rapporten ligger i
// js/rapport.js, som ikke rører DOM — det er derfor tallene kan testes i Node.
//
// jsPDF lastes først når noen faktisk trykker Fullstendig eller Byggemøte, så
// en økt uten rapport aldri betaler for biblioteket.
import { lastNedRapport } from "./rapport.js";
import { fangstBilde } from "./scene.js";
import { hentLogo, hentLogoer } from "./tegninger.js";
import { ryddLogonavn } from "./rapport.js";
import "./verktoygrupper.js";   // 🧰 grupperer verktøylinja — må lastes etter at knappene finnes
import { varsel } from "./varsel.js";

let logoerLastet = false;

// 🗂 Forhåndsvalget er logoen som gjelder for modellen: Prosjektinfo i
// Innstillinger, ellers det som sist ble valgt her. Settes hver gang menyen
// åpnes, fordi den følger modellen.
function velgStandardLogo() {
  const velg = $("rapLogo");
  if (!velg) return;
  const husket = S.standardLogoFil ? S.standardLogoFil() : S.settings.rapLogo;
  const treff = husket ? [...velg.options].find(o => o.dataset.fil === husket) : null;
  velg.value = treff ? treff.value : "";
}
async function fyllLogovalg() {
  const velg = $("rapLogo");
  if (!velg) return;
  if (logoerLastet) { velgStandardLogo(); return; }
  logoerLastet = true;
  velg.innerHTML = '<option value="">' + esc(t("Innebygd Storm-logo")) + "</option>";
  const liste = await hentLogoer();
  for (const l of liste) {
    const o = document.createElement("option");
    o.value = l.itemId; o.textContent = ryddLogonavn(l.fil); o.dataset.fil = l.fil;
    velg.appendChild(o);
  }
  // Husket valg gjenopprettes på FILNAVN, ikke itemId: SharePoint gir samme fil
  // ny itemId hvis den lastes opp på nytt, og da ville valget stille falt bort.
  velgStandardLogo();
}

function lukkRapMeny() { const m = $("rapMeny"); if (m) m.classList.remove("open"); }

på("btnRapport", "click", () => {
  const m = $("rapMeny"), knapp = $("btnRapport");
  if (!m || !knapp) return;
  if (m.classList.contains("open")) { lukkRapMeny(); return; }
  const r = knapp.getBoundingClientRect();
  m.style.left = Math.max(8, Math.min(r.left, innerWidth - 310)) + "px";
  m.style.top = (r.bottom + 6) + "px";
  m.classList.add("open");
  if ($("rapCsv")) $("rapCsv").checked = !!S.settings.rapCsv;
  fyllLogovalg();
});

document.addEventListener("pointerdown", (e) => {
  const m = $("rapMeny");
  if (!m || !m.classList.contains("open")) return;
  if (m.contains(e.target) || (e.target.closest && e.target.closest("#btnRapport"))) return;
  lukkRapMeny();
});

på("rapCsv", "change", (e) => { S.settings.rapCsv = !!e.target.checked; writePrefs(); });
på("rapLogo", "change", (e) => {
  const o = e.target.selectedOptions[0];
  // 🗂 Har modellen en logo i Prosjektinfo, er det den som byttes
  if (S.settStandardLogo) S.settStandardLogo((o && o.dataset.fil) || "");
  else { S.settings.rapLogo = (o && o.dataset.fil) || ""; writePrefs(); }
});

// 🔁 BCF-eksport. Ligger i rapportmenyen fordi det er samme handling for
// brukeren — «få markeringene ut av Storm» — bare i et annet format.
på("rapBcf", "click", async () => {
  lukkRapMeny();
  if (!S.modelGroup) { varsel(t("Åpne en modell først.")); return; }
  try {
    const bcf = await import("./bcf.js");
    const r = await bcf.eksporterBcf({
      markeringer: S.comments || [],
      modell: S.fileName,
      prosjekt: (S.prosjektInfo ? S.prosjektInfo().nummer : "") || S.lettProsjekt || "",
      fangstBilde: () => fangstBilde(1400, 900)
    });
    // Sier ALLTID fra hvor mange saker som mangler elementreferanse. Uten den
    // finner ikke mottakerens verktøy fram til riktig vegg, og det er verdt å
    // vite FØR fila sendes — ikke etter at prosjekterende har spurt.
    varsel(r.utenElement
      ? t("{0} BCF-saker eksportert. {1} av dem mangler elementreferanse og peker ikke på et bestemt objekt — de ble laget før elementkoblingen kom inn.", r.antall, r.utenElement)
      : t("{0} BCF-saker eksportert, alle med elementreferanse.", r.antall));
  } catch (err) {
    varsel(t("Klarte ikke å lage BCF-fila: {0}", err.message));
  }
});

// 🔁 BCF-import (runde 2, 21.10.2026). Dialogen og lesingen lastes først når
// noen trykker — ingen bruker betaler for den ellers.
på("rapBcfImport", "click", async () => {
  lukkRapMeny();
  if (!S.modelGroup) { varsel(t("Åpne en modell først.")); return; }
  try { (await import("./bcf-import.js")).startBcfImport(); }
  catch (err) { varsel(t("Klarte ikke å lese BCF-fila: {0}", err.message)); }
});

// 📋 Dagsrapport (runde 4, Emil 27.10.2026: tredje valg i menyen, bare
// kontorsiden). Dialogen lastes først når noen trykker.
på("rapDag", "click", async () => {
  lukkRapMeny();
  if (!S.modelGroup) { varsel(t("Åpne en modell først.")); return; }
  const velg = $("rapLogo");
  const itemId = velg ? velg.value : "";
  try { (await import("./dagsrapport.js")).apneDagsrapport({ hentLogo: () => hentLogo(itemId) }); }
  catch (err) { varsel(t("Klarte ikke å åpne dagsrapporten: {0}", err.message)); }
});

// Bare knappene MED data-utgave lager statusrapport. Før 27.10 sto det
// «.rap-valg» alene her — da lastet BCF-eksport og BCF-import ned en
// fullstendig rapport i tillegg, fordi de bruker samme utseende-klasse.
document.querySelectorAll(".rap-valg[data-utgave]").forEach((b) => {
  b.addEventListener("click", async () => {
    lukkRapMeny();
    if (!S.modelGroup) { varsel(t("Åpne en modell først.")); return; }
    const velg = $("rapLogo");
    const itemId = velg ? velg.value : "";
    await lastNedRapport({
      utgave: b.dataset.utgave,
      // 🗂 Prosjektnummeret (Prosjektinfo) — undertittel, bunntekst og filnavn
      prosjekt: (S.prosjektInfo ? S.prosjektInfo().nummer : "") || S.lettProsjekt || "",
      medCsv: !!(S.settings && S.settings.rapCsv),
      modell: S.fileName,
      fangstBilde: () => fangstBilde(1400, 900),
      hentLogo: () => hentLogo(itemId)
    });
  });
});
