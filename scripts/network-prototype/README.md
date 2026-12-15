# Standalone network trial

From the repository root after `npm ci`, run `npm run prototype:network`. Use `npm run prototype:network -- --no-open` to copy the dashboard URL from the console instead of opening the browser. Stop with **Stop trial** or Ctrl+C. Restart after changing settings.

The dashboard works without configuration. For guest HTTPS place these files under the Git-ignored `.local/network-prototype/` directory, protected for the Windows user running the trial.

- `settings.env` with one line per setting. Set `HOSTNAME` to the exact DNS name without a scheme or port. Omit `PORT` for 443. Keep the chosen port fixed. The launcher ignores any old `ADDRESS` setting.
- `chain.pem` containing the leaf and intermediate certificates in order.
- `key.pem` containing the matching private key.

On each launch, review the physical Wi-Fi or Ethernet adapter and private IPv4 address shown on the local dashboard. Windows' preferred physical default route is recommended when unambiguous. Choose an adapter yourself if routes tie. Select **Confirm network** to recheck the selection and open guest HTTPS on that address. If an adapter is missing, check the connection and choose **Scan networks**. If binding fails, free the port. If certificate checks fail, restore the valid chain and matching key. Confirm again after correcting the problem. Guest access stays off until confirmation succeeds.

### Moving a running trial

The launcher checks the selected adapter every two seconds, even with the dashboard closed. Guest requests and dashboard readiness checks wait for a fresh Windows scan. If Windows cannot identify the profile, you can still confirm a connection with a Windows network ID. If both are missing, reconnect and scan again. The launcher checks the certificate chain with a local TLS connection before opening guest HTTPS and pauses hosting when a certificate expires.

When the adapter disconnects or its network changes, the launcher pauses guest access and clears current readiness and phone verification. It tries to reopen HTTPS automatically when the same adapter and Windows network profile have one eligible address. If the address changed, check the existing DNS record below. Test the connection again from a phone.

A different or uncertain network needs your confirmation, even if the adapter and address look the same. Use **Change network** to scan and review the destination. **Cancel** keeps the current listener if its network is still available. If it has disappeared, guest access stays paused. Use **Change network** again when connected. If the selection changes during confirmation, review the new list and confirm again.

Once the dashboard validates the destination, it closes the old guest connections and starts HTTPS on the chosen address. If the port is occupied, free it and confirm again. Keep the trial running to preserve the run code, sessions, completed photos and results. Repeat any interrupted transfers after reconnecting. Use the same printed invitation and check guest connectivity again.

### Temporary Cloudflare access on this Windows development installation

Only the standalone prototype uses this setup. The normal client and server builds exclude it. Network diagnostics, guest HTTPS and Stop still work without a token.

1. Confirm the exact party hostname in `settings.env` and its existing Cloudflare A record. It must be the only A record at that name, **DNS only** with a **60-second TTL**. Find the [zone ID](https://developers.cloudflare.com/fundamentals/account/find-account-and-zone-ids/) for the zone containing that record.
2. In Cloudflare, open your profile and [create a user API token](https://developers.cloudflare.com/fundamentals/api/get-started/create-token/) under **API Tokens**. Choose **Edit zone DNS** or start from scratch. Keep only **Zone → DNS → Edit** and include only the specific trial zone. Set the token's active dates to cover the rehearsal, with a short expiry. Review the scope before creating it. **This permission can change or delete unrelated records in the same zone.** The prototype limits itself to the designated record. Use a temporary user token dedicated to this rehearsal.
3. From the repository root in a private terminal, under the same Windows account as the launcher, run `npm run prototype:cloudflare`. If the setup terminal is already open, continue at the prompts. Check the displayed hostname, paste the zone ID, press Enter, then paste the token and press Enter. Both inputs are hidden. Never put the token into a command, settings, environment variables, chat, reports or screenshots. Clear it from the clipboard and clipboard history.
4. Setup [verifies the token](https://developers.cloudflare.com/api/user/tokens/methods/verify/) and [looks up the exact A record](https://developers.cloudflare.com/api/dns/records/methods/list/). It requires a reported expiry. Only a successful check replaces the protected file. The token, expiry, zone, hostname and discovered record ID stay together in `cloudflare.dpapi` in the private trial directory under [Windows current-user protection](https://learn.microsoft.com/en-us/dotnet/api/system.security.cryptography.protecteddata.protect). Programs running under that Windows account can also decrypt it. Keep the directory private and out of backups and source control.
5. Open the local dashboard or choose **Check access** after setup or a correction. It reads the protected file again and checks the original record ID and settings. **Record readable** shows the observed address. It cannot prove edit permission. Setup and access checks never write DNS. If the record changed, investigate the zone and original record before repeating setup. Revoke any failed or replaced token separately.

After verifying the final DNS state, revoke the temporary token in Cloudflare under **API Tokens** and run `npm run prototype:cloudflare -- remove` on the same installation. Local removal and Cloudflare revocation are separate operations. Choose **Check access** or reopen the dashboard to verify **No token saved**. Stop alone keeps the protected configuration.

Run `node --test scripts/network-prototype/test-cloudflare.mjs` on Windows for isolated setup, browser, protection, recovery, removal and restart checks. These use a simulated provider and disposable credentials. They never require live DNS access.

### Updating an existing party link

For the authorized trial, edit **only the existing A record** in Cloudflare. Match the name and private IPv4 shown on the dashboard. Keep **DNS only** and the **60-second TTL**. Keep the record in place, the same hostname, port, certificate and invitation. The resolver checks below work independently of Cloudflare API access. See the [party link procedure](../../docs/operations/network-party-link.md) for initial setup.

The dashboard compares the host computer’s IPv4 lookup with answers requested directly from the zone’s authoritative servers. Each round allows four seconds for replies. While answers are missing, stale or unavailable, the launcher waits five seconds between rounds and stops after 25 checks. **Recheck** starts a new series immediately, even after automatic checks pause. Leave caches and network protections in place.

**Network ready** requires the selected HTTPS listener, local certificate checks and a matching host lookup. Missing or different authoritative answers keep the update pending until corrected. An unavailable authoritative check alone does not block readiness, and cannot clear a known conflict. Browser trust and guest connectivity require the [separate network rehearsal](../../docs/research/network-prototype-phase-1.md). Leave DNS and trust settings unchanged for local automation. The DNS scenarios use a disposable launcher process with simulated answers for a reserved test name.

When HTTPS is listening, use **Print** to print just the invitation. Join the party Wi-Fi on the phone, scan the QR and compare the six-character code with the dashboard. After a move, tap **Reconnect** on the open guest page or reopen the same link. If the page cannot connect, check the Wi-Fi and tap **Try again**. A retry checks the current listener before showing the run code again. Retry an interrupted upload or download once the same session reconnects. Never bypass a certificate warning.

After comparing the codes, use **Take a photo** or **Choose from library** with a disposable image. Selection starts preparation and upload automatically. The browser sends only the prepared JPEG (up to 2 MiB) and shows the copy retrieved from this computer. Retry a failed download without uploading again. Only the same guest session can open the photo link. Stop the trial normally to remove temporary photos. A forced process termination can leave a photos- folder in the private trial directory.

**Integrity verified** means that byte counts and SHA-256 digests matched at three points. The browser checked the prepared JPEG before upload, the host read back the saved file and the browser checked the downloaded JPEG. Retry the upload if the saved copy differs. Retry the download if the received copy differs.

Read the latest measurements on the guest screen before choosing another photo. Preparation covers decoding and all JPEG encoding attempts. Upload timing runs from the request through the host receipt, including validation and storage. Throughput divides prepared bytes by that interval in seconds. Download timing ends when the browser has received the entire response body. Each retry times its own request and excludes time spent waiting for a tap.

Only confirmed three-way matches appear under **My photos**, even if dashboard reporting fails. The host keeps unconfirmed files private for retry until shutdown. Open a thumbnail to view that gallery JPEG in a new tab. Reopen the party link in the same browser during the trial to recover the collection. **Retry thumbnail** regenerates the preview on the host from the saved JPEG without sending the photo again. The host removes both image sizes on normal shutdown.

**Devices this run** counts distinct browser sessions that have connected since startup, including those on the host computer. **Guest connection verified** means a guest connection request from outside the host computer received a successful response on the current listener. The check uses the socket address and excludes host addresses, including traffic from a local emulator using the host’s network. It cannot independently identify physical hardware. Confirm the phone and run code during rehearsal. You can continue while verification is pending. Neither number tracks which tabs are currently open. Reopening in the same browser reuses a secure host-only cookie for up to 24 hours. Stopping the trial invalidates every session. Restarting generates a fresh run code while the printed link stays the same.

Run `npm run test:prototype:network` with Chrome and Git for Windows installed. Set `BINGO_OPENSSL` to an alternative OpenSSL executable if needed. Tests run the real command using isolated temporary directories selected by `NETWORK_PROTOTYPE_DIR`, localhost and a temporary certificate trusted only by the test client.

## Read and keep the results

Open **Trial results** on the host. Each device number represents a session within this run. Expand a result for timings. A photo number matches its position in **My photos**. An unconfirmed transfer has no gallery number.

- **Connection** shows broad browser and device families, the route (loopback, host computer or remote LAN), page navigation DNS and TCP + TLS timings, and the fresh run check. The latter measures the connection request and reply after page load. Equal positive start and end times are marked cached or reused because the browser cannot distinguish reuse from timer rounding. Missing or hidden values are unavailable. Connection failures appear as retries once a guest connects. A phone that never reaches the server cannot report its own failure.
- **Verified photos** counts transfers that completed preparation, upload, download and the three-way integrity check. **Thumbnail displayed** is a separate browser check. Check both for each photo. Failed attempts remain in the totals after a retry succeeds. A retry of the same download repeats the original preparation and upload measurements in its details.
- **Gallery failed** and **Gallery recovered** track requests for the photo list. Each retry counts once and leaves earlier failures in the totals.
- Wait until the last transfer and thumbnail appear. If the guest warns that results did not reach the dashboard, record the gap and repeat the affected check. Reports describe what the guest browser observed. They cannot authenticate a device model or establish ordinary trust automatically.
- Set **Browser trust observed by host** from the live rehearsal. Record a certificate warning and stop if one appears. Select ordinary trust only after a fresh remote browser joins with no special setup. The loopback trial always records test-only trust. Use separate runs when trust conditions differ.
- Choose **Save results** to download the displayed snapshot as JSON. It includes the save time, setup outcomes, trust selection, totals and reports. It excludes addresses, raw user agents, device names, session credentials, private keys, photo identifiers, hashes and images. Use the notes below for information that the host cannot measure.

### Timing a move

1. Put the phone on the destination Wi-Fi before saving the address. Immediately after saving, choose **Mark DNS saved** once on the host. This starts fresh checks and a manual timing interval for this step. Recheck does not reset the mark. If marking was delayed, note the delay and repeat the measurement.
2. Start both returning and fresh attempts promptly. Compare run codes and verify the session and gallery on each browser. Use the host’s **Trial results** to record trust and whether each attempt started promptly and continued without operator delays. Choose **Started late** for a late first attempt. Choose **Gap or missed attempt** for an interrupted sequence or an uncertain observation.
3. Keep a separate note for each step using its alias and order. Include the network type, the two browser contexts, offsets from the mark for missed or failed attempts (including attempts that never reached the host), operator delays, reasons for gaps, trust, paper scan, run code comparison, gallery isolation and camera or library outcomes. Use “unknown” for missing evidence. Omit network names, addresses, device identifiers, codes, credentials, links and images.
4. Wait for the last reports and choose **Save results** before Stop or reloading the dashboard. Host observations belong to this open dashboard. Save after each direction if there is any risk of losing the page.

Each listener attempt, including a failed bind or automatic recovery, gets an ordered entry in `moves`. A recognized profile reuses its alias during this run. An unknown profile receives a new alias on each selection. Guest reports identify the step by `move`. The host uses one monotonic clock. Listener startup, manual save and DNS check start times are offsets in milliseconds from confirmation or the start of automatic recovery. The gap between startup and marking includes manual work. DNS rounds and their outcomes show retries, superseded checks and sampling gaps.

The other four times start at the manual mark. The dashboard measures the first matching host lookup and first round where all authoritative answers match independently. It counts the first successful remote connection response for an existing session from before this step and for a new session created after the mark. A second request from that new session cannot satisfy the returning check. Missing times are null. Late first attempts give upper bounds. Only two prompt, confirmed attempts yield a slower time. Up to 60 seconds is excellent, over 60 through 120 is acceptable, over 120 through 300 warrants investigation and over 300 or persistent failure warrants reassessment. Repeat inconclusive measurements. The guest timing rating alone cannot establish DNS propagation, browser trust, photo integrity or a successful rehearsal.

## Verify and stop

Run `npm run test:prototype:network` and `npm run verify` from the repository root. The first starts isolated launchers and checks both languages, the printed and displayed QR, setup failures, private HTTPS transfers, corrupt files, retries, restoration, sanitized results, interrupted uploads, shutdown and restart. The second checks types, lint, existing tests and both builds. Local automation cannot establish live phone trust, camera behavior or Wi-Fi reachability.

A bind failure means the listener could not start. If it starts but DNS differs, verify the selected address and resolver before scanning. If both checks pass but there is no remote connection, check Wi-Fi isolation, firewall permission and the phone's DNS and certificate outcome separately.

After saving the results, choose **Stop trial**, wait for **Trial stopped** and the command to exit, then confirm the private trial directory has no new `photos-` folder left. Keep the protected settings and certificate files for reuse. Ctrl+C in the launcher terminal also requests normal shutdown. Closing a browser tab alone leaves the trial running.

You can stop while changing networks, waiting for DNS or correcting a port conflict. Stop cancels the change and clears the dashboard, sessions and temporary media, including unconfirmed transfers. Save any results you need first.

After travel, run `npm run prototype:network` again. Check the current adapter and address and choose **Confirm network** even on a familiar network. The launcher checks the selection and certificate again before serving guests. Update the existing DNS record if the address changed. Scan the same invitation, compare the new run code and expect an empty gallery. Earlier photo links no longer work.
