# Interlock Test Simulator

Mobilvenlig PWA til beregning og dokumentation af interlock-tests.

## Funktioner

- Instrumentprofiler for analoge og digitale signaler
- Tovejsskalering mellem procesværdi, procent, fysisk signal og PLC-råværdi
- Pt100 og Pt1000 efter IEC 60751 fra −200 til 850 °C. Simulatoren omregner mellem °C og Ω. Testsekvens og udskriftsrapport viser begge værdier for den valgte føler.
- Automatisk testsekvens for stigende og faldende interlocks
- Kombinér LL, L, H og HH i en analog profil. Hvert niveau har funktion (alarm/trip), egne aktiverings- og resetgrænser, forsinkelse og resettype. Pt100/Pt1000-starteksemplet bruger H-alarm ved 80 °C og HH-trip ved 100 °C.
- Registrér målte proces- og signalværdier, målt forsinkelse og anlæggets reaktion. Egne måle- og funktionspunkter kan indsættes før, mellem eller efter de genererede punkter. Ledningsbrud, kortslutning, alarmkvittering, tilbagemelding og genstart kan dokumenteres uden en nominel procesværdi. Forventet reaktion angives for den konkrete installation. Udskriften bruger opsætningen fra det tidspunkt, hvor sekvensen blev genereret.
- Lokal/offline lagring uden login
- Dansk, norsk og engelsk brugerflade
- JSON-import og -eksport samt udskriftsvenlig rapport

Appen er et beregnings- og dokumentationsværktøj. Den udsender ikke selv fysiske signaler.

## Fælles projekter

[Åbn serverudgaven](https://interlock-test-simulator.frederikbj1995.chatgpt.site/#team) for at dele komponentplaceringer, billeder, skemaer og testversioner med kolleger. En eksisterende lokal test kan flyttes ved at eksportere JSON under **Rapport** og importere filen under **Rapport** i serverudgaven. Vælg derefter **Del lokal test**.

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
