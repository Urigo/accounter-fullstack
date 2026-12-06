---
'@accounter/client': patch
---

All Charges: the filters and the expand-all toggle move from the footer to a toolbar above the
list, with a chip per applied filter. Selected charges get a bar with merge, regenerate ledger and
change tags. In the charges table, the records cell becomes small counters that name themselves
on hover, a missing counterparty becomes a "Set counterparty" button, and the VAT is a line under
the amount instead of a column of its own.

Files dropped anywhere on a charge row (or its open details) upload to that charge, not only on
the records cell, and the row is outlined while files are dragged over it. The filter chips load
only the lists the applied filter refers to, and the batch tags dialog loads the tags once it is
opened, so All Charges sends one GraphQL request fewer on load than before.

Charges show sooner. React holds a component that suspended until 300 ms after the last fallback it
showed, so the rows and every screen behind a lazily loaded route waited for that. All Charges now
reads its query and the rows' deferred parts from the store without suspending, and routes load
their screens the same way. The rows render as a transition, in slices, so the page stays
responsive while they do. A charge's details, opened alone or with expand all, show as soon as
they arrive too, opening or selecting a row renders only that row, and a page opened at All Charges downloads the screen's code alongside the app's
own instead of after it. The missing-info filter gets a Select all.

Charge rows are about half as tall (107 → 57 px with typical data): tags are single-line pills
with their parent path on hover, the row's actions sit side by side, the checkbox sits beside the
accountant status, the type icon is smaller and the date range is one short line. The list sits on
white, unticked checkboxes have a darker border, and selected rows are tinted blue.
