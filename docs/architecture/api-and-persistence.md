# API and persistence conventions

## Fastify and service ownership

| Owner | Responsibility |
| --- | --- |
| Application startup | Validate configuration, create the database pool and storage client, compose feature plugins and worker operations, and release acquired resources on shutdown or startup failure. Pass each feature its required dependencies explicitly. |
| Feature routes and HTTP schemas | Declare method, path, request validation and response serialization. Extract verified session context, invoke a named service operation and map its result to HTTP. Keep SQL and transaction coordination in the service. |
| Feature service | Own the use case, typed inputs and results, audience-specific queries, transaction ordering, game-log events and durable work. Keep service contracts independent of Fastify. Extract policy checks when they express a distinct access rule. |
| Worker | Claim committed jobs, read the recorded photo version or export lineup, process files and persist outcomes. Use job and version identifiers to make a retry safe after a restart. |

Group each feature's route registrations in `routes.ts`, transport definitions in `json-schema.ts`, and operations in `service.ts`. Use `types.ts` for feature contracts and `policies.ts` when a feature has distinct authorization checks and fact queries. Create files as those responsibilities arise.

Use resource-specific operations. Validate allowed path, query and body fields and reject unexpected write fields. Define explicit response projections. A team board, the party leaderboard and the host log have different audiences. Derive authority from the verified device session and current server facts. A team ID supplied by the client selects a target and confers no access. Check host authority for each host operation and authorize private photo reads, uploads and exports before issuing scoped, time-limited access.

Use stable machine-readable errors and a request identifier so the client can translate messages and the host can trace a failure. Distinguish an expired session, a prohibited operation and a conflicting edit. Avoid revealing another team's private submissions through an error or cached response. Keep PINs, host credentials, signed object URLs and photo contents out of diagnostics. Authorize conditional requests before evaluating a viewer-scoped ETag.

## PostgreSQL and Kysely

- Version schema changes in ordered migrations. Use plural snake_case table names, snake_case columns and database-managed timestamps for event instants. Record the initiating team or host for game-log events, including work completed asynchronously. Derive attribution and time from trusted server context.
- Use database constraints for facts that must hold across every writer. For example, a space belongs to one board and any current photo reference must identify a version accepted for that space. Use foreign keys and uniqueness where they enforce those relationships. Index the keys used by real joins, filters and ordering. Preserve accepted versions and correction history through the keepsake handoff.
- Generate server-side Kysely types from the migrated schema and verify them with schema changes. Prefer typed builders and explicit field projections. Inspect the available builder before writing a manual result type. Use parameterized SQL when it expresses a required lock or query more clearly. Preserve nullability, ordering, audience scope and lock semantics when changing queries.
- Check mutable permissions, phase and expected version at the point of mutation. When considering an additional predicate, identify the independent guarantee it provides for the same row under concurrency. Keep transactions short and establish consistent lock order for acceptance, End and host corrections.

## Database and object storage

Postgres owns attempts, accepted version links, scoring and jobs. R2 owns file bytes. Give each pending attempt a stable ID and a private upload location. An upload retry must preserve the bytes behind every accepted version. Read the declaration and bytes together from staging. Require a complete, metadata-free `image/jpeg` within 2 MiB and 2,048 pixels on each edge. Save that verified buffer unchanged under a new private gallery key before committing its version link, acceptance, eligible score and thumbnail job in a single database transaction. Run Sharp, FFmpeg and Google Photos calls outside that transaction.

For [gallery submissions](https://github.com/JonDManningDev/birthday-photo-bingo/issues/72), `source_object_key` and `large_object_key` refer to one immutable object. The worker only writes a version-specific thumbnail. Existing originals have a missing or distinct large key, even when the original is itself a JPEG. Preserve the original and generate both renditions for pending legacy versions. Only grant access to the authorized rendition keys. Never substitute an original for an unavailable gallery.

The [cleanup worker](https://github.com/JonDManningDev/birthday-photo-bingo/issues/75) retires inactive staging keys before deleting bytes. Each new private gallery path contains the staging key suffix and a fresh version UUID. Acceptance can install a candidate only while its staging key still belongs to the attempt. Check open attempts before checking all accepted version links during cleanup. An in-flight acceptance is then protected by either its open attempt or its committed version. Preserve the attempt row for the game log and recovery. See [cleanup timing and verification](../operations/local-development.md#temporary-photo-storage).

The [team board](https://github.com/JonDManningDev/birthday-photo-bingo/issues/73) reports `galleryAvailable` when the current version has a large key. A signed team read requires that same current version and board. Require `processingStatus: ready` only for thumbnail reads. The host log may grant ready thumbnails from this game’s history, including superseded versions. The log identifies thumbnail-only processing events so a host can distinguish them from legacy conversions.

On retry, look up the attempt first. Reuse complete bytes if acceptance rolled back. Return the existing receipt if the first acceptance committed. Keep the current photo while a replacement is pending. Regenerate failed display images from their accepted source and prevent an older job from replacing a newer version. For external exports, record item outcomes so a retry can continue from known progress. These conventions implement the [submission workflow](https://github.com/JonDManningDev/birthday-photo-bingo/issues/10#issuecomment-7564919282) and the [recovery decision for this party](https://github.com/JonDManningDev/birthday-photo-bingo/issues/14#issuecomment-7595934011).
