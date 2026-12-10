# Give each game its own challenge pool

The host maintains a reusable bilingual challenge library and can tailor the wording, artwork and slideshow chapters for a particular game. Each selected challenge keeps a reference to its library original and has a game-specific copy of its wording, artwork, guest-dependent flag, effective required flag and category assignments. Copy the relevant category names, host and team introductions, and chapter order into the game as well. Board spaces reference the game-specific challenge. Editing it updates issued boards in that game while preserving the library original.

## Selection and board generation

1. During setup the host chooses a **challenge pool size**, default 16, with a minimum of 16 for the 4 × 4 board. Load active library challenges marked required by default. Let the host keep each required, move it to optional, or exclude it from this game. At most 16 may remain required, regardless of pool size.
2. Show the selected count against the target. The host can choose optional challenges individually, revise earlier choices, or use **Fill randomly**. Count all selected challenges toward the target. Draw distinct active, eligible, unselected optional challenges until the target is reached or the draw runs out. Preserve existing selections and game-specific exclusions. Show the actual count and shortfall if the target cannot be reached.
3. **Finalize Selections** opens the guest-dependent review with individual swaps. **Continue** opens the whole-list review. **Make Changes** returns to selection, and **Start Game** confirms the pool and issues boards. Display Required and Guest-dependent badges wherever applicable. All screens after the initial required-challenge review offer **Start Over** with confirmation before discarding edits.
4. Before the guest-dependent review, setup needs at least 16 distinct selected challenges. A larger requested target can remain partially filled. If the guest-dependent review subsequently leaves too few usable challenges, apply the agreed substitution and Free-space rules. A shortfall against the pool target alone creates no Free spaces.

With a target of 24 and six required selections, random fill can add up to 18 optional selections. Each team's 16-space board gets the six required challenges and ten distinct optional draws. If only 14 eligible optional challenges exist, the host sees **20 of 24 selected** and can proceed with 20.

Board issuance takes the team as its input. Use the team's stored `game_id` to read the confirmed pool from `game_challenges`. Draw from those rows, shuffle in any explicit Free spaces, and save the board and its 16 spaces atomically. The local seed uses the same game-scoped source with a reproducible draw. To verify the boundary, configure two games using the same library challenges, issue a board normally, and check that every occupied space references its own game's copy.

## Approved names for the first application schema

| Table | Columns |
| --- | --- |
| `challenges` | `id`, `title_en`, `title_es`, `description_en`, `description_es`, `artwork_key`, `is_active`, `default_required`, `is_guest_dependent` |
| `categories` | `id`, `name_en`, `name_es`, `default_chapter_order`, `host_intro_en`, `host_intro_es`, `team_intro_en`, `team_intro_es` |
| `challenge_categories` | `challenge_id`, `category_id` |
| `games` | `id`, `name`, `challenge_pool_target_size`, `started_at`, `ended_at` |
| `teams` | `id`, `game_id`, `display_name`, `is_host_team` |
| `game_challenges` | `id`, `game_id`, `challenge_id`, `title_en`, `title_es`, `description_en`, `description_es`, `artwork_key`, `is_required`, `is_guest_dependent` |
| `game_categories` | `id`, `game_id`, `category_id`, `name_en`, `name_es`, `chapter_order`, `host_intro_en`, `host_intro_es`, `team_intro_en`, `team_intro_es` |
| `game_challenge_categories` | `game_challenge_id`, `game_category_id` |
| `game_challenge_exclusions` | `game_id`, `challenge_id` |
| `boards` | `id`, `team_id`, `generated_at` |
| `board_spaces` | `id`, `board_id`, `position`, `game_challenge_id` |

Store the requested pool size and derive the actual count from the game's selections. Preserve explicit exclusions so a later random draw or suggested swap respects the host's choices. Review any additions or renames with the host before pushing the migrations. [Board generation decision](https://github.com/JonDManningDev/birthday-photo-bingo/issues/4)
