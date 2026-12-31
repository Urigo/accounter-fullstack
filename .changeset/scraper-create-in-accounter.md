---
'@accounter/scraper-app': minor
---

When an upload is refused because an account or card isn't set up in Accounter, the task row
lists the refused accounts. One that Accounter doesn't have gets a "Create in Accounter" link that
opens Accounter's "New Account" form already filled in with what the scrape knows: type, number,
bank, branch, currencies and a name. The user reviews and submits the form, signed in as
themselves; the scraper's API key gets no new permission. One that Accounter has without bank
details, or under another bank or branch, gets an "Open in Accounter" link and says what to
correct instead. A "Run this source again" button then re-runs just that source. The links need
the new "Accounter web app address" setting.
