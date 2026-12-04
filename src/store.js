// Forge KVS layout
//   sig:<signature>  -> { sig, issueKey, type, field, mnemonic, hits, runs[], recent[], repro }
//   issue:<KEY>      -> <signature>
//   run:<runId>      -> { runId, receivedAt, created[], recurring[] }
import { kvs, WhereConditions } from '@forge/kvs';

const MAX_RUNS = 50;
const MAX_RECENT = 5;

export const getSig = (sig) => kvs.get(`sig:${sig}`);
export const sigForIssue = (issueKey) => kvs.get(`issue:${issueKey.toUpperCase()}`);
export const getRun = (runId) => kvs.get(`run:${runId}`);
export const putRun = (run) => kvs.set(`run:${run.runId}`, run);

export async function knownSignatures(sigs) {
  const known = new Map();
  for (const s of sigs) {
    const rec = await getSig(s);
    if (rec) known.set(s, rec);
  }
  return known;
}

export async function recordFinding(f, issueKey, prev) {
  const runId = f.evidence[0].runId;
  const runs = [...new Set([...(prev?.runs || []), runId])].slice(-MAX_RUNS);
  const rec = {
    sig: f.sig, issueKey, type: f.type, field: f.field, mnemonic: f.mnemonic,
    hits: (prev?.hits || 0) + f.evidence.length,
    runs,
    recent: [...f.evidence, ...(prev?.recent || [])].slice(0, MAX_RECENT),
    repro: f.evidence[0].repro || prev?.repro || null,
  };
  await kvs.set(`sig:${f.sig}`, rec);
  await kvs.set(`issue:${issueKey.toUpperCase()}`, f.sig);
  return rec;
}

export async function allSignatures(limit = 100) {
  const out = await kvs.query().where('key', WhereConditions.beginsWith('sig:')).limit(limit).getMany();
  return (out.results || []).map((r) => r.value);
}
