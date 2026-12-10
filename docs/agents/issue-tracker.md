# Issue tracker

Track specs and issues in `JonDManningDev/birthday-photo-bingo` using `gh`.
Before creating an issue, verify the target with `gh repo view --json nameWithOwner`.
Use `--body-file` for multiline issue bodies and comments.

PRs as a request surface: no.

## Wayfinding operations

- Create the map as a GitHub issue labeled `wayfinder:map`.
- Create decision tickets as native sub-issues. Give each its Wayfinder type
  label: `wayfinder:research`, `wayfinder:prototype`, `wayfinder:grilling`,
  or `wayfinder:task`. Reserve triage labels for ordinary issues.
- Record blockers with native GitHub issue dependencies.
- Take the first open, unassigned child in map order whose blockers are all
  closed. Assign it to the developer driving the session before starting work.
- To resolve a ticket, post the answer as a comment, close the ticket, and add
  a link by title with a one-line summary to the map’s Decisions so far section.
