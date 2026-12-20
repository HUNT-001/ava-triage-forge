// AGENT_D reports in fixtures/, bundled for "Load sample run". The mulh report is
// the mul report with one more multiplier bug, so find-similar has a real candidate.
import mem from '../fixtures/bug_report_mem.json';
import reg from '../fixtures/bug_report_reg.json';
import regMulh from '../fixtures/bug_report_reg_mulh.json';
import trap from '../fixtures/bug_report_trap.json';

export const SAMPLE_REPORTS = [reg, regMulh, mem, trap];
