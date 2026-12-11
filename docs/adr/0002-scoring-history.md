# Preserve scoring events in game order

A single photo can complete multiple lines and claim several milestones. Record each eligible play once, including plays worth zero points, so retries can return the original result and future host corrections can replay the complete history in order. Derive team totals and leaderboard ranks from the awarded lines and bonuses.

## Approved scoring schema

| Table | Columns | Primary key |
| --- | --- | --- |
| `scoring_events` | `id` uuid, `game_id` uuid, `team_id` uuid, `sequence_number` integer, `event_type` text, `photo_version_id` uuid nullable, `occurred_at` timestamptz | `id` |
| `bingo_lines` | `scoring_event_id` uuid, `line_key` text | `scoring_event_id`, `line_key` |
| `milestone_bonuses` | `scoring_event_id` uuid, `bingo_count` smallint | `scoring_event_id`, `bingo_count` |

Require all columns except `photo_version_id`. Reference the game, team and accepted photo version by foreign key. Both award tables reference the scoring event. Each sequence number is unique within a game, and each referenced photo version appears in only one event.

| Event type | When to record it |
| --- | --- |
| `game_start` | Once per initial team at the shared Start instant. Evaluate all initial boards together so every team tied for a milestone receives the full bonus regardless of sequence number. |
| `walk_in_start` | Once when a team receives its first board during play. Award starting lines and any milestones still open at that point. |
| `submission` | Once for the first eligible photo accepted for a space. Only this type carries a photo version. Replacements preserve the original credit. |

Serialize scoring on the game row and assign the sequence number in the same transaction that records the play and its awards. Use database timestamps for `occurred_at`. Boards issued and photos first accepted after End earn no scoring events.

Use `row_1` through `row_4`, `column_1` through `column_4`, `diagonal_down` (1, 6, 11, 16) and `diagonal_up` (4, 7, 10, 13) as line keys. Each newly completed line earns one point. Each first-reached bingo count from 1 through 10 earns one bonus point. Group all awards for a play in one receipt so the submitting device can celebrate it once.

For existing rehearsal data, reconstruct initial board evaluations and replay eligible first submissions by original acceptance time with a deterministic tie-breaker for identical timestamps. Preserve the existing board assignments, sessions and photos. [Scoring decision](https://github.com/JonDManningDev/birthday-photo-bingo/issues/6)
