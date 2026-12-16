// 📁 PROSJEKTMAPPENES NAVN – ÉN LISTE (Emil 15.12.2026, ny rekkefølge etter fasene i prosjektet).
// BYGGEPLAN-Storm-IFC-og-Worker-ny-mapperekkefolge-2026-12-15.md. Neste endring er én linje her.
// Samme liste står i Workeren (worker.js: MAPPER/GAMMELT_NAVN) og i Storm Prosjekter.
//
// OVERGANG: mappene i SharePoint får nye navn med et omdøpingsskript. Til det er kontrollert,
// brukes mappa med NYTT navn hvis den finnes, ellers den med GAMMELT navn hvis DEN finnes,
// ellers lages den med nytt navn – aldri to mapper for det samme. Fjern GAMMELT_NAVN etterpå.
export const MAPPER = {
  kalk: "00 Kalkulasjoner", fremdrift: "01 Fremdrift", kontrakt: "02 Kontrakt", info: "03 Prosjektinfo",
  beskrivelser: "04 Beskrivelser", tegninger: "05 Tegninger", bim: "06 BIM og koordinering", hms: "07 HMS og SHA",
  mote: "08 Møtereferater", dagsrapport: "09 Dagsrapporter", sjekkliste: "10 Sjekklister og KS", endringer: "11 Endringer",
  underprosjekter: "12 Underprosjekter", oversendt: "13 Oversendt", fdv: "14 FDV og sluttdokumentasjon"
};
export const GAMMELT_NAVN = {
  "00 Kalkulasjoner": "13 Kalkulasjoner", "01 Fremdrift": "04 Fremdrift", "02 Kontrakt": "01 Kontrakt", "03 Prosjektinfo": "00 Prosjektprofil",
  "04 Beskrivelser": "03 Beskrivelser", "05 Tegninger": "02 Tegninger", "06 BIM og koordinering": "14 BIM og koordinering",
  "07 HMS og SHA": "05 HMS og SHA", "09 Dagsrapporter": "12 Dagsrapporter", "10 Sjekklister og KS": "07 Sjekklister og KS",
  "11 Endringer": "06 Endringer", "12 Underprosjekter": "11 Underprosjekter", "13 Oversendt": "10 Oversendt",
  "14 FDV og sluttdokumentasjon": "09 FDV og sluttdokumentasjon"
};

// Undermappa (f.eks. «01 Fremdrift/Montasjeplaner») med riktig navn på første nivå i overgangen.
// finnes(navn) → true når mappa med det navnet ligger rett under prosjektmappa.
export async function velgUndermappe(rel, finnes) {
  const deler = String(rel || "").split("/");
  const gammel = GAMMELT_NAVN[deler[0]];
  if (!gammel) return String(rel || "");
  if (await finnes(deler[0])) return deler.join("/");
  if (await finnes(gammel)) return [gammel].concat(deler.slice(1)).join("/");
  return deler.join("/");
}
