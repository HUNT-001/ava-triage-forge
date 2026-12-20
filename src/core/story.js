// The demo story: three runs that walk one set of bugs through its life.
//   1. found     the sample reports fail            -> new issues, sign-off blocked
//   2. fixed     the same tests run clean           -> findings fixed, sign-off clear
//   3. regressed the sample reports fail again      -> regressed, sign-off blocked
// Each press of the button plays the next step, then starts over. Pure: no Forge calls.

export const STORY_STEPS = [
  { n: 1, label: 'Step 1: bugs found', hint: 'the tests fail and new issues open' },
  { n: 2, label: 'Step 2: fix shipped', hint: 'the same tests pass, so the findings are fixed' },
  { n: 3, label: 'Step 3: regression', hint: 'the tests fail again and the findings regress' },
];

const RUN_PREFIX = /^sample-story-([123])-/;

export const storyRunId = (n, stamp) => `sample-story-${n}-${stamp}`;

// The step to play next, from the newest run first. Anything but a story run
// as the latest one starts the story from step 1.
export function nextStep(runs = []) {
  const m = RUN_PREFIX.exec(String(runs[0]?.run_id ?? ''));
  return m ? (Number(m[1]) % STORY_STEPS.length) + 1 : 1;
}

// The same test, run to the end with nothing left to report.
export const cleanReport = (r) => ({
  ...r,
  passed: true,
  status: 'passed',
  mismatches: [],
  ava_bugs: [],
  stats: { ...(r.stats || {}), total_mismatches: 0 },
});

export const storyReports = (n, samples) => (n === 2 ? samples.map(cleanReport) : samples);
