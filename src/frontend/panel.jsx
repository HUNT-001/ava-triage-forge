import React from 'react';
import ForgeReconciler, { CodeBlock, DynamicTable, Heading, Inline, Lozenge, Stack, Text, useProductContext } from '@forge/react';
import { formatTime } from '../core/admin.js';
import { Bold, CiRows, Evidence, StateLozenge } from './shared.jsx';

const table = (columns, rows) => ({
  head: { cells: columns.map((c) => ({ key: c, content: c })) },
  rows: rows.map((cells, r) => ({ key: String(r), cells: cells.map((content, i) => ({ key: String(i), content })) })),
});

const RESULT = {
  new: { label: 'First seen', appearance: 'new' },
  recurring: { label: 'Seen again', appearance: 'inprogress' },
  regressed: { label: 'Regressed', appearance: 'removed' },
  fixed: { label: 'Fixed', appearance: 'success' },
};

// The reported field is highlighted in both columns; other differences are marked.
function Diff({ rows }) {
  const value = (row, v, appearance) => {
    if (row.primary) return <Lozenge appearance={appearance} isBold maxWidth="100%">{v}</Lozenge>;
    return <Text>{row.differs ? <Bold>{v}</Bold> : v}</Text>;
  };
  return (
    <DynamicTable
      {...table(['Field', 'RTL (design)', 'ISS (Spike, expected)'], rows.map((row) => [
        <Inline space="space.100">
          <Text>{row.primary ? <Bold>{row.field}</Bold> : row.field}</Text>
          {row.differs && <Lozenge appearance="moved">differs</Lozenge>}
        </Inline>,
        value(row, row.rtl, 'removed'),
        value(row, row.iss, 'success'),
      ]))}
    />
  );
}

function Context({ rows }) {
  const cell = (row, v) => <Text>{row.diverges ? <Bold>{v}</Bold> : v}</Text>;
  return (
    <DynamicTable
      {...table(['Step', 'PC', 'Instruction', 'Register write', 'Memory', 'Trap'], rows.map((row) => [
        row.diverges ? <Lozenge appearance="removed" isBold>{`${row.step} diverges`}</Lozenge> : <Text>{row.step}</Text>,
        cell(row, row.pc), cell(row, row.disasm), cell(row, row.write), cell(row, row.memory), cell(row, row.trap),
      ]))}
    />
  );
}

function Panel({ data }) {
  const { latest } = data;
  const context = useProductContext();
  return (
    <Stack space="space.200">
      <Inline space="space.100" alignBlock="center">
        <StateLozenge state={data.state} />
        <Text><Bold>{data.type}</Bold> on <Bold>{data.mnemonic}</Bold> ({data.field}), {data.hits} occurrence(s) in {data.runsSeen} run(s)</Text>
      </Inline>
      <Text>
        First seen {formatTime(data.firstSeenAt, context?.locale, context?.timezone)} (run {data.firstRunId}) · last seen {formatTime(data.lastSeenAt, context?.locale, context?.timezone)} (run {data.lastRunId})
        {data.regressionCount ? ` · regressed ${data.regressionCount} time(s): ${data.regressions.map((r) => r.runId).join(', ')}` : ' · never regressed'}
      </Text>
      {data.ci.length > 0 && (
        <Stack space="space.050">
          <Heading as="h4">Found in CI</Heading>
          <CiRows rows={data.ci} />
        </Stack>
      )}
      {latest ? (
        <Stack space="space.200">
          <Stack space="space.050">
            <Heading as="h4">{latest.disasm || latest.instr || data.mnemonic}</Heading>
            <Text>PC {latest.pc || '-'} · word {latest.instr || '-'} · step {latest.step ?? '-'} · run {latest.runId}</Text>
            {latest.description ? <Text>{latest.description}</Text> : null}
          </Stack>
          <Heading as="h4">RTL vs ISS</Heading>
          <Diff rows={latest.diff} />
          {latest.context.length > 0 && (
            <Stack space="space.100">
              <Heading as="h4">Steps around the divergence</Heading>
              <Context rows={latest.context} />
            </Stack>
          )}
        </Stack>
      ) : <Text>No occurrence details are stored for this finding.</Text>}
      {data.repro && (
        <Stack space="space.100">
          <Heading as="h4">Reproduce</Heading>
          <CodeBlock language="bash" text={data.repro} shouldWrapLongLines showLineNumbers={false} />
        </Stack>
      )}
      <Heading as="h4">History across runs</Heading>
      <DynamicTable
        {...table(['Run', 'Result', 'Occurrences', 'Received'], data.history.map((h) => [
          <Text>{h.runId}</Text>,
          <Lozenge appearance={RESULT[h.result]?.appearance || 'default'}>{RESULT[h.result]?.label || h.result}</Lozenge>,
          <Text>{String(h.occurrences)}</Text>,
          <Text>{formatTime(h.at, context?.locale, context?.timezone)}</Text>,
        ]))}
        rowsPerPage={10}
      />
    </Stack>
  );
}

ForgeReconciler.render(
  <React.StrictMode>
    <Evidence>{(data) => <Panel data={data} />}</Evidence>
  </React.StrictMode>,
);
