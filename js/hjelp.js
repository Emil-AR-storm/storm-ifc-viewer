// ❓ Hjelp: en liten bunke kort du blar gjennom.
//
// ---------------------------------------------------------------------------
// HVORFOR KORT OG IKKE BOBLER SOM PEKER PÅ KNAPPENE
//
// Den vanlige løsningen er «coach marks»: mørkt slør over skjermen, én knapp
// lyst opp om gangen, en boble ved siden av. Den er bedre pedagogisk — og den
// ville vært feil her. To mekanismer flytter knappene under føttene på oss:
// `js/mobile.js` flytter alt utenom fire knapper inn i ⋯-menyen under 640 px,
// og `js/verktoygrupper.js` skjuler alle knapper som ikke er i den valgte
// gruppa. En boble som peker på «Mengder» ville pekt på tomrom for den som
// står i gruppa Mål på en telefon — og det ser ut som en feil i appen, ikke
// som en hjelp.
//
// Kortene er hele skjermbilder. De kan ikke peke feil.
//
// HVORFOR TEKSTEN BYGGES I JS OG IKKE STÅR I HTML-EN
//
// Knappen nederst heter «Neste» på fire av kortene og «Ferdig» på det siste.
// Sto den i HTML med data-i18n, ville oversettDom() ved språkbytte lest
// data-no («Neste») og skrevet den tilbake over «Ferdig». Derfor tegnes hele
// kortet av tegn(), og i18n.js kaller S.rebuildHjelp ved språkbytte — samme
// mønster som ViewCube, som har nøyaktig samme problem.
//
// HVORFOR TO KORTSTOKKER
//
// Montøren og prosjektlederen møter to forskjellige verktøy. Montøren har ikke
// Bibliotek, Rapport eller BCF i det hele tatt (skjult i lettmodus), og et kort
// om en knapp som ikke finnes er verre enn ingen hjelp. `hvor` på hvert kort
// avgjør hvem som ser det.
// ---------------------------------------------------------------------------
import { $, S, ikon, writePrefs } from "./state.js";
import { t } from "./i18n.js";
import { LETT } from "./lett.js";

// 🆕 «NY»-MERKE (felles hjelpeboks, BYGGEPLAN fra Storm Prosjekter 25.11):
// kort med `ny: NY_VERSJON` får «NY» i innholdslista til hjelpen er åpnet én
// gang. Hjelp-knappen har en rød prikk så lenge det finnes kort du ikke har
// sett. Ved neste runde nye kort: sett NY_VERSJON til ny dato og merk kortene.
export const NY_VERSJON = "2026-12-09";   // siste runde nye kort (Nedlasting og roller)
export const SETT_NOKKEL = "storm.hjelp.sett";

// hvor: "bygg" = byggeplass-siden, "kontor" = index.html, "begge" = begge
export const KORT = [
  // Gruppenavnene her MÅ være de samme som i js/verktoygrupper.js
  // («Måleverktøy», «Bygg Info», «Planlegging», «Visning», «Storm-Byggeplass»). Kortene sa
  // «Mål» og «Utseende» lenge etter at gruppene ble omdøpt (Emil 08.09) —
  // test-hjelp.mjs sjekker nå at hvert gruppenavn står i et kort.
  // ---------- Byggeplass ----------
  {
    hvor: "begge", ikonNavn: "lastned", ny: "2026-12-09",
    tittel: "Nedlasting og roller",
    tekst: "Hva du kan gjøre, kommer av rollen din. Prosjektleder, kontor og firma-admin kan opprette nye byggeplass-prosjekter; BAS og montør kan ikke, men kan bli lagt til som eier. Montører, og alle som kommer inn med montørkoden eller ansattkoden på byggeplassen, kan se modellen, tegningene og dokumentene i appen, men ikke laste dem ned, skrive ut eller åpne originalen. Det hindrer vanlig nedlasting og deling – det som vises på skjermen, kan likevel tas skjermbilde av. Firma-admin får Admin-knappen med Brukere og Byggeplass-prosjekter for sitt eget selskap."
  },
  {
    hvor: "bygg", ikonNavn: "hjul",
    tittel: "Slik ser du deg rundt",
    tekst: "Dra med én finger for å snu modellen. To fingre flytter den og zoomer. Har du gått deg bort, trykker du Vis alt — da kommer hele bygget tilbake på skjermen. Navigasjonshjulet gir hver bevegelse sin egen flate å dra i, uten mus."
  },
  {
    hvor: "bygg", ikonNavn: "markering",
    tittel: "Trykk på noe for å se hva det er",
    tekst: "Ett trykk på en bjelke, en vegg eller et dekke gir deg navn, type og mål. Trykk utenfor modellen for å slippe den igjen."
  },
  {
    hvor: "bygg", ikonNavn: "mikrofon",
    tittel: "Meld et avvik uten å skrive",
    tekst: "Trykk Markering, og så på stedet i modellen der feilen er. Du kan snakke inn meldingen i stedet for å skrive den, og legge ved bilde."
  },
  {
    hvor: "bygg", ikonNavn: "hake",
    tittel: "Uten dekning mister du ingenting",
    tekst: "Alt du melder legger seg i kø på telefonen og sendes av seg selv når du får nett igjen. Du kan lukke siden i mellomtiden."
  },
  {
    hvor: "bygg", ikonNavn: "materiell",
    tittel: "Fargede stabler viser leveranser",
    tekst: "De fargede stablene med navnelapp er materiell som skal ligge akkurat der — plater, panel, kassetter og veggelementer. Kommer det en leveranse, ser du her hvor den skal. Lappen sier hva det er og hvor mange."
  },
  {
    hvor: "bygg", ikonNavn: "rigg",
    tittel: "Riggen på tomta",
    tekst: "Brakker, toalett, container, byggegjerde, porter og piler for kjøretøy og gående viser hvordan riggen er planlagt. Navnelappen på hvert objekt sier hva det er. Riggen kan bare endres på kontoret."
  },
  {
    hvor: "bygg", ikonNavn: "kote",
    tittel: "Terrenget rundt bygget",
    tekst: "Terrenget og kartet rundt bygget er det prosjektlederen satte opp på kontoret. Brakker og gjerde står på bakken. Blir telefonen treg, slår du av Vis terreng under Innstillinger."
  },
  {
    hvor: "bygg", ikonNavn: "sok",
    tittel: "Verktøyene ligger i grupper",
    tekst: "Knappene øverst — Måleverktøy, Bygg Info, Planlegging, Visning og Storm-Byggeplass — bytter hvilke verktøy verktøylinja viser. Framdriftsplan ligger i Planlegging. Er et verktøy borte, ligger det i en annen gruppe."
  },
  {
    hvor: "bygg", ikonNavn: "tegning",
    tittel: "Tegningen ligger på markeringen",
    tekst: "En markering kan ha en arbeidstegning festet til seg, åpnet på riktig side. Trykk på tegningen på kortet til markeringen, så hentes den fra byggeplass-lenka — uten innlogging."
  },
  {
    hvor: "bygg", ikonNavn: "lastned",
    tittel: "Tidligere revisjoner",
    tekst: "Koden åpner alltid nyeste modell. Historikk (i Storm-Byggeplass) viser tidligere revisjoner av samme fil — de arkiveres av seg selv hver gang en endret modell lastes opp — så du kan åpne den du sto med i går."
  },
  {
    hvor: "bygg", ikonNavn: "innstillinger",
    tittel: "Still inn det du trenger",
    tekst: "Under Innstillinger velger du språk, slår på kantlinjer som gjør det lettere å skille objektene fra hverandre, slår på evig zoom for å komme helt inntil en detalj, og skrur minikartet av eller på. Valgene huskes på telefonen din."
  },

  // ---------- Kontor ----------
  {
    hvor: "kontor", ikonNavn: "apne",
    tittel: "Åpne en modell",
    tekst: "Åpne henter en IFC fra maskinen din, Bibliotek henter den fra SharePoint. Du kan også dra fila rett inn i vinduet."
  },
  {
    hvor: "kontor", ikonNavn: "hake",
    tittel: "Grønn prikk: du er logget inn",
    tekst: "Prikken øverst til høyre viser om du er logget inn med Microsoft-kontoen. Grønn betyr logget inn, rød betyr ikke logget inn. Trykk på den røde for å logge inn. Bibliotek, delte markeringer, Planner og lagring av terreng og rigg i SharePoint virker bare når den er grønn."
  },
  {
    hvor: "kontor", ikonNavn: "sok",
    tittel: "Verktøyene ligger i seks grupper",
    tekst: "Måleverktøy, Bygg Info, Planlegging, Visning, Storm-Byggeplass og Dokumentasjon øverst bytter hvilke verktøy verktøylinja viser. Bygg Info er det du leser av modellen (markeringer, mengder, priser, laster); Planlegging er det du lager rundt den (terreng, rigg, støpeplan, framdrift og vær). Hold musepekeren over en knapp, så står det hva den gjør."
  },
  {
    hvor: "kontor", ikonNavn: "markering",
    tittel: "Markeringene er arbeidslista",
    tekst: "En markering kan få ansvarlig, frist og en oppgave i Planner. Ringen rundt skifter farge etter hvor nær fristen er — eller velg Egendefinert under Farge og gi den en egen farge. Arbeidstegninger fra SharePoint og sjekklister festes til markeringen, og sjekklista kan lastes ned som PDF."
  },
  // ---------- Nytt 23.–25.11 (Emil 25.11: «legg inn funksjonene som ikke ligger i hjelp») ----------
  {
    hvor: "kontor", ikonNavn: "markeringer", ny: "2026-11-25",
    tittel: "Rød prikk: noen andre har endret modellen",
    tekst: "Har noen andre lagret markeringer, rigg, framdrift, støpeplan, ferdigmeldinger, grupper eller prosjektinfo på modellen du har åpen, får SharePoint-prikken oppe til høyre en rød prikk. En rød stripe under toppen sier hva som er endret og av hvem. Trykk Hent endringene: bare det som er endret hentes, og modellen, kameraet og det du har åpent blir stående. Senere skjuler stripa til neste endring, og et trykk på prikken viser lista. Det du lagrer selv, gir aldri prikk."
  },
  {
    hvor: "kontor", ikonNavn: "kote", ny: "2026-11-25",
    tittel: "Kote: er kotene meter over havet?",
    tekst: "Starter bygget mellom −5 og +5 m, vet ikke Storm IFC om kotene er meter over havet eller målt fra bygget. Da står det en gul «?» på Kote, og første gang du tar en kote spør Storm IFC: Er dette riktig kote? Svar Ja, kotene er riktige, eller trykk på en flat, vannrett flate du kjenner koten til (for eksempel overkant gulv) og skriv koten fra tegningen. Hele modellen flyttes like mye. Koten kan også settes i Innstillinger → Prosjektinfo. Den lagres i SharePoint og gjelder for kollegaene, byggeplassen og terrenget. Koter skrives som på tegningene: +6,000."
  },
  {
    hvor: "kontor", ikonNavn: "innstillinger", ny: "2026-11-25",
    tittel: "Prosjektinfo fra Storm Prosjekter",
    tekst: "Er modellen koblet til en jobb i Storm Prosjekter (Modell-feltet på prosjektet), fylles Prosjektinfo i Innstillinger ut av seg selv: navn, nummer, byggherre, prosjektleder, telefon og byggeplassens adresse. ✓ hentet betyr at feltet kom derfra. Skriver du noe annet, står det ✎ endret her, og feltet røres ikke. Hent på nytt fra Storm Prosjekter overskriver alt (kan angres). Bare koblingen huskes – informasjonen hentes fersk hver gang modellen åpnes."
  },
  {
    hvor: "kontor", ikonNavn: "markering", ny: "2026-11-25",
    tittel: "Ny markering: maler, ansvarlig og frist",
    tekst: "Malene øverst (Mangler armering, Feil høyde …) fyller teksten med ett trykk, og + Egen lager din egen. Ansvarlig viser bare folkene som er lagt inn på jobben i Storm Prosjekter: prosjektledere, BAS og kontakter som er Storms ansatte. Er ingen lagt inn, vises alle ansatte. Ansvarlig og frist fylles ut fra standarden for faget (Innstillinger → Nye markeringer) eller den du brukte sist. Lagrer du uten tekst, får du et varsel – markeringen forsvinner ikke."
  },
  {
    hvor: "kontor", ikonNavn: "rediger", ny: "2026-11-25",
    tittel: "Endre mange markeringer på én gang",
    tekst: "Trykk Velg i markeringslista og kryss av markeringene. Shift + klikk velger alt imellom, og Velg alle tar hele lista. Trykk Endre N markeringer og sett ansvarlig, frist eller status for alle samtidig – det som står på (uendret), røres ikke. Én Ctrl+Z angrer alt."
  },
  {
    hvor: "kontor", ikonNavn: "framdrift", ny: "2026-11-25",
    tittel: "Framdrift: per etasje, gjenta og ferdigmeld",
    tekst: "Lag trinn per etasje gir ett trinn per etasje med det du har valgt, og du ser det i 3D før du lagrer. Etter et nytt trinn kommer Gjenta handlingen: de samme elementene i de andre etasjene, ett nytt trinn per etasje. Navnet på trinnet foreslås av seg selv (for eksempel «Søyler HEB200 2. etasje») – trykk Tab for å bruke forslaget. ✓ Alt ferdig på trinnet ferdigmelder alt i trinnet på én gang, med datoen du velger."
  },
  {
    hvor: "kontor", ikonNavn: "rigg", ny: "2026-11-25",
    tittel: "Riggen og bygget på tomta",
    tekst: "Riggen står fast på tomta. Flytter eller dreier du bygget på terrenget, kommer det en melding med Flytt riggen med bygget – trykk den hvis riggen skal stå likt rundt bygget. Hentes terrenget et helt annet sted, følger riggen bygget av seg selv. Står noe over 1 km unna (lagt inn med et annet terreng), får du Flytt dem til bygget. Alt kan angres med Ctrl+Z."
  },
  {
    hvor: "kontor", ikonNavn: "lastned", ny: "2026-11-25",
    tittel: "Legg i prosjekt",
    tekst: "Last ned ▾ → Legg i prosjekt legger fila rett i prosjektmappa til jobben i Storm Prosjekter, i riktig undermappe. Jobben finnes fra modellen; har jobben flere selskaper (Storm Entreprenør, Betong og Stål), velger du hvilket, og fila havner i mappa til det selskapet. Du ser mappa før du trykker, og kan endre undermappen. Signerte dagsrapporter legges der av seg selv."
  },
  {
    hvor: "begge", ikonNavn: "skjul",
    tittel: "Skjul markeringer du er ferdig med",
    tekst: "Øyet på hver markering i lista skjuler den i modellen uten å slette noe — den står blass i lista, så du finner den igjen. Knappen øverst i lista skjuler eller viser alle på én gang."
  },
  {
    hvor: "kontor", ikonNavn: "planner",
    tittel: "Planner svarer tilbake",
    tekst: "Krysser noen av oppgaven i Planner, blir markeringen Løst av seg selv, og en grønn stripe i markeringen sier hvem som lukket den. Angre i stripa setter markeringen tilbake og åpner oppgaven igjen i Planner. Åpnes oppgaven igjen i Planner, kommer en gul stripe: velg Sett til Pågår eller Behold Løst. Er oppgaven slettet i Planner, sier en grå stripe fra, og du kan lage en ny. Planner sjekkes når modellen åpnes og når du åpner markeringslista."
  },
  {
    hvor: "kontor", ikonNavn: "markeringer",
    tittel: "BCF-import: saker fra RIB og ARK",
    tekst: "BCF-import (i Dokumentasjon eller PDF-menyen) leser en .bcfzip fra Solibri, BIMcollab eller Revit. Sakene deles i tre: nye markeringer, saker som finnes fra før og oppdateres, og saker der elementet ikke finnes i modellen. Du ser hva som endres før du trykker Importer. Status, frist og kommentarer oppdateres; teksten og ansvarlig hos Storm overskrives aldri — står det noe annet i fila, kommer det som en kommentar. Samme fil to ganger gir ingen dubletter, og hele importen angres med Ctrl+Z."
  },
  {
    hvor: "kontor", ikonNavn: "lag",
    tittel: "Lag: modeller oppå hovedmodellen",
    tekst: "Lag (i Bygg Info) legger armering, stål eller andre fagmodeller oppå hovedmodellen. Velg en IFC fra biblioteket eller disken og trykk Legg til — eller dra fila rett inn i den stiplede ruta. IFC-en gjøres om i bakgrunnen mens hovedmodellen blir liggende. Kortet viser antall, vekt og dimensjoner; for armering regnes vekten ut fra diameter, lengde og antall stenger. Trykk på et element i laget for nøkkeltall, Bare dette laget eller Skjul dette laget. Lagene kan også skjules under Farger i Visning. Ferdige lag lagres i SharePoint og åpnes raskt neste gang."
  },
  {
    hvor: "kontor", ikonNavn: "lag",
    tittel: "Lag: juster plassering",
    tekst: "Ligger et lag litt feil oppå hovedmodellen, trykker du Juster plassering på kortet. Høyde fra etasjer sammenligner etasjene med samme navn og foreslår hvor mye laget skal flyttes opp eller ned (for eksempel −120 mm). Midtpunkt: klikk en søyle eller pæl i hovedmodellen og så den samme i laget, så legges midtpunktene sett ovenfra oppå hverandre. Flytt med tastene: piltastene flytter øst, vest, nord og sør, Z eller rullehjulet fram flytter opp, X eller rullehjulet bak flytter ned. Velg 1, 10 eller 100 mm per trykk, Shift gir 1 mm. Esc avslutter, og hele flyttingen kan angres med Ctrl+Z. Nullstill går tilbake til plasseringen fra Revit. Justeringen lagres og brukes igjen neste gang samme lag legges på samme hovedmodell."
  },
  {
    hvor: "kontor", ikonNavn: "lag",
    tittel: "Lag: modellgruppe og mengder per lag",
    tekst: "Øverst i Lag-panelet kan du lagre det som er åpent som en modellgruppe: hovedmodellen og lagene med farge, gjennomsiktighet og justering. Velg gruppen i lista og trykk Åpne, så åpnes alt med ett trykk, også på en annen PC. Gruppene og lagene lagres i SharePoint, så du må være logget inn. Står det «Ikke lagret — logg inn på SharePoint» med rødt på et lag-kort, er laget ikke lagret ennå; det lagres av seg selv når du logger inn. Mengder per lag (under kortene) viser hver type (som i Mengder) og armeringen per diameter med stenger, løpemeter og vekt. Velg enhet per rad (lm, m², m³, stk eller kg): isolasjon står i m² og betong i m³ fra start, og valget huskes. Armeringen telles slik også når den er åpnet som hovedmodell (IFC). Excel-knappen lager ett ark per lag, et sammendrag og et ark per bøyeform for armeringen."
  },
  {
    hvor: "kontor", ikonNavn: "kollisjon",
    tittel: "Kollisjon: armering utenfor betongen og stål som går inn",
    tekst: "Fanen Kollisjon i Lag-panelet (den kommer når et lag er lagt til) kontrollerer hvert lag mot hovedmodellen. Armering mot betong: finner armering som stikker utenfor betongen, og for liten overdekning hvis du skriver inn kravet fra RIB (tomt felt = ikke kontrollert). Stål, rør og andre lag: finner det som går inn i betongen (å ligge an mot er i orden). Trykk Kjør kontroll. Pilene nederst går gjennom funnene ett og ett og zoomer dit. Godkjenn det som er riktig (for eksempel oppstikk til neste støp) med en kort begrunnelse, eller lag en markering. Status (Ny, Godkjent, Løst) lagres i SharePoint, så neste kjøring viser bare det som er nytt — og det RIB har rettet, blir Løst av seg selv. BCF og Excel lages fra lista."
  },
  {
    hvor: "kontor", ikonNavn: "fdv",
    tittel: "FDV: én gruppe per vare, med PDF-ene og objektene",
    tekst: "FDV (i Dokumentasjon) samler FDV-dokumentene. Slipp PDF-ene for en vare (FDV, produktdatablad, ytelseserklæring, samsvarserklæring) i ruta, så blir det en FDV-gruppe. Klikk så objektene i 3D som hører til — de blir blå. Et nytt klikk tar et objekt ut igjen, så det er lett å rette en feil. «Marker alle like» tar med alle av samme Revit-type. Samme vare kan ha mange navn i modellen; det er derfor objektene, ikke navnene, kobles til gruppa. Modellen fargelegges: grønn = gruppa har alle dokumentene, gul = noe mangler, rød = objektet er ikke i noen gruppe. FDV-pakke laster ned Excel-register og en ZIP med PDF-ene sortert per gruppe. Gruppene og PDF-ene lagres i SharePoint (FDV), så du må være logget inn."
  },
  {
    tittel: "FDV-bibliotek og varer uten 3D",
    hvor: "kontor", ikonNavn: "fdv",
    tekst: "Hver FDV-gruppe du lager, havner av seg selv i FDV-biblioteket (fanen Bibliotek i FDV-panelet) — med PDF-ene og Revit-typene du koblet. Åpner du et nytt prosjekt med de samme typene, foreslår Storm varen i en gul boks: trykk Bruk, så kommer PDF-ene og objektene inn med en gang. I Bibliotek-fanen kan du søke og hente en vare selv. Tar du en hel type ut av en gruppe, glemmer biblioteket den koblingen. Varer som ikke finnes i modellen (skruer, byggeskum, spiker) skriver du inn under «Varer uten 3D-modell» i gruppa, med mengde og enhet — eller lag en «Ny vare uten PDF» og legg PDF-en på senere. De kommer med i status (raden Uten 3D) og i FDV-pakken."
  },
  {
    hvor: "kontor", ikonNavn: "stope",
    tittel: "Sjekkliste før støp per etappe",
    tekst: "Hver etappe i Støpeplan har en sjekkliste «Før støp». Trykk «Start sjekkliste» på etappekortet, og huk av punktene etter hvert — det står hvem som huket av og når. Når alt er huket av, signerer du med fingeren eller musa (samme signaturboks som Dagsrapport). Først da kan etappen settes «Klar til støp». Tas et punkt av etterpå, faller signaturen og «klar» bort. PDF-knappen gir sjekklista med signatur. Punktene er forslag: vil dere ha egne, legg malen for-stop.json i SharePoint-mappa Sjekklister og endre den der. På byggeplass-siden kan basen huke av, ta bilde av punktet og signere med fingeren på telefonen. Det kommer inn her (merket «byggeplassen», med bilde) når du trykker Storm-Byggeplass, og Teams får beskjed når lista er ferdig huket av og når den er signert."
  },
  {
    hvor: "kontor", ikonNavn: "kran",
    tittel: "Løfteplan: klarer kranen løftene?",
    tekst: "Løfteplanen ligger inni tårnkranen i Rigg (trykk på kranen), og Dokumentasjon → Løfteplan går rett dit. Skriv inn «Maks last ytterst på bommen» i kranens felt, ved siden av svingradius = bomlengde. Den lasten brukes helt ut til bommens ende, så du er på den sikre siden. Legg til vekten av løfteutstyret (åk, stropper), og velg om radius skal måles til midten av elementet eller til hjørnet lengst unna. Huk av hvilke materialgrupper kranen løfter — plasstøpt betong løftes ikke, så Betong er av til du slår den på for betongelementer. Materiell (bunkene) er et eget punkt: skriv vekten på bunken rett i lista, så sjekkes også den. Vekten tas fra Mengder. Modellen og Excel-arket farges likt: grønn under 80 % av kapasiteten, gul 80–99 %, rød 100 % eller mer, grå når vekten er ukjent eller elementet er utenfor lastkurven. Trykk på en rad for å gå til elementet. Excel gir hele lista og kranens tall, og de røde kan bli markeringer. Maks last må komme fra kranleverandørens datablad."
  },
  {
    hvor: "kontor", ikonNavn: "tegning",
    tittel: "Dagsrapport: én rapport per dag",
    tekst: "Dagsrapport ligger i Rapport-menyen (Dokumentasjon), bare på kontorsiden. Uke-stripa viser hvilke dager som er levert, hvilke som er utkast og hvilke arbeidsdager som mangler (rødt). Været fylles inn av seg selv fra adressen i Prosjektinfo. Du fyller ut bemanning (firma, fag, antall, timer), utført arbeid og hindringer og avvik, og kan legge ved bilder. «Samme som sist» henter bemanningen fra forrige rapport. Signer og lag PDF låser rapporten og legger PDF-en i SharePoint. Ny versjon lager en kopi du kan endre, og den signerte blir liggende. Hele uka som PDF gir en forside med uka i tall og avvik, og så hver dag."
  },
  {
    hvor: "kontor", ikonNavn: "utseende",
    tittel: "Visning: snitt, etasjer og farger",
    tekst: "Snitt skjærer bort deler av modellen så du ser innenfor, Etasjer viser én etasje om gangen, Gjennomsiktig lar det bak skinne gjennom, og Farger lar deg fargelegge eller skjule elementtyper. Angre (Ctrl+Z) tar tilbake mål, koter, farger, snitt og skjuling."
  },
  {
    hvor: "kontor", ikonNavn: "sammenlign",
    tittel: "Sammenlign to revisjoner",
    tekst: "Åpne den gamle modellen og trykk Sammenlign (i Bygg Info) — da tas et avtrykk. Åpne så den nye, og alt som er nytt, fjernet eller flyttet fargelegges og listes opp."
  },
  {
    hvor: "kontor", ikonNavn: "rediger",
    tittel: "Endringsmelding fra modellen",
    tekst: "Etter Sammenlign (i Bygg Info) åpner du Endringsmelding: mengdeendringen per elementtype, med pris fra Priskalkulasjon. Kryss av linjene, velg enhet og skriv tittel. Lag EM-utkast tar før- og etter-bilder av hver endring (bare de elementene vises) og fyller ut EM-skjemaet. EM-en lagres internt i SharePoint og følger aldri med ut til byggeplassen. I fanen Endringsmeldinger finner du alle: åpne skjemaet, last ned PDF (bildene står på egne sider bakerst) og flytt den fra Opprettet til Sendt og Fullført (godkjent eller avvist). Mengdene er et anslag fra modellen, ikke oppmål."
  },
  {
    hvor: "kontor", ikonNavn: "lastned",
    tittel: "Få modellen ut på plassen",
    tekst: "Byggeplass lager en lett kopi og en QR-kode. Montøren trenger verken app eller innlogging — bare koden."
  },
  {
    hvor: "kontor", ikonNavn: "materiell",
    tittel: "Vis leverandøren hvor varene skal ligge",
    tekst: "Materiell (i Storm-Byggeplass) legger 3D-objekter av TRP-plater, sandwichpanel og forskalingskassetter inn i modellen. Sett mål, farge, navn og antall — navnet står på en lapp på objektet, og alt følger med ut til byggeplass-lenka."
  },
  {
    hvor: "kontor", ikonNavn: "boks",
    tittel: "SW-generator: veggelementer på stålet",
    tekst: "SW-generator (i Storm-Byggeplass) leser søylene i en stålmodell, finner fasadene og legger sandwich-elementer med gulv og ringmur på dem. Hver seksjon i panelet er lukket — trykk på overskriften for å åpne den. Sett gulv, ringmur og elementmål, og trykk Generer SW + gulv/ringmur. Juster elementer lar deg dra skjøtene etterpå."
  },
  {
    hvor: "kontor", ikonNavn: "boks",
    tittel: "Utsparinger: dører, vinduer og porter",
    tekst: "Marker utsparing: trykk på flatene rundt åpningen i modellen — innsiden av søylene på sidene og undersiden av bjelken over. Finn utsparinger foreslår åpninger ut fra stålet; godkjenn dem du vil ha og slett resten. Typen (Port, Dør, Vindu) styrer beslag og navnet på tegninga, og kan byttes i lista."
  },
  {
    hvor: "kontor", ikonNavn: "boks",
    tittel: "Innervegger og egne fasader",
    tekst: "Innervegger finnes ikke av seg selv: trykk Ny innervegg, marker søylene veggen skal stå på og pek på siden. De får sin egen SW-serie, tegning og liste. Velger automatikken feil fasader, kan du sette dem for hånd under Fasader på samme måte."
  },
  {
    hvor: "kontor", ikonNavn: "tegning",
    tittel: "SW-resultatet ut av huset",
    tekst: "Last ned liste (Excel) gir SW-lista og et Materiell-ark med skruer, beslag, hatprofil og skum per fasade. Last ned instruksjonstegning (PDF) gir A0-tegninga med Storm-tittelfelt fra Utfyll PDF. Lagrede SW-resultater husker hele resultatet med navn, så du kan hente det inn igjen."
  },
  {
    hvor: "kontor", ikonNavn: "boks",
    tittel: "Tak: TRP-plater på de øverste bjelkene",
    tekst: "Tak (i Storm-Byggeplass) er et eget verktøy og virker med og uten veggelementer. Med fallretning Automatisk legger platene seg langs de øverste bjelkene, så saltak, pulttak og valmtak blir riktige av seg selv. Trykk Generer tak, juster platene om du må, og last ned lista (Excel). Taket blir stående når veggene genereres på nytt."
  },
  {
    hvor: "kontor", ikonNavn: "boks",
    tittel: "Blikk ligger i SW-generatoren",
    tekst: "Når veggelementene er generert, dukker seksjonen Blikk opp nederst i SW-generatoren. Der genereres toppbeslag, bunnbeslag, hjørnebeslag og hatprofil rundt elementene, med egne profilmål for fasader og innervegger. Blikket regnes av veggene og følger med når de endres."
  },
  {
    hvor: "begge", ikonNavn: "fokus",
    tittel: "Objektgrupper",
    tekst: "Velg elementer med shift-klikk eller shift-dra, åpne Grupper (i Bygg Info) og lagre utvalget med navn. Trykk på en lagret gruppe for å hente den fram: alt annet skjules og kameraet flyr dit. Vis alle henter tilbake resten."
  },
  {
    hvor: "kontor", ikonNavn: "kote",
    tittel: "Terrenget rundt bygget",
    tekst: "Terreng (i Planlegging) henter høydedata og kart fra Kartverket for en adresse. Flytt og roter bygget på plass, skriv gulvkoten fra tegningen og trykk Lagre terreng — da kommer terrenget av seg selv neste gang modellen åpnes, også hos kollegaene. Publiser Byggeplass tar terrenget og kartet med ut til byggeplass-lenka. Plasseringen er omtrentlig og skal aldri brukes til utstikking."
  },
  {
    hvor: "kontor", ikonNavn: "boks",
    tittel: "Plate med egen form",
    tekst: "Plata under bygget kan ha fri form. Under Utskjæring rundt bygget velger du Form: Egendefinert og trykker punkt for punkt på bakken. Trykk på det første punktet for å lukke formen — Ferdig virker ikke før den er lukket. Etterpå kommer det gule prikker langs kanten hver 5. meter: dra i dem for å justere, dobbeltklikk på kanten for en ny prikk, og trykk på en prikk og Delete for å fjerne den. Massene regnes innenfor formen."
  },
  {
    hvor: "kontor", ikonNavn: "kote",
    tittel: "Heve og senke områder på plata",
    tekst: "Under Utskjæring rundt bygget: velg Firkant og dra ut en boks på plata, eller Egendefinert og tegn formen punkt for punkt som du tegner plata (trykk på første punkt for å lukke, så Ferdig). Skriv høyden — minus senker (byggegrop), pluss hever — og kanten 1:n (0 er loddrett vegg). Kanten regnes innover fra omrisset. Et område kan ligge helt inni et annet, for eksempel en heissjakt i byggegropa; da regnes høyden fra bunnen av det ytre. Områder kan ikke delvis overlappe og må ligge på plata. Gropene og haugene er med i massene og vises på byggeplass-siden."
  },
  {
    hvor: "kontor", ikonNavn: "utseende",
    tittel: "Fargeområder på plata",
    tekst: "Under Utskjæring rundt bygget → Fargeområder: velg Firkant og dra ut en boks, eller Egendefinert og tegn formen punkt for punkt. Velg type — grus, asfalt, pukk, gress, vann/søle eller egen farge — og gi det gjerne et navn. Fargeområdet legger seg oppå plata og gropene og påvirker ikke massene. Arealet står i Mengder, og fargene kommer med i tegnforklaringen på riggplanen og ut til byggeplass-siden."
  },
  {
    hvor: "kontor", ikonNavn: "markering",
    tittel: "Fest bygget med landmålerens koordinater",
    tekst: "Under Fest til landmålerens koordinater i Terreng-panelet: trykk Velg i modellen, trykk på et hjørne, og skriv nord (x) og øst (y) fra landmåleren. Velg koordinatsystemet landmåleren bruker (UTM32, UTM33 eller NTM). To hjørner gir også rotasjonen og en kontroll av avstanden. Bygget låses til du trykker Løsne bygget."
  },
  {
    hvor: "kontor", ikonNavn: "mengder",
    tittel: "Skjæring og fylling",
    tekst: "Under Masser under plata i Terreng-panelet står hvor mye som må graves bort og fylles inn ned til planum — gulvkote minus oppbygging, eller en planumkote du skriver selv. Kryss av for å se det i rødt og blått i terrenget. Skråningene rundt plata er med (1:1,5 i skjæring og 1:2 i fylling som standard — endre dem etter massene). Tallene er et overslag: terrenget er skannet før graving. Helningen kan settes ulikt per side, og Last ned masser gir et Excel-ark til kalkylen."
  },
  {
    hvor: "bygg", ikonNavn: "stope",
    tittel: "Støpeplanen",
    tekst: "Har prosjektlederen laget en støpeplan, står knappen Støpeplan i Planlegging. Betongen er farget etter etappen den støpes i: full farge er støpt, svakere farge kommer senere. Tidslinjen nederst viser datoene — dra i den for å se hvordan det skal se ut en annen dag, og trykk I dag for å komme tilbake. Trykk på et felt på plata for etappe, dato og mengde."
  },
  {
    hvor: "kontor", ikonNavn: "stope",
    tittel: "Støpeplan: etapper, felt og tidslinje",
    tekst: "Støpeplan (i Planlegging) deler støpene i etapper. Trykk + Legg til på etappen og velg elementene i modellen, eller + Felt for å tegne et felt på plata — dra hjørner og kanter for å justere. Merk som støpt når etappen er ferdig. Tidslinjen nederst viser planen på en valgt dag, og Vis etappeplan skrur fargingen av og på. Planen følger med ut til byggeplassen når du trykker Storm-Byggeplass."
  },
  {
    hvor: "bygg", ikonNavn: "framdrift",
    tittel: "Ferdigmelding på byggeplassen",
    tekst: "Har prosjektlederen laget en framdriftsplan, står «Ferdig i planen» øverst i Framdriftsplan-panelet. Trykk Ferdigmeld, trykk på det som er montert — elementer, SW-elementer og takplater blir blå (trykk igjen for å ta det ut) — og trykk Lagre. Det sendes til prosjektlederen; uten nett ligger det på telefonen og sendes når du har dekning. Det som er ferdig fra før, er grønt mens panelet er åpent. Ikke ferdig virker på samme måte og tar det tilbake."
  },
  {
    hvor: "bygg", ikonNavn: "framdrift",
    tittel: "Framdriftsplanen",
    tekst: "Har prosjektlederen laget en framdriftsplan, står knappen Framdriftsplan i Planlegging. Panelet viser trinnene med datoer og hva som utføres i hvert. Dra glideren nederst for å se hva som er bygget en bestemt dag: det som kommer senere er skjult, det som er i arbeid tones inn, og materiellbunkene blir mindre etter hvert som det de er levert til monteres — antallet på navnelappen teller ned. Trykk på et trinn for å gå dit det er ferdig, Spill av for å se hele planen, og I dag for å komme tilbake."
  },
  {
    hvor: "kontor", ikonNavn: "framdrift",
    tittel: "Framdriftsrapport: hvor langt har vi kommet?",
    tekst: "Fanen Rapport i Framdriftsplan viser hvor mye som er ferdig — totalt og per elementtype. Trykk Ferdigmeld, trykk på det som er ferdig i modellen (shift + dra for mange) og trykk Ferdig. Ikke ferdig virker på samme måte og tar det tilbake. Den hvite streken på hver linje er der planen sier dere skal være i dag, regnet jevnt over hvert trinn fra Fra- til Til-dato. Farge: grønn i rute, gul litt bak, rød forsinket. Modellen farges likt: grønn ferdig, gul pågår, rød skulle vært ferdig, grå ikke startet. To nedlastinger: Intern (plan mot faktisk, trinn, forsinkede og hvert objekt i Excel) til dere selv, og Status (bare % ferdig per elementtype) til byggherre og andre mottakere. Telles i antall objekter, arbeidsdager er mandag–fredag."
  },
  {
    hvor: "kontor", ikonNavn: "framdrift", ny: NY_VERSJON,
    tittel: "Rapport for ett fag",
    tekst: "I fanen Rapport i Framdriftsplan velger du hva rapporten gjelder under Rapport for: Hele bygget, eller ett fag som Stål, Betong, SW-elementer eller Takplater (knappene lages av modellen). Egendefinert gir de samme nedtrekkene som i Mengder: objekttype og materiale. Tallene, S-kurven, PDF og Excel gjelder da bare faget, og resten av bygget blir grått i modellen. Fint til en underentreprenør som bare har ansvar for sitt fag. Valget huskes for modellen. Storm Prosjekter får fortsatt framdriften for hele bygget."
  },
  {
    hvor: "kontor", ikonNavn: "framdrift",
    tittel: "Framdriftsplan: trinn, glider, PDF og video",
    tekst: "Framdriftsplan (i Planlegging) deler arbeidet i trinn med Fra- og Til-dato. Trykk + Legg til på trinnet og velg det som utføres da — elementer, SW-elementer, takplater, blikk, rigg, materiell og markeringer (trykk, eller shift + dra en boks). Det som allerede ligger i et trinn, er skjult mens du velger. − Fjern tar ting ut igjen. Glideren nederst viser bygget en valgt dag, og materiellbunkene brukes opp etter hvert som det de er levert til monteres. Last ned PDF gir én side per trinn, Lag video en film der kameraet går rundt bygget — videoen lagres i SharePoint, og PDF-en får en QR-kode til den. Planen følger med ut til byggeplassen når du trykker Storm-Byggeplass."
  },
  {
    hvor: "kontor", ikonNavn: "vaer",
    tittel: "Vis vær: været på byggeplassen en bestemt dag",
    tekst: "Vis vær (i Planlegging) viser været på byggeplassens adresse fra Innstillinger → Prosjektinfo. Velg dag i kalenderen — den står på i dag når den åpnes — og dra glideren for å se hver time: temperatur, vind og vindkast, regn og snø. Øverst svarer den på tre spørsmål: kan tårnkrana gå, kan vi støpe, og blir det frost? Grensene for varsel stiller du selv. Bakover i tid vises målt vær, framover MET-varselet (ca. 9–10 dager). Kryss av for å vise været i Framdriftsplan og i 3D — det følger også med ut til byggeplassen."
  },
  {
    hvor: "kontor", ikonNavn: "laster",
    tittel: "Snø & Last: veiledende laster",
    tekst: "Snø & Last (i Bygg Info) regner snølasten på hver takflate og vindtrykket på fasadene og et flatt tak. Skriv inn kommuneverdiene fra standarden eller RIBs lastforutsetninger (sk,0, Hg, Δsk, vb,0), velg terrengkategori og vindretning, og trykk Vis snølast eller Vis vindlast for å se lastene i farger i modellen. Taket Automatisk bruker tak-generatorens regler (de øverste bjelkene), og fasadene er kantene av byggets omriss — likt med og uten veggelementer. Høyden over havet kan hentes fra terrenget. Dette er en veiledende kontroll — den erstatter ikke RIB."
  },
  {
    hvor: "kontor", ikonNavn: "pris",
    tittel: "Priskalkulasjon: mengder × priser til Excel",
    tekst: "Priskalkulasjon (i Bygg Info) lager en kalkyle av mengdene i modellen. Legg til poster Fra modellen (objekttype og materiale, som i Mengder), med Marker i modellen (trykk på det som skal med og så Ferdig) eller som Egen linje. Velg enhet — m³, m², lm, stk eller kg — og fyll inn enhetspris og påslag. Objekter med flere materialer, som et gulv med betong og isolasjon, blir én post per materiale. Øyet viser postens objekter i 3D."
  },
  {
    hvor: "kontor", ikonNavn: "lastned",
    tittel: "Priskalkulasjon: kilde, lagring og Excel",
    tekst: "Kilde velger om mengden kommer fra 3D-geometrien eller fra tallene prosjekterende har lagt i IFC-fila; Geometri / fila viser begge og avviket i farger. Prisene lagres bare i SharePoint, én liste per prosjektnummer (Innstillinger → Prosjektinfo) — er du ikke logget inn, lagres de ikke. Last ned Excel gir kalkylen med formler og ferdige summer, et kontrollark som viser hvordan hvert tall er regnet, og alle elementene per post."
  },
  {
    hvor: "kontor", ikonNavn: "rigg",
    tittel: "Rigg: planlegg riggen på tomta",
    tekst: "Rigg (i Planlegging) setter brakker, toalett, container, strømskap, vannkran, søppelcontainer, lys, parkering, lagrings- og vaskeområde på tomta. Trykk på en type i katalogen, og så der den skal stå. Trykk på et objekt for å flytte, rotere, redigere eller slette det. Endringene lagres med en gang i SharePoint, så alle med tilgang ser det samme."
  },
  {
    hvor: "kontor", ikonNavn: "rigg",
    tittel: "Byggegjerde, port og piler",
    tekst: "Velg Byggegjerde og dra en boks på bakken, så legger gjerdet seg langs omrisset. Dra i prikkene for å forme det, og dobbeltklikk på et panel for en ny skjøt. Trykk på to paneler ved siden av hverandre og velg Gjør om til port. Pilene for kjøretøy og gående tegnes punkt for punkt: klikk for hvert knekkpunkt, og dobbeltklikk eller trykk Ferdig pil for å avslutte."
  },
  {
    hvor: "kontor", ikonNavn: "tegning",
    tittel: "Riggplanen ut av huset",
    tekst: "Last ned riggplan (PDF) gir et A3-ark med planen sett ovenfra, nummererte objekter, Hva er hva og bilder fra fire sider. Velg målestokk, eller la den stå på Automatisk så hele riggen får plass. Til bestilling teller opp det som skal leies. Lagrede riggplaner tar vare på en versjon med navn. Riggen følger med til byggeplass-lenka, der montøren ser den, men ikke kan endre den."
  },
  {
    hvor: "kontor", ikonNavn: "tegning",
    tittel: "Ta arbeidet ut igjen",
    tekst: "Alt som lager en fil ligger i Dokumentasjon. Rapport gir en PDF med bilder og status. Riggplan og SW-tegning laster ned PDF-ene fra Rigg og SW-generator med valgene du har satt der. BCF-eksport gir en fil som Solibri, Dalux og Revit kan åpne. Del visning (i Storm-Byggeplass) lager en lenke som gjenskaper akkurat denne visningen hos andre. BCF-import leser saker fra RIB eller ARK inn som markeringer, og en ny fil oppdaterer sakene i stedet for å lage dubletter."
  },
  {
    hvor: "kontor", ikonNavn: "innstillinger",
    tittel: "Alt du kan stille inn",
    tekst: "Under Innstillinger ligger måleenhet og desimaler, kantlinjer på geometrien, bakgrunnsfarge, minikart, ViewCube, modellens enhet og egne hurtigtaster. Er du logget inn, følger valgene deg til alle maskiner."
  }
];

// ═══════════════════════ REN LOGIKK ═══════════════════════

// Hvilke kort gjelder for denne utgaven? `lett` = byggeplass-siden.
export function kortFor(lett) {
  const min = lett ? "bygg" : "kontor";
  return KORT.filter(k => k.hvor === "begge" || k.hvor === min);
}

// Neste/forrige med stopp i begge ender. Egen funksjon fordi feilen man gjør
// her — å la indeksen gå til -1 eller forbi siste kort — gir et tomt kort uten
// at noe kaster, og et tomt kort ser ut som at appen har hengt seg.
export function gaTil(indeks, steg, antall) {
  if (!(antall > 0)) return 0;
  const n = Number(indeks) || 0;
  return Math.max(0, Math.min(antall - 1, n + (Number(steg) || 0)));
}

// Skal gjennomgangen komme av seg selv? Bare på byggeplass-siden, og bare
// første gang på denne telefonen. Prosjektlederen sitter ved siden av den som
// bygget verktøyet; montøren gjør ikke det, og han trykker aldri på et
// spørsmålstegn han ikke vet finnes.
export function skalVisesAvSegSelv(lett, alleredeVist) {
  return !!lett && !alleredeVist;
}

// Er kortet nytt for den som sist så hjelpen på versjon `sett`? (datoene
// sammenlignes som tekst: «2026-11-25» > «2026-10-01»)
export function erNy(k, sett) {
  return !!(k && k.ny) && String(k.ny) > String(sett || "");
}
export function harUsette(liste, sett) {
  return (liste || []).some(k => erNy(k, sett));
}
function lesSett() { try { return localStorage.getItem(SETT_NOKKEL) || ""; } catch (_) { return ""; } }
function skrivSett(v) { try { localStorage.setItem(SETT_NOKKEL, v); } catch (_) { /* uten lagring: merket står */ } }

// ═══════════════════════ NETTLESER ═══════════════════════

// 📚 SIDE 1 ER EN INNHOLDSLISTE (Emil 13.10): «side 1 i hjelpekortet skal være
// en katalog med overskriften til alle kortene, sånn at hvis man vil vite om
// punkt 25 … kan du bare trykke på den … i stedet for å trykke 24 ganger».
// Innholdslista er et eget kort FØRST i bunken (indeks 0). De ekte kortene
// beholder numrene sine 1, 2, 3 … — «punkt 25» i lista er kort 25 av N.
export const INNHOLD = { katalog: true, ikonNavn: "sok", tittel: "Innhold", tekst: "Trykk på et kort for å gå rett dit." };
export function bunke(lett) {
  return [INNHOLD].concat(kortFor(lett));
}

let kort = [];
let nå = 0;
// Hva du hadde sett da hjelpen ble åpnet – «NY» står hele den første gangen
let settVedÅpning = "";

// Teksten øverst: «Innhold» på lista, «25 av 43» på kortene (lista telles ikke)
export function tellerTekst(indeks, antallMedInnhold) {
  if (indeks === 0) return t("Innhold");
  return t("{0} av {1}", indeks, antallMedInnhold - 1);
}

function tegnKatalog() {
  const liste = $("hkKatalog");
  if (!liste) return;
  liste.innerHTML = kort.slice(1).map((k, i) =>
    '<button type="button" class="hk-kat-rad" data-til="' + (i + 1) + '">' +
      '<span class="hk-kat-nr">' + (i + 1) + "</span>" +
      '<span class="hk-kat-ikon">' + ikon(k.ikonNavn) + "</span>" +
      '<span class="hk-kat-tittel"></span>' +
      (erNy(k, settVedÅpning) ? '<span class="hk-ny">' + t("NY") + "</span>" : "") + "</button>").join("");
  // Titlene settes som tekst, ikke HTML — de kommer fra ordboken
  liste.querySelectorAll(".hk-kat-tittel").forEach((el, i) => { el.textContent = t(kort[i + 1].tittel); });
}

export function tegn() {
  const boks = $("hjelpKort");
  if (!boks || !kort.length) return;
  const k = kort[nå];
  const sisteKort = nå === kort.length - 1;
  boks.classList.toggle("hk-pa-innhold", !!k.katalog);

  const ikonEl = $("hkIkon");
  if (ikonEl) ikonEl.innerHTML = ikon(k.ikonNavn);
  const tit = $("hkTittel");
  if (tit) tit.textContent = t(k.tittel);
  const tek = $("hkTekst");
  if (tek) { tek.textContent = t(k.tekst); tek.scrollTop = 0; }
  const liste = $("hkKatalog");
  if (liste) {
    liste.style.display = k.katalog ? "" : "none";
    if (k.katalog) tegnKatalog();
  }
  const innhold = $("hkInnhold");
  if (innhold) {
    innhold.textContent = t("Innhold");
    innhold.style.visibility = k.katalog ? "hidden" : "";
  }

  // Prikkene gjelder de ekte kortene — lista har ingen prikk
  const prikker = $("hkPrikker");
  if (prikker) prikker.innerHTML = k.katalog ? "" : kort.slice(1).map((_, i) =>
    '<span class="hk-prikk' + (i + 1 === nå ? " på" : "") + '"></span>').join("");

  const forrige = $("hkForrige");
  if (forrige) {
    forrige.textContent = t("Forrige");
    // Borte, ikke bare låst, på det første kortet: en grå knapp som ikke gjør
    // noe er et spørsmål brukeren må bruke tid på å svare seg selv på. Og med
    // display: none fyller «Neste» hele bredden på kort 1 — den største
    // trykkflaten akkurat der en førstegangsbruker skal komme i gang.
    forrige.style.display = nå === 0 ? "none" : "";
  }
  const neste = $("hkNeste");
  if (neste) neste.textContent = sisteKort ? t("Ferdig") : t("Neste");

  const teller = $("hkTeller");
  if (teller) teller.textContent = tellerTekst(nå, kort.length);
}

export function gaTilKort(indeks) {
  if (!kort.length) return;
  nå = gaTil(Number(indeks) || 0, 0, kort.length);
  tegn();
}

export function apneHjelp(start) {
  const boks = $("hjelpKort");
  if (!boks) return;
  kort = bunke(LETT);
  if (kort.length < 2) return;
  nå = gaTil(Number(start) || 0, 0, kort.length);
  settVedÅpning = lesSett();
  tegn();
  boks.classList.add("open");
  // Sett nå: neste gang står det ikke «NY», og prikken på knappen går bort
  const nyest = kort.reduce((m, k) => (k.ny && String(k.ny) > m ? String(k.ny) : m), "");
  if (nyest && nyest > settVedÅpning) skrivSett(nyest);
  oppdaterPrikk();
  const knapp = $("btnHjelp");
  if (knapp) knapp.classList.add("active");
}

export function lukkHjelp() {
  const boks = $("hjelpKort");
  if (boks) boks.classList.remove("open");
  const knapp = $("btnHjelp");
  if (knapp) knapp.classList.remove("active");
  // Har du sett den én gang, skal den ikke komme av seg selv igjen — uansett
  // om du bladde til siste kort eller lukket på kort 1. Den som lukker har
  // svart på spørsmålet.
  if (!S.settings.hjelpVist) { S.settings.hjelpVist = true; writePrefs(); }
}

export function erApen() {
  const boks = $("hjelpKort");
  return !!(boks && boks.classList.contains("open"));
}

function bytt(steg) {
  const forrigeIndeks = nå;
  nå = gaTil(nå, steg, kort.length);
  if (nå === forrigeIndeks && steg > 0) { lukkHjelp(); return; }   // sto på siste = Ferdig
  tegn();
}

// Språkbytte: i18n.js kaller denne. Uten den ville kortet blitt stående på
// forrige språk til man bladde videre.
S.rebuildHjelp = () => { if (erApen()) tegn(); };

// Kalles av afterLoad() i ifc.js når en modell er ferdig lastet. Grunnen til at
// den ligger på en krok og ikke på en import: hjelp.js skal ikke kjenne til
// lastingen, og ifc.js skal ikke kjenne til kortene.
S.visForsteHjelp = () => {
  if (skalVisesAvSegSelv(LETT, S.settings.hjelpVist)) apneHjelp(0);
};

// Rød prikk på Hjelp-knappen så lenge det finnes kort for denne siden du ikke har sett
export function oppdaterPrikk() {
  const k = $("btnHjelp");
  if (!k) return;
  let p = k.querySelector(".hjelp-ny-prikk");
  const vis = harUsette(kortFor(LETT), lesSett());
  if (vis && !p) { p = document.createElement("span"); p.className = "hjelp-ny-prikk"; p.setAttribute("aria-hidden", "true"); k.appendChild(p); }
  if (!vis && p) p.remove();
}
oppdaterPrikk();

const knapp = $("btnHjelp");
if (knapp) knapp.addEventListener("click", () => { erApen() ? lukkHjelp() : apneHjelp(0); });

const neste = $("hkNeste");
if (neste) neste.addEventListener("click", () => bytt(1));
const forrige = $("hkForrige");
if (forrige) forrige.addEventListener("click", () => bytt(-1));
const lukk = $("hkLukk");
if (lukk) lukk.addEventListener("click", lukkHjelp);
const tilInnhold = $("hkInnhold");
if (tilInnhold) tilInnhold.addEventListener("click", () => gaTilKort(0));
const katalog = $("hkKatalog");
if (katalog) katalog.addEventListener("click", (e) => {
  const rad = e.target.closest && e.target.closest(".hk-kat-rad");
  if (rad) gaTilKort(Number(rad.dataset.til));
});

// Trykk på sløret utenfor kortet lukker. Sjekken på e.target er det som skiller
// «trykket utenfor» fra «trykket på kortet» — uten den lukket hvert trykk på
// selve teksten hele gjennomgangen.
const overlegg = $("hjelpKort");
if (overlegg) overlegg.addEventListener("click", (e) => { if (e.target === overlegg) lukkHjelp(); });

// Piltaster på PC. Esc håndteres i ui.js sammen med resten av lukkingen, så
// rekkefølgen mellom paneler, dialoger og denne står ett sted.
window.addEventListener("keydown", (e) => {
  if (!erApen()) return;
  if (e.key === "ArrowRight") { e.preventDefault(); bytt(1); }
  if (e.key === "ArrowLeft") { e.preventDefault(); bytt(-1); }
});
