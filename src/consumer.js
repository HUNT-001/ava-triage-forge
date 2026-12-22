// Queue consumer: does the Jira work for one event. Runs with a 900 s timeout,
// one event at a time. Every step is idempotent per (run, test, signature),
// so an at-least-once redelivery changes nothing.
import { InvocationError, InvocationErrorCode } from '@forge/events';
import { OUTCOME, eventKey, nextState, planFinding, planFixes } from './core/lifecycle.js';
import {
  fixedComment, historyLine, issueDescription, labels, recurrenceComment, regressionComment, summaryLine,
  unfixComment,
} from './core/triage.js';
import { publishSignoff } from './confluence.js';
import { getConfig } from './config.js';
import * as realDb from './db.js';
import * as realJira from './jira.js';

// The Forge-facing pieces, replaceable so the whole lifecycle runs under
// `node --test` against in-memory fakes.
export const realDeps = { db: realDb, jira: realJira, publishSignoff, getConfig };

const MAX_RETRIES = 5;

export async function handleFinding({ runId, testKey, finding: f, ci = null }, config, { db, jira } = realDeps) {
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
      await jira.setAvaProperty(issueKey, f, ci);
    } else {
      issueKey = await jira.createIssue({
        projectKey: config.projectKey, issueTypeId: config.issueTypeId, issueTypeName: config.issueTypeName,
        summary: summaryLine(f), description: issueDescription(f, ci), labels: labels(f), finding: f, ci,
      });
    }
  }
  const history = () => historyLine(known, f);
  if (action === 'recur') await jira.addComment(issueKey, recurrenceComment(f, ci, history()));
  if (action === 'unfix') await jira.addComment(issueKey, unfixComment(f, ci, history()));
  if (action === 'regress') {
    const before = (await db.eventsForSig(f.sig)).filter((e) => e.kind === 'regressed').length;
    await jira.addComment(issueKey, regressionComment(f, ci, historyLine(known, f, before)));
    await jira.reopen(issueKey).catch((e) => console.warn(`could not reopen ${issueKey}`, e.message));
  }
  // The property keeps the latest build the bug was seen in.
  if (ci && ['recur', 'occurrence', 'regress', 'unfix'].includes(action)) {
    await jira.setAvaProperty(issueKey, f, ci).catch((e) => console.warn(`could not update the ava property of ${issueKey}`, e.message));
  }

  await db.saveFinding(f, {
    issueKey, runId, hits: f.hits ?? f.evidence.length,
    state: nextState(action, known ?? { state: 'open' }), regressed: action === 'regress',
  });
  await db.addOccurrences(f.sig, runId, testKey, f.evidence, ci);
  if (action === 'unfix') await db.removeFixedEvent(f.sig, runId);
  if (OUTCOME[action]) {
    await db.addEvent(f.sig, runId, OUTCOME[action]);
    await db.bumpRun(runId, OUTCOME[action]);
  }
  console.log(`run ${runId} test ${testKey} sig ${f.sig}: ${action} ${issueKey}`);
  return action;
}

export async function handleTest(test, { db, jira } = realDeps, config = {}) {
  const { runId, testKey, ci = null } = test;
  await db.recordTest(testKey, runId, test.passed, test);
  const prior = await db.openFindingsForTest(testKey);
  const elsewhere = new Set();
  for (const p of prior) {
    if (!test.sigs.includes(p.sig) && await db.presentElsewhere(p.sig, runId, testKey)) elsewhere.add(p.sig);
  }
  const fixes = planFixes(test, prior, elsewhere);
  for (const fx of fixes) {
    await jira.addComment(fx.issueKey, fixedComment(runId, testKey, ci));
    await db.markFixed(fx.sig, runId);
    await db.addEvent(fx.sig, runId, 'fixed');
    await db.bumpRun(runId, 'fixed');
    // Off unless an admin turned it on. The state is saved first, so a gate on
    // the Done transition sees the bug as fixed. A refusal never fails the run.
    if (config.autoClose) {
      const to = await jira.resolve(fx.issueKey).catch((e) => console.warn(`could not close ${fx.issueKey}`, e.message));
      if (to) console.info(`${fx.issueKey} moved to ${to}`);
    }
    console.log(`run ${runId} test ${testKey} sig ${fx.sig}: fixed ${fx.issueKey}`);
  }
  return fixes.map((fx) => fx.issueKey);
}

// After an event: write the run's Confluence page, but only once every event
// of every report posted for the run is done, and only if something changed
// since the last write. The queue does not keep order, so "last" is a count,
// not a position. Writing the page is an upsert, so a repeat is harmless.
export async function finishEvent(body, config, deps = realDeps) {
  const { db, jira, publishSignoff: publish } = deps;
  await db.markEventDone(body.runId, body.testKey, eventKey(body));
  if (!(await db.pageDue(body.runId))) return false;
  try {
    const pageId = await publish(body.runId, config);
    if (pageId) await db.clearPageDirty(body.runId);
    return Boolean(pageId);
  } catch (e) {
    // The page stays marked as changed, so a redelivery writes it. Retry what may
    // pass (rate limits, 5xx, network, database); a 4xx (space deleted, no
    // access, Confluence not installed) will not, and must not block Jira.
    if (!(e.status >= 400 && e.status < 500)) throw e;
    console.warn(`run ${body.runId}: no sign-off page`, e.message);
    return false;
  }
}

export async function processEvent(body, deps = realDeps) {
  const config = await deps.getConfig();
  if (!config.projectKey) throw new Error('not configured');
  await deps.db.ensureSchema();
  if (body.kind === 'finding') await handleFinding(body, config, deps);
  else if (body.kind === 'test') await handleTest(body, deps, config);
  else return console.warn('unknown event kind', body.kind);
  await finishEvent(body, config, deps);
}

export async function consume(event) {
  const body = event.body || {};
  const retries = event.retryContext?.retryCount ?? 0;
  try {
    await processEvent(body);
  } catch (e) {
    if (e instanceof realJira.RateLimited && retries < MAX_RETRIES) {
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
