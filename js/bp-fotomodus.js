// 📷 FOTOMODUS I SJEKKLISTENE – BYGGEPLAN-Storm-IFC-fotomodus-sjekkliste-2026-12-02.md
//
// Som «Ta bilder (N punkter)» i Storm Prosjekter 4.84 (js/sjekklister.js linje
// 1236–1472, kopiert og tilpasset): kameraet i hele skjermen, ett bildepunkt om
// gangen, velger med status (grønn = nok bilder, gul = delvis, «?» = venter på svar),
// «Bilde 2 av 3», automatisk videre, antall − / +, «Svar først» for betingede
// underpunkter, «Avvik», talenotat og «Snu kamera».
//
// LASTES BARE VED BEHOV: panelet (js/bp-sjekkliste-panel.js) henter denne fila med
// import() første gang noen trykker «Ta bilder». Åpning av modellen blir ikke
// tregere. Utseendet (CSS) følger med fila.
//
// KAMERAET stoppes når fotomodus lukkes, når fanen skjules og når telefonen låses
// (visibilitychange/pagehide), og startes igjen når du kommer tilbake.
//
// Panelet gir en kontekst (ctx), så fila virker likt på kontoret og byggeplassen:
//   ctx.sj()                 sjekklista nå (punkter, svar, laast)
//   ctx.antall(pid)          bilder på punktet (lagret + i køen)
//   ctx.bilde(pid, blob)     lagre ett bilde → Promise<bool>
//   ctx.lagre(pid, felter)   lagre svar/kommentar (som i panelet)
//   ctx.nokkel               sjekklistas id (antall per punkt huskes på enheten)
//   ctx.vedLukk(endret)      fotomodus er lukket
import { esc, ikon, S } from "./state.js";
import { t } from "./i18n.js";
import { varsel } from "./varsel.js";
import { komprimer, bildeTid } from "./bp-bilde.js";

const FASTE = { ja_nei_ia: [["YES", "Ja"], ["NO", "Nei"], ["NA", "IR"]], ok_avvik_ia: [["OK", "OK"], ["DEVIATION", "Avvik"], ["NA", "IR"]] };
const SR = typeof window !== "undefined" ? (window.SpeechRecognition || window.webkitSpeechRecognition) : null;
const LANG = { no: "nb-NO", en: "en-US", pl: "pl-PL", lt: "lt-LT" };

let F = null;   // { ctx, punkter, i, stream, autoNeste, retning, endret, el, tale }

const les = (n, std) => { try { const v = localStorage.getItem(n); return v == null ? std : v; } catch (_) { return std; } };
const skriv = (n, v) => { try { localStorage.setItem(n, v); } catch (_) {} };
const altTekst = (a) => typeof a === "string" ? a : (a && (a.tekst || a.navn || a.verdi)) || "";
const tom = (v) => v == null || v === "" || (Array.isArray(v) && !v.length);
const verdi = (sj, id) => (sj.svar[id] || {}).verdi;

// ---------- hvilke punkter (fmAntall / fmStatus / fmSporsmal / fmListe i SP) ----------
const antNokkel = (p) => "bp_fm_ant_" + F.ctx.nokkel + "_" + p.id;
export function antallFor(p, lokal) {
  const lok = lokal === undefined ? les("bp_fm_ant_" + (F ? F.ctx.nokkel : "") + "_" + p.id, "") : lokal;
  const v = lok !== "" && lok != null ? Number(lok) : p.antallBilder != null ? Number(p.antallBilder) : 1;
  return isFinite(v) ? Math.max(0, Math.min(10, Math.round(v))) : 1;   // 0 = hoppes over
}
// 'synlig' | 'avhenger' (spørsmålet over er ikke besvart) | 'skjult'
export function status(sj, p, d) {
  if (!p.visHvis || !p.visHvis.punktId) return "synlig";
  if ((d || 0) > 20) return "skjult";
  const far = sj.punkter.find((q) => q.id === p.visHvis.punktId);
  if (!far) return "skjult";
  const fs = status(sj, far, (d || 0) + 1);
  if (fs === "skjult") return "skjult";
  const v = verdi(sj, far.id);
  if (tom(v)) return "avhenger";
  const ok = Array.isArray(v) ? v.map(String).includes(String(p.visHvis.svar)) : String(v) === String(p.visHvis.svar);
  return !ok ? (far.type === "flervalg" ? "avhenger" : "skjult") : fs;
}
function sporsmal(sj, p) {
  let x = p, ut = null, d = 0;
  while (x && x.visHvis && d++ < 20) {
    const far = sj.punkter.find((q) => q.id === x.visHvis.punktId); if (!far) break;
    const v = verdi(sj, far.id);
    if (tom(v) || (far.type === "flervalg" && !(Array.isArray(v) && v.map(String).includes(String(x.visHvis.svar))))) ut = { far, svar: x.visHvis.svar };
    x = far;
  }
  return ut;
}
const erBildepunkt = (p) => !!p.bilder || p.type === "bilde";
export function liste(sj, antall) {
  return sj.punkter.filter((p) => erBildepunkt(p) && (antall ? antall(p) : antallFor(p)) > 0 && status(sj, p) !== "skjult");
}

// ---------- åpne ----------
export const erApen = () => !!F;
export async function apne(ctx) {
  if (F) lukk();
  const sj = ctx.sj();
  F = { ctx, punkter: [], i: 0, stream: null, endret: false, autoNeste: les("bp_autoneste", "") === "1", retning: les("bp_kamera", "environment") === "user" ? "user" : "environment" };
  F.punkter = liste(sj);
  if (!F.punkter.length) { F = null; varsel(t("Ingen punkter skal ha bilder i fotomodus.")); return; }
  F.i = Math.max(0, F.punkter.findIndex((p) => ctx.antall(p.id) < antallFor(p)));
  stil();
  const el = F.el = document.createElement("div");
  el.className = "fotomodus"; el.id = "fotomodusVindu";
  el.setAttribute("role", "dialog"); el.setAttribute("aria-modal", "true"); el.setAttribute("aria-label", t("Ta bilder"));
  el.innerHTML =
    '<div class="fm-overst"><div class="fm-topp">' +
      '<button type="button" class="fm-lukk" id="fmLukk" aria-label="' + esc(t("Lukk kamera")) + '">' + ikon("lukk") + "</button>" +
      '<div class="fm-punkt" id="fmPunkt"></div>' +
      (SR ? '<button type="button" class="fm-lukk fm-mic" id="fmMic" aria-label="' + esc(t("Talenotat til punktet")) + '" title="' + esc(t("Talenotat til punktet")) + '" aria-pressed="false">' + ikon("mikrofon") + "</button>" : "") +
      '<button type="button" class="fm-lukk fm-avvik" id="fmAvvik" aria-label="' + esc(t("Registrer avvik")) + '">' + ikon("advarsel") + "<span>" + esc(t("Avvik")) + "</span></button>" +
      '<button type="button" class="fm-lukk fm-snu" id="fmSnu" aria-label="' + esc(t("Snu kameraet")) + '" title="' + esc(t("Snu kameraet")) + '" hidden>' + ikon("snu") + "</button>" +
    '</div><div class="fm-velger" id="fmVelger" role="listbox" aria-label="' + esc(t("Velg punkt")) + '"></div></div>' +
    '<div class="fm-kamera"><video id="fmVideo" autoplay playsinline muted></video><div class="fm-blits" id="fmBlits"></div>' +
      '<div class="fm-sporsmal" id="fmSporsmal" hidden></div>' +
      '<div class="fm-sporsmal" id="fmAvvikBoks" hidden></div>' +
      '<div class="fm-ikke-kamera" id="fmIkkeKamera" hidden>' + esc(t("Kameraet kunne ikke startes her. Trykk på knappen for å bruke telefonens kamera.")) + "</div></div>" +
    '<div class="fm-nederst"><div class="fm-bunn">' +
      '<button type="button" class="fm-pil" id="fmForrige" aria-label="' + esc(t("Forrige punkt")) + '">' + ikon("forrige") + "</button>" +
      '<button type="button" class="fm-utloser" id="fmUtloser" aria-label="' + esc(t("Ta bilde")) + '"></button>' +
      '<button type="button" class="fm-pil" id="fmNeste" aria-label="' + esc(t("Neste punkt")) + '">' + ikon("neste") + "</button>" +
    '</div><div class="fm-auto-rad"><label class="fm-auto"><input type="checkbox" id="fmAuto"' + (F.autoNeste ? " checked" : "") + "> " + esc(t("Gå til neste punkt når punktet har nok bilder")) + "</label>" +
      '<div class="fm-antall" role="group" aria-label="' + esc(t("Bilder på dette punktet")) + '"><button type="button" id="fmAntNed" aria-label="' + esc(t("Færre bilder")) + '">' + ikon("minus") + '</button><span id="fmAntTekst"></span><button type="button" id="fmAntOpp" aria-label="' + esc(t("Flere bilder")) + '">' + ikon("pluss") + '</button></div></div></div>' +
    '<input type="file" accept="image/*" capture="' + F.retning + '" id="fmFil" hidden>';
  document.body.appendChild(el);
  document.body.classList.add("fm-aapen");
  // Følg det synlige området (adressefeltet i Safari tar plass, særlig liggende)
  const vv = window.visualViewport;
  F.tilpass = () => { if (!vv || !el.isConnected) return; Object.assign(el.style, { top: vv.offsetTop + "px", left: vv.offsetLeft + "px", width: vv.width + "px", height: vv.height + "px", bottom: "auto", right: "auto" }); };
  if (vv) { vv.addEventListener("resize", F.tilpass); vv.addEventListener("scroll", F.tilpass); F.tilpass(); }
  document.addEventListener("visibilitychange", synlig);
  addEventListener("pagehide", stoppKamera);
  addEventListener("keydown", tast);
  tegn();
  const f = F;
  el.querySelector("#fmLukk").onclick = () => lukk();
  el.querySelector("#fmSnu").onclick = snu;
  el.querySelector("#fmAvvik").onclick = visAvvik;
  const mic = el.querySelector("#fmMic"); if (mic) mic.onclick = () => talenotat(mic);
  el.querySelector("#fmForrige").onclick = () => velg(F.i - 1);
  el.querySelector("#fmNeste").onclick = () => velg(F.i + 1);
  el.querySelector("#fmAuto").onchange = (e) => { F.autoNeste = e.target.checked; skriv("bp_autoneste", e.target.checked ? "1" : ""); };
  el.querySelector("#fmAntNed").onclick = () => endreAntall(-1);
  el.querySelector("#fmAntOpp").onclick = () => endreAntall(1);
  el.querySelector("#fmVelger").onclick = (e) => { const b = e.target.closest("[data-fm]"); if (b) velg(Number(b.dataset.fm)); };
  el.querySelector("#fmUtloser").onclick = taBilde;
  el.querySelector("#fmSporsmal").onclick = (e) => { const b = e.target.closest("[data-fm-svar]"); if (b) svar(b.dataset.fmSvar); else if (e.target.closest("[data-fm-hopp]")) velg(F.i + 1); };
  el.querySelector("#fmFil").onchange = async (e) => {
    // telefonens eget kamera (uten tillatelse i rammen o.l.): stempel med tiden bildet ble tatt
    const filer = Array.from(e.target.files || []);
    e.target.value = "";
    for (const fil of filer) {
      if (F !== f) return;
      let blob = fil;
      try { blob = await komprimer(fil, await bildeTid(fil)); } catch (err) { console.warn("Datostempel:", err); }
      await lagreBilde(blob);
    }
  };
  await startKamera();
  try {
    const kameraer = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "videoinput");
    if (F === f && kameraer.length > 1) el.querySelector("#fmSnu").hidden = false;
  } catch (_) {}
}

// ---------- kameraet ----------
async function startKamera() {
  const f = F; if (!f) return;
  const video = f.el.querySelector("#fmVideo");
  stoppKamera();
  const onske = (r) => ({ video: { facingMode: r, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error("ingen getUserMedia");
    let s;
    try { s = await navigator.mediaDevices.getUserMedia(onske({ exact: f.retning })); }
    catch (_) { s = await navigator.mediaDevices.getUserMedia(onske({ ideal: f.retning })); }
    if (F !== f || document.hidden) { s.getTracks().forEach((x) => x.stop()); return; }   // lukket eller skjult i mellomtiden
    f.stream = s;
    video.srcObject = s; video.hidden = false;
    f.el.querySelector("#fmIkkeKamera").hidden = true;
    // Frontkameraet vises speilvendt; selve bildet lagres riktig vei
    const tr = s.getVideoTracks()[0];
    const faktisk = tr && tr.getSettings ? tr.getSettings().facingMode : "";
    video.classList.toggle("speil", (faktisk || f.retning) === "user");
  } catch (e) {
    console.warn("Kamera:", e);
    if (F !== f) return;
    f.el.querySelector("#fmIkkeKamera").hidden = false;
    video.hidden = true;
  }
}
function stoppKamera() {
  if (!F || !F.stream) return;
  F.stream.getTracks().forEach((x) => x.stop());
  F.stream = null;
  const v = F.el && F.el.querySelector("#fmVideo"); if (v) v.srcObject = null;
}
// Fanen skjult / telefonen låst: kameraet stopper (lampa slukker). Tilbake: start igjen.
function synlig() {
  if (!F) return;
  if (document.hidden) { stoppKamera(); stoppTale(); }
  else if (!F.stream) startKamera();
}
async function snu() {
  if (!F) return;
  const k = F.el.querySelector("#fmSnu"); k.disabled = true;
  F.retning = F.retning === "user" ? "environment" : "user";
  skriv("bp_kamera", F.retning);
  F.el.querySelector("#fmFil").setAttribute("capture", F.retning);
  await startKamera();
  k.disabled = false;
}
function tast(e) {
  if (!F) return;
  if (e.key === "Escape") { if (!F.el.querySelector("#fmAvvikBoks").hidden) skjulAvvik(); else lukk(); }
}

// ---------- tegning ----------
function tegn() {
  if (!F) return;
  const sj = F.ctx.sj(), el = F.el;
  const v = el.querySelector("#fmVelger");
  v.innerHTML = F.punkter.map((p, i) => {
    const n = F.ctx.antall(p.id), k = antallFor(p), st = status(sj, p);
    return '<button type="button" role="option" aria-selected="' + (i === F.i) + '" class="fm-chip' + (i === F.i ? " valgt" : "") + (n >= k ? " har" : n ? " delvis" : "") + (st === "avhenger" ? " avhenger" : "") + '" data-fm="' + i + '">' +
      (st === "avhenger" ? "? " : "") + esc(p.nr || p.id) + (k > 1 ? " · " + n + "/" + k : n ? " · " + n : "") + "</button>";
  }).join("");
  const p = F.punkter[F.i], n = F.ctx.antall(p.id), k = antallFor(p);
  el.querySelector("#fmPunkt").innerHTML = "<b>" + esc(p.nr || "") + "</b> " + esc(p.tekst) +
    (k > 1 ? ' <span class="fm-teller">' + esc(t("Bilde {0} av {1}", Math.min(n + 1, k), k)) + (n >= k ? " – " + esc(t("nok bilder")) : "") + "</span>" : "") +
    (p.hjelpetekst ? '<div class="fm-hjelp">' + esc(p.hjelpetekst) + "</div>" : "");
  el.querySelector("#fmAntTekst").textContent = k === 1 ? t("1 bilde") : t("{0} bilder", k);
  // Betinget underpunkt som venter på svar → spør over kameraet
  const sp = el.querySelector("#fmSporsmal"), q = status(sj, p) === "avhenger" ? sporsmal(sj, p) : null;
  const avvikApen = !el.querySelector("#fmAvvikBoks").hidden;
  el.querySelector("#fmUtloser").disabled = !!q || avvikApen;
  sp.hidden = !q || avvikApen;
  if (q) {
    const valg = FASTE[q.far.type] || (q.far.alternativer || []).map(altTekst).filter(Boolean).map((x) => [x, x]);
    const vv = verdi(sj, q.far.id);
    const navnPaa = (valg.find((x) => x[0] === q.svar) || [q.svar, q.svar])[1];
    sp.innerHTML = '<div class="fm-sp-boks"><div class="fm-sp-tittel">' + esc(t("Svar først")) + '</div><div class="fm-sp-tekst"><b>' + esc(q.far.nr || "") + "</b> " + esc(q.far.tekst) + "</div>" +
      '<div class="fm-sp-valg">' + valg.map(([k2, n2]) => '<button type="button" class="fm-sp-knapp' + (k2 === q.svar ? " apner" : "") + (Array.isArray(vv) && vv.includes(k2) ? " valgt" : "") + '" data-fm-svar="' + esc(k2) + '">' + esc(t(n2)) + "</button>").join("") + "</div>" +
      '<div class="fm-sp-hint">' + esc(t("«{0}» gir punkt {1}. Andre svar hopper over det.", t(navnPaa), p.nr || "")) + "</div>" +
      '<button type="button" class="fm-sp-hopp" data-fm-hopp>' + esc(t("Hopp over nå")) + "</button></div>";
  }
  const valgt = v.querySelector(".valgt");
  if (valgt && valgt.scrollIntoView) valgt.scrollIntoView({ inline: "center", block: "nearest", behavior: "smooth" });
}
// Panelet sier fra når lista er hentet på nytt (live, kø sendt o.l.)
export function oppdater() {
  if (!F) return;
  const sj = F.ctx.sj();
  if (!sj) return;
  if (sj.laast) { lukk(t("Sjekklista er fullført")); return; }
  const p = F.punkter[F.i];
  F.punkter = liste(sj);
  if (!F.punkter.length) { lukk(); return; }
  const her = F.punkter.findIndex((x) => x.id === (p && p.id));
  F.i = her >= 0 ? her : Math.min(F.i, F.punkter.length - 1);
  tegn();
}

function velg(i) {
  if (!F) return;
  F.i = Math.max(0, Math.min(F.punkter.length - 1, i));
  stoppTale();
  tegn();
}
function endreAntall(d) {
  const p = F.punkter[F.i], ny = Math.max(0, Math.min(10, antallFor(p) + d));
  if (ny === 0 && F.punkter.length === 1) return;   // det siste punktet kan ikke fjernes her
  skriv(antNokkel(p), String(ny));
  if (ny === 0) { F.punkter.splice(F.i, 1); F.i = Math.min(F.i, F.punkter.length - 1); varsel(t("{0} hoppes over i fotomodus.", p.nr || p.id)); }
  tegn();
}

// «Svar først»: svaret lagres som et vanlig svar, og lista bygges på nytt
async function svar(v) {
  const sj = F.ctx.sj(), p = F.punkter[F.i];
  const q = sporsmal(sj, p); if (!q) return;
  const far = q.far;
  let ny;
  if (far.type === "flervalg") { const s = new Set(Array.isArray(verdi(sj, far.id)) ? verdi(sj, far.id) : []); s.has(v) ? s.delete(v) : s.add(v); ny = [...s]; }
  else ny = v;
  F.endret = true;
  const gml = F.punkter, pos = F.i;
  const lagret = F.ctx.lagre(far.id, { verdi: ny });   // panelet viser svaret med en gang (sj.svar)
  F.punkter = liste(sj);
  if (!F.punkter.length) { await lagret; lukk(); return; }
  const ix = (x) => F.punkter.findIndex((y) => y.id === x.id);
  const her = ix(p);
  if (her >= 0) F.i = her;
  else {
    const neste = gml.slice(pos + 1).find((x) => ix(x) >= 0);
    F.i = neste ? ix(neste) : F.punkter.length - 1;
    varsel(t("{0} hoppes over.", p.nr || p.id));
  }
  tegn();
  await lagret;
}

// ---------- bildet ----------
async function taBilde() {
  if (!F) return;
  const video = F.el.querySelector("#fmVideo");
  if (!F.stream || !video.videoWidth) { F.el.querySelector("#fmFil").click(); return; }
  const b = F.el.querySelector("#fmBlits");
  b.classList.remove("vis"); void b.offsetWidth; b.classList.add("vis");
  if (navigator.vibrate) { try { navigator.vibrate(30); } catch (_) {} }
  const blob = await komprimer(video, new Date());
  await lagreBilde(blob);
}
async function lagreBilde(blob) {
  const f = F; if (!f) return;
  const p = f.punkter[f.i];
  const ok = await f.ctx.bilde(p.id, blob);
  if (F !== f) return;
  if (ok) f.endret = true;
  // videre først når punktet har så mange bilder som det skal ha – og da rett til
  // neste punkt som MANGLER bilder (ferdige hoppes over, fra toppen igjen ved slutten)
  if (ok && f.autoNeste && f.punkter[f.i] === p && f.ctx.antall(p.id) >= antallFor(p)) {
    const j = nesteMangler(f, f.i);
    if (j >= 0) f.i = j;
    else varsel(t("Alle punktene i fotomodus har nok bilder."));
  }
  tegn();
}
// Neste punkt etter i (så fra toppen) som mangler bilder og ikke er skjult. -1 = ingen.
// Samme regel som SP 4.90 (fmNesteMangler). Skjult = et svar i fotomodus har skjult underpunktet.
export function nesteMangler(f, i) {
  const n = f.punkter.length, sj = f.ctx.sj();
  for (let k = 1; k < n; k++) {
    const j = (i + k) % n, q = f.punkter[j];
    if (status(sj, q) !== "skjult" && f.ctx.antall(q.id) < antallFor(q)) return j;
  }
  return -1;
}

// ---------- avvik ----------
// Setter OK/Avvik-punkter til «Avvik» og ber om en kort kommentar (tale eller tekst).
// Andre punkter får kommentaren «Avvik: …». Ingen nye sjekklister lages herfra.
function visAvvik() {
  if (!F) return;
  const p = F.punkter[F.i], b = F.el.querySelector("#fmAvvikBoks");
  b.innerHTML = '<form class="fm-sp-boks fm-avvik-form"><div class="fm-sp-tittel">' + esc(t("Avvik")) + '</div><div class="fm-sp-tekst"><b>' + esc(p.nr || "") + "</b> " + esc(p.tekst) + "</div>" +
    (p.type === "ok_avvik_ia" ? '<p class="fm-sp-hint">' + esc(t("Punktet settes til «Avvik».")) + "</p>" : "") +
    '<div class="fm-avvik-felt"><textarea rows="3" maxlength="1000" placeholder="' + esc(t("Hva er avviket?")) + '"></textarea>' +
    (SR ? '<button type="button" class="fm-sp-mic" aria-label="' + esc(t("Snakk inn tekst")) + '" aria-pressed="false">' + ikon("mikrofon") + "</button>" : "") + "</div>" +
    '<div class="fm-sp-valg"><button type="button" class="fm-sp-knapp fm-avbryt">' + esc(t("Avbryt")) + '</button><button type="submit" class="fm-sp-knapp valgt">' + esc(t("Lagre avvik")) + "</button></div></form>";
  b.hidden = false;
  tegn();
  const tx = b.querySelector("textarea");
  const mic = b.querySelector(".fm-sp-mic");
  if (mic) mic.onclick = () => lytt(mic, (tekst) => { tx.value = (tx.value.trim() ? tx.value.trim() + " " : "") + stor(tekst); });
  b.querySelector(".fm-avbryt").onclick = skjulAvvik;
  b.querySelector("form").onsubmit = async (e) => {
    e.preventDefault();
    const tekst = tx.value.trim();
    if (!tekst && p.type !== "ok_avvik_ia") { tx.focus(); return; }
    skjulAvvik();
    const sj = F.ctx.sj(), gml = String((sj.svar[p.id] || {}).kommentar || "").trim();
    const felter = {};
    if (p.type === "ok_avvik_ia") felter.verdi = "DEVIATION";
    if (tekst) felter.kommentar = (gml ? gml + "\n" : "") + (p.type === "ok_avvik_ia" ? "" : t("Avvik") + ": ") + stor(tekst);
    F.endret = true;
    await F.ctx.lagre(p.id, felter);
    varsel(t("Avvik lagret på {0}.", p.nr || p.id));
    tegn();
  };
  setTimeout(() => { try { tx.focus(); } catch (_) {} }, 50);
}
function skjulAvvik() {
  if (!F) return;
  stoppTale();
  const b = F.el.querySelector("#fmAvvikBoks");
  b.hidden = true; b.innerHTML = "";
  tegn();
}

// ---------- talenotat (nettleserens talegjenkjenning, som Diktat i SP) ----------
const stor = (s) => s.charAt(0).toUpperCase() + s.slice(1);
function lytt(knapp, ut) {
  if (!SR || !F) return false;
  if (F.tale) { const var_ = F.tale.knapp; stoppTale(); if (var_ === knapp) return true; }
  const rec = new SR();
  rec.lang = LANG[S.lang] || "nb-NO";
  rec.continuous = true; rec.interimResults = true;
  F.tale = { rec, knapp };
  knapp.classList.add("lytter"); knapp.setAttribute("aria-pressed", "true");
  rec.onresult = (e) => {
    let ny = "";
    for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) ny += e.results[i][0].transcript;
    if (ny.trim()) ut(ny.trim());
  };
  rec.onerror = (e) => { if (e.error === "not-allowed" || e.error === "service-not-allowed") varsel(t("Mikrofonen er ikke tillatt. Gi nettleseren lov til å bruke mikrofonen.")); };
  rec.onend = () => { knapp.classList.remove("lytter"); knapp.setAttribute("aria-pressed", "false"); if (F && F.tale && F.tale.rec === rec) F.tale = null; };
  try { rec.start(); } catch (_) { rec.onend(); return false; }
  return true;
}
function stoppTale() { if (F && F.tale) { try { F.tale.rec.stop(); } catch (_) {} } }
// Talenotat til punktet: teksten legges til i kommentaren
function talenotat(knapp) {
  const ok = lytt(knapp, async (tekst) => {
    if (!F) return;
    const p = F.punkter[F.i], sj = F.ctx.sj();
    const gml = String((sj.svar[p.id] || {}).kommentar || "").trim();
    F.endret = true;
    await F.ctx.lagre(p.id, { kommentar: (gml ? gml + " " : "") + stor(tekst) });
    varsel(t("Notat på {0}:", p.nr || p.id) + " «" + tekst.slice(0, 60) + "»");
  });
  if (!ok) varsel(t("Talegjenkjenning finnes ikke i denne nettleseren."));
}

// ---------- lukke ----------
export function lukk(beskjed) {
  const f = F; if (!f) return;
  stoppTale();
  stoppKamera();
  F = null;
  if (f.tilpass && window.visualViewport) { visualViewport.removeEventListener("resize", f.tilpass); visualViewport.removeEventListener("scroll", f.tilpass); }
  document.removeEventListener("visibilitychange", synlig);
  removeEventListener("pagehide", stoppKamera);
  removeEventListener("keydown", tast);
  if (f.el) f.el.remove();
  document.body.classList.remove("fm-aapen");
  if (beskjed) varsel(beskjed);
  try { f.ctx.vedLukk && f.ctx.vedLukk(f.endret); } catch (_) {}
}

// ---------- utseendet (som css/storm.css .fotomodus/.fm-* i SP 4.84) ----------
// Svart kameravindu med hvite knapper – likt i lyst og mørkt tema.
let stilLagt = false;
function stil() {
  if (stilLagt) return; stilLagt = true;
  const s = document.createElement("style");
  s.id = "fotomodusStil";
  s.textContent = `
body.fm-aapen{overflow:hidden}
.fotomodus{position:fixed;inset:0;z-index:8000;background:#000;color:#fff;display:block;padding:0;font:15px system-ui,sans-serif}
.fotomodus .ikon{width:22px;height:22px;stroke:currentColor;fill:none}
.fm-overst{position:absolute;top:0;left:0;right:0;z-index:2;padding-top:env(safe-area-inset-top);background:linear-gradient(rgba(0,0,0,.72),rgba(0,0,0,.4) 75%,rgba(0,0,0,0))}
.fm-nederst{position:absolute;left:0;right:0;bottom:0;z-index:2;padding-bottom:env(safe-area-inset-bottom);background:linear-gradient(rgba(0,0,0,0),rgba(0,0,0,.45) 25%,rgba(0,0,0,.72))}
.fm-topp{display:flex;gap:10px;align-items:flex-start;padding:10px 12px 6px}
.fotomodus .fm-lukk{flex:none;width:40px;height:40px;border-radius:99px;border:0;background:rgba(255,255,255,.15);color:#fff;display:grid;place-items:center;cursor:pointer;padding:0;box-shadow:none}
.fm-punkt{font-size:15px;line-height:1.3;max-height:4.2em;overflow:hidden;flex:1;min-width:0}
.fm-hjelp{font-size:13px;color:rgba(255,255,255,.7)}
.fm-teller{display:inline-block;margin-left:6px;padding:1px 8px;border-radius:99px;background:rgba(255,255,255,.18);font-size:13px;font-weight:600;white-space:nowrap}
.fm-velger{display:flex;gap:6px;overflow-x:auto;padding:6px 12px 10px;scroll-snap-type:x mandatory;-webkit-overflow-scrolling:touch}
.fotomodus .fm-chip{flex:none;scroll-snap-align:center;min-height:40px;padding:0 14px;border-radius:99px;border:1px solid rgba(255,255,255,.35);background:rgba(0,0,0,.35);color:#fff;font:inherit;font-weight:600;cursor:pointer;box-shadow:none}
.fotomodus .fm-chip.har{border-color:#7fbf5a;color:#b9e59c}
.fotomodus .fm-chip.delvis{border-color:#f0b44c;color:#ffd98a}
.fotomodus .fm-chip.avhenger{border-style:dashed}
.fotomodus .fm-chip.valgt{background:#fff;color:#000;border-color:#fff}
.fm-kamera{position:absolute;inset:0;display:grid;place-items:center;overflow:hidden}
.fm-kamera video{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;background:#000}
.fm-kamera video.speil{transform:scaleX(-1)}
.fm-ikke-kamera{padding:24px;text-align:center;color:rgba(255,255,255,.85);max-width:420px}
.fm-ikke-kamera[hidden],.fm-sporsmal[hidden]{display:none}
.fm-blits{position:absolute;inset:0;background:#fff;opacity:0;pointer-events:none}
.fm-blits.vis{animation:fmBlits .25s ease-out}
@keyframes fmBlits{from{opacity:.8}to{opacity:0}}
.fm-bunn{display:flex;justify-content:space-around;align-items:center;padding:14px 12px 6px}
.fotomodus .fm-pil{width:52px;height:52px;border-radius:99px;border:0;background:rgba(255,255,255,.15);color:#fff;display:grid;place-items:center;cursor:pointer;padding:0;box-shadow:none}
.fotomodus .fm-pil .ikon{width:28px;height:28px}
.fotomodus .fm-utloser{width:76px;height:76px;border-radius:99px;border:5px solid #fff;background:rgba(255,255,255,.25);cursor:pointer;padding:0;box-shadow:none}
.fotomodus .fm-utloser:active{background:#fff}
.fotomodus .fm-utloser:disabled{opacity:.35;cursor:not-allowed}
.fm-auto-rad{display:flex;align-items:center;justify-content:center;gap:10px 16px;flex-wrap:wrap;padding:2px 12px 10px}
.fm-auto{display:flex;gap:8px;align-items:center;justify-content:center;font-size:14px;color:rgba(255,255,255,.85)}
.fm-antall{display:flex;align-items:center;gap:6px;color:#fff;font-size:14px}
.fotomodus .fm-antall button{width:34px;height:34px;border-radius:99px;border:1px solid rgba(255,255,255,.45);background:rgba(255,255,255,.12);color:#fff;display:grid;place-items:center;flex:none;cursor:pointer;padding:0;margin:0;box-shadow:none;box-sizing:border-box}
.fotomodus .fm-antall button .ikon{width:18px;height:18px;display:block;margin:0}
.fm-antall span{min-width:64px;text-align:center;font-weight:600}
.fotomodus .fm-snu{margin-left:auto}
.fotomodus .fm-mic.lytter,.fotomodus .fm-sp-mic.lytter{background:#c8102e;color:#fff}
.fotomodus .fm-avvik{width:auto;padding:0 12px;gap:4px;display:inline-flex;align-items:center;background:rgba(200,16,46,.85);font-weight:700;font-size:15px}
.fotomodus .fm-avvik span{font-size:13px}
.fm-sporsmal{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(0,0,0,.55);z-index:1}
#fmAvvikBoks{position:fixed;z-index:3;align-items:flex-start;padding-top:max(16px,env(safe-area-inset-top));overflow:auto}
.fm-sp-boks{background:#fff;color:#111;border-radius:16px;padding:18px 18px 14px;width:min(460px,100%);box-shadow:0 12px 40px rgba(0,0,0,.4);text-align:center;box-sizing:border-box}
.fm-sp-tittel{font-size:13px;text-transform:uppercase;letter-spacing:.05em;color:#a11;font-weight:700;margin-bottom:6px}
.fm-sp-tekst{font-size:18px;line-height:1.3;margin-bottom:14px}
.fm-sp-valg{display:flex;gap:10px;justify-content:center;flex-wrap:wrap}
.fotomodus .fm-sp-knapp{flex:1 1 90px;min-height:56px;border-radius:12px;border:2px solid #ccc;background:#f4f4f1;color:#111;font:inherit;font-size:18px;font-weight:700;cursor:pointer;box-shadow:none}
.fotomodus .fm-sp-knapp.apner{border-color:#2f6fdb}
.fotomodus .fm-sp-knapp.valgt{background:#2f6fdb;color:#fff;border-color:#2f6fdb}
.fm-sp-hint{font-size:13px;color:#555;margin:10px 0 4px}
.fotomodus .fm-sp-hopp{background:none;border:0;color:#555;text-decoration:underline;font:inherit;font-size:14px;padding:6px;cursor:pointer;box-shadow:none}
.fm-avvik-felt{display:flex;gap:8px;align-items:flex-start;margin:4px 0 12px}
.fm-avvik-felt textarea{flex:1;min-width:0;font:inherit;font-size:16px;padding:8px;border:1px solid #bbb;border-radius:10px;background:#fff;color:#111;box-sizing:border-box}
.fotomodus .fm-sp-mic{flex:none;width:44px;height:44px;border-radius:99px;border:1px solid #bbb;background:#f4f4f1;color:#111;display:grid;place-items:center;padding:0;cursor:pointer}
html[data-tema="mork"] .fm-sp-boks{background:#1b222c;color:#e6ebf1;box-shadow:0 12px 40px rgba(0,0,0,.6)}
html[data-tema="mork"] .fm-sp-tittel{color:#ff8a8f}
html[data-tema="mork"] .fotomodus .fm-sp-knapp,html[data-tema="mork"] .fotomodus .fm-sp-mic{background:#24282e;color:#e6ebf1;border-color:rgba(255,255,255,.22)}
html[data-tema="mork"] .fotomodus .fm-sp-knapp.valgt{background:#2f6fdb;color:#fff;border-color:#2f6fdb}
html[data-tema="mork"] .fm-sp-hint,html[data-tema="mork"] .fotomodus .fm-sp-hopp{color:#9aa6b5}
html[data-tema="mork"] .fm-avvik-felt textarea{background:#11161d;color:#e6ebf1;border-color:#3a4554}
@media (orientation:landscape) and (max-height:600px){
  .fm-overst{right:112px;padding-left:env(safe-area-inset-left)}
  .fm-punkt{max-height:2.7em;font-size:14px}
  .fotomodus .fm-chip{min-height:34px;padding:0 12px}
  .fm-nederst{display:contents}
  .fm-bunn{position:absolute;top:0;right:0;bottom:0;width:112px;z-index:2;flex-direction:column;justify-content:space-evenly;padding:8px max(8px,env(safe-area-inset-right)) 8px 8px;background:rgba(0,0,0,.45);box-sizing:border-box}
  .fotomodus .fm-utloser{width:68px;height:68px}
  .fotomodus .fm-pil{width:46px;height:46px}
  .fm-auto-rad{position:absolute;left:0;right:112px;bottom:0;z-index:2;padding:6px 12px max(6px,env(safe-area-inset-bottom)) max(12px,env(safe-area-inset-left));background:linear-gradient(rgba(0,0,0,0),rgba(0,0,0,.65))}
}`;
  document.head.appendChild(s);
}
