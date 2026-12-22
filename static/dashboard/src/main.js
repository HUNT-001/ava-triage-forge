// AVA Dashboard: a read-only Custom UI page. Every number comes from the
// resolver (stored runs and findings) through the tested helpers in core/admin.js.
// No inline styles anywhere: Forge's CSP blocks them, so colour and size come from
// classes and SVG attributes.
import { invoke, router, view } from '@forge/bridge';
import { bugRows, formatTime, lifecycle, readiness, unitOf, unitStats } from '../../../src/core/admin.js';
import { createTwin } from './twin.js';
import { diagnose } from '../../../src/core/diagnose.js';

const COLORS = { New: '#1D7AFC', Recurring: '#F5A623', Regressed: '#C9372C', Fixed: '#22A06B' };
const STATE_COLORS = { regressed: '#C9372C', open: '#F5A623', fixed: '#22A06B' };
const STATE_LABEL = { regressed: 'Regressed', open: 'Open', fixed: 'Fixed' };
const SPARK = { open: '#F5A623', regressed: '#C9372C', fixed: '#22A06B', runs: '#1D7AFC' };

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (sel) => document.querySelector(sel);

const ui = { detail: null, data: null, filter: { state: 'all', mnemonic: null, type: null, unit: null }, inspect: null, first: true, signature: '', error: '', updated: null };

// ---------- small SVG pieces ----------
function spark(values, color) {
  const v = values.length > 1 ? values : [0, ...values, ...(values.length ? [] : [0])];
  const W = 96; const H = 36; const max = Math.max(...v, 1);
  const pts = v.map((n, i) => [Math.round((i / (v.length - 1)) * (W - 4)) + 2, Math.round(H - 4 - (n / max) * (H - 10))]);
  const line = pts.map((p) => p.join(',')).join(' ');
  const area = `${pts[0][0]},${H} ${line} ${pts[pts.length - 1][0]},${H}`;
  return `<svg viewBox="0 0 ${W} ${H}" aria-hidden="true"><polygon class="sparkfill" fill="${color}" points="${area}"/><polyline class="spark" stroke="${color}" points="${line}"/></svg>`;
}

function ring(pct, verdict) {
  const C = 2 * Math.PI * 52;
  const len = Math.round((pct / 100) * C * 100) / 100;
  return `<svg class="ring" viewBox="0 0 120 120" role="img" aria-label="${pct} percent of known bugs fixed">
    <circle class="track" cx="60" cy="60" r="52"/>
    ${len > 0.5 ? `<circle class="bar" cx="60" cy="60" r="52" stroke-dasharray="${len} ${Math.round(C * 100) / 100}"/>` : ''}
    <text class="pct" x="60" y="64">${pct}%</text><text class="cap" x="60" y="80">BUGS FIXED</text></svg>`;
}

function stackedBars(rows) {
  const runs = [...new Set(rows.map((r) => r.run))];
  const kinds = ['New', 'Recurring', 'Regressed', 'Fixed'];
  const totals = runs.map((run) => rows.filter((r) => r.run === run).reduce((s, r) => s + r.value, 0));
  const max = Math.max(4, ...totals);
  const W = 640; const H = 250; const L = 34; const B = 28; const T = 10;
  const bw = Math.min(64, (W - L - 10) / runs.length - 18);
  const step = (W - L - 10) / runs.length;
  const y = (n) => H - B - (n / max) * (H - B - T);
  const ticks = [0, 1, 2, 3, 4].map((i) => Math.round((max / 4) * i));
  let out = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Bugs per run">`;
  for (const t of new Set(ticks)) out += `<line class="grid-l" x1="${L}" x2="${W - 6}" y1="${y(t)}" y2="${y(t)}"/><text class="tick" x="${L - 8}" y="${y(t) + 4}" text-anchor="end">${t}</text>`;
  runs.forEach((run, i) => {
    const x = L + i * step + (step - bw) / 2;
    let base = 0;
    for (const kind of kinds) {
      const v = rows.find((r) => r.run === run && r.kind === kind)?.value || 0;
      if (!v) continue;
      const top = y(base + v); const h = y(base) - top;
      out += `<rect class="seg" data-tip="${esc(`${run} · ${kind}: ${v}`)}" x="${x}" y="${top}" width="${bw}" height="${Math.max(h - 1, 1)}" rx="3" fill="${COLORS[kind]}"/>`;
      base += v;
    }
    out += `<text class="tick" x="${x + bw / 2}" y="${H - 8}" text-anchor="middle">${esc(run)}</text>`;
  });
  return `${out}<line class="axis" x1="${L}" x2="${W - 6}" y1="${H - B}" y2="${H - B}"/></svg>`;
}

function donut(split, total) {
  const R = 54; const C = 2 * Math.PI * R;
  let off = 0; let arcs = '';
  for (const d of split) {
    const len = (d.value / total) * C;
    arcs += `<circle data-tip="${esc(`${d.label}: ${d.value}`)}" cx="80" cy="80" r="${R}" stroke="${STATE_COLORS[d.type]}" stroke-dasharray="${len.toFixed(2)} ${(C - len).toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}" transform="rotate(-90 80 80)"/>`;
    off += len;
  }
  return `<svg class="donut" viewBox="0 0 160 160" role="img" aria-label="Bugs by state"><circle cx="80" cy="80" r="${R}" stroke="var(--grey-bg)"/>${arcs}<text class="c" x="80" y="84">${total}</text><text class="s" x="80" y="100">BUGS</text></svg>`;
}

// ---------- sections ----------
function seriesOf(runs) {
  const done = runs.filter((r) => !r.inFlight).slice(0, 8).reverse();
  const pick = (k) => done.map((r) => Number(r[k]) || 0);
  return { news: pick('new_count'), regressed: pick('regressed_count'), fixed: pick('fixed_count'), runs: done.map((_, i) => i + 1) };
}

function header() {
  const busy = (ui.data.runs || []).some((r) => r.inFlight);
  const when = ui.updated ? formatTime(ui.updated.toISOString()) : '';
  return `<header class="top">
    <svg class="mark" viewBox="0 0 40 40" aria-hidden="true"><rect width="40" height="40" rx="10" fill="#172B4D"/><path d="M10 28 20 10l10 18" fill="none" stroke="#fff" stroke-width="3" stroke-linejoin="round"/><path d="M14.5 21.5h11" stroke="#4BCE97" stroke-width="3" stroke-linecap="round"/></svg>
    <div><h1>AVA Dashboard</h1><div class="sub">RTL-vs-ISS verification readiness for this Jira site</div></div>
    <div class="grow"></div>
    <span class="live"><span class="dot ${busy ? 'busy' : ''}"></span>${busy ? 'Processing a run' : 'Up to date'}${when ? ` · ${esc(when)}` : ''}</span>
    <button class="btn" data-act="refresh">Refresh</button></header>`;
}

function gate(r) {
  const pct = Math.round(r.fixedShare * 100);
  const checks = r.checks.map((c) => `<li><span class="ic ${c.pass ? 'ok' : 'no'}">${c.pass ? '&#10003;' : '&#10005;'}</span>${esc(c.label)} <span class="sub">(${esc(c.detail)})</span></li>`).join('');
  const tag = r.verdict === 'blocked' ? 'BLOCKED' : r.verdict === 'clear' ? 'CLEAR' : 'WAITING';
  return `<section class="card"><h2>Sign-off gate</h2><div class="gate ${r.verdict}">${ring(pct, r.verdict)}
    <div><span class="verdict">${tag}</span><h3>${esc(r.headline)}</h3><p>${esc(r.sub)}</p>${checks ? `<ul class="checks">${checks}</ul>` : ''}</div></div></section>`;
}

function pipeline(r) {
  const cls = { visited: 'done', current: 'current', unvisited: '' };
  const note = (s, i) => (s.status === 'visited' ? 'Complete' : s.status === 'current' ? (i === 2 ? `${s.percentageComplete}% fixed` : 'In progress') : 'Not reached');
  const nodes = r.stages.map((s, i) => `<div class="stage ${cls[s.status]}"><div class="node">${s.status === 'visited' ? '&#10003;' : i + 1}</div>
    <div class="lbl">${esc(s.label)}</div><div class="st">${note(s, i)}</div>${s.status === 'current' && i === 2 ? `<progress class="mini" max="100" value="${s.percentageComplete}"></progress>` : ''}</div>`).join('');
  const hist = r.timeline.map((m, i) => `${i ? '<span class="arr">&rarr;</span>' : ''}<div class="ms ${m.status}"><b>${esc(m.label)}</b>${m.status === 'passed' ? 'passed' : 'failed'}<span class="n">${m.news} new · ${m.regressed} regressed · ${m.fixed} fixed</span></div>`).join('');
  return `<section class="card"><h2>Release pipeline</h2><div class="pipe">${nodes}</div>
    ${hist ? `<div class="hist"><h2>Run history</h2><div class="row">${hist}</div></div>` : ''}</section>`;
}

function kpis(r, s) {
  const card = (cls, lab, num, note, color, values) => `<div class="card kpi ${cls}"><div class="lab">${lab}</div><div class="num" data-count="${num}">${first(num)}</div><div class="note">${note}</div>${spark(values, color)}</div>`;
  const last = r.timeline[r.timeline.length - 1];
  return `<div class="grid g-kpi">
    ${card('k-open', 'Open bugs', r.open, r.open ? 'still blocking sign-off' : 'nothing blocking', SPARK.open, s.news)}
    ${card('k-reg', 'Regressed', r.regressed, r.regressed ? 'came back after a fix' : 'none came back', SPARK.regressed, s.regressed)}
    ${card('k-fix', 'Fixed', r.fixed, `of ${r.known} known`, SPARK.fixed, s.fixed)}
    ${card('k-run', 'Runs', r.runCount, last ? `latest ${last.status}` : 'none yet', SPARK.runs, s.runs)}</div>`;
}
const first = (n) => (ui.first ? 0 : n);

function impactStrip(im) {
  if (!im || !im.occurrences) return '';
  return `<section class="card impact"><div class="im"><b data-count="${im.occurrences}">${first(im.occurrences)}</b><span>mismatch occurrences stored</span></div><span class="arr">&rarr;</span>
    <div class="im"><b data-count="${im.issues}">${first(im.issues)}</b><span>Jira issues created</span></div><span class="arr">&rarr;</span>
    <div class="im good"><b data-count="${im.avoided}">${first(im.avoided)}</b><span>duplicate issues avoided${im.perIssue ? ` (${im.perIssue} per bug)` : ''}</span></div>
    <div class="note">Counted from stored data across ${im.tests} test${im.tests === 1 ? '' : 's'}; nothing is estimated.</div></section>`;
}

function charts(r) {
  const total = r.split.reduce((n, d) => n + d.value, 0);
  const legend = Object.entries(COLORS).map(([k, c]) => `<span><i class="lg-${k}"></i>${k}</span>`).join('');
  const dl = r.split.map((d) => `<li><i data-c="${d.type}"></i>${d.label}<b>${d.value}</b></li>`).join('');
  return `<div class="grid g-charts">
    <section class="card"><h2>Bugs per run</h2><div class="legend" data-legend>${legend}</div>${r.trend.length ? stackedBars(r.trend) : '<p class="hint">No finished runs yet.</p>'}</section>
    <section class="card"><h2>Bugs by state</h2>${total ? `<div class="donutwrap">${donut(r.split, total)}<ul class="dl">${dl}</ul></div>` : '<p class="hint">No bugs yet.</p>'}</section></div>`;
}

function twinCaption() {
  const sel = ui.filter.unit ? unitStats([]).find((u) => u.id === ui.filter.unit) : null;
  return sel ? `Showing ${esc(sel.label)} <button class="chip on" data-act="unit-clear">Clear</button>` : 'Drag to rotate · click a unit to filter · click a cube to inspect a bug';
}

function twinCard() {
  return `<section class="card twin-card"><h2>Digital twin: where the bugs sit on the core</h2>
    <div class="legend"><span><i class="lg-Regressed"></i>Regressed</span><span><i class="lg-Recurring"></i>Open</span><span><i class="lg-Fixed"></i>Fixed</span><span class="grow"></span><span id="twinCap">${twinCaption()}</span></div>
    <div class="twin-wrap"><div id="twinHost" class="twin-host"></div><aside id="twinInspector" class="inspector" aria-live="polite"></aside></div>
    <div class="hint">One cube is one bug, placed on the unit that runs its instruction (read from the instruction and mismatch type). A unit with no cubes has no stored bug; that is not proof it was covered.</div></section>`;
}

function worst(list) {
  return list.some((b) => b.state === 'regressed') ? 'regressed' : list.some((b) => b.state === 'open') ? 'open' : 'fixed';
}

function heat(bugs) {
  const ms = [...new Set(bugs.map((b) => b.mnemonic))].sort();
  const ts = [...new Set(bugs.map((b) => b.type))].sort();
  if (!ms.length) return '<section class="card" id="heatCard"><h2>Where the bugs are</h2><p class="hint">No bugs yet.</p></section>';
  const head = ts.map((t) => `<th>${esc(t.replace('MISMATCH', ''))}</th>`).join('');
  const rows = ms.map((m) => `<tr><th class="r">${esc(m)}</th>${ts.map((t) => {
    const cell = bugs.filter((b) => b.mnemonic === m && b.type === t);
    if (!cell.length) return '<td><button class="cell empty" disabled>-</button></td>';
    const on = ui.filter.mnemonic === m && ui.filter.type === t ? ' on' : '';
    return `<td><button class="cell s-${worst(cell)}${on}" data-m="${esc(m)}" data-t="${esc(t)}" data-tip="${esc(`${m} · ${t}: ${cell.length} bug${cell.length > 1 ? 's' : ''}`)}">${cell.length}</button></td>`;
  }).join('')}</tr>`).join('');
  return `<section class="card" id="heatCard"><h2>Where the bugs are</h2><table class="heat"><thead><tr><th></th>${head}</tr></thead><tbody>${rows}</tbody></table>
    <div class="hint">Instruction by mismatch type. Colour is the worst state in the cell. Click a cell to filter the list.</div></section>`;
}

function visible(bugs) {
  const f = ui.filter;
  return bugs.filter((b) => (f.state === 'all' || b.state === f.state) && (!f.mnemonic || (b.mnemonic === f.mnemonic && b.type === f.type)) && (!f.unit || unitOf(b) === f.unit));
}

function table(bugs) {
  const count = (s) => bugs.filter((b) => b.state === s).length;
  const chip = (id, label, n) => `<button class="chip ${ui.filter.state === id ? 'on' : ''}" data-state="${id}">${label}<span class="k">${n}</span></button>`;
  const { rows, more } = bugRows(visible(bugs), 12);
  const body = rows.map((b) => `<tr><td><button class="keybtn" data-sig="${esc(b.sig)}">${esc(b.key)}</button> <a class="ext" data-key="${esc(b.key)}" title="Open ${esc(b.key)} in Jira" aria-label="Open ${esc(b.key)} in Jira">&#8599;</a></td><td><span class="type">${esc(b.type)}</span></td><td class="mono">${esc(b.mnemonic)}</td><td><span class="pill ${esc(b.state)}">${esc(STATE_LABEL[b.state])}</span></td><td>${esc(b.hits)}x</td></tr>`).join('');
  const clear = ui.filter.mnemonic || ui.filter.unit ? `<button class="chip" data-act="clear">Clear filter: ${esc(ui.filter.unit ? (unitStats([]).find((u) => u.id === ui.filter.unit)?.label || ui.filter.unit) : ui.filter.mnemonic)}</button>` : '';
  return `<section class="card" id="tableCard"><h2>Bug list</h2><div class="chips">${chip('all', 'All', bugs.length)}${chip('regressed', 'Regressed', count('regressed'))}${chip('open', 'Open', count('open'))}${chip('fixed', 'Fixed', count('fixed'))}${clear}</div>
    ${rows.length ? `<table class="tbl"><thead><tr><th>Issue</th><th>Type</th><th>Instruction</th><th>State</th><th>Seen</th></tr></thead><tbody>${body}</tbody></table>${more ? `<div class="more">and ${more} more in Jira</div>` : ''}` : '<p class="hint">Nothing matches this filter.</p>'}</section>`;
}

function emptyState() {
  return `<div class="card"><div class="empty-box"><svg width="72" height="72" viewBox="0 0 72 72" aria-hidden="true"><circle cx="36" cy="36" r="30" fill="none" stroke="#DCDFE4" stroke-width="4" stroke-dasharray="6 8"/><path d="M24 38l8 8 16-18" fill="none" stroke="#22A06B" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/></svg>
    <h3>Nothing to sign off yet</h3><p>Play the demo story on the AVA Triage page (Apps in Jira's navigation), or send a report from AVA. The gate, pipeline and charts fill in here.</p></div></div>`;
}


// ---------- where to look (shared by the inspector and the detail drawer) ----------
const FIELD_CLASS = { opcode: 'f-op', rd: 'f-rd', rs1: 'f-rs', rs2: 'f-rs', funct3: 'f-fn', funct7: 'f-fn' };
function fieldValue(f, dec) {
  if (f.name === 'rd') return `x${dec.rd}`;
  if (f.name === 'rs1') return `x${dec.rs1}`;
  if (f.name === 'rs2') return `x${dec.rs2}`;
  return f.bin.length > 7 ? `0x${f.value.toString(16)}` : f.bin;
}
function whereHtml(finding, occ) {
  const dg = diagnose(finding, occ);
  if (!dg) return '';
  let bits = '';
  if (dg.diff) {
    const d = dg.diff; const set = new Set(d.bits);
    const cells = [];
    for (let i = d.width - 1; i >= 0; i -= 1) cells.push(`<i class="b${set.has(i) ? ' x' : ''}${i % 8 === 7 && i !== d.width - 1 ? ' gap' : ''}" data-tip="bit ${i}${set.has(i) ? ' differs' : ''}"></i>`);
    bits = `<div class="cmp"><div><span>Expected (reference)</span><code>${esc(d.iss)}</code></div><div class="bad"><span>RTL gave</span><code>${esc(d.rtl)}</code></div></div>
      <div class="bits" role="img" aria-label="${d.count} differing bits">${cells.join('')}</div>
      <p class="hint">${esc(dg.pattern)} ${d.count ? `${d.count} bit${d.count > 1 ? 's' : ''}: ${esc(d.bits.slice().reverse().join(', '))}.` : ''}</p>`;
  }
  const enc = dg.dec ? `<h3 class="sec">Instruction encoding <span class="mono">${esc(occ.instr)}</span></h3><div class="enc">${dg.dec.fields.map((f) => `<div class="${FIELD_CLASS[f.name] || 'f-imm'} w${f.width}"><b>${esc(f.name)}</b><span>${esc(fieldValue(f, dg.dec))}</span></div>`).join('')}</div>` : '';
  return `<p class="sum">${esc(dg.summary)}</p>${bits}${enc}
    <h3 class="sec">Where to look: <span class="unit-tag">${esc(dg.unitLabel)}</span></h3>
    <ul class="hints">${dg.hints.map((h) => `<li>${esc(h)}</li>`).join('')}</ul>
    <p class="hint">Starting points from rules on the instruction and the differing bits. They are hints, not a root-cause analysis.</p>`;
}

// ---------- bug detail panel ----------
function detailHtml() {
  const d = ui.detail;
  if (!d) return '';
  const bug = ui.data.bugs.find((b) => b.sig === d.sig) || {};
  const head = `<div class="dh"><div><span class="pill ${esc(bug.state)}">${esc(STATE_LABEL[bug.state] || '')}</span><h3 id="dtitle">${esc(bug.key || 'Bug')}</h3><div class="sub"><span class="type">${esc(bug.type)}</span> on <span class="mono">${esc(bug.mnemonic)}</span></div></div><button class="btn" data-act="close" id="dclose" aria-label="Close details">Close</button></div>`;
  if (d.loading) return `<div class="scrim" data-act="close"></div><aside class="drawer" role="dialog" aria-modal="true" aria-labelledby="dtitle">${head}<p class="hint">Loading the evidence</p></aside>`;
  if (d.error) return `<div class="scrim" data-act="close"></div><aside class="drawer" role="dialog" aria-modal="true" aria-labelledby="dtitle">${head}<div class="err">${esc(d.error)}</div></aside>`;
  const { events, occurrences: occ, span } = d.data;
  const steps = lifecycle(events).map((e) => `<li class="ev ${esc(e.kind)}"><b>${esc(e.label)}</b><span>${esc(e.runId)} · ${esc(formatTime(e.at))}</span></li>`).join('');
  const o = occ[0];
  const evidence = o ? `<h2>Where to look</h2>${whereHtml(d.data.finding, o)}<h2>Latest evidence</h2><dl class="kv">
      <dt>Test</dt><dd class="mono">${esc(o.test_key)}</dd><dt>Run</dt><dd class="mono">${esc(o.run_id)}</dd>
      <dt>PC</dt><dd class="mono">${esc(o.pc || '-')}</dd><dt>Instruction</dt><dd class="mono">${esc(o.instr || '-')} ${o.disasm ? `<span class="sub">${esc(o.disasm)}</span>` : ''}</dd></dl>
      <div class="vs"><div class="rtl"><span>RTL</span><code>${esc(o.rtl_value ?? '-')}</code></div><div class="iss"><span>ISS (reference)</span><code>${esc(o.iss_value ?? '-')}</code></div></div>
      ${o.description ? `<p class="desc">${esc(o.description)}</p>` : ''}
      ${o.repro ? `<h2>Reproduce</h2><pre class="repro">${esc(o.repro)}</pre>` : ''}` : '<p class="hint">No stored occurrence yet.</p>';
  const seen = `<div class="facts"><div><b>${esc(span.runs)}</b><span>runs saw it</span></div><div><b>${esc(d.data.finding.hits)}</b><span>occurrences</span></div><div><b class="mono">${esc(d.sig)}</b><span>signature</span></div></div>`;
  return `<div class="scrim" data-act="close"></div><aside class="drawer" role="dialog" aria-modal="true" aria-labelledby="dtitle">${head}${seen}
    <h2>Lifecycle</h2><ol class="timeline">${steps || '<li class="ev new"><b>No events yet</b></li>'}</ol>${evidence}</aside>`;
}

function paintDetail() {
  $('#detail').innerHTML = detailHtml();
  if (ui.detail) $('#dclose')?.focus();
}

async function openDetail(sig) {
  ui.detail = { sig, loading: true };
  paintDetail();
  try {
    const data = await invoke('getBugDetail', { sig });
    if (ui.detail?.sig === sig) ui.detail = { sig, data };
  } catch (e) {
    if (ui.detail?.sig === sig) ui.detail = { sig, error: String(e?.message || e).replace(/^Error:\s*/, '') };
  }
  paintDetail();
}

function closeDetail() { ui.detail = null; paintDetail(); }

document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { if (ui.detail) closeDetail(); else if (ui.inspect) inspectBug(null); } });

// ---------- render ----------
function render() {
  const { runs, bugs } = ui.data;
  const r = readiness(runs, bugs);
  const s = seriesOf(runs);
  const err = ui.error ? `<div class="err">${esc(ui.error)}</div>` : '';
  $('#app').innerHTML = `${header()}${err}${runs.length ? `<div class="grid g-hero">${gate(r)}${pipeline(r)}</div>${kpis(r, s)}${impactStrip(ui.data.impact)}${twinCard()}${charts(r)}<div class="grid g-lower">${heat(bugs)}${table(bugs)}</div>` : emptyState()}
    <div class="foot">Read-only view of the data AVA Triage keeps. Setup and the demo story live on the AVA Triage page.</div>`;
  paintDynamic();
  attachTwin();
  paintDetail();
  if (ui.first) countUp();
  ui.first = false;
}

// Colours that depend on data are set through the CSS object model (not style attributes).
function paintDynamic() {
  document.querySelectorAll('.dl i').forEach((i) => { i.style.background = STATE_COLORS[i.dataset.c]; });
}

function countUp() {
  document.querySelectorAll('[data-count]').forEach((el) => {
    // "10+" is shown as it is; only plain numbers count up.
    const end = Number(el.dataset.count);
    if (!Number.isFinite(end)) { el.textContent = el.dataset.count; return; }
    const t0 = performance.now();
    const tick = (t) => {
      const k = Math.min(1, (t - t0) / 700);
      el.textContent = String(Math.round(end * (1 - (1 - k) ** 3)));
      if (k < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    setTimeout(() => { el.textContent = String(end); }, 900);
  });
}

let twin = null;
let twinFailed = false;
const detailCache = new Map();

function inspectorHtml() {
  const i = ui.inspect;
  if (!i) return '';
  const bug = ui.data.bugs.find((x) => x.sig === i.sig) || {};
  const head = `<div class="ih"><div><span class="pill ${esc(bug.state)}">${esc(STATE_LABEL[bug.state] || '')}</span><h3>${esc(bug.key || 'Bug')}</h3><div class="sub"><span class="type">${esc(bug.type)}</span> on <span class="mono">${esc(bug.mnemonic)}</span></div></div><button class="btn" data-act="insp-close" aria-label="Close inspector">&times;</button></div>`;
  if (i.loading) return `${head}<p class="hint">Loading the evidence</p>`;
  if (i.error) return `${head}<div class="err">${esc(i.error)}</div>`;
  const o = i.data.occurrences[0];
  return `${head}${o ? whereHtml(i.data.finding, o) : '<p class="hint">No stored occurrence yet.</p>'}
    ${o?.repro ? `<h3 class="sec">Reproduce</h3><pre class="repro">${esc(o.repro)}</pre>` : ''}
    <div class="ia"><button class="btn" data-sig="${esc(i.sig)}">Full evidence</button>${bug.key ? `<button class="btn" data-key="${esc(bug.key)}">Open in Jira</button>` : ''}</div>`;
}

function paintInspector() {
  const el = $('#twinInspector');
  if (!el) return;
  el.innerHTML = inspectorHtml();
  el.classList.toggle('open', Boolean(ui.inspect));
}

const short = (h) => h.replace(/^0x0+(?=.)/, '0x');
function calloutFor(bug, data) {
  const o = data?.occurrences?.[0];
  const dg = o ? diagnose(data.finding, o) : null;
  if (dg?.diff) return [`${bug.key || ''} ${bug.mnemonic}`.trim(), `${dg.target} expected ${short(dg.diff.iss)}, got ${short(dg.diff.rtl)}`];
  return [`${bug.key || ''} ${bug.mnemonic}`.trim(), `${bug.type}`];
}

async function inspectBug(sig, bug) {
  if (!sig) { ui.inspect = null; paintInspector(); twin?.selectBug(null); twin?.setInset(0); return; }
  const cached = detailCache.get(sig);
  ui.inspect = cached ? { sig, data: cached } : { sig, loading: true };
  paintInspector();
  twin?.setInset(Math.min(190, ($('.twin-wrap')?.clientWidth || 800) * 0.2));
  twin?.selectBug(sig, calloutFor(bug, cached));
  if (cached) return;
  try {
    const data = await invoke('getBugDetail', { sig });
    detailCache.set(sig, data);
    if (ui.inspect?.sig === sig) { ui.inspect = { sig, data }; twin?.selectBug(sig, calloutFor(bug, data)); }
  } catch (e) {
    if (ui.inspect?.sig === sig) ui.inspect = { sig, error: String(e?.message || e).replace(/^Error:\s*/, '') };
  }
  paintInspector();
}

function attachTwin() {
  const host = $('#twinHost');
  if (!host || twinFailed) return;
  try {
    if (!twin) {
      twin = createTwin({
        onSelectUnit: (id) => { ui.filter.unit = id; twin.setSelectedUnit(id); refreshTwinCaption(); rerenderList(); },
        onSelectBug: (sig, bug) => inspectBug(sig, bug),
        onHover: (hit, e) => {
          const t = tip();
          if (!hit) { t.classList.remove('show'); return; }
          const st = hit.stat;
          t.textContent = hit.bug
            ? `${hit.bug.key || 'Bug'} · ${hit.bug.mnemonic} ${hit.bug.type} · ${STATE_LABEL[hit.bug.state] || ''}. Click to inspect.`
            : `${st.label}: ${st.total ? `${st.total} bug${st.total > 1 ? 's' : ''} (${st.counts.regressed} regressed, ${st.counts.open} open, ${st.counts.fixed} fixed)` : 'no stored bugs'}`;
          t.classList.add('show');
          t.style.transform = `translate(${e.clientX + 14}px, ${e.clientY + 14}px)`;
        },
      });
    }
    host.appendChild(twin.el);
    twin.resize();
    twin.setData(unitStats(ui.data.bugs));
    twin.setSelectedUnit(ui.filter.unit);
    if (ui.inspect) { twin.selectBug(ui.inspect.sig, calloutFor(ui.data.bugs.find((x) => x.sig === ui.inspect.sig) || {}, ui.inspect.data)); }
    paintInspector();
    if (!host.dataset.ro && 'ResizeObserver' in window) { host.dataset.ro = '1'; new ResizeObserver(() => twin.resize()).observe(host); }
  } catch (e) {
    twinFailed = true;
    host.innerHTML = '<p class="hint">The 3D view needs WebGL, which this browser did not provide. Everything else works.</p>';
  }
}

function refreshTwinCaption() {
  const c = $('#twinCap');
  if (c) c.innerHTML = twinCaption();
}

function rerenderList() {
  const bugs = ui.data.bugs;
  const h = $('#heatCard'); const t = $('#tableCard');
  if (h) h.outerHTML = heat(bugs);
  if (t) t.outerHTML = table(bugs);
}

// ---------- events ----------
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-state],[data-m],[data-key],[data-act],[data-sig]');
  if (!el || !ui.data) return;
  if (el.dataset.act === 'refresh') { load(true); return; }
  if (el.dataset.act === 'close') { closeDetail(); return; }
  if (el.dataset.act === 'insp-close') { inspectBug(null); return; }
  if (el.dataset.sig) { openDetail(el.dataset.sig); return; }
  if (el.dataset.act === 'unit-clear') { ui.filter.unit = null; twin?.setSelectedUnit(null); refreshTwinCaption(); rerenderList(); return; }
  if (el.dataset.act === 'clear') { ui.filter.mnemonic = null; ui.filter.type = null; ui.filter.unit = null; twin?.setSelectedUnit(null); refreshTwinCaption(); rerenderList(); return; }
  if (el.dataset.state) { ui.filter.state = el.dataset.state; rerenderList(); return; }
  if (el.dataset.m) {
    const same = ui.filter.mnemonic === el.dataset.m && ui.filter.type === el.dataset.t;
    ui.filter.mnemonic = same ? null : el.dataset.m;
    ui.filter.type = same ? null : el.dataset.t;
    rerenderList();
    return;
  }
  if (el.dataset.key) router.open(`/browse/${el.dataset.key}`).catch(() => {});
});

const tip = () => $('#tip');
document.addEventListener('mouseover', (e) => {
  const el = e.target.closest('[data-tip]');
  if (!el) return;
  tip().textContent = el.dataset.tip;
  tip().classList.add('show');
});
document.addEventListener('mousemove', (e) => {
  tip().style.transform = `translate(${e.clientX + 14}px, ${e.clientY + 14}px)`;
});
document.addEventListener('mouseout', (e) => {
  if (e.target.closest('[data-tip]')) tip().classList.remove('show');
});

// ---------- data ----------
let timer = null;
async function load(manual = false) {
  clearTimeout(timer);
  try {
    const next = await invoke('getOverview');
    ui.error = '';
    ui.updated = new Date();
    const sig = JSON.stringify([next.runs.map((r) => [r.run_id, r.status, r.inFlight, r.new_count, r.fixed_count, r.regressed_count]), next.bugs]);
    ui.data = next;
    if (sig !== ui.signature || manual || !$('#app .top')) { ui.signature = sig; render(); }
  } catch (e) {
    ui.error = String(e?.message || e).replace(/^Error:\s*/, '');
    if (!ui.data) { $('#app').innerHTML = `<div class="err">${esc(ui.error)}</div>`; }
  }
  const busy = ui.data?.runs?.some((r) => r.inFlight);
  timer = setTimeout(() => { if (!document.hidden) load(); else timer = setTimeout(load, 15000); }, busy ? 4000 : 15000);
}

(async () => {
  try { await view.theme.enable(); } catch { /* an older host: the fallbacks in the CSS apply */ }
  load();
})();
