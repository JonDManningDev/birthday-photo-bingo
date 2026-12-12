# Local development and testing

## Run the scaffold on Windows

Use Node 22.22.2 and npm 12.2.1. Run these PowerShell commands from the repository root. The React client and Fastify API run on loopback with no Docker services or cloud credentials.

```powershell
node --version
npm.cmd --version
npm.cmd ci
npm.cmd run verify
```

`npm.cmd ci` installs both workspaces from the root lockfile. Verification runs TypeScript checks, lint, both test suites and both builds. To repeat one step, use `npm.cmd run typecheck`, `npm.cmd run lint`, `npm.cmd test` or `npm.cmd run build`.

### Check the compiled API

Start the build directly with Node in the first terminal.

```powershell
node server/dist/index.js
```

In a second terminal, request the health route. It returns HTTP 200, a JSON content type and `{"status":"ok"}`. Press Ctrl+C in the first terminal to release port 3000 before starting development.

```powershell
curl.exe -i http://127.0.0.1:3000/api/health
```

### Run the client and API together

```powershell
npm.cmd run dev
```

Open [the local app](http://127.0.0.1:5173/) and look for the heading **Birthday Photo Bingo**. Vite forwards requests under `/api` to Fastify. Check the same response through the browser's origin from the second terminal.

```powershell
curl.exe -i http://127.0.0.1:5173/api/health
```

Press Ctrl+C in the terminal running `dev` to stop both processes. Confirm with `Y` if Windows asks to terminate the batch job. Run `npm.cmd run dev` again to restart on ports 5173 and 3000. The output identifies the two processes with `[client]` and `[server]`. To start just one, use `npm.cmd run dev:client` or `npm.cmd run dev:server`.

### Windows verification, December 10, 2026

A fresh worktree with Node 22.22.2 and npm 12.2.1 passed `ci` and `verify` with Docker Desktop stopped and the application processes using an empty user profile without cloud credentials. The client heading test and server health test both passed. Node ran the compiled server and its direct health check passed. Chrome rendered the app heading, and the Vite origin returned the same HTTP 200 JSON as the direct API. After Ctrl+C, both ports were free. The immediately restarted processes served health on the original ports and released them again on shutdown.

npm reported that it blocked the esbuild postinstall script under its default install policy. Both builds and the development server ran with that policy.

After these checks, `git status --short` showed a clean tree and `git diff HEAD -- package-lock.json` showed no changes.

## Prepare and resume the local game on Windows

Start Docker Desktop with the Linux engine. From a fresh checkout, install both workspaces and prepare the game from the repository root.

```powershell
npm.cmd ci
npm.cmd run local:setup
```

Setup starts the `birthday-photo-bingo` Compose project and waits for PostgreSQL 18.3 and single-node Garage 2.3.0. It applies pending migrations, provisions the private bucket and runs `local:party` to prepare one waiting game with 17 bilingual library challenges, 16 selections and no teams or boards. The default loopback ports are 25432 for SQL and 23900 for S3.

Run `npm.cmd run dev` and open [the party link](http://localhost:5173/) or use the HTTPS gateway root. The root resolves the current game and restores the device’s membership. If setup failed, correct the reported problem, rerun `npm.cmd run local:setup` and select **Try again / Volver a intentar**. An empty lobby means the game is ready for its first team.

Migration 014 leaves every earlier game in place with `is_current = false`. A partial unique index allows only one current game. The first successful `local:party` commits the game and its pool together. Concurrent runs converge on that game. Setup preserves game edits, memberships, boards, photos and scoring history through End. The explicit `local:seed` and `local:prepare` fixtures retain their own links and stay separate from the root.

Run `npm.cmd run local:down` to stop the project. Compose removes its containers and network and retains the PostgreSQL, Garage metadata and object volumes. Run `npm.cmd run local:setup` again to resume. Use the same command after an interrupted setup. Keep the ignored `.local/birthday-photo-bingo/` directory with its credentials for as long as you keep those volumes. Use the same checkout for this development project.

`npm.cmd run local:services` starts just the services and writes the connection settings to `.local/<project>/services.env`. The file contains separate database owner and application URLs, the S3 endpoint, signing endpoint and region. Keep it private. Use `BINGO_POSTGRES_PORT` and `BINGO_S3_PORT` to change occupied ports.

`npm.cmd run test:local:services` starts a separate Compose project with Docker-assigned loopback ports, writes a SQL row and creates a Garage bucket. It runs ordinary shutdown, restarts, reads both fixtures and removes the disposable volumes. To run another isolated workflow, set `BINGO_LOCAL_PROJECT` to `birthday-photo-bingo-test-<id>` using a unique lowercase alphanumeric or hyphenated suffix. Its settings and volumes are scoped to that name.

On December 10, 2026, the Windows lifecycle check passed with Docker Compose 5.8.1 and Linux engine 29.10.1. Both fixtures survived shutdown and restart. The 11 running Crowded Table containers retained their original IDs throughout the check.

### Verify isolation and reset the fixture

Run `npm.cmd run verify:local` from the repository root with Docker Desktop running. The command creates an edited development fixture in its own disposable Compose project. The service lifecycle, database, storage, team access, board, upload, Linux media and HTTPS phone gateway suites run in disposable projects with independent volumes, credentials and loopback ports. The command then verifies the edited fixture and exercises reset within its own project.

To deliberately erase **all PostgreSQL records and Garage files in the selected project** and restore the starter game, run the following command. The default project is `birthday-photo-bingo`. Set `BINGO_LOCAL_PROJECT` to the intended disposable project name to reset that project instead. Reset keeps the local credential files and rebuilds the three volumes.

The local commands resolve the Docker endpoint selected by your context or `DOCKER_HOST`. They accept a local Unix socket, a Windows named pipe on this machine, or a loopback TCP endpoint. Compose uses that endpoint, the repository's Compose file and the selected project for setup, shutdown and volume removal.

```powershell
npm.cmd run local:reset:destructive
```

### Windows workflow verification, December 10, 2026

The full workflow passed from a fresh worktree on Windows 11 Home (build 26300) with Node 22.22.2, npm 12.2.1, Docker Compose 5.8.1, Linux engine 29.10.1, PostgreSQL 18.3 and Garage 2.3.0.

| Command exercised | Observed result |
| --- | --- |
| `npm.cmd ci` followed by `npm.cmd run local:setup` | A fresh disposable project had two boards, 32 spaces and a private bucket that accepted a signed PUT and returned the original bytes. The root lockfile stayed unchanged. |
| `npm.cmd run local:setup` after a failed seed | A database constraint interrupted guest board creation after the host board committed. Removing the constraint and retrying completed the guest board and preserved the host board ID. |
| `npm.cmd run test:local:database` | After exchanging two assignments on one board and deleting two spaces on each board, ordinary setup restored all four missing positions. Every surviving space kept its ID and assignment. Issuing a board for a team in an unstarted game failed and left the team without a board. |
| `node --test scripts/test-local-compose.mjs` | A stub Docker CLI confirmed that volume removal rejected remote hosts and contexts before running Compose. Local endpoint cases passed the resolved host, repository Compose file and selected project explicitly. |
| Repeated `local:setup`, then `local:down` and `local:setup` | The edited Spanish challenge title, game and team IDs, both board IDs and all 32 space IDs and assignments survived. The original application key and secret still read the saved seven-byte object. |
| `npm.cmd run verify:local` | The service, database and storage suites passed in separate projects while the edited fixture remained readable. All eleven Crowded Table containers were still running with their original IDs. The disposable projects left no volumes, networks or credential directories. |
| `npm.cmd run local:reset:destructive` in the disposable project | Both teams regained the canonical challenge at each board position, the original Spanish wording returned and Garage reported the old object missing. |
| `npm.cmd run verify` and `node server/dist/index.js` | With `DOCKER_HOST=tcp://127.0.0.1:1` and the Docker CLI connection refused, both workspaces passed verification. The compiled API returned HTTP 200 and `{"status":"ok"}` from `/api/health`. |

These checks used loopback PostgreSQL, Garage and Fastify. Physical iPhone uploads, R2 signing and CORS, and hosted performance remain for the device and hosting rehearsals below.

### Provision and check private object storage

From the repository root, start the services and provision the application's private bucket.

```powershell
npm.cmd run local:services
npm.cmd run local:storage
```

The default project uses the `birthday-photos` bucket. Its application key can read and write this bucket. Garage retains the bucket on ordinary shutdown. Keep the ignored `.local/<project>/storage.env` with the project volumes. It contains the bucket name, access key ID and secret access key. The server uses these settings alongside the endpoints and region from `services.env`.

Set `BINGO_S3_ENDPOINT` for server reads and `BINGO_S3_SIGNING_ENDPOINT` for the origin browsers use for signed PUT requests. Run `local:services` to write the settings. Each defaults to the published loopback S3 endpoint.

Run the storage check from the repository root.

```powershell
npm.cmd run test:local:storage
```

On December 10, 2026, the Windows check uploaded a ten-byte fixture using a five-minute signed PUT on `localhost`. The authenticated client read the same bytes through `127.0.0.1`, and Garage returned HTTP 403 for an unsigned GET of that object. The key had read and write access to the single disposable bucket, with bucket creation and ownership disabled. Repeated provisioning preserved the credentials. After ordinary shutdown and restart on a newly assigned port, the original key still read the original bytes. The check removed its disposable Compose project, volumes and settings.

## Migrate and seed the local database

Run these commands from the repository root after starting Docker Desktop.

```powershell
npm.cmd run local:services
npm.cmd run local:migrate
npm.cmd run local:types:check
npm.cmd run local:party
npm.cmd run test:local:database
```

The migrator applies pending Kysely migrations and records them in the private `bingo_migrations` schema. The application role can read and change game data. Use `npm.cmd run local:types` after migrating a schema change to regenerate the server's Kysely types.

Migrations 007 and 008 add the scoring history and replay existing games in place. Earlier setups recorded no separate walk-in phase, so boards already issued by End share their game's Start evaluation. The replay orders eligible first versions by database acceptance time, breaking exact ties by photo version ID. Run ordinary `local:setup` to upgrade an existing project and keep its photos and assignments.

On December 11, 2026, `npm.cmd run test:local:database` upgraded a disposable copy of the rehearsal scenario from migration 006. Party Guests had eligible positions 1, 2, 3, 4, 7, 12, 15 and 16. Its first row earned one bingo and one bonus for two points. Birthday Crew had zero. The test included a newer version for position 7 and a late photo for position 8. Both the original credits and the current photos survived repeated setup. A separate game awarded each of two tied teams ten opening bingos and ten bonuses.

A 320 × 568 browser check against the disposable upgrade showed the score and four highlighted tiles without opening a celebration. Both Minecraft fonts loaded. The header and footer stayed in place in English and Spanish, including Spanish at 125% text size. Opening **En cámara** and closing the challenge returned focus to its tile. Physical phone rehearsal remains separate.

For a populated fixture, run `npm.cmd run local:seed`. The seed creates **Birthday Photo Bingo**, the **Birthday Crew** host team and **Party Guests** guest team. Its 17 library challenges span two bilingual categories. The game starts with 16 selections and an explicit exclusion for **Grandparents**. **Birthday wish** is required by default in the library and optional in this game.

The seed copies the pool, exclusions, category wording and category assignments in the transaction that creates the game. Repeated runs restore missing fixture library entries and teams. Existing game-owned wording, selections, exclusions and chapter assignments remain as the host edited them. After the pool commits, the seed issues one 16-space board per team. Each board uses its own transaction and a repeatable shuffle. The first space is **High five** for Birthday Crew and **Balloon pals** for Party Guests. After both draws succeed, one transaction records Start and an opening scoring event for each team. Both standard boards start with zero submissions and zero points. If the guest draw fails, the host board remains in place and Start waits for the next successful `local:seed`. Repeating the seed creates a missing board or fills missing positions on an existing fixture board. Surviving spaces keep their IDs and assignments.

If a fixture team is playing in another started game, issuance and repair both draw from that team's current game.

The disposable database checks also exercise two saved layouts with two and one starting bingos. Both earn the first bonus, so their totals are four and two points. A walk-in receives line points plus only the milestones still open when its first board is issued. Reissuing a board preserves the result. A first board issued after End receives no scoring event.

A desktop Chrome 158.0.8127.109 walkthrough at 320 × 430 used a disposable walk-in board with 15 Free spaces and **Mirror pose**. The board explained its seven starting bingos and seven bonus points in English and Spanish. Both Minecraft fonts loaded. At 125% Spanish text size, **Como un espejo** was reachable in the last row and closing the detail restored focus to that tile. The header and footer remained in view.

On December 10, 2026, the Windows database check migrated empty PostgreSQL 18.3 twice, verified the generated types, and seeded and reseeded the game with the application credentials. Direct comparison of all eleven application tables confirmed stable rows and IDs. After editing game wording, deleting a chapter assignment and removing an exclusion, reseeding restored a missing library record and preserved the changes. The board migration preserved a game and team created on the preceding schema. The board checks verify both fixture assignments, concurrent and repeated issuance, rollback and retry after a failed space insert, and draws from two games sharing library originals. They exercise every Free-space count from 0 through 16, including zero starting bingos with 12 and unavoidable starting bingos with 13. The test creates and removes its own Compose project.

## Rehearse over home Wi-Fi from iPhone Safari

Use a trusted home network with the PC and phone on the same LAN. The gateway serves the built client and forwards `/api` to Fastify in the Linux media image. The same image runs the worker in a separate container. A second HTTPS port forwards signed requests to Garage's S3 service with the original Host, port, path and query. PostgreSQL, Fastify and Garage's native ports stay on loopback. The Garage admin API stays inside its container.

### Start the Windows rehearsal

Install Git for Windows with its bundled OpenSSL 3, Node and Docker Desktop. In PowerShell at the repository root, use `ipconfig` to find the Wi-Fi or Ethernet IPv4 address on the network shared by the iPhone. Substitute that address for the example below. An adapter with a home gateway usually identifies the right LAN. Use the same checkout and named rehearsal project on subsequent runs.

```powershell
npm.cmd ci
$env:BINGO_LOCAL_PROJECT = 'birthday-photo-bingo-test-iphone26'
$env:BINGO_PHONE_HOST = '192.168.1.20'
npm.cmd run local:setup
npm.cmd run local:phone
```

The named project gets separate volumes, credentials and Docker-assigned loopback ports. Setup preserves the game on repeated runs. The phone command builds the client, applies the exact app origin to bucket CORS, signs against the LAN storage origin and starts all three public listeners on the selected interface. The Linux API and worker read Garage over the private Compose network. The Windows gateway reaches Garage on loopback. A temporary bucket-owner credential applies CORS and is deleted afterward. The application key keeps its ordinary bucket permissions.

| Address for the example host | Purpose |
| --- | --- |
| `http://192.168.1.20:24442/bingo-root.cer` | Download the public root certificate. This listener serves only that file. |
| `https://192.168.1.20:24443/` | Open the app. `/api/health` on this origin returns `{"status":"ok"}`. |
| `https://192.168.1.20:24443/phone-check/` | Run the browser upload probe. |
| `https://192.168.1.20:24444` | Exact signing origin for browser uploads and preview reads. The app supplies the complete short-lived URL. |

The terminal prints the active addresses and root certificate fingerprint. If a port is occupied, set `BINGO_PHONE_CERT_PORT`, `BINGO_PHONE_APP_PORT`, `BINGO_PHONE_STORAGE_PORT` or the loopback API's `PORT` before starting. Set `BINGO_OPENSSL` to an OpenSSL 3 executable if Git is installed in a nonstandard location.

### Trust and run the check on the iPhone

1. Open the printed **public root certificate** HTTP address in Safari and allow the profile download. In Settings open **Profile Downloaded**, or **General → VPN & Device Management**, and select the downloaded Birthday Photo Bingo Home certificate. Inspect its details and compare the SHA-256 fingerprint with the Windows terminal before installing.
2. In **Settings → General → About → Certificate Trust Settings**, enable full trust for that Birthday Photo Bingo Home root. [Apple's certificate trust instructions](https://support.apple.com/en-us/102390)
3. Open the printed HTTPS phone probe in Safari. Tap **Run upload check**. Safari constructs a known 33-byte file and uses the signed URL directly. The cross-origin PUT with `application/octet-stream` requires a browser OPTIONS preflight. Each tap uploads to a fresh object under `checks/phone/` in the bucket.
4. Record the iPhone model, iOS version, Wi-Fi network description and displayed result. Success reads **Passed. 33 bytes matched. Unsigned read returned 403.** The server compared the full stored object through its authenticated reader and tried an anonymous GET of the same existing object. A failed check can be repeated immediately.
5. Open the app on the same HTTPS app origin. Keep the gateway running for the guest journey. Press Ctrl+C in its terminal to stop. Run `npm.cmd run local:down` with the same project setting when finished. Its named volumes retain the game and files.

If the phone cannot download the certificate or load the app, confirm the PC's current LAN address, the listener ports, and that the phone is on the shared home LAN with client isolation disabled. Windows Firewall must allow inbound TCP to the three printed ports from that LAN. If an inbound rule is needed, scope it to those ports, the Node executable, the selected LAN interface and local subnet. The API and database ports do not need inbound rules. A certificate warning on either HTTPS origin calls for checking full trust, the host IP and the certificate dates.

Only the public root certificate belongs on the iPhone. The phone command creates a host-specific certificate valid for 90 days, discards the root signing key, and keeps the leaf private key under the project's ignored `.local/` directory. For a different IP, restart with the new value and trust the newly printed root. To renew an expired certificate, stop the gateway, move the matching `phone-tls-<IP>` directory to a private backup location, restart and install the new root. Remove old profiles from the iPhone in **General → VPN & Device Management** when rehearsal is over.

### Submit a guest photo

Join Party Guests, open **Balloon pals** and select **Upload**. Choose the camera or photo library, check the filename and tap **Upload** to send the file. Before submitting, **Go back** returns to the challenge and **Close** returns to the board. Both preserve the file in this tab. Tap the same open space to resume the draft. Reloading clears the selection. During transfer, tap **Board** and open another challenge. The original space shows **Uploading** until the API returns a durable receipt. During play it then shows **Complete · Processing**. A submission accepted after End shows **Photo added after game end**. A teammate who submits to the same space sees that it is occupied.

After **Upload**, the phone waits for the prepared JPEG and tries to commit a recovery copy to IndexedDB before requesting a grant. It stores only that JPEG, its expiration time and identifiers for the game, team, originating team session, space and attempt. A browser storage failure leaves the upload in memory. Keep the app open until acceptance in that case. Closing the page before preparation finishes can also require selecting or taking another photo.

After an interruption, **Retry upload** resumes the original attempt. Choosing a new photo through **Select or retake photo** discards the old recovery copy and stops automatic resubmission of the old photo. Tap **Upload** to start a fresh attempt for the replacement.

On reload, foreground or reconnection the app checks the session and board, then asks for the original attempt. It recovers the receipt, finishes acceptance from Garage or sends the saved JPEG under a new grant as needed. If neither side has the bytes, select or retake the photo. Recovery copies expire after 24 hours. An open page discards them on expiry and a returning page checks before reuse. Acceptance, a teammate winning the space, rejection, leaving the team or confirmed session loss removes the copy. End and signing out of host controls preserve team membership. The attempt and celebration markers remain independent of the JPEG. When a board refresh confirms a winner, the app cancels any outstanding transfer for that space and checks for the original receipt. Tabs check the shared celebration marker when showing an award, including after a hidden tab returns.

Run `npm.cmd run test:local:recovery` from the root with Chrome and Docker to exercise recovery against disposable local services. The 14 scenarios passed in desktop Chrome at 320 × 480. With 125% text, a delayed storage failure kept the English detail close button and Spanish board progress bar in place. While a preview is pending the visible board checks for updates every three seconds. A hidden board pauses these checks and a ready board stops them.

During play the server scores the first accepted photo for a space before its previews are ready. The receipt's `score` includes the event ID, new lines, bingo counts crossed, milestones awarded, points earned and team totals at that play. Even a zero-point play has an event ID. If the reply is lost, the same phone can recover the original receipt after subsequent plays. The board shows the latest totals. A late photo has `score: null`.

Run `npm.cmd run test:local:photo-upload` to exercise the Fastify routes with disposable PostgreSQL and Garage. The suite checks upload limits, metadata, signed write replay, cutoff ordering, all ten lines, contested milestones, enqueue rollback and competing accepts. A five-minute PUT grants access to one private staging key for an attempt on the submitting device’s board space.

Send a prepared `image/jpeg` of at most 2,097,152 bytes and 2,048 pixels on either edge. The API checks the stored declaration, rejects embedded metadata and trailing data, and decodes the complete image. It saves the verified bytes unchanged under `gallery/` before recording acceptance. The accepted source and large view share that object. The API accepts no new PNG or HEIC originals. For stricter local checks only, lower `PHOTO_MAX_BYTES` or `PHOTO_MAX_EDGE` before API startup. Values above the contract limits prevent startup. Remove any old `PHOTO_MAX_PIXELS` setting.

Before gallery preparation, a desktop Chrome run through the loopback HTTPS gateway exercised camera cancellation in English and library selection in Spanish. While the signed PUT was held in flight, the guest opened a different challenge and returned to the original. After the PUT completed, the authenticated storage read matched the selected PNG. Physical camera capture and Safari suspension require the iPhone rehearsal.

### Temporary photo storage

The API tries to delete staging immediately after acceptance. A failed delete leaves the receipt and score intact. The media worker schedules `cleanup_photo_uploads` every 15 minutes. It removes staging for completed spaces, including competing submissions and signed PUTs replayed after acceptance. For an open space, the attempt and staged file must both be inactive for 24 hours. Status recovery, a renewed grant or an acceptance retry restarts that window. An expired attempt can get a new staging key under the same attempt ID.

If cleanup fails, restore the worker's access to PostgreSQL and its private bucket, including permission to list objects. Restart the worker if needed. Graphile tries the job up to four times and the next scheduled sweep checks again, including after a restart. An enqueue rollback leaves staging available for recovery. Never empty a prefix manually.

To verify retention safely, run `npm.cmd run test:local:photo-upload` and `npm.cmd run test:local:photo-processing` from the root. Both create disposable projects. The latter compares Garage listings with version links and checks authorized reads. Expect one unchanged gallery JPEG and one thumbnail per ready new version. Include superseded versions when counting. Legacy originals and their separate renditions remain. Record counts and job outcomes only. Keep object names, signed URLs, credentials and images private.

### Inspect the game log

During play or after End, sign in to **Host controls** and open **Game log** (**Registro del juego**). Select a team and an event type. Use **All teams** to include game-wide events. Expand a play to see its server timestamp, new bingo lines, milestone bonuses, points and available thumbnail. An upload initiation records the attempt. Acceptance determines whether the photo earns credit. **Refresh log** fetches the latest entries, including late submissions after End.

Filter by **Preview failed** (**Falló la vista previa**), **Preview retry queued** (**Reintento en cola**) or **Previews ready** (**Vistas previas listas**). Expand any of these entries to see the current preview status. An earlier failure stays visible after repair. Only the accepted play carries the score. Photos already processed before migration 011 keep their current status without invented processing dates.

For a gallery JPEG the dashboard reports **Thumbnail failed · Photo saved** (**Falló la miniatura · Foto guardada**). The log identifies the thumbnail failure, retry and completion under the same preview filters. Only the team can open the current gallery through its board. The host log retains access to ready thumbnails, including earlier versions.

The disposable `npm.cmd run test:local:photo-upload` suite also checks the host log. It covers separate team openings, a single photo completing two lines, zero-point and late submissions, and authorization for both the log and its private thumbnails.

### View and recover an accepted photo

Open a completed challenge and tap **Enlarge photo** or **Ampliar foto** to view the accepted gallery JPEG. That action works even when the thumbnail says **Preparing thumbnail…** or **Thumbnail unavailable**. A failed thumbnail leaves the submission, receipt and points intact. The guest can keep playing without another upload. Late photos still show their late status.

Each open requests a five-minute private GET for the team board’s current version. A failed image load requests a fresh grant once. Earlier submissions that stored an original must wait for their first gallery rendition. The team cannot open the private original.

`local:phone` builds and starts both Linux processes after setup. For a loopback-only API and worker, run `npm.cmd run local:media` after `local:setup`. Set `BINGO_MEDIA_PORT` to a free port if a stable loopback address is needed. Both commands build Sharp 0.35.6 against Alpine libvips with its libheif HEVC decoder. Building the image decodes a rotated HEIC. The worker reads each new gallery JPEG and writes only the thumbnail, at quality 80 and a maximum edge of 320 pixels. For pending legacy originals the worker also generates the upright large JPEG at quality 85 and a maximum edge of 2,048 pixels. Each resize preserves proportions without enlarging the image.

For a terminal processing failure, inspect the media worker's status in Docker Desktop, restore its access to PostgreSQL and Garage, and restart it if needed. Set `BINGO_LOCAL_PROJECT` to the affected local project. Use the failed entry’s `photoVersionId` from the authorized host log response or the space’s `currentPhotoVersionId` from the authorized board response for the current version. Run the following with that value from the repository root.

```powershell
npm.cmd run local:retry-photo -- <photo-version-uuid>
```

The command reschedules the exhausted job, marks the failed version pending and records the retry in one transaction. If an interrupted job exhausted its attempts while the version was still pending, the command requeues it without recording a retry of a failed version. Automatic retries never add log entries. The worker records a failure when attempts run out or a completion when the required renditions are linked. Retrying a new version leaves the gallery untouched. Retrying a legacy version uses the original to rebuild both previews. Refresh or reopen the challenge to view the recovered photo. A graceful shutdown drains work. After a forced kill, Graphile reclaims the stale lock after its timeout (approximately four hours). The disposable restart check confirms the killed worker exited before explicitly unlocking its recorded worker ID to resume immediately.

`npm.cmd run test:local:photo-processing` submits gallery JPEGs through the Linux API and inspects the permanent objects in Garage. It checks authorized reads, byte identity, proportional thumbnails, worker interruption after a durable thumbnail write, operator retry and replay. Pending historical HEIC, PNG and EXIF-rotated JPEG fixtures exercise the legacy path. The suite verifies private originals, upright renditions and the team’s score and photo history across setup and restart.

With Docker Desktop and desktop Chrome installed, run `npm.cmd run test:local:gallery-display` from the repository root. In Chrome 158.0.8127.109 at 320 × 480 with 125% text, the English and Spanish controls opened the 800 × 400 gallery with the worker stopped, after a forced failure and after operator retry. The button kept its size when the 320 × 160 thumbnail arrived. The first row kept its two points without another upload or celebration. Physical phone checks remain part of rehearsal.

### Record the physical iPhone rehearsal

Use an empty **Balloon pals / Con globos** on Party Guests’ board and one other empty challenge. Record the tested Git commit (`git rev-parse --short HEAD`), iPhone model, iOS version and home Wi-Fi connection description. Record the result and byte count of **Run upload check** on that iPhone. Keep the team PIN out of the recording.

1. Join Party Guests in English. Start a recording after PIN entry. On Balloon pals, use **Take a photo** to capture a portrait with a recognizable top and bottom. Time from the final **Upload** tap to opening another challenge whose description and Upload control are usable. Return to Balloon pals, watch for **Complete**, then tap **Enlarge photo** as soon as it appears. Compare the top and bottom with the thumbnail once it arrives.
2. Switch to Español. On another empty challenge choose **Elegir de la galería**, then **Subir**. For each photo, record three elapsed times from the tap. Capture when the next challenge becomes usable, when acceptance is first observed and when both images are first ready. Compare each navigation sample with one second. Opening the large image also checks its separate private read.
3. Lock the iPhone or switch apps while an additional transfer is in flight. On return record whether the original attempt completes, resumes, or prompts to select the file again. If bytes are missing, use the offered action. Close the Safari tab, reopen the party link and confirm the same Party Guests board, saved language and accepted photos. If the transfer completed before suspension, repeat on an empty space with a larger file within the upload limit.
4. In PowerShell, use the same named project as the phone gateway. Run the read-only query below while filming the phone and the Windows result together if you need to observe acceptance while another challenge is open. The query returns source format and exact bytes from the server’s verified file, regardless of the picker filename. It lists the database acceptance instant and first displays `ready` once both files are durable. The `sampled_at` column timestamps each observation on the database clock. Allow one poll interval of uncertainty for first observed Ready. Record an upper bound if a transition happened while the phone was away.

```powershell
$photoEvidence = @'
select statement_timestamp() as sampled_at, s.position, c.title_en, c.title_es, v.source_media_type, v.source_size_bytes,
       v.accepted_at, v.processing_status
from teams t
join boards b on b.team_id = t.id
join board_spaces s on s.board_id = b.id
join game_challenges c on c.id = s.game_challenge_id
join photo_versions v on v.id = s.current_photo_version_id
where t.id = '00000000-0000-4000-8000-000000000003'
order by s.position;
\watch 0.25
'@
$photoEvidence | docker compose -p $env:BINGO_LOCAL_PROJECT exec -T postgres psql -X -v ON_ERROR_STOP=1 -U bingo_app -d birthday_photo_bingo
```

Press Ctrl+C to end the watch. For a single read after the run, omit `\watch 0.25`. Record the phone results with the measured build.

### Physical iPhone submissions, December 11, 2026

The host tested build `35f4201` in Safari on an iPhone 14 running iOS 27.2.1 over home Wi-Fi. The phone's upload check matched all 33 bytes and returned HTTP 403 for the unsigned read of the same object.

The host used the front camera, rear camera and photo library, and exercised both English and Spanish. The board updated on upload and again when the photos became available. Both the thumbnail and large photo were visible. PostgreSQL confirmed three current Party Guests photos. Each reached `ready` with both rendition keys present.

| Challenge | Received format | Source bytes | Attempt created to accepted, server clock |
| --- | --- | ---: | ---: |
| Balloon pals | JPEG | 1,494,068 | 0.376 s |
| Wish star | JPEG | 2,708,222 | 0.352 s |
| Mirror pose | JPEG | 3,355,394 | 0.457 s |

The host confirmed that the team session returned in both Safari tests. First, the host closed the tab and opened the party link again. Then the host closed both the tab and Safari before reopening the link.

For a second run, the local gateway limited uploads to 256 KB/s. On **Gift hunt**, Safari showed acceptance at 13.37 s and both images ready at 16.56 s after tapping Upload. The board refresh interval contributes to the observed Ready time. We excluded the 3.49 s navigation sample from the one-second comparison because the host accidentally reopened Gift hunt before opening another challenge.

For **Big smiles**, the host locked the iPhone during the upload. The thumbnail was visible on unlock and the board showed the space as complete. The test confirmed a successful return without manual retry. Whether the underlying transfer paused or continued while locked is unknown.

| Challenge | Received format | Source bytes | Attempt created to accepted, server clock |
| --- | --- | ---: | ---: |
| Gift hunt | JPEG | 3,161,156 | 13.328 s |
| Big smiles | JPEG | 1,424,188 | 6.141 s |

Each space had one attempt and one accepted version. Garage confirmed the source, thumbnail and large image existed for each. The gateway returned to normal speed after the tests.

At normal speed, **New friends** received a 2,053,917-byte JPEG. PostgreSQL recorded 1.125 s from attempt creation to acceptance, with both rendition keys present and processing marked ready. The iPhone timer measured these intervals from the final Upload tap.

| Observation in Safari | Elapsed |
| --- | ---: |
| Original space marked complete | 1.22 s |
| Another challenge opened with a visible Upload action | 1.88 s |
| Board first showed the display images were ready | 4.35 s |

The single valid navigation sample exceeded the provisional one-second target by 0.88 s. This interval includes the guest's taps through the board. It cannot establish whether acceptance delayed navigation. The Ready observation includes the board's three-second refresh cycle. The 95% target will be evaluated over repeated 20-team bursts in the [hosted rehearsal](https://github.com/JonDManningDev/birthday-photo-bingo/issues/13).

### Desktop submission rehearsal, December 10, 2026

Build `35f4201` ran on Windows with Chrome 158.0.8127.108, a 390 × 740 viewport, a disposable seeded game, Linux Fastify and Graphile Worker, and separate loopback HTTPS app and Garage origins. The isolated Chrome context allowed the local certificate. The HTTPS integration check independently validated the chain and IP. Chrome’s probe compared 33 stored bytes and received 403 for an unsigned read. Chrome then joined Party Guests through the PIN screen and loaded all 16 spaces.

A 256 KiB/s Chrome upload limit and 10 ms emulated latency kept each real signed PUT in flight as the guest opened another challenge. The tap timestamp came from the visible confirmation button. The navigation endpoint was the next challenge’s visible title and enabled upload control. The acceptance endpoint was the HTTP receipt. Ready was the first board response reporting both renditions durable, which includes board polling delay. The last column includes opening and decoding the large image after the thumbnail. Times are elapsed seconds from the same tap.

| Desktop picker input | Verified source | Next challenge | Receipt | Ready observed | Both viewed |
| --- | --- | ---: | ---: | ---: | ---: |
| English, Balloon pals, generated EXIF-rotated JPEG through the camera file control | image/jpeg · 389,851 bytes | 0.067 | 1.704 | 4.779 | 5.137 |
| Spanish, Un regalo, generated portrait PNG through the library file control | image/png · 1,301,744 bytes | 0.060 | 5.125 | 8.200 | 8.714 |

Both desktop navigation samples fell below the provisional one-second target and preceded acceptance. The board reported processing before Ready for each submission. Chrome opened each 213 × 320 thumbnail and 600 × 900 large JPEG through a private grant. Samples decoded from each displayed file had the expected red band above the blue band, including the EXIF-rotated source. Unsigned requests for those same objects returned 403. Reload and reopening the party link in another tab restored Party Guests, its two completed spaces, Español and the **Con globos** large viewer.

On **Amistades**, interrupting the signed PUT before any bytes arrived showed the Spanish retry action. Reload requested the file again. Reselecting completed the same attempt and advanced progress to 3 of 16. The database query above confirmed the format and byte size of all three accepted files.

The independent `npm.cmd run verify` gate passed type checking, lint, two Compose isolation checks, 19 client tests, the Fastify health check and both builds. `npm.cmd run verify:local` passed all eight disposable suites (32 reported test cases including nested suites, zero skipped) and the edited-fixture reset. The registered-route checks covered team/session boundaries, staged-byte reuse, upload validation, cutoff ordering, acceptance rollback, competing submissions and immutable source replay. The Linux suite decoded the rotated HEIC, recovered a worker interrupted between rendition writes, and repaired a failed preview. After `local:down`, `local:setup` and `local:media`, the original cookie restored the same session, board and current photo version, and both authorized reads returned upright JPEGs. The HTTPS suite verified app-origin CORS, the certificate, the signed PUT and anonymous denial.

### Verify the phone gateway on Windows

Run `npm.cmd run test:local:phone` with Docker running. The disposable checks cover exact-origin bucket CORS, HTTPS with certificate and IP verification, the app and health route, a signed cross-origin preflight and PUT through the storage proxy, authenticated byte comparison and denial of the unsigned read. They provision their own projects. The normal `npm.cmd run verify` and compiled API health check above remain Docker-independent.

On December 10, 2026, the disposable tests passed on Windows using real Garage. A desktop Chromium run on the LAN IP exercised the button and reported **33 bytes matched** and **403**. That run allowed the local test certificate in an isolated browser context. Node separately validated the TLS chain and IP address against the exported root. The [physical iPhone rehearsal](#physical-iphone-submissions-december-11-2026) confirmed the same upload check in Safari.

### Prepare a fresh game before Start

Use `npm.cmd run local:setup` for the empty party lobby. For a separate two-team waiting fixture, run these commands from the repository root.

```powershell
npm.cmd run local:services
npm.cmd run local:migrate
npm.cmd run local:storage
npm.cmd run local:prepare
```

Save the printed `/?game=<uuid>` path. Append it to the development origin or phone gateway address on each device. Read the guest PIN privately in `.local/<project>/team-pins-<uuid>.env`. Use the server’s host PIN for Birthday Crew. Each game has its own 16 challenge selections, team identities and guest PIN file. Joining Party Guests opens the waiting lobby. Joining Birthday Crew opens host controls. Uploads open at Start.

Every invocation without an ID creates another game. To resume the same game after `local:down`, restart services, migrations and storage as above, then use the saved link. To repeat preparation for a specific game, run `npm.cmd run local:prepare -- <uuid>` with its UUID. This preserves the existing game, including its phase, selections and sessions. Keep its PIN file with the volumes. Ordinary `local:setup` leaves these explicit fixtures alone.

### Set up host access

The server requires `HOST_PIN` as a four-digit string. Keep leading zeros. Local setup creates a private `.local/<project>/secrets/host.env` with a random PIN and copies the setting into the ignored `services.env`. To choose another PIN, edit `HOST_PIN=<four digits>` in the private host file, rerun `npm.cmd run local:services` and restart the API or gateway. An explicit process environment setting takes precedence. On a hosted server supply the PIN through the server environment. Keep the value out of client configuration, URLs, logs and shared notes.

At the root link choose **Sign in as host**, enter your team name and use the configured PIN. On a second device choose the existing host team and enter that same PIN. Everyone with this PIN can administer the game. Five incorrect attempts within a minute temporarily block host PIN entry from that IP address across claim, joining and reopening controls.

Membership lasts 30 days. Host controls last up to eight hours and end with the parent team session. **Sign out of host controls** ends access to controls on that device. Reopen them with the PIN. Changing the server PIN and restarting revokes prior administrative sessions while retaining memberships, guest PINs and game history. Preserve the existing guest PIN key during this change.

Run `npm.cmd run test:local:host-access` for simultaneous claims, device sessions, throttling and rotation. The populated upgrade check in `npm.cmd run test:local:database` covers legacy host attribution and membership.

### Share and print the invitation

Set the hosted API environment variable `APP_URL` to the public HTTPS root, for example `https://photos.example.test/`, and restart the API. Omit credentials, paths, query strings and fragments. A missing value leaves sharing unavailable. An invalid value prevents startup. Local setup uses `http://localhost:5173/` for desktop development. The [phone gateway](#start-the-windows-rehearsal) automatically overrides that value and any configured hosted address with its own HTTPS root for Wi-Fi rehearsal.

From **Host controls** in the current game, choose **Share game / Compartir juego** in any phase. The displayed address is also the clipboard and QR destination. **Download QR code** saves a high-resolution PNG. **Print** prepares a bilingual sign. Generate the party sign from the hosted app and check that its address matches the public root. The rehearsal address works only on the local network.

With Docker Desktop, Chrome and Poppler (`pdfinfo` and `pdftoppm` on PATH), run `npm.cmd run test:local:invitation` from the repository root. This separate browser check builds the client and uses a disposable project for both the hosted configuration and loopback gateway. It intercepts the print dialog and uses Chrome's PDF renderer. The local jsQR decoder checks each screenshot, PNG and rasterized PDF against the expected URL. Inspect the Letter and A4 renderings in the ignored `.local/invitations/` directory for readable instructions, clear margins and absence of private content.

### Check the lobby in Chrome

With Docker Desktop running and desktop Chrome installed, run `npm.cmd run test:local:lobby` from the repository root. The command builds the production client and starts disposable local services. It runs an English Host and play game and a Spanish Host only game from the empty lobby through End, including real uploads of synthetic images, worker previews and a late submission. See the [lobby acceptance report](lobby-acceptance.md) for the story review, simulated conditions and invitation checks.

### Review game readiness

Before Start, sign in to **Host controls** on a prepared game. **Host and play** is the default. **Host only** keeps sign-in available while removing the host team from competition. A change saves immediately. The visible review checks for changes from another phone every five seconds. Use **Review & start** to see the saved choice, current teams and challenge counts together. The choice locks at Start. Teams arriving or leaving during review do not require another confirmation. Start uses the roster at that instant.

With **Host only** you can start before guests arrive. The dashboard and leaderboard show that there are no competitors. The game log records Start with no opening scores, leaving all milestone bonuses available.

Resolve any missing guest team PINs, an empty pool or more than 16 required challenges before Start. The host team needs only the configured host PIN. A short confirmed pool uses Free spaces. If setup already issued some boards, finish the interrupted seed with `npm.cmd run local:seed` for the automatic fixture or prepare a fresh game for live play.

Choose **Start game** or **Iniciar juego** on the final review. If another phone changes the participation choice, return to setup and review the saved choice again. Start issues all competing boards and opening scores together. If the reply is lost, retry safely. The original Start time, boards and awards stay in place. The host log shows one Start with the initiating host session and a separate opening evaluation for each competing team. Automatically started games keep their original time and unknown host.

Run `npm.cmd run test:local:readiness` to check both modes, conflicting edits, revocation, incomplete preparation, upload denial and standings. It also interrupts the second board in a disposable game and retries with two signed-in hosts, checking their shared Start time, boards and tied bonuses. Run `npm.cmd run test:local:database` to check the populated upgrade and generated query types.

### Monitor the game

During play, open **Host controls** to see the overview and game log. Open **Leaderboard / Posiciones** in the footer for standings. A joined team has a current team session. The participation count includes competing teams with at least one accepted photo. The host team appears in the team list in either mode and competes only in **Host and play**.

An outstanding attempt belongs to a space that still has no accepted photo. The transfer may have stopped. Once a photo is accepted for that space, even a competing attempt on another phone drops out of this count. The team list identifies affected challenges and distinguishes attempts from accepted photos waiting for previews or needing repair.

The visible overview checks every five seconds during play. After End, use **Refresh** to see new late photos or changes to previews and **Leaderboard** for the final standings. Switch back to your board to continue a draft or see awards earned while monitoring.

### End scoring

Choose **End game** (**Terminar juego**) to review outstanding attempts and accepted photos awaiting previews. **Keep playing** (**Seguir jugando**) cancels without changing the game. **End scoring** (**Cerrar puntuación**) fixes the cutoff permanently. A second phone or a retry after a lost response gets the original cutoff. The game log identifies the host session that ended scoring.

The server counts photos accepted before End even when the previews fail or finish later. A photo first accepted after End is saved as late and earns no points, including when its upload began during play.

Run `npm.cmd run test:local:readiness` for host access, conditional reads, walk-in awards and rollback, team creation racing Start and End, and two hosts confirming End on either side of photo acceptance. Run `npm.cmd run test:local:photo-upload` for final standings and late photos, and `npm.cmd run test:local:photo-processing` for preview failure and recovery across End.

The Windows desktop Chrome 158 walkthrough used separate host and guest sessions with disposable local services. At 320 × 540 the host saw one outstanding attempt and three accepted photos awaiting previews, canceled in both languages, then confirmed in Spanish with text enlarged to 125%. A simulated connection failure allowed a retry. At 320 × 480 the returning guest’s staged fourth photo completed the row after End and showed a late status with zero points and no celebration. The host could refresh the final standings and open the log. Safari and BlueStacks remain separate rehearsal checks.

### Create a guest team and protect its PIN

After `npm.cmd run local:setup` and `npm.cmd run dev`, open the [party lobby](http://localhost:5173/) before Start or during play. Choose **Create a team / Crear un equipo**, enter a name of 2–30 characters and type the four-digit PIN twice. A second browser can select that name, confirm the team and enter its PIN. Each device gets its own 30-day membership. Selecting the same team again with a valid membership keeps its original expiry.

A team created during play receives its board immediately. The host log records its starting bingos and any milestone bonuses still available. End closes team creation. Guests can still join an existing team and add photos without changing the final standings.

Local services provision a random 32-byte key in the ignored `.local/<project>/secrets/guest-pin-key` file and supply it to the server as `GUEST_PIN_KEY` through `services.env`. Keep a private backup with your recovery materials. A hosted server needs its own persistent, randomly generated 32-byte key encoded in standard base64. Never send this key to the client. If the key is missing or the server cannot decrypt an existing PIN, restore the original key before restarting.

Migration 015 stops if two existing teams in one game share a name after trimming spaces and ignoring case. Resolve those names deliberately and rerun the migration. Existing guest hashes stay in place until a successful PIN entry converts the credential to encrypted storage in the same transaction as the membership. Repeating setup preserves existing credentials.

### Join a team from a local browser

After `local:setup`, run `npm.cmd run local:seed`, then `npm.cmd run dev` and open the [seeded party link](http://localhost:5173/?game=00000000-0000-4000-8000-000000000001). Use the server’s host PIN for Birthday Crew and the private `PARTY_GUESTS_PIN` in `.local/birthday-photo-bingo/team-pins.env` for Party Guests. Keep the file with the database volumes. Repeated setup preserves existing credentials and active team memberships.

The server development command reads the default project's runtime database URL. For a disposable project, pass its `DATABASE_URL` from its own `services.env` in the server environment. A compiled server without `DATABASE_URL` still serves the health endpoint. The HTTP-only Secure cookie needs trusted HTTPS on a phone. Loopback localhost works for desktop development.

A join creates a separate 30-day team session on each device, even before the team receives a board. Five wrong guesses from one client address against a team pause further guesses for a minute in the local API process. To revoke a device, set its `team_sessions.revoked_at` to the current timestamp using authorized database access. The next session read prompts the guest to rejoin. The browser stores the language choice, a prior-join indicator and pending upload attempt IDs in local storage when available. Each attempt ID is scoped to the game, team, device session and space. The selected original stays in memory. See [Submit a guest photo](#submit-a-guest-photo) for the temporary IndexedDB recovery copy and its limits.

To replace a forgotten guest PIN, open host controls, find the guest team in setup or the dashboard and choose **Reset team PIN / Restablecer PIN del equipo**. Save a new four-digit PIN, including any leading zeros. Existing members stay signed in and can reveal the replacement. Use it for new joins, including after End. For a seeded guest team, this supersedes the original PIN in the fixture file.

Run `npm.cmd run test:local:team-access` for registered Fastify route checks with disposable PostgreSQL and Garage projects. The reset tests include a racing join and verify that accepted photos, pending uploads, scores and game history survive. The Windows desktop Chrome check exercised Spanish detection, an incorrect PIN, an English override, two browser profiles on the same board, page reload and expiry at 375 × 667 and 320 × 480. Physical Safari is a separate rehearsal step.

### Read the saved team board

Open **Balloon pals** on Party Guests' board, switch to Español, and read **Con globos**. **Close** or browser Back returns focus to the same tile. Reloading a challenge restores it through the team's session. The API returns the game-specific wording and artwork for all 16 saved spaces in position order. A Free space starts complete.

Run `npm.cmd run test:local:board` for the disposable PostgreSQL and Fastify checks covering both teams, access denial, conditional reads, game phase and edited wording. The Windows Chrome walkthrough verified a centered four-row board with both fonts loaded at 390 × 740, unchanged challenge detail after revalidation, browser Back and Forward, and the last row at 320 × 430 with text enlarged to 150%.

### Check celebrations

Only the submitting session celebrates. A recovered scoring receipt can show a missed popup. The client remembers each displayed event by game, team and session, and keeps any waiting receipt recoverable until its turn. Choose **Keep playing** or **Seguir jugando** to return to the current activity. A zero-point upload, a teammate's board refresh and historical scores stay silent.

In two isolated desktop Chrome 158.0.8127.109 sessions at 320 × 480, a disposable Party Guests game recovered a lost first-row acceptance reply in English. Escape closed the popup and reload kept it dismissed. With spaces 1–7, 12, 15 and 16 complete, the browser held the **Party hats** reply while the player selected a different file. In Spanish at 125% text size, one popup showed the second and third bingos, two line points and both bonuses. Closing it restored the picker, its selected file and keyboard focus. The other session refreshed to six points without a popup. Both Minecraft fonts loaded. The harness forwarded signed PNG transfers to Garage with a test CORS response header and left previews pending. See the [iPhone and BlueStacks results](#scoring-rehearsal-on-iphone-and-bluestacks) below.

### Compare team scores

Open **Leaderboard** or **Posiciones** in the footer. Find the highlighted **Your team** or **Tu equipo** row. Each bingo and each bonus adds one point. Teams with equal totals share a rank, with their names in alphabetical order. Use **Board** or **Tablero** to return to the grid, or browser Back to resume the previous challenge or picker. A selected file stays in memory for its space during navigation within the session.

During play, visible standings check for changes every five seconds. On failure the last scores stay visible, with **Try again** or **Volver a intentar**. Automatic retries wait 10, 20, 40 and then 60 seconds. Hiding the page or leaving standings stops polling. After End, reopen standings or choose **Refresh** or **Actualizar**. The board applies a scoring receipt immediately and checks for teammates' plays on re-entry, foreground or reconnect. An idle board does not download the board again on a timer. While visible, the lobby checks the game phase every five seconds. At Start the app restores the session to open the issued board or the non-competing team’s game status without asking for the PIN. During play the board and game status check only the phase every fifteen seconds. Standings supply their own phase. On failure the app doubles the delay up to one minute and offers a localized retry. Phase checks pause when hidden and stop at End. Uploads and preview recovery can continue after scoring ends.

The client tests exercise these timers and recovery after an offline return. In isolated desktop Chrome 158.0.8127.109 at 320 × 500 with simulated API replies, a failed poll exposed retry in both languages. At 125% text size the Spanish controls remained reachable through retry, manual refresh after End and return to the board. The disposable `test:local:photo-processing` suite checks that accepting a scoring photo invalidates both the board and standings ETags before preview processing.

The `test:local:board` suite also checks leaderboard totals, ties, zero scores, session expiry and game isolation. In an isolated desktop Chrome 158.0.8127.109 session, a disposable game showed totals of 7, 6, 6 and 5 at ranks 1, 2, 2 and 3. Both languages fit at 320 × 430 with normal and 150% text. The walkthrough covered direct entry, Back and Forward, an interrupted read and retry, and session expiry. Returning to the picker restored the selected HEIC file. A delayed PNG transfer completed once while standings were open. The browser harness forwarded the signed PUT to disposable Garage with a test CORS response header. The [party rehearsal](https://github.com/JonDManningDev/birthday-photo-bingo/issues/13) covers the two-iPhone Safari run.

### Scoring verification, December 11, 2026

On Windows at `72705fd` with Node 22.22.2 and npm 12.2.1, a fresh `npm.cmd ci` left the lockfile unchanged. With `DOCKER_HOST` set to an unreachable loopback port, `npm.cmd run verify` passed type checks, lint, two Compose checks, 33 client tests, the API health test and both builds.

`npm.cmd run verify:local` passed all eight disposable suites (38 reported tests including nested cases, zero skipped) and the isolated reset with Docker Compose 5.8.1 and Linux engine 29.10.1. This run left the saved phone project untouched.

| Check | Observed result |
| --- | --- |
| Populated upgrade from 006, repeated setup and reseed | The existing session read Party Guests at two points and Birthday Crew’s board showed zero. Event order, board assignments, photo links and all ten source files survived. |
| Registered upload routes and Garage | Exactly one team won the contested bonus, for a 2–1 lead. Recovering a prior four-point receipt after later plays returned its original awards. |
| Linux API and worker | The first row retained two points through preview failure and repair. After shutdown, setup and media restart, the original cookie restored the same session, board, score and first photo version. Both private JPEG sizes decoded upright. |

After review, `bff4a6d` and merge commit `e76eb90` had identical trees. Both gates passed again on that tree. `npm.cmd run verify` included 36 client tests and both builds. `npm.cmd run verify:local` passed 38 tests. Client tests simulated Safari discarding a hidden page before a celebration appeared and covered recovery of attempts from the earlier build.

#### Saved game upgrade

On `e76eb90`, the gateway, API and worker stopped while the game was idle. PostgreSQL and Garage stayed running. In the original checkout, `local:setup` applied migrations 007 and 008 and reseeded the game. `local:types:check` passed and `local:phone` restarted the phone services.

Hashes taken before and after the upgrade matched for the game, teams, boards, all 32 space assignments, challenges, sessions, attempts, photo versions and 24 media objects. Eight photos remained ready, one session stayed active and no jobs were running. The compiled API showed row 1 complete for Party Guests. The leaderboard ranked them first with two points. Birthday Crew had zero. Checks through the trusted HTTPS gateway verified the app assets and a signed thumbnail.

### Scoring rehearsal on iPhone and BlueStacks

The host tested the saved game on build `e76eb90` with the guide at `7f1c88c`. One session used Safari on the original physical iPhone 14. A second physical iPhone was unavailable, so the other session used BlueStacks with an emulated Samsung Galaxy S20 Ultra profile running Android Pie 64-bit.

The host reported matching leaderboards while the sessions were on opposite teams. Once both joined Party Guests, both showed the same board with eight completed spaces including row 1, one bingo and two points. Neither session showed a celebration on joining.

The host timed the iPhone upload at normal speed. BlueStacks caught up after navigating from the leaderboard back to the board. A read-only check confirmed nine eligible spaces including position 5, one bingo, one bonus and two points.

| Challenge | Next challenge usable | Accepted | Ready |
| --- | ---: | ---: | ---: |
| Party colors (5) | 1.8 s | 1.57 s | 4.7 s |
| Best slice (6) | 1.58 s | 0.52 s | 3.65 s |

After **Best slice** at normal speed, the host went to Home in BlueStacks and returned to Chrome. The board caught up. A read-only database check confirmed ten eligible Party Guests spaces (1–7, 12, 15 and 16), one bingo, one bonus and two points.

**Party hats (8) with an artificial delay.** The opt-in timing page held the first acceptance request for 25 seconds before sending it. From Upload, the next challenge was usable at 2.32 s, acceptance appeared at 25.73 s and the images were ready at 28.97 s. This sample is excluded from the normal-speed comparison.

The host saw row 2 and column 4 highlighted together and one iPhone popup for the second and third bingos, awarding two line points and two bonuses. Dismissing it preserved the draft on space 9. The host estimated that the BlueStacks standings caught up about two seconds after the popup. The teammate saw no celebration.

A read-only database check confirmed that one play earned both lines and bonuses 2 and 3. Party Guests had 11 eligible spaces (1–8, 12, 15 and 16), three bingos, three bonuses and six points. Space 9 had no scoring event.

The host closed the Safari tab, reopened the normal app and refreshed Chrome Incognito in BlueStacks. Both sessions retained 11 completed spaces, rows 1 and 2 and column 4, three bingos, three bonuses and six points. Neither replayed the celebration.

#### Race in a separate game

On December 11, `birthday-photo-bingo-test-race35` received 12 test uploads covering positions 1, 2, 3, 5, 6 and 7 on both boards. All 24 JPEG previews decoded and the teams tied at zero. The project was stopped with its volumes retained.

For the race, a separate gateway reused the host’s trusted certificate with isolated settings and different ports. The host confirmed matching 0–0 standings with Party Guests on BlueStacks and Birthday Crew on the iPhone. After both teams submitted position 4, each session showed the correct celebration and both leaderboards showed Party Guests ahead 2–1.

A read-only database check confirmed that both teams completed row 1. Party Guests earned milestone bonus 1 at sequence 15. Birthday Crew followed about 0.51 s later at sequence 16 and earned only the line point. Temporary anonymous gateway counters showed repeated HTTP 304 responses about five seconds apart for both visible leaderboards.

The host confirmed that Birthday Crew submitted position 8 on the iPhone, saw the correct celebration and took a 3–2 lead. The host estimated that BlueStacks showed the change within about one second of the iPhone popup.

A read-only database check confirmed that sequence 17 earned row 2 and milestone bonus 2 at 02:50:30.320 UTC. The temporary gateway timestamped requests on arrival and recorded HTTP status on completion. BlueStacks leaderboard requests arrived at 02:50:27.915 (304), 02:50:32.924 (200) and 02:50:37.933 (304) UTC. The next request that returned 200 arrived 2.604 s after database acceptance. The host’s estimate covered the separate interval from popup to display.

The host confirmed that Party Guests completed its second bingo on position 8 without another bonus. The iPhone updated automatically. In English and Spanish, both teams shared first place in alphabetical order and each session highlighted its own team. The database recorded row 2 and no bonus for Party Guests at sequence 18. Each team finished with two bingos, one bonus and three points.

The database recorded acceptance at 02:55:04.675 UTC. The next iPhone leaderboard request arrived at 02:55:04.738 UTC and returned 200. Requests about five seconds before and after returned 304. The 63 ms interval reflects favorable poll timing. Response and device rendering times were unmeasured.

#### Home screen and idle board, December 11

During the host’s home-screen check, the gateway saw no board or standings requests between the leaderboard polls shown below. On return, each session sent one board GET and one leaderboard GET. The next standings poll returned 304 in both sessions.

| Session | Gap between leaderboard requests | Board / leaderboard status on return | Time to next poll | Idle board gap |
| --- | ---: | --- | ---: | ---: |
| iPhone | 65.968 s | 304 / 304 | 5.026 s | 34.539 s |
| BlueStacks | 70.782 s | 200 / 200 | 5.008 s | 36.057 s |

The idle board gap began with the board GET on re-entry (304 for both sessions). Neither session sent another board or leaderboard request until the host reopened standings. Polling then resumed. These intervals measure gaps between request arrivals. The rehearsal did not instrument page visibility or battery use.

The temporary race gateway and services were stopped with their volumes retained. The original game remained available.

#### Device coverage for the party rehearsal

The host accepted the iPhone and BlueStacks results for [the scoring rehearsal](https://github.com/JonDManningDev/birthday-photo-bingo/issues/42). [The party rehearsal](https://github.com/JonDManningDev/birthday-photo-bingo/issues/13) carries the remaining hardware checks. Repeat shared-team play and the milestone race with two physical iPhones in Safari on cellular. On a physical Android phone, check Chrome camera and library uploads, suspension, carrier interruption and recovery, scoring and standings. Record device, OS, browser, network and timings separately from emulation and scripted load.

To repeat the double bingo, use an isolated game with positions 1–4, 7, 12, 15 and 16 eligible and milestones 2 and 3 open. Fill 5 and 6, then 8. Verify one celebration on the sender, the preserved draft on another space, six points on both phones and no replay after reopening. Use a fresh race fixture for the head-to-head test because both teams in the retained game have already claimed their bonuses.

## Host lifecycle rehearsal

### Windows checks, December 11, 2026

[Host rehearsal #54](https://github.com/JonDManningDev/birthday-photo-bingo/issues/54) used build `17c0a16`, Node 22.22.2 and npm 12.2.1 in a separate worktree. The saved phone and scoring-race games stayed untouched.

- `npm.cmd run verify` passed type checking, lint, 43 client tests, three server and Compose tests, and both builds.
- `npm.cmd run verify:local` passed 72 tests in disposable projects. Fresh migration, generated types, populated upgrade, repeated setup and restart preserved the expected sessions, assignments, scoring history, photo links and private files. The upgraded Start retained its unknown actor.
- Registered Fastify routes with PostgreSQL covered lobby denials, conditional reads, changed or revoked access during writes, repeated recovery, code replacement, a failed second board, concurrent Starts with tied opening bonuses and two hosts confirming End on either side of photo acceptance. Signed Garage transfers and the Linux worker covered credit through delayed previews, failure, retry, replay and restart. The log retained the earlier failure after repair.

### Desktop Chrome walkthrough

Headless Chrome 158.0.8127.109 ran the production client at 320 × 480 CSS pixels over loopback HTTPS, with certificate verification bypassed in the test contexts. Each run used `local:prepare` for a fresh game, `local:host-setup` with a simulated interactive terminal and separate browser contexts for Party Guests, a Birthday Crew teammate and the host. Repeating preparation and credential setup left the original password and code usable. The client used the running Linux API, Garage and worker. The file picker supplied the repository’s sample JPEG.

| Check | Host and play | Host only |
| --- | --- | --- |
| English lobby, Spanish review and Start | Both teams reached a 16-space board automatically. | Party Guests reached a 16-space board. Birthday Crew reached status with no board. |
| Host sign-out, two recoveries with one code, then sign-in | Sign-out returned to the board. The teammate could view both ranked teams. | Sign-out returned to status. Only Party Guests appeared in standings. |
| Photos and monitoring | A host draft survived switching to the dashboard and back. The host submitted it and saw the preview. | The host could monitor the guest without submitting or ranking. |
| Final scores after a late photo | Party Guests 2, Birthday Crew 0 | Party Guests 2 |

In both games the Spanish guest completed row 1 and dismissed the celebration. Filtering the English log by team and accepted photos showed four plays. The fourth showed a preview, row 1 and milestone 1. Each game had one Start, one opening per competitor and one End. The host canceled End in English, then confirmed in Spanish. The Start and End session labels differed after host sign-out and recovery. The fifth guest photo showed the late message and preview with no celebration. Refreshing the log showed one late entry. Repeating `local:prepare -- <uuid>` and reloading all three contexts preserved their access, completed spaces and final scores. Neither ordinary context requested readiness, dashboard or log data.

Polling intervals measure gaps between browser request starts across repeated runs. The Start measurement includes the time to display both views.

| Visible view or action | Observed in both modes |
| --- | --- |
| Waiting lobby and signed-in review, 15.7 s sample | Three phase reads per waiting session and three readiness reads for the host, about 5.01 s apart |
| Start click to both ordinary views visible | 3.38–4.40 s across runs |
| Playing dashboard and leaderboard, 46.5 s sample | About 5.01 s between reads, with no extra phase timer |
| Idle board or status in the same window | Three phase reads about 15.01 s apart, zero board reads |
| Simulated hidden state, 36 s | Zero session, readiness, phase, dashboard, board, leaderboard or log reads |
| First two seconds after simulated return | One session read per context, one board read per context with a board and one dashboard read for the host |
| Settled views after End, 32.5 s | No periodic reads of those resources |

A headless browser freeze request alone left polling active. The hidden and return samples explicitly changed the page visibility signal. Actual browser suspension and foreground behavior still need the device check.

### Host review checks

On Windows, `npm.cmd run verify` passed type checking, lint, 43 client tests, three server and Compose tests and both builds on `832bb0d`. The full `npm.cmd run verify:local` run passed 72 tests, including the phone gateway checks. Setup and restart preserved the disposable fixture, and reset restored the original boards and cleared the test photo.

The registered Fastify routes rejected an unexpected sign-out body without revoking the session. Two sign-ins capped at the same team expiry had different host sessions and distinct readiness, dashboard and log validators. The populated upgrade returned photos newest first even when acceptance times differed by one microsecond and uploads began in the opposite order.

Desktop Chrome 158.0.8127.109 ran the Vite client from `48388c8` against Fastify over loopback using disposable games. At 320 × 480, both host modes retained host access through a 6.2-second delay between committing the password change and returning the new cookie. In **Host only**, an earlier dashboard request returned 403 after the new dashboard loaded. The new view stayed open. The host also retried a failed dashboard load, canceled End in English, confirmed it in Spanish and signed out to game status. With text at 125%, Spanish primary buttons and the confirmation heading fit and used Minecraft Ten with fallback for missing glyphs.

In both modes the open log showed End without leaving the page. A manual refresh returned 304 once, with no further log or dashboard requests during the 11-second sample.

A two-tab **Host and play** check on `832bb0d` selected a JPEG before opening the dashboard. Changing the password in the other tab closed the earlier tab’s private view. The original JPEG was still selected on returning to its challenge.

### Home Wi-Fi walkthrough · Prueba por wifi en casa

Both participation modes passed the December 12, 2026 rehearsal for [#54](https://github.com/JonDManningDev/birthday-photo-bingo/issues/54) on build `832bb0d`. The host used Safari on a physical iPhone 14 with iOS 27.2.1. The guest used Chrome on BlueStacks with Android Pie 64-bit. The Chrome version was left unrecorded at the host's request. The host and guest swapped languages between games. Physical Android, a second physical iPhone and cellular testing remain in [#13](https://github.com/JonDManningDev/birthday-photo-bingo/issues/13).

#### Host and play

On December 12, 2026, the host reported that both upload checks and the first game's lobby checks passed on build `832bb0d`. Birthday Crew used iPhone Safari in English and Party Guests used BlueStacks Chrome in Spanish. The guest saw no host controls. Neither lobby offered a board or uploads. Across the first ten phase requests per device, the two anonymous sources averaged 5.01 s and 5.03 s between requests. Each received an initial 200 followed by nine 304 responses. Neither fetched a board.

The host found the iPhone setup layout and navigation reasonable. Before the final review, the server showed one active team session per team, one authenticated host session on Birthday Crew, and **Host and play** saved. The game was still waiting with zero boards and zero scoring events.

The host reported that the review and Start checks passed and estimated that BlueStacks left the lobby automatically in about two seconds. The gateway received the guest's first board request 2.09 s after the server recorded Start. This measures request arrival, not when the board finished rendering. Start was attributed to a host session. Each team had one 16-space board, one opening evaluation and zero points.

On the iPhone, the selected photo survived a trip to **Host controls** and back to the top-left challenge. The host reported that the upload continued and the dashboard updated as expected. The database showed one ready photo on Birthday Crew's first space, with both rendition links, one scoring event and one processing completion.

The host reported that the filtered game log, expanded photo entries and Spanish bingo celebration worked as expected. All five photos were ready. The database confirmed that Party Guests earned the first row and milestone 1 together on space 4, taking a 2–0 lead over Birthday Crew.

The host reported two successful sign-out, recovery and sign-in cycles using the same recovery code. Both original team sessions remained active. The database showed one active host session for Birthday Crew and none for Party Guests. All five photos were still ready, no attempts were outstanding and Party Guests still led 2–0.

During the home-screen test, the gateway recorded gaps of 44.49 s for the iPhone dashboard and 46.67 s for the BlueStacks leaderboard. On return, each device checked its session, board and open view once. Both boards and open views returned 304. Five-second polling resumed for the open views without any parallel phase checks or repeated board reads. These gaps measure request arrivals, not exact time in the background.

The host confirmed the End warning and chose **Keep playing**. The database still showed an active game, a 2–0 score, five ready photos and no outstanding attempts.

The host then confirmed End and reported that the final standings, game log and late submission behaved as expected. Start and End each had one recorded timestamp and distinct host sessions after recovery. The BlueStacks leaderboard requested the final state 2.42 s after End. The guest's photo on space 5 was accepted after End and became ready without a scoring event. All six photos were ready, the seven scoring events remained unchanged (two opening evaluations and five eligible photos), and Party Guests won 2–0.

The gateway recorded no further periodic phase checks after End. Once the late preview, dashboard refresh and log check settled, neither device requested any of the monitored resources for at least 90 seconds.

#### Host only

For the second game, the host used Spanish in iPhone Safari and the guest used English in BlueStacks Chrome. The host confirmed that **Solo organizar** persisted after a refresh and the review showed one competitor. The server confirmed that host competition was disabled. Each team had one active team session and only Birthday Crew had administrative access. The game was waiting with no boards or scoring events.

BlueStacks requested its board 2.38 s after Start. Party Guests received one 16-space board and one zero-point opening evaluation. Birthday Crew received no board or scoring events. The host confirmed that both leaderboards showed only Party Guests and that signing out returned the iPhone to **Estado** with standings still available. Both original team sessions remained active and no administrative session remained active.

While the host was signed out, Party Guests submitted four photos. The database recorded positions 1–4 across the top row. Position 4 earned row 1 and milestone 1 for two points. All four photos became ready. The iPhone requested the updated leaderboard 4.83 s after acceptance, before host sign-in. The host reported that the standings updated and the Spanish dashboard and log showed the expected results after sign-in. Birthday Crew still had no board or scoring events.

Party Guests filled spaces 5 and 9 before End. The guest board checked the phase 4.10 s after the host ended scoring. The photo at position 13 was accepted 14.79 s after End, filling the first column without triggering a celebration. All seven photos became ready. The database confirmed one opening evaluation, six scoring submissions and no scoring event for the late photo. Party Guests finished alone in the standings with one bingo, one bonus and two points. Birthday Crew had no board or score. Start and End were attributed to distinct host sessions.

The gateway observed no further phase checks after the guest received the ended state. After the late photo and final dashboard and log refreshes, no monitored requests arrived for at least 20 seconds.

After End, a second Birthday Crew session joined with only the team PIN. The host confirmed that the teammate could see status and final standings but needed a password for administrative access. Returning to the original session preserved host controls. The database showed three active team sessions across both teams. Only the original Birthday Crew session had active host access.

#### Rechecking the rehearsal fixes

After the December 12 rehearsal, desktop Chrome 158.0.8127.109 ran the production client against Fastify and two disposable games in the same browser. The first visit to each game showed no warning, including when the other game's cookie was present. Each session survived reload. After joining the second game, opening the first game again showed the rejoin warning. The original BlueStacks cookie state is unknown.

At 320 × 480 with 125% text, the review button stayed at the same offset from the setup panel in each language during a 500 ms delay, a simulated HTTP 503, retry and changes in both directions. After a failed host sign-in, tapping near the start of the password and pressing Backspace removed the extra last character. Both games started, one in each mode. The log listed both teams and highlighted the expanded opening entry. An unsubmitted file with a long name survived closing and resuming the upload, switching languages, and browser Back and Forward.

**Deferred to the next device walkthrough · Non-blocking.** The host accepted the desktop Chrome results for the UI fixes in `2e49112`. These checks do not block merging or starting the next milestone. The earlier device results cover the original rehearsal build only.

- [ ] **BlueStacks Chrome** — Check the first visit and rejoin messages for #55 across two games.
- [ ] **iPhone Safari** — Correct the last host PIN digit after a failed sign-in. Check the host lobby, participation layout and saved choice, dashboard and log filters.
- [ ] **Both** — Check the upload layout, draft recovery, **Close** and **Go back** in English and Spanish.

Use the details below during that walkthrough. There is no need to repeat the full host rehearsal for these fixes.

- [#55](https://github.com/JonDManningDev/birthday-photo-bingo/issues/55) covers the unexpected warning on BlueStacks. Open a new game in the same browser after joining another game. The new picker should have no session warning. Join the new game, then reopen the first link. If its session is no longer available, the picker should ask you to rejoin.
- Check the host team’s bilingual lobby message and the unchanged guest waiting message and permissions.
  - Approved English heading and text: **Get ready to host!** Open Host controls to review your teams and photo challenges, choose whether to compete, and start the game when everyone is ready.
  - Spanish heading and text: **¡Prepara el juego!** Abre Anfitrión para revisar los equipos y los retos fotográficos, decidir si tu equipo va a competir e iniciar el juego cuando todos estén listos.
- On iPhone Safari, tapping back into a populated host PIN field placed the cursor at the beginning. Confirm it now lands at the end on refocus and allows normal cursor movement and selection while focused. Verify by correcting a mistyped last character after a failed sign-in.
- Change **Host team** and check the [loading skeletons](../architecture/frontend-and-design.md#css-and-bilingual-presentation) for the participation description, competitor count and readiness message. The selected option and review button should stay in place while saving.
- In **Review & start**, highlight the saved participation choice with a visible selection mark and a text label. Show only the selected mode and its explanation. Make clear that **Start game** locks the choice.
- Confirm **Host controls** has no embedded standings. Keep **Leaderboard / Posiciones** in the footer for both participation modes during play and after End. Preserve the dashboard's team and upload monitoring, End controls, refresh and game log.
- When a board space has a selected, unsubmitted photo and is still eligible for upload, tapping it opens the upload view with the file selected. Wait for explicit submission. Use challenge detail for other spaces, including a space since completed by a teammate.
- In the game log, check the **Team / Equipo** select populated from the current game's full team roster, including teams with no matching events. Default to **All teams / Todos los equipos** so game-wide events remain accessible. Combine the selection with the event-type filter.
- Highlight only the summary row of an expanded submission. Leave its details on their normal background. Clear the highlight on collapse and move it when a different entry opens.

#### Photo upload layout

Check for an icon-only close button with an accessible **Close / Cerrar** label at the top right. It returns directly to the board. Use the shared gray `--tertiary` background for both close and **Go back**. Preserve the selected file on either return path. Separate these three sections visually, in order.

1. **Take a photo** and **Choose from library**.
2. Always show image status above **Upload**. Use **No image selected** until a file is chosen, then **Selected image: {filename}**. Spanish equivalents are **Ninguna imagen seleccionada** and **Imagen seleccionada: {filename}**. Allow long names to wrap. Keep **Upload** disabled until a file is selected.
3. **Go back** returns to this challenge's details, including when the upload view opened directly from a board space with a draft.

#### Back navigation audit

Only photo upload uses the exact **Go back / Volver** label. PIN entry and Start review retain their existing actions pending separate decisions.

| View | Current action | Decision or recommendation |
| --- | --- | --- |
| Challenge detail | Close / Cerrar | The top-right icon replaces the redundant Go back link. Escape and browser Back also return focus to the board space. |
| Photo upload | Go back / Volver | Keep this label and return to challenge details. The top-right close button goes to the board. |
| PIN entry | Choose another team / Elegir otro equipo | Open decision. Recommend keeping this way to correct a team selection. |
| Start review | Back to setup / Volver a la configuración | Open decision. Recommend keeping the route to adjust participation before Start. |

#### Walkthrough steps

Use Safari on a physical iPhone and Chrome on emulated Android in BlueStacks. Swap English and Spanish for the second game. Record the build, device and OS versions, browser versions, screen size, language, network, timings and any failed step for each game. Keep credentials, identifiers, addresses, photos and signed URLs out of the evidence.

1. **Prepare / Preparar.** In a separate checkout use one fresh `BINGO_LOCAL_PROJECT` and one gateway on unused ports. Follow [fresh preparation](#prepare-a-fresh-game-before-start) once, then run `npm.cmd run local:prepare` again without an ID to create the second game. Complete [private host setup](#set-up-host-access) for each UUID. Start `npm.cmd run local:phone` with the [home Wi-Fi settings](#start-the-windows-rehearsal). Open the two `?game=` links in sequence, starting each game in clean browser profiles. On each browser verify the root fingerprint and run `/phone-check/` for 33 matching bytes and unsigned 403.
2. **Join team / Unirme al equipo.** Use the saved game link in two fresh Safari profiles for Birthday Crew and a clean BlueStacks context for Party Guests. Cookies can span ports. Leave earlier sessions alone. Check the waiting message, switch languages and reopen each link. The guest has no host navigation. Both Birthday Crew profiles receive host access immediately. Sign out of host controls on one device.
3. **Review & start / Revisar e iniciar.** Check teams, readiness and saved participation. Choose **Host and play / Organizar y jugar** in one game and **Host only / Solo organizar** in the other. Tap **Start game / Iniciar juego**. Time automatic lobby exit. Verify the teammate’s board or status and whether Birthday Crew appears in **Leaderboard / Posiciones**.
4. **Upload / Subir.** Submit camera and library photos. While competing, switch from a selected file to the dashboard and return to the same challenge. Check the draft, transfer, preview and any queued award. Sign out of host controls, check that ordinary play or status continues, then reopen controls using the host PIN.
5. **Game log / Registro del juego.** Compare outstanding attempts with accepted photos waiting for previews. Filter by team and event, expand a scoring play and check its lines, bonuses and preview. Check reachability on a short screen and confirm the teammate cannot see private data.
6. **End game / Terminar juego.** Review counts and select **Keep playing / Seguir jugando**. Reopen and choose **End scoring / Cerrar puntuación**. Submit another photo, check the late message, refresh standings and log, and verify unchanged totals plus one attributed Start and End.
7. **Measure / Medir.** Count only the GET classes above, anonymous role, UTC arrival and response status including 304. Use separate time windows if profiles share an address. Compare several visible intervals per view against the desktop table, hide settled views for over 35 seconds, return and count revalidations. Check again after End. Record visible changes separately from request timing. After the first game repeat steps 2–7 with the second game link and fresh profiles. Once both runs are complete, stop only the rehearsal gateway and run `npm.cmd run local:down` once for the isolated project.

[Party rehearsal #13](https://github.com/JonDManningDev/birthday-photo-bingo/issues/13) retains the second physical iPhone, physical Android, cellular interruption and load checks.

## Planned device and hosted testing

Include the [deferred UI checks](#rechecking-the-rehearsal-fixes) in the next iPhone Safari and BlueStacks Chrome walkthrough as time allows.

The guest submission path and media processing use the phone gateway above. The development PC has BlueStacks available for Android browser checks.

Use two physical iPhones in Safari on home Wi-Fi for local device tests. Use Android Chrome in BlueStacks on the same home network for a separate browser check. Record device, browser and network with results. Reserve the cellular run for the hosted rehearsal.

### Planned local services

| Component | Local setup | First useful check |
| --- | --- | --- |
| Game database and jobs | Use the local PostgreSQL database for Graphile Worker. Match its major version to the intended Render database. | Restart the stack and find the same team, pending attempt and queued work. |
| Private files | Use the provisioned Garage bucket and signing code for phone uploads. Configure the internal endpoint and browser-facing signing endpoint for that network. | A phone completes a signed upload. The API reads the same object. An anonymous request for the private file is denied. |
| API and media | Run Fastify and the worker from the Linux image intended for Render. Include Sharp/libvips with HEIC decoding, FFmpeg and ffprobe in that image. For contention tests, limit the combined service to 1 CPU and 2 GB RAM. | Verify the uploaded JPEG matches the accepted gallery byte for byte. Confirm the worker generates only its thumbnail. Exercise HEIC decoding with an existing legacy original. |
| Phone access | Use the [home Wi-Fi setup](#rehearse-over-home-wi-fi-from-iphone-safari) for the client, API and browser-facing signing origin. | Open the board and upload directly from Safari. Check the browser preflight and signed request from the device, as well as the API response. |
| Google Photos | Use simulated upstream responses for repeatable export failures. Separately, run the real host authorization flow from a desktop browser with a registered localhost callback, a test album and a few sample images. | Verify partial failures, retry progress and the destination album. This account test can run before deploying the app. |

Phone access to Garage requires a trusted, LAN-reachable HTTPS endpoint. Cloudflare's experimental local S3 endpoint restricts request hosts and browser origins to loopback. A real R2 smoke test will check production signing, bucket privacy, CORS and multipart behavior. [Garage quick start](https://github.com/deuxfleurs-org/garage/blob/main-v2/doc/book/quick-start/_index.md) · [R2 local development](https://developers.cloudflare.com/r2/local-development/) · [Mobile photo research](../research/mobile-uploads.md) · [Google Photos research](../research/google-photos.md)

### Rehearsal before paid hosting

1. Run `npm.cmd run local:setup` and `npm.cmd run local:seed` from the repository root to prepare the separate fixture with two known boards.
2. Run two phones and 18 scripted teams through the deployed-equivalent upload and acceptance path on the local network. Measure tap-to-next-challenge, transfer, durable acceptance and image-ready times separately. Verify reconnect after an interrupted upload, recovery after a database rollback or lost receipt, and worker retry without duplicate scoring.
3. Exercise guest and host access in both languages. Download and open the MP4 and ZIP independently of the running app. Encode a full host MP4 under the shared compute limit while another team opens its board and submits a late photo.
4. Carry the evidence into the hosted rehearsal. Test actual carrier interruptions and latency, the R2 configuration, the starting Render Postgres plan and API responsiveness during encoding. Use BlueStacks results for emulated Android behavior. Physical Android camera and cellular performance remain unverified. [Rehearsal criteria](https://github.com/JonDManningDev/birthday-photo-bingo/issues/13#issuecomment-7597611455)
