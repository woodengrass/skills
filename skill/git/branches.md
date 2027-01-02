# Branches

## Starting work

- If you are on the main branch with work to do, create a branch first:
  `git switch -c <type>/<short-description>`, for example `fix/login-redirect`.
  Any name that says what the work is will do.
- Start from an up-to-date main: `git fetch origin` and branch from
  `origin/main` (or the repository's default branch).
- If the working tree has changes you did not make, leave them alone and keep
  them out of your commits.

## Keeping up with main

- Bring in new main commits with `git fetch origin` then
  `git rebase origin/main` while the branch is only yours and unpushed, or
  `git merge origin/main` once it is pushed and someone else may have it.
- Rebase or merge only when you need something from main or main conflicts
  with your change. Every update restarts CI.

## Conflicts

- Read both sides before choosing. Keep what each side meant, not just one
  side's text: a conflict usually means main changed something your change
  depends on.
- After resolving, run the checks for the touched code before continuing.
- If the right result depends on a decision only the user can make, stop and
  report the conflict with both versions.

## Finishing

As soon as a pull request is merged or an experiment is abandoned, remove its
worktree and local branch in the same session. Do not leave them for later.

1. Check `git status --porcelain --ignored` in the worktree. Move notes and
   evidence worth keeping to `.agent/` in the main checkout; build output
   can go.
2. For an abandoned experiment, first write down what was tried, the result,
   and the last commit id. Keep the conclusion, not the worktree.
3. Run `git worktree remove <path>` without `--force`. If git refuses, there
   are uncommitted changes: commit or discard your own, and ask the user about
   anyone else's.
4. Run `git branch -d <branch>`. Git refuses after a squash merge and for an
   abandoned branch. Use `-D` only when `gh pr view <branch>` shows the pull
   request merged at the branch's current commit, or when the user agreed to
   abandon the work.

Before creating a worktree, run `git worktree list` and finish any of your own
that are already merged or abandoned.
