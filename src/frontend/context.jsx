import React from 'react';
import ForgeReconciler, { Code, Inline, Stack, Text, useProductContext } from '@forge/react';
import { formatTime } from '../core/admin.js';
import { Bold, CiRows, Evidence, StateLozenge } from './shared.jsx';

function Row({ label, children }) {
  return (
    <Inline space="space.100" spread="space-between" alignBlock="center">
      <Text>{label}</Text>
      {children}
    </Inline>
  );
}

function Finding({ data }) {
  const context = useProductContext();
  const when = (iso) => formatTime(iso, context?.locale, context?.timezone);
  return (
    <Stack space="space.100">
      <Row label="State"><StateLozenge state={data.state} /></Row>
      <Row label="Occurrences"><Text><Bold>{String(data.hits)}</Bold> in {data.runsSeen} run(s)</Text></Row>
      <Row label="First seen"><Text>{when(data.firstSeenAt)}</Text></Row>
      <Row label="Last seen"><Text>{when(data.lastSeenAt)}</Text></Row>
      <Row label="Regressions"><Text>{String(data.regressionCount)}</Text></Row>
      <CiRows rows={data.ci} />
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
