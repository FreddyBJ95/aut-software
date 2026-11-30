# Instrumentværktøj

En mobil PWA til instrumentarbejde med dansk, norsk bokmål og engelsk brugerflade. Den kan installeres fra browseren og virker offline efter den første gennemførte indlæsning.

- Pt100/Pt1000 med temperaturskyder, testpunkter og omregning fra målt modstand.
- Analoge signaler med justerbar LRV/URV og skalering i begge retninger.
- Hydrostatisk niveau og differenstryk med valgfri massetæthed og standardtyngdeaccelerationen 9,80665 m/s².
- Omregning af tryk mellem bar, mbar, Pa, kPa, MPa og psi.
- Kalibreringsafvigelse med absolut tolerance i den valgte enhed. Fortegnet er instrumentvisning minus reference.
- Ohms lov og effekt i en resistiv DC-kreds.

Simulatoren beregner nominelle værdier lokalt. Pt100/Pt1000 følger Callendar–Van Dusen-kurven i IEC 60751 fra −200 til 850 °C. Se [Texas Instruments, A Basic Guide to RTD Measurements](https://www.ti.com/lit/an/sbaa275a/sbaa275a.pdf) og [NISTs trykomregning](https://www.nist.gov/pml/owm/metric-si/unit-conversion/pressure-and-gas-flow-unit-conversions).

## Lokal start og test

Kør fra repoets rod:

```sh
python3 -m http.server 8080
node instrumentvaerktoj/model.test.mjs
```

Åbn <http://localhost:8080/instrumentvaerktoj/>. Produktionsadressen er <https://freddybj95.github.io/aut-software/instrumentvaerktoj/>. Service workeren gemmer udelukkende appens egne filer. Opdatér cacheversionen i sw.js, når disse filer ændres.
