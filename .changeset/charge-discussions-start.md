---
'@accounter/server': minor
---

Start a discussion and read it. `startDiscussion` (open to assistants) starts a note or an issue on
one charge, document or transaction, with its first message; `Charge.discussions` lists the
discussions on the charge itself and on every document and transaction it holds now, so a
discussion follows its item when the item moves. The discussion takes its item's business, and a
member of several businesses is refused on an item of a business the request does not write to. The
author's name is stored with each message ("Unknown member" when none is known), and a message
written through an assistant is marked `byAssistant`; its text is withheld from requests that come
through an assistant (`contentState: WITHHELD`), and shown to people.
