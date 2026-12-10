import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box, Button, DynamicTable, Frame, Heading, Inline, Label, Link, Lozenge, SectionMessage, Select, Spinner, Stack,
  Text, useProductContext,
} from '@forge/react';
import { events, invoke } from '@forge/bridge';
import { checklist, formatTime, issueSearchPath } from '../core/admin.js';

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

function Runs({ runs }) {
  const context = useProductContext();
  const columns = ['Run', 'Received', 'Status', 'Tests', 'New', 'Recurring', 'Regressed', 'Fixed', 'Issues', 'Sign-off'];
  return (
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
          <Lozenge appearance={RUN_STATUS[r.status] || 'default'}>{r.status}</Lozenge>,
          <Text>{String(r.reports)}</Text>,
          count(r.new_count, 'new'),
          count(r.recurring_count, 'inprogress'),
          count(r.regressed_count, 'removed'),
          count(r.fixed_count, 'success'),
          <RunIssues keys={r.issues || []} />,
          r.confluence_page_id
            ? <Link href={`/wiki/pages/viewpage.action?pageId=${r.confluence_page_id}`} openNewTab>Page</Link>
            : <Text>-</Text>,
        ].map((content, i) => ({ key: String(i), content })),
      }))}
      emptyView="No runs yet"
    />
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

  const load = async () => {
    try {
      const s = await invoke('getState');
      setState(s);
      if (s.config?.projectKey) {
        setProject({ label: s.config.projectName ? `${s.config.projectName} (${s.config.projectKey})` : s.config.projectKey, value: s.config.projectKey });
      }
    } catch (e) {
      setError(e.message);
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
    // The token is generated inside the frame; refresh the checklist after.
    const subscription = events.on('ava.token-changed', load);
    return () => { subscription.then((s) => s.unsubscribe()); };
  }, []);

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
    setNotice(`Queued run ${out.run}: ${out.reports} reports, ${out.findings} findings. Issues appear in ${state.config.projectKey} within a minute; press Refresh to update the run table.`);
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

  const config = state?.config || {};
  const spaces = state?.spaces || {};
  const configured = Boolean(config.projectKey);

  return (
    <Stack space="space.300">
      <Text>AVA Triage turns AVA's RTL-vs-ISS bug reports into deduplicated Jira issues. Pick a project, generate a token, and point AVA at the URL below.</Text>
      {error && <SectionMessage appearance="error" title="Something went wrong"><Text>{error}</Text></SectionMessage>}
      {notice && <SectionMessage appearance="success"><Text>{notice}</Text></SectionMessage>}
      {config.fromEnv && (
        <SectionMessage appearance="warning" title="Using a development override">
          <Text>The project comes from a Forge variable. Save a project here to replace it.</Text>
        </SectionMessage>
      )}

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
        <Text>AVA posts each bug_report.json to the URL below with {'?run=<run id>'} and the token.</Text>
        <Frame resource="connect-frame" />
      </Section>

      <Section title="4. Try it">
        <Text>Sends three real AVA reports (a mul write-back bug, a store address bug and a missed trap) through the same pipeline as a real post. Run it twice to see recurrences.</Text>
        <Inline space="space.100">
          <Button appearance="primary" isDisabled={!configured || busy === 'sample'} onClick={sample}>Load sample run</Button>
          <Button isDisabled={Boolean(busy)} onClick={() => run('refresh', load)}>Refresh</Button>
        </Inline>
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
