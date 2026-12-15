# Phase 1 — trusted HTTPS on one local network

Can an ordinary guest browser scan the [prototype party link](local-party-network.md#approved-prototype-scope), open this Windows computer over trusted HTTPS, and send and recover a disposable photo without special configuration? Test one network first. Preserve the results from each step so a failed connection can be distinguished from a failed photo transfer.

The [standalone prototype](../../scripts/network-prototype/README.md) is implemented. The [party link evidence](../operations/network-party-link.md#evidence-from-december-14-2026) records cookie scope, DNS publication and resolver checks, certificate issuance, QR decoding and host-side TLS. The [live trial](#live-results-on-december-15-2026) passed on one network. Proceed to portability with the physical invitation check carried forward.

## Prototype boundaries

Use independent entry points in the existing npm workspaces. Reuse the React photo picker, device-side JPEG preparation and QR components. Run without PostgreSQL, Garage, Docker, SQLite or Electron.

| Location | Responsibility |
| --- | --- |
| `client/src/network-prototype/` | Host dashboard and guest test screens |
| `server/src/network-prototype/` | Fastify listeners, anonymous sessions, private file transfers and Sharp thumbnail generation |
| `scripts/network-prototype/` | Build, configuration checks, startup and shutdown |
| `.local/network-prototype/` | Git-ignored runtime configuration, protected certificate material and temporary photos |

Run `npm run prototype:network` from the root to build the frontend, validate configuration, check ports, start the prototype and open the dashboard. The dashboard explains missing setup requirements even when guest HTTPS cannot start.

- **Host computer.** Bind the dashboard to loopback only. Show network and certificate status, the QR, connected devices, results and a stop control. Keep configuration, diagnostics and shutdown unavailable through the guest listener.
- **Guest browser.** Serve the guest page, API and transfers from one LAN HTTPS origin. Issue a secure, host-only session cookie automatically. Restore that temporary session when the browser reopens during the run. Only the uploading session can retrieve its gallery photos and thumbnails. No teams, PINs or saved games participate.
- **Both views.** Provide responsive, accessible English and Spanish controls. Make pending, success, failure and retry states easy to distinguish. Defer production pixel-art styling.

## Initial preflight observations

- The existing [phone gateway](../../scripts/phone-settings.mjs) derives both listener and browser addresses from one IP. Separate the private bind address from the stable public hostname. The [existing probe](../../scripts/phone-probe.mjs) verifies a short upload through Garage. A host-side read alone cannot demonstrate that a phone retrieved its own photo.
- A read-only listener check on December 14 found no active listeners on TCP 443 or 24443. Check again when starting. Use 24443 if 443 cannot be used, include it in the URL and keep it stable. Report an actual bind failure separately from a firewall or guest reachability failure.
- A local source check of The Crowded Table found bearer-token API requests and no explicit parent-domain authentication cookie in the reviewed client or server sources. Confirm deployed cookie scope and any edge-issued cookies before activating a party hostname. Check names and scope without collecting values. Resolve any sensitive cookie shared with party hosts before going live.

## Rehearsal procedure

1. **Local rehearsal.** Run `npm run test:prototype:network` and `npm run verify` from the root. The automated trial uses isolated temporary directories. Keep the host dashboard and stop action on the computer. Serve guests from the selected LAN address. Test the guest and host flows with a test-only client trust configuration. This establishes behavior only. Keep OS and browser trust settings unchanged.
2. **DNS resolution.** For a new trial, choose an unused random label beneath `play.thecrowdedtable.app`. Recheck DNS and issuance policy. Manually create a Cloudflare DNS-only A record for the selected private IPv4 address with a 60-second TTL. Compare the authoritative answer, public resolver and default network resolver. If filtered, record the failure and try a compatible network. Do not change the router's security settings.
3. **Certificate.** For new issuance, use win-acme with [manual DNS-01 validation](https://www.win-acme.com/reference/plugins/validation/dns/manual) for the exact hostname and [PEM export](https://www.win-acme.com/reference/plugins/store/pemfiles) for Fastify. Set the temporary TXT value for each challenge, verify it, then remove that value after validation. Rehearse on Let's Encrypt staging before obtaining a production certificate. Protect the private key outside version control. No zone credentials in the app, new trusted roots, public tunnel or port forwarding.
4. **Connection proof.** Scan the QR from a fresh browser session with normal certificate checks. Show a short, random run identifier on the dashboard and guest screen. Confirm a fresh exchange with this host and compare the connection address with the selected LAN address. A cached page or a same-computer check alone cannot establish phone reachability.
5. **Photo proof.** Compare the byte count and SHA-256 digest of the device-prepared JPEG immediately before upload, the file read back from disk on the host and the gallery file downloaded by the guest. All three must match. Verify the Sharp thumbnail separately. The original camera file and the thumbnail are different representations and fall outside the digest comparison.
6. **Rehearsal and handoff.** Run automated browser and API checks before device testing. Stop both listeners and automatically remove test photos and thumbnails after the run. Retain the protected certificate, hostname and QR for Phase 2. Remove the trial address when no longer needed.

## Live results on December 15, 2026

**Proceed to Phase 2.** The iPhone reached this Windows 11 x64 host over one internet-connected Wi-Fi network with ordinary Safari trust. English and Spanish photo transfers, private retrieval, integrity, restoration and cleanup passed. For [#84](https://github.com/JonDManningDev/birthday-photo-bingo/issues/84) and [#76](https://github.com/JonDManningDev/birthday-photo-bingo/issues/76), the owner accepted the phone's on-screen QR scan and the [separate print-layout decode](../operations/network-party-link.md#evidence-from-december-14-2026). Scanning a physical printout remains unverified. Use the **same paper invitation on both networks** in [Phase 2](local-party-network.md#approved-prototype-scope).

The automated checks passed before the device rehearsal. `npm run test:prototype:network` passed 26 of 26 tests and `npm run verify` passed type checking, lint, tests and builds.

### Device observations

The host resolver matched the selected Wi-Fi address, the certificate passed validation and the process serving the dashboard owned the HTTPS listener on that address at TCP 443. The operator confirmed fresh sessions, normal certificate checks without warnings or special setup, and the current dashboard code on both guest screens.

| Check | iPhone 14 Safari, primary | BlueStacks Android Pie 64-bit Chrome, supplementary |
| --- | --- | --- |
| Entry | Scanned the on-screen QR. Safari connected over the LAN. | USB camera scan produced no navigation. Cause unknown. Pasting the party link worked. Chrome connected from the host computer. |
| English and Spanish | Used both languages. One rear camera photo, one front camera photo and two from the library. | Used both languages. Two USB camera photos and two from the library. |
| Private retrieval | All four gallery JPEGs verified and all four thumbnails displayed. | All four gallery JPEGs verified and all four thumbnails displayed. No iPhone photos appeared. |
| Close and reopen | The same session recovered all four photos. | The same session recovered all four photos. |
| Separate session | Private Browsing opened an empty gallery. Direct gallery and thumbnail requests both returned `not_found`. | Incognito opened an empty gallery and denied both direct image requests. |
| Original session after denial | Photos remained accessible. | Photos remained accessible. |

The emulator supplied browser and camera coverage only. Its QR navigation remains unverified. The iPhone provided the evidence for guest Wi-Fi reachability.

### Dashboard evidence

The [sanitized snapshot](network-trial.json) was saved from the local dashboard API in the [Save results format](../../scripts/network-prototype/README.md#read-and-keep-the-results) and checked against the live results before shutdown. The trust field reflects the operator's observations. The 36 reports cover eight connections, eight verified uploads, 20 thumbnail displays including repeat views, zero reported failures and zero retries. The emulator scan produced no dashboard report.

| Session | Route | Connections | Verified photos | Thumbnail displays |
| --- | --- | ---: | --- | ---: |
| 1 · Safari | LAN | 2 | 1–4 | 8 |
| 2 · Safari Private Browsing | LAN | 1 | None | 0 |
| 3 · Chrome on BlueStacks | Host | 3 | 1–4 | 12 |
| 4 · Desktop Chrome | Host | 1 | None | 0 |
| 5 · Chrome Incognito on BlueStacks | Host | 1 | None | 0 |

Five sessions include two remote sessions on one phone. The desktop session supplied no device evidence. For each verified upload, the prepared JPEG, stored file read back from disk and downloaded gallery JPEG matched in both byte count and SHA-256. Each took one compression attempt and stayed below 2 MiB.

| Measurement | iPhone | BlueStacks |
| --- | ---: | ---: |
| Original bytes | 1,757,503–3,488,715 | 57,140–730,095 |
| Prepared JPEG bytes | 697,525–1,220,355 | 34,775–124,153 |
| Preparation (ms) | 80–1,154 | 21.8–49.2 |
| Upload (ms) | 63–148 | 8.6–13.7 |
| Upload throughput (MB/s, decimal) | 7.81–17.25 | 4.04–10.61 |
| Download (ms) | 66–95 | 3.7–5.1 |

These ranges exclude time choosing photos. The first Safari connection reported cached or reused DNS, 14 ms for TCP + TLS and 10 ms for the run check. Safari Private Browsing measured 251 ms, 26 ms and 6 ms respectively. The snapshot retains each observation, including cached or reused timings where no separate duration could be measured.

### Shutdown and remaining risks

The first PowerShell stop request used an unsupported media type. The trial remained active and its results were unchanged. A bodyless dashboard stop request with the dashboard origin returned HTTP 204. The process exited, ending the five in-memory sessions, and neither TCP listener remained. The sole temporary folder containing eight JPEGs and eight thumbnails disappeared automatically. No temporary transfers remained.

The protected settings, certificate chain, private key and QR remained in place with unchanged modification times. The DNS record was left intact. Recheck certificate validity before moving networks. This run leaves address propagation, resolver filtering, guest isolation and reconnection timing on a second network untested.
