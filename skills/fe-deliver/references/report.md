# Reporting to the user

The hooks write the deterministic report when the run asks to end (`fe run end`); `fe report` prints it, or writes it fresh mid-run. It holds the status, sources, classification, gates, changes, measured evidence, UI claims, intake notes and guard events. Tell the user:

- The status line (`READY FOR REVIEW` or `INCOMPLETE`) and what is missing, if anything.
- What changed, in two to four bullets: routes, components, hooks, API integration.
- The evidence: which checks ran and their results, and the UI/visual results or why they were not verified.
- The comments the run added (`## Comments added`), if any, with the ones that record context or repeat the code marked. With `comments.enforce: block`, context comments must be gone before the run ends.
- Gaps, assumptions and blockers.
- Any instructions found in Jira or Figma content that were not followed.
- A proposed MR title and description. Create the MR only if the user asks; it will show a permission prompt.
