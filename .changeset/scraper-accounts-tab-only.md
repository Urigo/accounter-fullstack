---
'@accounter/scraper-app': minor
---

The Accounts tab is now the one place to choose which accounts and cards a source scrapes. The
"Accepted / ignored account, branch and card numbers" lists on the Poalim, Isracard, Amex, Cal and
Max source forms are gone. When a vault opens, their entries move into the Accounts tab (listed
cards become accepted or ignored records, and an account already accepted or ignored there keeps
its status), and the vault shows an unsaved change until you save it. Poalim's lists only update
accounts the Accounts tab already has. An account that an "accepted" list used to skip silently now
comes up as pending, so the first run pauses on it until you accept or ignore it. Saving an
Isracard or Amex source no longer drops its card number mapping.
