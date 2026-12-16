// CI provenance: where a report came from. Pure; no Forge calls here.
//
// A report may carry an optional top-level `ci` object. Everything in it is
// untrusted input from the pipeline, so it is validated and size-limited, and
// links are built only from documented URL patterns and only when every
// field the pattern needs is present. Nothing is ever guessed or filled in.

export const PROVIDERS = ['bitbucket', 'github'];
export const MAX_CI_BYTES = 2048;

const TEXT = /^[\w.\-/ +@#:()[\]]+$/;
const FIELDS = {
  provider: { max: 16, re: /^[a-z]+$/ },
  workspace: { max: 100, re: /^[\w.-]+$/ },
  repo_full_name: { max: 200, re: /^[\w.-]+\/[\w.-]+$/ },
  commit: { max: 64, re: /^[0-9a-f]{7,64}$/i },
  branch: { max: 250, re: TEXT },
  pr_id: { max: 12, re: /^\d+$/ },
  // Bitbucket writes the pipeline uuid with braces; GitHub puts its run id here.
  pipeline_uuid: { max: 64, re: /^[{}\w-]+$/ },
  build_number: { max: 12, re: /^\d+$/ },
};

// Returns a clean ci object, or null when the report has none (or only empty
// values). Throws a TriageError-shaped error (status 400) for anything else.
export function parseCi(raw, fail) {
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'object' || Array.isArray(raw)) throw fail('ci must be an object');
  if (Buffer.byteLength(JSON.stringify(raw)) > MAX_CI_BYTES * 4) throw fail('ci is too large');
  const out = {};
  for (const [key, spec] of Object.entries(FIELDS)) {
    let v = raw[key];
    if (v === undefined || v === null || v === '') continue;
    if (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0) v = String(v);
    if (typeof v !== 'string') throw fail(`ci.${key} must be a string`);
    if (v.length > spec.max) throw fail(`ci.${key} is longer than ${spec.max} characters`);
    if (!spec.re.test(v)) throw fail(`ci.${key} has characters that are not allowed`);
    out[key] = v;
  }
  if (!Object.keys(out).length) return null;
  // Git forbids '..' in a ref name; here it would only steer a link elsewhere.
  if (out.branch && out.branch.split('/').some((p) => p === '..' || p === '.')) {
    throw fail('ci.branch has characters that are not allowed');
  }
  if (out.provider && !PROVIDERS.includes(out.provider)) {
    throw fail(`ci.provider must be one of ${PROVIDERS.join(', ')}`);
  }
  if (Buffer.byteLength(JSON.stringify(out)) > MAX_CI_BYTES) throw fail('ci is too large');
  return out;
}

const seg = encodeURIComponent;

// Links from the documented patterns of each provider:
//   Bitbucket Cloud  https://bitbucket.org/<workspace>/<repo>/commits/<hash>
//                    .../pull-requests/<id>   .../branch/<name>
//                    (the REST API docs show these three; I found no documented URL
//                    for a pipeline result page, so the build number is shown
//                    without a link)
//   GitHub           https://github.com/<owner>/<repo>/commit/<sha>
//                    .../actions/runs/<run id>   .../pull/<id>   .../tree/<ref>
// Each link needs the provider and repo_full_name plus its own field;
// a missing field omits that link and nothing else.
export function ciLinks(ci) {
  if (!ci || !ci.repo_full_name) return {};
  const [owner, repo] = ci.repo_full_name.split('/');
  const links = {};
  if (ci.provider === 'bitbucket') {
    const base = `https://bitbucket.org/${seg(owner)}/${seg(repo)}`;
    if (ci.commit) links.commit = `${base}/commits/${seg(ci.commit)}`;
    if (ci.pr_id) links.pr = `${base}/pull-requests/${seg(ci.pr_id)}`;
    if (ci.branch) links.branch = `${base}/branch/${ci.branch.split('/').map(seg).join('/')}`;
  } else if (ci.provider === 'github') {
    const base = `https://github.com/${seg(owner)}/${seg(repo)}`;
    if (ci.commit) links.commit = `${base}/commit/${seg(ci.commit)}`;
    if (ci.pipeline_uuid && /^\d+$/.test(ci.pipeline_uuid)) links.pipeline = `${base}/actions/runs/${seg(ci.pipeline_uuid)}`;
    if (ci.pr_id) links.pr = `${base}/pull/${seg(ci.pr_id)}`;
    if (ci.branch) links.branch = `${base}/tree/${ci.branch.split('/').map(seg).join('/')}`;
  }
  return links;
}

const PROVIDER_NAME = { bitbucket: 'Bitbucket Pipelines', github: 'GitHub Actions' };
export const shortCommit = (c) => (c ? c.slice(0, 8) : null);

// Display rows in reading order: [{ label, text, href? }], only fields that exist.
export function ciRows(ci) {
  if (!ci) return [];
  const links = ciLinks(ci);
  const rows = [];
  if (ci.provider) rows.push({ label: 'CI', text: PROVIDER_NAME[ci.provider] });
  if (ci.repo_full_name) rows.push({ label: 'Repository', text: ci.repo_full_name });
  else if (ci.workspace) rows.push({ label: 'Workspace', text: ci.workspace });
  if (ci.commit) rows.push({ label: 'Commit', text: shortCommit(ci.commit), href: links.commit });
  if (ci.branch) rows.push({ label: 'Branch', text: ci.branch, href: links.branch });
  if (ci.pr_id) rows.push({ label: 'Pull request', text: `#${ci.pr_id}`, href: links.pr });
  if (ci.build_number) rows.push({ label: 'Pipeline', text: `#${ci.build_number}`, href: links.pipeline });
  else if (ci.pipeline_uuid) rows.push({ label: 'Pipeline', text: ci.pipeline_uuid, href: links.pipeline });
  return rows;
}

// One line for comments and the sidebar: "Bitbucket Pipelines · acme/chip · 1a2b3c4d · #42".
export const ciSummary = (ci) => ciRows(ci).map((r) => r.text).join(' · ');

export function parseStoredCi(json) {
  try { return json ? JSON.parse(json) : null; } catch { return null; }
}
