# Phase 2 — one printed invitation on two networks

[Rehearsal #93](https://github.com/JonDManningDev/birthday-photo-bingo/issues/93) follows [Phase 1](network-prototype-phase-1.md) and the [amended specification #85](https://github.com/JonDManningDev/birthday-photo-bingo/issues/85). **Automated timing in both directions, cold start and final cleanup remain pending. Hold Phase 3.** The [manual rehearsal](#historical-manual-rehearsal) established trusted paper access, session continuity, privacy and photo integrity. Its timings cannot grade either move.

## Automated rehearsal preflight

The reviewed build at `e49fcee` passed all 80 checks in `npm.cmd run test:prototype:network`. `npm.cmd run verify` passed type checks, lint, all 97 project tests and both builds.

Before normal shutdown, all three manual steps and 24 reports matched the [saved evidence](network-trial-phase-2-b.json), including four verified uploads. **Stop trial** returned HTTP 204. The process exited, both listeners closed and the single temporary folder containing eight media files disappeared. The protected settings, certificate chain, key and retained QR image kept their original sizes and modification times.

The reviewed launcher started on B using the existing protected directory. The loopback dashboard returned HTTP 200 and recommended the sole eligible adapter, Ethernet, with the same address as the last manual step. At launch guest HTTPS was off, no network was confirmed, and there were no steps, guests or reports. No protected token file was present. Live record verification, the setup leg and both measurements remain pending.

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

In **Trial results**, record observed trust and wait for the final reports. **Save results** after each leg and before reloading or stopping. Keep each sanitized attempt with step order, aliases, actual DNS and phone check intervals, failures, retries, gaps, interruptions, untimed observations and next actions. Exclude addresses, hostnames, network names, credentials, provider and device identifiers, codes, private keys, photos and links.

Record listener startup separately. On the host’s monotonic clock, T0 is dispatch of the Cloudflare address update. Record T1 through T4 as elapsed times from T0. Leave unobserved values unknown.

| Leg | T0 dispatch | T1 provider success | T2 all authorities match | T3 host lookup matches | T4 returning acknowledgement | Decision |
| --- | --- | --- | --- | --- | --- | --- |
| B → A setup | Pending | Pending | Pending | Pending | Pending | Setup only |
| A → B | Pending | Pending | Pending | Pending | Pending | Pending |
| B → A | Pending | Pending | Pending | Pending | Pending | Pending |

A lost provider reply leaves T1 unknown even if readback confirms the update. T2 and T3 are the first matching post-dispatch samples. The host gives the returning phone a marker after dispatch. T4 is the acknowledgement of a fresh exchange that starts with that marker on this move’s listener. A lost acknowledgement reply can be recovered without changing T4. If a write fails while the test is still armed, the next explicit update gets its own marker and retains the failed attempt separately. Paper and private-browser checks do not affect timing.

Rate **T4 − T0 only**. Up to 60 seconds is excellent, over 60 through 120 acceptable. Investigate over 120 through 300. Reassess over 300 or persistent failure. Repeat inconclusive measurements after recording the cause, including suspension during timing, significant sampling gaps or an unverified update.

## Separate cold start and cleanup on A

1. Keep old links private on the phone. Save results, choose **Stop trial** and verify **Trial stopped**, process exit, both listeners released and temporary media removed.
2. Power down the host computer, power it back on and relaunch. Reconfirm the current network and certificate. Scan the same paper in the earlier browser. Check ordinary trust, a new matching run code, remote confirmation, empty galleries and denied fresh requests for both old image sizes.
3. Verify the existing record points to the current A address at Cloudflare, both authorities and the host resolver. Confirm DNS-only status and TTL 60 seconds. Then revoke the temporary token in Cloudflare and run `npm.cmd run prototype:cloudflare -- remove` under the same Windows account. Use **Check access** to verify **No token saved**. Record both cleanup outcomes.
4. Save the cold-start results separately. Stop normally and repeat the shutdown and cleanup checks. Record a Phase 3 recommendation, any blockers and next steps. Proceed only when each timed move takes at most 120 seconds and all paper, trust, destination, continuity, isolation, integrity, restart and cleanup checks pass.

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
