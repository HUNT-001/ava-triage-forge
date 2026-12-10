// Queue consumer: does the Jira work for one event. Runs with a 900 s timeout,
// one event at a time. Every step is idempotent per (run, test, signature),
// so an at-least-once redelivery changes nothing.
import { InvocationError, InvocationErrorCode } from '@forge/events';
import { OUTCOME, nextState, planFinding, planFixes } from './core/lifecycle.js';
import {
  fixedComment, issueDescription, labels, recurrenceComment, regressionComment, summaryLine, unfixComment,
} from './core/triage.js';
import { publishSignoff } from './confluence.js';
import { getConfig } from './config.js';
import * as db from './db.js';
import * as jira from './jira.js';

const MAX_RETRIES = 5;

export async function handleFinding({ runId, testKey, finding: f }, config) {
  const known = await db.getFinding(f.sig);
  const seen = known ? await db.hasOccurrence(f.sig, runId, testKey) : false;
  let action = planFinding(runId, known, seen);
  if (action === 'duplicate') return action;

  let issueKey = known?.issueKey;
  if (action === 'create') {
    // Storage may be empty while Jira still tracks the bug.
    issueKey = await jira.findAvaIssue(config.projectKey, f.sig);
    if (issueKey) {
      action = 'recur';
      await jira.setAvaProperty(issueKey, f);
    } else {
      issueKey = await jira.createIssue({
        projectKey: config.projectKey, issueTypeId: config.issueTypeId, issueTypeName: config.issueTypeName,
        summary: summaryLine(f), description: issueDescription(f), labels: labels(f), finding: f,
      });
    }
  }
  if (action === 'recur') await jira.addComment(issueKey, recurrenceComment(f));
  if (action === 'unfix') await jira.addComment(issueKey, unfixComment(f));
  if (action === 'regress') {
    await jira.addComment(issueKey, regressionComment(f));
    await jira.reopen(issueKey).catch((e) => console.warn(`could not reopen ${issueKey}`, e.message));
  }

  await db.saveFinding(f, {
    issueKey, runId, hits: f.hits ?? f.evidence.length,
    state: nextState(action, known ?? { state: 'open' }), regressed: action === 'regress',
  });
  await db.addOccurrences(f.sig, runId, testKey, f.evidence);
  if (action === 'unfix') await db.removeFixedEvent(f.sig, runId);
  if (OUTCOME[action]) {
    await db.addEvent(f.sig, runId, OUTCOME[action]);
    await db.bumpRun(runId, OUTCOME[action]);
  }
  console.log(`run ${runId} test ${testKey} sig ${f.sig}: ${action} ${issueKey}`);
  return action;
}

export async function handleTest(test) {
  const { runId, testKey } = test;
  await db.recordTest(testKey, runId, test.passed, test);
  const prior = await db.openFindingsForTest(testKey);
  const elsewhere = new Set();
  for (const p of prior) {
    if (!test.sigs.includes(p.sig) && await db.presentElsewhere(p.sig, runId, testKey)) elsewhere.add(p.sig);
  }
  const fixes = planFixes(test, prior, elsewhere);
  for (const fx of fixes) {
    await jira.addComment(fx.issueKey, fixedComment(runId, testKey));
    await db.markFixed(fx.sig, runId);
    await db.addEvent(fx.sig, runId, 'fixed');
    await db.bumpRun(runId, 'fixed');
    console.log(`run ${runId} test ${testKey} sig ${fx.sig}: fixed ${fx.issueKey}`);
  }
  return fixes.map((fx) => fx.issueKey);
}

export async function consume(event) {
  const body = event.body || {};
  const retries = event.retryContext?.retryCount ?? 0;
  try {
    const config = await getConfig();
    if (!config.projectKey) throw new Error('not configured');
    await db.ensureSchema();
    if (body.kind === 'finding') await handleFinding(body, config);
    else if (body.kind === 'test') await handleTest(body);
    else return console.warn('unknown event kind', body.kind);
    // The queue does not keep order, so no event is known to be the run's
    // last: rewrite the page after each one.
    await publishSignoff(body.runId, config).catch((e) => {
      if (e instanceof jira.RateLimited) throw e;
      console.warn(`run ${body.runId}: no sign-off page`, e.message);
    });
  } catch (e) {
    if (e instanceof jira.RateLimited && retries < MAX_RETRIES) {
      console.warn(`rate limited, retry ${retries + 1} in ${e.retryAfter}s`);
      return new InvocationError({ retryAfter: e.retryAfter, retryReason: InvocationErrorCode.FUNCTION_UPSTREAM_RATE_LIMITED });
    }
    console.error(`event ${body.kind} run ${body.runId} failed (attempt ${retries + 1})`, e);
    if (retries < MAX_RETRIES) {
      return new InvocationError({ retryAfter: 30 * (retries + 1), retryReason: InvocationErrorCode.FUNCTION_RETRY_REQUEST });
    }
    throw e;
  }
}
