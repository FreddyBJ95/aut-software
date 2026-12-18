# InterDok SiteTrack

Importér tags fra InterDok, og registrér placeringer og billeder på anlægsrundgangen. [Åbn SiteTrack fra Aut-software](https://freddybj95.github.io/aut-software/interdok-sitetrack/source/)

Appen åbner på sin egen adresse, hvor den kan læse de rundgange, der allerede er gemt på telefonen. Åbn den med internet første gang, og føj den til hjemmeskærmen via browserens menu. Under brug læser appen de hentede appfiler fra sin cache. Taglister, placeringer og billeder bliver i enhedens lokale lager.

## Eksportér og saml rundgange

1. Vælg **Menu → Søg efter opdatering** på begge telefoner, mens de har internet. Vælg **Genindlæs**, hvis en opdatering er klar.
2. Åbn rundgangen og vælg **Tagliste → Eksportér**. Gem filen på telefonen. Den indeholder tags, registreringer, billeder og markeringer.
3. Send selv filen videre via en løsning, der er godkendt til projektet, fx virksomhedens OneDrive. **En .sitetrack-fil er ukrypteret.** SiteTrack uploader ikke filen.
4. På modtagerens telefon kan du vælge **Rundgange → Importér rundgang** og åbne filen. Hvis rundgangen allerede findes, kan du sammenligne de to versioner.
5. Vil du samle flere filer, så åbn den lokale rundgang og vælg **Tagliste → Saml → Åbn kollegaens fil**. Gennemgå forskellene, vælg hvilke ændringer du vil beholde, og gem. Den tidligere version ligger i **Menu → Papirkurv**. Brug **Åbn næste fil** for hver kollega og til sidst **Eksportér samlet rundgang**.

Start med den samme rundgang på alle telefoner, så filerne har samme projekt-id. Du kan stadig åbne en ældre krypteret tekstfil med den oprindelige nøgle.

## Hent en tagliste fra InterDok på pc

Vælg **Importér tagliste** på telefonen. Brug **Scan tagliste fra InterDok** til pc'ens QR-kode, eller vælg **Vælg JSON-fil**.

[Kildekode i source-mappen](./source/)
