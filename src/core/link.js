// The one write tool: link two AVA bugs the agent thinks share a root cause.
// Pure orchestration with injected Jira/DB calls, so it is testable. The Jira
// call runs as the invoking user, never as the app, so Jira permissions decide.

export const ISSUE_KEY_RE = /^[A-Z][A-Z0-9_]{1,19}-\d{1,9}$/;
export const MAX_REASON = 300;

const clean = (v) => String(v ?? '').trim().toUpperCase();

export const linkComment = (reason) => ({
  version: 1,
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text: `[AVA Triage] Linked as related by an agent request. Reason: ${reason}` }] }],
});

// deps: canSee(key) -> bool, finding(key) -> stored finding or null,
//       link(a, b, comment) -> { created } (throws with .status on a Jira refusal)
export async function linkBugs(payload, { canSee, finding, link }) {
  const a = clean(payload?.issueKey);
  const b = clean(payload?.relatedKey);
  const reason = String(payload?.reason ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_REASON);
  if (!ISSUE_KEY_RE.test(a) || !ISSUE_KEY_RE.test(b)) return 'Give me two Jira issue keys, for example AVA-1 and AVA-2.';
  if (a === b) return 'Those are the same issue. Give me two different AVA bugs.';
  if (reason.length < 5) return 'Say why they are related (a short reason, for example "same write-back path"), so the link means something.';
  if (!(await canSee(a)) || !(await canSee(b))) return 'You do not have access to one of these issues in Jira, so I did not link anything.';
  const [fa, fb] = await Promise.all([finding(a), finding(b)]);
  if (!fa || !fb) return `Only bugs created by AVA Triage can be linked here, and ${!fa ? a : b} is not one. Nothing was changed.`;
  try {
    const { created } = await link(a, b, linkComment(reason));
    return created
      ? `Linked ${a} and ${b} as related, with your reason recorded as a comment on ${a}.`
      : `${a} and ${b} were already linked, so nothing changed.`;
  } catch (e) {
    if (e?.status === 403 || e?.status === 401) return `Jira does not let you link ${a} and ${b} (you need permission to link issues). Nothing was changed.`;
    throw e;
  }
}
