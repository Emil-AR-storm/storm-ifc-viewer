// 🛡 ADMINPANELET FOR FIRMA-ADMIN (BYGGEPLAN-Storm-IFC-tilgang-per-rolle, del 3, 09.12.2026)
//
// Firma-admin logger inn med Microsoft (ikke ADMIN_TOKEN) og får to faner:
//   👥 Brukere               – roller i eget selskap (GET/POST /sp/roller), ny kode
//                              (/sp/kort/ny-kode), sperr/gjenåpne kort (/sp/kort/sperr|gjenapne)
//   🏗 Byggeplass-prosjekter – godkjenn/avvis, eiere, navn, ny montørkode og ansattkode
//                              (/sp/prosjekter-admin, /sp/prosjekt-*, /sp/godkjenn|avvis,
//                              /sp/montorkode, /sp/ansattkode)
// Oversikt, System, Slett og Avslutt finnes ikke her – de er bare for Emil.
// Workeren håndhever reglene (eget selskap, ingen kan gi admin/firma-admin,
// ingen endrer seg selv). Panelet skjuler bare valgene.
//
// Lastes bare når Admin-knappen trykkes og S.meg sier firma-admin (tilgang.js).
import { $, S, esc, ikon } from "./state.js";
import { TJENESTER } from "./config.js";
import { varsel } from "./varsel.js";
import { csvTrygg } from "./csv.js";
import { bekreft, spor } from "./sporsmal.js";

const norsk = (s, ...a) => a.reduce((r, v, i) => r.split("{" + i + "}").join(v), s);
const ROLLER = [["prosjektleder", "Prosjektleder"], ["kontor", "Kontor"], ["bas", "BAS"], ["montor", "Montør"], ["ingen", "Ingen tilgang"]];
const ROLLENAVN = { admin: "Admin", firmaadmin: "Firma-admin", prosjektleder: "Prosjektleder", kontor: "Kontor", bas: "BAS", montor: "Montør", ingen: "Ingen tilgang" };
const KORT_ROLLER = [["", "–"], ["montor", "Montør"], ["bas", "BAS"], ["prosjektleder", "Prosjektleder"], ["kontor", "Kontor"]];

let D = { roller: null, prosjekter: null };
let fane = "brukere";
let kodeUt = null;      // { hvor: "ny" | kortId | "mk:<nr>" | "ak:<nr>", kode, navn }

async function kall(sti, json) {
  const sp = await import("./sharepoint.js");
  let tok = null;
  try { tok = await sp.msIdToken({ stille: true }); } catch (_) { tok = null; }
  if (!tok) throw new Error(norsk("Logg inn med Microsoft på nytt."));
  const o = { headers: { "x-ms-token": tok } };
  if (json !== undefined) { o.method = "POST"; o.headers["content-type"] = "application/json"; o.body = JSON.stringify(json); }
  const r = await fetch(TJENESTER.worker + sti, o);
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.ok === false) throw new Error(j.feil || ("HTTP " + r.status));
  return j;
}

export function visFirmaAdmin() {
  if ($("adminPanel")) { hentAlt(); return; }
  const p = document.createElement("div");
  p.id = "adminPanel";
  p.className = "admin-panel admin-firma";
  p.setAttribute("role", "dialog");
  p.setAttribute("aria-label", "Admin");
  const sel = (S.meg && S.meg.selskaper || []).join(", ");
  p.innerHTML =
    '<div class="ap-hode"><h2>' + ikon("skjold") + ' Admin <span class="ap-dempet">· ' + esc(norsk("firma-admin")) + (sel ? " " + esc(sel) : "") + '</span></h2>' +
      '<button type="button" id="apLukk">✕ ' + esc(norsk("Tilbake til modellen")) + '</button></div>' +
    '<div class="ap-faner" role="tablist">' +
      '<button type="button" role="tab" id="apFane-brukere" data-fane="brukere">' + ikon("brukere") + ' ' + esc(norsk("Brukere")) + ' <span class="ap-fane-tall" id="apFaneTall-brukere">–</span></button>' +
      '<button type="button" role="tab" id="apFane-prosjekter" data-fane="prosjekter">' + ikon("kran") + ' ' + esc(norsk("Byggeplass-prosjekter")) + ' <span class="ap-fane-tall" id="apFaneTall-prosjekter">–</span></button>' +
    '</div>' +
    '<section class="ap-side" id="apSide-brukere">' +
      '<section class="ap-kol ap-lav ap-brukere"><div class="ap-kolhode"><h3>' + esc(norsk("Brukere i ditt selskap")) + ' <span class="ap-dempet" id="afBrukerSum"></span></h3>' +
        '<span class="ap-knapper"><button type="button" id="afExcel">' + ikon("lastned") + ' Excel</button>' +
        '<button type="button" class="primary" id="afNyKnapp" aria-expanded="false">+ ' + esc(norsk("Ny kode")) + '</button></span></div>' +
        '<div class="ap-nykode" id="afNyBoks" hidden></div>' +
        '<div class="ap-tabell-boks"><table class="ap-tabell"><thead><tr><th>' + esc(norsk("Navn")) + '</th><th>' + esc(norsk("E-post")) + '</th><th>' +
          esc(norsk("Selskap")) + '</th><th>' + esc(norsk("Rolle")) + '</th><th>' + esc(norsk("Aktiv")) + '</th><th>' + esc(norsk("Kort")) + '</th><th>' + esc(norsk("Endret")) +
          '</th></tr></thead><tbody id="afBrukere"><tr><td colspan="7" class="ap-tom">' + esc(norsk("Henter …")) + '</td></tr></tbody></table></div>' +
      '</section>' +
      '<section class="ap-kol ap-lav"><div class="ap-kolhode"><h3>' + esc(norsk("Kort i Storm IFC")) + ' <span class="ap-dempet">' + esc(norsk("(også montørkort uten Microsoft-konto)")) + '</span></h3></div>' +
        '<div class="ap-tabell-boks"><table class="ap-tabell"><thead><tr><th>' + esc(norsk("Navn")) + '</th><th>' + esc(norsk("Firma")) + '</th><th>' +
          esc(norsk("E-post")) + '</th><th>' + esc(norsk("Rolle på kortet")) + '</th><th>' + esc(norsk("Selskap")) + '</th><th>' + esc(norsk("Sist brukt")) + '</th><th></th></tr></thead>' +
          '<tbody id="afKort"><tr><td colspan="7" class="ap-tom">' + esc(norsk("Henter …")) + '</td></tr></tbody></table></div>' +
      '</section>' +
    '</section>' +
    '<section class="ap-side" id="apSide-prosjekter" hidden>' +
      '<section class="ap-kol ap-prosjekter"><div class="ap-kolhode"><h3>' + esc(norsk("Byggeplass-prosjekter i ditt selskap")) + '</h3></div>' +
        '<p class="ap-tom" style="margin-top:0">' + esc(norsk("Montørkoden og ansattkoden lagres bare som fingeravtrykk. En ny kode vises én gang, og den gamle slutter å virke med en gang. Avslutte og slette prosjekter gjør Emil.")) + '</p>' +
        '<div class="ap-tabell-boks"><table class="ap-tabell"><thead><tr><th>' + esc(norsk("Nr.")) + '</th><th>' + esc(norsk("Navn")) + '</th><th>' +
          esc(norsk("Selskap")) + '</th><th>' + esc(norsk("Eier")) + '</th><th>' + esc(norsk("Status")) + '</th><th></th></tr></thead>' +
          '<tbody id="afProsjekter"><tr><td colspan="6" class="ap-tom">' + esc(norsk("Henter …")) + '</td></tr></tbody></table></div>' +
      '</section>' +
    '</section>';
  document.body.appendChild(p);
  const topp = $("topbar");
  p.style.top = (topp ? topp.getBoundingClientRect().bottom : 0) + "px";
  $("apLukk").onclick = lukkFirmaAdmin;
  document.addEventListener("keydown", escLukker, true);
  p.querySelectorAll("button[data-fane]").forEach(b => { b.onclick = () => velgFane(b.dataset.fane); });
  $("afNyKnapp").onclick = () => visNySkjema($("afNyBoks").hidden);
  $("afExcel").onclick = excel;
  velgFane(fane);
  hentAlt();
}

function escLukker(e) {
  if (e.key !== "Escape" || !$("adminPanel")) return;
  e.stopPropagation();
  lukkFirmaAdmin();
}
export function lukkFirmaAdmin() {
  const p = $("adminPanel");
  if (p) p.remove();
  kodeUt = null;
  document.removeEventListener("keydown", escLukker, true);
}

function velgFane(navn) {
  fane = navn === "prosjekter" ? "prosjekter" : "brukere";
  for (const id of ["brukere", "prosjekter"]) {
    const b = $("apFane-" + id), s = $("apSide-" + id);
    if (!b || !s) continue;
    b.setAttribute("aria-selected", String(id === fane));
    b.classList.toggle("ap-fane-valgt", id === fane);
    s.hidden = id !== fane;
  }
}

async function hentAlt() {
  await Promise.all([hentRoller(), hentProsjekter()]);
}
async function hentRoller() {
  try { D.roller = await kall("/sp/roller"); }
  catch (err) { const k = $("afBrukere"); if (k) k.innerHTML = '<tr><td colspan="7" class="kb-feil">' + esc(err.message) + '</td></tr>'; return; }
  tegnBrukere(); tegnKort(); tegnProsjekter();
}
async function hentProsjekter() {
  try { D.prosjekter = (await kall("/sp/prosjekter-admin")).prosjekter || []; }
  catch (err) { const k = $("afProsjekter"); if (k) k.innerHTML = '<tr><td colspan="6" class="kb-feil">' + esc(err.message) + '</td></tr>'; return; }
  tegnProsjekter();
}

const megEpost = () => String((S.meg && S.meg.epost) || "").toLowerCase();
// Rader firma-admin ikke kan endre: Emil, andre firma-admins og seg selv
const låst = (b) => b.rolle === "admin" || b.rolle === "firmaadmin" || b.epost === megEpost();
const dato = (iso) => { const d = new Date(iso || ""); return isNaN(d) ? "–" : String(d.getDate()).padStart(2, "0") + "." + String(d.getMonth() + 1).padStart(2, "0"); };

function tegnBrukere() {
  const kropp = $("afBrukere");
  if (!kropp || !D.roller) return;
  const l = D.roller.brukere || [];
  $("apFaneTall-brukere").textContent = l.length;
  $("afBrukerSum").textContent = norsk("{0} personer", l.length);
  if (!l.length) { kropp.innerHTML = '<tr><td colspan="7" class="ap-tom">' + esc(norsk("Ingen brukere i ditt selskap ennå.")) + '</td></tr>'; return; }
  kropp.innerHTML = l.map(b => {
    const rolle = låst(b)
      ? '<span class="ap-type">' + esc(ROLLENAVN[b.rolle] || b.rolle) + '</span>'
      : '<select data-rolle="' + esc(b.epost) + '" aria-label="' + esc(norsk("Rolle for {0}", b.navn || b.epost)) + '">' +
          ROLLER.map(([v, n]) => '<option value="' + v + '"' + (v === b.rolle ? " selected" : "") + '>' + esc(norsk(n)) + '</option>').join("") + '</select>';
    const aktiv = låst(b) ? (b.aktiv ? "✓" : "–")
      : '<input type="checkbox" data-aktiv="' + esc(b.epost) + '"' + (b.aktiv ? " checked" : "") + ' aria-label="' + esc(norsk("Aktiv")) + '">';
    return '<tr' + (b.aktiv ? "" : ' class="ap-rad-sperret"') + '><td><b>' + esc(b.navn || "–") + '</b></td><td>' + esc(b.epost) + '</td><td>' +
      esc((b.selskaper || []).join(", ") || "–") + (b.kilde === "gruppe" ? ' <span class="ap-dempet" title="' + esc(norsk("Fra selskapsgruppa i Microsoft 365")) + '">' + esc(norsk("(gruppe)")) + '</span>' : "") +
      '</td><td>' + rolle + '</td><td>' + aktiv + '</td><td>' + (b.harKort ? "✓" : '<span class="ap-dempet">–</span>') + '</td><td class="ap-dempet">' +
      esc(b.endret ? dato(b.endret) + (b.endretAv ? " · " + b.endretAv : "") : "–") + '</td></tr>';
  }).join("");
  kropp.querySelectorAll("select[data-rolle]").forEach(s => {
    s.onchange = async () => {
      const b = l.find(x => x.epost === s.dataset.rolle); if (!b) return;
      s.disabled = true;
      try { await kall("/sp/roller", { epost: b.epost, navn: b.navn, rolle: s.value }); await hentRoller(); }
      catch (err) { varsel(norsk("Klarte ikke: ") + err.message); s.value = b.rolle; s.disabled = false; }
    };
  });
  kropp.querySelectorAll("input[data-aktiv]").forEach(c => {
    c.onchange = async () => {
      const b = l.find(x => x.epost === c.dataset.aktiv); if (!b) return;
      if (!c.checked && !await bekreft(norsk("Sperre {0}? Personen mister tilgangen på alle Storm-nettsidene med en gang.", b.navn || b.epost))) { c.checked = true; return; }
      c.disabled = true;
      try { await kall("/sp/roller", { epost: b.epost, navn: b.navn, rolle: b.rolle, aktiv: c.checked }); await hentRoller(); }
      catch (err) { varsel(norsk("Klarte ikke: ") + err.message); c.checked = !c.checked; c.disabled = false; }
    };
  });
}

function tegnKort() {
  const kropp = $("afKort");
  if (!kropp || !D.roller) return;
  const låsteEposter = new Set((D.roller.brukere || []).filter(låst).map(b => b.epost));
  const l = (D.roller.kort || []).slice().sort((a, b) => a.navn.localeCompare(b.navn, "nb"));
  if (!l.length) { kropp.innerHTML = '<tr><td colspan="7" class="ap-tom">' + esc(norsk("Ingen kort i ditt selskap.")) + '</td></tr>'; return; }
  kropp.innerHTML = l.map(k => {
    const egen = k.epost && (låsteEposter.has(String(k.epost).toLowerCase()) || String(k.epost).toLowerCase() === megEpost());
    // Kort med e-post får rollen fra Brukere-tabellen over (Roller vinner). Bare kort uten e-post har egen rolle her.
    const rolle = k.epost
      ? '<span class="ap-dempet" title="' + esc(norsk("Rollen settes i tabellen over")) + '">' + esc(norsk("fra e-posten")) + '</span>'
      : (k.sperret ? esc(ROLLENAVN[k.rolle] || "–")
        : '<select data-kortrolle="' + esc(k.id) + '">' + KORT_ROLLER.map(([v, n]) => '<option value="' + v + '"' + (v === (k.rolle || "") ? " selected" : "") + '>' + esc(norsk(n)) + '</option>').join("") + '</select>');
    const knapper = egen ? '<span class="ap-dempet">–</span>'
      : k.sperret ? '<button type="button" data-gjenapne="' + esc(k.id) + '">' + esc(norsk("Gjenåpne")) + '</button>'
      : '<button type="button" data-sperr="' + esc(k.id) + '">' + esc(norsk("Sperr")) + '</button>';
    const ut = kodeUt && kodeUt.hvor === k.id ? '<tr class="ap-detalj"><td colspan="7"><div class="ap-kodeut" id="afKodeKort"></div></td></tr>' : "";
    return '<tr' + (k.sperret ? ' class="ap-rad-sperret"' : "") + '><td><b>' + esc(k.navn) + '</b></td><td>' + esc(k.firma || "–") + '</td><td>' +
      esc(k.epost || "–") + '</td><td>' + rolle + '</td><td>' + esc((k.selskaper || []).join(", ") || "–") + '</td><td>' + esc(k.sistBrukt ? dato(k.sistBrukt) : "–") +
      '</td><td class="ap-handling">' + knapper + '</td></tr>' + ut;
  }).join("");
  kropp.querySelectorAll("select[data-kortrolle]").forEach(s => {
    s.onchange = async () => {
      s.disabled = true;
      try { await kall("/sp/kort/endre", { id: s.dataset.kortrolle, rolle: s.value }); await hentRoller(); }
      catch (err) { varsel(norsk("Klarte ikke: ") + err.message); s.disabled = false; }
    };
  });
  kropp.querySelectorAll("button[data-sperr]").forEach(b => {
    b.onclick = async () => {
      if (!await bekreft(norsk("Sperre kortet? Personen logges ut på alle enheter med en gang."))) return;
      b.disabled = true;
      try { await kall("/sp/kort/sperr", { id: b.dataset.sperr }); await hentRoller(); }
      catch (err) { varsel(norsk("Klarte ikke: ") + err.message); b.disabled = false; }
    };
  });
  kropp.querySelectorAll("button[data-gjenapne]").forEach(b => {
    b.onclick = async () => {
      if (!await bekreft(norsk("Gjenåpne kortet? Det lages en ny engangskode som personen må løse inn."))) return;
      b.disabled = true;
      try {
        const j = await kall("/sp/kort/gjenapne", { id: b.dataset.gjenapne });
        const k = (D.roller.kort || []).find(x => x.id === b.dataset.gjenapne) || {};
        if (j.kode) kodeUt = { hvor: b.dataset.gjenapne, kode: j.kode, navn: k.navn || "" };
        await hentRoller();
        if ($("afKodeKort")) visKode($("afKodeKort"), kodeUt.navn, kodeUt.kode);
      } catch (err) { varsel(norsk("Klarte ikke: ") + err.message); b.disabled = false; }
    };
  });
  if (kodeUt && $("afKodeKort")) visKode($("afKodeKort"), kodeUt.navn, kodeUt.kode);
}

// Engangskoden vises én gang (Workeren lagrer bare fingeravtrykket)
function visKode(ut, navn, kode, tekst) {
  ut.innerHTML = '<p class="ap-kodetekst">' + esc(tekst || norsk("Kode til {0} — gyldig i 48 t, kan brukes én gang:", navn)) + '</p>' +
    '<div class="ap-kode">' + esc(kode) + '</div>' +
    '<div class="ap-knapper"><button type="button" data-kopier>' + ikon("kopier") + ' ' + esc(norsk("Kopier")) + '</button></div>';
  ut.querySelector("button[data-kopier]").onclick = async (e) => {
    try { await navigator.clipboard.writeText(kode); e.currentTarget.textContent = "✓ " + norsk("Kopiert"); }
    catch (_) { await spor(norsk("Kopier koden:"), kode); }
  };
}

function visNySkjema(vis) {
  const boks = $("afNyBoks"), knapp = $("afNyKnapp");
  boks.hidden = !vis;
  knapp.setAttribute("aria-expanded", String(vis));
  knapp.textContent = vis ? "✕ " + norsk("Lukk") : "+ " + norsk("Ny kode");
  if (!vis) { boks.innerHTML = ""; return; }
  const mine = (D.roller && D.roller.dine && D.roller.dine.selskaper) || (S.meg && S.meg.selskaper) || [];
  boks.innerHTML =
    '<label>' + esc(norsk("Navn")) + '<input id="afNavn" autocomplete="off"></label>' +
    '<label>' + esc(norsk("Firma")) + '<input id="afFirma" autocomplete="off"></label>' +
    '<label>' + esc(norsk("E-post (valgfri)")) + '<input id="afEpost" type="email" autocomplete="off"></label>' +
    '<label>' + esc(norsk("Selskap")) + '<select id="afSelskap">' + mine.map(s => '<option>' + esc(s) + '</option>').join("") + '</select></label>' +
    '<label>' + esc(norsk("Rolle")) + '<select id="afRolle">' + ROLLER.filter(r => r[0] !== "ingen").map(([v, n]) => '<option value="' + v + '"' + (v === "montor" ? " selected" : "") + '>' + esc(norsk(n)) + '</option>').join("") + '</select></label>' +
    '<label class="ap-sjekk"><input type="checkbox" id="afStorm"> ' + esc(norsk("Storm-ansatt")) + '</label>' +
    '<div><button type="button" class="primary" id="afLag">' + esc(norsk("Lag engangskode")) + '</button></div>' +
    '<div id="afKodeNy" class="ap-kodeut"></div>';
  $("afNavn").focus();
  $("afLag").onclick = async () => {
    const navn = $("afNavn").value.trim();
    const ut = $("afKodeNy");
    if (!navn) { ut.innerHTML = '<p class="kb-feil">' + esc(norsk("Skriv navnet til den som skal ha koden.")) + '</p>'; return; }
    $("afLag").disabled = true;
    try {
      const j = await kall("/sp/kort/ny-kode", { navn, firma: $("afFirma").value.trim(), epost: $("afEpost").value.trim(),
        storm: $("afStorm").checked, selskaper: [$("afSelskap").value], rolle: $("afRolle").value });
      visKode(ut, navn, j.kode);
      if (j.rollerFeil) ut.insertAdjacentHTML("beforeend", '<p class="kb-feil">' + esc(norsk("Kortet er laget, men rollen ble ikke lagret: ") + j.rollerFeil) + '</p>');
      ["afNavn", "afFirma", "afEpost"].forEach(id => { $(id).value = ""; });
      hentRoller();
    } catch (err) { ut.innerHTML = '<p class="kb-feil">' + esc(err.message) + '</p>'; }
    finally { if ($("afLag")) $("afLag").disabled = false; }
  };
}

function excel() {
  const l = (D.roller && D.roller.brukere) || [];
  if (!l.length) return varsel(norsk("Lista er tom."));
  const celle = (v) => '"' + csvTrygg(v).replace(/"/g, '""') + '"';
  const linjer = [["Navn", "E-post", "Selskap", "Rolle", "Aktiv", "Kort", "Endret av", "Endret"].map(celle).join(";")];
  for (const b of l) linjer.push([b.navn, b.epost, (b.selskaper || []).join(", "), ROLLENAVN[b.rolle] || b.rolle, b.aktiv ? "ja" : "nei", b.harKort ? "ja" : "nei", b.endretAv || "", b.endret || ""].map(celle).join(";"));
  const blob = new Blob(["﻿" + linjer.join("\r\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "storm-brukere-" + ((S.meg && S.meg.selskaper) || []).join("-") + "-" + new Date().toISOString().slice(0, 10) + ".csv";
  document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

// ---------- 🏗 Byggeplass-prosjekter ----------
function tegnProsjekter() {
  const kropp = $("afProsjekter");
  if (!kropp || !D.prosjekter) return;
  $("apFaneTall-prosjekter").textContent = D.prosjekter.length;
  if (!D.prosjekter.length) { kropp.innerHTML = '<tr><td colspan="6" class="ap-tom">' + esc(norsk("Ingen byggeplass-prosjekter i ditt selskap. Prosjekter som ikke er koblet til en jobb i Storm Prosjekter, styres av Emil.")) + '</td></tr>'; return; }
  const merke = { aktiv: '<span class="ap-type ap-aktiv">' + esc(norsk("Aktiv")) + '</span>', venter: '<span class="ap-type ap-venter-merke">' + esc(norsk("Venter")) + '</span>',
    avsluttet: '<span class="ap-type ap-sperret">' + esc(norsk("Avsluttet")) + '</span>' };
  kropp.innerHTML = D.prosjekter.map(p => {
    const venter = p.status === "venter";
    const eiere = venter ? esc(p.eier || "") + ' <span class="ap-dempet">(' + esc(norsk("godkjenn først")) + ')</span>'
      : '<div class="ap-eiere">' + (p.eiere || []).filter(e => e.kortId !== "admin").map(e => '<span class="ap-eier">' + esc(e.navn) +
          ' <button type="button" class="ap-eier-x" data-fjern="' + esc(e.kortId) + '" data-p="' + esc(p.prosjekt) + '" aria-label="' + esc(norsk("Fjern {0} som eier", e.navn)) + '">×</button></span>').join("") +
        ' <button type="button" class="ap-navn ap-eier-pluss" data-leggtil="' + esc(p.prosjekt) + '">+ ' + esc(norsk("Eier")) + '</button></div>';
    const handling = venter
      ? '<button type="button" class="ap-ok" data-godkjenn="' + esc(p.prosjekt) + '">✓ ' + esc(norsk("Godkjenn")) + '</button> <button type="button" data-avvis="' + esc(p.prosjekt) + '">' + esc(norsk("Avvis")) + '</button>'
      : p.status === "avsluttet" ? '<span class="ap-dempet">' + esc(norsk("Avsluttet av Emil")) + '</span>'
      : '<button type="button" data-mk="' + esc(p.prosjekt) + '">' + ikon("nokkel") + ' ' + esc(norsk("Ny montørkode")) + '</button> ' +
        '<button type="button" data-ak="' + esc(p.prosjekt) + '">' + ikon("nokkel") + ' ' + esc(norsk("Ny ansattkode")) + '</button>';
    const ut = kodeUt && (kodeUt.hvor === "mk:" + p.prosjekt || kodeUt.hvor === "ak:" + p.prosjekt)
      ? '<tr class="ap-detalj"><td colspan="6"><div class="ap-kodeut" id="afKodeProsjekt"></div></td></tr>' : "";
    return '<tr' + (p.status === "avsluttet" ? ' class="ap-rad-sperret"' : "") + '><td><b>' + esc(p.prosjekt) + '</b></td><td>' + esc(p.navn || "–") +
      ' <button type="button" class="ap-navn" data-navn="' + esc(p.prosjekt) + '" title="' + esc(norsk("Bytt navn")) + '">✎</button></td><td>' +
      esc((p.selskaper || []).join(", ")) + '</td><td>' + eiere + '</td><td>' + (merke[p.status] || esc(p.status || "")) + '</td><td class="ap-handling">' + handling + '</td></tr>' + ut;
  }).join("");
  const feil = (err) => varsel(norsk("Klarte ikke: ") + err.message);
  kropp.querySelectorAll("button[data-godkjenn]").forEach(b => { b.onclick = async () => { b.disabled = true; try { await kall("/sp/godkjenn", { prosjekt: b.dataset.godkjenn }); await hentProsjekter(); } catch (err) { feil(err); b.disabled = false; } }; });
  kropp.querySelectorAll("button[data-avvis]").forEach(b => {
    b.onclick = async () => {
      if (!await bekreft(norsk("Avvise prosjekt {0}? Personen får ikke lage montørkode for det.", b.dataset.avvis))) return;
      b.disabled = true; try { await kall("/sp/avvis", { prosjekt: b.dataset.avvis }); await hentProsjekter(); } catch (err) { feil(err); b.disabled = false; }
    };
  });
  kropp.querySelectorAll("button[data-navn]").forEach(b => {
    b.onclick = async () => {
      const p = D.prosjekter.find(x => x.prosjekt === b.dataset.navn) || {};
      const navn = await spor(norsk("Navn på prosjekt {0}:", b.dataset.navn), p.navn || "");
      if (navn === null || !navn.trim()) return;
      try { await kall("/sp/prosjekt-navn", { prosjekt: b.dataset.navn, navn: navn.trim() }); await hentProsjekter(); } catch (err) { feil(err); }
    };
  });
  kropp.querySelectorAll("button[data-fjern]").forEach(b => {
    b.onclick = async () => {
      if (!await bekreft(norsk("Fjerne eieren av {0}?", b.dataset.p))) return;
      b.disabled = true; try { await kall("/sp/prosjekt-eier", { prosjekt: b.dataset.p, kortId: b.dataset.fjern, fjern: true }); await hentProsjekter(); } catch (err) { feil(err); b.disabled = false; }
    };
  });
  kropp.querySelectorAll("button[data-leggtil]").forEach(b => {
    b.onclick = () => {
      const p = D.prosjekter.find(x => x.prosjekt === b.dataset.leggtil) || {};
      const har = new Set((p.eiere || []).map(e => e.kortId));
      const kan = ((D.roller && D.roller.kort) || []).filter(k => !k.sperret && !har.has(k.id));
      const celle = b.parentElement;
      if (celle.querySelector(".ap-eier-velg")) return;
      if (!kan.length) { varsel(norsk("Ingen flere i ditt selskap å legge til. Lag en ny kode under Brukere.")); return; }
      const boks = document.createElement("span");
      boks.className = "ap-eier-velg";
      boks.innerHTML = '<select><option value="">' + esc(norsk("Velg bruker …")) + '</option>' +
        kan.map(k => '<option value="' + esc(k.id) + '">' + esc(k.navn) + (k.firma ? " · " + esc(k.firma) : "") + '</option>').join("") +
        '</select> <button type="button" class="ap-ok">' + esc(norsk("Legg til")) + '</button> <button type="button">' + esc(norsk("Avbryt")) + '</button>';
      celle.appendChild(boks);
      const [velg, ok, avbryt] = [boks.querySelector("select"), ...boks.querySelectorAll("button")];
      avbryt.onclick = () => boks.remove();
      ok.onclick = async () => {
        if (!velg.value) return;
        ok.disabled = true;
        try { await kall("/sp/prosjekt-eier", { prosjekt: p.prosjekt, kortId: velg.value }); await hentProsjekter(); } catch (err) { feil(err); ok.disabled = false; }
      };
    };
  });
  const nyKode = (attr, sti, tekst, felt) => kropp.querySelectorAll("button[" + attr + "]").forEach(b => {
    b.onclick = async () => {
      const nr = b.getAttribute(attr);
      if (!await bekreft(norsk(tekst, nr))) return;
      b.disabled = true;
      try {
        const j = await kall(sti, { prosjekt: nr });
        kodeUt = { hvor: (felt === "mk" ? "mk:" : "ak:") + nr, kode: j.kode, nr, felt };
        tegnProsjekter();
      } catch (err) { feil(err); b.disabled = false; }
    };
  });
  nyKode("data-mk", "/sp/montorkode", "Lage ny montørkode for {0}? Den gamle koden og QR-koden slutter å virke med en gang.", "mk");
  nyKode("data-ak", "/sp/ansattkode", "Lage ny ansattkode for {0}? Den gamle ansattkoden slutter å virke med en gang.", "ak");
  if (kodeUt && $("afKodeProsjekt")) visKode($("afKodeProsjekt"), "", kodeUt.kode,
    kodeUt.felt === "mk" ? norsk("Ny montørkode for {0} — vises bare nå, skriv den ned:", kodeUt.nr) : norsk("Ny ansattkode for {0} — vises bare nå, skriv den ned:", kodeUt.nr));
}
