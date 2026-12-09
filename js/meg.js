// 👤 v28.20 (09.12.2026): rollen fra den felles lista «Roller» (BYGGEPLAN-felles-roller-og-firma-admin, A3).
// Etter innlogging med Microsoft spør siden Workeren (GET /sp/meg) hvem du er og hvilken
// rolle du har. Svaret ligger i S.meg, og rollen står på <html data-rolle="…">, så
// menyer og knapper kan styres av rollen – ikke av rollen på kortet.
// Feiler kallet (Workeren eller Microsoft nede), skjer ingenting: alt virker som før.
// Adminpanelet er fortsatt bare for ADMIN_TOKEN. Brukere og roller styres i
// Storm Prosjekter (Admin → Brukere og tilgang).
import { S } from "./state.js";
import { TJENESTER } from "./config.js";
import { rolleLasteNed, settNedlasting } from "./nedlasting.js";   // ⬇ tilgang per rolle (09.12)

S.meg = null;
let henter = false;

export async function hentMeg() {
  if (henter) return S.meg;
  henter = true;
  try {
    const sp = await import("./sharepoint.js");
    let tok = null;
    try { tok = await sp.msIdToken({ stille: true }); } catch (_) { tok = null; }
    if (!tok) return null;
    const r = await fetch(TJENESTER.worker + "/sp/meg", { headers: { "x-ms-token": tok } });
    if (!r.ok) return null;
    const j = await r.json();
    if (!j || !j.ok) return null;
    S.meg = j;
    document.documentElement.dataset.rolle = String(j.rolle || "ingen");
    oppdaterRolleTilgang();
    try { window.dispatchEvent(new CustomEvent("storm-meg", { detail: j })); } catch (_) {}
    return j;
  } catch (_) { return null; }
  finally { henter = false; }
}

// ⬇ Tilgang per rolle (BYGGEPLAN 09.12): nedlasting og Admin-knappen for firma-admin.
// Kalles når /sp/meg har svart, og når kortet er sjekket (hendelsen «storm-kort»
// fra tilgang.js). Microsoft-rollen går foran kortets rolle; admin-nøkkelen
// gir alltid lov.
export async function oppdaterRolleTilgang() {
  try {
    const T = await import("./tilgang.js");
    settNedlasting(rolleLasteNed(S.meg, T.kortInfo(), T.erAdmin()));
    T.oppdaterAdminKnapp();
  } catch (_) { /* tilgang.js ikke lastet ennå – neste hendelse tar det */ }
}
window.addEventListener("storm-kort", () => { oppdaterRolleTilgang(); });

// Kjedes på innloggingskroken (sett den aldri med rein tilordning, se state.js)
const tidligere = S.onSignedIn;
S.onSignedIn = () => {
  try { if (tidligere) tidligere(); } catch (_) {}
  setTimeout(hentMeg, 0);
};
// Var brukeren allerede innlogget da siden lastet: prøv én gang etter oppstart
setTimeout(() => { if (!S.meg) hentMeg(); }, 4000);
