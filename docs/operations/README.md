# Operations Docs

- [Sign-in runbook](sign-in-runbook.md): someone cannot sign in, ending someone's access, emails
  that are not sent, changing secrets.
- [Moving off Auth0](moving-off-auth0.md): for a deployment that signs people in with Auth0, what to
  do before it updates.
- [Local copy of the production database](prod-db-local-copy.md): `yarn db:fetch-prod` copies
  production into a new, timestamped local database for testing.
- [Container images](container-images.md): building, running and checking the images of the API
  server and the MCP server.
- [The backup of a business](business-backup.md): what is in the file that an owner downloads, and
  what to decide when you add a table.
- [The files of documents](document-files.md): who can open an invoice or a receipt, and where the
  files are kept.

## Migration Conflict Guard

A PR check named Migration conflicts prevents silent DB function overrides across migrations.

It detects:

- Parallel PRs that touch the same function (for example create or replace function on the same
  object)
- Rebased PRs that still override functions already present on the base branch
- PRs that edit existing migration files instead of adding new ones

Local run:

- yarn migration:check-conflicts

Intentional override flow:

- Add a comment in the PR migration file:
  - migration-conflict-allow: accounter_schema.function_name because reason

Rollout mode:

- Set MIGRATION_CONFLICT_WARN_ONLY=1 to report conflicts without failing the check

## Securities withholding corrections

- [Corrections of the tax withheld on a dividend](securities-withholding-corrections.md): how a
  cancelled and re-paid dividend is gathered into one charge, and how to split an older charge where
  the correction was merged into the original dividend's.
