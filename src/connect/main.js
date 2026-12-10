// "Connect AVA": web trigger URL, ingest token and send snippets with copy
// buttons. This is Custom UI inside a UI Kit Frame, because UI Kit itself
// cannot write to the clipboard.
import { events, invoke, view } from '@forge/bridge';
import { formatTime, sendSnippets } from '../core/admin.js';

const root = document.getElementById('root');
let state = null;
let newToken = null;
let locale;
let timeZone;
let confirming = false;
let busy = false;
let error = null;

const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const area = el('textarea', { value: text });
    document.body.append(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    if (!ok) throw new Error('copy failed');
  }
}

function copyButton(text, what) {
  const button = el('button', { type: 'button', textContent: 'Copy', ariaLabel: `Copy ${what}` });
  button.onclick = async () => {
    try {
      await copy(text);
      button.textContent = 'Copied';
    } catch {
      button.textContent = 'Select and copy';
    }
    setTimeout(() => { button.textContent = 'Copy'; }, 2000);
  };
  return button;
}

const block = (label, text) => el('div', { className: 'field' },
  el('div', { className: 'head' }, el('span', { className: 'label', textContent: label }), copyButton(text, label)),
  el('pre', { textContent: text }));

async function rotate() {
  // Rotating breaks whoever uses the old token, so ask for a second click.
  if (state.token && !confirming) {
    confirming = true;
    return render();
  }
  confirming = false;
  busy = true;
  error = null;
  render();
  try {
    newToken = (await invoke('rotateToken')).token;
    state = await invoke('getState');
    await events.emit('ava.token-changed', true);
  } catch (e) {
    error = e.message;
  }
  busy = false;
  render();
}

function render() {
  if (!state) {
    root.replaceChildren(error ? el('div', { className: 'error', textContent: error }) : 'Loading…');
    return;
  }
  const button = el('button', {
    type: 'button',
    className: state.token ? '' : 'primary',
    disabled: busy,
    textContent: confirming ? 'Click again: the old token stops working' : state.token ? 'Rotate token' : 'Generate token',
    onclick: rotate,
  });
  const tokenText = state.token
    ? `Token ending in …${state.token.last4}, created ${formatTime(state.token.createdAt, locale, timeZone)}.`
    : 'No token yet. AVA sends it in the x-ava-token header.';
  root.replaceChildren(
    ...(error ? [el('div', { className: 'error', textContent: error })] : []),
    block('Web trigger URL', state.url),
    el('div', { className: 'head' }, el('span', { textContent: tokenText }), button),
    ...(newToken ? [el('div', { className: 'warning' },
      block('New token. Copy it now, it is shown only once.', newToken))] : []),
    ...sendSnippets(state.url, newToken).map((s) => block(s.label, s.text)),
  );
}

async function start() {
  await view.theme.enable().catch(() => {});
  try {
    const [context, s] = await Promise.all([view.getContext(), invoke('getState')]);
    ({ locale, timezone: timeZone } = context);
    state = s;
  } catch (e) {
    error = e.message;
  }
  render();
}

start();
