# TagDok

[Åbn TagDok](https://freddybj95.github.io/aut-software/tagdok/) i Chrome eller Edge. Appen har norsk brugerflade og kan installeres fra browseren. Vent på «Klar for frakoblet bruk», før du går offline.

## Opret tags med eller uden Excel

Vælg «Ny tag» på startsiden for at oprette et projekt uden en Excel-fil. I et åbent projekt tilføjer «Ny tag» en række. Tjek det foreslåede skabsnummer, eller skriv et nyt. Du kan lade det stå tomt og tilføje det senere med «Rediger». Tagnummeret er påkrævet.

«Lagre og legg til ny» beholder skabsnummeret og rydder de øvrige felter. Samme tagnummer kan bruges i forskellige skabe. TagDok afviser et gentaget tagnummer i samme skab, også hvis kun store og små bogstaver er forskellige.

## Import og søgning

Vælg Excel-filen, vælg arket og kontrollér kolonnerne i forhåndsvisningen. Overskrifterne står normalt i række 2, og første datarække er række 3. Appen læser XLSX, XLSM, CSV og TSV. Formler læses fra sidst gemte resultat. Makroer køres ikke.

| Kolonne | Indhold |
| --- | --- |
| A | Skabsnummer |
| B | Tagnummer |
| C | Nippeltilstand |
| D | Manglende tagskilt |
| E | Andre fejl |
| F | Placering |
| G | Kommentarer |

Du kan bruge skabsnummer og tagnummer hver for sig eller sammen. Brug «Alle kolonner» til fritekst eller vælg én kolonne. Se forklaringen ved «Kun avvik», og kontrollér at fortolkningen passer til jeres registreringer i C–E.

Hvis du vælger at opdatere et eksisterende projekt fra Excel, erstatter regnearket de importerede rækker og lokale ændringer på matchende tags. Manuelt oprettede tags, der mangler i filen, bliver i projektet. Tag en sikkerhedskopi først.

## Tegninger og rapporter

- En skabstegning deles af alle rækker med samme skabsnummer. Billeder og tagtegninger følger den valgte række.
- Gem PDF, JPG, PNG eller WebP som tegning, eller registrér et tegningsnummer alene. Vælg «Marker tag på tegning» og klik på placeringen på den ønskede side.
- I «Tagregister» henter «PDF» en tabel med alle søgeresultater. «Excel» henter de samme rækker som en ny .xlsx-fil med overskrifter i A2–G2 og data fra række 3. Originalfilen ændres ikke.
- Under «Rapport» kan du vælge de enkelte rækker. «Last ned PDF» følger valget mellem «Fotorapport» og «Tabell» og kan medtage tegningsreferencer. «Last ned Excel» giver de samme valgte rækker i kolonne A–G uden vedhæftede filer. «Skriv ut» åbner udskriftsvinduet.
- Du kan også hente hele registeret fra projektmenuen, selv med en aktiv søgning.

## Lagring og overførsel

Projektet ligger i browserens lokale IndexedDB. TagDok sender ikke regneark eller vedhæftede filer til GitHub. Appen deler webadresse på domæneniveau med de øvrige apps under freddybj95.github.io. Følg jeres egne regler for behandling af anlægsdata.

Brug «Sikkerhetskopi» for at gemme projektet og alle bilag i én ukrypteret ZIP-fil. Gem den et egnet sted, inden du rydder browserdata, skifter pc, browserprofil eller webadresse. «Åpne sikkerhetskopi» gendanner en separat kopi. En Excel-eksport indeholder kun kolonneværdierne.

## Vedligeholdelse

Appen er statisk med relative stier. Opdatér cacheversionen i sw.js ved ændringer. JSZip, PDF.js, pdf-lib og Lucide ligger lokalt med licenser i assets. Hold regneark, sikkerhedskopier, billeder af anlæg og tekniske dokumenter uden for repoet.
