# Standalone network trial

From the repository root after `npm ci`, run `npm run prototype:network`. Use `npm run prototype:network -- --no-open` to copy the dashboard URL from the console instead of opening the browser. Stop with **Stop trial** or Ctrl+C. Restart after changing settings.

The dashboard works without configuration. For guest HTTPS place these files under the Git-ignored `.local/network-prototype/` directory, protected for the Windows user running the trial.

- `settings.env` with one line per setting. Set `ADDRESS` to the selected adapter's private IPv4 address and `HOSTNAME` to the exact DNS name without a scheme or port. Omit `PORT` for 443. If binding fails, try `PORT=24443` before printing the invitation. Keep the chosen port fixed.
- `chain.pem` containing the leaf and intermediate certificates in order.
- `key.pem` containing the matching private key.

The dashboard reports the host resolver's IPv4 result and local certificate checks. Browser trust and guest connectivity require the [separate network rehearsal](../../docs/research/network-prototype-phase-1.md). Leave DNS and trust settings unchanged for local automation.

Run `npm run test:prototype:network` with Chrome and Git for Windows installed. Set `BINGO_OPENSSL` to an alternative OpenSSL executable if needed. Tests run the real command using isolated temporary directories selected by `NETWORK_PROTOTYPE_DIR`, localhost and a temporary certificate trusted only by the test client.
