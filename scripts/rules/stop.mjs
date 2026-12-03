// T1 — Stop: when the active run has changes and end conditions are missing, block once per
// edit epoch (diff fingerprint) so Claude either finishes verification or says plainly that
// the run is still in progress. Never blocks twice in a row (stop_hook_active).
import { block } from '../lib/io.mjs';
import { endConditions, loadRun, refreshDiff } from '../lib/run.mjs';
import { appendEvent, readJson, writeJson } from '../lib/state.mjs';

export function onStop(input, ctx) {
  if (!ctx?.profile || !ctx.activeRunId) return null;
  const runId = ctx.activeRunId;
  const diff = refreshDiff(ctx, runId);
  if (!diff || diff.total_files === 0) return null;
  const r = loadRun(ctx, runId);
  const missing = endConditions(ctx, r);
  const state = readJson(r.h.state, {});
  if (missing.length === 0) {
    // Deliverable but still open: remind once per edit, so the run gets its report and ends.
    if (input.stop_hook_active || state.last_stop_block === diff.fingerprint) return null;
    writeJson(r.h.state, { ...state, last_stop_block: diff.fingerprint });
    appendEvent(ctx.key, runId, { type: 'stop-reminded-end' });
    return block(`run ${runId} meets its end conditions but is still open. Run \`fe run end\` (it writes the report and ends the run), or tell the user what you are still doing.`);
  }
  if (input.stop_hook_active) {
    appendEvent(ctx.key, runId, { type: 'stop-with-missing', missing });
    return null;
  }
  if (state.last_stop_block === diff.fingerprint) return null;
  writeJson(r.h.state, { ...state, last_stop_block: diff.fingerprint });
  appendEvent(ctx.key, runId, { type: 'stop-blocked', missing });
  return block(
    `run ${runId} has changes but is not deliverable yet. Missing: ${missing.join('; ')}. `
      + (ctx.profile?.checks?.ui_smoke
        ? 'Run `fe run end`: it runs the checks that lack fresh evidence, checks.ui_smoke included when the UI changed, and writes the report. '
        : 'Run `fe run end`: it runs the checks that lack fresh evidence and writes the report. Record the L2 UI check first when the UI changed '
          + '(fe-verifier, or `fe evidence add --level L2 … --status not_verified --reason …`). ')
      + 'Or tell the user clearly that the run is still in progress and what remains.',
  );
}
