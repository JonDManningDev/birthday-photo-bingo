# Distribute a self-contained Windows installer

Hosts need to install Photo Bingo on a Windows 11 x64 computer without downloading prerequisites or using a terminal. Package the [desktop application](0005-desktop-architecture.md) in one full [electron-builder NSIS installer](https://www.electron.build/docs/nsis/) that works offline. [Setting up guest access](0004-local-party-hosting.md) is a separate step that can require internet access.

## Installation

Install for the current Windows user. Aim to install without administrator privileges. Create a Start menu entry and offer a desktop shortcut. Explain any Windows firewall permissions when the host first enables network hosting. Request elevation only for operations that need it.

## Releases and updates

- Publish the installer, release notes, checksum and update verification metadata through [GitHub Releases](https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases). Use a separate public distribution repository if the source remains private.
- Default to stable releases. Offer explicit preview enrollment in Settings. Keep development installations and data separate from normal installations so testing cannot alter saved parties.
- Allow unsigned internal development builds while establishing secure update verification. Revisit trusted publisher signing before wider distribution. [SmartScreen](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation) may warn about unsigned or unfamiliar releases.
- Support both in-app upgrades and running a downloaded installer offline, including one transferred by USB. Apply the same [hosting restrictions, migration checks, recovery and rollback](0007-local-data-and-media.md) to both. Preserve the host's data and media choices during uninstallation.

## Redistribution and privacy

Document redistribution rights for all bundled assets and dependencies before public release. Verify Minecraft Ten and Minecraft Regular or replace them with suitable licensed alternatives. Include **Third-party licenses** in the app.

Keep logs local. Omit analytics and automatic diagnostic reports. **Export diagnostics** creates a sanitized local package only on request. Exclude photos, PINs, credentials, session tokens and personally identifying game information. The app never sends the package automatically.
