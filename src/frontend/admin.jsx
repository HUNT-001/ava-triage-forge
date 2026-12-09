import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box, Button, CodeBlock, DynamicTable, Heading, Inline, Label, Lozenge, SectionMessage, Select, Spinner, Stack,
  Text, Textfield,
} from '@forge/react';
import { invoke } from '@forge/bridge';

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

function App() {
  const [state, setState] = useState(null);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [busy, setBusy] = useState(null);
  const [projects, setProjects] = useState([]);
  const [project, setProject] = useState(null);
  const [newToken, setNewToken] = useState(null);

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

  useEffect(() => { load(); search(); }, []);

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

  const rotate = () => run('token', async () => {
    setNewToken(await invoke('rotateToken'));
    await load();
  });

  const sample = () => run('sample', async () => {
    const out = await invoke('loadSample');
    if (!out.ok) return setError(out.error);
    setNotice(`Queued run ${out.run}: ${out.reports} reports, ${out.findings} findings. Issues appear in ${state.config.projectKey} within a minute; press Refresh to update the run table.`);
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

      <Section title="3. Ingest URL and token">
        <Label labelFor="url">Web trigger URL (POST each bug_report.json here with {'?run=<run id>'})</Label>
        <Textfield id="url" value={state?.url || ''} isReadOnly isMonospaced />
        {state?.token
          ? <Text>Token ending in …{state.token.last4}, created {state.token.createdAt}.</Text>
          : <Text>No token yet. Generate one; AVA sends it in the x-ava-token header.</Text>}
        <Inline space="space.100">
          <Button isDisabled={busy === 'token'} onClick={rotate}>{state?.token ? 'Rotate token' : 'Generate token'}</Button>
        </Inline>
        {newToken && (
          <SectionMessage appearance="warning" title="Copy this token now. It is shown only once.">
            <Textfield value={newToken.token} isReadOnly isMonospaced />
            <CodeBlock language="bash" text={`curl -X POST "${state?.url}?run=run-1" -H "x-ava-token: ${newToken.token}" -H "Content-Type: application/json" --data-binary @bug_report.json`} />
          </SectionMessage>
        )}
      </Section>

      <Section title="4. Try it">
        <Text>Sends three real AVA reports (a mul write-back bug, a store address bug and a missed trap) through the same pipeline as a real post. Run it twice to see recurrences.</Text>
        <Inline space="space.100">
          <Button appearance="primary" isDisabled={!configured || busy === 'sample'} onClick={sample}>Load sample run</Button>
          <Button isDisabled={Boolean(busy)} onClick={() => run('refresh', load)}>Refresh</Button>
        </Inline>
        <DynamicTable
          caption="Recent runs"
          head={{ cells: ['Run', 'Received', 'Status', 'Reports', 'New', 'Recurring', 'Regressed', 'Fixed'].map((c) => ({ key: c, content: c })) }}
          rows={(state?.runs || []).map((r) => ({
            key: r.run_id,
            cells: [
              r.run_id, r.received_at, r.status, r.reports, r.new_count, r.recurring_count, r.regressed_count, r.fixed_count,
            ].map((c, i) => ({ key: String(i), content: String(c) })),
          }))}
          emptyView="No runs yet"
        />
      </Section>
    </Stack>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
