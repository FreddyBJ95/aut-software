# InterDok SiteTrack

Importér tags fra InterDok, og registrér placeringer og billeder på anlægsrundgangen. [Åbn SiteTrack fra Aut-software](https://freddybj95.github.io/aut-software/interdok-sitetrack/source/)

Appen åbner på sin egen adresse, hvor den kan læse de rundgange, der allerede er gemt på telefonen. Åbn den med internet første gang, og føj den til hjemmeskærmen via browserens menu. Under brug læser appen de hentede appfiler fra sin cache. Taglister, placeringer og billeder bliver i enhedens lokale lager.

## Overfør en rundgang mellem to telefoner

1. Vælg **Menu → Søg efter opdatering** på begge telefoner, mens de har internet. Vælg **Genindlæs**, hvis en opdatering er klar.
2. Forbind telefonerne til samme Wi-Fi. Selve overførslen kan foregå uden internet.
3. Vælg **Wi-Fi → Master** på den ene telefon, og vælg retning og rundgang. Vælg **Wi-Fi → Deltager** på den anden. Scan først masterens kode og derefter deltagerens svarkode. Vis kun koderne til den anden deltager.
4. Gem kopien på modtageren, eller gennemgå forskellene og saml rundgangene.

### Hvis masteren viser W5

Begge koder er læst. Hvis deltageren stadig viser svarkoden, kan du vælge **Master viser W5** under koden for at afslutte forsøget. Begge telefoner kan nu vise, om de fik svar.

Hvis SiteTrack foreslår **Manuel Wi-Fi-adresse**, skal du først finde den pågældende telefons egen IPv4-adresse i indstillingerne for det tilsluttede Wi-Fi. Start forfra på begge telefoner. Indtast adressen på den telefon, den tilhører, før du viser dens kode. Feltet er valgfrit. Adressen deles med den anden telefon i QR-koden, hvis browseren bruger et lokalt enhedsnavn. Adressen gemmes ikke i rundgangen.

Hvis netværket forhindrer direkte kontakt, kan afsenderen vælge **Gem krypteret fil** og overføre filen separat. Modtageren vælger **Modtag krypteret fil** og scanner afsenderens nye kode for at åbne filen.

[Kildekode i source-mappen](./source/)
