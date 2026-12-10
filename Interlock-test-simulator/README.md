# Interlock Test Simulator

Mobilvenlig PWA til beregning og dokumentation af interlock-tests.

## Funktioner

- Instrumentprofiler for analoge og digitale signaler
- Åbn **Instrumentværktøj** fra topbjælken for at omregne mellem procesværdi, procent og fysisk signal.
- Pt100 og Pt1000 fra −200 til 850 °C. Testsekvens og udskriftsrapport viser °C og Ω for den valgte føler.
- Digitale profiler bruger 0/1 eller åben/lukket som udløsningstilstand. Kontrol af modsat tilstand, forsinkelse og reset kan tilvælges.
- Automatisk testsekvens for stigende og faldende interlocks
- Kombinér LL, L, H og HH i en analog profil. Hvert niveau har funktion (alarm/trip), egne aktiverings- og resetgrænser, forsinkelse, resettype og ét felt til forventet handling. Feltet kan beskrive både alarmer og anlæggets reaktion. Pt100/Pt1000-starteksemplet bruger H-alarm ved 80 °C og HH-trip ved 100 °C.
- Gem flere input- og udgangstags i tagoversigten. Et input kan knyttes til flere udgange, og en udgang kan have flere input som årsag.
- Søg fra input- eller udgangssiden. En forbindelse åbner den samme gemte sekvens og de samme resultater fra begge sider.
- Registrér målte proces- og signalværdier, målt forsinkelse og anlæggets reaktion. Egne måle- og funktionspunkter kan indsættes før, mellem eller efter de genererede punkter. Ledningsbrud, kortslutning, alarmkvittering, tilbagemelding og genstart kan dokumenteres uden en nominel procesværdi. Forventet reaktion angives for den konkrete installation. Udskriften bruger opsætningen fra det tidspunkt, hvor sekvensen blev genereret.
- Lokal/offline lagring af tags, forbindelser og testresultater uden login
- Dansk, norsk og engelsk brugerflade
- JSON-import og -eksport samt udskriftsvenlig rapport

## Testplan og rapport

Åbn **Testplan** for at oprette tags og knytte et input til den udgang, det påvirker. Søg efter et af de to tags for at åbne forbindelsens testsekvens og fortsætte arbejdet i **Instrumenter**, **Testsekvens** og **Rapport**. Hver forbindelse har sin egen gemte testopsætning og sine egne resultater. Vælg **Åbn enkeltstående test** for at gå tilbage til den enkeltstående test.

Brug **Eksportér testplan** og **Importér testplan** til JSON-backup af hele testplanen med tags, forbindelser og sekvenser. Under **Rapport** kan du fortsat eksportere den åbne sekvens som JSON eller udskrive den. Enkeltstående JSON-projekter importeres i den enkeltstående test.

Ældre JSON-filer kan stadig importeres. Tidligere alarm- og handlingstekster vises samlet under **Forventet handling**.

## Offentlig adresse

<https://freddybj95.github.io/aut-software/Interlock-test-simulator/>

På mobil kan appen installeres fra browserens menu med **Føj til hjemmeskærm** eller **Installer app**.

## Lokal udvikling

Start en server fra repositoryets rod:

```sh
python3 -m http.server 8080
```

Åbn derefter <http://localhost:8080/Interlock-test-simulator/>.

Kør testene med:

```sh
cd Interlock-test-simulator
npm test
```
