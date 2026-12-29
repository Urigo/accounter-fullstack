---
'@accounter/server': patch
'@accounter/client': patch
---

Form 6111 shows the company's registered name (השם הרשום) from the same source as the financial
statements and form 1214: the registered name of the year's form 1214 profile, else the business's
Hebrew name, else its name. It showed the name of the books, usually in English. When no Hebrew name
is stored the name stays as it was and the report warns where to set one. `Shaam6111Report` has a
new `companyName` field. The 6111 file is unchanged: it carries no company name.
