# TagDok

[Åbn TagDok](https://freddybj95.github.io/aut-software/tagdok/) i Chrome eller Edge. Appen har norsk brugerflade og kan installeres fra browseren. Vent på «Klar for frakoblet bruk», før du går offline.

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

## Tegninger og rapporter

- En skabstegning deles af alle rækker med samme skabsnummer. Billeder og tagtegninger følger den valgte række.
- Gem PDF, JPG, PNG eller WebP som tegning, eller registrér et tegningsnummer alene. Vælg «Marker tag på tegning» og klik på placeringen på den ønskede side.
- Under «Rapport» vælger du rækker og enten fotorapport eller tabel. Vælg «Skriv ut / lagre PDF» for at udskrive eller gemme som PDF. Rapporten kan medtage tegningsreferencer. Originalerne følger med i sikkerhedskopien.

## Lagring og overførsel

Projektet ligger i browserens lokale IndexedDB. TagDok sender ikke regneark eller vedhæftede filer til GitHub. Appen deler webadresse på domæneniveau med de øvrige apps under freddybj95.github.io. Følg jeres egne regler for behandling af anlægsdata.

Brug «Sikkerhetskopi» for at gemme projektet og alle bilag i én ukrypteret ZIP-fil. Gem den et egnet sted, inden du rydder browserdata, skifter pc, browserprofil eller webadresse. «Åpne sikkerhetskopi» gendanner en separat kopi. En Excel-eksport indeholder kun kolonneværdierne.

## Vedligeholdelse

Appen er statisk med relative stier. Opdatér cacheversionen i sw.js ved ændringer. JSZip, PDF.js og Lucide ligger lokalt med licenser i assets. Hold regneark, sikkerhedskopier, billeder af anlæg og tekniske dokumenter uden for repoet.
