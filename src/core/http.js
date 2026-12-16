// The ingest web trigger's request handling, with its collaborators passed in
// so the status codes can be tested without Forge. Pure.
import { TriageError } from './triage.js';

const reply = (statusCode, obj) => ({
  statusCode,
  headers: { 'Content-Type': ['application/json'] },
  body: JSON.stringify(obj),
});

// Web trigger headers and query parameters arrive as arrays of values.
const first = (bag, name) => {
  if (!bag) return undefined;
  const v = bag[name] ?? bag[name.toLowerCase()];
  return Array.isArray(v) ? v[0] : v;
};

// POST <webtrigger-url>?run=<runId>   header x-ava-token, body = bug_report.json
// Validates and enqueues, then answers 202; the consumer does the Jira work.
export async function handleIngest(request, { checkToken, ingestReport, log = console }) {
  try {
    if (request.method && request.method !== 'POST') return reply(405, { error: 'POST a bug_report.json' });
    if (!(await checkToken(first(request.headers, 'x-ava-token')))) {
      return reply(401, { error: 'missing or wrong x-ava-token' });
    }
    const runId = first(request.queryParameters, 'run') || undefined;
    const out = await ingestReport(request.body, runId);
    return reply(202, { ...out, status: 'queued' });
  } catch (e) {
    if (e instanceof TriageError) return reply(e.status, { error: e.message });
    log.error('ingest failed', e);
    return reply(500, { error: 'ingest failed; see forge logs' });
  }
}
