# Charge discussions: design

Status: **signed off on 2026-12-15** (draft 2, amended the same day:
[§14](#amendments-after-sign-off)). Implements [spec.md](./spec.md) (signed off on 2026-12-15).
Every acceptance criterion of the spec is mapped to this design in
[§11](#11-acceptance-criteria-map). [§12](#12-decisions-at-sign-off) records the decisions taken at
sign-off, and [§14](#14-review-log) records the independent review and what changed because of it.

Process: interview (done) → spec (done) → design (done) → plan (done) → **build**, starting with
step 0 of [plan.md](./plan.md).

## 1. Summary

- A **discussion is attached to the item it was written on**: a charge, a document or a transaction,
  never to "the charge of" a document. A charge shows its discussions by looking up, at read time,
  the items it holds now. Moving an item therefore needs no code at all, and merging needs one step.
- Two new tables, `discussions` and `discussion_messages`, with row-level security like every other
  tenant table. Each discussion points at exactly one item through a foreign key that includes the
  business, so the database refuses both a discussion on another business's item and the deletion of
  an item that still has discussions. The database, not a code review, is what makes "businesses
  stay apart" and "never lost without someone knowing" hold.
- A charge that has discussions of its own counts as **not empty**, so the automatic removal of
  empty charges leaves it alone, and deleting it on purpose needs the caller to state how many
  discussions go with it.
- A new server module, `discussions`, owns the API. Owners and accountants do everything; an AI
  assistant may only start discussions and reply.
- The screens reuse what exists: the charges list gets a counter in its "more info" cell and a "has
  open issues" filter, the expanded charge gets a Discussions section, the header gets an
  open-issues badge and a mentions popover, and a Discussions page holds the full lists and search.

## 2. What the design rests on

Facts from the current code that shaped the choices below. All were checked twice: by the reading
pass and by the independent review.

| Fact                                                                                                                                                                      | Where                                                                           |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `transactions.charge_id` is NOT NULL; `documents.charge_id` is nullable. Both reference `charges` with no ON DELETE clause, so deleting a charge with items fails         | `initial.ts:986`, `2024-07-15T16-22-59.documents-table-reorder.ts`              |
| Transactions are never deleted, and their ids survive re-scrapes (`ON CONFLICT` on the raw tables)                                                                        | scraper ingestion providers                                                     |
| `deleteCharge` refuses a charge that still holds anything (`isChargeEmpty`); a merge deletes the merged charges after re-pointing their items                             | `charges.resolver.ts`, `merge-charges.helper.ts`                                |
| Moving a document, transaction or misc expense (by hand, split, Deel sync) can empty a charge, which `deleteChargesIfEmpty` then deletes, swallowing any failure          | `delete-empty-charges.helper.ts`                                                |
| `deleteCharges` clears tags, ledger and other links, each committed on its own, and only then deletes the charge                                                          | `delete-charges.helper.ts:104-123`                                              |
| Every merge goes through `mergeChargesExecutor`: `mergeCharges`, `autoMatchCharges`, `runManualAutomations`                                                               | `merge-charges.helper.ts:27`                                                    |
| **Reads span every business in the request's scope; writes are pinned to one business.** A row a request can read may belong to a business it cannot write                | `2026-05-25T10-00-00.rls-multi-business-scope.ts`, `reprocess-ocr.helper.ts:83` |
| Foreign-key checks bypass row-level security                                                                                                                              | Postgres                                                                        |
| Members are `business_users` rows (user, business, role). Names came from Auth0 at the time; a removed member's row is deleted, and their name can no longer be looked up | `business-users.provider.ts`                                                    |
| Only owners may list members today (`listBusinessUsers`)                                                                                                                  | `auth.graphql.ts:15`                                                            |
| An AI assistant is known only by the `X-Agent-Client` header the MCP server sends. Mutations without `@agent` are refused to it                                           | `yoga-plugin-agent-api`, `agent-rules.ts:129`                                   |
| The All Charges list defaults to the last year, and a charge with no dates drops out of any date filter                                                                   | `charges-filters/constants.ts:133`, `charges.graphql.ts:376`                    |
| The charges filter's `fromDate`/`toDate` define "the charges that belong to a period" (earliest document date, else earliest transaction date)                            | `charges.graphql.ts:376`                                                        |
| Text search elsewhere is `ILIKE` backed by `pg_trgm` GIN indexes                                                                                                          | `2026-03-23T12-00-00.index-search-strings.ts`                                   |

## 3. Data

### 3.1 `discussions`

One row per discussion.

| Column               | Type        | Notes                                                                                                 |
| -------------------- | ----------- | ----------------------------------------------------------------------------------------------------- |
| `id`                 | uuid        | `DEFAULT uuidv7()`                                                                                    |
| `owner_id`           | uuid        | the business; always the item's business (§3.4)                                                       |
| `charge_id`          | uuid, null  | FK `(owner_id, charge_id)` → `charges (owner_id, id)`, **ON DELETE RESTRICT**                         |
| `document_id`        | uuid, null  | FK `(owner_id, document_id)` → `documents (owner_id, id)`, **ON DELETE RESTRICT**                     |
| `transaction_id`     | uuid, null  | FK `(owner_id, transaction_id)` → `transactions (owner_id, id)`, **ON DELETE RESTRICT**               |
| `kind`               | text        | `CHECK (kind IN ('note', 'issue'))`                                                                   |
| `resolved_at`        | timestamptz | null while open, and always null for a note (CHECK)                                                   |
| `resolved_by`        | uuid, null  | user id, no FK                                                                                        |
| `resolved_by_name`   | text, null  | the resolver's name when they resolved it, for a former member                                        |
| `started_by`         | uuid        | user id of the member who started it, no FK; decides who may change its kind (W5, W6)                 |
| `removed_item_label` | text, null  | set when a deleted document's discussions move up to its charge (L1), e.g. "Invoice 1042, 2026-03-01" |
| `created_at`         | timestamptz | `DEFAULT now()`                                                                                       |
| `updated_at`         | timestamptz | `update_general_updated_at()` trigger                                                                 |

Constraints and indexes:

- `CHECK (num_nonnulls(charge_id, document_id, transaction_id) = 1)`: exactly one item.
- The three composite foreign keys need a unique index on `(owner_id, id)` of `charges`, `documents`
  and `transactions` (`id` is already unique, so no row can violate it). They are built
  `CONCURRENTLY`, in a migration of their own that runs outside a transaction, so the three busiest
  tables are not locked against writes while they build. The financial entity names index set the
  precedent (`2026-08-31T11-00-00`), including cleaning up an index a failed build leaves invalid.
- For each item column, a partial index on it (`WHERE … IS NOT NULL`) and one on open issues only
  (`WHERE … IS NOT NULL AND kind = 'issue' AND resolved_at IS NULL`), for the counts and the filter.
- `UNIQUE (owner_id, id)`, so messages can reference their discussion within the same business.

### 3.2 `discussion_messages`

One row per message: the first one and every reply.

| Column          | Type        | Notes                                                                                                              |
| --------------- | ----------- | ------------------------------------------------------------------------------------------------------------------ |
| `id`            | uuid        | `DEFAULT uuidv7()`                                                                                                 |
| `owner_id`      | uuid        |                                                                                                                    |
| `discussion_id` | uuid        | FK `(owner_id, discussion_id)` → `discussions (owner_id, id)`, ON DELETE CASCADE                                   |
| `author_id`     | uuid        | user id, no FK: it outlives the membership                                                                         |
| `author_name`   | text        | the author's name when they wrote it ("Unknown member" when none is known), shown once they are no longer a member |
| `agent_client`  | text, null  | the `X-Agent-Client` value when an assistant wrote it on the author's behalf (A2)                                  |
| `content`       | text, null  | the text, in the format of §4; **null once removed**                                                               |
| `mentions`      | uuid[]      | user ids mentioned in `content`, extracted and checked by the server; emptied on removal; GIN index                |
| `created_at`    | timestamptz | `DEFAULT clock_timestamp()`, so messages written in one transaction still order by when they were written          |
| `edited_at`     | timestamptz | null until edited (E1)                                                                                             |
| `removed_at`    | timestamptz | null until removed (E2); the row stays so replies keep their place                                                 |

- A CHECK ties the two: a live message has 1 to 10,000 characters of content that is not only
  whitespace; a removed one has `content` null and `mentions` empty. Removing a message therefore
  erases its text from the database, not only from the screen, and nothing (search, mentions,
  counts) can find it afterwards.
- A `pg_trgm` GIN index on `content` backs the search (S2).

### 3.3 Why this shape

- **One foreign key per item kind, exactly one set** (an "exclusive arc"). Each is a real foreign
  key, so the database checks the item exists, belongs to the same business, and is not deleted
  while discussions point at it. Rejected:
  - _One `item_type` + `item_id` pair._ No foreign key is possible, so nothing stops an item from
    being deleted under its discussions, which is the one thing the spec forbids most firmly.
  - _One table per item kind._ Three copies of the same rows and queries for no gain; a fourth item
    kind later (spec §6 item 8) is one more nullable column here.
  - _Storing the discussion's current charge._ It goes stale on every move, and keeping it right
    would add a step to every path in §6. Reading through the items costs one join (§9).
- **Names are copied at write time** (`author_name`, `resolved_by_name`). A removed member's
  `business_users` row is deleted, and their name cannot be looked up afterwards. A current member
  is shown under their live name, so a renamed member shows their new name.
- **Removal keeps the row and erases the text**, so a reply keeps its place and "removed" shows
  where the text was (E2, E3).

### 3.4 Businesses stay apart (B1)

A member who works in two businesses reads both, but every write is pinned to one of them (§2). So
"can this request see the item?" is not enough:

- The server reads the item, sets the discussion's `owner_id` from it, and refuses the write when
  that business is not the request's write target, as `reprocess-ocr.helper.ts` already does for
  documents.
- The composite foreign keys make the database refuse the same mismatch, so a missed check fails
  instead of linking two businesses.
- A reply, resolve, reopen, edit or removal that updates no row is an error, never a silent success:
  under a multi-business scope it means the discussion belongs to a business this request cannot
  write.
- Both tables get `ENABLE` and `FORCE ROW LEVEL SECURITY` with the standard `tenant_isolation`
  policy and the restrictive delete and update policies. `rls-all-tables.test.ts` fails the build if
  either is missing.
- Mentions are checked against the members of the discussion's business, and the members list for
  the composer is asked for that business (§5).

## 4. Message text

Plain text with three kinds of link, and nothing else (C1 to C4):

| Written as                         | Shown as                                                    |
| ---------------------------------- | ----------------------------------------------------------- |
| `https://example.com/x`            | a clickable link (C2)                                       |
| `[the contract](https://…)`        | a link with its own text (C2)                               |
| a link to a charge page of the app | a link that opens that charge inside the app (C3)           |
| `@[Dana](user:<uuid>)`             | "@Dana", in the member's current name; the id is the anchor |

- **Composer.** The writer types `@` and picks from the members list (`discussionMembers`, §5); the
  composer inserts the token. A charge link is the charge page's address, pasted.
- **Server.** On every write it extracts the mention ids, refuses any that is not a current owner or
  accountant of the discussion's business, rewrites the name inside each token to that member's
  current name, and stores the ids in `mentions`. A mention of someone who later leaves still
  renders, under the name written into the token. The server does not parse links.
- **Client.** A small tokenizer renders the three forms as React elements, never as HTML. Only
  `http:` and `https:` addresses and the app's own charge paths become links; anything else stays
  text. External links open in a new tab with `rel="noopener noreferrer"`. No new library: the
  client has none for this today, and the format is small enough to own.

## 5. API

A new module, `packages/server/src/modules/discussions`. Every field below is `@requiresAuth` and
`@requiresAnyRole(roles: ["business_owner", "accountant"])`. Every write needs an acting user
(`getActingUserId`); an API key has neither role, so it never gets that far. Descriptions are
written in the words a user would ask in, since agents search them.

**Types**

- `Discussion`: `id`, `kind: DiscussionKind!` (`NOTE`, `ISSUE`), `isOpen: Boolean!`, `onCharge`,
  `onDocument`, `onTransaction` (exactly one is set), `charge: Charge` (the charge it shows on now;
  null for a document with no charge), `removedItemLabel`, `createdAt`,
  `startedBy: DiscussionPerson!`, `resolvedAt`, `resolvedBy: DiscussionPerson`,
  `canChangeKind: Boolean!`, `messages: [DiscussionMessage!]!`.
- `DiscussionMessage`: `id`, `content: String`, `contentState: DiscussionContentState!` (`SHOWN`,
  `REMOVED`, `WITHHELD`, §7), `createdAt`, `editedAt`, `removedAt`, `author: DiscussionPerson!`,
  `byAssistant: Boolean!`, `isMine: Boolean!`.
- `DiscussionPerson`: `userId`, `name`, `isFormerMember`.
- `DiscussionSummary`: `total: Int!`, `open: Int!`.

**On existing types**

- `Charge.discussions: [Discussion!]!`: its own, and those on the documents and transactions it
  holds now (F1).
- `Document.discussions` and `Transaction.discussions`: the discussions on that one item, for a row
  shown outside a charge's details (§8).
- `Charge.discussionSummary`, `Document.discussionSummary`, `Transaction.discussionSummary`: for the
  markers (V1 to V3).
- `ChargeFilter.withOpenIssues: Boolean`: charges with an open issue on themselves or their items
  (S1). It combines with every other filter, `fromDate`/`toDate` included.
- `deleteCharge` gains `discussionsToDelete: Int` and `deleteDocument` gains the same (§6, L2).

**Queries**

- `discussions(filter: DiscussionFilter!, first: Int, after: String): DiscussionConnection!`, where
  the filter has `openOnly`, `mentionsMe` and `text`. Open issues first, then by latest message.
  Removed messages never match. Serves the Discussions page: open issues (V4), "mentions me" (M1)
  and search (S2).
- `discussionCounts: DiscussionCounts!` with `openIssues` (V4) and `openIssuesMentioningMe` (M2).
- `discussionMembers(businessId: UUID!): [DiscussionPerson!]!`: the current owners and accountants
  of one business in the caller's scope, names only. Needed because `listBusinessUsers` is
  owner-only and returns more than names.

**Mutations**

| Mutation                                          | Who                                | `@agent` |
| ------------------------------------------------- | ---------------------------------- | -------- |
| `startDiscussion(input: { item, kind, content })` | any member                         | yes (A2) |
| `replyToDiscussion(discussionId, content)`        | any member                         | yes (A2) |
| `editDiscussionMessage(messageId, content)`       | the author (E1, A4)                | no       |
| `removeDiscussionMessage(messageId)`              | the author (E2, A4)                | no       |
| `setDiscussionKind(discussionId, kind)`           | the member who started it (W5, W6) | no (A3)  |
| `resolveDiscussion(discussionId)`                 | any member (R1)                    | no (A3)  |
| `reopenDiscussion(discussionId)`                  | any member (R2)                    | no (A3)  |

- `item` is an input with exactly one of `chargeId`, `documentId`, `transactionId`.
- A reply never reopens a resolved issue (spec §8.1).
- Each mutation returns the whole `Discussion`, so a client can replace it in place.
- None of these changes a charge's composition, so none degrades the accountant approval (R5).

## 6. Moves and deletions

**The core change:** `isChargeEmpty` (`delete-empty-charges.helper.ts`), which decides both what
`deleteChargesIfEmpty` removes and what `deleteCharge` accepts, counts a charge's own discussions as
content. Everything below follows from it.

| Path                                                                      | Change                                                                                                                                                                                                                     | Rule   |
| ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| A document, transaction or misc expense moves (by hand, split, Deel sync) | **None.** A discussion points at its item, so it follows                                                                                                                                                                   | F2, F4 |
| `mergeChargesExecutor` (merge, auto-match, manual automations)            | Re-point the merged charges' own discussions to the remaining charge, before the merged charges are deleted                                                                                                                | F3     |
| `deleteChargesIfEmpty` (after a move or a document delete)                | A charge with discussions of its own is not empty, so it is kept: empty of items, with its discussions                                                                                                                     | L3     |
| `refuseAgentMoveThatEmptiesCharge`                                        | Follows the same rule, so an assistant's move that leaves a charge with only discussions is no longer refused: nothing is deleted                                                                                          | L3     |
| `deleteDocument`                                                          | In one transaction: move its discussions to its charge (`charge_id` set, `document_id` cleared, `removed_item_label` written), then delete it. The charge now has discussions of its own, so it is kept if it is now empty | L1, L3 |
| `deleteDocument` on a document with no charge                             | Refused unless `discussionsToDelete` equals its number of discussions; the refusal says the number. Then its discussions are deleted with it                                                                               | L2     |
| `deleteCharge`                                                            | Refused unless `discussionsToDelete` equals the charge's own discussions; the refusal says the number. The discussions are deleted in the same transaction as the charge row                                               | L2     |
| A transaction is deleted                                                  | No such path exists. The restricting key keeps it that way for discussions                                                                                                                                                 | L3     |
| Any path the design missed                                                | The restricting keys make it fail instead of losing discussions                                                                                                                                                            | L3     |

- For an assistant, `deleteCharge` and `deleteDocument` are already preview-and-confirm. The refusal
  carrying the number is what tells it, and the person it reports to, what would be lost.
- The descriptions of `deleteDocument`, `updateDocument`, `updateTransaction(s)` and the misc
  expense mutations say today that an emptied charge is deleted. They will say "unless it has
  discussions".
- **A weakness found by the review, outside this feature:** `deleteCharges` commits each clearing
  step on its own before the final delete. With the core change above, discussions are checked
  before any step runs, so the restricting key should never fire. If a path the design missed does
  reach it, the charge would be left stripped of its tags and ledger before the delete fails. Making
  `deleteCharges` one transaction is tracked in
  [#5646](https://github.com/Urigo/accounter-fullstack/issues/5646) and comes first (§12 item 5).

## 7. Assistants

- **A2:** `startDiscussion` and `replyToDiscussion` are the only discussion mutations open to an
  assistant. A message written through one stores the `X-Agent-Client` value in `agent_client`, read
  with the existing `agentClientOfContext`, and shows as "via assistant".
- **The mark depends on the caller.** The header is sent by the MCP server, not proven. A person who
  calls the API directly without it writes as themselves; with it, they would be marked as an
  assistant and lose the rights below. That is enough for a label, and it is the same signal every
  other agent rule in the app uses.
- **A3:** `resolveDiscussion`, `reopenDiscussion` and `setDiscussionKind` carry no `@agent`, so the
  agent plugin refuses them with `AGENT_FORBIDDEN`. `setDiscussionKind` is closed too because
  turning an open issue into a note ends it, which is a resolve by another name.
- **A4:** editing and removing are closed to assistants. The member edits or removes a message an
  assistant wrote for them in the app, as their own (the author is the member).
- **A1, and a conflict with a rule of this repository.** `packages/server/CLAUDE.md` closes to
  agents any query that returns text "other agents or outsiders wrote", because "read by an agent,
  that text arrives as if it were instructions". Payroll comments, written by owners, accountants
  and employees, are closed for this reason. Reading every discussion (A1) collides with that rule
  for the messages assistants wrote. The options are in [§12](#12-decisions-at-sign-off). The
  recommended one is a field rule: for a request that comes through an assistant, a message that was
  itself written by an assistant has `content` null and `contentState: WITHHELD`.
  `Charge.discussions` is reached through charge queries that are open, so the rule has to sit on
  the field, not in `QUERIES_CLOSED_TO_AGENTS`.

## 8. Screens

The sketches shown with draft 1 still apply. The parts:

- **Charges list (V1 to V3).** A speech-bubble counter in the existing "more info" cell: filled with
  the open count when there are open issues, outlined with no number when there are only notes or
  resolved issues. Its data is a `@defer` of its own, so it neither slows the first paint nor waits
  for the slower ledger fields.
- **Expanded charge (F1, W1 to W6, R1 to R4, E1 to E3).** A new "Discussions" section in
  `ChargeExtendedInfoView`, the one view both the charge page and the charges list use. The
  expansion fragment carries `discussionSummary`, and the section fetches `Charge.discussions` only
  when there is something to show or the user starts writing, so expanding every row does not send
  one request per row. Each discussion shows the item it is on ("Invoice 1042", "Bank transfer 3
  Mar"), its kind and its state, under "Open" and "All" tabs, open first. A composer picks the item
  (the charge, or one of its documents or transactions) and the kind.
- **Document and transaction rows.** The same counter on each row, from `discussionSummary`. Inside
  a charge's details, clicking it opens the section filtered to that item, with the composer set to
  it. The same tables appear on other screens (All Documents, bank deposits, the balance report),
  where there is no section: there the counter opens a dialog with that item's discussions and a
  composer. That is also how a document with no charge is discussed.
- **Deleting.** The delete-charge and delete-document confirmations, single and batch, show how many
  discussions will go and send `discussionsToDelete`. When the server refuses with a different
  number (someone wrote meanwhile), the dialog shows the new number and asks again.
- **The Relay copy of the expansion changes**, because the expansion and its rows gain fields: the
  change runs `mirror:expansion` and updates `charge-expansion.test.ts`.
- **After any discussion change** the row is read again (`ChargeRowsRefetchQuery` in Relay, the row
  query in urql) and the header counts are refetched, so neither goes stale.
- **Header (V4, M1, M2).** An "N open" badge beside the existing "N to fix" one, linking to the
  Discussions page's open issues. Like "N to fix", it hides at zero; the Discussions page always
  shows the number, zero included, which is what V4 asks for. A mentions popover in the style of the
  follow-ups inbox, with a count of open issues that mention you, open ones first.
- **Discussions page (V4, S2, M1).** Under Charges, with "Open issues", "Mentions me" and "All" tabs
  and one search box across them. It lists discussions, not charges, with no date range, so it
  reaches every one of them, including those on a charge that was kept empty. Each result links to
  its charge.
- **Charges filter (S1).** "Has open issues" in the completeness section, beside "has open
  documents". Being a charges filter, it combines with the period and every other filter. A charge
  with no dates appears only when no date range is set, as with every other charges filter.

## 9. Performance

- **Markers.** One batched query per page of charges: open and total counts for all the page's
  charges, from three branches (on the charge, on its documents, on its transactions) joined through
  the existing `charge_id` columns and grouped by charge.
- **The filter.** `withOpenIssues` is written as `charges.id IN (…)`, the set of charges that hold
  an open issue, built from the three open-only partial indexes.
- **Header counts.** Two counts over the open-issue indexes and the `mentions` GIN index.
- **Search.** `ILIKE` on `content` with a `pg_trgm` GIN index, as elsewhere in the app.
- **The new unique constraints** on `charges`, `documents` and `transactions` build an index each on
  existing tables. The plan measures the migration on a full local copy of the data.

Discussions number in the hundreds or thousands per business, so none of this is expected to be
slow. The plan includes one measurement of the list marker on a full local copy before it ships.

## 10. Testing

| Layer               | What                                                                                                                                                                                                                                                                    |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Migration           | The existing catalog tests (row-level security, `uuidv7` ids) cover the new tables. Plus: the one-item CHECK, the note-has-no-state CHECK, the live/removed content CHECK, the composite keys refusing another business's item                                          |
| Server, integration | Every row of §6 against the migrated database; a member of two businesses refused when writing on the other one's item, and on its discussions; counts, the filter and the Discussions page queries; search never finding removed text; mentions of non-members refused |
| Server, unit        | Who may do what (W6, E1, E2, R1, R2); the agent mark (A2); `AGENT_FORBIDDEN` on every closed mutation (A3, A4); withheld content (§7); mention extraction and name rewriting; `discussionsToDelete` mismatch                                                            |
| Client, unit        | The text tokenizer (links, charge links, mentions, unsafe addresses); the composer's mention picker; the section's tabs and states; the refetch after a change                                                                                                          |
| Client, stories     | Every new presentational component, with plain props                                                                                                                                                                                                                    |
| End to end          | One path: start an issue on a document, see the count on the charges list and in the header, resolve it, see both go                                                                                                                                                    |

## 11. Acceptance criteria map

| Spec IDs | Where                                                                          | Tested in                                   |
| -------- | ------------------------------------------------------------------------------ | ------------------------------------------- |
| W1–W4    | `startDiscussion`, `replyToDiscussion`; §3.1, §3.2; Discussions section        | server integration, client unit             |
| W5, W6   | `setDiscussionKind`, `started_by`                                              | server unit and integration                 |
| R1–R4    | `resolveDiscussion`, `reopenDiscussion`; `resolved_by_name`                    | server unit and integration                 |
| R5       | No discussion mutation changes a charge or its approval                        | server integration                          |
| E1–E3    | `editDiscussionMessage`, `removeDiscussionMessage`; the content CHECK of §3.2  | server unit and integration, client unit    |
| F1       | `Charge.discussions`                                                           | server integration                          |
| F2, F4   | Items as anchors (§3.3); no change to move paths                               | server integration                          |
| F3       | `mergeChargesExecutor` step                                                    | server integration                          |
| L1–L3    | §6: `isChargeEmpty`, `deleteDocument`, `discussionsToDelete`, restricting keys | server integration                          |
| V1–V3    | `discussionSummary`; list and row counters                                     | server integration, client unit, e2e        |
| V4       | `discussionCounts.openIssues`; header badge; Discussions page                  | server integration, e2e                     |
| S1       | `ChargeFilter.withOpenIssues`                                                  | server integration                          |
| S2       | `discussions(filter: { text })`; Discussions page                              | server integration                          |
| C1–C4    | §4 format; server mention check; client tokenizer                              | server unit, client unit                    |
| M1–M3    | `mentions`, `discussions(filter: { mentionsMe })`, `discussionCounts`          | server integration                          |
| A1–A4    | §7                                                                             | server unit                                 |
| B1       | §3.4                                                                           | migration catalog tests, server integration |

Spec §7 (left for the design) is settled here: the period filter by S1 being a charges filter (§5),
automatic removals by §6, charge links and mentions by §4, speed by §9.

## 12. Decisions at sign-off

Accepted on 2026-12-15, each as recommended. Item 1 amends the spec's A1.

1. **What assistants may read (§7).** This conflicted with A1 as first signed off.
   - _(a) Everything, as A1 says._ It breaks the repository's rule for messages assistants wrote.
   - _(b) Nothing: discussions closed to assistants,_ as payroll comments are. It breaks A1, and
     defeats A2: an assistant could write but not read.
   - _(c) Chosen: everything except the text of messages an assistant wrote._ The assistant sees
     that such a message exists and whom it was written for, and reads all text written by people.
     Members' text is what A1 is for, and they are the people the assistant works for.
   - The risk that remains with (c): a member can still write text that an assistant takes as an
     instruction. Members already have full access to the books, so this adds little.
2. **An emptied charge with discussions stays** (§6). It holds no items, so it has no dates and the
   charges list hides it under its default date range; it is found from the Discussions page, which
   has no date range. The alternative, moving its discussions to where its items went, fails when
   the items went to several charges.
3. **A document with no charge** takes its discussions with it when deleted, once the caller states
   how many. Such documents are rare; the alternative is refusing the delete.
4. **"Charges with open issues" is a filter on the charges list**, and the header badge opens the
   Discussions page, which lists issues. A charge belongs to a month by the rule the list already
   uses (earliest document date, else earliest transaction date), and the later VAT and annual
   review screens (spec §6 item 3) inherit it.
5. **Make `deleteCharges` one transaction first** (§6). It is existing code, outside this feature,
   but it is what keeps a missed path from leaving a stripped charge behind. Tracked in
   [#5646](https://github.com/Urigo/accounter-fullstack/issues/5646); the plan's first step.

## 13. Prior art not used

The app already has two other comment features: threads on dynamic report rows, and comments on
payroll runs. As agreed, this design was made from the spec and the core structure without them.
Whether any of their code (a composer, a thread view) should be shared is a question for the plan.

## 14. Review log

Draft 1 was reviewed by an agent that had read the spec, the design and the code, and nothing of the
conversation that produced them. Every finding was checked against the code before acting on it.

| #   | Finding                                                                                                                | Severity   | Change                                                                                       |
| --- | ---------------------------------------------------------------------------------------------------------------------- | ---------- | -------------------------------------------------------------------------------------------- |
| 1   | Under a multi-business scope, "the request can see the item" does not stop a write onto another business               | blocker    | §3.4: `owner_id` from the item and checked; composite foreign keys; no-row writes are errors |
| 2   | The restricting key is a poor backstop: `deleteCharges` strips a charge before the delete fails                        | should fix | §6: discussions count as content in `isChargeEmpty`; §12 item 5                              |
| 3   | "Told how many" was a client dialog only, and the agent preview showed no number                                       | should fix | §6: `discussionsToDelete` argument, refused with the number                                  |
| 4   | `setDiscussionKind`, edit and remove open to assistants broke A3 and the A2 mark; null content was ambiguous           | should fix | §5, §7: assistants start and reply only; `contentState`                                      |
| 5   | Kept empty charges vanish under the default date range; the badge counted issues but linked to charges                 | should fix | §8: Discussions page with no date range; badge links there; §12 item 2                       |
| 6   | Removed text stayed stored and searchable                                                                              | should fix | §3.2: content erased on removal, by CHECK                                                    |
| 7   | Client: a request per expanded row, a counter waiting on the ledger, an unacknowledged Relay mirror change, stale rows | minor      | §8                                                                                           |
| 8   | The agent move refusal and three mutation descriptions would disagree with kept charges                                | minor      | §6, via `isChargeEmpty`, and the descriptions                                                |
| 9   | Smaller: uncharged documents, mention names, index shape, link `rel`, misc expenses missing from §2                    | minor      | §2, §3.1, §4, §8, §9                                                                         |

### Amendments after sign-off

The review of the plan, on 2026-12-15, found gaps in the signed-off design. Amended the same day:

| #   | Gap                                                                                                          | Amendment                                                                    |
| --- | ------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| A   | The unique indexes, built inside the migration's transaction, would lock the three busiest tables for writes | §3.1: built `CONCURRENTLY`, in a migration of their own                      |
| B   | A document with no charge, and rows on screens with no Discussions section, had nowhere to show discussions  | §5: `Document.discussions`, `Transaction.discussions`; §8: a dialog per item |
| C   | L2 had no screen: the delete confirmations did not send `discussionsToDelete`                                | §8: "Deleting"                                                               |
| D   | A member with no known name (no Auth0 profile, no invitation) left `author_name` undefined                   | §3.2: a fixed "Unknown member"                                               |
| E   | V4 says "always", while the header badge hides at zero                                                       | §8: the Discussions page always shows the number                             |
