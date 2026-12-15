# Phase 2 — one printed invitation on two networks

[Rehearsal #93](https://github.com/JonDManningDev/birthday-photo-bingo/issues/93) continues [Phase 1](network-prototype-phase-1.md). **Live evidence pending. Hold Phase 3.**

## Prepare

On December 15, 2026 at `5dc8ea3`, `npm.cmd run test:prototype:network` passed 48/49, then 49/49 unchanged. The `ECONNRESET` reproduced when the test kept sending a photo after Fastify rejected its declared size. Checking the declared size and streamed byte limit separately gave 50/50 passes. `npm.cmd run verify` passed type checks, lint, tests and both builds. Repeat both commands from the root if the implementation changes.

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

## Evidence and decision

| Move | Listener / save from confirmation | Authorities / host from mark | Returning / fresh from mark | Slower / decision |
| --- | --- | --- | --- | --- |
| A → B | Pending | Pending | Pending | Pending |
| B → A | Pending | Pending | Pending | Pending |

Keep [sanitized notes](../../scripts/network-prototype/README.md#timing-a-move) with phone observations, step order, check intervals, attempt offsets, operator delays, failures, blocked checks and next actions. Omit identifiers, names, addresses, codes, credentials, links, images and keys. Missing times stay unknown. Late starts give upper bounds. Repeat inconclusive moves, including delayed marks.

Rate the slower of two prompt confirmed connections per move. Up to 60 seconds is excellent, over 60 through 120 acceptable. Investigate over 120 through 300. Reassess over 300 or persistent failure. Proceed only if both moves meet the target and all paper, trust, destination, continuity, privacy, integrity, restart and cleanup checks pass.
