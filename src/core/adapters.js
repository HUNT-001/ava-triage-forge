// Other test reports, turned into the shape triage already understands, so the
// same dedup, lifecycle, Jira and Confluence code runs for any CI. Pure.
//   - JUnit XML (pytest --junitxml, Maven/Gradle, Jest, Go, cocotb, ...)
//   - JSON: { suite?, tests: [{ name, suite?, status, message?, repro? }] }
// A failing test becomes one finding: type TESTFAIL (or TESTERROR), field =
// class or suite, subject = test name. AVA's own reports never come here.
import { TriageError } from './triage-error.js';

export const MAX_FAILING = 500;

const ENTITIES = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const decode = (s) => String(s ?? '').replace(/&(#x[0-9a-f]+|#\d+|lt|gt|amp|quot|apos);/gi, (m, e) => {
  if (e[0] === '#') {
    const code = e[1].toLowerCase() === 'x' ? Number.parseInt(e.slice(2), 16) : Number.parseInt(e.slice(1), 10);
    return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : '';
  }
  return ENTITIES[e.toLowerCase()] ?? m;
});

function attrs(s) {
  const out = {};
  for (const m of String(s).matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) out[m[1]] = decode(m[2] ?? m[3]);
  return out;
}

// The text of an element body: CDATA kept as is, tags dropped.
const bodyText = (s) => decode(String(s ?? '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, (_, c) => c.replace(/[<>&]/g, (ch) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[ch])).replace(/<[^>]*>/g, '')).trim();

const cleanName = (s) => String(s ?? '').trim().replace(/\s+/g, '_').slice(0, 80) || 'unnamed';
const oneLine = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

export const looksLikeXml = (body) => /^\s*(<\?xml[^>]*\?>\s*)?(<!--[\s\S]*?-->\s*)*<(testsuites?|testsuite)\b/i.test(body);

export function fromJunit(xml) {
  const src = xml.replace(/<!--[\s\S]*?-->/g, '');
  const suites = [...src.matchAll(/<testsuite\b([^>]*)>/gi)].map((m) => attrs(m[1]).name).filter(Boolean);
  const root = /<testsuites\b([^>]*)>/i.exec(src);
  const suite = suites[0] || (root && attrs(root[1]).name) || 'junit';
  const cases = [...src.matchAll(/<testcase\b([^>]*?)(?:\/>|>([\s\S]*?)<\/testcase>)/gi)];
  if (!cases.length) throw new TriageError('no <testcase> elements in the JUnit report');
  const tests = cases.map((m) => {
    const a = attrs(m[1]);
    const inner = m[2] || '';
    const bad = /<(failure|error)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/\1>)/i.exec(inner);
    const skipped = /<skipped\b/i.test(inner);
    const status = bad ? (bad[1].toLowerCase() === 'error' ? 'error' : 'failed') : skipped ? 'skipped' : 'passed';
    const ba = bad ? attrs(bad[2]) : {};
    const message = bad ? [ba.message, ba.type, bodyText(bad[3])].filter(Boolean).join(': ') : '';
    return { name: a.name, suite: a.classname || suite, status, message };
  });
  return fromTests(tests, suite, 'junit');
}

export function fromTestsJson(d) {
  const tests = d.tests.filter((t) => t && typeof t === 'object').map((t) => ({
    name: t.name, suite: t.suite || t.classname || d.suite, status: String(t.status || '').toLowerCase(),
    message: t.message || '', repro: t.repro,
  }));
  if (!tests.length) throw new TriageError('"tests" is empty');
  for (const t of tests) {
    if (typeof t.name !== 'string' || !t.name) throw new TriageError('every test needs a "name"');
    if (!['passed', 'pass', 'ok', 'failed', 'fail', 'error', 'skipped', 'skip'].includes(t.status)) {
      throw new TriageError(`test "${t.name}": status must be passed, failed, error or skipped`);
    }
    t.status = t.status.startsWith('p') || t.status === 'ok' ? 'passed' : t.status.startsWith('s') ? 'skipped' : t.status === 'error' ? 'error' : 'failed';
  }
  return fromTests(tests, typeof d.suite === 'string' && d.suite ? d.suite : 'tests', 'json', d.repro);
}

function fromTests(tests, suite, via, repro) {
  const failing = tests.filter((t) => t.status === 'failed' || t.status === 'error');
  const ran = tests.filter((t) => t.status !== 'skipped').length;
  const incomplete = [];
  if (!ran) incomplete.push('every test was skipped');
  if (failing.length > MAX_FAILING) incomplete.push(`more than ${MAX_FAILING} failing tests, the rest were not read`);
  const passed = failing.length === 0;
  return {
    status: passed ? 'passed' : 'failed', passed,
    // testKey() hashes reprocmd and rtl_log: one suite is one test.
    rtl_log: cleanName(suite), reprocmd: via, comparator_repro_cmd: repro || null,
    ...(incomplete.length ? { incomplete_reasons: incomplete } : {}),
    mismatches: failing.slice(0, MAX_FAILING).map((t) => ({
      mismatch_type: t.status === 'error' ? 'TESTERROR' : 'TESTFAIL',
      differing_field: cleanName(t.suite),
      subject: cleanName(t.name),
      description: oneLine(t.message, 500) || `${t.name} ${t.status === 'error' ? 'raised an error' : 'failed'}`,
      rtl_value: t.status === 'error' ? 'error' : 'failed', iss_value: 'passed',
      repro_cmd: t.repro || null,
    })),
  };
}

// The report object when the body is a foreign format, or null for AVA's.
export function foreignReport(body) {
  if (looksLikeXml(body)) return fromJunit(body);
  const t = body.trimStart();
  if (t[0] !== '{') return null;
  let d;
  try { d = JSON.parse(body); } catch { return null; }
  if (d && !Array.isArray(d) && Array.isArray(d.tests) && d.mismatches === undefined) return fromTestsJson(d);
  return null;
}
