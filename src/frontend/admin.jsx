import React, { useEffect, useRef, useState } from 'react';
import ForgeReconciler, {
  Box, Button, CodeBlock, DonutChart, DynamicTable, Heading, Inline, Label, Link, Lozenge, SectionMessage, Select, Spinner, Stack,
  StackBarChart, Tab, TabList, TabPanel, Tabs, Text, useProductContext,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import { STORY_STEPS, nextStep } from '../core/story.js';
import { POLL_MS, checklist, formatTime, issueSearchPath, overview, sendSnippets, shouldPoll } from '../core/admin.js';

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
const VERDICT = {
  blocked: { appearance: 'removed', text: 'Sign-off blocked' },
  clear: { appearance: 'success', text: 'Clear to sign off' },
  none: { appearance: 'default', text: 'No bugs stored yet' },
};

// Where things stand, at a glance: bug counts, the sign-off verdict, and what
// each recent run found.
function Overview({ runs, states }) {
  const o = overview(runs, states);
  if (!runs.length) return null;
  const v = VERDICT[o.verdict];
  return (
    <Section title="Overview">
      <Inline space="space.200" alignBlock="center" shouldWrap>
        <Lozenge appearance={v.appearance} isBold>{v.text}</Lozenge>
        <Text>{`Open bugs: ${o.open}`}</Text>
        <Text>{`Regressed: ${o.regressed}`}</Text>
        <Text>{`Fixed: ${o.fixed}`}</Text>
        {o.lastStatus && <Text>Latest run: <Lozenge appearance={RUN_STATUS[o.lastStatus] || 'default'}>{o.lastStatus}</Lozenge></Text>}
      </Inline>
      {o.trend.length > 0 && (
        <StackBarChart
          title="Bugs per run, oldest to newest"
          data={o.trend}
          xAccessor="run"
          yAccessor="value"
          colorAccessor="kind"
          colorPalette={TREND_COLORS}
          height={260}
          hideMenu
        />
      )}
      {o.split.length > 0 && (
        <DonutChart
          title="Bugs by state"
          data={o.split}
          colorAccessor="type"
          labelAccessor="label"
          valueAccessor="value"
          colorPalette={SPLIT_COLORS}
          height={240}
          hideMenu
        />
      )}
    </Section>
  );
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

  const sample = () => run('sample', async () => {
    const out = await invoke('loadSample');
    if (!out.ok) return setError(out.error);
    polls.current = 0;
    setNotice(`Queued run ${out.run}: ${out.reports} reports, ${out.findings} findings. Issues appear in ${state.config.projectKey} within a minute and the run table below updates by itself.`);
    await load();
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

      <Checklist items={checklist(state || {})} />

      <Overview runs={state?.runs || []} states={state?.states || {}} />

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

      <Section title="5. Reset demo data">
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
