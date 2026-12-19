---
'@accounter/server': patch
---

`getSecurityCapitalGain` now prices the gain in the default local currency of the execution's
owner (`ScopeProvider.getBusinessPreference(execution.owner_id, 'defaultLocalCurrency')`, falling
back to the request's verified admin context only when the owner preference is missing), instead
of always using the request's own local currency. This keeps the FIFO history, proceeds, rates,
returned `localCurrency` and s.88 CPI split consistent for multi-business reads where the
execution owner uses a different currency than the signed-in request business.
