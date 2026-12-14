# Keep the host team for the game and grant host controls per device

For the packaged app, [local party hosting](0004-local-party-hosting.md) replaces the hosted link and [the saved game lifecycle](0006-saved-game-lifecycle.md) replaces initial setup, host team creation and deletion, and environment-based host PIN setup. The rules below describe the existing web app during migration.

The party needs one printed QR code and a way for the host to return from another phone. Use a stable app URL for the one current game. Keep teams, boards and sessions scoped to their game so a future version can support multiple games. The QR code contains only the entry URL.

## Preparing the current game

Initial setup creates one waiting game with no teams. Until the challenge editor is available, use the existing 17 bilingual library challenges and select the same 16 for the game. Keep the existing challenge readiness checks for Start.

Repeating setup or restarting the app resumes that game with its phase, configuration, roster, boards and submissions intact. An ended game stays available at the same URL for returning guests. There is no game selector or in-app reset in this version.

## Sharing the game

Use the configured `APP_URL` for the hosted party link. The local phone gateway supplies its own HTTPS app address for rehearsal. Generate the party printout with the hosted address so guests can scan it over cellular.

Provide **Share game** in host controls before Start, during play and after End. Display a QR code large enough to scan from another phone and the plain app URL. Offer **Copy link**, **Download QR code** as a high-resolution PNG and **Print** with a bilingual layout. Omit credentials and game identifiers from the shared URL.

## Team formation

Start the party lobby with no preconfigured teams. Display existing teams as selectable rows. Tapping a row asks **Join {team name}?** before requesting the PIN. The lobby's only standalone actions are **Create a team** and, while the host team is absent, **Sign in as host**.

Refresh the visible lobby every five seconds with conditional requests. Pause while hidden and refresh on return. Reflect team creation, deletion and host availability without clearing open forms. Resolve conflicting names and simultaneous host claims on the server.

Team names are 2–30 characters and unique within the game regardless of case. Guest team creators enter a four-digit PIN twice. Different teams may choose the same digits. Creating a team joins its creator automatically.

| Action | Before Start | Playing | After End |
| --- | --- | --- | --- |
| Create a guest team | Yes | Yes, with an immediate [walk-in start](0002-scoring-history.md) | No |
| Join or leave an existing team | Yes | Yes | Yes |
| Submit a photo | No | Yes | Yes, without scoring |

## Starting play

At Start, use the current roster without asking for another review if it changed. A competing team created before Start receives its opening evaluation with all the others. A team created during play receives exactly one walk-in evaluation. Order roster changes and Start together so a team can never miss its board or receive both evaluations.

In **Host only** mode the host can start before any guests arrive. Record Start even with zero competitors. Issue no boards or opening scores in that case. The first competing team to arrive receives a walk-in start with every milestone still available.

## Team information and sessions

Restore a valid team session when someone reopens the party link. Team membership lasts 30 days. Host access lasts up to eight hours and ends if the underlying team session ends. A host whose administrative access expires can enter the host PIN again without leaving the team.

Make the team name in the footer a visibly interactive control on the waiting screen, board, host-only status and post-game views. It opens **Team / Equipo** with the team name, guest PIN controls where applicable, **Leave team** and **Close**. This keeps the existing footer compact.

## Guest PIN sharing and recovery

An authenticated guest team member can show or hide their own team's PIN. Start concealed and hide it again when the view closes or the app enters the background. The creation success message tells the creator to tap their team name in the footer and choose **Show PIN**. A one-way verifier alone cannot support retrieval by a returning member.

Encrypt each guest team PIN with a separate server-managed key. Keep that key independent of the host PIN and stable across restarts and host PIN changes. Return the PIN only on an explicit request from a signed-in member of that guest team. Keep it out of routine responses, caches and logs.

The host can reset a guest team's forgotten PIN without seeing the previous PIN. Keep the team's board, photos, scores and existing sessions intact. Joining the team again requires the new PIN.

## Leaving a team

**Leave team** requires confirmation and returns the device to the lobby. Block leaving during an active photo transfer. Count unexpired, unrevoked team sessions, including those on offline phones. Closing a tab, losing connectivity or allowing a session to expire never triggers deletion.

Before Start, warn the last member that leaving will delete the named team and require explicit confirmation. This includes the host team. In that case also explain that **Sign in as host** will become available again. Preserve the game's configuration and challenge selections. Recheck membership and game phase when processing the request. If the consequences differ from those confirmed, ask again before making any change.

The host can also delete an abandoned guest team before Start with confirmation, revoking its remaining sessions. From Start onward, disable all team deletion and preserve each team's board, photos and score even if everyone leaves.

## Host access

**Sign in as host** takes a team name and the configured host PIN. Create the host team and grant host access to that device together, then open host controls. A concurrent sign-in cannot create a second host team. Hide the initial host sign-in option while the host team exists.

Joining the existing host team with the configured host PIN grants that device both team membership and immediate host access. Everyone given this PIN can administer the game. The host team has no second membership PIN. Never offer **Show PIN** or **Reset team PIN** for the host team.

Signing out of host controls ends only that device's host access and leaves team membership intact. Reopening controls then requires the host PIN again. Losing the device does not reopen the host role to other teams. The host still chooses **Host and play** or **Host only** before Start.

## Credentials

For this party, the host chooses one four-digit `HOST_PIN` in the server environment file. Treat it as a string so leading zeros survive. Check it on the server, throttle failed attempts and keep it out of client configuration, logs and the QR code. Changing the PIN and restarting the server invalidates existing host access while preserving team sessions.

This replaces the preassigned host team, per-game password, recovery code and in-app credential changes. It trades the stronger password for simpler setup and recovery at a short-lived event. Guest team PINs remain separate from the host credential.
