---
'@accounter/modern-poalim-scraper': patch
---

Bank Hapoalim's business login no longer hangs after the SMS code is typed. The code form now
submits itself once the code is complete, so clicking its button (disabled while it submits, then
gone) waited out its timeout even though the login had gone through. The scraper now waits for the
page to move on, watching from before the first digit is typed, and submits by hand only when it
has not: Enter in the code field after 5 seconds, then the form's button 5 seconds later. Both are
pressed only while the code field is still on the page, so a late retry can never land on the page
that follows.
