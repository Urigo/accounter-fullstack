# Charge discussions: specification

Status: **signed off on 2026-12-15; A1 amended at design sign-off the same day.** Written from the
Phase 0 interview, recorded in [§9](#9-decision-record). It says what to build and why. Data, APIs
and screens belong to the design that follows it, and nothing here should be read as one of those
choices.

Process: interview (done) → spec (done) → design (done) → plan (done) → **build**, starting with
step 0 of [plan.md](./plan.md).

> This repository is public. Everything here is generic: no real people or businesses.

## 1. Problem

A charge groups the bank transactions and documents of one business event. Some charges were handled
in a way their data does not explain: a decision the accountant made, an exception, a case that
needed judgement. Others still need something: more work, a follow-up, or an answer from someone
else in the business.

These come up mostly during the monthly and annual reviews, when the accountant meets a charge or a
document they cannot make sense of. Today the question and its answer have nowhere to live in
Accounter. They are settled live, in a meeting or a message, and the reasoning is gone by the next
review. Months later the accountant meets the same kind of case and cannot recall why it was handled
the way it was.

## 2. Goals

1. **Fewer questions between the owners and the accountant.** Most of what the accountant would ask
   is either already answered by a note on the charge, or asked and answered inside Accounter, by
   each person on their own time, without a meeting.
2. **The accountant can recover their own reasoning**, from last year and from earlier in the same
   year, when a similar case comes up again.
3. **Notes are seen when they matter:** during the review, where the question would come up, without
   opening every charge.

### How we will know it worked

Checked after the first monthly review that uses the feature, and again after the first annual
review:

- questions about specific charges are raised and answered as issues in Accounter, not in meetings
  or email;
- the accountant meets questions that did not need asking, because a note already answered them;
- at the annual review, the reasoning behind a recurring case is found by searching the discussions.

## 3. Who

- **Members:** the owners and accountants of a business. A business can have several of each. Only
  members read or write discussions. This is "for now": the design must not make it hard to add
  other people later.
- **Assistant:** an AI assistant that a member works through. It acts on that member's behalf, with
  fewer rights than the member (§5.10).

A person can be a member of several businesses. Every discussion belongs to one business.

## 4. Words used in this spec

| Word           | Meaning                                                                                                 |
| -------------- | ------------------------------------------------------------------------------------------------------- |
| **Item**       | A charge, a document or a transaction: the things a discussion can be attached to                       |
| **Discussion** | One conversation attached to one item: a first message and any replies                                  |
| **Kind**       | Whether a discussion is a note or an issue                                                              |
| **Note**       | A discussion that records reasoning or context. It is never open                                        |
| **Issue**      | A discussion that needs work or an answer. It is **open** until a member resolves it, then **resolved** |
| **Message**    | The first message of a discussion, or a reply in it                                                     |
| **Member**     | An owner or an accountant of the business                                                               |

## 5. Requirements

Each requirement has acceptance criteria written so that a test can check them. The IDs are stable:
the plan and the tests refer to them.

### 5.1 Writing

A member can start a discussion on any charge, document or transaction of the business, and chooses
its kind. An item can hold any number of discussions. Any member can reply to any discussion.

- **W1** A member starts a note on a document. It appears on that document with its author and time,
  and it has no open or resolved state.
- **W2** A member starts an issue on a transaction. It appears as open.
- **W3** A charge can hold two open issues and a note at the same time. Each is shown separately,
  with its own replies.
- **W4** A reply appears under the discussion it answers, in the order written, with its author and
  time.
- **W5** The member who started a discussion can change its kind. A note changed into an issue is
  open. An issue changed into a note loses its state and no longer counts as open.
- **W6** A member who did not start a discussion cannot change its kind.

### 5.2 Open and resolved

- **R1** Any member can resolve an open issue. It then shows who resolved it and when.
- **R2** Any member can reopen a resolved issue.
- **R3** Resolving or reopening one issue changes no other discussion, on the same item or
  elsewhere.
- **R4** A resolved issue stays on its item, with all its messages, as a record.
- **R5** Discussions have no effect on the charge itself: opening, resolving or reopening an issue
  changes no status of the charge.

### 5.3 Editing and removing messages

- **E1** Only a message's author can edit it. An edited message shows that it was edited.
- **E2** Only a message's author can remove it. A removed message leaves a "removed" marker in its
  place, so the replies around it still make sense, and its text is no longer shown.
- **E3** Removing the first message of a discussion keeps the discussion and its replies.

### 5.4 Discussions follow their item

- **F1** A charge shows its own discussions and those on every document and transaction it holds
  now. Each one shows which item it is on.
- **F2** When a document or a transaction moves to another charge, its discussions move with it:
  they appear on the new charge and no longer on the old one.
- **F3** When charges are merged, the discussions on the merged charges themselves appear on the
  charge that remains.
- **F4** When a charge is split, the discussions on each document or transaction go with it to the
  charge it ends up in. The charge's own discussions stay on the original charge.

### 5.5 Nothing is lost without someone knowing

- **L1** When a document or a transaction that has discussions is deleted, its discussions move to
  the charge it belonged to. They are labelled as coming from a removed item, and the label names
  the item well enough to recognise it (for example its type, number and date).
- **L2** Deleting a charge that has discussions needs a member to confirm it, after being told how
  many discussions will be deleted with it.
- **L3** No action deletes a discussion unless it is moved (F3, L1) or a member has confirmed it
  (L2). This includes charges that are removed automatically, for example when left empty.

### 5.6 Seeing discussions during the review

- **V1** In the list of charges, a charge that has discussions, on itself or on any item it holds,
  carries a marker.
- **V2** When any of those discussions are open issues, the marker shows how many.
- **V3** A charge that has only notes and resolved issues shows the marker without a count, so a
  reviewer can tell that an explanation exists before asking.
- **V4** A member can always see how many issues are open in the business.

### 5.7 Finding discussions

- **S1** A member can list every charge that has an open issue, on itself or on any item it holds.
- **S2** A member can search the text of every discussion in the business (notes and issues, open
  and resolved, replies included) and go from a result to its charge.

### 5.8 What a message can contain

- **C1** Plain text. No formatting, and no attached files.
- **C2** Links. A web address written in the text can be clicked, and a link can also have its own
  text.
- **C3** A link to another charge of the same business opens that charge.
- **C4** Mentions of other members of the same business. Only members of that business can be
  mentioned.

### 5.9 Mentions

- **M1** A member has a "mentions me" list of every discussion they are mentioned in, open issues
  first.
- **M2** The list shows how many open issues mention the member.
- **M3** No email or other alert is sent in the first version.

### 5.10 Assistant

- **A1** An assistant can read every discussion the member it acts for can read, except the text of
  messages an assistant wrote: it sees that such a message exists and whom it was written for.
  _Amended at design sign-off, because text other agents wrote reaches an agent as if it were
  instructions ([design §7](./design.md#7-assistants))._
- **A2** An assistant can start discussions and reply. Each such message is marked as written by the
  assistant on behalf of that member.
- **A3** An assistant cannot resolve or reopen an issue.
- **A4** A message an assistant wrote counts as its member's own for editing and removing (E1, E2),
  and keeps its assistant mark.

### 5.11 Businesses stay apart

- **B1** A person sees a business's discussions only as a member of that business. No list, count,
  search or mention shows or reaches another business's discussions or members.

## 6. Not in the first version

The order is settled in the plan.

| #   | Later                                                                                    | Notes                                                                                                                              |
| --- | ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Email or other alerts, mentions included                                                 | Email on a mention is the first alert to add, if the count and the lists are not enough to get questions answered.                 |
| 2   | Discussions on a kind of case, such as a supplier or a recurring process                 | So the reasoning shows on every charge of that kind, not only on the one where it was written.                                     |
| 3   | Review screens that bring discussions up                                                 | The monthly VAT review shows the discussions on that month's charges and documents; the annual report, every open one of the year. |
| 4   | Open issues blocking or changing a charge's status                                       | Add if charges are marked done while an issue on them is still open.                                                               |
| 5   | An assistant resolving or reopening issues                                               |                                                                                                                                    |
| 6   | Attached files and text formatting                                                       |                                                                                                                                    |
| 7   | People other than owners and accountants                                                 | §3: the design leaves room for it.                                                                                                 |
| 8   | Discussions on other parts of a charge, such as ledger lines or expenses entered by hand |                                                                                                                                    |

## 7. Left for the design

- **A period filter on S1.** Which date places a charge in a month or a year, so the review screens
  of §6 item 3 can reuse the list instead of replacing it.
- **Automatic removals.** How charges that are removed automatically, for example when left empty,
  keep L3.
- **Charge links.** How a link to a charge (C3) is written in the text and recognised.
- **Speed.** How the markers and counts (V1, V2, V4) stay fast on a long list of charges.
- **Mentions.** How a mention keeps pointing at the right person when their name changes.

## 8. Added while writing

The interview did not settle these. Each was suggested while writing and accepted at sign-off.

1. **A reply does not reopen a resolved issue.** Reopening is its own action, so a "thanks" after
   the fact does not reopen it.
2. **What the "mentions me" count counts (M2):** open issues that mention you. Notes and resolved
   issues still appear in the list, but are not counted.
3. **Removing a first message (E3)** keeps the discussion and its replies, with the "removed"
   marker.
4. **Assistant messages (A4)** count as the member's own for editing and removing.
5. **Former members.** When a person stops being a member, their messages stay, under their name,
   and they can no longer be mentioned.
6. **Businesses stay apart (B1).** Not discussed, but it follows from every discussion belonging to
   one business, and it is required.

## 9. Decision record

The Phase 0 interview, one question at a time.

| #   | Question                                          | Decision                                                                                                                                    |
| --- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | What problem does this solve?                     | Two needs: explaining a decision the data does not show, and open items that need work or someone's answer.                                 |
| 2   | When does it come up, and where does it go today? | In the monthly and annual reviews, when the accountant cannot make sense of a charge or document. Today it has no home.                     |
| 3   | What would tell us it worked?                     | Fewer questions between owners and the accountant, and the accountant recovering their own reasoning. Notes must be seen during the review. |
| 4   | Who reads and writes?                             | Owners and accountants only, for now.                                                                                                       |
| 5   | Who may do what?                                  | Any member resolves or reopens. Only the author edits or removes.                                                                           |
| 6   | Note or open item?                                | The writer chooses and can change it later. Resolved issues stay as a record.                                                               |
| 7   | Several per item?                                 | Yes. Each has its own replies and is resolved on its own.                                                                                   |
| 8   | When an item moves to another charge?             | Its discussions go with it. A charge shows what it holds now. A merge carries the charges' own discussions over.                            |
| 9   | How does the other person find out?               | Inside Accounter only: a count and a list. No email.                                                                                        |
| 10  | What shows in the list of charges?                | A marker on charges with discussions, with a count of open issues.                                                                          |
| 11  | Do open issues affect the charge?                 | No.                                                                                                                                         |
| 12  | Notes on a workflow?                              | Not in the first version: items only, plus a search. Review workflows (monthly VAT, annual report) come later.                              |
| 13  | What may an AI assistant do?                      | Read all, write marked as its own, never resolve.                                                                                           |
| 14  | When an item is deleted?                          | Discussions are never lost without someone knowing.                                                                                         |
| 15  | What can a message contain?                       | Plain text, links (with their own text too), links to charges, and mentions.                                                                |
| 16  | What does a mention do?                           | Only members can be mentioned. It lands in a "mentions me" list with a count. Email later.                                                  |
| 17  | What waits for a later version?                   | The eight items of §6.                                                                                                                      |
