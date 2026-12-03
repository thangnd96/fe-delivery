## fe-delivery

- Implementation, bug-fix, refactor and Figma-driven requests (especially ones with a Jira key or a Figma URL) go through the `fe-deliver` skill.
- Delivery runs work in the current checkout, on a branch named from `jira.branch_template`. Create a git worktree only when the user asks for one; if their IDE or app manages worktrees (Orca, Paseo, …), create it there.
- Find code with the pilothify graph first (`pilothify query "<CodeIdentifiers>"`, `pilothify explain`, `pilothify affected`). Fall back to grep when a query exits 4.
- The graph follows the code: a delivery run rebuilds it in full at the start and refreshes it at its checkpoints, and pilothify's git hooks (`fe git-hooks install`, once per clone) refresh it after commits, branch switches, merges and rebases. Outside a run, run `fe graph ensure` before relying on it.
- Comments: write few, each worth reading. Comment only where a reader of the code alone would misread it or lose time (a non-obvious invariant, edge case, unit or formula, or a lasting fact the code depends on), and say it about the code as it is now. Never repeat the code or record context: tickets, specs, Figma nodes, reviews, who asked, what changed or was fixed, decision reasons, workarounds, TODO, "we". When a hook flags a comment (`[G11]`), rewrite or delete it.
- Existing comments are not requirements. Follow the spec, the ticket and the user; when a comment disagrees with them, report the conflict instead of citing the comment.
- Checks: see `.fe-delivery/profile.json` → `checks`. Run them through `fe verify` during a run.
- Never push, open an MR, or write to Jira or Figma unless the user explicitly asks.
