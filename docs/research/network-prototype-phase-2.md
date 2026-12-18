# Phase 2 — one printed invitation on two networks

[Rehearsal #93](https://github.com/JonDManningDev/birthday-photo-bingo/issues/93) follows [Phase 1](network-prototype-phase-1.md) and the [amended specification #85](https://github.com/JonDManningDev/birthday-photo-bingo/issues/85). **Proceed to Phase 3 resilience testing. Both timed moves, the cold start and final cleanup passed.** The [manual rehearsal](#historical-manual-rehearsal) established trusted paper access, session continuity, privacy and photo integrity. Its timings cannot grade either move.

## Automated rehearsal preflight

The reviewed build at `e49fcee` passed all 80 checks in `npm.cmd run test:prototype:network`. `npm.cmd run verify` passed type checks, lint, all 97 project tests and both builds.

Before normal shutdown, all three manual steps and 24 reports matched the [saved evidence](network-trial-phase-2-b.json), including four verified uploads. **Stop trial** returned HTTP 204. The process exited, both listeners closed and the single temporary folder containing eight media files disappeared. The protected settings, certificate chain, key and retained QR image kept their original sizes and modification times.

The reviewed launcher started on B using the existing protected directory. The loopback dashboard returned HTTP 200 and recommended the sole eligible adapter, Ethernet, with the same address as the last manual step. At launch guest HTTPS was off, no network was confirmed, and there were no steps, guests or reports. No protected token file was present. Before creating the token, the operator shared Cloudflare’s summary showing a single DNS edit permission limited to the trial zone and a seven-day expiration. The operator subsequently confirmed **Record readable** before starting the setup leg, verifying read access only.

## Prepare the automated rehearsal

- A and B are separate internet-connected home routers on the same ISP. They may share upstream DNS. Record which dashboard alias represents each router and adapter in this run. Aliases can change with connection order. Use Wi-Fi on A and Ethernet on B for the Windows host, and each router’s Wi-Fi for the iPhone 14. Recheck internet access and distinct private IPv4 addresses. The same address permits a continuity check only.
- If the implementation changes, repeat the focused suite and project checks from the repository root before resuming the live rehearsal.
- Follow [temporary Cloudflare setup](../../scripts/network-prototype/README.md#temporary-cloudflare-access-on-this-windows-development-installation) on this Windows development installation only. A short-lived token with DNS editing limited to the trial zone still permits changes to unrelated records in that zone. Use `npm.cmd run prototype:cloudflare` under the launcher’s Windows account. Enter the token only at the hidden setup prompt for current-user protection.
- For a new launch, run `npm.cmd run prototype:network` using the original protected directory. Keep the hostname, port, certificate, paper invitation, resolvers, caches and security settings unchanged. Before any live edit, use **Check access** and verify the intended zone, original record, exact hostname, current address, single A record, **DNS only** and TTL 60 seconds. A successful read alone cannot establish write permission.

## Route and controls

**Setup from B to A.** The manual trial left the record pointing to Ethernet on B. Recheck this starting state, **Confirm network** on B, verify HTTPS and connect regular Safari using the paper. Use the move procedure below to reach A. Save this setup leg separately. If the starting state differs, resolve it before authorizing an update.

**Continuous A → B → A.** Keep this trial, dashboard and regular browser session open throughout. On A, complete the untimed checks below and establish a verified camera photo. Measure A → B, check the earlier gallery and complete the untimed checks on B. Then measure B → A and verify both regular photos and thumbnails again.

For each leg, including setup, use these steps.

1. While still connected, tap **Begin connection test** in regular Safari. Wait for **Test armed**. Move both devices at a comfortable pace.
2. On the host, choose **Change network**, inspect the destination and choose **Confirm network**. Check the certificate, listener and proposed address change. Return Safari to the foreground on the destination Wi-Fi. Leave the screen awake on the test page.
3. Choose **Update DNS and measure** once on the host. Let the update, DNS checks and phone attempts run concurrently. Leave the phone alone through the measurement. Check the verified provider outcome and the returning phone’s acknowledgement. No manual DNS edit, save mark or timed scan is needed.
4. Preserve each attempt. If the outcome is uncertain, use **Check access** to reconcile the record before another write. Investigate conflicts. Use [confirmed restoration](../../scripts/network-prototype/README.md#update-or-restore-the-trial-address) only for untimed recovery on a revalidated previous network. Use the measured update for the timed return.

### Untimed phone checks on both networks

Scan the same **physical printout** in returning and fresh private iPhone 14 Safari contexts. Require ordinary HTTPS trust, matching run codes and current **LAN · Remote guest** reports for both. Stop on a certificate warning. Screen scans, pasted links and host emulators cannot substitute for paper access.

Check the regular session number. On A, verify the camera upload first. Open that JPEG from its thumbnail on each network. A fresh private session must have a new number and an empty gallery. Request the regular photo link and then the same link with `/thumbnail` appended in that private session. Expect `not_found` for both and recheck owner access.

On each network use English and Spanish, one camera photo in regular Safari and one library photo in private Safari. Check separate galleries, **Thumbnail displayed** and **Integrity verified** for each new photo. Prepared, stored and retrieved JPEG byte counts and SHA-256 digests must match.

## Automated evidence and decision

**December 18, 2026.** Both official moves met the 120-second target. The Windows host used Wi-Fi on router A and Ethernet on router B. The iPhone used each router’s Wi-Fi. The two home routers share an ISP. Dashboard aliases followed the order of connection, so **Network A** was router B (steps 1 and 3), and **Network B** was router A (steps 2 and 4).

Cloudflare accepted all three address changes and the launcher verified each by reading the record back. The table gives seconds on the host’s monotonic clock. Listener startup and T0 (dispatch) are offsets from confirmation. T1 through T4 are elapsed times from T0. T2 and T3 show the first matching samples. Only the returning phone’s verified acknowledgement, T4 − T0, determines the rating.

| Leg | Listener | T0 dispatch | T1 provider success | T2 all authorities | T3 host lookup | T4 returning phone | Decision |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| B → A setup | 0.205 | 147.386 | 0.716 | 10.728 | 31.918 | 59.133 | Inconclusive, setup only |
| A → B | 0.186 | 82.589 | 0.640 | 5.302 | 30.968 | 31.660 | Excellent |
| B → A | 0.191 | 52.294 | 0.775 | 5.373 | 59.657 | 67.714 | Acceptable |

- The [setup attempt](network-trial-phase-2-setup.json) reached A but a 255.333-second interval between phone attempts spanned dispatch. The cause is unknown. The subsequent official return measured B → A again in the same run.
- A → B recorded seven DNS rounds from dispatch, 5.149–5.168 seconds apart. The timed phone history included 14 attempts and 13 timeout events. The largest attempt interval was 2.502 seconds.
- B → A recorded eleven DNS rounds from dispatch, 5.183–9.000 seconds apart. One host check was unavailable and the next returned no answer before two stale answers and a match. The timed phone history included 28 attempts and 27 timeout events. The largest attempt interval was 2.503 seconds.
- Neither official measurement showed a significant phone gap or suspension. Both probes recorded a visibility change during setup before timing. The phone exchanged a fresh marker with each destination listener after dispatch. The paper scans and private-browser checks took place outside timing.

### Live phone and gallery checks

The operator scanned the same paper in regular and fresh private iPhone Safari on both networks, matched the current code and reported ordinary HTTPS trust. On each network the private gallery began empty and denied the regular JPEG and thumbnail links. The operator confirmed the original session retained access. The [A snapshot](network-trial-phase-2-auto-a.json) shows the earlier camera upload in session 1. The [B snapshot](network-trial-phase-2-auto-b.json) shows that session recovered its first thumbnail and added its second camera photo. Sessions 2 and 4 reported connections only. Sessions 3 and 5 reported the Spanish library uploads. The dashboard alone cannot identify private browsing or prove the denial checks.

| Router | Session and source | Prepared bytes | Preparation / upload / retrieval |
| --- | --- | ---: | --- |
| A | 1 · Camera in English | 1,097,084 | 184 / 939 / 369 ms |
| A | 3 · Library in Spanish | 1,206,912 | 390 / 551 / 452 ms |
| B | 1 · Camera in English | 952,440 | 112 / 156 / 108 ms |
| B | 5 · Library in Spanish | 284,075 | 265 / 119 / 197 ms |

All four photos compressed in one attempt, passed the three-way byte and SHA-256 check and displayed thumbnails. On return to A the operator rescanned the paper, confirmed the code and ordinary trust, opened both camera photos individually and saved results. Session 1 reported both thumbnails again. The host lookup and both authorities matched, and HTTPS was ready.

The [round-trip snapshot](network-trial-phase-2-auto-return.json) contains 32 reports across five browser sessions, including 19 connections, four verified uploads and nine thumbnail displays. No guest reports recorded failures or retries. The automatic probe timeouts are recorded separately. These snapshots use the dashboard status and operator observations. Trust is recorded for steps 2–4 and left unconfirmed for the initial setup connection.

**Recommendation.** Proceed to Phase 3. One iPhone on two home routers completed the round trip within the target and retained its private photos. The routers share an ISP and may share upstream DNS, so these timings do not predict performance on an independent venue network. Check internet interruption, DNS filtering, guest isolation and concurrent uploads in Phase 3. Keep the setup gap on the test list and compare phone visibility and attempt intervals if it recurs. The development token remains unsuitable for distribution.

## Separate cold start and cleanup on A

**Stop verified on December 18.** The operator retained an old full-image tab on the iPhone and saved the results. Immediately before Stop, all four live steps, their update and phone records, the setup status and all 32 reports matched the round-trip snapshot. Normal Stop returned HTTP 204. The process exited and neither the loopback dashboard nor guest HTTPS remained listening. The sole temporary media folder containing eight files was removed. File sizes and modification times were unchanged for the protected settings, certificate chain, key, retained QR and protected credential. DNS and the token were left in place for the cold start.

**Cold start.** After the operator powered the computer down and back on, the reviewed launcher reused the protected directory. The sole recommended adapter was the physical Wi-Fi connection to router A. Guest access stayed off until confirmation. The retained QR decoded to the configured HTTPS origin. The certificate name, validity period and chain passed. The [cold-start snapshot](network-trial-phase-2-cold-start.json) shows a new trial, a 362 ms listener startup, matching DNS on the first round and one remote Safari connection with a 100 ms run check. There were no photo uploads, guest retries or DNS updates.

The operator scanned the same paper in regular Safari, confirmed ordinary trust, matched a new run code and saw an empty gallery. Fresh requests for the old JPEG and thumbnail were both denied. The operator recorded trust and saved results separately.

**Final DNS and local cleanup.** Before token removal, the protected provider check verified the original single DNS-only A record at the current host address with TTL 60 seconds. Both authoritative servers independently returned that single address with TTL 60 and the host resolver matched. The local command `npm.cmd run prototype:cloudflare -- remove` succeeded. The protected token file was absent and a bodyless **Check access** request returned **No token saved**. The operator confirmed deletion of the temporary token in Cloudflare.

**Final shutdown.** The cold-start setup, single network step and one guest report matched the saved snapshot immediately before Stop. Normal Stop returned HTTP 204, the process exited and both the loopback and HTTPS listeners closed. No temporary media folder existed before or after this stop. The local credential remained absent. The protected settings, certificate chain, key and QR remained in place with unchanged sizes and modification times.

## Historical manual rehearsal

The following observations predate the automated workflow. Keep them as functional evidence. The amended procedure supersedes the manual timing method.

On December 15, 2026, the reviewed code at `aa5ba4b` passed all 59 checks in `npm.cmd run test:prototype:network`. `npm.cmd run verify` passed type checks, lint, 97 tests and both builds. An earlier `ECONNRESET` came from sending a full upload during early rejection of its declared size. The suite now checks declared size and streamed byte limits separately.

**Preflight on A.** The sole eligible physical Wi-Fi address matched the host lookup and the single A record returned by each of two authoritative servers with a 60-second TTL. TCP 443 had no bound or listening socket. The retained QR image decoded to the configured HTTPS origin. The certificate matched the name and key, was in date and verified to a bundled root. The live checks below cover binding, phone trust and the printed invitation.

### Initial network A observations

On December 15, 2026, the operator scanned the physical invitation in regular iPhone Safari, matched the run code and verified a camera photo. Rescanning restored the earlier gallery. Private Browsing reached the same code with an empty gallery, denied direct reads of both the regular JPEG and its thumbnail, then verified a library photo in Spanish. The operator later confirmed ordinary Safari trust without certificate warnings on either network. The original A snapshot predates this confirmation. The B snapshot records it for both networks.

The [network A snapshot](network-trial-phase-2-a.json) uses the dashboard status for step 1 only. The listener started in 419 ms. The host and both authoritative DNS answers matched. Regular session 1 had three connections, one verified photo and two thumbnail displays. Private session 2 had one connection, one verified photo and one thumbnail display. Neither session reported failures or retries. The snapshot’s `repeat` rating reflects an untimed initial connection. No DNS change was marked on A at startup.

### Step 2 — A → B with the same address

The operator saw the dashboard detect the change and pause guest access. Windows joined B, where DHCP assigned the same private IPv4 address as on A. After confirmation, the dashboard recorded step 2 on B. HTTPS was listening, the certificate check passed and both authoritative servers and the host resolver matched. Regular Safari session 1 reconnected remotely. The fresh private session on B came in step 3.

The record already matched, so there was no DNS edit or save mark. Propagation and guest reconnection times are unknown. The host next tried Ethernet on B to obtain a different address.

### Step 3 — Ethernet on router B

The host switched from Wi-Fi to Ethernet on router B, obtaining a different address. The dashboard assigned alias C to this connection. The [network B snapshot](network-trial-phase-2-b.json) retains all nine initial reports. Regular Safari session 1 reconnected and displayed the earlier thumbnail. The operator confirmed both run codes matched, the original photo remained accessible and the fresh private gallery was empty. The new session was 3. The earlier private session was 2.

On B, Private Browsing denied direct access to both the regular JPEG and its thumbnail. Regular Safari verified a second camera photo. The fresh private session verified a library photo in Spanish. The operator saw two photos in the regular gallery and one in the private gallery. Both new photos displayed thumbnails and passed the three-way integrity check.

| Session | New photo | Prepared bytes | Preparation / upload / retrieval |
| --- | --- | ---: | --- |
| 1 · Regular | Camera | 740,239 | 116 / 130 / 114 ms |
| 3 · Private | Library | 970,439 | 366 / 145 / 190 ms |

Each took one compression attempt. The first three steps contain four verified uploads and no reported failures or retries. The dashboard cannot show attempts that never reached it.

The first 25 DNS rounds showed the old address. Automatic checks paused after the last round started 123.898 seconds from confirmation. The mark triggered the next round 150.286 seconds later. The host and both authorities already matched on the first post-mark check. When the DNS answers changed is unknown.

The operator reported several seconds between saving DNS and marking it, then several more before the first rescan. Both attempts therefore started late. The recorded intervals below start at the mark and include time spent operating the phone. They give upper bounds from that mark only. Time from the actual save to either connection is unknown.

| Historical move | Listener / save mark from confirmation | Authorities / host from mark | Returning / fresh from mark | Interpretation |
| --- | --- | --- | --- | --- |
| A address → Ethernet on B (step 3/C) | 0.236 s / 274.184 s | 0.151 s / 0.056 s | 29.086 s / 45.385 s | Inconclusive, no automated rating |
