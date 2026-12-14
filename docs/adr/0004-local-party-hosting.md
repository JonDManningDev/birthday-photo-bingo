# Run the party on one host computer

To let hosts reuse Photo Bingo across parties without recurring hosting costs, one laptop or desktop will run the game and store its data locally. The first public release targets Windows 11 x64 with a self-contained installer, a shortcut, an upgrade path and an uninstaller. The host opens a graphical launcher and supplies setup details, including the host PIN, before game services start, without a terminal, IDE or separate runtime installation.

## Hosting and playing

The launcher opens the [desktop control center](0005-desktop-architecture.md) for managing saved games, storage, local network selection and service startup and shutdown. It also gives the host the full set of in-game host controls. The host can use those controls from a phone as well. Opening the lobby, starting scoring, ending scoring and shutting down the server are separate actions.

Keep one game open at a time. Each saved game owns its name, host PIN, challenge selections, teams, boards, submissions, scores, game log and keepsakes. The reusable challenge library belongs to the installation. Opening another game must preserve earlier games and keep their private data separate. Hosts can prepare and resume a party on the same computer at different venues. Importing or exporting saved games or challenge libraries between installations is out of scope. This leaves album downloads, keepsakes and host-directed photo exports in scope.

Guests join party Wi-Fi and scan the game QR code in their phone browser. The host computer can connect to the router by Wi-Fi or Ethernet. Joining must require no guest app, certificate installation, browser configuration or security warning bypass. Keep connections encrypted with trusted HTTPS. The [network feasibility notes](../research/local-party-network.md) describe the remaining design choices.

Prioritize easy setup on existing internet-connected Wi-Fi for the first release. Each installation keeps its own unique, stable hostname and HTTPS identity. Prefer automatic setup without requiring the host to create an external account or administer the router. Limited internet use for hostname provisioning, address updates, guest lookups and certificate issuance or renewal is acceptable. Keep game services, photos, PINs and game records local except for explicit host-directed sharing.

Use a [registration service under the distributor's domain](0009-party-link-registration.md) for hostname registration, address updates and certificate validation. Before registration, explain the external dependency, the public hostname and local address, what stays on the computer and when internet access is needed.

Fully offline play and a dedicated party network are follow-up goals. Router configuration may be an optional path for hosts who choose it. When multiple modes are available, let the host choose and explain each mode’s advantages, trade-offs and requirements before selection.

## First launch and network preparation

- Start in the Windows display language when supported and offer English and Spanish. Explain local storage and [PIN recovery availability](0007-local-data-and-media.md), then open **My Games**. Skip the welcome screens on later launches. Game preparation works offline.
- Offer **Prepare network** independently of creating a game. Guide the host through it on the first attempt to host if preparation is incomplete. Allow registration, certificate setup, connectivity testing and invitation printing ahead of the party.
- Give each Windows user a separate installation identity, hostname, certificate and credentials. Preserve the party link when reinstalling with retained data. Retire the identity when the user explicitly removes application data.
- Prefer the active physical Ethernet or Wi-Fi adapter. Avoid automatically choosing VPNs or virtual adapters. Provide **Change network** and show addresses, adapter names and certificate details on request.
- Explain why guest connections need [Windows firewall permission](https://learn.microsoft.com/en-us/windows/security/operating-system-security/network-security/windows-firewall/rules). Ask for administrator approval only when needed to set up the rule. Limit it to the game application, required port and local network traffic. Run the app without elevation.

## Network readiness and invitations

- Report local game access, internet availability and offline readiness independently. Show certificate validity, renewal options and the status of guest connectivity. A successful online connection alone cannot establish offline readiness. Warn that an isolated network can interrupt other apps on guests’ phones.
- Do not pause the game merely because the internet is unavailable. Continue serving reachable guests. In the initial mode, new connections and reconnections may fail if the party link cannot be resolved.
- After setup, check the selected network adapter, local address, game service and storage before opening the lobby. Report internet availability separately. Offer a QR check from another device. The host may continue with guest connectivity marked unverified.
- The guest app checks the game server directly. On loss of contact, preserve the session, board and pending uploads where possible, explain how to rejoin party Wi-Fi, reconnect automatically and offer a manual retry.
- Keep the game QR limited to the party link. At the host’s option, add a separate Wi-Fi QR to the printable invitation. Warn that anyone with the printout can recover the Wi-Fi password. Allow removal of this QR independently and keep network credentials out of the game URL, submissions and logs.
- Support preparing a game at home and reopening it at the venue. Recheck the network, update the address behind the stable hostname and check guest reachability again. Preserve the saved game and host configuration. Regenerate the appropriate QR if the party link or Wi-Fi credentials change.
- **Test with a phone** offers a disposable practice session independent of saved games. Test the secure connection, bilingual app, camera or library selection, compression, upload and retrieval. Confirm success and discard the test data automatically.
- On interruption or an address change within the same network, show recovery status and automatically try to restore access and update the party link. Preserve sessions and pending work. Require host confirmation before serving a different network.
- Give plain-language guidance for a disconnected adapter, unavailable internet during registration, blocked firewall access, isolated guests, certificate renewal failure and stale address records. Offer retry and expandable technical details.

## Consequences

Guest access depends on the host computer being awake, running the game and reachable from the guest network. Requiring offline access from a first-time guest on every router would put networking setup on the host. The first release accepts a limited internet dependency to avoid that burden. Creating a hotspot automatically, hosting from a phone and packaging for other desktop operating systems are outside the first release.

This replaces the [hosted deployment target](https://github.com/JonDManningDev/birthday-photo-bingo/issues/14) and revises the [lobby decision](0003-lobby-and-host-access.md) for the packaged app. The earlier design assumed a hosted cellular link, a manually configured host PIN and a single game with no game selector. Keep the earlier team membership and host permissions except where revised by the [saved game lifecycle](0006-saved-game-lifecycle.md).
