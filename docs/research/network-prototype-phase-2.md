# Phase 2 — one printed invitation on two networks

[Rehearsal #93](https://github.com/JonDManningDev/birthday-photo-bingo/issues/93) continues [Phase 1](network-prototype-phase-1.md). **Repeat A → B timing. Return and cold start pending. Hold Phase 3.**

## Prepare

On December 15, 2026, the reviewed code at `aa5ba4b` passed all 59 checks in `npm.cmd run test:prototype:network`. `npm.cmd run verify` passed type checks, lint, 97 tests and both builds. An earlier `ECONNRESET` came from sending a full upload during early rejection of its declared size. The suite now checks declared size and streamed byte limits separately. Repeat both commands from the root after any implementation change.

**Preflight on A.** The sole eligible physical Wi-Fi address matched the host lookup and the single A record returned by each of two authoritative servers with a 60-second TTL. TCP 443 had no bound or listening socket. The retained QR image decoded to the configured HTTPS origin. The certificate matched the name and key, was in date and verified to a bundled root. The live checks below cover binding, phone trust and the printed invitation.

A and B are separate home Wi-Fi routers on the same ISP. They may share upstream DNS. Verify internet access and distinct Windows host private IPv4 addresses. If identical, record the blocker and repeat with a different address.

Run `npm.cmd run prototype:network` from the root with the [existing protected configuration](../../scripts/network-prototype/README.md). In a linked checkout set `NETWORK_PROTOTYPE_DIR` to the original private directory first. Keep the hostname, port, certificate, resolvers, caches and security settings unchanged.

## Keep one trial running

1. **On A**, review the physical adapter and address, choose **Confirm network** and check certificate, HTTPS and DNS. Verify the record matches A. **Print** once. Scan the paper in regular iPhone 14 Safari, take a disposable photo, then scan again in that session and in fresh Private Browsing.
2. **Move A → B, then B → A.** Join both devices to the destination Wi-Fi. Choose **Change network**, review the new address and choose **Confirm network**. Check that HTTPS is listening and guest verification has cleared. With the phone ready, the authorized operator edits only the existing Cloudflare A record in place to the displayed address. Retain **DNS only** and TTL 60 seconds. Immediately click **Mark DNS saved** once.
3. **Start both paper scans promptly** in regular and fresh private Safari without waiting for **Network ready**. Alternate retries without delay using **Reconnect** or **Try again**. Watch authoritative DNS and host lookup separately. Use **Recheck** if paused. Note missed or failed attempts even when the host sees nothing.

At each stop require ordinary trust, the same run code and current **LAN · Remote guest** reports for both sessions. Stop on a certificate warning. Check the returning device number, earlier thumbnails and opened JPEGs. Require a new private device number and empty gallery. In that private session request an owner’s photo link and then the same link with `/thumbnail` appended. Expect `not_found` for both. Recheck owner access.

On each network exercise English and Spanish, a regular camera upload and a private library upload. Check separate galleries, **Thumbnail displayed** and **Integrity verified** for each (prepared, stored and downloaded byte counts and SHA-256 match). In **Trial results** record trust and both attempt observations. Wait for reports and **Save results** after each leg and before reloading or stopping.

## Separate cold start on A

Keep old links private on the phone. Choose **Stop trial**. Verify **Trial stopped**, process exit, both listeners released and temporary photos folder removed. Power down, power on and relaunch. Reconfirm the network and certificate. Scan the same paper in the prior browser. Check ordinary trust, new matching code, remote confirmation, empty galleries and denied requests for both old image sizes. Save separately and repeat shutdown checks. Confirm the record matches the current A address at the authorities and host.

## Initial network A observations

On December 15, 2026, the operator scanned the physical invitation in regular iPhone Safari, matched the run code and verified a camera photo. Rescanning restored the earlier gallery. Private Browsing reached the same code with an empty gallery, denied direct reads of both the regular JPEG and its thumbnail, then verified a library photo in Spanish. The operator later confirmed ordinary Safari trust without certificate warnings on either network. The original A snapshot predates this confirmation. The B snapshot records it for both networks.

The [network A snapshot](network-trial-phase-2-a.json) uses the dashboard status for step 1 only. The listener started in 419 ms. The host and both authoritative DNS answers matched. Regular session 1 had three connections, one verified photo and two thumbnail displays. Private session 2 had one connection, one verified photo and one thumbnail display. Neither session reported failures or retries. The snapshot’s `repeat` rating reflects an untimed initial connection. No DNS change was marked on A at startup.

## Step 2 — A → B with the same address

The operator saw the dashboard detect the change and pause guest access. Windows joined B, where DHCP assigned the same private IPv4 address as on A. After confirmation, the dashboard recorded step 2 on B. HTTPS was listening, the certificate check passed and both authoritative servers and the host resolver matched. Regular Safari session 1 reconnected remotely. The fresh private session on B came in step 3.

The record already matched, so there was no DNS edit or save mark. Propagation and guest reconnection times are unknown. The host next tried Ethernet on B to obtain a different address.

## Step 3 — Ethernet on router B

The host switched from Wi-Fi to Ethernet on router B, obtaining a different address. The dashboard assigned alias C to this connection. The [network B snapshot](network-trial-phase-2-b.json) retains all nine initial reports. Regular Safari session 1 reconnected and displayed the earlier thumbnail. The operator confirmed both run codes matched, the original photo remained accessible and the fresh private gallery was empty. The new session was 3. The earlier private session was 2.

On B, Private Browsing denied direct access to both the regular JPEG and its thumbnail. Regular Safari verified a second camera photo. The fresh private session verified a library photo in Spanish. The operator saw two photos in the regular gallery and one in the private gallery. Both new photos displayed thumbnails and passed the three-way integrity check.

| Session | New photo | Prepared bytes | Preparation / upload / retrieval |
| --- | --- | ---: | --- |
| 1 · Regular | Camera | 740,239 | 116 / 130 / 114 ms |
| 3 · Private | Library | 970,439 | 366 / 145 / 190 ms |

Each took one compression attempt. The first three steps contain four verified uploads and no reported failures or retries. The dashboard cannot show attempts that never reached it.

The first 25 DNS rounds showed the old address. Automatic checks paused after the last round started 123.898 seconds from confirmation. The mark triggered the next round 150.286 seconds later. The host and both authorities already matched on the first post-mark check. When the DNS answers changed is unknown.

The operator reported several seconds between saving DNS and marking it, then several more before the first rescan. Both attempts therefore started late. The recorded intervals below start at the mark and include time spent operating the phone. They give upper bounds from that mark only. Time from the actual save to either connection is unknown. **Repeat A → B** with an immediate mark and prompt attempts before rating the move.

## Evidence and decision

| Move | Listener / save mark from confirmation | Authorities / host from mark | Returning / fresh from mark | Slower / decision |
| --- | --- | --- | --- | --- |
| A address → Ethernet on B (step 3/C) | 0.236 s / 274.184 s | 0.151 s / 0.056 s | 29.086 s / 45.385 s | Inconclusive, repeat |
| B → A | Pending | Pending | Pending | Pending |

Keep [sanitized notes](../../scripts/network-prototype/README.md#timing-a-move) with phone observations, step order, check intervals, attempt offsets, operator delays, failures, blocked checks and next actions. Omit identifiers, names, addresses, codes, credentials, links, images and keys. Missing times stay unknown. Late starts give upper bounds. Repeat inconclusive moves, including delayed marks.

Rate the slower of two prompt confirmed connections per move. Up to 60 seconds is excellent, over 60 through 120 acceptable. Investigate over 120 through 300. Reassess over 300 or persistent failure. Proceed only if both moves meet the target and all paper, trust, destination, continuity, privacy, integrity, restart and cleanup checks pass.
