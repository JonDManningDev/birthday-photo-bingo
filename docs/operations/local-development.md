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

Setup starts the `birthday-photo-bingo` Compose project and waits for PostgreSQL 18.3 and single-node Garage 2.3.0. It applies pending migrations, provisions the private bucket and seeds a started game with two 4 × 4 boards. The default loopback ports are 25432 for SQL and 23900 for S3.

Run `npm.cmd run local:down` to stop the project. Compose removes its containers and network and retains the PostgreSQL, Garage metadata and object volumes. Run `npm.cmd run local:setup` again to resume. Use the same command after an interrupted setup. Keep the ignored `.local/birthday-photo-bingo/` directory with its credentials for as long as you keep those volumes. Use the same checkout for this development project.

`npm.cmd run local:services` starts just the services and writes the connection settings to `.local/<project>/services.env`. The file contains separate database owner and application URLs, the S3 endpoint, signing endpoint and region. Keep it private. Use `BINGO_POSTGRES_PORT` and `BINGO_S3_PORT` to change occupied ports.

`npm.cmd run test:local:services` starts a separate Compose project with Docker-assigned loopback ports, writes a SQL row and creates a Garage bucket. It runs ordinary shutdown, restarts, reads both fixtures and removes the disposable volumes. To run another isolated workflow, set `BINGO_LOCAL_PROJECT` to `birthday-photo-bingo-test-<id>` using a unique lowercase alphanumeric or hyphenated suffix. Its settings and volumes are scoped to that name.

On December 10, 2026, the Windows lifecycle check passed with Docker Compose 5.8.1 and Linux engine 29.10.1. Both fixtures survived shutdown and restart. The 11 running Crowded Table containers retained their original IDs throughout the check.

### Verify isolation and reset the fixture

Run `npm.cmd run verify:local` from the repository root with Docker Desktop running. The command creates an edited development fixture in its own disposable Compose project. The service, database, storage and team-access checks each use another project with independent volumes, credentials and loopback ports. The command then verifies the edited fixture and exercises reset within the disposable project. All five projects are removed at the end.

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
npm.cmd run local:seed
npm.cmd run test:local:database
```

The migrator applies pending Kysely migrations and records them in the private `bingo_migrations` schema. The application role can read and change game data. Use `npm.cmd run local:types` after migrating a schema change to regenerate the server's Kysely types.

The seed creates **Birthday Photo Bingo**, the **Birthday Crew** host team and **Party Guests** guest team. Its 17 library challenges span two bilingual categories. The game starts with 16 selections and an explicit exclusion for **Grandparents**. **Birthday wish** is required by default in the library and optional in this game.

The seed copies the pool, exclusions, category wording and category assignments in the transaction that creates the game. Repeated runs restore missing fixture library entries and teams. Existing game-owned wording, selections, exclusions and chapter assignments remain as the host edited them. After the pool commits, the seed issues one 16-space board per team. Each board uses its own transaction and a repeatable shuffle. The first space is **High five** for Birthday Crew and **Balloon pals** for Party Guests. Both start with zero submissions and zero points. Repeating the seed creates a missing board or fills missing positions on an existing fixture board. Surviving spaces keep their IDs and assignments.

If a fixture team is playing in another started game, issuance and repair both draw from that team's current game.

On December 10, 2026, the Windows database check migrated empty PostgreSQL 18.3 twice, verified the generated types, and seeded and reseeded the game with the application credentials. Direct comparison of all eleven application tables confirmed stable rows and IDs. After editing game wording, deleting a chapter assignment and removing an exclusion, reseeding restored a missing library record and preserved the changes. The board migration preserved a game and team created on the preceding schema. The board checks verify both fixture assignments, concurrent and repeated issuance, rollback and retry after a failed space insert, and draws from two games sharing library originals. They exercise every Free-space count from 0 through 16, including zero starting bingos with 12 and unavoidable starting bingos with 13. The test creates and removes its own Compose project.

### Join a team from a local browser

After `local:setup`, run `npm.cmd run dev` and open the [seeded party link](http://localhost:5173/?game=00000000-0000-4000-8000-000000000001). The root opens the same game. To look up the two generated four-digit PINs, open the ignored `.local/birthday-photo-bingo/team-pins.env` privately. Match `BIRTHDAY_CREW_PIN` or `PARTY_GUESTS_PIN` to the selected team. Keep that file with the database volumes. Repeated setup preserves the hashes and all active phone sessions.

The server development command reads the default project's runtime database URL. For a disposable project, pass its `DATABASE_URL` from its own `services.env` in the server environment. A compiled server without `DATABASE_URL` still serves the health endpoint. The HTTP-only Secure cookie needs trusted HTTPS on a phone. Loopback localhost works for desktop development.

A join creates a separate 30-day device session on the team's existing board. Five wrong guesses from one client address against a team pause further guesses for a minute in the local API process. To revoke a device, set its `team_sessions.revoked_at` to the current timestamp using authorized database access. The next session read prompts the guest to rejoin. Only language choice and a prior-join indicator are stored in browser local storage.

Run `npm.cmd run test:local:team-access` for registered Fastify route checks using its own disposable PostgreSQL project. The Windows desktop Chrome check exercised Spanish detection, an incorrect PIN, an English override, two browser profiles on the same board, page reload and expiry at 375 × 667 and 320 × 480. Physical Safari is a separate rehearsal step.

### Read the saved team board

Open **Balloon pals** on Party Guests' board, switch to Español, and read **Con globos**. Close or Go back returns focus to the same tile. Reloading a challenge restores it through the team's session. The API returns the game-specific wording and artwork for all 16 saved spaces in position order. A Free space starts complete.

Run `npm.cmd run test:local:board` for the disposable PostgreSQL and Fastify checks covering both teams, access denial, conditional reads, game phase and edited wording. The Windows Chrome walkthrough verified a centered four-row board with both fonts loaded at 390 × 740, unchanged challenge detail after revalidation, browser Back and Forward, and the last row at 320 × 430 with text enlarged to 150%.

## Planned device and hosted testing

The next stage adds the guest submission path, phone connectivity and media processing. The development PC has BlueStacks available for Android browser checks.

Use two physical iPhones in Safari on home Wi-Fi for local device tests. Use Android Chrome in BlueStacks on the same home network for a separate browser check. Record device, browser and network with results. Reserve the cellular run for the hosted rehearsal.

### Planned local services

| Component | Local setup | First useful check |
| --- | --- | --- |
| Game database and jobs | Use the local PostgreSQL database for Graphile Worker. Match its major version to the intended Render database. | Restart the stack and find the same team, pending attempt and queued work. |
| Private files | Use the provisioned Garage bucket and signing code for phone uploads. Configure the internal endpoint and browser-facing signing endpoint for that network. | A phone completes a signed upload. The API reads the same object. An anonymous request for the private file is denied. |
| API and media | Run Fastify and the worker from the Linux image intended for Render. Include Sharp/libvips with HEIC decoding, FFmpeg and ffprobe in that image. For contention tests, limit the combined service to 1 CPU and 2 GB RAM. | Decode an actual HEIC source to an upright large JPEG and thumbnail. Confirm the bytes received from the picker because a phone can supply JPEG. |
| Phone access | Serve the client and API over trusted local HTTPS. Give storage an HTTPS address reachable from the phones and BlueStacks. Sign that exact host and port, preserve them through the proxy, and configure bucket CORS for the app origin. Keep local credentials and certificate private keys out of Git. | Open the board and upload directly from Safari. Check the browser preflight and signed request from the device, as well as the API response. |
| Google Photos | Use simulated upstream responses for repeatable export failures. Separately, run the real host authorization flow from a desktop browser with a registered localhost callback, a test album and a few sample images. | Verify partial failures, retry progress and the destination album. This account test can run before deploying the app. |

Phone access to Garage requires a trusted, LAN-reachable HTTPS endpoint. Cloudflare's experimental local S3 endpoint restricts request hosts and browser origins to loopback. A real R2 smoke test will check production signing, bucket privacy, CORS and multipart behavior. [Garage quick start](https://github.com/deuxfleurs-org/garage/blob/main-v2/doc/book/quick-start/_index.md) · [R2 local development](https://developers.cloudflare.com/r2/local-development/) · [Mobile photo research](../research/mobile-uploads.md) · [Google Photos research](../research/google-photos.md)

### Rehearsal before paid hosting

1. Run `npm.cmd run local:setup` from the repository root to prepare the game and two known boards.
2. Run two phones and 18 scripted teams through the deployed-equivalent upload and acceptance path on the local network. Measure tap-to-next-challenge, transfer, durable acceptance and image-ready times separately. Verify reconnect after an interrupted upload, recovery after a database rollback or lost receipt, and worker retry without duplicate scoring.
3. Exercise guest and host access in both languages. Download and open the MP4 and ZIP independently of the running app. Encode a full host MP4 under the shared compute limit while another team opens its board and submits a late photo.
4. Carry the evidence into the hosted rehearsal. Test actual carrier interruptions and latency, the R2 configuration, the starting Render Postgres plan and API responsiveness during encoding. Use BlueStacks results for emulated Android behavior. Physical Android camera and cellular performance remain unverified. [Rehearsal criteria](https://github.com/JonDManningDev/birthday-photo-bingo/issues/13#issuecomment-7597611455)
