# Package the control center and game services as one desktop application

For [local party hosting](0004-local-party-hosting.md), use Electron for the Windows control center, retain React, Vite, TypeScript, Fastify, Kysely and Sharp, and package the runtime dependencies with the application. Use SQLite for game records and durable background work, and private local files for photos. This removes the need to install and administer separate database and object storage servers on a host computer.

See [Windows distribution](0008-windows-distribution.md) for installer, update, licensing and diagnostic requirements.

## Hosting lifecycle

- Give the control center a dedicated window. During hosting, closing the window hides it in the [system tray](https://www.electronjs.org/docs/latest/api/tray) and tells the host that the game is still available. The tray provides access to the control center, invitation QR, server status, shutdown and exit.
- Require confirmation before an explicit shutdown or exit interrupts hosting. Flag outstanding uploads. Ending scoring remains a separate host action.
- While hosting, [prevent automatic suspension](https://www.electronjs.org/docs/latest/api/power-save-blocker) while allowing the display to turn off. Release the request when hosting stops. Warn about low battery, manual sleep and closing a laptop lid.

## Data and recovery

Follow the [local data and media retention decision](0007-local-data-and-media.md) for storage layout, PIN recovery, deletion, upgrades and uninstallation.

- Start new installations with a fresh SQLite database and populate the default challenge library automatically. Leave the PostgreSQL rehearsal data in its existing environment. No conversion of that data is planned. Upgrades of the packaged app must preserve saved games.
- Replace Garage and hosted object storage with application-managed files. Fastify authorizes transfers and reads. Preserve staged upload recovery, immutable accepted gallery JPEGs, separate thumbnails, privacy and cleanup. A successful acceptance still requires durable, verified bytes.
- Replace Graphile Worker with SQLite-backed work that survives process interruption. Commit the photo version, space link, eligible awards and pending thumbnail work together. Keep image processing and file transfers outside write transactions. Preserve retry receipts, the [scoring order](0002-scoring-history.md) and the cutoff at End. SQLite must supply the same ordering guarantees previously enforced with PostgreSQL row locks.

## Migration and acceptance

Bundling PostgreSQL would retain the current locking and job infrastructure but require managing another server and its upgrades. [SQLite allows one writer at a time](https://www.sqlite.org/whentouse.html). Before accepting the change, automate at least 20 concurrent submissions against the desktop stack. Verify stored bytes, unique receipts, teammate races, milestone ordering, concurrent End, rollback, interrupted jobs and restart recovery. Record responsiveness and failures under load.

Deliver an installable build with the existing bilingual gameplay, authentication, photo, scoring and host behavior before adding the challenge editor, slideshow builder or album generation. Bundle FFmpeg when video features require it. Once the desktop stack passes verification, use it for normal development and distribution from one codebase and retire the PostgreSQL, Garage and Docker prerequisites.
