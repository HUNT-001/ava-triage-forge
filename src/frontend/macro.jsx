import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Button, DynamicTable, Heading, Inline, Label, Link, Lozenge, SectionMessage, Spinner, Stack, Text, Textfield,
  useConfig, useProductContext,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import { formatTime } from '../core/admin.js';
import { StateLozenge } from './shared.jsx';

const COUNTS = [['new', 'New', 'new'], ['regressed', 'Regressed', 'removed'], ['recurring', 'Recurring', 'inprogress'], ['fixed', 'Fixed', 'success']];

function OpenBugs({ bugs, siteUrl }) {
  if (!bugs.length) return <Text>No open bugs.</Text>;
  const columns = ['Issue', 'Mismatch', 'Instruction', 'Field', 'State'];
  return (
    <DynamicTable
      caption="Open bugs now"
      rowsPerPage={10}
      head={{ cells: columns.map((c) => ({ key: c, content: c })) }}
      rows={bugs.map((f) => ({
        key: f.sig,
        cells: [
          <Link href={`${siteUrl}/browse/${f.issueKey}`} openNewTab>{f.issueKey}</Link>,
          <Text>{f.type}</Text>,
          <Text>{f.mnemonic}</Text>,
          <Text>{f.field}</Text>,
          <StateLozenge state={f.state} />,
        ].map((content, i) => ({ key: String(i), content })),
      }))}
    />
  );
}

function App() {
  const config = useConfig();
  const context = useProductContext();
  const runId = config?.runId?.trim() || '';
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const load = () => {
    setData(null);
    setError(null);
    invoke('getSignoff', { runId }).then(setData).catch((e) => setError(e.message));
  };
  useEffect(load, [runId]);

  if (error) return <SectionMessage appearance="error" title="Could not load the sign-off status"><Text>{error}</Text></SectionMessage>;
  if (!data || !context) return <Spinner label="Loading AVA sign-off" />;
  if (!data.found) {
    return <Text>{data.runId ? `AVA Triage has no run called ${data.runId}.` : 'AVA Triage has not received a run yet.'}</Text>;
  }
  return (
    <Stack space="space.150">
      <Inline space="space.100" alignBlock="center">
        <Heading as="h3">AVA sign-off: {data.runId}</Heading>
        {data.current
          ? <Lozenge appearance={data.signedOff ? 'success' : 'removed'} isBold>{data.signedOff ? 'Signed off' : 'Not signed off'}</Lozenge>
          : <Lozenge>Superseded</Lozenge>}
      </Inline>
      <Text>
        {!data.current && `A newer run (${data.latestRunId}) has arrived, so this one has no live verdict.`}
        {data.current && (data.signedOff ? 'No bug is open and every known test ran and passed.' : `Blocking sign-off: ${data.reasons.join(', ')}.`)}
      </Text>
      <Inline space="space.200" alignBlock="center">
        <Text>{data.testCount} test(s)</Text>
        {COUNTS.map(([key, label, appearance]) => (
          <Lozenge key={key} appearance={data.counts[key] ? appearance : 'default'}>{`${label} ${data.counts[key]}`}</Lozenge>
        ))}
      </Inline>
      <OpenBugs bugs={data.open} siteUrl={context.siteUrl} />
      <Inline space="space.150" alignBlock="center">
        <Text>Received {formatTime(data.receivedAt, context.locale, context.timezone)}</Text>
        {data.pageId && <Link href={`${context.siteUrl}/wiki/pages/viewpage.action?pageId=${data.pageId}`}>Sign-off page</Link>}
        <Button spacing="compact" onClick={load}>Refresh</Button>
      </Inline>
    </Stack>
  );
}

function Config() {
  return (
    <>
      <Label>Run id (leave empty for the latest run)</Label>
      <Textfield name="runId" placeholder="Latest run" />
    </>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
ForgeReconciler.addConfig(<Config />);
