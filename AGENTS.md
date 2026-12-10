## Agent skills

### Issue tracker

Use GitHub Issues for specs, tickets, and Wayfinder maps. See `docs/agents/issue-tracker.md`.

### Triage labels

Use the five project triage labels defined in `docs/agents/triage-labels.md`.

### Domain docs

Read the root glossary and relevant architecture decisions as described in `docs/agents/domain.md`.

## API design and testing

Structure API methods and functions for clarity and maintainability in production. Keep a method’s transaction in its body when that makes the operation easiest to follow. Extract or export a helper only when it serves a production purpose. Exercise transaction failures through the normal API or service entry point, using the test environment to arrange the failure.

## Implementation and review

Read the [coding standards](CODING_STANDARDS.md) for workspace ownership and verification. For browser state, navigation, styling or bilingual UI, read [Frontend and design](docs/architecture/frontend-and-design.md). For API contracts, authorization, queries, migrations, uploads or jobs, read [API and persistence](docs/architecture/api-and-persistence.md).
