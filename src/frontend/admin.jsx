import React, { useEffect, useRef, useState } from 'react';
import ForgeReconciler, {
  BarChart, Box, Button, CodeBlock, DonutChart, DynamicTable, EmptyState, Heading, Inline, Label, Link, Lozenge, ProgressTracker, SectionMessage, Select, Spinner, Stack,
  StackBarChart, Tab, TabList, TabPanel, Tabs, Text, Toggle, useProductContext,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import { STORY_STEPS, nextStep } from '../core/story.js';
import { filterPath } from '../core/filters.js';
import { POLL_MS, checklist, formatTime, issueSearchPath, readiness, sendSnippets, shouldPoll } from '../core/admin.js';

const projectOption = (p) => ({ label: `${p.name} (${p.key})`, value: p.key });
const spaceOption = (s) => ({ label: `${s.name} (${s.key})`, value: s.id, space: s });

function Section({ title, children }) {
  return (
    <Box padding="space.200" xcss={{ borderColor: 'color.border', borderWidth: 'border.width', borderStyle: 'solid', borderRadius: 'border.radius' }}>
      <Stack space="space.150">
        <Heading as="h3">{title}</Heading>
        {children}
      </Stack>
    </Box>
  );
}

const MAX_ISSUE_LINKS = 6;
const RUN_STATUS = { passed: 'success', failed: 'removed' };

// A count that stands out only when it is not zero.
const count = (n, appearance) => (Number(n) > 0 ? <Lozenge appearance={appearance} isBold>{String(n)}</Lozenge> : <Text>0</Text>);

function Checklist({ items }) {
  const left = items.filter((i) => !i.done && !i.optional).length;
  return (
    <Section title={left ? `Setup: ${left} step(s) left` : 'Setup complete'}>
      {items.map((i) => (
        <Inline key={i.id} space="space.100" alignBlock="center">
          <Lozenge appearance={i.done ? 'success' : i.optional ? 'default' : 'moved'}>
            {i.done ? 'Done' : i.optional ? 'Optional' : 'To do'}
          </Lozenge>
          <Text>{i.label}</Text>
        </Inline>
      ))}
    </Section>
  );
}

function RunIssues({ keys }) {
  if (!keys.length) return <Text>-</Text>;
  return (
    <Inline space="space.100" shouldWrap>
      {keys.slice(0, MAX_ISSUE_LINKS).map((k) => <Link key={k} href={`/browse/${k}`} openNewTab>{k}</Link>)}
      {keys.length > MAX_ISSUE_LINKS && (
        <Link href={issueSearchPath(keys)} openNewTab>{`all ${keys.length}`}</Link>
      )}
    </Inline>
  );
}

const TREND_COLORS = [
  { key: 'New', value: '#1D7AFC' }, { key: 'Recurring', value: '#F5A623' },
  { key: 'Regressed', value: '#C9372C' }, { key: 'Fixed', value: '#22A06B' },
];
const SPLIT_COLORS = [
  { key: 'open', value: '#F5A623' }, { key: 'regressed', value: '#C9372C' }, { key: 'fixed', value: '#22A06B' },
];
const TONE = {
  blocked: { bg: 'color.background.accent.red.subtlest', border: 'color.border.accent.red', lozenge: 'removed' },
  clear: { bg: 'color.background.accent.green.subtlest', border: 'color.border.accent.green', lozenge: 'success' },
  none: { bg: 'color.background.accent.gray.subtlest', border: 'color.border', lozenge: 'default' },
};
const STATE_LOZENGE = { regressed: 'removed', open: 'inprogress', fixed: 'success' };
const STATE_LABEL = { regressed: 'Regressed', open: 'Open', fixed: 'Fixed' };
const TYPE_COLORS = ['#1D7AFC', '#8F7EE7', '#F5A623', '#22A06B', '#C9372C'];

const card = (accent) => ({
  backgroundColor: 'elevation.surface.raised',
  borderRadius: 'border.radius',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderColor: accent,
  padding: 'space.150',
});

// One stage of the pipeline: a tinted card with a big number and a short note.
const stageBox = (bg, border) => ({
  backgroundColor: bg,
  borderRadius: 'border.radius',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderColor: border,
  padding: 'space.150',
  width: '19%',
  minWidth: '120px',
});

function Stage({ label, value, note, bg, border }) {
  return (
    <Box xcss={stageBox(bg, border)}>
      <Stack space="space.050">
        <Text size="small" weight="bold" color="color.text.subtle">{label}</Text>
        <Heading size="xxlarge">{String(value)}</Heading>
        <Text size="small" color="color.text.subtle">{note}</Text>
      </Stack>
    </Box>
  );
}

const Arrow = () => <Text size="large" color="color.text.subtle">{'\u2192'}</Text>;

// Run history as milestones on a line, oldest to newest.
function Milestones({ items }) {
  if (!items.length) return null;
  return (
    <Stack space="space.075">
      <Text size="small" weight="bold" color="color.text.subtle">RUN HISTORY</Text>
      <Inline space="space.100" alignBlock="center" shouldWrap>
        {items.map((m, i) => (
          <Inline key={m.label} space="space.100" alignBlock="center">
            <Box xcss={card(m.status === 'passed' ? 'color.border.accent.green' : 'color.border.accent.red')}>
              <Stack space="space.050">
                <Inline space="space.100" alignBlock="center">
                  <Text weight="semibold">{m.label}</Text>
                  <Lozenge appearance={m.status === 'passed' ? 'success' : 'removed'}>{m.status === 'passed' ? 'PASSED' : 'FAILED'}</Lozenge>
                </Inline>
                <Text size="small" color="color.text.subtle">{`${m.news} new · ${m.regressed} regressed · ${m.fixed} fixed`}</Text>
              </Stack>
            </Box>
            {i < items.length - 1 && <Arrow />}
          </Inline>
        ))}
      </Inline>
    </Stack>
  );
}

function BugList({ list }) {
  const head = ['Issue', 'Type', 'Instruction', 'State', 'Seen'];
  return (
    <Stack space="space.100">
      <DynamicTable
        head={{ cells: head.map((c) => ({ key: c, content: c })) }}
        rows={list.rows.map((b) => ({
          key: b.key,
          cells: [
            <Link href={`/browse/${b.key}`} openNewTab>{b.key}</Link>,
            <Text>{b.type}</Text>,
            <Text>{b.mnemonic}</Text>,
            <Lozenge appearance={STATE_LOZENGE[b.state]}>{STATE_LABEL[b.state]}</Lozenge>,
            <Text>{`${b.hits}x`}</Text>,
          ].map((content, i) => ({ key: String(i), content })),
        }))}
        emptyView="No bugs yet"
      />
      {list.more > 0 && <Text size="small" color="color.text.subtle">{`and ${list.more} more in Jira`}</Text>}
    </Stack>
  );
}

// Where verification stands, at a glance: the sign-off gate and its checks, the
// pipeline from runs to sign-off, and three views of the data.
function Overview({ runs, bugs }) {
  const r = readiness(runs, bugs);
  if (!runs.length) {
    return (
      <Section title="Verification readiness">
        <EmptyState
          header="Nothing to sign off yet"
          description="Play the demo story in step 4 below, or send a report from AVA. The sign-off gate, run history and charts appear here."
          width="narrow"
        />
      </Section>
    );
  }
  const tone = TONE[r.verdict];
  return (
    <Section title="Verification readiness">
      <Box xcss={{ ...card(tone.border), backgroundColor: tone.bg }}>
        <Stack space="space.100">
          <Inline space="space.150" alignBlock="center" shouldWrap>
            <Heading size="large">{r.headline}</Heading>
            <Lozenge appearance={tone.lozenge} isBold>{r.verdict === 'blocked' ? 'BLOCKED' : r.verdict === 'clear' ? 'CLEAR' : 'WAITING'}</Lozenge>
          </Inline>
          <Text>{r.sub}</Text>
          <Box xcss={{ width: '100%' }}>
            <ProgressTracker items={r.stages} spacing="comfortable" label="Release gate stages" />
          </Box>
          {r.known > 0 && <Text size="small" color="color.text.subtle">{`${r.fixed} of ${r.known} known bugs fixed`}</Text>}
          {r.checks.length > 0 && (
            <Inline space="space.200" shouldWrap>
              {r.checks.map((c) => (
                <Inline key={c.id} space="space.075" alignBlock="center">
                  <Lozenge appearance={c.pass ? 'success' : 'removed'}>{c.pass ? 'PASS' : 'FAIL'}</Lozenge>
                  <Text>{`${c.label} (${c.detail})`}</Text>
                </Inline>
              ))}
            </Inline>
          )}
        </Stack>
      </Box>

      <Inline space="space.100" spread="space-between" shouldWrap>
        <Stage label="RUNS" value={r.runCount} note="reports ingested" bg="color.background.accent.blue.subtlest" border="color.border.accent.blue" />
        <Stage label="BUGS FOUND" value={r.known} note="one Jira issue each" bg="color.background.accent.purple.subtlest" border="color.border.accent.purple" />
        <Stage label="OPEN" value={r.open} note={`${r.regressed} regressed`} bg="color.background.accent.orange.subtlest" border="color.border.accent.orange" />
        <Stage label="FIXED" value={r.fixed} note="test ran clean" bg="color.background.accent.green.subtlest" border="color.border.accent.green" />
        <Stage label="SIGN-OFF" value={r.verdict === 'clear' ? 'Clear' : r.verdict === 'blocked' ? 'Blocked' : '-'} note="latest run" bg={tone.bg} border={tone.border} />
      </Inline>
      <Milestones items={r.timeline} />

      <Tabs id="overview">
        <TabList>
          <Tab>By run</Tab>
          <Tab>By state</Tab>
          <Tab>By bug type</Tab>
          <Tab>Bug list</Tab>
        </TabList>
        <TabPanel>
          {r.trend.length > 0 ? (
            <StackBarChart
              title="Bugs per run, oldest to newest"
              subtitle="New, recurring, regressed and fixed bugs in each finished run"
              data={r.trend}
              xAccessor="run"
              yAccessor="value"
              colorAccessor="kind"
              colorPalette={TREND_COLORS}
              height={300}
              width={760}
              hideMenu
            />
          ) : <Text>No finished runs yet.</Text>}
        </TabPanel>
        <TabPanel>
          {r.split.length > 0 ? (
            <DonutChart
              title="Bugs by state"
              subtitle="Every bug AVA Triage knows about"
              data={r.split}
              colorAccessor="type"
              labelAccessor="label"
              valueAccessor="value"
              colorPalette={SPLIT_COLORS}
              height={300}
              width={760}
              hideMenu
            />
          ) : <Text>No bugs yet.</Text>}
        </TabPanel>
        <TabPanel>
          {r.types.length > 0 ? (
            <BarChart
              title="Bugs by mismatch type"
              subtitle="Which kind of RTL-vs-ISS mismatch is most common"
              data={r.types}
              xAccessor="type"
              yAccessor="value"
              colorAccessor="type"
              colorPalette={r.types.map((t, i) => ({ key: t.type, value: TYPE_COLORS[i % TYPE_COLORS.length] }))}
              height={300}
              width={760}
              hideMenu
            />
          ) : <Text>No bugs yet.</Text>}
        </TabPanel>
        <TabPanel>
          <BugList list={r.list} />
        </TabPanel>
      </Tabs>
    </Section>
  );
}

// The dashboard is a nice-to-have: if it ever fails to draw, the settings below
// it must still work, so it never takes the page down with it.
class Safe extends React.Component {
  constructor(props) { super(props); this.state = { failed: false }; }
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(e) { console.warn('overview failed to draw', e?.message); }
  render() { return this.state.failed ? null : this.props.children; }
}

// A run that is still being processed shows dots, not zeros that look final.
const wait = <Text>...</Text>;

function Runs({ runs }) {
  const context = useProductContext();
  const columns = ['Run', 'Received', 'Status', 'Tests', 'New', 'Recurring', 'Regressed', 'Fixed', 'Issues', 'Sign-off'];
  const working = runs.some((r) => r.inFlight);
  return (
    <Stack space="space.100">
      {working && <Text>Processing. This table updates by itself; press Refresh if it stops.</Text>}
    <DynamicTable
      caption="Recent runs"
      head={{ cells: columns.map((c) => ({ key: c, content: c })) }}
      rows={runs.map((r) => ({
        key: r.run_id,
        cells: [
          r.issues?.length
            ? <Link href={issueSearchPath(r.issues)} openNewTab>{r.run_id}</Link>
            : <Text>{r.run_id}</Text>,
          <Text>{formatTime(r.received_at, context?.locale, context?.timezone)}</Text>,
          <Inline space="space.050" alignBlock="center">
            <Lozenge appearance={RUN_STATUS[r.status] || 'default'}>{r.status}</Lozenge>
            {r.inFlight && <Lozenge appearance="inprogress">processing</Lozenge>}
          </Inline>,
          <Text>{String(r.reports)}</Text>,
          r.inFlight ? wait : count(r.new_count, 'new'),
          r.inFlight ? wait : count(r.recurring_count, 'inprogress'),
          r.inFlight ? wait : count(r.regressed_count, 'removed'),
          r.inFlight ? wait : count(r.fixed_count, 'success'),
          r.inFlight && !(r.issues || []).length ? wait : <RunIssues keys={r.issues || []} />,
          r.confluence_page_id
            ? <Link href={`/wiki/pages/viewpage.action?pageId=${r.confluence_page_id}`} openNewTab>Page</Link>
            : <Text>{r.inFlight ? 'pending' : '-'}</Text>,
        ].map((content, i) => ({ key: String(i), content })),
      }))}
      emptyView="No runs yet"
    />
    </Stack>
  );
}

// The web trigger URL, the ingest token and ready-made send snippets. UI Kit
// cannot write to the clipboard, so the text is in code blocks to select.
function Connect({ state, busy, confirming, newToken, onRotate }) {
  const context = useProductContext();
  const { url, token } = state;
  return (
    <Stack space="space.150">
      <Text>CI posts each bug_report.json to the URL below with {'?run=<run id>'} and the token in the x-ava-token header. Add an optional ci object to the report to show the commit and pipeline on the issue (see examples/).</Text>
      <Label labelFor="url">Web trigger URL</Label>
      <CodeBlock language="text" text={url} shouldWrapLongLines showLineNumbers={false} />
      <Inline space="space.100" alignBlock="center" shouldWrap>
        <Text>
          {token
            ? `Token ending in …${token.last4}, created ${formatTime(token.createdAt, context?.locale, context?.timezone)}.`
            : 'No token yet. CI sends it in the x-ava-token header.'}
        </Text>
        <Button appearance={token ? 'default' : 'primary'} isDisabled={Boolean(busy)} onClick={onRotate}>
          {confirming ? 'Click again: the old token stops working' : token ? 'Rotate token' : 'Generate token'}
        </Button>
      </Inline>
      {newToken && (
        <SectionMessage appearance="warning" title="New token. Copy it now, it is shown only once.">
          <CodeBlock language="text" text={newToken} showLineNumbers={false} />
        </SectionMessage>
      )}
      <Tabs id="snippets">
        <TabList>
          {sendSnippets(url, newToken).map((s) => <Tab key={s.id}>{s.label.split(' (')[0]}</Tab>)}
        </TabList>
        {sendSnippets(url, newToken).map((s) => (
          <TabPanel key={s.id}>
            <Stack space="space.100">
              <Text>{s.label}</Text>
              <CodeBlock language="bash" text={s.text} showLineNumbers={false} />
            </Stack>
          </TabPanel>
        ))}
      </Tabs>
    </Stack>
  );
}

function App() {
  const [state, setState] = useState(null);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(null);
  const [projects, setProjects] = useState([]);
  const [project, setProject] = useState(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [confirmRotate, setConfirmRotate] = useState(false);
  const [newToken, setNewToken] = useState(null);
  const [filters, setFilters] = useState(null);

  const polls = useRef(0);
  const timer = useRef(null);

  // `silent` is for the background re-read: a failed poll is not worth an error banner.
  const load = async (silent = false) => {
    try {
      const s = await invoke('getState');
      setState(s);
      if (s.config?.projectKey) {
        setProject({ label: s.config.projectName ? `${s.config.projectName} (${s.config.projectKey})` : s.config.projectKey, value: s.config.projectKey });
      }
    } catch (e) {
      if (!silent) setError(e.message);
    }
  };

  const search = async (query = '') => {
    try {
      setProjects((await invoke('searchProjects', { query })).map(projectOption));
    } catch (e) {
      setError(e.message);
    }
  };

  useEffect(() => {
    load();
    search();
  }, []);

  // While a run is being processed, re-read the table every few seconds, for a
  // bounded time. Needs no cleanup: a pending timer is tracked in a ref, so a
  // second one is never started, and a late one only re-reads the state.
  useEffect(() => {
    const runs = state?.runs || [];
    if (!runs.some((r) => r.inFlight)) {
      polls.current = 0;
      return undefined;
    }
    if (!shouldPoll(runs, polls.current) || timer.current) return undefined;
    timer.current = setTimeout(() => {
      timer.current = null;
      polls.current += 1;
      load(true);
    }, POLL_MS);
    return undefined;
  }, [state]);

  const run = async (name, fn) => {
    setBusy(name);
    setError(null);
    setNotice(null);
    try {
      await fn();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  };

  // Rotating breaks whoever uses the old token, so ask for a second click.
  const rotate = () => {
    if (state.token && !confirmRotate) return setConfirmRotate(true);
    setConfirmRotate(false);
    return run('token', async () => {
      setNewToken((await invoke('rotateToken')).token);
      await load();
    });
  };

  const saveProject = () => run('project', async () => {
    const out = await invoke('saveProject', { projectKey: project.value });
    if (!out.ok) return setError(out.error);
    setNotice(`Issues go to ${out.config.projectKey} as ${out.config.issueTypeName}.`);
    await load();
  });

  const saveSpace = (opt) => run('space', async () => {
    await invoke('saveSpace', { space: opt ? opt.space : null });
    await load();
  });

  const saveAutoClose = (on) => run('autoclose', async () => {
    await invoke('saveAutoClose', { on });
    await load();
  });

  const sample = () => run('sample', async () => {
    const out = await invoke('loadSample');
    if (!out.ok) return setError(out.error);
    polls.current = 0;
    setNotice(`Queued run ${out.run}: ${out.reports} reports, ${out.findings} findings. Issues appear in ${state.config.projectKey} within a minute and the run table below updates by itself.`);
    await load();
  });

  const makeFilters = () => run('filters', async () => {
    const out = await invoke('createFilters');
    if (!out.ok) return setError(out.error);
    setFilters(out.filters);
  });

  const story = () => run('story', async () => {
    const out = await invoke('loadStory');
    if (!out.ok) return setError(out.error);
    polls.current = 0;
    const s = STORY_STEPS[out.step - 1];
    setNotice(`${s.label}: ${s.hint}. Run ${out.run} is queued and the table below updates by itself.`);
    await load();
  });

  const reset = () => run('reset', async () => {
    const out = await invoke('resetDemoData');
    setConfirmReset(false);
    setNotice(out.done
      ? `Demo data cleared. ${out.detached} issue(s) were detached and stay in Jira.`
      : `Detached ${out.detached} issue(s), ${out.remaining} to go. Press Reset demo data again.`);
    await load();
  });

  if (!state && !error) return <Spinner label="Loading AVA Triage settings" />;
  // Nothing to show if the settings could not be read, e.g. for a non-admin.
  if (!state) return <SectionMessage appearance="error" title="Cannot open AVA Triage"><Text>{error}</Text></SectionMessage>;

  const config = state?.config || {};
  const spaces = state?.spaces || {};
  const configured = Boolean(config.projectKey);

  return (
    <Stack space="space.300">
      <Text>AVA Triage turns AVA's RTL-vs-ISS bug reports into deduplicated Jira issues. Pick a project, generate a token, and point your CI (Bitbucket Pipelines first) at the URL below.</Text>
      {error && <SectionMessage appearance="error" title="Something went wrong"><Text>{error}</Text></SectionMessage>}
      {notice && <SectionMessage appearance="success"><Text>{notice}</Text></SectionMessage>}
      {config.fromEnv && (
        <SectionMessage appearance="warning" title="Using a development override">
          <Text>The project comes from a Forge variable. Save a project here to replace it.</Text>
        </SectionMessage>
      )}


      <Safe><Overview runs={state?.runs || []} bugs={state?.bugs || []} /></Safe>
      <Checklist items={checklist(state || {})} />

      <Section title="1. Jira project">
        <Label labelFor="project">Project for AVA bugs</Label>
        <Select
          inputId="project"
          options={projects}
          value={project}
          onChange={setProject}
          onInputChange={(q) => { search(q); }}
          placeholder="Search projects"
          isSearchable
        />
        <Inline space="space.100" alignBlock="center">
          <Button appearance="primary" isDisabled={!project || busy === 'project'} onClick={saveProject}>Save project</Button>
          {configured && <Text>Issue type: <Lozenge appearance="success">{config.issueTypeName}</Lozenge></Text>}
        </Inline>
        <Text>The app uses the Bug issue type, or Task when the project has no Bug type.</Text>
        <Inline space="space.100" alignBlock="center">
          <Toggle id="autoclose" isChecked={config.autoClose === true} isDisabled={!configured || busy === 'autoclose'} onChange={() => saveAutoClose(config.autoClose !== true)} />
          <Label labelFor="autoclose">Move a bug to Done when a clean run fixes it (off by default)</Label>
        </Inline>
      </Section>

      <Section title="2. Confluence space for sign-off pages (optional)">
        {spaces.available ? (
          <Select
            inputId="space"
            options={spaces.spaces.map(spaceOption)}
            value={config.spaceId ? { label: `${config.spaceName} (${config.spaceKey})`, value: config.spaceId } : null}
            onChange={saveSpace}
            isClearable
            placeholder="No sign-off pages"
          />
        ) : (
          <Text>Confluence is not connected on this site, so no sign-off pages are written. Everything in Jira works without it.</Text>
        )}
      </Section>

      <Section title="3. Connect AVA">
        <Connect state={state} busy={busy} confirming={confirmRotate} newToken={newToken} onRotate={rotate} />
      </Section>

      <Section title="4. Try it">
        <Text>Sends four AVA reports (mul and mulh write-back bugs, a store address bug and a missed trap) through the same pipeline as a real post. Run it twice to see recurrences.</Text>
        <Inline space="space.100">
          <Button appearance="primary" isDisabled={!configured || busy === 'sample'} onClick={sample}>Load sample run</Button>
          <Button isDisabled={Boolean(busy)} onClick={() => { polls.current = 0; run('refresh', load); }}>Refresh</Button>
        </Inline>
        <Text>Demo story: press the button three times to watch the same bugs get found, fixed and regress, with the sign-off flipping each time. Reset demo data first for a clean start.</Text>
        <Button isDisabled={!configured || busy === 'story'} onClick={story}>{`Play demo story: ${STORY_STEPS[nextStep(state?.runs || []) - 1].label}`}</Button>
        <Runs runs={state?.runs || []} />
      </Section>

      <Section title="5. Saved filters (optional)">
        <Text>Creates Jira filters for the AVA bugs: all, open, multiplier and divider, memory, and test report failures. They use the search fields AVA registers (avaSig, avaType, avaInstr), are owned by you and are shared with the project. Existing ones are left as they are.</Text>
        <Button isDisabled={!configured || busy === 'filters'} onClick={makeFilters}>Create saved filters</Button>
        {filters && (
          <Stack space="space.050">
            {filters.map((f) => (
              <Inline key={f.id} space="space.100" alignBlock="center">
                <Link href={filterPath(f.id)} openNewTab>{f.name}</Link>
                <Lozenge appearance={f.created ? 'success' : 'default'}>{f.created ? 'created' : 'already there'}</Lozenge>
              </Inline>
            ))}
          </Stack>
        )}
      </Section>

      <Section title="6. Reset demo data">
        <Text>Clears every run and finding this app has stored, so you can start the demo again. Your settings and token stay.</Text>
        {confirmReset ? (
          <SectionMessage appearance="warning" title="This cannot be undone">
            <Stack space="space.100">
              <Text>All run history is deleted. Jira issues are not deleted, but they are detached from AVA: they lose the evidence panel, and the next run opens new issues instead of updating them.</Text>
              <Inline space="space.100">
                <Button appearance="danger" isDisabled={busy === 'reset'} onClick={reset}>Yes, reset demo data</Button>
                <Button isDisabled={busy === 'reset'} onClick={() => setConfirmReset(false)}>Cancel</Button>
              </Inline>
            </Stack>
          </SectionMessage>
        ) : (
          <Inline space="space.100">
            <Button isDisabled={Boolean(busy)} onClick={() => setConfirmReset(true)}>Reset demo data</Button>
          </Inline>
        )}
      </Section>
    </Stack>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
