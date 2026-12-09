// Wait before retrying a rate-limited Jira call: Retry-After when Jira sends
// it (capped at 60 s), else 1, 2, 4 s with +/-25% jitter.
export function backoffSeconds(attempt, retryAfterHeader, rand = Math.random) {
  const ra = Number(retryAfterHeader);
  if (retryAfterHeader !== null && retryAfterHeader !== undefined && Number.isFinite(ra) && ra > 0) return Math.min(ra, 60);
  return 2 ** attempt * (0.75 + rand() * 0.5);
}
