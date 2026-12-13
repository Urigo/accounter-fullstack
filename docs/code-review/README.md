# Code review standards

This page covers how this repo's review knowledge is organized, where a new rule goes, and how the
rules are kept accurate. It is for the people who maintain the rules. The rules themselves are in
the files below, not here.

## Where things live

| File                                                       | Holds                                                                                               | Read by                                                                                             |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| `CLAUDE.md`, `packages/<name>/CLAUDE.md`, `.claude/rules/` | Conventions: how code is written here                                                               | Every coding session, and every reviewer                                                            |
| `REVIEW.md`                                                | Review behaviour only: what counts as Important, what to always check, evidence, what not to report | The `review-pr` skill, the `code-reviewer` agent, `/code-review`, and Claude Code Review if enabled |
| `.claude/skills/review-pr/SKILL.md`                        | The procedure: read, look beyond the diff, verify, anchor, draft, get approval, post                | Sessions reviewing a PR                                                                             |
| `.claude/agents/code-reviewer.md`                          | A first-pass reviewer that applies `REVIEW.md` and the conventions                                  | `review-pr`, or anyone checking a change before opening a PR                                        |
| ESLint, `scripts/__tests__/`, CI workflows                 | Rules with no exceptions                                                                            | CI                                                                                                  |

Conventions are written once, where the agent that writes the code reads them. Almost every PR here
is written with Claude, so a convention in the right `CLAUDE.md` prevents a finding rather than
catching it in review. `REVIEW.md` holds only what would mean nothing to a coding session: severity,
the nit cap, what to skip, and what evidence a finding needs.

Reviewers read `REVIEW.md` from `main`, never from the PR under review, so a PR cannot weaken its
own review. A change to `REVIEW.md` takes effect once it merges.

## Where a new rule goes

1. **Can a tool check it, with no exceptions?** Make it an ESLint rule, a test in
   `scripts/__tests__/` or a CI check, then add it to "Do not report" in `REVIEW.md`. The repo
   already does this for the Postgres version, `tsbuildinfo` placement, opt-in flags and vitest
   collection.
2. **Is it about how code is written here?** Put it in the `CLAUDE.md` closest to the code it
   governs. A rule for one package goes in that package's file, not the root.
3. **Is it about how to review:** severity, what to skip, what a finding must show? Put it in
   `REVIEW.md`.

State each rule in one place and point to it from anywhere else. Two copies drift apart, and when
two instructions contradict each other the model picks one arbitrarily.

## Writing a rule

- **One concern per rule.** Name the outcome, say why it matters, give the safe path, and say what
  not to flag. "Tenant reads filter by owner, because a read scope can span several businesses" is a
  rule. "Be careful with tenants" is not.
- **Make it concrete enough** that two engineers would read it the same way. Describe the outcome,
  not just a function name, because names change.
- **Explain instead of shouting.** A reason generalizes to cases the rule didn't list. Capitals and
  "MUST" don't.
- **Don't suppress, set a bar.** Wording like "only report high-severity issues" or "don't nitpick"
  makes a model find bugs and then withhold them. Say what counts instead, as "What Important means
  here" does.
- **Name the source.** The PR that adds a rule links the PR, bug or incident it comes from, so
  `git blame` leads back to the reason. In a `CLAUDE.md`, a block-level HTML comment
  (`<!-- source: #5128 -->`) also works: Claude Code strips those before loading the file.
- **Stay within budget.** Keep each `CLAUDE.md` under about 200 lines. Longer files cost context in
  every session and are followed less reliably.

## Changing the rules

- **Capture a lesson in the PR that fixes it.** When a review finds a class of bug that a convention
  would have prevented, the fix PR adds the convention. When a reviewer keeps raising something that
  isn't a problem, the next PR adds it to "Do not report".
- **Review rule changes like code.** A rule nobody can explain, or one that encodes one person's
  taste, does not merge.
- **Test a `REVIEW.md` change before it merges.** `/eval-builder` in Claude Code (public beta,
  v2.1.346 or later, a Claude subscription) finds past PRs that introduced a bug later fixed, plus
  similar healthy PRs. It saves the set to `.claude/code-review/eval/`, which should be committed,
  and replays `/code-review` on each PR as it was when merged. It scores recall (bugs rated
  Important) and noise (comments on healthy PRs).
  - Aim for at least 20 bug-introducing PRs.
  - Run the eval twice before the change, to see how much results vary from run to run.
  - Keep the model fixed while you compare.
  - It tests the local `/code-review`. The managed Claude Code Review can differ.

## Keeping the rules healthy

- **Monthly:** go through the month's reviews and expect to delete as much as you add.
  - A rule that never fires, or that fires and is never acted on, goes.
  - A finding that keeps being dismissed becomes a "Do not report" line.
  - A bug that reached `main` after review becomes a rule and an eval case.
- **When a model or Claude Code version changes,** and every few months anyway: run
  `/doctor prompt-audit`. It finds references to files or commands that no longer exist,
  instructions written for older models, and files that contradict each other.
- **What to watch:**
  - How many findings lead to a code change. The "Fixed in" replies make this countable, and human
    reviewers elsewhere land at about 45–50%.
  - How many are dismissed without a change.
  - Nits per review.
  - Bugs fixed after merge whose PR was reviewed.

## If an AI reviewer ever runs in CI

The repo is public, and prompt injection through PR content has repeatedly been used against AI
reviewers in GitHub Actions. What the job can reach decides the damage, not the model's judgment:

- **Trigger and permissions:** trigger on `pull_request`, never `pull_request_target`. Declare
  `permissions:` with `contents: read` and `pull-requests: write` only. Give the job the model's API
  key and no other secret.
- **Tools:** read tools and the `gh` commands that post review comments. No `Bash`, `Write`, `Edit`,
  `WebFetch` or `WebSearch`. Don't let users without write access, or bots, trigger it.
- **The job itself:** pin the action by SHA to a current release. Don't run `yarn install` or
  codegen in the job, and never share a cache with the publish workflows.
- **Authority:** the reviewer comments; it never approves, and it is never a required check. A
  skipped run succeeds, so a required check would pass with no review.
- **Credentials:** use a commercial API key, never a personal subscription token.
