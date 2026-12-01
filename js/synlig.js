// 💤 TIMERE PÅ PAUSE NÅR FANEN ER SKJULT (sikkerhet og ytelse O3, 01.12.2026)
//
// Timere som spør SharePoint eller Workeren, gjør ingenting når fanen er skjult
// (document.hidden). Når fanen kommer fram igjen, kjøres én runde med en gang –
// men ikke oftere enn minMs (som FOKUS_MS i endringsvarsel.js).
//
// Oversikt over timere med nettverkskall (01.12):
//   bilder.js        hvert 60. s   vedleggskøen til Workeren (byggeplass)      → nettTimer
//   markers.js       hvert 60. s   hendelseskøen til Workeren (byggeplass)     → nettTimer
//   byggeplass.js    hvert 60. s   «Nytt fra byggeplassen» (innboksen, Worker) → nettTimer
//   tilgang.js       hvert 2. min  ventende brukere (admin, Worker)            → nettTimer
//   vaer-felles.js   hvert 15. min været nå (3D-himmelen, Worker/met.no)      → nettTimer
//   endringsvarsel.js hvert 2. min (5. min når modellen har vært rolig i 30 min), SharePoint – hopper selv over skjult fane
//   rom.js           hvert 20. s   ping i rommet for lås og live – går videre (holder låsen)
// Uten nettverk (bare tegning i nettleseren): byggeplass-tellerne (15 s),
// nett-banneret og vaaken (30 s), dagskiftet (10 min) og admin-tidsavbrudd.
export const skjult = () => typeof document !== "undefined" && document.hidden === true;

// setInterval som hopper over runder når fanen er skjult, og tar én runde når
// den blir synlig igjen (høyst én gang per minMs). Svar: id-en fra setInterval.
export function nettTimer(fn, ms, minMs) {
  const min = minMs == null ? 20000 : minMs;
  let sist = 0;
  const kjør = () => { sist = Date.now(); try { const r = fn(); if (r && typeof r.catch === "function") r.catch(() => {}); } catch (_) {} };
  const id = setInterval(() => { if (!skjult()) kjør(); }, ms);
  if (typeof document !== "undefined" && document.addEventListener)
    document.addEventListener("visibilitychange", () => { if (!skjult() && Date.now() - sist >= min) kjør(); });
  return id;
}
