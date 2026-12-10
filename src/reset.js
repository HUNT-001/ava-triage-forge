// "Reset demo data": forget every run and finding, keep settings and the token.
// Jira issues are not deleted. They are detached (the `ava` property and the
// signature label are removed) so the next run opens fresh ones instead of
// matching them again.
import * as db from './db.js';
import * as jira from './jira.js';

// Resolvers are cut off after 25 s: stop early and let the admin continue.
const BUDGET_MS = 18_000;

export async function resetDemoData() {
  const start = Date.now();
  await db.ensureSchema();
  const findings = await db.allFindings(1000);
  let detached = 0;
  for (const f of findings) {
    if (Date.now() - start > BUDGET_MS) return { done: false, detached, remaining: findings.length - detached };
    await jira.detachAvaIssue(f.issueKey, f.sig);
    await db.deleteFinding(f.sig);
    detached++;
  }
  await db.clearRuns();
  console.log(`demo data reset: ${detached} issue(s) detached`);
  return { done: true, detached, remaining: 0 };
}
