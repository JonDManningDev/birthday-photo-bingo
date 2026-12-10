# Local development and testing

Build and exercise the party app on the development PC before starting paid Render services. The repository currently contains the board prototype and planning documents. The workspace, Compose services and application startup commands below are planned work.

## Prerequisites

The Windows development PC has Node 22.22.2, npm 12.2.1, Docker Compose 5.8.1 and BlueStacks installed. The Docker Desktop Linux engine responded with server version 29.10.1 during the setup review. These are observations about this machine. Pin supported project versions when scaffolding the workspaces.

Use two physical iPhones in Safari on home Wi-Fi for local device tests. Use Android Chrome in BlueStacks on the same home network for a separate browser check. Record device, browser and network with results. Reserve the cellular run for the hosted rehearsal.

## Local services

| Component | Local setup | First useful check |
| --- | --- | --- |
| Game database and jobs | Run PostgreSQL in Compose with a persistent local volume. Match its major version to the intended Render database. Apply the project's migrations and use Graphile Worker against this database. | Restart the stack and find the same team, pending attempt and queued work. |
| Private files | Run single-node Garage with persistent storage, a private bucket and development credentials. Use the same S3 signing and upload code locally and on R2. Configure the internal storage endpoint and the browser-facing signing endpoint independently. | A phone completes a signed upload. The API reads the same object. An anonymous request for the private file is denied. |
| API and media | Run Fastify and the worker from the Linux image intended for Render. Include Sharp/libvips with HEIC decoding, FFmpeg and ffprobe in that image. For contention tests, limit the combined service to 1 CPU and 2 GB RAM. | Decode an actual HEIC source to an upright large JPEG and thumbnail. Confirm the bytes received from the picker because a phone can supply JPEG. |
| Phone access | Serve the client and API over trusted local HTTPS. Give storage an HTTPS address reachable from the phones and BlueStacks. Sign that exact host and port, preserve them through the proxy, and configure bucket CORS for the app origin. Keep local credentials and certificate private keys out of Git. | Open the board and upload directly from Safari. Check the browser preflight and signed request from the device, as well as the API response. |
| Google Photos | Use simulated upstream responses for repeatable export failures. Separately, run the real host authorization flow from a desktop browser with a registered localhost callback, a test album and a few sample images. | Verify partial failures, retry progress and the destination album. This account test can run before deploying the app. |

Garage gives the phones a reachable S3 endpoint over the LAN. Cloudflare's experimental local S3 endpoint restricts request hosts and browser origins to loopback. A real R2 smoke test will check production signing, bucket privacy, CORS and multipart behavior. [Garage quick start](https://github.com/deuxfleurs-org/garage/blob/main-v2/doc/book/quick-start/_index.md) · [R2 local development](https://developers.cloudflare.com/r2/local-development/) · [Mobile photo research](../research/mobile-uploads.md) · [Google Photos research](../research/google-photos.md)

## Verification before paid hosting

1. From a clean checkout, install from the lockfile, start local services, migrate the database and seed a reproducible party with known teams, boards and scores. Add the exact commands here after verifying them.
2. Run two phones and 18 scripted teams through the deployed-equivalent upload and acceptance path on the local network. Measure tap-to-next-challenge, transfer, durable acceptance and image-ready times separately. Verify reconnect after an interrupted upload, recovery after a database rollback or lost receipt, and worker retry without duplicate scoring.
3. Exercise guest and host access in both languages. Download and open the MP4 and ZIP independently of the running app. Encode a full host MP4 under the shared compute limit while another team opens its board and submits a late photo.
4. Carry the evidence into the hosted rehearsal. Test actual carrier interruptions and latency, the R2 configuration, the starting Render Postgres plan and API responsiveness during encoding. Use BlueStacks results for emulated Android behavior. Physical Android camera and cellular performance remain unverified. [Rehearsal criteria](https://github.com/JonDManningDev/birthday-photo-bingo/issues/13#issuecomment-7597611455)
