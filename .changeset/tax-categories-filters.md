---
'@accounter/client': patch
---

Add filters to the Tax Categories screen (#5099): free-text search over name, sort code and
effective IRS code; multi-selects for sort code and IRS code with "No sort code" / "No IRS code";
tri-state filters for tax-excluded and used-by-businesses. Filters combine with AND, are stored in
the URL query string (malformed values ignored), reset pagination to page 1, and drive a no-results
state and a "Clear filters" action. Shared filter building blocks (multi-select field, tri-state
field, clear-filter helper, "none" option constant) moved to `components/common/filters` and reused
by the businesses filters.
