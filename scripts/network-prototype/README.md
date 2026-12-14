# Standalone network trial

From the repository root after `npm ci`, run `npm run prototype:network`. Use `npm run prototype:network -- --no-open` to copy the dashboard URL from the console instead of opening the browser. Stop with **Stop trial** or Ctrl+C. Restart after changing settings.

The dashboard works without configuration. For guest HTTPS place these files under the Git-ignored `.local/network-prototype/` directory, protected for the Windows user running the trial.

- `settings.env` with one line per setting. Set `ADDRESS` to the selected adapter's private IPv4 address and `HOSTNAME` to the exact DNS name without a scheme or port. Omit `PORT` for 443. If binding fails, try `PORT=24443` before printing the invitation. Keep the chosen port fixed.
- `chain.pem` containing the leaf and intermediate certificates in order.
- `key.pem` containing the matching private key.

The dashboard reports the host resolver's IPv4 result and local certificate checks. Browser trust and guest connectivity require the [separate network rehearsal](../../docs/research/network-prototype-phase-1.md). Leave DNS and trust settings unchanged for local automation.

When HTTPS is listening, use **Print** to print just the invitation. Join the party Wi-Fi on the phone, scan the QR and compare the six-character code with the dashboard. If the page opens but cannot connect, check the Wi-Fi and tap **Try again**. Never bypass a certificate warning.

After comparing the codes, use **Take a photo** or **Choose from library** with a disposable image. Selection starts preparation and upload automatically. The browser sends only the prepared JPEG (up to 2 MiB) and shows the copy retrieved from this computer. Retry a failed download without uploading again. Only the same guest session can open the photo link. Stop the trial normally to remove temporary photos. A forced process termination can leave a photos- folder in the private trial directory.

**Integrity verified** means that byte counts and SHA-256 digests matched at three points. The browser checked the prepared JPEG before upload, the host read back the saved file and the browser checked the downloaded JPEG. Retry the upload if the saved copy differs. Retry the download if the received copy differs.

Read the latest measurements on the guest screen before choosing another photo. Preparation covers decoding and all JPEG encoding attempts. Upload timing runs from the request through the host receipt, including validation and storage. Throughput divides prepared bytes by that interval in seconds. Download timing ends when the browser has received the entire response body. Each retry times its own request and excludes time spent waiting for a tap.

Open a thumbnail under **My photos** to view that gallery JPEG in a new tab. Reopen the party link in the same browser during the trial to recover the collection. **Retry thumbnail** regenerates the preview on the host from the saved JPEG without sending the photo again. The host removes both image sizes on normal shutdown.

**Devices this run** counts distinct browser sessions that have connected since startup, including those on the host computer. **Guest connectivity** counts only sessions that contacted the selected listener from outside the host computer. Neither number tracks which tabs are currently open. Reopening in the same browser reuses a secure host-only cookie for up to 24 hours. Stopping the trial invalidates every session. Restarting generates a fresh run code while the printed link stays the same.

Run `npm run test:prototype:network` with Chrome and Git for Windows installed. Set `BINGO_OPENSSL` to an alternative OpenSSL executable if needed. Tests run the real command using isolated temporary directories selected by `NETWORK_PROTOTYPE_DIR`, localhost and a temporary certificate trusted only by the test client.
