# Lobby acceptance for #56 and #67

On 12 December 2026 an agent ran the combined game from the root of an isolated Windows worktree based on `f068c4c`. Node 22.22.2 and npm 12.2.1 used the locked dependencies. Each local run created disposable PostgreSQL and Garage volumes. The phone gateway served the production client over loopback HTTPS with the API and Linux worker.

## Verification

| Command | Result |
| --- | --- |
| `npm.cmd run verify` | Type checks, lint, two Compose checks, 92 client tests, one Fastify check and both builds passed. |
| `npm.cmd run verify:local` | 96 passes across ten suites, zero skipped. Covered clean migrations, populated upgrade, `local:types:check`, interrupted seed recovery, restart and reset. Included both `test:local:phone` checks for certificate trust, API health, app-origin CORS, signed PUT, byte equality and unsigned denial. |
| `npm.cmd run test:local:invitation` | All 18 codes decoded with jsQR. The visible address, clipboard, viewport screenshot, high-resolution PNG and rasterized PDF matched the intended root before Start, during play and after End for both configurations. |
| `npm.cmd run test:local:lobby` | Chrome completed the English Host and play game and the Spanish Host only game through late submissions. Each ran with two independent hosts, a guest, a teammate, a visitor and a tab sharing the guest cookie. |

Chrome 158.0.8127.109 ran headless. The lobby used 320 × 480 touch emulation with 125% root font size and a 1024 × 768 desktop context in both languages. The invitation used 1024 × 900 English and 320 × 480 Spanish with touch and 125% text. The role-based reset test first failed in both languages because Chrome gave the Save PIN button an empty accessible name. The button now explicitly uses its translated label, including while saving. The full local suite ran before that client-only fix. The build, unit, phone, lobby and invitation checks ran again with the fix.

## Review follow-up on 12 December 2026

The follow-up ran from an isolated Windows worktree based on `fb0bc30` using the same Node, npm, Chrome and viewport settings. The agent reproduced a second lobby tab that missed a join, an incorrect expiry warning when the leave reply was lost, a host dashboard that stayed open after another tab signed out and a missing pending announcement on the host form.

- `npm.cmd run verify` passed with 94 client tests, two Compose checks, one Fastify check, type checks, lint and both builds.
- `npm.cmd run verify:local` passed all 96 checks without skips. Before Start and again during play the test closed Fastify and its database pool, ran `local:down` and `local:setup`, then opened a fresh pool and Fastify instance. The original cookie restored the same game and membership. The selected pool and guest PIN survived the first restart. The board, spaces, opening score, challenges and categories survived the second. The End check repeated party setup. The separate processing suite exercised worker recovery.
- `npm.cmd run test:local:invitation` passed the same 18 QR decodes, clipboard and print checks.
- `npm.cmd run test:local:lobby` passed both languages. The five-second polls arrived at 4,999 ms and 5,000 ms. Chrome measured the positions and sizes of the host sign-in, sign-out, create, join, removal and departure buttons during delayed requests and checked the translated pending status. Invalid inputs and interrupted requests exercised error and retry paths.
- A tab already in a join confirmation restored the membership created in its sibling. After End, Playwright forwarded a leave request, confirmed a successful response and dropped it before delivery to the page. Both tabs cleared their private views and returned to the roster without an expiry warning. Chrome froze a tab with a selected JPEG through a leave and different-team join. On resuming, that tab opened the new board without the prior draft or upload URL. Signing out of host controls cleared another tab’s dashboard, preserved the team and left the independent host signed in.

## Story review

| Stories | Evidence and observed result |
| --- | --- |
| 1–3 | Database tests converged on one waiting game with no teams, boards or scoring events. The library held 17 bilingual challenges and the game selected 16. Repeated setup preserved edited selections, current membership and issued boards through End. Restart retained stored files. Upgrades preserved existing identities, photo links, scoring history and Start attribution. |
| 4–5 | The invitation test served a configured example HTTPS address and a gateway override. Both one-page layouts, Letter and A4, had a clear white border around the QR, legible URL, English and Spanish instructions and generous margins. Visual review found no clipping, app navigation or private content. Each configuration produced identical print rasters across phases. Chrome opened the decoded gateway address in both new and returning contexts. |
| 6–8 | A real historical fixture cookie opened the current lobby without a warning (#55). An established session restored the team in a second tab. Revocation and expired membership produced the localized rejoin warning. The runs exercised translated instructions, errors and confirmations. |
| 9–11 | A conditional GET returned 304 after 4,995 ms in English and 4,999 ms in Spanish. No further poll occurred during the hidden interval. Foregrounding triggered an immediate recheck. Typed input and focus survived a changed roster. Claim, deletion and stale team messages appeared without manual refresh. |
| 12–14 | Chrome checked malformed digits, mismatch and a case-insensitive name conflict, then automatic membership and footer guidance. Registered routes checked name limits, leading zeros, shared digits, encrypted storage and rollback on membership failure. |
| 15–17 | A tap opened a named confirmation before PIN entry. Cancellation returned to the roster. A rejected old PIN and a successful retry preserved the creator's session. Separate clients shared all 16 spaces, a completed line, two points and a processed photo. |
| 18–21 | The footer opened team information. Client interaction tests checked delayed reveal cancellation and the absence of a host reveal control. Keyboard activation, concealed digits, explicit reveal, manual hiding, hiding on background and closing with focus restoration worked. An authenticated reset updated the member's next reveal. Route tests denied unrelated requests and serialized reset with a waiting join. |
| 22–27 | Chrome corrected a mistyped host PIN, saw a competing claim close, joined the host team on another device and retained that device's controls through first-device sign-out. Both sign-out and expiry allowed PIN re-entry. Route tests exercised simultaneous claims, throttling and PIN rotation on restart with membership and guest reveal intact. |
| 28–29 | During the delayed PUT, leaving was disabled with an explanation. Close returned focus to the tile and Go back preserved the selected JPEG. Retry after interruption succeeded. After departure and switching teams the draft and prior board were absent. The switched device could not request the other team's large preview. |
| 30–33 | Chrome confirmed host deletion with the reopening warning, a simple device departure and a changed decision requiring a fresh last-member confirmation. The shared tab returned to the lobby. Host removal revoked the abandoned team's access and invalidated an open join form. Route tests covered offline devices and Start races. |
| 34–37 | After both members left during play, the team, points and photos survived. The default competing choice and Host only both saved. The review button held its position during delayed changes, a failed save and retries. English added a team after review. Spanish started with zero competitors and showed empty standings before a walk-in. |
| 38–40 | Route tests verified rollback on the second board, safe Start retry, tied openings, remaining walk-in bonuses and no duplicate events. Chrome verified matching boards on a later join. The fourth accepted image earned one line and one bonus point in each game. |
| 41–42 | End closed a pending creation. The returning team added a fifth image without points and retained its one bingo, one bonus and two points. The host log showed Start and End, the appropriate opening or walk-in evaluation, four scoring submissions and a late photo. Team and event filters, expanded details and the late preview worked. |

## Scope of the evidence

The images were synthetic JPEGs selected through the browser file input. Upload, processing, authenticated preview reads and scoring used real local services. Playwright held and aborted selected network requests, dispatched visibility changes and emulated touch. Fixture timestamps forced expiry without waiting for the full session lifetime. Chrome ignored the local certificate in browser scenarios. The separate loopback trust probe validated it.

The Print control invoked an instrumented print function. Chrome produced PDFs using print styles and Poppler rasterized them at 150 dpi. The example hosted address was checked as a destination string. Only the local gateway was opened as a decoded destination. Desktop WebKit was unavailable. No device, camera, cellular network, physical printer or hosted deployment was used.
