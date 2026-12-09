---
'@accounter/modern-poalim-scraper': patch
'@accounter/scraper-app': patch
---

Export the Leumi scraper's runtime values from the package root: `LeumiLoginError`,
`LeumiRequestError`, `mapLeumiCurrencyLabel` and `parseLeumiAmount`. Until now the root only
re-exported Leumi types, so a caller could not check `instanceof LeumiLoginError`, and the scraper
app kept its own copy of the amount parser. It now uses `parseLeumiAmount`.
