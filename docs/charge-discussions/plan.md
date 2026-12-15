# Charge discussions: implementation plan

Status: **signed off on 2026-12-15** (draft 2, reviewed). Implements [design.md](./design.md)
(signed off on 2026-12-15, amended the same day), which implements [spec.md](./spec.md). Every
acceptance criterion of the spec is assigned to a step in [§5](#5-coverage), and [§8](#8-review-log)
records the independent review and what changed because of it.

Process: interview (done) → spec (done) → design (done) → plan (done) → **build**, starting with
step 0 of [plan.md](./plan.md).

## 1. How each step is built

The plan is a stack of small pull requests. Each step is built the same way:

1. **A fresh session per step,** started with "Implement step N of
   `docs/charge-discussions/plan.md`". The plan, the design and the code carry everything it needs;
   it does not depend on the conversation that wrote them.
2. **Plan mode first.** Read the step, the design sections it names, and the code it touches. Agree
   the approach before writing anything.
3. **Tests first.** Write the step's listed tests, and see them fail for the right reason.
4. **Code until they pass,** and nothing beyond the step. Work that belongs to a later step waits
   for it; work the plan missed is raised, not slipped in.
5. **Checks** (§2), then `/code-review` on the diff, and fix what it finds.
6. **Pull request**, reviewed by a person. Squash-merged in order.
7. **Keep the documents true.** If a step changes what the spec or the design says, the same pull
   request updates them and adds a line to the design's review log.

## 2. Ground rules (every step)

- **Every merged step leaves `main` releasable.** Nothing a step merges may break a path that works
  today, even if the later steps never come. That is why the merge and delete paths learn about
  discussions (steps 3 and 4) before anything can write one (step 5).
- **No orphan code.** Everything a step adds is used by the running app, or by the API that people
  and assistants call, by the end of that step. The one exception is steps 2 to 4: the tables stay
  empty, and the code that protects them idle, until step 5 writes the first discussion.
- **Branches and stacking.**
  - Branch name: `charge-discussions/step-NN-<slug>`, for example
    `charge-discussions/step-05-start-a-discussion`.
  - Branch from `main` when every step this one depends on is merged. Otherwise branch from the one
    unmerged step it depends on. A step with two unmerged dependencies waits until one of them
    merges.
  - After the parent step squash-merges, move the branch onto `main`:
    `git rebase --onto origin/main <old parent tip>`, retarget the PR to `main`, and check that the
    test count did not drop.
  - The PR description names the step and links this plan: "Implements step 5 of
    `docs/charge-discussions/plan.md`".
- **Agent surface.** Every new field, argument and input field is described in the words a user
  would ask in (`packages/server/CLAUDE.md`, "Agent surface"). Only `startDiscussion` and
  `replyToDiscussion` carry `@agent` (design §7). From the first step that lets anything be read,
  assistant-written text is withheld from assistants (A1).
- **A new field on `Charge`** is declared on the interface and on each of its implementing types, as
  the existing fields are (`tags.graphql.ts`). The estimates include that.
- **Stories** for new presentational components only, with plain props or `makeFragmentData`, since
  CI mounts every story without a backend.
- **Public repository.** Test data and examples are generic: no real people, businesses or amounts.
- **Checks before pushing:**
  - `yarn generate`, `yarn lint`, `yarn prettier:check`, `yarn test`.
  - Server steps: `yarn workspace @accounter/server typecheck` and `yarn test:integration` against a
    local database.
  - Client steps: `yarn workspace @accounter/client build`, which runs `tsc` over the tests too.
    Steps that touch the end-to-end test also run `yarn workspace @accounter/client e2e:typecheck`
    and `yarn test:e2e`.
- **Changeset.** Every PR adds `.changeset/<slug>.md`; the slug must not start with `@accounter`.
  `patch` for fixes and for steps no user can see yet, `minor` for a step that makes something
  visible. `@accounter-helper/*` is ignored by changesets, so the migration step names
  `@accounter/server`.
- **Size.** Roughly 300–500 changed lines per step, excluding generated files and stories, most of
  it tests. A step that grows well past its estimate is split, and this plan is updated.
- **Measurements on real data are done by a person.** Agent sessions in this repository may not
  touch local copies of production (`accounter_prod_*`), so steps 2 and 17 end with a measurement
  that the reviewer runs.

## 3. Step overview

| #   | Title                                                                      | Packages     | Size | Depends on |
| --- | -------------------------------------------------------------------------- | ------------ | ---- | ---------- |
| 0   | `docs: charge discussions spec, design and plan`                           | docs         | —    | —          |
| 1   | `fix(server): delete a charge in one transaction` (#5646)                  | server       | ~350 | —          |
| 2   | `feat(migrations): discussion tables`                                      | migrations   | ~400 | 0          |
| 3   | `feat(server): keep discussions through merges and charge deletion`        | server       | ~400 | 1, 2       |
| 4   | `feat(server): keep discussions when a document is deleted`                | server       | ~400 | 3          |
| 5   | `feat(server): start a discussion and read it`                             | server       | ~500 | 4          |
| 6   | `feat(server): reply to a discussion`                                      | server       | ~400 | 5          |
| 7   | `feat(server): resolve, reopen and change a discussion's kind`             | server       | ~400 | 6          |
| 8   | `feat(server): edit and remove discussion messages`                        | server       | ~400 | 7          |
| 9   | `feat(server): mentions in discussions`                                    | server       | ~400 | 8          |
| 10  | `feat(server): discussion counts and the open issues filter`               | server       | ~500 | 9          |
| 11  | `feat(server): list and search discussions`                                | server       | ~450 | 10         |
| 12  | `feat(client): say how many discussions a delete takes`                    | client       | ~300 | 5          |
| 13  | `feat(client): discussions section on a charge`                            | client       | ~500 | 11         |
| 14  | `feat(client): start and reply to discussions`                             | client       | ~450 | 13         |
| 15  | `feat(client): mention people in a discussion`                             | client       | ~350 | 14         |
| 16  | `feat(client): resolve, reopen, change kind, edit and remove`              | client       | ~450 | 15         |
| 17  | `feat(client): discussion counters on charges, documents and transactions` | client       | ~500 | 16         |
| 18  | `feat(client): discussions of a document or transaction outside a charge`  | client       | ~350 | 17         |
| 19  | `feat(client): "has open issues" in the charges filter`                    | client       | ~350 | 10         |
| 20  | `feat(client): open issues in the header and the Discussions page`         | client       | ~500 | 18         |
| 21  | `feat(client): mentions popover and the "Mentions me" list`                | client       | ~300 | 20         |
| 22  | `test(client): end-to-end resolve path, and docs for users and assistants` | client, docs | ~250 | 21         |

- **About 8,800 changed lines in all,** most of them tests. Earlier features of this shape in the
  repository came to about the same.
- **Can run at the same time:** step 1 with step 2; step 12 with steps 6–11; step 19 with steps
  13–18. Everything else is in order. Steps 15 and 16 are in order on purpose: both change the
  composer and the message, and the edit box of step 16 reuses the mention picker of step 15.
- **Where it becomes visible:** the API is usable by people and assistants from step 5, and complete
  at step 11. The screens are usable from step 14. Step 21 completes the first version; step 22
  locks it in.

## 4. Steps

### Step 0: the documents

This branch: `spec.md`, `design.md` and this plan, in one docs PR, reviewed and merged before any
code. No changeset.

### Step 1: delete a charge in one transaction (#5646)

- **Why:** design §6 and §12 item 5. Independent of discussions; steps 3 and 4 rely on a refused
  delete leaving the charge as it was.
- **Changes:** `deleteCharges` runs every clearing step, the bank-deposit unlink and the final
  delete inside one `TenantAwareDBClient.transaction()`. Every write it makes takes the scope's
  `client`: the two that go through DataLoaders today (`deleteLedgerRecordsByChargeIdLoader`,
  `deleteBalanceCancellationByChargeIdLoader`) get plain write methods, and the rest gain an
  optional `client` argument.
- **Tests first:** an integration test that makes the final delete fail and finds the charge, its
  tags, ledger records and links unchanged.
- **Done when:** the issue's "done when" holds, and the existing delete, merge and empty-charge
  tests pass. Changeset: `@accounter/server` patch.

### Step 2: discussion tables

- **Design:** §3.1, §3.2, §3.4.
- **Changes:** three migrations, registered in `run-pg-migrations.ts`:
  - the unique indexes on `(owner_id, id)` of `charges`, `documents` and `transactions`, built
    `CONCURRENTLY` outside a transaction (`noTransaction: true`), with the cleanup of an index a
    failed build left invalid, as in `2026-08-31T11-00-00.index-financial-entity-names.ts`;
  - `discussions` and `discussion_messages`, with their CHECKs, indexes and composite foreign keys
    onto those indexes;
  - row-level security on both tables.
- **Tests first:** in `packages/migrations/src/__tests__/`, in the form of
  `one-business-start-date.test.ts`, on the migrated database:
  - a discussion with zero or two items is refused;
  - a note with `resolved_at` is refused;
  - a live message with blank content, and a removed message that keeps its content, are refused;
  - a discussion on another business's charge, document or transaction is refused by the keys;
  - deleting a charge, document or transaction that has a discussion is refused.

  The catalog tests (`rls-all-tables`, `uuidv7-id-defaults`) must pass unchanged.

- **Measurement:** the reviewer runs the migrations on a local copy of production, with writes
  running against it meanwhile, and records how long the index builds take and whether the writes
  waited. Locked writes mean the migration is revisited before merging.
- Changeset: `@accounter/server` patch.

### Step 3: keep discussions through merges and charge deletion

- **Delivers:** F3, L2 and L3 on the server.
- **Design:** §6, the rows for merges, emptied charges and deleting a charge.
- **Changes:**
  - `isChargeEmpty` counts a charge's own discussions, which keeps such a charge out of
    `deleteChargesIfEmpty` and out of `refuseAgentMoveThatEmptiesCharge`.
  - `mergeChargesExecutor` re-points the merged charges' own discussions to the base charge before
    deleting them.
  - `deleteCharge` takes `discussionsToDelete` and deletes the discussions with the charge, in one
    transaction. A missing or wrong number is refused, and the refusal states the number.
- **Tests first:** integration tests that insert discussions with SQL, since nothing writes them
  yet: a merge carries the merged charges' discussions over (through `mergeCharges` and through the
  auto-match path); a move that empties a charge with discussions keeps the charge; deleting a
  charge with discussions is refused without the number, refused with a wrong one, and done with the
  right one.
- Changeset: `@accounter/server` patch.

### Step 4: keep discussions when a document is deleted

- **Delivers:** L1, L2 for documents with no charge.
- **Design:** §6, the rows for deleting a document.
- **Changes:**
  - `deleteDocument`, in one transaction, moves its discussions to its charge with a
    `removed_item_label`. For a document with no charge, it takes `discussionsToDelete`.
  - Every description that says an emptied charge is deleted now says "unless it has discussions":
    `deleteCharge`, `deleteDocument`, `updateDocument`, the split mutation, `updateTransaction(s)`,
    the misc expense mutations and the Deel sync. The agent catalog note on moving between charges
    (`moving-between-charges` in `src/agent/catalog/notes.ts`) says the same.
- **Tests first:** integration tests that insert discussions with SQL: deleting a document moves its
  discussions to its charge with the label; deleting a charge's last document moves its discussions
  up and keeps the charge; an uncharged document's delete is refused without the right number and
  done with it.
- Changeset: `@accounter/server` patch.

### Step 5: start a discussion and read it

- **Delivers:** W1–W3, F1, F2, F4, A1, A2 (starting), B1.
- **Design:** §3.3, §3.4, §5, §7.
- **Changes:**
  - The `discussions` module, with the types `Discussion`, `DiscussionMessage` (with `contentState`)
    and `DiscussionPerson`, and `Charge.discussions`. A discussion whose item was deleted shows its
    `removedItemLabel`.
  - `startDiscussion`, with `@agent`. The provider writes the discussion and its first message in
    one transaction, takes `owner_id` from the item, refuses an item outside the write target, and
    treats a write that touches no row as an error.
  - The author's name is stored with the message, or "Unknown member" when none is known (a member
    with no profile and no invitation, as in a local tenant).
  - `agent_client` from `agentClientOfContext`, shown as `byAssistant`. The field rule that
    withholds assistant-written text from a request that comes through an assistant.
  - Text is stored as written. Mentions are parsed from step 9 on, so `mentions` stays empty until
    then.
- **Tests first:**
  - integration: a note on a document shows on its charge, with no state; an issue starts open; a
    charge holds two issues and a note at once; moving the document to another charge moves its
    discussion; splitting a charge leaves the charge's own discussion where it was; a member of two
    businesses cannot start on the other one's item; a member with no known name is stored as
    "Unknown member";
  - unit: exactly one item in the input; the assistant mark; text withheld from an assistant request
    and shown to a person; the API key refusal.
- Changeset: `@accounter/server` minor.

### Step 6: reply to a discussion

- **Delivers:** W4, A2 (replying), the spec's former-member rule for names.
- **Changes:** `replyToDiscussion`, with `@agent`. A current member is shown under their live name
  (`getUserDisplayNamesLoader`), a former member under the stored one, with `isFormerMember`.
  `Document.discussions` and `Transaction.discussions` (design §5, amended).
- **Tests first:** integration: replies come back in order with their authors; a member cannot reply
  on another business's discussion; a member who left keeps their stored name; a document's and a
  transaction's own discussions.
- Changeset: `@accounter/server` minor.

### Step 7: resolve, reopen and change kind

- **Delivers:** W5, W6, R1–R5, A3.
- **Changes:** `resolveDiscussion`, `reopenDiscussion`, `setDiscussionKind`, none of them `@agent`;
  who resolved it, with `resolved_by_name`; `canChangeKind`.
- **Tests first:**
  - unit: only the starter changes the kind; an assistant gets `AGENT_FORBIDDEN` from all three;
  - integration: resolving shows who and when; reopening; resolving one issue leaves another on the
    same item open; a reply does not reopen a resolved issue; a note turned into an issue is open;
    an issue turned into a note is no longer open; a resolver who left keeps their name; no
    discussion mutation changes the charge or its accountant approval.
- Changeset: `@accounter/server` minor.

### Step 8: edit and remove messages

- **Delivers:** E1–E3, A4.
- **Design:** §3.2 (content erased on removal).
- **Changes:** `editDiscussionMessage` and `removeDiscussionMessage`, not `@agent`; `isMine`,
  `editedAt`, `removedAt`.
- **Tests first:**
  - unit: only the author edits or removes; an assistant gets `AGENT_FORBIDDEN` from both;
  - integration: an edit shows as edited; removal erases the text and keeps the replies; removing
    the first message keeps the discussion; a member edits a message an assistant wrote for them,
    and the assistant mark stays.
- Changeset: `@accounter/server` minor.

### Step 9: mentions

- **Delivers:** C4 on the server; the data behind M1 and M2.
- **Design:** §4, §5 (`discussionMembers`).
- **Changes:** extract the mention tokens on every write and edit, refuse anyone who is not a member
  of the discussion's business, rewrite each token's name to the member's current name, store the
  ids in `mentions`. `discussionMembers(businessId)`.
- **Tests first:** unit for the token parser; integration for refusing a non-member and a former
  member, the rewritten name, an edit that changes mentions, a removal that empties them, a former
  member missing from `discussionMembers`, and `discussionMembers` refusing a business outside the
  caller's scope.
- Changeset: `@accounter/server` minor.

### Step 10: counts and the open issues filter

- **Delivers:** the data behind V1–V4, S1 and M2.
- **Design:** §5, §9.
- **Changes:** `discussionSummary` on `Charge`, `Document` and `Transaction`, from one batched
  loader; `discussionCounts`; `ChargeFilter.withOpenIssues`, written as `charges.id IN (…)`.
- **Tests first:** integration for each count on a charge with discussions on itself and its items;
  "mentions me" counting only open issues; the filter combined with `fromDate` and `toDate`.
- Changeset: `@accounter/server` minor.

### Step 11: list and search discussions

- **Delivers:** the data behind S2 and M1. The API is complete.
- **Changes:**
  - `discussions(filter)`: `openOnly`, `mentionsMe`, `text`; open issues first; removed messages
    never match. `Discussion.charge`, for a result to link to.
  - The agent catalog: a note on how discussions attach to charges, documents and transactions, and
    synonyms ("comment", "question", "note"), with the wordings added to `search-golden.json`.
- **Tests first:** integration: search finds a reply and never finds removed text; the filters alone
  and together; open issues come first.
- **Checkpoint** (§7) after this step.
- Changeset: `@accounter/server` minor.

### Step 12: say how many discussions a delete takes

- **Delivers:** L2 on screen.
- **Design:** §8, "Deleting" (amended).
- **Changes:** the delete-charge and delete-document confirmations, single and batch
  (`delete-charge-button.tsx`, `delete-document-button.tsx`, `documents-batch-actions-menu.tsx`, and
  their hooks), show how many discussions will go and send `discussionsToDelete`. When the server
  refuses with a different number, the dialog shows the new number and asks again.
- **Why here:** from step 5, an assistant can start a discussion on a charge that a member then
  tries to delete. Without this step, the app would show only the server's refusal.
- **Tests first:** unit tests for each dialog: no discussions, some, and a refusal with a new
  number.
- Changeset: `@accounter/client` minor.

### Step 13: discussions section on a charge

- **Delivers:** F1, R4, L1 and E1–E3's markers on screen; C1–C3 rendering.
- **Design:** §4 (client), §8 (expanded charge).
- **Changes:**
  - A text component that renders plain text, links, charge links and mentions as React elements,
    with the address checks and `rel="noopener noreferrer"` of design §4.
  - A Discussions section in `ChargeExtendedInfoView`. `discussionSummary` joins
    `ChargeExpansionFields`, so `mirror:expansion` runs and `charge-expansion.test.ts` is updated.
    The section fetches `Charge.discussions` only when there is something to show.
  - Each discussion shows its item (or the label of a deleted one), kind, state, messages, the
    "edited" and "removed" markers, and withheld text. "Open" and "All" tabs.
- **Tests first:** unit tests for the text component (each link form, `javascript:` and other
  addresses stay text, mentions); the section's states; `operation-limits-calibration.test.ts` still
  passes with the larger expansion. Stories for the text component and a discussion.
- Changeset: `@accounter/client` patch (read-only until step 14).

### Step 14: start and reply

- **Delivers:** W1–W4 on screen.
- **Changes:** a composer in the section, with an item picker (the charge, or one of its documents
  or transactions) and a kind toggle; a reply box under each discussion. Mutation hooks under
  `src/hooks/`, with the create mutations deduplicated (`packages/client/CLAUDE.md`). After a
  change, the charge's details are read again.
- **Tests first:** unit tests for the composer: the item and kind it sends, and its empty-text
  error.
- Changeset: `@accounter/client` minor. Discussions become usable here.

### Step 15: mention people

- **Delivers:** C4 on screen.
- **Changes:** typing `@` in the composer or a reply opens a picker of `discussionMembers` for the
  charge's business, built from the existing command and popover components; picking inserts the
  token.
- **Tests first:** unit tests for opening, filtering and inserting.
- Changeset: `@accounter/client` minor.

### Step 16: resolve, reopen, change kind, edit and remove

- **Delivers:** R1–R3, W5, W6, E1–E3 on screen.
- **Changes:** the actions on each discussion and message, shown only where the API allows them
  (`canChangeKind`, `isMine`). The edit box keeps mentions, through step 15's picker. Removal asks
  for confirmation.
- **Tests first:** unit tests for which actions show for the author, the starter and another member.
- Changeset: `@accounter/client` minor.

### Step 17: counters

- **Delivers:** V1–V3.
- **Design:** §8 (charges list, rows), §9.
- **Changes:**
  - The counter in the "more info" cell: in Relay, a `@defer` fragment of its own on the row; in
    urql, the cell's fragment. The guard tests (`saved-charge.test.ts`, `charge-rows.test.ts`) are
    updated.
  - The same counter on document and transaction rows inside a charge, opening the section filtered
    to that item. These fields join the expansion fragments, so `mirror:expansion` runs again.
  - After any discussion change, the row's counter is read again (`ChargeRowsRefetchQuery`, or the
    urql row query).
  - The end-to-end test begins: it seeds its own charge, with a document and a discussion, and
    checks the counter on the charges list.
- **Tests first:** unit tests for the counter's three looks (open count, outlined, none) and for the
  refetch after a change; `operation-limits-calibration.test.ts` still passes.
- **Measurement:** `bench:all-charges` against `main`, and the `client-bench.yml` gate. The reviewer
  also loads the charges list on a local copy of production and compares the time to first rows and
  to the counters.
- Changeset: `@accounter/client` minor.

### Step 18: discussions outside a charge

- **Delivers:** discussions on a document with no charge; counters wherever the documents and
  transactions tables appear.
- **Design:** §8, "Document and transaction rows" (amended).
- **Changes:** on All Documents, the bank deposits screen and the balance report, the counter opens
  a dialog with that item's discussions (`Document.discussions`, `Transaction.discussions`), the
  section's components and a composer.
- **Tests first:** unit tests for the dialog: an item with discussions, none, and a document with no
  charge.
- Changeset: `@accounter/client` minor.

### Step 19: "has open issues" in the charges filter

- **Delivers:** S1 on screen.
- **Changes:** "Has open issues" in the charges filter's completeness section, in the URL state, the
  chips and the counts, as "has open documents" is.
- **Tests first:** unit tests for the filter's form and its URL round-trip.
- Changeset: `@accounter/client` minor.

### Step 20: open issues in the header, and the Discussions page

- **Delivers:** V4 and S2 on screen.
- **Changes:**
  - An "N open" badge in the header, beside "N to fix", hidden at zero, linking to the Discussions
    page.
  - A Discussions page under Charges (route, navigation, command palette), with "Open issues" and
    "All" tabs, one search box, and the open count always shown. No date range. Each result links to
    its charge.
  - The header count is read again after a discussion change.
  - The end-to-end test checks the badge.
- **Tests first:** unit tests for the badge, and the page's tabs, search and count.
- Changeset: `@accounter/client` minor.

### Step 21: mentions popover and the "Mentions me" list

- **Delivers:** M1 and M2 on screen; the first version is complete. M3 needs nothing built: no alert
  exists to send.
- **Changes:** a popover in the header in the style of the follow-ups inbox, with the count of open
  issues that mention you, open ones first; a "Mentions me" tab on the Discussions page.
- **Tests first:** unit tests for the count, the order and the empty state.
- Changeset: `@accounter/client` minor.

### Step 22: end-to-end resolve path, and docs

- **Changes:**
  - The end-to-end test completes the path: start an issue on a document, see the counter and the
    badge, resolve it, see both go.
  - `docs/agent-api/connect-your-ai-assistant.md`: what an assistant can and cannot do with
    discussions, and why it cannot read other assistants' messages.
  - This plan and the design marked as built.
- Changeset: `@accounter/client` patch.

## 5. Coverage

| Spec IDs | Server step | Client step      |
| -------- | ----------- | ---------------- |
| W1–W3    | 5           | 14 (shown in 13) |
| W4       | 6           | 14 (shown in 13) |
| W5, W6   | 7           | 16               |
| R1–R3    | 7           | 16               |
| R4       | 7           | 13               |
| R5       | 7           | —                |
| E1–E3    | 8           | 16 (shown in 13) |
| F1       | 5           | 13               |
| F2, F4   | 5           | —                |
| F3       | 3           | —                |
| L1       | 4           | 13               |
| L2       | 3, 4        | 12               |
| L3       | 1, 2, 3, 4  | 12               |
| V1–V3    | 10          | 17, 18           |
| V4       | 10          | 20               |
| S1       | 10          | 19               |
| S2       | 11          | 20               |
| C1–C3    | —           | 13, 14           |
| C4       | 9           | 15               |
| M1       | 9, 11       | 21               |
| M2       | 9, 10       | 21               |
| M3       | —           | 21 (nothing)     |
| A1       | 5           | 13 (withheld)    |
| A2       | 5, 6        | 13 (the mark)    |
| A3       | 7           | —                |
| A4       | 8           | 16               |
| B1       | 2, 5, 6, 9  | —                |

The spec's §8 answers are covered too: a reply does not reopen (step 7), the mentions count (step
10), removing a first message (step 8), assistant messages (step 8), former members (steps 6, 7 and
9).

## 6. Not in this plan

- The later versions in the spec's §6: alerts, discussions on a kind of case, the VAT and annual
  review screens, blocking a charge's status, assistants resolving, attached files and formatting,
  more people, more kinds of item.
- **Sharing code with the report and payroll comment features.** Each step builds its own pieces.
  Once the first version is in use, a follow-up can compare the three and extract what they share.

## 7. Checkpoints

- **After step 2:** the migration's measured time and locks. Locked writes mean a different
  migration approach before anything builds on it.
- **After step 11:** the whole API exists. A short session, as an assistant, checks that it can find
  discussions, start and reply, cannot read another assistant's text, and is refused the rest. It
  runs against a local server and a tenant from `yarn local:tenant`, through the MCP server's local
  dev-auth mode (`packages/mcp-server/README.md`), never the production connector.
- **After step 17:** the list's measured load time against `main`.
- **After step 20:** a review session with the accountant on real work, before steps 21 and 22. Its
  findings go into the spec's later versions or into this plan.

## 8. Review log

Draft 1 was reviewed by an agent that had read the spec, the design, the plan and the code, and
nothing of the conversation that produced them. Every finding was checked against the code before
acting on it.

| #   | Finding                                                                                                       | Severity   | Change                                                                          |
| --- | ------------------------------------------------------------------------------------------------------------- | ---------- | ------------------------------------------------------------------------------- |
| 1   | Writes opened (step 3) before merges and deletes knew about discussions (step 5): a merge would half-complete | blocker    | Merge and delete steps (3, 4) now come before the first write (5); §2's rule    |
| 2   | Assistant-written text was readable by assistants until step 4                                                | should fix | Withholding moved into the first readable step (5)                              |
| 3   | The stacking rule failed for two-dependency steps and after squash merges                                     | should fix | §2: branch from `main` or the one unmerged parent; rebase onto `main` after     |
| 4   | No screen for L2; nowhere to discuss a document with no charge; fields without a step; descriptions missing   | should fix | Steps 12 and 18; design amended (its §14); fields assigned; step 4's list       |
| 5   | The unique constraints would lock the three busiest tables; migration tests matched no test project           | should fix | Indexes built concurrently in their own migration; tests in the migrations form |
| 6   | Estimates were about half of what features of this shape took                                                 | should fix | Steps 3, 4, 7 and 10 split; estimates raised                                    |
| 7   | Browser tests waited for the last step; unknown author names; several criteria untested                       | should fix | End-to-end test grows from step 17; "Unknown member"; tests added in 5–9, 13    |
| 8   | Smaller: the checkpoint's environment, the badge at zero, the refetch claimed twice, the clearing writes      | minor      | §7; design §8; steps 14 and 17; step 1                                          |
