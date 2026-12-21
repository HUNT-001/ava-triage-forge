// Jira workflow validators: block a transition while AVA bugs are still broken.
// A validator that fails to read its data lets the transition through, so a problem with
// the app never locks a team out of its own workflow; the failure is logged.
import { gateVerdict } from './core/gate.js';
import * as db from './db.js';

async function check(mode) {
  try {
    await db.ensureSchema();
    const { result, errorMessage } = gateVerdict(await db.blockingFindings(), mode);
    return result ? { result: true } : { result: false, errorMessage };
  } catch (e) {
    console.warn('AVA gate could not read findings, allowing the transition:', e.message);
    return { result: true };
  }
}

export const noRegressions = () => check('regressed');
export const signedOff = () => check('signoff');
