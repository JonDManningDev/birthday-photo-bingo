# Birthday photo bingo coding standards

Use these conventions when implementing or reviewing the app. The [Wayfinder map](https://github.com/JonDManningDev/birthday-photo-bingo/issues/1) records product decisions and the [glossary](GLOSSARY.md) owns domain language. Follow [local party hosting](docs/adr/0004-local-party-hosting.md) and the [desktop architecture](docs/adr/0005-desktop-architecture.md) for the Windows migration. The [earlier stack decision](https://github.com/JonDManningDev/birthday-photo-bingo/issues/14#issuecomment-7595798775) and PostgreSQL, Graphile Worker and object storage guidance describe the existing implementation during the transition. The prototype illustrates the design. Where its behavior differs from a decision, implement the decision.

## Workspace and feature ownership

- Organize the React/Vite client and Node/Fastify server as sibling npm workspaces with one root lockfile. Keep runtime dependencies with the workspace that uses them. The API and Graphile Worker share a deployment. Their startup, shutdown and configuration belong on the server.
- Organize code by capability, such as team access, board play or keepsakes. Give each operation one owner. A keepsake job can read accepted submissions without taking ownership of submission acceptance. Add modules when they have work to do.
- Keep browser adapters and view models in the client. Keep runtime HTTP schemas, Kysely types, database access and storage credentials on the server. Only public configuration belongs in a browser bundle. Use separate local and hosted resources and distinguish migration credentials from runtime credentials.
- Use the project's terms consistently across issues, code and tests. Name a method for the operation it performs. Make production code readable through its normal entry point. Follow the [API design and testing rule](AGENTS.md#api-design-and-testing) when arranging a failure or considering a transaction helper.

## Validation

Use the operation's inputs and queries to limit which records it can act on. Rely on that guarantee downstream while it holds. For example, once board generation draws from the team's confirmed game pool, write the drawn spaces directly. Add a check when a supported caller can supply an invalid value or a concurrent change can invalidate an earlier decision. Hypothetical manual SQL or a future script bypassing the operation is insufficient reason to add a check.

## Verification and maintenance

Choose evidence that can demonstrate the behavior changed.

| Change | Verification |
| --- | --- |
| Browser interaction or presentation | Exercise the affected view through its controls, including relevant loading, error, retry and success states. For shared CSS or components, check actual consumers in both languages. |
| HTTP contract | Exercise the registered Fastify route, validation, session checks, status and serialized fields. Verify the client adapter handles the actual response, including errors. |
| Database rule or transaction | Use real PostgreSQL through the service or API. Exercise the permitted case and closest denial, rollback, stale versions or concurrent calls as applicable. For scoring, a lost acceptance reply followed by a retry must return the same result. |
| Migration | Replay from empty and upgrade representative populated data. Check preserved IDs, photo-version links, score history and generated query types where affected. |
| Cross-service or device behavior | Use real files and the relevant external boundary. A simulated upload can verify UI states. Cellular interruption, iPhone image decoding and restarting a worker require evidence from those environments. |

Run focused checks for the changed behavior, alongside the project's available type, lint and build checks. Keep mechanically enforceable conventions in configuration as tooling is introduced, including undefined-variable checks in JavaScript tests and scripts. When a contract or visual expectation changes, review the intended difference before updating a fixture. Record what was exercised and which checks still need the [party rehearsal](https://github.com/JonDManningDev/birthday-photo-bingo/issues/13).

Keep documentation current with the change. Describe a planned check as planned until it has run. Document setup and verification commands once they exist and work from the stated directory. During pre-party development, update current callers together when an interface changes. During the party and keepsake window, account for phones with an older page open, in-flight uploads and jobs referring to earlier photo versions.
