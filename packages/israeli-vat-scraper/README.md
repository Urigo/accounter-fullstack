# israeli-vat-scraper

# Pre execution:

- Pass the credentials to the scraper function, or set them as environment variables: copy
  [`.env.template`](./.env.template) to `.env` and fill in `VAT_NUM`, `USER_CODE` and `USER_PASS`.
- Install Playwright's Chromium in the environment that runs the scraper:
  `playwright install chromium` (on Linux and in Docker: `playwright install --with-deps chromium`).

# Development:

- make schema fields as strict as possible
- expand configurations (limit years, validate with schema, etc)
- add scalars to data attributes
