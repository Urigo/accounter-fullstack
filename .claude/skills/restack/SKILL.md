---
name: restack
description: >-
  Restack a stack of PRs, one branch per step with each PR based on the previous step's branch,
  after main moved, after steps were squash-merged, or after a fix to a low step. Rebases without
  checking branches out (so it works when a step is checked out in another worktree or the main
  checkout), checks the result with range-diff, force-pushes with a lease per branch, and reports a
  table of branch, old and new sha, PR, commits and mergeable. Use whenever the user asks to
  restack, rebase a stack or a chain of PRs, move a stack onto main, or fix a step in the middle of
  one (e.g. "/restack charge-discussions", "rebase the stack onto main", "step 12 needs a fix, move
  the steps above it").
argument-hint: <branch-prefix> [what changed: onto-main | merged steps | fix to step N]
---

Restack the stack under the branch prefix in `$ARGUMENTS` (branches named
`<prefix>/step-NN-<slug>`). The rest of `$ARGUMENTS` says what changed; if it does not, work it out
in step 1.

A restack rewrites shared history, so the order matters: rebase on a detached HEAD, check, push by
commit id, only then move local branches. Everything below addresses commits by sha, never by branch
name, so a branch checked out in another worktree (the user's main checkout included) cannot break
it.

## Rules

- Force-push only the open steps of this stack, only after the user has said these branches may be
  rewritten (name them), always as `--force-with-lease=<ref>:<expected-old-sha>`, one per branch.
  Never `--force`, never `--no-verify`.
- Never touch `main` or `prod`. Never use bare `git stash`: if the working tree is not clean, stop
  and ask.
- Do not chain restack commands with `&&` and do not pipe them through `tail`: a failed `git rebase`
  or `git branch -f` would be skipped or hidden and the next command would run on the wrong state.
  Run one command, read the result, then the next.

## 1. Look

```bash
git status --short # must print nothing
git fetch origin
yarn restack:list "<prefix>" --expect-commits 1
```

The table lists every PR of the stack bottom first: state, base, head sha, commits, mergeable, the
local branch's sha, and the worktree each branch is checked out in. Record each open step's **old
sha** (the `head` column) now: they are the expected values for the push leases. If the checkout you
are in is itself on a stack branch, `git switch --detach` frees it.

Decide what to do:

| Situation                                       | Recipe |
| ----------------------------------------------- | ------ |
| Main has new commits the stack is missing       | A      |
| Some steps show `MERGED` in the table           | B      |
| A step needs a change and the ones above follow | C      |

`<old-base>` is the commit the lowest open step was built on: the old main when nothing is merged,
else the old tip of the last merged step (the last line of the table). The sure way to get it is the
parent of the lowest open step's first commit, then confirm the range holds only the open steps'
commits:

```bash
git rev-parse <lowest-open-old-sha>~1      # ~N for a step with N commits
git log --oneline <old-base>..<old-top-sha>
```

## 2. Rebase (on a detached HEAD, by sha)

### A. Onto newer main

```bash
git rebase --update-refs --onto origin/main <old-base> <old-top-sha>
```

### B. Some steps were squash-merged

Their commits are on main as `(#NNNN)` (`git log origin/main --oneline --grep='(#NNNN)'` to
confirm). The merged steps' commits must not be replayed: `<old-base>` is the old tip of the last
merged step.

```bash
git rebase --update-refs --onto origin/main <old-tip-of-last-merged-step> <old-top-sha>
gh pr edit <lowest-open-pr> --base main      # only if GitHub did not retarget it; do it before the merged branch is deleted
```

### C. A fix to a low step

```bash
git switch --detach <old-step-sha>
# make the change
git add <files>
git commit --amend --no-edit                 # steps stay one commit each
git rev-parse HEAD                           # <new-step-sha>
git rebase --update-refs --onto <new-step-sha> <old-step-sha> <old-top-sha>
```

Combine with A or B by doing it first, then rebasing the result onto main.

`--update-refs` moves the local branches that are not checked out anywhere and silently leaves the
checked-out ones; either way the result is the detached HEAD. If it stops on a conflict, resolve,
`git add`, then `GIT_EDITOR=true git rebase --continue`.

The new tip of each step, bottom first, lines up one to one with the old commits:

```bash
git rev-list --reverse <old-base>..<old-top-sha>     # old commits
git rev-list --reverse origin/main..HEAD             # new commits (case B: still only the open steps)
```

A step with one commit is the commit at its position; a step with N commits ends N later.

### Known conflict: the migration list

`packages/migrations/src/run-pg-migrations.ts` lists every migration, so a step that adds one
conflicts with main adding another. Keep both sides, main's entries first, in timestamp order (the
imports and the array alike). Any other conflict: resolve it if it is mechanical, otherwise stop and
ask the user.

## 3. Check before pushing

```bash
git range-diff -s "<old-base>..<old-top-sha>" origin/main..HEAD
```

(After a fix, as in C, compare against the same old range.) Every moved commit showing `=` means the
code of each step is unchanged: run the full checks once, at the top of the stack. Any `!` is a step
whose content changed (a conflict resolution, the amended step): run the checks at each changed step
too, `git switch --detach <that step's new sha>` first.

```bash
yarn install
yarn build
yarn lint
yarn prettier:check
yarn test
```

## 4. Push by commit id

One atomic push of the open steps, one lease each, with the old sha from step 1:

```bash
git push --atomic origin \
  <new-sha-1>:refs/heads/<branch-1> <new-sha-2>:refs/heads/<branch-2> \
  --force-with-lease=refs/heads/<branch-1>:<old-sha-1> \
  --force-with-lease=refs/heads/<branch-2>:<old-sha-2>
```

A "stale info" rejection means someone pushed to that branch since step 1. Do not retry with other
values: fetch, run step 1 again and see what changed.

## 5. Local branches

Move only the local branches that are not checked out in any worktree, and only from the sha they
had (or the new one, if `--update-refs` already moved them):

```bash
git worktree list --porcelain | sed -n 's#^branch refs/heads/##p'   # branches checked out somewhere
git update-ref -m restack refs/heads/<branch> <new-sha> <old-local-sha>
```

For each branch that is checked out, leave it and tell the user it is now behind, with the exact
command and where to run it (clean working tree first, `git -C <dir> status --short` prints
nothing):

```bash
git -C <worktree-dir> reset --hard <new-sha>
```

A worktree on a detached HEAD needs nothing.

## 6. Verify and report

```bash
yarn restack:list "<prefix>" --wait --expect-commits 1
```

Every open PR must have the previous step's branch as its base (the lowest one `main`), `commits` 1,
mergeable `MERGEABLE`, and the head sha you pushed. GitHub shows stale commit counts and `UNKNOWN`
mergeability for a few seconds after a force-push. `--wait` retries only the `UNKNOWN` mergeability
(commit counts are read once, for open PRs): wait and run the command again before acting on a
count.

Report this table, then what was not done (local branches that are behind and the command for each,
checks that were skipped, conflicts and how they were resolved):

| Branch | Old sha | New sha | PR  | Commits | Mergeable |
| ------ | ------- | ------- | --- | ------- | --------- |

## Pitfalls

- `git branch -f`, `git checkout` and `git rebase --update-refs <upstream> <branch>` refuse a branch
  that is checked out in another worktree ("already used by worktree at ..."). Pass shas, stay
  detached, and push `<sha>:refs/heads/<branch>`.
- GitHub saying "PR requires rebase" after a restack below it usually only means the PR still sits
  on the old copies of its base. Check `git range-diff -s` first: it normally moves cleanly. Restack
  the steps above rather than merging main into them.
- `gh pr list --json commits` is refused on a stack this size (too many nodes). `yarn restack:list`
  reads the count from the REST API instead; use it.
- Rebasing a branch that main already contains (a merged step) replays its commits as duplicates.
  Always take `<old-base>` from the last merged step in case B.
