// One read of everything a sign-off needs, shared by the Confluence page, the
// "AVA sign-off" macro and the ava-signoff-status action.
import { parseStoredCi } from './core/ci.js';
import { runStatus } from './core/signoff.js';
import * as db from './db.js';

// A run's data, or null if there is no such run. No runId means the latest.
export async function signoffData(runId) {
  await db.ensureSchema();
  const [latest] = await db.recentRuns(1);
  const run = runId ? await db.getRun(runId) : latest;
  if (!run) return null;
  const [groups, all, tests] = await Promise.all([db.runFindings(run.run_id), db.allFindings(1000), db.allTests()]);
  const full = (rows) => rows.map((r) => all.find((f) => f.sig === r.sig)).filter(Boolean);
  return {
    run,
    latestRunId: latest.run_id,
    groups: Object.fromEntries(Object.entries(groups).map(([k, rows]) => [k, full(rows)])),
    open: all.filter((f) => f.state !== 'fixed'),
    tests,
  };
}

export async function signoffStatus(runId) {
  const data = await signoffData(runId);
  return data && runStatus({ ...data, ci: parseStoredCi(data.run.ci_json) });
}
