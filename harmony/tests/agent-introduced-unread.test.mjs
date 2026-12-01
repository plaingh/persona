import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks, stripTypeScriptTypes } from 'node:module';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const coreHelper = process.env.PERSONA_CORE_HOST_REPLAY;
globalThis.agentIntroCoreSort = (input) => {
  if (!coreHelper) throw new Error('PERSONA_CORE_HOST_REPLAY is required');
  const result = spawnSync(coreHelper, [], {
    input: (() => {
      const payload = Buffer.from(input);
      const frame = Buffer.alloc(5);
      frame.writeUInt32LE(payload.length + 1, 0);
      frame[4] = 10;
      return Buffer.concat([frame, payload]);
    })(),
    encoding: 'buffer',
    timeout: 10000,
    maxBuffer: 32 * 1024 * 1024,
  });
  if (result.error || result.status !== 0) throw new Error('real core helper failed');
  const size = result.stdout.readUInt32LE(0);
  if (size < 1 || result.stdout[4] !== 1) throw new Error('real core rejected input');
  return result.stdout.subarray(5, 4 + size).toString('utf8');
};

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'libpersona_core_ohos.so') return { url: 'agent-intro-core:', shortCircuit: true };
    if (context.parentURL?.endsWith('/AgentWorkspace.ets') && specifier === './Wire') {
      return { url: new URL('./Wire.ets', context.parentURL).href, shortCircuit: true };
    }
    if (context.parentURL?.includes('/entry/src/main/ets/')) {
      const resolved = new URL(specifier, context.parentURL);
      if (['/Wire', '/AgentActivityGroups', '/AgentRepositoryPlace', '/MachineDashboard', '/InteractionDecision', '/AgentViews', '/AgentViewWire'].some((n) => resolved.pathname.endsWith(n))) {
        resolved.pathname += '.ets';
      } else if (!/\.[a-z]+$/i.test(resolved.pathname)) {
        resolved.pathname += '.ts';
      }
      return { url: resolved.href, shortCircuit: true };
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (url === 'agent-intro-core:') {
      return { format: 'module', shortCircuit: true, source: 'export default { coreProjectSort(input) { return globalThis.agentIntroCoreSort(input); } };' };
    }
    if (url.endsWith('.ets') || url.endsWith('/AgentListAdapter.ts') || url.endsWith('/AgentListProjection.ts')) {
      const source = readFileSync(new URL(url), 'utf8').replace(/@ObservedV2\s*/g, '').replace(/@Trace\s+/g, '');
      return { format: 'module', source: stripTypeScriptTypes(source), shortCircuit: true };
    }
    return next(url, context);
  },
});

const { AgentWorkspace } = await import('../entry/src/main/ets/models/AgentWorkspace.ets');
const { ResourceRow } = await import('../entry/src/main/ets/models/Wire.ets');

const KEYS = [
  'agents_hide_agent_introduced_unread',
  'agents_hide_agent_introduced_unread_hint',
  'agents_agent_introduced_unread_hidden',
  'agents_agent_introduced_unread_shown',
  'agents_agent_introduced_unread_show',
  'agents_agent_introduced_unread_hide',
  'agents_agent_introduced_unread_hint',
  'agents_agent_introduced_unread_enable',
  'agents_agent_introduced_unread_dismiss',
];

function row(id, state, extra = {}) {
  return ResourceRow.from({
    session_id: id,
    machine_id: 'm1',
    manager: 'work',
    title: 'Agent ' + id,
    cwd: '/repo',
    repo_root: '/repo',
    pane_id: 'herdr:pane-' + id,
    worktree: '/repo',
    branch: 'main',
    status: state === 'unread' ? 'done' : state,
    state,
    updated_at: '2026-12-01T10:00:00Z',
    ...extra,
  }, 'session');
}

function makeClient(sessions, hideAgentIntroducedUnread) {
  const machine = ResourceRow.from({ id: 'm1', manager: 'work', name: 'Studio', online: true, trust: 'personal' }, 'machine');
  const repo = {
    async call(path) {
      if (path === '/api/v1/pins') return { spaces: [], sessions: [] };
      if (path === '/api/v1/mutes') return { spaces: [], sessions: [], allowed: [] };
      return { ok: true };
    },
  };
  return {
    connected: true,
    demo: false,
    sessionsReady: true,
    hideAgentIntroducedUnread,
    hideAgentIntroducedUnreadSupported: true,
    profile: { id: 'hub', manager: 'work' },
    features: [],
    sessions,
    machines: [machine],
    selected: new ResourceRow(),
    repo() { return repo; },
    scope() { return 'hub:work'; },
    connectionGeneration() { return 1; },
    owns(g, s) { return g === 1 && s === 'hub:work'; },
    target(r) { return JSON.stringify(['hub:work', r.kind, r.machine, r.id]); },
    machineName() { return 'Studio'; },
    shortPath(p) { return p; },
    operationBlocked() { return false; },
    async loadView() { return ''; },
    async saveView() {},
    directoryOwners() { return [this]; },
    groupName() { return 'Hub'; },
    directoryOwnerFor() { return this; },
    async refreshDirectory() {},
    async refresh() {},
  };
}

test('AgentWorkspace respects hideAgentIntroducedUnread through real persona-core-ohos and supports per-visit reveal', async () => {
  const sessions = [
    row('u1', 'unread'),
    row('a1', 'unread', { agent_introduced: true }),
    row('a-needs', 'needs_you', { agent_introduced: true }),
  ];

  // Default off: both u1 and a1 appear in Unread, agentIntroducedUnreadCount is 1.
  const client = makeClient(sessions, false);
  const ws = new AgentWorkspace();
  await ws.open(client);
  ws.setQuickFilter('unread');
  assert.equal(ws.agentIntroducedUnreadCount, 1);
  assert.deepEqual(ws.visibleRows().map((r) => r.id).sort(), ['a1', 'u1']);

  // Opt-in on: a1 hidden from Unread, Needs You count stays 1.
  client.hideAgentIntroducedUnread = true;
  ws.setQuickFilter('unread');
  assert.equal(ws.agentIntroducedUnreadCount, 1);
  assert.equal(ws.filterCounts.unread, 1);
  assert.equal(ws.filterCounts.needsYou, 1);
  assert.deepEqual(ws.visibleRows().map((r) => r.id), ['u1']);

  // Inline per-visit reveal restores a1 without mutating client preference.
  ws.toggleRevealAgentIntroducedUnread();
  assert.equal(ws.revealAgentIntroducedUnread, true);
  assert.deepEqual(ws.visibleRows().map((r) => r.id).sort(), ['a1', 'u1']);

  // Switching away from Unread resets reveal flag.
  ws.setQuickFilter('all');
  assert.equal(ws.revealAgentIntroducedUnread, false);
});

test('Harmony string resources define all quiet agent-introduced Unread keys across base, en_US, zh_CN, and ja_JP', () => {
  for (const locale of ['base', 'en_US', 'zh_CN', 'ja_JP']) {
    const raw = readFileSync('harmony/entry/src/main/resources/' + locale + '/element/string.json', 'utf8');
    const parsed = JSON.parse(raw);
    const map = new Map(parsed.string.map((entry) => [entry.name, entry.value]));
    for (const key of KEYS) {
      assert.ok(map.has(key), locale + ' missing key ' + key);
      assert.ok(String(map.get(key)).trim().length > 0, locale + ' empty key ' + key);
    }
  }
});

test('ClientModel, AgentListPage, and Settings wire hide_agent_introduced_unread cleanly', () => {
  const clientModel = readFileSync('harmony/entry/src/main/ets/models/ClientModel.ets', 'utf8');
  assert.match(clientModel, /hide_agent_introduced_unread/);
  assert.match(clientModel, /setHideAgentIntroducedUnread/);
  assert.match(clientModel, /dismissAgentIntroducedUnreadHint/);

  const listPage = readFileSync('harmony/entry/src/main/ets/components/AgentListPage.ets', 'utf8');
  assert.match(listPage, /agents\.unread\.agent_introduced_filter/);
  assert.match(listPage, /agents\.unread\.agent_introduced_hint/);

  const settings = readFileSync('harmony/entry/src/main/ets/components/SettingsPage.ets', 'utf8');
  assert.match(settings, /appearance\.hide-agent-introduced-unread/);
  const phoneSettings = readFileSync('harmony/entry/src/main/ets/components/PhoneAppearanceSettings.ets', 'utf8');
  assert.match(phoneSettings, /settings\.appearance\.hide_agent_introduced_unread/);
});
