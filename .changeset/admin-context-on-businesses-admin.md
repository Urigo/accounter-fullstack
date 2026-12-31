---
'@accounter/server': patch
---

A business's admin context (its authorities, tax categories, financial-account businesses,
locality, ledger lock and securities context) is stored on its `businesses_admin` row instead of a
separate `user_context` row. A migration adds the columns, with their defaults and foreign keys,
copies every context over, and points `charges_missing_info` and the Payoneer insert trigger at the
new columns. The settings a context requires are all set or all empty (a CHECK constraint), since an
admin business may have no context yet. The deprecated `foreign_securities_business_id` and
`foreign_securities_fees_category_id` columns, superseded by the securities context, are not
carried over (#4676). `user_context` stays in place, no longer read or written, until it is dropped.
The GraphQL API is unchanged.
