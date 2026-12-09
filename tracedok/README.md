# TraceDok

[Open TraceDok](https://freddybj95.github.io/aut-software/tracedok/)

TraceDok records instrument measurements, calibration work and service notes, then produces a simple customer report for printing or saving as PDF. It includes pH sampling from a tank, laboratory comparison, transmitter adjustment and general measurement records.

The current interface is Danish. Customer reports are available in Danish and Norwegian Bokmål.

Source location is `tracedok/` in [FreddyBJ95/aut-software](https://github.com/FreddyBJ95/aut-software/tree/main/tracedok).

## Hosting and local use

Serve this directory as static files. Its relative paths support both a website root and a folder such as `/aut-software/tracedok/`. Keep the files together, including `brand/mark.png`.

For local use, run the following command from this directory and open <http://localhost:8080/>.

```sh
python3 -m http.server 8080
```

Use HTTPS for a hosted installation. Browsers with installation support offer **Install app** or **Add to Home Screen**. Service workers also work on localhost for development. [Service worker registration](https://developer.mozilla.org/en-US/docs/Web/API/ServiceWorkerContainer/register)

After a successful initial online load and service-worker installation, the downloaded app files are available offline. The worker checks the network first and falls back to its cache. Its file list and cache names are scoped to this TraceDok installation. When changing the offline file set, update `files` and the cache version in `sw.js`.

## Field workflow

1. Record the customer, tank, technician and transmitter identifiers.
2. At the tank, enter the transmitter readings for each sample. In the laboratory, enter the matching sample result.
3. Set the method's offset. With an offset of `2.00`, a tank reading of `4.21` predicts `6.21` in the laboratory. A laboratory result of `6.30` gives a tank target of `4.30`.
4. Choose the adjustment reference for each transmitter and record the action and before/after readings. A second transmitter can use an adjusted transmitter's registered after reading directly as its target. An after reading of `4.31` therefore gives the second transmitter a target of `4.31`.
5. Enter the allowed deviation in **Vurdering**. The app evaluates the recorded final readings against that tolerance. An empty tolerance leaves the result **Ikke vurderet**.
6. Add customer comments and internal notes, select the report language and temperature option, and open the customer report to print or save a PDF.

## Records and backups

Measurement records and internal notes stay in browser storage for the current website origin. Browser profiles, devices and different origins have separate storage.

To move records from the earlier Site address, open that address in the browser containing the records, export a backup from the archive, open TraceDok at the new address and import the file. Backup files include internal notes. The customer report contains the customer-facing information.

The existing `maaledok.v1` storage keys and `maaledok` backup format are retained for compatibility. Earlier backups remain supported.

## Release checks

- Open the app at both a website root and a nested folder. Check the logo, manifest and service-worker registration.
- Verify the example above, including using the first transmitter's `4.31` after reading as the second transmitter's target. Check that the selected tolerance updates the assessment.
- Reload a saved record, then export and import a backup containing both older measurement types and the tank-sampling workflow.
- Preview Danish and Norwegian reports. Check the temperature preference and confirm that internal notes stay out of the customer report.
- After the service worker is active, switch the browser offline and reload the app. Restore connectivity and verify that current app files load. Check that other applications under the same origin retain their own caches.

## Open on your phone

Scan the QR code to open the app. Your browser can then install it or add it to the home screen.

![QR code for TraceDok](./TraceDok-QR.png)
