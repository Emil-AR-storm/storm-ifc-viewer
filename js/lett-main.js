// Oppstart for LETTMODUS (bygg.html): som main.js, men uten bibliotek,
// sammenligning, «Fortsett med»-knapp og personlig oppsett fra SharePoint.
// Innlogging startes aldri – se LETT-flagget i lett.js og gaten i sharepoint.js.
// 🩺 Feilinfo FØRST: feilfangeren må stå før resten av modulene kjører.
import { diagFerdig, diagNullstill, diagSteg, feilTekst, sjekkForrigeForsok, visDiagnose } from "./diagnose.js";
// 🛡 Klikk-lytterne som før var onclick="…" i HTML-en (se fila) — like tidlig
// som attributtene ble lest før.
import "./html-lyttere.js";
import * as THREE from "three";
import { $, S, esc, fmtLen, loadingEl, loadingText, tilM } from "./state.js";
import { fmtKote } from "./prosjektinfo-regn.js";
import { lastSprak, oversettDom, setLang, t } from "./i18n.js";
import { setClipFromFace } from "./clip.js";
import { clearSelection, hitID, pick, pickEkstra, selectElement, showProperties } from "./elements.js";
import { afterLoad, ifcReady, loadGlb } from "./ifc.js";
import { closeMarkerPopup, forberedNyMarkering, openMarkerPopup, pickMarker } from "./markers.js";
// 📌 Markeringene ligger oppå alt: en truffet markering eier klikket (som på kontoret, Emil 30.10)
registrerPeker("markering", (x, y) => (pickMarker(x, y) ? 0 : null));
import { snapshotModel } from "./compare.js";
import { addMeasure, addRettMeasure, koteValue, snapPoint } from "./measure.js";
import { canvas, koteGroup, makeLabel, measureGroup } from "./scene.js";
import { naermesteMaaleflate, registrerPeker } from "./pek-eier.js";
import { MODELL_FRIST_MS, hentMedFrist } from "./nett.js";
import { lagreApning, lesApning } from "./apning.js";

// last inn resten av modulene (rekkefølgen bestemmer oppstart)
// UTELATT i lettmodus: ./compare.js, ./recent.js, ./usersync.js
// (share.js drar inn compare.js selv – det er greit, knappen er skjult i CSS)
import "./prefs.js";
import "./display.js";
import "./outline.js";
import "./hjelp.js";
import "./materiell-vis.js";   // 📦 materiell: montøren SER objektene (verktøyet er kontor-bare)
import "./tak-lett.js";        // 🏠 takplatene på taket (fra tak-generatoren på kontoret)
import "./prop-kompakt.js";    // 📋 egenskapspanelet: bare navnet først, pil for resten
import { start as startVaaken } from "./vaaken.js";   // 🔆 skjermen holdes våken mens modellen er åpen (16.11)
startVaaken();
import "./terreng-vis.js";     // ⛰ terrenget: montøren SER det (verktøyet er kontor-bare) — FØR rigg-vis
import "./rigg-vis.js";        // 🏕 rigg: montøren SER riggen på gulvhøyde (verktøyet er kontor-bare)
import "./grupper.js";         // 🎯 objektgrupper: montøren kan trykke på dem (kameraet flyr)
import "./sw-lett.js";        // 🏗 SW-elementene som monteringsinstruks (ikke generatoren)
import "./stopeplan-lett.js";  // 🧱 støpeplanen: montøren SER den (verktøyet er kontor-bare) — ETTER sw-lett
import "./vaer-felles.js";     // 🌦 været i Framdriftsplan (panelet Vis vær er kontor-bare) — FØR framdrift-lett
import "./framdrift-lett.js";  // 📅 framdriftsplanen: montøren SER glideren (verktøyet er kontor-bare) — ETTER stopeplan-lett
import "./markers.js";
import "./minimap.js";
import "./viewcube.js";
import "./axes.js";
import "./maal-verktoy.js";   // 📏📐 kjedemål og vinkel/fall — FØR modes.js (kontrollinja)
import "./modes.js";
import "./angre.js";   // ↩ angre/gjenopprett – må lastes før ui.js (hurtigtastene)
import "./sharepoint.js";
import "./prosjektinfo.js";   // 🗂 prosjektinfo fra kontoret (navn, nummer, posisjon til været)
import "./ui.js";
import "./tema.js";   // lyst/mørkt tema – trenger knappen i toppbaren
import "./hjul.js";   // navigasjonshjul – trenger knappen i verktøylinja
import "./share.js";
import "./mobile.js";   // må lastes etter at alle knapper har fått lyttere
import "./bp-modus.js";   // ◐ Enkel | Full (Emil 04.11) — etter mobile.js: trykker på de ekte knappene
import "./nytt.js";      // ✨ «Nytt i Storm IFC» én gang etter en oppdatering (valg 10A 05.11)
import "./rull-fall.js";   // 📜 rulling med fall nederst i alle vinduer (Emil 02.10)
import "./oppsett.js";   // ansattliste og Planner-plan fra SharePoint
import { varsel } from "./varsel.js";
// ⬇ Tilgang per rolle (09.12.2026, Emils svar S1): alle på Storm Byggeplass kommer
// inn med montørkoden eller ansattkoden, og begge følger montørregelen – se
// modell, tegninger og dokumenter i appen, men ingen nedlasting eller utskrift.
import { settNedlasting } from "./nedlasting.js";
settNedlasting(false);

// JavaScript kjører – skjul advarselen
const jsCheck = document.getElementById("jsCheck");

if (jsCheck) jsCheck.style.display = "none";

// ---------- Språk ----------
// Lagret valg legges på HTML-en med en gang, og velgeren på startskjermen
// holdes i takt med den i ⚙ Innstillinger (begge kaller setLang).
//
// Ordboka for andre språk enn norsk ligger i en egen fil (js/sprak/) og hentes
// med import(). Derfor ventingen her: uten den rekker oversettDom() å kjøre
// med tom ordbok, og siden blir stående på norsk for en som har valgt polsk.
// Er språket norsk, løser lastSprak() seg med en gang og ingenting hentes.
await lastSprak(S.lang);
oversettDom();
// 🌐 Språkboksen nederst på kodeskjermen (Emil 04.11). Norsk er standard;
// et språk valgt før (her eller i Innstillinger) huskes.
const sprakKnapper = $("sprakKnapper");
export function merkSprak() {
  if (!sprakKnapper) return;
  sprakKnapper.querySelectorAll("[data-sprak]").forEach(b => {
    const p = b.dataset.sprak === (S.lang || "no");
    b.classList.toggle("valgt", p);
    b.setAttribute("aria-pressed", p ? "true" : "false");
  });
}
if (sprakKnapper) {
  merkSprak();
  sprakKnapper.querySelectorAll("[data-sprak]").forEach(b => b.onclick = async () => {
    await setLang(b.dataset.sprak);
    merkSprak();
  });
}
S.merkSprak = merkSprak;

// ---------- Klikk / trykk ----------

canvas.addEventListener("pointerdown", (e) => { S.downPos = { x: e.clientX, y: e.clientY }; });

canvas.addEventListener("pointerup", (e) => {
  if (!S.downPos) return;
  const moved = Math.hypot(e.clientX - S.downPos.x, e.clientY - S.downPos.y);
  S.downPos = null;
  if (moved > 8) return;
  // Bare venstre knapp og berøring velger. Berøring gir button 0; midtknappen
  // (1) panorerer i SimpleControls og skal ikke sette markering eller målepunkt
  // når draget er under 8 px. Høyre (2) gir innstillingsmenyen.
  if (e.button > 0) return;
  // 📐 Fra flate: neste trykk setter snittplanet (ignorer gjeldende snitt så flaten kan treffes)
  // 📊 Ferdigmeld-modusen (ferdig-lett.js) eier trykket mens den er på
  if (S.lettVelgKlikk && !S.mode && S.lettVelgKlikk(e.clientX, e.clientY)) return;
  if (S.clipPickFace) {
    const fh = pick(e.clientX, e.clientY, true);
    if (fh) setClipFromFace(fh);
    return;
  }
  // 🟡 Trykk på en markering åpner teksten. Går foran valg av element, men ikke
  // foran verktøyene – i 📌/📏/▲-modus skal trykket gjøre det modusen sier.
  if (!S.mode) {
    // ☑ Sjekkliste-markeringer (bare ansattkoden, js/bp-sjekkliste.js) går foran de vanlige
    const sj = S.sjekklisteVed ? S.sjekklisteVed(e.clientX, e.clientY) : null;
    if (sj) { closeMarkerPopup(); S.sjekklisteApne(sj); return; }
    const mc = pickMarker(e.clientX, e.clientY);
    if (mc) { openMarkerPopup(mc); return; }
    closeMarkerPopup();
  }
  let hit = pick(e.clientX, e.clientY);
  // 📏 Mål, kote og markering kan treffe riggen, SW-elementene, blikket og
  // takplatene også — nærmeste vinner, som på kontoret (pek-eier.js)
  if (S.mode === "measure" || S.mode === "kote" || S.mode === "marker" || S.mode === "kjede" || S.mode === "vinkel") {
    const f = naermesteMaaleflate(e.clientX, e.clientY);
    if (f && (!hit || f.distance < hit.distance)) hit = f;
  }
  // 🧱 SW-elementene bor i sin egen gruppe, som pick() ikke ser. Ligger et av
  // dem nærmere kameraet enn modelltreffet, er DET montøren trykte på — og da
  // kan han ta det bort for å se stålet bak. Samme regel som på kontoret.
  if (!S.mode && !e.shiftKey) {
    const ek = pickEkstra(e.clientX, e.clientY);
    if (ek && (!hit || ek.avstand < hit.distance)) {
      clearSelection();
      ek.lag.velg([ek.id]);
      if (ek.lag.visEgenskaper) ek.lag.visEgenskaper(ek.id);
      return;
    }
  }
  // 📏📐 Kjedemål og Vinkel/fall (js/maal-verktoy.js). Går foran «traff
  // ingenting»: et kjedemål plasseres der du trykker, også i lufta.
  if ((S.mode === "kjede" || S.mode === "vinkel") && S.maalVerktoyKlikk) {
    const mp = hit ? (hit.utenSnap ? hit.point.clone() : snapPoint(hit).point) : null;
    if (S.maalVerktoyKlikk(e.clientX, e.clientY, mp)) return;
  }
  if (!hit) {
    // Shift eies av flervalget (elements.js) — og det kan ha truffet MATERIELL,
    // som pick() med vilje ikke ser. Uten shift-unntaket her ble et shift-klikk
    // på materiell nullstilt som «klikk i tomrommet» rett etter at elements.js
    // hadde lagt objektet til i utvalget (Emils funn 31.08).
    if (!S.mode && !e.shiftKey) { clearSelection(); $("propPanel").classList.remove("open"); }
    return;
  }
  if (S.mode === "marker") {
    S.pendingPoint = hit.point.clone();
    forberedNyMarkering();
    $("commentDialog").classList.add("open");
    setTimeout(() => $("commentText").focus(), 50);
  } else if (S.mode === "measure") {
    const mp0 = hit.utenSnap ? hit.point.clone() : snapPoint(hit).point; // fester seg til nærmeste kant/hjørne
    // «Rett strek» på: andrepunktet låses til nærmeste akse fra førstepunktet
    // (rettPunkt i addRettMeasure; det siste målet kan snus med «Snu retning»)
    const mp = mp0;
    if (!S.measureFirst) {
      S.measureFirst = mp.clone();
      const dot = new THREE.Mesh(new THREE.SphereGeometry(1), new THREE.MeshBasicMaterial({ color: 0xf59e0b, depthTest: false }));
      dot.renderOrder = 997;
      dot.position.copy(S.measureFirst);
      dot.userData.temp = true;
      dot.userData.px = 8;
      measureGroup.add(dot);
    } else {
      measureGroup.children.filter(o => o.userData.temp).forEach(o => measureGroup.remove(o));
      if (S.rettOn) addRettMeasure(S.measureFirst, mp.clone());
      else addMeasure(S.measureFirst, mp.clone());
      S.measureFirst = null;
    }
  } else if (S.mode === "kote") {
    // koteValue gir høyden i MODELLENS enheter – må til meter først
    // ▲ 24.11: kontorets kote for modellen (Prosjektinfo → koteForskyv) gjelder her også
    const koteM = tilM(koteValue(hit.point)) + (S.koteForskyv ? S.koteForskyv() : 0);
    const label = makeLabel("▲ " + fmtKote(koteM), "#22d3ee");   // som på tegningene: +6,000
    label.userData.px = 30; // konstant skjermstørrelse
    label.userData.aspect = label.scale.x / label.scale.y;
    label.userData.meter = koteM;   // så lappen kan tegnes om ved enhetsbytte
    label.position.copy(hit.point);
    koteGroup.add(label);
    if (S.pushAngre) S.pushAngre({
      tekst: "Kote",
      angre: () => koteGroup.remove(label),
      gjenopprett: () => koteGroup.add(label)
    });
  } else {
    if (e.shiftKey) return; // shift håndteres av markeringsboks-logikken (shiftClickAt / finishBoxSelect)
    const id = hitID(hit);
    if (id == null) return;
    S.multiSel.clear();
    selectElement(id);
    showProperties(id);
  }
});

// ---------- Innlasting av modell fra en vanlig URL ----------
// Erstatter «Automatisk innlasting av innebygd modell» fra main.js.
// Trinn 3 (Workeren) kaller denne etter riktig kode. Fram til da kan den
// kjøres for hånd i konsollen: åpneFraUrl("test.glb")
async function åpneFraUrl(url) {
  loadingText.textContent = t("Laster modell …");
  loadingEl.classList.add("open");
  // 🩺 Hvert steg skrives ned FØR det startes (js/diagnose.js). Dør fanen av
  // minnemangel midt i, viser neste oppstart hvor den stoppet.
  diagSteg("henter", { url });
  try {
    await ifcReady;
    // Tidsavbruddet gjelder SVARET, ikke nedlastingen — se hentMedFrist i
    // nett.js. En stor modell over dårlig dekning skal få bruke den tida den
    // trenger; det vi vil fange er en forbindelse som aldri svarer.
    const r = await hentMedFrist(url, {}, MODELL_FRIST_MS);
    diagSteg("laster ned", { status: r.status, forventet: Number(r.headers.get("content-length")) || 0 });
    if (!r.ok) throw new Error("HTTP " + r.status);
    S.fileName = decodeURIComponent((url.split("/").pop() || "modell.glb").split("?")[0]);
    const buf = new Uint8Array(await r.arrayBuffer());
    diagSteg("leser modellen", { bytes: buf.byteLength });
    await loadGlb(buf);
    diagSteg("tegner");
    afterLoad();
    // ☑ Sjekkliste-markeringene (02.12): bare med ansattkoden, ett lite kall
    if (S.lettProsjekt) import("./bp-oppmote.js").then(O => {
      if (O.rolleFor(S.lettProsjekt) === "ansatt") return import("./bp-sjekkliste.js").then(B => B.start(S.lettProsjekt));
    }).catch(() => {});
    // Ferdig først når 3D-en faktisk har tegnet et par bilder
    requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(diagFerdig, 1500)));
  } catch (err) {
    varsel(err && err.tidsavbrudd
      ? t("Modellen svarte ikke. Sjekk dekningen og prøv igjen.")
      : t("Klarte ikke å laste modellen: ") + err.message);
    visDiagnose(feilTekst(err));
    diagFerdig();   // feilen er vist — ikke vis den igjen som «kræsj» ved neste oppstart
  } finally {
    loadingEl.classList.remove("open");
  }
}
window.åpneFraUrl = åpneFraUrl;   // trinn 3 kaller denne


// ---------- Landingsside (trinn 4): prosjekt fra adressen, kode fra montøren ----------
// QR-en peker på /20653 — Workeren serverer bygg.html der, og vi leser nummeret her.
(function () {
  const boks = $("kodeBoks");
  if (!boks) return;
  const prosjInp = $("prosjektInput"), inp = $("kodeInput"),
        feilEl = $("kodeFeil"), knapp = $("kodeKnapp");
  // Navnet spørres ikke her lenger — først når montøren lagrer noe
  // (sikreNavn i markers.js, Emil 04.11).
  const fraUrl = (location.pathname.match(/^\/(\d{5})$/) || [])[1] || "";
  if (fraUrl) { prosjInp.value = fraUrl; prosjInp.style.display = "none"; }

  async function prøv() {
    const prosjekt = (prosjInp.value || "").trim();
    const kode = (inp.value || "").trim().toUpperCase();
    if (!/^\d{5}$/.test(prosjekt)) { feilEl.textContent = t("Prosjektnummeret må være 5 siffer."); return; }
    if (kode.length !== 6) { feilEl.textContent = ""; return; }
    feilEl.textContent = "";
    fjernFeilKnapp();
    diagNullstill();
    diagSteg("kode", { prosjekt, kode });
    knapp.disabled = true;
    try {
      // Tidsavbrudd på selve kodesjekken. Den er liten og rask når den virker;
      // henger den, står montøren og ser på en knapp som er grå og en skjerm
      // som ikke sier noe. Å avbryte er trygt her: /åpne endrer ingenting
      // varig utover feilforsøkstellinga, så ingen dobbeltvirkning.
      const r = await hentMedFrist("/åpne", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ prosjekt, kode })
      });
      const svar = await r.json().catch(() => ({}));
      if (!r.ok) {
        feilEl.textContent = t(svar.feil || "Feil kode eller prosjekt.");
        diagSteg("kode", { status: r.status, svar: svar.feil || "" });
        visFeilKnapp(feilEl.textContent);
        return;
      }
      S.lettProsjekt = prosjekt;   // trinn 5: markeringer og bilder hentes per prosjekt
      if (!svar.modeller || !svar.modeller.length) { feilEl.textContent = t("Ingen modeller i prosjektet ennå."); visFeilKnapp(feilEl.textContent); return; }
      lagreApning(prosjekt, svar.modeller);   // så neste åpning virker uten dekning
      // 🕘 Runde J: ansattkoden gir valget «Sjekk inn på jobb» / «Åpne modellen».
      // Montørkoden går rett til modellen som før.
      try { (await import("./bp-oppmote.js")).huskRolle(prosjekt, svar.rolle || "montor"); } catch (_) { /* husker ikke */ }
      if (svar.rolle === "ansatt") {
        const O = await import("./bp-oppmote.js");
        O.visValg(prosjekt, () => visModeller(svar.modeller));
        return;
      }
      visModeller(svar.modeller);
    } catch (e) {
      feilEl.textContent = (e && e.tidsavbrudd)
        ? t("Nettet svarte ikke. Gå ut dit du har dekning og prøv igjen.")
        : t("Fikk ikke kontakt – sjekk nettet og prøv igjen.");
      visFeilKnapp(feilTekst(e));
      // Nettet er borte, men telefonen har åpnet dette prosjektet før. Da
      // finnes modellen i cachen, og montøren skal få velge å bruke den —
      // han skal ikke stå med en feilmelding foran en modell han har.
      const lagret = lesApning(prosjekt);
      if (lagret) tilbyLagret(lagret);
    } finally {
      knapp.disabled = false;
    }
  }

  // 🩺 «Vis feilinfo» under feilteksten i kodeboksen. Ikke en boks som spretter
  // opp av seg selv: «Feil kode» er som regel bare en skrivefeil.
  function visFeilKnapp(feil) {
    fjernFeilKnapp();
    const b = document.createElement("button");
    b.id = "diagKnapp";
    b.className = "btn diag-knapp";
    b.textContent = t("Vis feilinfo");
    b.onclick = () => visDiagnose(feil, "kode");
    feilEl.insertAdjacentElement("afterend", b);
  }
  function fjernFeilKnapp() { const g = $("diagKnapp"); if (g) g.remove(); }

  function visModeller(modeller) {
    if (modeller.length === 1) { åpneFraUrl(modeller[0].url); return; }
    // Flere modeller: vis en knapp per modell
    let valg = $("kodeValg");
    if (!valg) { valg = document.createElement("div"); valg.id = "kodeValg"; boks.appendChild(valg); }
    valg.innerHTML = "<p class='liten' style='display:block !important'>" + t("Velg modell") + ":</p>";
    modeller.forEach(m => {
      const b = document.createElement("button");
      b.className = "btn";
      b.textContent = m.navn.replace(/\.lett\.glb$/i, "").replace(/\.glb$/i, "") +
        (m.størrelse ? " · " + Math.round(m.størrelse / 1048576) + " MB" : "");
      b.onclick = () => åpneFraUrl(m.url);
      valg.appendChild(b);
    });
  }

  function apneLagret(lagret) {
    S.lettProsjekt = lagret.prosjekt;
    visModeller(lagret.modeller);
  }

  function tilbyLagret(lagret) {
    if ($("lagretKnapp")) return;
    const b = document.createElement("button");
    b.id = "lagretKnapp";
    b.className = "btn primary";
    b.textContent = t("Åpne slik den var sist");
    b.onclick = () => apneLagret(lagret);
    boks.appendChild(b);
  }

  // 🕘 Runde J: ansattkaka gjelder fortsatt → valget uten å skrive koden igjen
  if (fraUrl && navigator.onLine) {
    import("./bp-oppmote.js").then(O => O.prøvGjenåpne(fraUrl, () => {
      const lagret = lesApning(fraUrl);
      if (lagret) apneLagret(lagret); else { const i = $("kodeInput"); if (i) i.focus(); }
    })).catch(() => {});
  }

  // Uten dekning i det hele tatt: hopp over kodeboksen. Å be en montør skrive
  // en kode som umulig kan sjekkes er å be ham gjøre noe vi VET ikke virker.
  if (!navigator.onLine) {
    const lagret = lesApning(fraUrl);
    // 🕘 Ansatt uten nett: valget står, og innsjekken legges i kø
    if (lagret) import("./bp-oppmote.js").then(O => {
      if (O.rolleFor(fraUrl) === "ansatt") O.visValg(fraUrl, () => apneLagret(lagret)); else apneLagret(lagret);
    }).catch(() => apneLagret(lagret));
  }

  // Ingen Enter-knapp nødvendig: seks tegn skrevet → prøv med en gang
  inp.addEventListener("input", () => {
    inp.value = inp.value.toUpperCase().replace(/[^A-Z2-9]/g, "").slice(0, 6);
    if (inp.value.length === 6 && /^\d{5}$/.test(prosjInp.value)) prøv();
  });
  knapp.addEventListener("click", prøv);
})();


// ---------- 🕐 Historikk (trinn 6): se og åpne tidligere revisjoner ----------
// Koden åpner ALLTID nyeste modell. Gamle revisjoner ligger bak denne knappen,
// arkivert automatisk av Workeren hver gang en ENDRET modell lastes opp.
(function () {
  const btn = $("btnHistorikk");
  if (!btn) return;
  btn.addEventListener("click", async () => {
    const gammelt = $("histPanel");
    if (gammelt) { gammelt.remove(); btn.classList.remove("active"); return; }
    if (!S.lettProsjekt) { varsel(t("Skriv koden først.")); return; }
    let idx = { liste: [] };
    try {
      const r = await fetch("/revisjoner/" + S.lettProsjekt);
      if (r.ok) idx = await r.json();
    } catch (_) {}
    const rader = (idx.liste || []).filter(x => x.fil === S.fileName).reverse();
    const panel = document.createElement("div");
    panel.id = "histPanel";
    panel.innerHTML = "<h3>" + t("Historikk") + " · " + esc(S.fileName || "") + "</h3>";
    const nå = document.createElement("button");
    nå.className = "btn gjeldende";
    nå.textContent = "▶ " + t("Nyeste versjon");
    nå.onclick = () => { panel.remove(); btn.classList.remove("active");
      åpneFraUrl("/modell/" + S.lettProsjekt + "/" + encodeURIComponent(S.fileName) + "?v=" + Date.now()); };
    panel.appendChild(nå);
    if (!rader.length) {
      const p = document.createElement("p");
      p.className = "liten"; p.style.cssText = "display:block !important";
      p.textContent = t("Ingen tidligere revisjoner ennå.");
      panel.appendChild(p);
    }
    rader.forEach(rv => {
      const k = document.createElement("button");
      k.className = "btn";
      const dato = rv.arkivert ? new Date(rv.arkivert).toLocaleString("no-NO", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "";
      k.textContent = t("Revisjon") + " " + rv.rev + (dato ? " · " + dato : "");
      k.onclick = () => { panel.remove(); btn.classList.remove("active");
        åpneFraUrl("/modell/" + S.lettProsjekt + "/rev/" + rv.rev + "/" + encodeURIComponent(S.fileName)); };
      panel.appendChild(k);
      // ⇄ Sammenlign: åpner revisjonen, tar avtrykk, åpner nyeste — endringene
      // fargelegges og listes automatisk (S.onModelLoaded i compare.js)
      const s = document.createElement("button");
      s.className = "btn";
      s.style.cssText = "font-size:12px; opacity:.85";
      s.textContent = "⇄ " + t("Sammenlign med nyeste");
      s.onclick = async () => {
        panel.remove(); btn.classList.remove("active");
        const fil = S.fileName;
        await åpneFraUrl("/modell/" + S.lettProsjekt + "/rev/" + rv.rev + "/" + encodeURIComponent(fil));
        const snap = await snapshotModel();
        if (!snap) { varsel(t("Fikk ikke lest revisjonen for sammenligning.")); return; }
        snap.file = t("Revisjon") + " " + rv.rev;   // må hete noe annet enn nyeste, ellers starter ikke sammenligningen
        S.compareBase = snap;
        await åpneFraUrl("/modell/" + S.lettProsjekt + "/" + encodeURIComponent(fil) + "?v=" + Date.now());
      };
      panel.appendChild(s);
    });
    document.body.appendChild(panel);
    btn.classList.add("active");
  });
})();


// ---------- Service worker (offline) ----------
// DYNAMISK IMPORT MED VILJE, OG DET ER IKKE STIL — DET ER EN RETTELSE.
//
// Denne sto først som en vanlig «import "./sw-reg.js"» øverst. Da fila ikke
// ble med i en push, stoppet HELE modulkjeden: nettleseren nekter å kjøre en
// modul som mangler én av importene sine. Resultatet på byggeplassen var en
// side som så helt normal ut — logo, knapper, kodefelt — men der ingenting
// virket, og der «JavaScript kjører ikke» ble stående fordi lett-main.js aldri
// kom til linja som skjuler den. Montøren tastet koden og ingenting skjedde.
//
// Offline er en BONUS. Det å se modellen er jobben. En bonus som kan ta ned
// jobben er feil koblet, uansett hvor godt den er testet — så nå lastes den
// for seg, etter at alt annet står, og en feil her stopper ingenting.
import("./sw-reg.js").catch(() => {});

// 🩺 Døde fanen under forrige lasting? Vis hvor den stoppet.
sjekkForrigeForsok();
// 🩺 Telefonen kan ta fra oss 3D-grafikken (minne, grafikkdriver). Da blir
// skjermen svart uten et ord — nå får montøren beskjed og feilinfo.
canvas.addEventListener("webglcontextlost", () => {
  visDiagnose("WebGL context lost", "3d", t("3D-grafikken ble stoppet av telefonen."));
});
