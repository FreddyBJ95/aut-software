const translations = new Map([
  ['Anlægsgennemgang','Anleggsgjennomgang','Plant inspection'],
  ['Projekter','Prosjekter','Projects'],
  ['Importér projekt','Importer prosjekt','Import project'],
  ['Eksportér projekt','Eksporter prosjekt','Export project'],
  ['Overfør projektfilen til den anden enhed, og vælg Importér projekt.','Overfør prosjektfilen til den andre enheten, og velg Importer prosjekt.','Transfer the project file to the other device and select Import project.'],
  ['Projekt importeret.','Prosjekt importert.','Project imported.'],
  ['Projekt opdateret med nye fejl og historiknoter fra filen.','Prosjektet er oppdatert med nye feil og historikknotater fra filen.','Project updated with new issues and history notes from the file.'],
  ['Projektet indeholder allerede alle fejl og historiknoter fra filen.','Prosjektet inneholder allerede alle feil og historikknotater fra filen.','The project already contains all issues and history notes from the file.'],
  ['Filen kunne ikke importeres. Vælg en komplet .anlaegslog-fil eksporteret fra appen.','Filen kunne ikke importeres. Velg en komplett .anlaegslog-fil eksportert fra appen.','Could not import the file. Choose a complete .anlaegslog file exported by the app.'],
  ['Filen indeholder et id, der er i konflikt med den lokale log. Importen blev afbrudt.','Filen inneholder en id som er i konflikt med den lokale loggen. Importen ble avbrutt.','An ID in the file conflicts with the local log. The import was cancelled.'],
  ['＋ Nyt projekt','＋ Nytt prosjekt','＋ New project'],
  ['Alle projekter','Alle prosjekter','All projects'],
  ['＋ Registrér fejl','＋ Registrer feil','＋ Log issue'],
  ['Etager og søjler','Etasjer og søyler','Floors and columns'],
  ['Etager','Etasjer','Floors'],
  ['Fx A12','F.eks. A12','E.g. A12'],
  ['Skriv søjlenummeret.','Skriv inn søylenummeret.','Enter the column number.'],
  ['Brug ét bogstav efterfulgt af et tal til hver søjle, fx A1 eller B12.','Bruk én bokstav etterfulgt av et tall for hver søyle, f.eks. A1 eller B12.','Use one letter followed by a number for each column, e.g. A1 or B12.'],
  ['Søjlenumre','Søylenumre','Column numbers'],
  ['Skriv én placering pr. linje.','Skriv én plassering per linje.','Enter one location per line.'],
  ['Gem placeringer','Lagre plasseringer','Save locations'],
  ['Firmalogo til rapporten','Firmalogo til rapporten','Company logo for the report'],
  ['Upload logo','Last opp logo','Upload logo'],
  ['Firmalogo','Firmalogo','Company logo'],
  ['Gem firmalogo','Lagre firmalogo','Save company logo'],
  ['Registrerede fejl','Registrerte feil','Logged issues'],
  ['Åbn fejlrapport','Åpne feilrapport','Open issue report'],
  ['Annullér','Avbryt','Cancel'],
  ['Nyt projekt','Nytt prosjekt','New project'],
  ['Bygning eller proces','Bygning eller prosess','Building or process'],
  ['Fx Neutraliseringsanlæg','F.eks. Nøytraliseringsanlegg','E.g. Neutralisation plant'],
  ['Skriv én placering pr. linje. Brug anlæggets egne betegnelser.','Skriv én plassering per linje. Bruk anleggets egne betegnelser.','Enter one location per line. Use the identifiers used at the plant.'],
  ['Opret projekt','Opprett prosjekt','Create project'],
  ['Registrér fejl','Registrer feil','Log issue'],
  ['Billeder','Bilder','Photos'],
  ['Nærbillede af fejlen','Nærbilde av feilen','Close-up of the issue'],
  ['Oversigt','Oversikt','Context'],
  ['Oversigtsbillede','Oversiktsbilde','Context photo'],
  ['Valgt nærbillede','Valgt nærbilde','Selected close-up'],
  ['Valgt oversigtsbillede','Valgt oversiktsbilde','Selected context photo'],
  ['Placering','Plassering','Location'],
  ['Etage','Etasje','Floor'],
  ['Søjlenummer','Søylenummer','Column number'],
  ['Skabs- eller følertag','Skap- eller følertag','Cabinet or sensor tag'],
  ['Fx SK-01 eller PT-201','F.eks. SK-01 eller PT-201','E.g. SK-01 or PT-201'],
  ['Maskine i nærheden','Maskin i nærheten','Nearby machine'],
  ['Fx ved pumpe P-201, på siden mod trappen','F.eks. ved pumpe P-201, på siden mot trappen','E.g. near pump P-201, on the side facing the stairs'],
  ['Fejltyper','Feiltyper','Issue types'],
  ['Ny fejltype','Ny feiltype','New issue type'],
  ['Fx Mangler blindprop','F.eks. Mangler blindplugg','E.g. Missing blanking plug'],
  ['Tilføj fejltype','Legg til feiltype','Add issue type'],
  ['Kommentar','Kommentar','Comment'],
  ['Historik','Historikk','History'],
  ['Interne noter følger med projektfilen og udelades fra fejlrapporten.','Interne notater følger med prosjektfilen og utelates fra feilrapporten.','Internal notes are included in the project file and excluded from the issue report.'],
  ['Ny intern note','Nytt internt notat','New internal note'],
  ['Gem note','Lagre notat','Save note'],
  ['Skriv en note.','Skriv et notat.','Enter a note.'],
  ['Note gemt.','Notat lagret.','Note saved.'],
  ['Beskriv fejlene ved placeringen','Beskriv feilene på stedet','Describe the issues at this location'],
  ['Gem registrering','Lagre registrering','Save issue'],
  ['Tilbage til projekt','Tilbake til prosjektet','Back to project'],
  ['Print / gem som PDF','Skriv ut / lagre som PDF','Print / save as PDF'],
  ['Handlingen kunne ikke gennemføres. Kontrollér browserens lagerplads og prøv igen.','Handlingen kunne ikke fullføres. Kontroller nettleserens lagringsplass og prøv igjen.','Could not complete the action. Check browser storage and try again.'],
  ['Skriv mindst ét søjlenummer.','Skriv minst ett søylenummer.','Enter at least one column number.'],
  ['etager','etasjer','floors'],
  ['søjler','søyler','columns'],
  ['Opret et projekt for den bygning eller proces, du skal gennemgå.','Opprett et prosjekt for bygningen eller prosessen du skal gå gjennom.','Create a project for the building or process you will inspect.'],
  ['Der er endnu ingen registrerede fejl.','Ingen feil er registrert ennå.','No issues logged yet.'],
  ['Nærbillede','Nærbilde','Close-up'],
  ['Vælg etage','Velg etasje','Select floor'],
  ['Vælg søjle','Velg søyle','Select column'],
  ['Skriv navnet på bygningen eller processen.','Skriv navnet på bygningen eller prosessen.','Enter the name of the building or process.'],
  ['Placeringer gemt.','Plasseringer lagret.','Locations saved.'],
  ['Vælg en fejltype, eller beskriv fejlen i kommentarfeltet.','Velg en feiltype, eller beskriv feilen i kommentarfeltet.','Select an issue type or describe the issue in the comment field.'],
  ['Registrering gemt.','Registrering lagret.','Issue saved.'],
  ['Fejl','Feil','Issue'],
  ['Søjle','Søyle','Column'],
  ['Firmalogo gemt.','Firmalogo lagret.','Company logo saved.'],
  ['Fejlrapport','Feilrapport','Issue report'],
  ['registrerede fejl','registrerte feil','logged issues'],
  ['Mangler kabelmærke','Mangler kabelmerking','Missing cable tag'],
  ['Mangler nippel','Mangler nippel','Missing cable gland'],
  ['Stue\n1. etage\n2. etage','Plan 0\n1. etasje\n2. etasje','Ground floor\nFloor 1\nFloor 2']
].map(([da, nb, en]) => [da, {da, nb, en}]));

const languageSelect = document.getElementById('language');
let language = localStorage.getItem('anlaegslog-language') || 'da';
const t = value => translations.get(value)?.[language] || value;
const staticLabels = [];
const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
while (walker.nextNode()) {
  const node = walker.currentNode;
  const label = node.textContent.trim();
  if (translations.has(label)) staticLabels.push([node, label]);
}
const staticAttributes = [...document.querySelectorAll('[placeholder], [alt]')].flatMap(node =>
  ['placeholder', 'alt'].filter(attr => translations.has(node.getAttribute(attr)))
    .map(attr => [node, attr, node.getAttribute(attr)])
);
function translatePage() {
  document.documentElement.lang = language;
  document.title = t('Anlægsgennemgang');
  languageSelect.value = language;
  for (const [node, label] of staticLabels) {
    const translated = t(label);
    if (node.parentElement instanceof HTMLTextAreaElement && node.parentElement.value === node.textContent) node.parentElement.value = translated;
    node.textContent = translated;
  }
  for (const [node, attr, value] of staticAttributes) node.setAttribute(attr, t(value));
}
translatePage();
