import React from 'react';
import ForgeReconciler, { Code, Inline, Stack, Text } from '@forge/react';
import { Bold, Evidence, StateLozenge } from './shared.jsx';

function Row({ label, children }) {
  return (
    <Inline space="space.100" spread="space-between" alignBlock="center">
      <Text>{label}</Text>
      {children}
    </Inline>
  );
}

function Finding({ data }) {
  return (
    <Stack space="space.100">
      <Row label="State"><StateLozenge state={data.state} /></Row>
      <Row label="Hits"><Text><Bold>{String(data.hits)}</Bold> in {data.runsSeen} run(s)</Text></Row>
      <Row label="Last seen"><Text>{data.lastRunId}</Text></Row>
      <Row label="First seen"><Text>{data.firstRunId}</Text></Row>
      {data.fixedRunId && <Row label="Fixed in"><Text>{data.fixedRunId}</Text></Row>}
      {data.regressedRunId && <Row label="Regressed in"><Text>{data.regressedRunId}</Text></Row>}
      <Row label="Signature"><Code>{data.sig}</Code></Row>
    </Stack>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <Evidence>{(data) => <Finding data={data} />}</Evidence>
  </React.StrictMode>,
);
