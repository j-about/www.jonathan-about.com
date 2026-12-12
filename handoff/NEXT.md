# Handoff: resume plan

This branch is a working backup. It never goes to `master`. The integration head is this commit's
parent (`e265e24`, 39 commits on `master` at `a4e951a`); the `handoff/` folder holds the review
results, drafts and helper scripts from the scratchpad. Files with a `.txt` suffix are scripts and
data files renamed so that the repository tools ignore them; drop the suffix to use them.

## Restore in a fresh container

1. `git fetch origin claude/sweet-archimedes-21rpg4`
2. `git branch integrate/final FETCH_HEAD~1` (the code to review, without `handoff/`)
3. Copy `handoff/` into the scratchpad and strip the `.txt` suffixes.
4. Start Docker (see the daemon command in the session notes), then `pnpm install --offline` or
   `pnpm install` in each worktree.

## Remaining steps, in order

1. Seventh independent review of `47b93cb..e265e24`: build the `:rev7` images, create the
   `wt-rev7` worktree detached at `e265e24`, run `final-review6-workflow.js` with
   `{repo, head: "e265e24"}`. Its areas: gate focus, history and scroll, tests and docs (including
   the WebKit flake in `e2e/command-line.spec.ts`, "cd, cat, whoami, contact and legal open
   pages"), engineering.
2. Fix each finding through verified lanes, or record it with its reason.
3. Full verification on the final head (`fullverify-ci.sh`).
4. Measurement commit (`final-fix/workflow-measure2.js`, `base` = final code commit).
5. `docs/PROGRESS.md` commit: review drafts T, C, D, E (fill E's resolutions from
   `final6-finding-status.json`), the seventh review, decisions, open questions in French, DoD
   rows, verification log.
6. Fast-forward `master`, run `static-final.sh`, push `master`, watch CI and CodeQL.
7. Clean up stacks, images, worktrees and local branches.
8. Final message to Jonathan in French (`final-message-fr.md`).
