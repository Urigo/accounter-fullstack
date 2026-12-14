---
'@accounter/client': patch
---

The dynamic report now warns before unsaved changes are lost: moving to another page asks first, and
reloading or closing the tab gets the browser's prompt. The guard is a shared hook,
`useUnsavedChangesGuard`, that the 1214 report now uses too.
