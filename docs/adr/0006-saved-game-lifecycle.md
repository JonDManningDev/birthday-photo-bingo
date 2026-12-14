# Separate a saved game's phase from hosting

A host may prepare several parties, move to a venue or reopen a finished game for photos. Only one saved game can be available to guests at a time. Starting or stopping [hosting](0004-local-party-hosting.md) leaves the game phase unchanged.

## Creating and managing a game

- In **My Games**, collect the game name, host team name, a four-digit host PIN entered twice and the participation choice. Default to **Host and play** and offer **Host only**. The host can change participation until Start.
- Reserve the host team when creating the game. Begin with no guest teams. On a phone, join the existing host team with the game's host PIN. Remove **Sign in as host** from the lobby. The [last member deletion rule](0003-lobby-and-host-access.md) before Start applies only to guest teams.
- **Save** returns to **My Games** without starting shared services. **Save & host** starts the services, checks readiness and opens the lobby.
- Creation unlocks desktop host controls independently of phone membership. Require the game's host PIN to reopen controls or view private photos. **Lock controls** leaves hosting and phone sessions running.
- Lock desktop controls after 15 minutes of inactivity by default. Let the host change or disable the inactivity timeout. Always lock controls when Windows locks. While the app's controls are locked, allow the invitation QR and public leaderboard to remain on display. Keep uploads and scoring running and retain the existing mobile session rules.
- With hosting stopped, the host can still manage the game locally after entering its PIN. Include teams, standings, photos and the game log, plus albums and keepsakes when available. Local management needs no guest listener, internet or certificate.
- Keep the bilingual pixel styling and typography on both devices. Use a persistent sidebar, wide tables, multiple columns and larger previews in the [control center](0005-desktop-architecture.md). Retain mobile navigation and in-game host controls on phones.

## Stopping, switching and resuming

| Saved phase | When hosting resumes |
| --- | --- |
| Waiting | Teams can gather in the lobby before Start. |
| In progress | Continue with the existing boards, submissions and scores. |
| Ended | Teams can return and submit more photos without scoring. |

Before switching a hosted game, explain that guests will disconnect, identify pending submissions and require confirmation. Let active transfers finish, stop hosting the previous game with its progress intact, then open the selected game. Only serve the current game to guests, including through direct links and requests carrying game identifiers.

Reconnect a phone to the same game when its session is valid. If the game has changed, explain the change and offer **Go to lobby**. Never join the new game automatically or transfer a pending photo from another game.

After an interruption, show the game name and counts of teams, photos and pending submissions. Offer **Resume hosting** and **Return to My Games**. Require explicit confirmation before reopening network access. Reconcile stored files, partial transfers, pending jobs and scoring records before normal play resumes.

## Protecting gallery photos and keepsakes

Deleting a game or removing application data during uninstallation preserves gallery photos and keepsakes by default. Follow the [local data and media retention decision](0007-local-data-and-media.md) for archiving, moving or explicitly deleting these collections.
