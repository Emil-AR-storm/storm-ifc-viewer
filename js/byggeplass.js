// «Byggeplass-lenke»: bygger en lett kopi og laster den opp til Storms
// Cloudflare-lager (R2) gjennom Workeren. Importeres BARE fra main.js –
// bygg.html (lettmodus) laster aldri denne fila.
import { hentQRCode } from "./qr.js";
import { $, S, esc, loadingEl, loadingText } from "./state.js";
import { t } from "./i18n.js";
import { byggLettKopi, lettNavn, lettParametre } from "./lite.js";
import { afterLoad, clearLoadFlag, hentBuffer, loadModel, setLoadFlag } from "./ifc.js";
import { bildeUrl, lastOpp } from "./bilder.js";
import { lagreOgSynk, leggTilImportertMarkering, vaskMarkering } from "./markers.js";
import { tegningNavn } from "./tegninger.js";
import { GRAPH, authHeaders, spTokenSilent } from "./sharepoint.js";
import { materiellForEksport } from "./materiell-vis.js";
import { riggForByggeplass } from "./rigg-vis.js";
import { grupperForEksport } from "./grupper.js";
// 🏗 SW-elementene ut som MONTERINGSINSTRUKS — en ferdig beskrivelse, ikke
// generatoren. Se swForByggeplass i js/veggelement.js for hvorfor.
import { swForByggeplass, takForByggeplass } from "./veggelement.js";
import { FRISTER, TJENESTER } from "./config.js";
import { stopeplanForByggeplass } from "./stopeplan-regn.js";
import { erSjekkBilde } from "./stopesjekk-regn.js";
import { framdriftForByggeplass } from "./framdrift-regn.js";
import { kilderForByggeplass } from "./framdrift-kilde.js";
import { forByggeplass } from "./prosjektinfo-regn.js";
import { varsel } from "./varsel.js";
import * as P from "./publisert-regn.js";
// 🔒 Post 11: kortet (eller Emils admin-nøkkel) erstatter «Opplastingsnøkkel:»-spørsmålet
import { erAdmin, glemAdminNøkkel, krevKort, tilgangsNøkkel } from "./tilgang.js";
import { bekreft, spor } from "./sporsmal.js";
import { nettTimer } from "./synlig.js";
// De nye tekstene fra post 11 er bare på norsk foreløpig (se js/tilgang.js).
const norsk = (s, ...a) => a.reduce((r, v, i) => r.split("{" + i + "}").join(v), s);

// Adressen til Workeren står i config.js, og kan overstyres av oppsett.json i
// SharePoint. Leses gjennom TJENESTER hver gang – verdien kan komme etter at
// denne fila er lastet.

// ---------- Nøkkelen til Worker-en ----------
// 🔒 Post 11 (14.10.2026): Byggeplass-knappen spør ikke lenger om
// «Opplastingsnøkkel». Den bruker enhetskortet fra js/tilgang.js — eller
// ADMIN_TOKEN hvis Emil har limt den inn under Innstillinger → Tilgang →
// Administrator (sessionStorage, som før). tilgangsNøkkel() velger.

// Worker-en svarer 403 av flere grunner. Teksten sier hvilken, og den
// brukeren skal se er en annen enn «feil nøkkel».
async function nektetTekst(r) {
  const tekst = await r.text().catch(() => "");
  if (r.status === 429) return norsk("For mange forsøk. Prøv igjen om en time.");
  // v28.22 (tilgang per rolle): BAS og montør kan ikke opprette nye prosjekter
  if (/opprette nye prosjekter/i.test(tekst)) return t("Du kan ikke opprette nye prosjekter. Be en prosjektleder om å opprette det, eller om å bli lagt til som eier.");
  if (/annen bruker/i.test(tekst)) return norsk("Prosjektet tilhører en annen bruker.") +
    (erAdmin() ? "" : " " + norsk("Er det ditt prosjekt, be administrator legge deg til som eier (Admin → Byggeplass-prosjekter → «+ Eier»)."));
  if (/ikke godkjent/i.test(tekst)) return norsk("Prosjektet ble ikke godkjent av administrator.");
  if (/sperret/i.test(tekst)) return norsk("Kortet ditt er sperret. Ta kontakt for en ny kode.");
  if (erAdmin()) { glemAdminNøkkel(); return norsk("Admin-nøkkelen ble ikke godtatt. Lim den inn på nytt under Innstillinger → Tilgang."); }
  return norsk("Kortet ble ikke godtatt. Lås opp på nytt under Innstillinger → Tilgang.");
}

const btn = $("btnByggeplass");
if (btn) btn.addEventListener("click", async () => {
  if (!S.modelGroup) { varsel(t("Åpne en modell først.")); return; }
  if (S.glbActive) {
    varsel(t("Denne modellen er allerede en lett kopi – åpne originalen (IFC) og prøv igjen."));
    return;
  }
  if (!TJENESTER.worker || TJENESTER.worker.startsWith("FYLL")) {
    varsel(t("Adressen til byggeplass-tjenesten er ikke satt opp. Den står i js/config.js, og kan overstyres i oppsett.json i SharePoint-mappa."));
    return;
  }

  // Prosjektnummer: hentes fra Prosjektinfo, så det bare føres ett sted (mål 1,
  // malkartlegging 12.10). Bare når det mangler der, eller ikke er 5 siffer,
  // spør vi — med Prosjektinfo-nummeret eller sist brukte som forslag.
  let fraInfo = "";
  try { fraInfo = String((S.prosjektInfo && S.prosjektInfo() || {}).nummer || "").replace(/\s+/g, ""); } catch (_) { fraInfo = ""; }
  const prosjekt = /^\d{5}$/.test(fraInfo) ? fraInfo
    : (await spor(t("Prosjektnummer (5 siffer):"),
        fraInfo || localStorage.getItem("storm-bp-prosjekt") || "") || "").trim();
  if (!prosjekt) return;
  if (!/^\d{5}$/.test(prosjekt)) { varsel(t("Prosjektnummeret må være 5 siffer.")); return; }
  localStorage.setItem("storm-bp-prosjekt", prosjekt);

  // 🔒 Kortet eller admin-nøkkelen (se tilgang.js). Finnes ingen av dem,
  // vises kodeboksen — knappen er låst uten kort, så dette er en sikring.
  const token = tilgangsNøkkel();
  if (!token) { krevKort(); return; }
  // Prosjektnavnet følger med, så Emil ser HVA som venter på godkjenning
  let prosjektnavn = "";
  try { prosjektnavn = String((S.prosjektInfo && S.prosjektInfo() || {}).navn || "").trim().slice(0, 80); } catch (_) {}
  // 🏷 Emil 14.10: «20581 Lørenskog» ble opprettet uten navn, fordi Prosjektinfo
  // ikke hadde noe navn. Uten navn spør vi — én gang per prosjektnummer på
  // denne maskinen (huskes), med filnavnet som forslag. Navnet vises i
  // adminpanelet, i Teams-varslene og når et nytt prosjekt venter på godkjenning.
  if (!prosjektnavn) {
    let husket = {};
    try { husket = JSON.parse(localStorage.getItem("storm-bp-navn") || "{}"); } catch (_) {}
    prosjektnavn = String(husket[prosjekt] || "").trim();
    if (!prosjektnavn) {
      const forslag = String(S.fileName || "").replace(/\.(ifc|glb)$/i, "").replace(/[_]+/g, " ").trim().slice(0, 80);
      const svar = await spor(norsk("Prosjektnavn for {0} (vises i adminpanelet og i varslene). Tips: fyll inn navnet under Innstillinger → Prosjektinfo, så slipper du dette spørsmålet:", prosjekt), forslag);
      if (svar === null) return;   // Avbryt = ingen opplasting
      prosjektnavn = svar.trim().slice(0, 80);
      if (!prosjektnavn) { varsel(norsk("Prosjektet må ha et navn.")); return; }
      husket[prosjekt] = prosjektnavn;
      try { localStorage.setItem("storm-bp-navn", JSON.stringify(husket)); } catch (_) {}
    }
  }

  // 🏗 Normalt eller stort prosjekt? Valget BOR HOS WORKEREN (modus.json i
  // prosjektmappa), så det følger prosjektet og ikke maskinen. Finnes det
  // ikke (nytt prosjekt — eller Workeren er ikke deployet med /modus ennå),
  // vises dialogen med de to boksene.
  let modus = "";
  try {
    const mr = await fetch(TJENESTER.worker + "/modus/" + prosjekt, { headers: { "x-token": token } });
    if (mr.ok) modus = ((await mr.json()).modus === "stor") ? "stor" : "normal";
    // 403 er FEIL NØKKEL, ikke «størrelsen er ikke valgt». Sa vi ikke fra her,
    // fikk du størrelsesdialogen, valgte, og opplastingen feilet først et
    // halvt minutt senere med en melding om noe helt annet (Emil 16.09).
    else if (mr.status === 403 || mr.status === 429) {
      varsel(norsk("Prosjekt {0}: ", prosjekt) + await nektetTekst(mr));
      return;
    }
  } catch (_) {}
  if (!modus) {
    modus = await spørModus(prosjekt);
    if (!modus) return;
    await lagreModus(prosjekt, token, modus);
  }

  loadingEl.classList.add("open");
  try {
    // 1) Hent montørenes kvitteringsbilder fra innboksen FØR vi bygger, så den
    //    ferske markerings-JSON-en får med seg de nye etter-bildene
    loadingText.textContent = t("Henter kvitteringer fra byggeplassen …");
    const antallInn = await hentInnboks(prosjekt, token);

    // 2) Bygg og last opp modellen. Stort prosjekt: modellen lastes først om
    //    i lav kvalitet med de tøffe verdiene (0,5 m / 5 kanter) — det er ved
    //    PARSING rørene får kantene sine, så å bygge fra full kvalitet ville
    //    beholdt all rundingen og hele gevinsten var borte.
    let { bytes, ids, utelatt } = await byggMedModus(modus);

    // Cloudflare tar imot ~100 MB per opplasting. Er kopien over grensa i et
    // normalt prosjekt, tilbys bytte til stort prosjekt PÅ FLEKKEN — valget
    // lagres, modellen lastes om og kopien bygges på nytt i samme trykk.
    const GRENSE = 95 * 1048576;
    if (bytes.byteLength > GRENSE && modus !== "stor" &&
        await bekreft(t("Kopien ble {0} MB — for stor til å laste opp (taket er ~100 MB). Bytte prosjektet til «Stort prosjekt» og bygge på nytt nå?", (bytes.byteLength / 1048576).toFixed(0)))) {
      modus = "stor";
      await lagreModus(prosjekt, token, "stor");
      ({ bytes, ids, utelatt } = await byggMedModus("stor"));
    }
    if (bytes.byteLength > GRENSE) {
      throw new Error(t("Kopien er fortsatt {0} MB — over opplastingstaket på ~100 MB.", (bytes.byteLength / 1048576).toFixed(0)));
    }
    loadingText.textContent = t("Laster opp …");
    const fil = lettNavn(S.fileName);
    // SHA-256 av innholdet: er modellen uendret siden sist, lager Workeren
    // IKKE en ny revisjon (og slipper å skrive fila på nytt)
    const hashBuf = await crypto.subtle.digest("SHA-256", bytes);
    const hash = [...new Uint8Array(hashBuf)].map(b => b.toString(16).padStart(2, "0")).join("");
    const r = await fetch(TJENESTER.worker + "/last-opp?fil=" + encodeURIComponent(fil), {
      method: "PUT",
      headers: {
        "content-type": "model/gltf-binary",
        "x-prosjekt": prosjekt,
        "x-prosjektnavn": encodeURIComponent(prosjektnavn),
        "x-token": token,
        "x-innhold-hash": hash
      },
      body: bytes
    });
    if (r.status === 403 || r.status === 429) throw new Error(await nektetTekst(r));
    if (!r.ok) throw new Error("HTTP " + r.status + ": " + (await r.text()).slice(0, 200));
    const uendret = (await r.text()).startsWith("UENDRET");
    huskProsjektFor(fil, prosjekt);   // den røde telleren vet nå hvilket prosjekt modellen hører til

    // 3) + 4) Markeringsfila og bildene (felles med «Hent nå», se lastOppMarkeringsfil)
    const { vaskede, bildeteller } = await lastOppMarkeringsfil(prosjekt, token, fil);

    loadingText.textContent = t("Laster opp arbeidstegningene …");
    const antTegninger = await lastOppTegninger(prosjekt, token);

    // 🔒 Post 11: godkjent? montørkode? Venter et nytt prosjekt fra et
    // eksternt kort på Emils godkjenning, er modellen lastet opp, men det
    // lages ingen montørkode og ingen QR ennå.
    const mk = await montørkode(prosjekt, prosjektnavn, token);
    if (mk.venter) {
      varsel(norsk("Prosjekt {0} er lastet opp og venter på godkjenning. Når det er godkjent, trykker du Publiser Byggeplass igjen og får montørkoden og QR-koden.", prosjekt));
      oppdaterBadge();
      return;
    }
    await visQr(prosjekt, fil, ids.size, vaskede.length, bildeteller, antallInn, antTegninger, uendret, grupperForEksport().length, mk.kode);
    oppdaterBadge();   // innboksen er tømt nå — telleren skal bort
  } catch (err) {
    console.error(err);
    varsel(t("Opplastingen feilet: ") + err.message);
  } finally {
    loadingEl.classList.remove("open");
  }
});


// Markeringene slik montøren ser dem (vasket). Egen funksjon, så «ikke
// publisert»-tellingen (forslag 2A) regner på nøyaktig det samme.
function vaskMarkeringerForBygg() {
  // ☑ Sjekkliste-markeringene går IKKE med til R2: montørkoden skal ikke se dem, og
  // ansattkoden henter dem rett fra SharePoint gjennom Workeren (/bp/sjekklister).
  return (S.comments || []).filter(c => c.type !== "sjekkliste").map(c => ({
    id: c.id, text: c.text || "", author: c.author || "", date: c.date || "",
    // J4: endret/endretAv MÅ være med. Uten dem leser montøren en omskrevet
    // avvikstekst under opprinnelig forfatter og dato, og tror han leser det
    // som ble skrevet i går. (Til forskjell fra eier og frist er dette ikke
    // noe vi holder igjen med vilje – det manglet.)
    endret: c.endret || "", endretAv: c.endretAv || "",
    // FRIST er nå med. Eier og Planner-kobling holdes fortsatt igjen med
    // vilje — montøren skal ikke se hvem som har ansvaret internt. Men
    // fristen er den ene opplysningen som avgjør hva han gjør NÅ, og den lå
    // ferdig utfylt og ble stoppet på veien ut. Uten den ser byggeplassen
    // grå ringer på alt.
    due: c.due || "",
    // 🎨 Egen farge følger med: montøren skal se samme farge som kontoret.
    farge: c.farge || "",
    status: c.status || "Åpen", x: c.x, y: c.y, z: c.z,
    // ⭕▭ Emil 03.11: «markeringsboksen/-sirkelen kommer opp på kontoret,
    // men ikke på byggeplassen». Området ble holdt igjen her — uten grunn.
    // Byggeplass-siden vasker og tegner det allerede (vaskMarkering/addOmradeMesh).
    omrade: c.omrade || undefined,
    bilder: c.bilder || [], bilderEtter: c.bilderEtter || [], lyd: c.lyd || [],
    // kommentartråden og tegnings-HENVISNINGENE er med nå (trinn 5b) —
    // eier, frist og Planner-kobling holdes fortsatt igjen
    svar: (c.svar || []).map(s => ({ id: s.id, tekst: s.tekst, forfatter: s.forfatter, dato: s.dato, endret: s.endret || "" })),
    // html-flagget MÅ med: uten det prøver mobilen å åpne tegningskatalogen
    // som PDF (.pdf-navnet i R2) og får «ikke lastet opp» (Emils bilde 25.08)
    tegninger: (c.tegninger || []).map(v => ({ fil: v.fil, itemId: v.itemId, side: v.side, storrelse: v.storrelse, html: v.html === true }))
  }));
}

// ---------- Markeringsfila ut (delt mellom Publiser og «Hent nå») ----------
// Alt montørene leser utenom selve modellen: markeringene (vasket), materiell,
// SW, tak, rigg, terreng, støpeplan, framdrift, ferdigmeldinger, prosjektinfo
// og vær — pluss bildene på markeringene. Skilt ut fra Publiser 03.11
// (forslag 3A): «Hent nå» henter innboksen og skriver denne fila på nytt UTEN
// å bygge og laste opp modellen, så montørens nye markering ikke forsvinner
// fra telefonen når kontoret har tatt den inn.
async function lastOppMarkeringsfil(prosjekt, token, fil) {
  // 3) Markeringene, VASKET: eier, frist, Planner-kobling, svar og tegninger
  //    holdes igjen med vilje — montøren skal se hva som skal gjøres, ikke
  //    hvem som har ansvaret internt eller hva som ligger i Teams
  loadingText.textContent = t("Laster opp markeringene …");
  const vaskede = vaskMarkeringerForBygg();
  // FORMAT 2: fila var tidligere en naken array. Nå er den et objekt, fordi
  // fristgrensene må følge med ut til byggeplassen (ringen rundt markeringen
  // trenger dem) — og fordi Workerens morgenvarsel skal lese SAMME fil og
  // SAMME grenser. Ett regnestykke, ett sted, ingen drift mellom modell og
  // varsel.
  //
  // All lesing tåler begge former (se lastLettMarkeringer i markers.js).
  // Rull ALLTID ut lesingen før skrivingen — ellers står byggeplassen med en
  // fil den ikke forstår til neste push.
  // ⛰ Terrenget (Emil 30.09): krympet grid i JSON-en, kartet som eget bilde.
  // Kartet får et navn etter innholdet (SHA-256), så en uendret tomt gir
  // samme navn — telefonen har det allerede i hurtigbufferen og henter
  // ingenting. Feiler noe her, publiseres alt annet likevel.
  let terrengUt = null;
  try {
    const ter = S.terrengForByggeplass ? await S.terrengForByggeplass() : null;
    if (ter && ter.data) {
      terrengUt = ter.data;
      if (ter.kartBlob) {
        const bytes = await ter.kartBlob.arrayBuffer();
        const h = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)))
          .slice(0, 8).map(b => b.toString(16).padStart(2, "0")).join("");
        const kartNavn = "terreng-" + h + ".jpg";
        const kr = await fetch(TJENESTER.worker + "/last-opp?fil=" + encodeURIComponent(kartNavn) + "&mappe=bilder", {
          method: "PUT",
          headers: { "content-type": "image/jpeg", "x-prosjekt": prosjekt, "x-token": token },
          body: ter.kartBlob
        });
        if (kr.ok) terrengUt.kart = kartNavn;
      }
    }
  } catch (err) {
    console.warn("Terrenget ble ikke med ut:", err);
    terrengUt = null;
  }

  // 📅 Framdriftsplanen (trinn 6) og hvilke monterte objekter bunkene er
  // levert til — bygg.html har ikke SW-generatoren som vet det.
  let framdriftKilder = {};
  try { framdriftKilder = await kilderForByggeplass(S.framdrift || []); }
  catch (err) { console.warn("Bunkenes koblinger ble ikke med ut:", err); }

  const mr = await fetch(TJENESTER.worker + "/last-opp?fil=" + encodeURIComponent(fil + ".markeringer.json"), {
    method: "PUT",
    headers: { "content-type": "application/json", "x-prosjekt": prosjekt, "x-token": token },
    body: JSON.stringify({
      versjon: 2,
      grenser: { gul: FRISTER.gul, rod: FRISTER.rod },
      markeringer: vaskede,
      // 📦 materiell-objektene følger med ut, vasket. Gamle lesere ser bort
      // fra feltet; nye tegner leveransene der de skal ligge.
      materiell: materiellForEksport(),
      grupper: grupperForEksport(),
      // 🏗 SW-oppsettet: hvor hvert veggelement skal stå, med SW-nummeret.
      // Gamle lesere ser bort fra feltet; bygg.html tegner det (js/sw-lett.js).
      sw: swForByggeplass(),
      // 🏠 Takplatene fra tak-generatoren, som omriss (tak-lett.js tegner dem)
      tak: (() => { try { return takForByggeplass(); } catch (err) { console.warn("Takplatene ble ikke med ut:", err); return null; } })(),
      // 🏕 Riggen: objektene og hvor bygget sto på tomta sist (referansen),
      // så bygg.html kan tegne dem rundt bygget uten terrenget.
      rigg: riggForByggeplass(),
      // ⛰ Terrenget: null når det ikke er hentet (eller er skjult) på
      // kontoret. Gamle lesere ser bort fra feltet.
      terreng: terrengUt,
      // 🧱 Støpeplanen (trinn 5): etappene med elementer, felt og datoer.
      // bygg.html farger betongen og viser tidslinjen (stopeplan-lett.js).
      stopeplan: stopeplanForByggeplass(S.stopeplan || []),
      // 📅 Framdriftsplanen (trinn 6): trinnene med objekter og datoer.
      // bygg.html viser glideren (framdrift-lett.js). Gamle lesere ser bort fra feltet.
      framdrift: framdriftForByggeplass(S.framdrift || []),
      // 📊 Det som er ferdigmeldt (runde 10b): telefonen farger det grønt
      ferdig: S.ferdigForByggeplass ? S.ferdigForByggeplass() : [],
      // …og kontorets tall, så telefonen viser samme prosent som Rapport-fanen
      ferdigStatus: S.ferdigStatusForByggeplass ? await S.ferdigStatusForByggeplass() : null,
      framdriftKilder,
      // 🗂 Prosjektinfo (navn, nummer, adresse og posisjonen) og 🌦 værvalgene:
      // bygg.html viser været i Framdriftsplan. Gamle lesere ser bort fra feltene.
      prosjektInfo: forByggeplass(S.prosjektInfo ? S.prosjektInfo() : null),
      vaer: S.vaerForByggeplass ? S.vaerForByggeplass() : null
    })
  });
  // Kom ikke fila fram, er det ingen vits i å si «hentet» — montøren ser
  // fortsatt det gamle. (Før ble svaret ikke sjekket i det hele tatt.)
  if (mr && mr.ok === false) {
    if (mr.status === 403 || mr.status === 429) throw new Error(await nektetTekst(mr));
    throw new Error(t("Markeringene kom ikke fram (HTTP {0}).", mr.status));
  }
  // 🟡 2A: dette har montørene nå — den gule telleren regner fra her
  lagrePublisert(fil);
  tegnTellere();

  // 4) Bildene på markeringene, så montøren ser dem (hentes fra SharePoint her,
  //    hvor vi ER innlogget, og legges i R2). Feiler ett bilde, fortsetter resten.
  let bildeteller = 0;
  for (const c of vaskede) {
    for (const navn of [...c.bilder, ...c.bilderEtter]) {
      try {
        const url = await bildeUrl(navn);
        if (!url) continue;
        const blob = await (await fetch(url)).blob();
        const br = await fetch(TJENESTER.worker + "/last-opp?fil=" + encodeURIComponent(navn) + "&mappe=bilder", {
          method: "PUT",
          headers: { "content-type": "image/jpeg", "x-prosjekt": prosjekt, "x-token": token },
          body: blob
        });
        if (br.ok) bildeteller++;
      } catch (_) {}
    }
  }
  return { vaskede, bildeteller };
}

// ---------- 🏗 Normalt / stort prosjekt ----------

// ---------- 🔒 Montørkoden (post 11) ----------
// Fram til 14.10 laget Emil montørkoden selv i konsollen (POST /ny-kode).
// Nå lager knappen den første gang et GODKJENT prosjekt publiseres, og viser
// den ÉN gang på QR-kortet. Finnes koden fra før, røres den ikke — en ny kode
// ville gjort QR-plakaten på brakkeveggen ubrukelig.
// Svar: { venter: true } | { kode: "K7M4XP" } | {} (koden finnes, eller eldre Worker)
async function montørkode(prosjekt, navn, token) {
  try {
    const s = await fetch(TJENESTER.worker + "/kort/prosjekt/" + prosjekt, { headers: { "x-token": token } });
    if (!s.ok) return {};   // eldre Worker uten ruta — oppfør deg som før
    const st = await s.json();
    if (st.status === "venter") return { venter: true };
    if (st.harKode) return {};
    return await nyMontørkode(prosjekt, navn, token);
  } catch (_) { return {}; }
}

async function nyMontørkode(prosjekt, navn, token) {
  const r = await fetch(TJENESTER.worker + "/ny-kode", {
    method: "POST",
    headers: { "content-type": "application/json", "x-token": token },
    body: JSON.stringify({ prosjekt, navn })
  });
  if (r.status === 202) return { venter: true };
  if (!r.ok) throw new Error(await nektetTekst(r));
  return { kode: (await r.json()).kode };
}

async function lagreModus(prosjekt, token, modus) {
  try {
    await fetch(TJENESTER.worker + "/last-opp?fil=modus.json", {
      method: "PUT",
      headers: { "content-type": "application/json", "x-prosjekt": prosjekt, "x-token": token },
      body: JSON.stringify({ modus, valgt: new Date().toISOString() })
    });
  } catch (_) {}   // får vi ikke lagret, spørres det bare på nytt neste gang
}

// Dialogen med de to boksene — vises én gang per prosjekt.
//
// OVERSKRIFTEN SA «Nytt prosjekt», OG DET VAR FEIL. Dialogen kommer hver gang
// prosjektet ikke har en modus.json — og det har ingen av prosjektene som ble
// laget FØR størrelsesvalget fantes. Emil leste den som «du er i ferd med å
// opprette et nytt prosjekt», avbrøt, og lette etter feilen i modellnavnet
// (16.09). Ingenting opprettes her: opplastingen går til prosjektnummeret du
// allerede har skrevet, uansett hva du svarer.
function spørModus(prosjekt) {
  return new Promise((res) => {
    const el = document.createElement("div");
    el.id = "bpModus";
    el.style.cssText = "position:fixed;inset:0;background:rgba(0,0,0,.55);z-index:60;display:flex;align-items:center;justify-content:center";
    el.innerHTML =
      '<div style="background:var(--panel);border:1px solid var(--border);border-radius:12px;padding:18px;max-width:540px;width:92%">' +
      '<h3 style="margin:0 0 6px">' + t("Hvor stor er modellen i prosjekt {0}?", esc(String(prosjekt || ""))) + "</h3>" +
      '<p style="color:var(--muted);font-size:12px;margin:0 0 12px">' + t("Dette oppretter ingenting — opplastingen går til prosjektet du skrev inn. Spørsmålet kommer én gang per prosjekt, og svaret lagres på prosjektet.") + "</p>" +
      '<div style="display:flex;gap:10px">' +
      '<button id="bpNormal" style="flex:1;padding:14px 10px;border-radius:10px;text-align:left"><b>' + t("Normalt prosjekt") + "</b><br>" +
      '<span style="font-size:11px;color:var(--muted)">' + t("Som i dag — vanlig detaljnivå i byggeplass-kopien.") + "</span></button>" +
      '<button id="bpStor" style="flex:1;padding:14px 10px;border-radius:10px;text-align:left"><b>' + t("Stort prosjekt") + "</b><br>" +
      '<span style="font-size:11px;color:var(--muted)">' + t("For modeller på 200 MB+: småting under 0,5 m utelates og rør får 5 kanter, så kopien lar seg bygge og laste ned.") + "</span></button>" +
      "</div>" +
      '<div style="text-align:right;margin-top:10px"><button id="bpModusAvbryt">' + t("Avbryt") + "</button></div></div>";
    document.body.appendChild(el);
    const ferdig = (v) => { el.remove(); res(v); };
    el.querySelector("#bpNormal").onclick = () => ferdig("normal");
    el.querySelector("#bpStor").onclick = () => ferdig("stor");
    el.querySelector("#bpModusAvbryt").onclick = () => ferdig(null);
  });
}

// Bygger kopien etter modusens parametre. Stort prosjekt: står ikke modellen
// alt i lav kvalitet MED de tøffe verdiene, lastes den om først (samme
// mekanikk som 🪶-knappen). Overstyringen nullstilles etterpå, så en senere
// manuell omlasting av en ANNEN modell ikke arver stort-verdiene.
async function byggMedModus(modus) {
  const p = lettParametre(modus);
  if (modus === "stor") {
    const brukt = S.lettParametreBrukt || {};
    if (!brukt.light || brukt.minst !== p.minst || brukt.sirkel !== p.sirkel) {
      loadingText.textContent = t("Stort prosjekt: laster modellen på nytt med redusert kvalitet …");
      S.lettOverstyr = { minst: p.minst, sirkel: p.sirkel };
      S.lightMode = true;
      const bl = $("btnLight");
      if (bl) bl.classList.add("active");
      try {
        setLoadFlag(Object.assign({}, S.lastLoadInfo || { name: S.fileName }, { light: true }));
        const buf = await hentBuffer();
        if (!buf) throw new Error(t("Fant ikke modellfilen igjen – åpne den på nytt"));
        await loadModel(buf);
        // AFTERLOAD ER IKKE VALGFRITT: loadModel nullstiller modelltilstanden
        // (markeringer, materiell, grupper), og afterLoad er den som leser alt
        // tilbake fra lager. Uten dette kallet pakket Byggeplass-knappen en
        // JSON med 0 markeringer og 0 grupper etter stort prosjekt-omlastingen
        // — det var Emils «Heissjakt forsvinner»-feil 26.08.
        afterLoad();
        clearLoadFlag();
      } finally {
        S.lettOverstyr = null;
      }
    }
    return byggLettKopi((txt) => { loadingText.textContent = txt; }, { minst: p.minst, weld: p.weld });
  }
  return byggLettKopi((txt) => { loadingText.textContent = txt; });
}

// ---------- Rød teller: er det noe nytt fra byggeplassen? ----------
// Prosjektlederen skal ikke måtte GJETTE at innboksen har innhold. Ved åpning
// og hvert minutt sjekkes innboksen for modellen som er åpen, og Byggeplass-
// knappen får en rød teller. Trykk på knappen henter som vanlig alt hjem.
function huskProsjektFor(fil, prosjekt) {
  try {
    const m = JSON.parse(localStorage.getItem("storm-bp-kart") || "{}");
    m[fil] = prosjekt;
    localStorage.setItem("storm-bp-kart", JSON.stringify(m));
  } catch (_) {}
}

function prosjektFor(fil) {
  try { return (JSON.parse(localStorage.getItem("storm-bp-kart") || "{}"))[fil] || ""; } catch (_) { return ""; }
}
// 📅 Steg 7: framdrift.js sender planen til byggeplassen selv – samme nummer
S.bpProsjektFor = (modell) => prosjektFor(lettNavn(modell || ""));

async function oppdaterBadge() {
  if (!btn) return;
  const prosjekt = prosjektFor(lettNavn(S.fileName || ""));
  const token = tilgangsNøkkel();
  let antall = 0;
  if (prosjekt && token) {
    try {
      const r = await fetch(TJENESTER.worker + "/innboks/" + prosjekt, { headers: { "x-token": token } });
      // teller bare selve innholdet — ikke sidekortene (.jpg.json)
      if (r.ok) antall = (await r.json()).filter(n => /\.(jpg|m4a|webm)$/i.test(n) || /^h-.*\.json$/.test(n)).length;
    } catch (_) {}
  }
  sisteRodt = antall;
  tegnTellere();
}

// 🔴 + 🟡 Tellerne på Publiser Byggeplass (forslag 3A og 2A, Emil 03.11).
// Rødt = nytt FRA byggeplassen (innboksen). Gult = endret på kontoret og
// ikke sendt UT ennå. Begge åpner SAMME boks (visInnboksBoks), så det aldri
// står to bokser oppå hverandre — Emils krav 03.11.
let sisteRodt = 0;
function teller(klasse, tall, farge, tekstfarge, tittel) {
  let b = btn.querySelector("." + klasse);
  if (!tall) { if (b) b.remove(); return; }
  if (!b) {
    b = document.createElement("span");
    b.className = klasse + " bp-teller";
    b.style.cssText = "background:" + farge + ";color:" + tekstfarge + ";border-radius:9px;padding:0 6px;font-size:11px;margin-left:" + (klasse === "bp-badge" ? 6 : 4) + "px;font-weight:700";
    b.setAttribute("role", "button");
    b.tabIndex = 0;
    const apne = (e) => { e.stopPropagation(); e.preventDefault(); visInnboksBoks(); };
    b.addEventListener("click", apne);
    b.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") apne(e); });
    // rød først, gul etter
    if (klasse === "bp-badge") btn.insertBefore(b, btn.querySelector(".bp-ikke")); else btn.appendChild(b);
  }
  b.textContent = tall;
  b.title = tittel;
}
function tegnTellere() {
  if (!btn) return;
  const ip = ikkePublisert();
  teller("bp-badge", sisteRodt, "#ef4444", "#fff", t("Se hva som har kommet, og hent det inn"));
  teller("bp-ikke", ip ? ip.sum : 0, "#f59e0b", "#111", ip ? t("{0} endringer på kontoret er ikke sendt ut til byggeplassen", ip.sum) : "");
  const deler = [];
  if (sisteRodt) deler.push(sisteRodt + " " + t("nye ting fra byggeplassen – trykk på den røde telleren for å hente dem inn"));
  if (ip && ip.sum) deler.push(t("{0} endringer på kontoret er ikke sendt ut til byggeplassen", ip.sum));
  if (!btn.dataset.stdTittel) btn.dataset.stdTittel = btn.dataset.noTitle || btn.getAttribute("title") || "";
  btn.title = deler.join(" · ") || t(btn.dataset.stdTittel);
}

// ---------- 🟡 Ikke publisert (forslag 2A) ----------
// Det montørene leser utenom selve modellen, per kategori — samme funksjoner
// som markeringsfila bygges av. Terreng og vær er ikke med: terrenget lager
// et kartbilde for å bli regnet ut, og været hentes fra nett.
function kategorierNaa() {
  const prov = (f) => { try { return f(); } catch (_) { return null; } };
  return {
    "Markeringer": prov(vaskMarkeringerForBygg),
    "Materiell": prov(materiellForEksport),
    "Grupper": prov(grupperForEksport),
    "SW-elementer": prov(swForByggeplass),
    "Takplater": prov(takForByggeplass),
    "Rigg": prov(() => riggForByggeplass().objekter),
    "Støpeplan": prov(() => stopeplanForByggeplass(S.stopeplan || [])),
    "Framdriftsplan": prov(() => framdriftForByggeplass(S.framdrift || [])),
    "Ferdigmeldinger": prov(() => (S.ferdigForByggeplass ? S.ferdigForByggeplass() : [])),
    "Prosjektinfo": prov(() => forByggeplass(S.prosjektInfo ? S.prosjektInfo() : null))
  };
}
const pubNokkel = (fil) => "storm-bp-publisert::" + fil;
function lagrePublisert(fil) {
  try {
    localStorage.setItem(pubNokkel(fil), JSON.stringify({ tid: new Date().toISOString(), av: ((S.innloggetNavn && S.innloggetNavn()) || ""), avtrykk: P.avtrykk(kategorierNaa()) }));
  } catch (_) {}
}
// → { sum, per: { kategori: antall }, tid, av } — eller null når modellen
// aldri er publisert fra denne PC-en (da vet vi ikke hva montørene har).
export function ikkePublisert() {
  if (!S.modelGroup) return null;
  const fil = lettNavn(S.fileName || "");
  let lagret = null;
  try { lagret = JSON.parse(localStorage.getItem(pubNokkel(fil)) || "null"); } catch (_) { lagret = null; }
  if (!lagret || !lagret.avtrykk) return null;
  const per = P.forskjell(lagret.avtrykk, P.avtrykk(kategorierNaa()));
  return { sum: P.sum(per), per, tid: lagret.tid || "", av: lagret.av || "" };
}
S.byggeplassIkkePublisert = ikkePublisert;
// Gul teller: hvert 15. sekund, og når fanen kommer fram igjen
setInterval(tegnTellere, 15000);
if (typeof document !== "undefined") document.addEventListener("visibilitychange", () => { if (!document.hidden) tegnTellere(); });

// ---------- 🔴 «Nytt fra byggeplassen» (forslag 3A, 03.11) ----------
// Hva ligger i innboksen? Bilder og talemeldinger telles på navnet; hendelsene
// (h-….json) må leses for å vite om de er markeringer, kommentarer,
// ferdigmeldinger eller sjekklister. De er små, og vi leser maks 40.
export function tellInnboks(navn, hendelser) {
  const ut = { bilder: 0, lyd: 0, markeringer: 0, kommentarer: 0, ferdig: 0, sjekk: 0, annet: 0 };
  for (const n of navn || []) {
    if (/\.json$/i.test(n) && !/^h-/.test(n)) continue;          // sidekort
    if (/\.jpg$/i.test(n)) ut.bilder++;
    else if (/\.(m4a|webm)$/i.test(n)) ut.lyd++;
  }
  for (const h of hendelser || []) {
    const ty = h && h.type;
    if (ty === "ny-markering") ut.markeringer++;
    else if (ty === "svar") ut.kommentarer++;
    else if (ty === "ferdig") ut.ferdig += Array.isArray(h.meldinger) ? Math.max(1, h.meldinger.length) : 1;
    else if (ty === "sjekkliste") ut.sjekk++;
    else ut.annet++;
  }
  return ut;
}
export const INNBOKS_RADER = [
  ["bilder", "Bilder"], ["lyd", "Talemeldinger"], ["markeringer", "Nye markeringer"],
  ["kommentarer", "Kommentarer"], ["ferdig", "Ferdigmeldinger"], ["sjekk", "Sjekklister før støp"], ["annet", "Annet"]
];

function lukkInnboksBoks() {
  const g = $("bpInnboks");
  if (g) g.remove();
  document.removeEventListener("pointerdown", utenforInnboks, true);
}
function utenforInnboks(e) {
  const g = $("bpInnboks");
  if (g && !g.contains(e.target) && !(e.target.closest && e.target.closest(".bp-teller"))) lukkInnboksBoks();
}

async function visInnboksBoks() {
  if ($("bpInnboks")) { lukkInnboksBoks(); return; }
  const prosjekt = prosjektFor(lettNavn(S.fileName || ""));
  const token = tilgangsNøkkel();
  if (!prosjekt) return;
  const boks = document.createElement("div");
  boks.id = "bpInnboks";
  boks.className = "bp-innboks";
  boks.setAttribute("role", "dialog");
  boks.innerHTML = '<b class="bp-innboks-tittel">' + esc(t("Nytt fra byggeplassen")) + '</b><p class="bp-innboks-hjelp">' + esc(t("Leser innboksen …")) + "</p>";
  document.body.appendChild(boks);
  plasserInnboksBoks(boks);
  document.addEventListener("pointerdown", utenforInnboks, true);

  let navn = [], hendelser = [];
  if (token) try {
    const r = await fetch(TJENESTER.worker + "/innboks/" + prosjekt, { headers: { "x-token": token } });
    if (r.ok) navn = await r.json();
    for (const n of navn.filter(x => /^h-.*\.json$/.test(x)).slice(0, 40)) {
      try {
        const hr = await fetch(TJENESTER.worker + "/innboks/" + prosjekt + "/" + encodeURIComponent(n), { headers: { "x-token": token } });
        if (hr.ok) hendelser.push(await hr.json());
      } catch (_) {}
    }
  } catch (_) {}
  if (!boks.isConnected) return;
  const tall = tellInnboks(navn, hendelser);
  const rader = INNBOKS_RADER.filter(([k]) => tall[k]);
  const rodt = rader.reduce((s2, [k]) => s2 + tall[k], 0);
  // Telleren på knappen viser samme tall som boksen
  if (token && rodt !== sisteRodt) { sisteRodt = rodt; tegnTellere(); }
  const ip = ikkePublisert();
  const gult = ip ? ip.sum : 0;
  const merke = (n, farge, tekst) => '<span class="bp-merke" style="background:' + farge + ";color:" + tekst + '">' + n + "</span>";
  let h = '<b class="bp-innboks-tittel">' + (rodt ? merke(rodt, "#ef4444", "#fff") + " " : "") + esc(t("Nytt fra byggeplassen")) + "</b>" +
    (rader.length
      ? '<ul class="bp-innboks-liste">' + rader.map(([k, n]) => "<li><span>" + esc(t(n)) + "</span><b>" + tall[k] + "</b></li>").join("") + "</ul>"
      : '<p class="bp-innboks-hjelp">' + esc(t("Innboksen er tom.")) + "</p>");
  // 🟡 2A: det kontoret ikke har sendt ut
  h += '<b class="bp-innboks-tittel" style="margin-top:10px">' + (gult ? merke(gult, "#f59e0b", "#111") + " " : "") + esc(t("Ikke sendt ut fra kontoret")) + "</b>";
  if (!ip) h += '<p class="bp-innboks-hjelp">' + esc(t("Ikke publisert fra denne PC-en ennå — tellingen starter etter neste publisering.")) + "</p>";
  else if (!gult) h += '<p class="bp-innboks-hjelp">' + esc(t("Alt er sendt ut.")) + "</p>";
  else h += '<ul class="bp-innboks-liste gul">' + Object.entries(ip.per).map(([k, n]) => "<li><span>" + esc(t(k)) + "</span><b>" + n + "</b></li>").join("") + "</ul>";
  const hovedTekst = rodt && gult ? t("Hent og send ({0})", rodt + gult) : rodt ? t("Hent nå") : t("Send ut ({0})", gult);
  h += '<div class="bp-innboks-knapper"><button type="button" data-bp="publiser">' + esc(t("Publiser alt (ny modell) …")) + "</button>" +
    '<button type="button" class="primary" data-bp="hent"' + (rodt || gult ? "" : " disabled") + ">" + esc(hovedTekst) + "</button></div>" +
    '<p class="bp-innboks-hjelp">' + esc(t("Tar inn det nye fra byggeplassen og sender kontorets endringer ut — uten å bygge modellen på nytt.")) +
    (ip && ip.tid ? " " + esc(t("Sist publisert {0}.", new Date(ip.tid).toLocaleString("no-NO", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }))) : "") + "</p>";
  boks.innerHTML = h;
  plasserInnboksBoks(boks);
  boks.querySelector('[data-bp="publiser"]').onclick = () => { lukkInnboksBoks(); if (btn) btn.click(); };
  boks.querySelector('[data-bp="hent"]').onclick = () => { lukkInnboksBoks(); hentFraByggeplassen(); };
  const hentKnapp = boks.querySelector('[data-bp="hent"]');
  try { (hentKnapp.disabled ? boks.querySelector('[data-bp="publiser"]') : hentKnapp).focus({ preventScroll: true }); } catch (_) {}
}

function plasserInnboksBoks(boks) {
  const b = btn && (btn.querySelector(".bp-badge") || btn.querySelector(".bp-ikke"));
  const r = (b || btn) ? (b || btn).getBoundingClientRect() : { left: 20, bottom: 60 };
  const bredde = Math.min(320, (window.innerWidth || 400) - 16);
  boks.style.width = bredde + "px";
  boks.style.left = Math.max(8, Math.min(r.left - 30, (window.innerWidth || 400) - bredde - 8)) + "px";
  boks.style.top = (r.bottom + 10) + "px";
}

// Hent nå: innboksen inn, markeringsfila ut — modellen røres ikke.
export async function hentFraByggeplassen() {
  if (!S.modelGroup) { varsel(t("Åpne en modell først.")); return null; }
  if (S.glbActive) { varsel(t("Denne modellen er allerede en lett kopi – åpne originalen (IFC) og prøv igjen.")); return null; }
  const fil = lettNavn(S.fileName || "");
  const prosjekt = prosjektFor(fil);
  const token = tilgangsNøkkel();
  if (!prosjekt) { varsel(t("Modellen er ikke publisert til byggeplassen fra denne PC-en ennå. Trykk Publiser Byggeplass først.")); return null; }
  if (!token) { krevKort(); return null; }
  loadingEl.classList.add("open");
  try {
    loadingText.textContent = t("Henter fra byggeplassen …");
    const antallInn = await hentInnboks(prosjekt, token);
    loadingText.textContent = t("Laster opp markeringene …");
    await lastOppMarkeringsfil(prosjekt, token, fil);
    varsel(antallInn
      ? t("Hentet {0} nye ting fra byggeplassen. Montørene ser dem nå.", antallInn)
      : t("Sendt ut — byggeplassen har det samme som kontoret nå."),
      antallInn ? { vis: sisteNye.slice(), visTekst: t("Vis") } : undefined);
    return antallInn;
  } catch (err) {
    console.error(err);
    varsel(t("Hentingen feilet: ") + err.message);
    return null;
  } finally {
    loadingEl.classList.remove("open");
    oppdaterBadge();
  }
}
S.hentFraByggeplassen = hentFraByggeplassen;
setTimeout(oppdaterBadge, 4000);      // like etter oppstart (modellen kan alt være åpen)
nettTimer(oppdaterBadge, 60000);     // og hvert minutt (O3: ikke når fanen er skjult)

// ---------- Innboksen (trinn 5) ----------
// Montørenes kvitteringsbilder ligger i R2 til noen med nøkkelen henter dem.
// Hvert bilde: lastes ned → skrives til Storms SharePoint (vi er innlogget her)
// → henges på riktig markering som etter-bilde → slettes fra innboksen.
// Filnavnet koder markerings-ID-en (bildeNavn i bilder.js), så vi vet hvor det hører til.
// Eldre enn en uke? Brukes til å rydde innboks-poster ingen modell vil kjennes
// ved. Uten tidsstempel regnes posten som fersk – vi sletter aldri i blinde.
const UKE_MS = 7 * 24 * 3600 * 1000;
function gammel(iso) {
  const t = Date.parse(iso || "");
  return isFinite(t) && (Date.now() - t) > UKE_MS;
}

// 👁 Det som kom inn sist (forslag 10A): linjene bak «Vis» i beskjeden
let sisteNye = [];
const kortTekst = (s) => { const x = String(s || "").replace(/\s+/g, " ").trim(); return x.length > 40 ? x.slice(0, 40) + "…" : x; };
const visM = (id) => () => { if (S.visMarkering) S.visMarkering(id); };
async function hentInnboks(prosjekt, token) {
  let inn = 0;
  sisteNye = [];
  const hent = (navn) => fetch(TJENESTER.worker + "/innboks/" + prosjekt + "/" + encodeURIComponent(navn), { headers: { "x-token": token } });
  const slett = (navn) => fetch(TJENESTER.worker + "/innboks/" + prosjekt + "/" + encodeURIComponent(navn), { method: "DELETE", headers: { "x-token": token } });
  try {
    const r = await fetch(TJENESTER.worker + "/innboks/" + prosjekt, { headers: { "x-token": token } });
    if (!r.ok) return 0;
    const alle = await r.json();

    // 1) HENDELSER (h-….json): nye markeringer og kommentarer fra byggeplassen
    //    📋 9b: sjekkliste-hendelsene samles og flettes inn i Støpeplan i
    //    tidsrekkefølge etterpå (siste tid vinner per punkt).
    const sjekk = [];
    const ferdigInn = { antall: 0, endret: 0 };
    for (const navn of alle.filter(n => /^h-.*\.json$/.test(n))) {
      const hr = await hent(navn);
      if (!hr.ok) continue;
      let h; try { h = await hr.json(); } catch (_) { continue; }
      if (h.type === "sjekkliste") {
        sjekk.push({ navn, h });
      } else if (h.type === "ferdig") {
        // 📊 10b: ferdigmelding fra telefonen → framdriftsrapporten (ferdig.js).
        // Bare for DENNE modellen (feltet fil): et prosjekt kan ha flere modeller,
        // og meldingene til en annen modell skal ligge til den åpnes (ryddes etter en uke).
        const dennefil = lettNavn(S.fileName || "");
        if (h.fil && h.fil !== dennefil) { if (gammel(h.mottatt)) await slett(navn); continue; }
        if (S.ferdigFlett && Array.isArray(h.meldinger)) {
          const r = await S.ferdigFlett(h.meldinger);
          ferdigInn.antall += r.antall; ferdigInn.endret += r.endret;
          sisteNye.push({ tekst: t("Ferdigmeldinger ({0}) fra {1}", h.meldinger.length, h.av || t("byggeplassen")),
            gaa: () => { if (S.gaaTilVerktoy) S.gaaTilVerktoy("gjemt:framdriftsrapport"); } });
          inn++; await slett(navn);
        }
      } else if (h.type === "ny-markering" && h.markering) {
        const c = vaskMarkering(h.markering);
        if (c && !(S.comments || []).some(k => String(k.id) === String(c.id))) {
          c.status = "Åpen"; c.owner = ""; c.due = "";   // status og ansvar settes HER, ikke på plassen
          c.kilde = "bygg";   // 🔎 alt som kommer gjennom innboksen ER fra byggeplassen (filteret «Fra byggeplassen»)
          leggTilImportertMarkering(c);
          inn++;
          sisteNye.push({ tekst: t("Markering «{0}»", kortTekst(c.text)), gaa: visM(c.id) });
        }
        await slett(navn);
      } else if (h.type === "svar" && h.svar) {
        const c = (S.comments || []).find(k => String(k.id) === String(h.markering));
        if (c) {
          const s = h.svar;
          // kilde: "bygg" settes her og ikke fra innholdet — alt som kommer
          // gjennom innboksen ER fra byggeplassen, uansett hva fila påstår.
          const rene = { id: String(s.id || ""), tekst: String(s.tekst || "").slice(0, 2000),
                         forfatter: String(s.forfatter || ""), dato: String(s.dato || ""),
                         endret: "", kilde: "bygg" };
          if (rene.id && rene.tekst && !(c.svar || []).some(x => String(x.id) === rene.id)) {
            c.svar = (c.svar || []).concat([rene]);
            inn++;
            sisteNye.push({ tekst: t("Kommentar fra {0} på «{1}»", rene.forfatter || "?", kortTekst(c.text)), gaa: visM(c.id) });
          }
          await slett(navn);
        } else if (gammel(h.mottatt)) {
          // Finner vi ikke markeringen, hører svaret som regel til en annen
          // modell i samme prosjekt, og da skal en annen runde ta det. Men lot
          // vi det ligge for alltid, ville den røde telleren telt det hver
          // eneste gang – en teller som aldri kunne nullstilles. Etter en uke
          // finnes ingen modell som kommer til å hente det, og da ryddes det.
          await slett(navn);
        }
      } else {
        await slett(navn); // ukjent innhold ryddes
      }
    }

    if (sjekk.length && S.stopeFlettSjekk) {
      sjekk.sort((a, b) => String(a.h.tid || (a.h.signert && a.h.signert.tid) || a.h.mottatt || "")
        .localeCompare(String(b.h.tid || (b.h.signert && b.h.signert.tid) || b.h.mottatt || "")));
      const brukt = S.stopeFlettSjekk(sjekk.map(x => x.h));
      for (let i = 0; i < sjekk.length; i++) {
        if (brukt.has(i)) { await slett(sjekk[i].navn); inn++; if (!sisteNye.some(x => x.sjekk)) sisteNye.push({ sjekk: true, tekst: t("Sjekkliste før støp"), gaa: () => { if (S.gaaTilVerktoy) S.gaaTilVerktoy("gjemt:sjekkliste"); } }); }
        else if (gammel(sjekk[i].h.mottatt)) await slett(sjekk[i].navn);   // annen modell / slettet etappe
      }
    }

    // 1b) 📋 Sjekklistebildene (sjk_….jpg): rett til SharePoint. Koblingen til
    //     punktet står i hendelsen (feltet bilde), så rekkefølgen spiller ingen rolle.
    for (const navn of alle.filter(n => erSjekkBilde(n))) {
      const bi = await hent(navn);
      if (!bi.ok) { console.warn("Fikk ikke hentet «" + navn + "» fra innboksen (HTTP " + bi.status + ")"); continue; }
      await lastOpp(await bi.blob(), navn);
      await slett(navn);
      await slett(navn + ".json");
    }

    // 2) BILDER (….jpg) og TALEMELDINGER (….m4a/.webm) med sidekort som sier
    //    hvilken seksjon de hører til. Samme navneskjema, samme opprydding —
    //    det eneste som skiller dem er hvilket felt de havner i.
    for (const navn of alle.filter(n => /\.(jpg|m4a|webm)$/i.test(n) && !erSjekkBilde(n))) {
      const erLyd = /\.(m4a|webm)$/i.test(navn);
      const deler = navn.replace(/\.(jpg|m4a|webm)$/i, "").split("-");
      if (deler.length < 3) continue;
      const renId = deler.slice(0, deler.length - 2).join("-");
      const c = (S.comments || []).find(k => String(k.id).replace(/[^0-9a-zA-Z]/g, "") === renId);
      if (!c) {
        // Samme sak som for svar over: et bilde som ingen modell vil kjennes
        // ved, blir liggende og telles i det uendelige. Gi det en uke.
        const sr2 = await hent(navn + ".json");
        let tid = "";
        if (sr2.ok) { try { tid = (await sr2.json()).tid || ""; } catch (_) {} }
        if (gammel(tid)) { await slett(navn); await slett(navn + ".json"); }
        continue;
      }
      let seksjon = "etter", av = "", tid = "";
      const sr = await hent(navn + ".json");
      if (sr.ok) {
        try {
          const k = await sr.json();
          seksjon = k.seksjon === "for" ? "for" : "etter";
          av = String(k.av || "");
          tid = k.tid ? new Date(k.tid).toLocaleString("no-NO") : "";
        } catch (_) {}
      }
      const bi = await hent(navn);
      if (!bi.ok) {
        // Stille «continue» her kostet en feilsøkingsrunde: Workeren avviste
        // .m4a på innboks-ruta, filen ble hoppet over, og telleren på
        // Byggeplass-knappen fortsatte å telle noe som aldri kunne hentes.
        // Nå står det i konsollen hva som ikke kom hjem, og hvorfor.
        console.warn("Fikk ikke hentet «" + navn + "» fra innboksen (HTTP " + bi.status + ")");
        continue;
      }
      const blob = await bi.blob();
      await lastOpp(blob, navn);   // til Storms SharePoint — sluttilstanden er at alt ligger her
      if (erLyd) {
        // Talemeldinger bærer avsender og tidspunkt; bildene er bare filnavn.
        if (!(c.lyd || []).some(l => (typeof l === "string" ? l : l && l.fil) === navn))
          c.lyd = (c.lyd || []).concat([{ fil: navn, av, dato: tid }]);
      } else {
        const felt = seksjon === "for" ? "bilder" : "bilderEtter";
        if (!(c[felt] || []).includes(navn)) c[felt] = (c[felt] || []).concat(navn);
      }
      await slett(navn);
      await slett(navn + ".json");
      inn++;
      sisteNye.push({ tekst: (erLyd ? t("Talemelding til «{0}»", kortTekst(c.text)) : t("Bilde til «{0}»", kortTekst(c.text))), gaa: visM(c.id) });
    }

    // 📊 Si fra hva som kom inn — også når alt var ferdigmeldt fra før
    if (ferdigInn.antall) varsel(t("Hentet {0} ferdigmeldinger fra byggeplassen — {1} endret status i framdriftsrapporten.", ferdigInn.antall, ferdigInn.endret),
      { vis: () => { if (S.gaaTilVerktoy) S.gaaTilVerktoy("gjemt:framdriftsrapport"); }, visTekst: t("Vis") });
    if (inn) lagreOgSynk();
  } catch (_) {}
  return inn;
}

// ---------- Arbeidstegninger ut (trinn 5b) ----------
// Tegninger markeringene henviser til hentes fra SharePoint (vi er innlogget)
// og legges i R2, så montøren kan åpne dem. Hver unike tegning én gang.
async function lastOppTegninger(prosjekt, token) {
  const sett = new Map();
  (S.comments || []).forEach(c => (c.tegninger || []).forEach(v => { if (v.itemId) sett.set(v.itemId, v); }));
  if (!sett.size) return 0;
  let opp = 0;
  const spToken = await spTokenSilent();
  if (!spToken || !S.spSiteId) return 0;
  for (const [itemId, v] of sett) {
    try {
      const r = await fetch(GRAPH + "/sites/" + S.spSiteId + "/drive/items/" +
        encodeURIComponent(itemId) + "/content", { headers: authHeaders(spToken, null, "tegning-ut") });
      if (!r.ok) continue;
      const blob = await r.blob();
      // HTML-vedlegg (tegningskatalogen o.l.) reiser samme vei som PDF-ene,
      // bare med sin egen filendelse og content-type.
      const br = await fetch(TJENESTER.worker + "/last-opp?fil=" + encodeURIComponent(tegningNavn(itemId, v.html)) + "&mappe=tegninger", {
        method: "PUT",
        headers: { "content-type": v.html ? "text/html" : "application/pdf", "x-prosjekt": prosjekt, "x-token": token },
        body: blob
      });
      if (br.ok) opp++;
    } catch (_) {}
  }
  return opp;
}

// Montørkoden på QR-kortet. Koden er seks tegn fra KODE_TEGN (validert av
// Worker-en), men escapes likevel.
function montørkodeHtml(kode) {
  return "<p style='margin:12px 0 2px;font-size:13px;color:#555'>" + norsk("Montørkode — vises bare nå, skriv den ned:") + "</p>" +
    "<p style='margin:0 0 6px;font:700 26px ui-monospace,Consolas,monospace;letter-spacing:4px;color:#d22b34'>" + esc(kode) + "</p>";
}

// ---------- QR-plakat (trinn 4) ----------
// Vises etter vellykket opplasting: QR-en peker på WORKER/<prosjektnr>.
// Koden er IKKE i QR-en — montøren skal skrive den selv. Last ned som PNG
// og lim inn i en arbeidstegning eller heng på brakkeveggen.
async function visQr(prosjekt, fil, antall, antMark, antBilder, antInn, antTegninger, uendret, antGrupper, nyKode) {
  // Biblioteket hentes av js/qr.js (samme fil og hash som før, nå på ett sted)
  await hentQRCode();
  const adresse = TJENESTER.worker + "/" + prosjekt;
  const bak = document.createElement("div");
  bak.style.cssText = "position:fixed;inset:0;background:rgba(0,0,0,.75);z-index:99;display:flex;align-items:center;justify-content:center";
  const kort = document.createElement("div");
  kort.style.cssText = "background:#fff;color:#111;border-radius:14px;padding:28px;text-align:center;max-width:380px";
  kort.innerHTML = "<h2 style='margin:0 0 4px'>Prosjekt " + prosjekt + "</h2>" +
    // esc() på filnavnet: det kommer fra S.fileName, som kan være satt fra en
    // fil noen ANNEN har lastet opp i SharePoint. Uten escaping kan et filnavn
    // med <img onerror=…> kjøre kode i denne fanen – der både SharePoint-token
    // og opplastingsnøkkelen ligger. Resten av verdiene under er tall eller
    // validerte (prosjekt er sjekket mot /^\d{5}$/ over).
    "<p style='margin:0 0 14px;font-size:13px;color:#555'>" + esc(fil) + " · " + antall + " elementer · " +
      (antMark || 0) + " markeringer · " + (antBilder || 0) + " bilder" +
      (antTegninger ? " · " + antTegninger + " tegninger" : "") +
      (antGrupper ? " · " + antGrupper + " " + t("grupper") : "") +
      (antInn ? " · " + antInn + " fra byggeplassen hentet inn" : "") +
      (uendret ? "<br><span style='color:#16a34a'>Modellen er uendret — ingen ny revisjon laget</span>" : "") + "</p>" +
    "<div id='qrRute' style='display:flex;justify-content:center'></div>" +
    // 🔒 Ny montørkode: vises BARE nå. Worker-en lagrer bare hashen.
    "<div id='qrKode'>" + (nyKode ? montørkodeHtml(nyKode) : "") + "</div>" +
    "<p style='font-size:13px;color:#555;margin:12px 0 2px'>" + adresse + "</p>" +
    "<p style='font-size:13px;color:#555;margin:2px 0 6px'>Skann → skriv prosjektkoden → se modellen</p>" +
    // Rådet står på plakaten og ikke i verktøyet, fordi det må leses FØR
    // montøren går inn der dekningen er borte. Betong og armering er et
    // Faraday-bur: dekningen på plassen kan være utmerket samtidig som den er
    // null der jobben faktisk gjøres. Har han sida oppe fra før, virker den
    // videre — det er sidelasten som krever nett. Legges sida til på
    // Hjem-skjermen, slutter dessuten Safari å slette det som er lagret
    // lokalt etter sju dager uten besøk.
    "<p style='font-size:12px;color:#777;margin:0;line-height:1.5'>" +
      "Åpne modellen <b>før</b> du går inn i bygget — inne i betong og armering " +
      "forsvinner dekningen.<br>Legg siden til på Hjem-skjermen, så ligger den klar." +
    "</p>";
  const lastNed = document.createElement("button");
  lastNed.className = "btn"; lastNed.textContent = "Last ned QR som PNG";
  lastNed.style.cssText = "margin-right:8px";
  const lukk = document.createElement("button");
  lukk.className = "btn"; lukk.textContent = "Lukk";
  // 🔒 Ny montørkode — for den som har mistet koden. Den gamle slutter å
  // virke med en gang, så det spørres først.
  const nyK = document.createElement("button");
  nyK.className = "btn"; nyK.textContent = norsk("Ny montørkode");
  nyK.style.cssText = "margin-right:8px";
  nyK.onclick = async () => {
    if (!await bekreft(norsk("Lage ny montørkode for prosjekt {0}? Den gamle koden slutter å virke med en gang, og alle montører må skrive den nye.", prosjekt))) return;
    try {
      const svar = await nyMontørkode(prosjekt, "", tilgangsNøkkel());
      if (svar.kode) kort.querySelector("#qrKode").innerHTML = montørkodeHtml(svar.kode);
    } catch (err) { varsel(norsk("Klarte ikke å lage ny montørkode: ") + err.message); }
  };
  kort.appendChild(lastNed); kort.appendChild(nyK); kort.appendChild(lukk);
  bak.appendChild(kort); document.body.appendChild(bak);
  new QRCode(kort.querySelector("#qrRute"), { text: adresse, width: 256, height: 256, correctLevel: QRCode.CorrectLevel.M });
  lastNed.onclick = () => {
    const c = kort.querySelector("#qrRute canvas");
    const a = document.createElement("a");
    a.href = c.toDataURL("image/png");
    a.download = "byggeplass-QR-" + prosjekt + ".png";
    a.click();
  };
  lukk.onclick = () => bak.remove();
}
