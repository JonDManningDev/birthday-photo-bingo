# Phase 1 — trusted HTTPS on one local network

Can an ordinary guest browser scan the [prototype party link](local-party-network.md#approved-prototype-scope), open this Windows computer over trusted HTTPS, and send and recover a disposable photo without special configuration? Test one network first. Preserve the results from each step so a failed connection can be distinguished from a failed photo transfer.

The [standalone prototype](../../scripts/network-prototype/README.md) is implemented. The [party link evidence](../operations/network-party-link.md#evidence-from-december-14-2026) records cookie scope, DNS publication and resolver checks, certificate issuance, QR decoding and host-side TLS. The live device trial and portability decision remain pending.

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

## Live verification still required

Use the [existing configuration and invitation](../operations/network-party-link.md#prove-a-fresh-guest-connection) for this trial. Confirm the default resolver works before scanning. Exercise both languages through the browser controls. Record failure, retry, session restoration and cleanup separately from the automated loopback checks.

| Check | iPhone 14 Safari, primary | BlueStacks Chrome, supplementary |
| --- | --- | --- |
| Scan QR and establish ordinary browser trust | Required | Required |
| Camera submissions | Two | Two where supported |
| Library submissions | Two | Two |
| Thumbnail display and three matching gallery digests | Every upload | Every upload |
| Reopen and retrieve with the same session | Required | Required |
| Deny another session access to gallery and thumbnail | Required | Required |

Record device, browser, network, trust outcome, available DNS and connection timings, original and JPEG sizes, conversion attempts and duration, upload duration and throughput, retrieval time and integrity results. Exclude user interaction. Distinguish cached and unavailable measurements. Keep photo contents, private keys and session credentials out of the results.

## Decision after the trial

Proceed to portability once the iPhone reaches the correct host with ordinary trust, the bilingual photo round trip succeeds, unauthorized reads fail and cleanup is verified. Record emulator limitations separately. A DNS answer alone, an ignored TLS warning or a successful loopback test cannot satisfy the connection check.
