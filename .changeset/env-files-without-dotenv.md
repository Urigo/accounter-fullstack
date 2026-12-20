---
'@accounter/server': patch
'@accounter/client': patch
'@accounter/israeli-vat-scraper': minor
---

Load `.env` files with Node's own parser (`util.parseEnv`) instead of the `dotenv` package.

- **server, client build, migrations, MCP server, email gateway, seeds and test harness:** a small
  shared loader (`packages/migrations/src/env-files.ts`, copied into the packages that cannot import
  it) keeps dotenv's rules: files are read in order, a missing file is skipped, a variable that is
  already set is never overridden, and the earlier file wins. It returns what the files define, which
  the database guards read to refuse a per-command opt-in written into `.env`. It also ignores the
  `;` comment lines of the repo's templates, which Node's parser alone would turn into variables.
- **No more load diagnostics:** the server's dotenv debug output and the gateway's `DOTENV_DEBUG` are
  gone; loading prints nothing.
- **israeli-vat-scraper:** importing the package no longer reads `.env` and `../../.env` from the
  working directory into `process.env`. Load your environment before calling `vatScraper`, or pass
  the credentials.
