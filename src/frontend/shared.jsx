// Loading and labels shared by the issue panel and the issue context.
import React, { useEffect, useState } from 'react';
import { Inline, Link, Lozenge, SectionMessage, Spinner, Text } from '@forge/react';
import { invoke } from '@forge/bridge';
import { STATE_LOZENGE } from '../core/panel.js';

export const Bold = ({ children }) => <Text as="span" weight="bold">{children}</Text>;

// CI provenance rows ({ label, text, href? }) as "Label  value" lines; a link
// only where the report carried what the link needs.
export function CiRows({ rows }) {
  return rows.map((r) => (
    <Inline key={r.label} space="space.100" spread="space-between" alignBlock="center">
      <Text>{r.label}</Text>
      {r.href ? <Link href={r.href} openNewTab>{r.text}</Link> : <Text>{r.text}</Text>}
    </Inline>
  ));
}

export function StateLozenge({ state }) {
  const s = STATE_LOZENGE[state] || { label: state, type: 'default' };
  return <Lozenge appearance={s.type}>{s.label}</Lozenge>;
}

export function Evidence({ children }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => {
    invoke('getEvidence').then(setData).catch((e) => setError(e.message));
  }, []);
  if (error) return <SectionMessage appearance="error" title="Could not load the AVA evidence"><Text>{error}</Text></SectionMessage>;
  if (!data) return <Spinner label="Loading AVA evidence" />;
  if (!data.found) return <Text>AVA Triage has no verification evidence for this issue.</Text>;
  return children(data);
}
