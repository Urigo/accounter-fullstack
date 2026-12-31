---
'@accounter/server': patch
'@accounter/client': patch
---

Uniform format export: when the files cannot be produced, the message now lists everything there is
to fix, each with the account, charge or setting it is about, instead of "Unexpected error". This
covers an account with no sort code, a sort code with no name, a customer or supplier tax number
that is not a number, a missing retained earnings account, an account of another business, and a
business with no tax number or name.

A tax number stored with dashes is now accepted. A foreign customer's or supplier's number that is
not digits is left empty in the files, with a warning. A number longer than nine digits is still
cut to nine, now with a warning. A period with no ledger records gives a warning too.
The business's own tax number has to be nine digits: until now a longer one, or one with letters,
was written into the files cut or as it is.
