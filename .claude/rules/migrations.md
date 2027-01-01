---
paths:
  - 'packages/migrations/**'
---

# Migration Conventions

- Migration files go in `packages/migrations/src/`.
- SQL migrations must be idempotent where possible.
- Always include both up and down migrations.
- Never modify an existing migration that has been deployed.
- Test migrations locally with `yarn local:setup` before committing.
- Production applies them while the version before still serves users, so a migration must not break
  that version: stop using a column in one release and drop it in a later one, and give a new column
  a default or allow `NULL`. One with `noTransaction` must be safe to run again after it stopped
  halfway. See `docs/operations/releases.md`.
- A new table with an `owner_id` is in the backup that a business downloads. Decide about any other,
  and about one that holds a secret: see `docs/operations/business-backup.md`.
