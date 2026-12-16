// The ingest web trigger's request handling, with its collaborators passed in
// so the status codes can be tested without Forge. Pure.
import { RUN_ID_RE, TriageError } from './triage.js';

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
// GET  <webtrigger-url>?run=<runId>   header x-ava-token
// Read-only: the stored status of that one run, 404 if there is none.
export async function handleIngest(request, { checkToken, ingestReport, runStatus, log = console }) {
  try {
    const method = request.method || 'POST';
    if (method !== 'POST' && method !== 'GET') {
      return reply(405, { error: 'POST a bug_report.json, or GET ?run=<run id> for its status' });
    }
    // The same check for both: nothing about a run is said before it passes.
    if (!(await checkToken(first(request.headers, 'x-ava-token')))) {
      return reply(401, { error: 'missing or wrong x-ava-token' });
    }
    if (method === 'GET') {
      const wanted = first(request.queryParameters, 'run');
      if (!wanted || !RUN_ID_RE.test(wanted)) return reply(400, { error: 'GET needs ?run=<run id>' });
      const status = await runStatus(wanted);
      return status ? reply(200, status) : reply(404, { error: 'unknown run' });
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
