import React from 'react';
import ForgeReconciler, { Code, CodeBlock, DynamicTable, Heading, Inline, Lozenge, Stack, Text, useProductContext } from '@forge/react';
import { formatTime } from '../core/admin.js';
import { bitStrip } from '../core/diagnose.js';
import { isGenericType } from '../core/kinds.js';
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

// A failing test from a JUnit or JSON report has no RTL and no ISS side.
function TestResult({ data, latest }) {
  return (
    <DynamicTable
      {...table(['Test', 'Class or suite', 'Result', 'Expected'], [[
        <Text><Bold>{data.mnemonic}</Bold></Text>,
        <Text>{data.field}</Text>,
        <Lozenge appearance="removed" isBold>{latest.diff[0]?.rtl || 'failed'}</Lozenge>,
        <Lozenge appearance="success" isBold>passed</Lozenge>,
      ]])}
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


// What the reference expected, which bits differ, how the instruction is encoded and where to
// start looking. The hints are rules on the instruction and the bits, not a root cause.
function WhereToLook({ d }) {
  return (
    <Stack space="space.100">
      <Heading as="h4">Where to look: {d.unitLabel}</Heading>
      <Text><Bold>{d.summary}</Bold></Text>
      {d.diff && (
        <Stack space="space.050">
          <Text>Expected <Code>{d.diff.iss}</Code> · RTL <Code>{d.diff.rtl}</Code></Text>
          <Code>{bitStrip(d.diff)}</Code>
          <Text>{d.pattern} {d.diff.count ? `Bit${d.diff.count > 1 ? 's' : ''} ${d.diff.bits.slice().reverse().join(', ')}.` : ''}</Text>
        </Stack>
      )}
      {d.dec && (
        <Inline space="space.100" shouldWrap>
          {d.dec.fields.map((f) => (
            <Lozenge key={f.name} appearance="default">{`${f.name} ${f.name === 'rd' ? `x${d.dec.rd}` : f.name === 'rs1' ? `x${d.dec.rs1}` : f.name === 'rs2' ? `x${d.dec.rs2}` : f.bin}`}</Lozenge>
          ))}
        </Inline>
      )}
      {d.hints.map((h) => <Text key={h}>{`\u2022 ${h}`}</Text>)}
      <Text>Starting points from rules on the instruction and the differing bits. They are hints, not a root-cause analysis.</Text>
    </Stack>
  );
}

function Panel({ data }) {
  const { latest } = data;
  const context = useProductContext();
  const generic = isGenericType(data.type);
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
            <Text>{generic ? `Latest failure, run ${latest.runId}` : `PC ${latest.pc || '-'} · word ${latest.instr || '-'} · step ${latest.step ?? '-'} · run ${latest.runId}`}</Text>
            {latest.description ? <Text>{latest.description}</Text> : null}
          </Stack>
          <Heading as="h4">{generic ? 'Result' : 'RTL vs ISS'}</Heading>
          {generic ? <TestResult data={data} latest={latest} /> : <Diff rows={latest.diff} />}
          {data.diagnosis && <WhereToLook d={data.diagnosis} />}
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
