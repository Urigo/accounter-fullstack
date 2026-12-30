---
'@accounter/client': patch
'@accounter/server': patch
---

Financial statements: a row linked to a template heading that has no accounts under it is now
pointed out. The `links` check lists it as information, and the picker shows how many accounts each
heading has under it and the name the dynamic report shows it by, so an empty heading can be told
from a full one of the same name.
