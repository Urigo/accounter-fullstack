---
name: tax-report
description: >-
  Build a tax authority report (form) in Accounter, or review the code of one, against the same
  checklist: filled from the books, shared company details, typed overrides and how they are shown,
  drafts, the official PDF, the transmission file, and the final locked version. Use whenever
  someone asks to add, build or extend a tax form, or to review, check or audit the code of one:
  "add form 1385", "build the report for form 856", "review the 1214 report code", "is form 1344
  complete?", "תוסיף טופס 1385", "תבנה את הדוח לטופס 856", "תעבור על הקוד של דוח 1214", "/tax-report
  review 1344". Not for filling in or filing a form for a business, and not for a PR review that is
  posted to GitHub (that is review-pr).
argument-hint: <build|review> <form-number> [branch-or-pr]
---

Work on the tax report `$ARGUMENTS`. The first word is the mode. If it is missing, take it from the
request: "add", "build", "תוסיף", "תבנה" are **build**; "review", "check", "תבדוק", "תעבור על" are
**review**. If the form number is missing, ask for it.

A tax form carries figures a person signs and files. A wrong figure that looks right is the worst
result, so both modes ask the same question of every value: where does it come from, who changed it,
and is it the same in the file, in the PDF and on the screen?

## The requirements

Build mode produces all of these. Review mode gives each one a verdict with `file:line`. What each
means in this repo, which code to copy and which not to is in
[references/checklist.md](references/checklist.md): read it whole before either mode.

1. **Filled from the books.** Accounter's own data fills as much as possible; the person types the
   minimum.
2. **Shared company details in a shared place.** A detail that is not specific to one form is stored
   once, usually in the business's admin settings, not per form.
3. **Every value can be overridden by hand**, as a deliberate act.
4. **The screen shows which values were overridden.**
5. **A draft can be saved.**
6. **The form shows what is computed differently since the last saved draft.** "Changed since the
   draft was saved" and "overridden by hand" have different marks, and a value that is both shows
   both.
7. **The official PDF, filled in by Accounter**, for every form that has one. The blank forms are
   kept locally, every relevant version, and the report's year picks the version.
8. **The screen follows the official PDF**: its order, layout and texts, more or less. Styling may
   be better than the paper.
9. **The digital file**, for every form that is transmitted. The file, its validations and the
   mapping onto the PDF live in a standalone library package that the server and client call.
10. **One final version, locked.** Filing stores the version as final: one per business, form and
    year. It never changes and there are no correction versions; a later change is handled outside
    the report. The annual audit screen shows the date of the last draft and links each locked
    report to its final version.

## Before you start

- Read `CLAUDE.md` at the root and in `packages/server`, `packages/client` and
  `packages/migrations`. The checklist repeats only the rules that catch tax reports.
- Read [references/existing-reports.md](references/existing-reports.md): what each existing form
  does well, what it does badly, and what was only on a branch when this was written. Run the
  commands at its top first. Never write code against a name you saw only in that file: open the
  file it names.
- The repo is public. **Invented data only**, in tests, fixtures, screenshots, commit messages and
  PR text. Figures or details from a real filed form, or from a copy of production, never enter it.
- Never read `.env` files. Do not set `ALLOW_REMOTE_DB`, `ALLOW_DEMO_SEED` or
  `ALLOW_DEMO_SEED_DATABASE`.

## Build mode

Follow [references/build.md](references/build.md): the questions to settle with the accountant
before coding, the order of work, and how to split it into PRs. In short:

1. Collect the official PDF and the file specification for every year in scope, and get the
   questions answered. An unanswered one becomes a warning on the form, not a guess in the code.
2. Library package → server module → screen → PDF → draft and final lock → annual audit link.
3. After each PR, run review mode on what you built and put the table in the PR description.

## Review mode

Follow [references/review.md](references/review.md): how to collect the evidence, what to run, and
the exact output. In short:

1. List the form's files and trace three values from the books to the paper: one computed, one
   overridden, one shared detail.
2. Give every requirement and every repo rule a verdict with evidence. "I did not find it" is a fail
   only after you searched for it; say what you searched.
3. Run it on a local stack with invented books, beside the sister forms. Reading alone misses wrong
   figures.
4. Report the table, then the findings by severity, each with an input that fails, then what you ran
   and what you did not check.

Review mode changes no code and posts nothing. Offer fixes at the end.
