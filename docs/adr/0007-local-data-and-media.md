# Keep party photos independently of saved games

Each Windows user owns a separate collection of games, settings, credentials and challenges on the [host computer](0004-local-party-hosting.md). A host may want to remove game records or uninstall the app and still keep every party photo. Give gallery photos and keepsakes a separate lifetime and require explicit consent to destroy them.

## Storage and access

Keep application-managed data under `%LOCALAPPDATA%\PhotoBingo`, separate from installed binaries. Use one SQLite database per Windows user and stable game identifiers so renaming a game leaves its files in place. Defer custom storage roots.

```text
PhotoBingo/
  data/bingo.sqlite
  games/<game-id>/
    gallery/
    thumbnails/
    staging/
    keepsakes/
  archives/<archive-id>/
    archive.json
    gallery/
    keepsakes/
  library/artwork/
  credentials/
  logs/
  temporary/
```

- In **Storage**, show available disk space, total usage, reclaimable temporary space, and each game's size, photo count and generated keepsakes. Allow the host to save copies to a chosen folder. Warn about low space before hosting and during play. Never discard accepted photos to free space.
- Keep saved games indefinitely. Clean up expired staging files, abandoned uploads and obsolete processing artifacts. Protect every accepted gallery version, including replaced photos.
- Rely on Windows account permissions for ordinary photo and thumbnail files. The host PIN limits access within the app. Anyone with direct access to that account's files may be able to read them. Protect the guest PIN encryption key, certificate private keys and installation secrets with [Windows-managed encryption](https://www.electronjs.org/docs/latest/api/safe-storage). Store a verifier for each game's host PIN.
- Offer **Forgot PIN?** only on the host computer. Require [fresh Windows verification](https://learn.microsoft.com/en-us/windows/win32/api/userconsentverifierinterop/nf-userconsentverifierinterop-iuserconsentverifierinterop-requestverificationforwindowasync) and a new four-digit PIN entered twice. Never display the previous PIN. Revoke that game's administrative sessions. Preserve team memberships, guest PINs, photos, configuration and scores.

Check [Windows verification availability](https://learn.microsoft.com/en-us/uwp/api/windows.security.credentials.ui.userconsentverifieravailability) during initial setup. Explain unavailable features and allow hosting. Disable forgotten-PIN recovery until verification becomes available. A host who knows the current PIN can still change it. Omit recovery codes and additional passwords.

## Low disk space and local copies

Apply these cumulative thresholds before and during hosting. Treat the values as starting points for testing.

| Available space | Additional action |
| --- | --- |
| Below 2 GB | Warn the host. |
| Below 1 GB | Suspend optional work such as keepsake generation. |
| Below 500 MB | Suspend new photo submissions. |

Keep boards, standings and host controls available where possible. Preserve pending uploads on guest devices and resume when there is room. Award points only for durably stored, eligible submissions.

During setup, explain that the host computer may hold the only copy of the collection. After End, remind the host to save an album or export photos elsewhere. There are no automatic full backups. Temporary upgrade snapshots cannot recover a collection after drive failure, formatting or loss of the computer.

## Deletion and relocation

Allow permanent deletion in any [game phase](0006-saved-game-lifecycle.md) with hosting stopped. Require the host to enter the game's PIN again. Show the game name, affected teams, photo and keepsake counts and space that the selected action will free. Require typing the game name to confirm.

- **Keep photos and keepsakes** is the default. Retain the game name and creation date with the collection in **Storage → Archived media**. Allow viewing, moving and permanently deleting archived collections later.
- **Move photos and keepsakes** opens a folder picker. Copy and verify the entire collection before removing sources. Never overwrite destination files. On a copy or verification failure, preserve the sources and offer a retry.
- **Permanently delete photos and keepsakes** requires separate, explicit confirmation. Apply this safeguard to archived collections as well.

Protect retained media before removing the game's records, sessions and jobs. The [existing upload cleanup worker](../../server/src/photo-uploads/cleanup.ts) treats unlinked gallery files as candidates for removal. Desktop cleanup must never treat the absence of a game record as permission to delete an archive. Thumbnails, staging files and temporary processing artifacts can be discarded. Preserve the shared library, other games and copies already saved elsewhere.

Discard the deleted game's credentials. Archived media belongs to the Windows user. Require fresh Windows verification to open the archive through the desktop control center. Never serve archived collections to phones. Keep each collection's name, creation date and file inventory in its own `archive.json` so reinstalling can rediscover retained collections even after the application database is removed.

Record progress for deletion, relocation, archiving and upgrades until completion. After an interruption, offer to resume safely. For a disconnected destination drive, preserve the sources and reuse verified copies when the drive returns.

## Upgrades and uninstallation

Check for updates automatically when online. Show release notes and let the host choose when to install. Block installation while hosting. Check free space, stop services, take a temporary [SQLite snapshot](https://www.sqlite.org/backup.html), apply migrations and verify the database and media references. Restore the previous working state on failure. Avoid duplicating the full photo collection on routine upgrades.

Uninstallation preserves data by default so reinstalling under the same Windows account can restore access. Show affected counts and sizes. Apply the following sequence to all app-managed collections, including archives.

1. Leave **Remove application data** unchecked. While unchecked, preserve saved games, settings, gallery photos and keepsakes. Disable media deletion.
2. Selecting **Remove application data** enables **Permanently delete gallery photos and keepsakes** and leaves it unchecked. By default, archive retained game media before removing game records and settings. Preserve existing archives. Offer the same verified move as game deletion.
3. Require a separate opt-in and confirmation for permanent media deletion in addition to confirmation of application data removal. Clearing **Remove application data** clears and disables the media option and cancels any prior media deletion confirmation. Recheck both choices before deletion.

The host can still manage individual archived collections independently in the control center.
