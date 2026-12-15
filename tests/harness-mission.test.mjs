import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { EventEmitter } from 'node:events';
import {
  existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync,
} from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createBridge } from '../plugins/dsh-plugin-skydivekit/bridge.js';

const base = fileURLToPath(new URL('../.tools/dsh-030/', import.meta.url));
const start = 'start NP-279 6';
function fixture(t) {
  mkdirSync(base, { recursive: true });
  const home = mkdtempSync(join(base, 'unit-'));
  t.after(() => {
    assert.ok(resolve(home).startsWith(resolve(base) + sep + 'unit-'));
    rmSync(home, { recursive: true, force: true });
  });
  const exe = join(home, 'inert.exe');
  writeFileSync(exe, 'test-only');
  const env = {
    SKYDIVEKIT_EXE: exe, SKYDIVEKIT_SHA256: createHash('sha256').update('test-only').digest('hex'),
    SystemRoot: 'windows', LOCALAPPDATA: home, DEEPSEEK_API_KEY: 'sensitive', OTHER_SECRET: 'private',
    PATH: 'untrusted', ELECTRON_RUN_AS_NODE: '1', NODE_OPTIONS: 'unsafe',
    SKYDIVEKIT_VOICE: 'on', SKYDIVEKIT_VOICE_DEMO: '1', QIANWEN_TOKEN_PLAN_API_KEY: 'blocked',
  };
  const launches = [];
  const bridge = createBridge(env, (file, args, opts) => {
    const child = new EventEmitter();
    child.unref = () => {};
    launches.push({ file, args, opts, child });
    queueMicrotask(() => child.emit('spawn'));
    return child;
  });
  const session = {};
  const send = (rawInput, owner = session, signal) => bridge.handle({ rawInput, agent: { session: owner }, signal });
  const folder = () => join(home, 'SkydiveKit', 'bridge', launches.at(-1).args[3]);
  const publish = (phase, overrides = {}) => writeFileSync(join(folder(), 'status.json'), JSON.stringify({
    phase, parcel: 'NP-279', step: 4, requests: 5, elapsed_ms: 400, events: ['secret'], reason: 'private',
    readback: 'ABC123', ...overrides,
  }));
  return { env, exe, launches, bridge, send, folder, publish, home };
}

test('only the known parcel grammar can launch a pinned executable', async t => {
  const { send, env, launches, home, exe } = fixture(t);
  assert.equal((await send('help')).kind, 'success');
  for (const line of ['start XX-123 6', 'start NP-279 0', 'start NP-279 100', 'start NP-279 06',
    'start NP-279 6 --auto', 'start NP-279 6\nstop', 'start np-279 6', 'approve', 'start NP-279 6;whoami']) {
    assert.equal((await send(line)).kind, 'error');
  }
  for (const path of ['inert.exe', '', undefined, join(home, 'absent.exe')]) {
    env.SKYDIVEKIT_EXE = path;
    assert.equal((await send(start)).kind, 'error');
  }
  env.SKYDIVEKIT_EXE = exe;
  for (const hash of [undefined, '', '0'.repeat(64), 'a'.repeat(65)]) {
    env.SKYDIVEKIT_SHA256 = hash;
    assert.equal((await send(start)).kind, 'error');
  }
  assert.equal(launches.length, 0);
  assert.equal(existsSync(join(home, 'SkydiveKit')), false);
});

test('one session owns each task, no credentials or automatic approval cross the process boundary', async t => {
  const { send, launches, folder, publish, exe, home } = fixture(t);
  assert.equal((await send(start)).kind, 'success');
  assert.equal(launches.length, 1);
  const { file, args, opts } = launches[0];
  assert.equal(file, exe);
  assert.deepEqual(args.slice(0, 3), ['--harness', 'NP-279', '6']);
  assert.equal(args.length, 4);
  assert.match(args[3], /^[a-f0-9]{32}$/);
  assert.equal(opts.shell, false);
  assert.deepEqual(opts.env, { SystemRoot: 'windows', LOCALAPPDATA: home });
  assert.deepEqual(readdirSync(folder()), []);
  assert.match((await send('status')).text, /starting/);
  for (const phase of ['pending', 'starting', 'running', 'stopping', 'stopped']) {
    publish(phase);
    const status = await send('status');
    assert.equal(status.kind, 'success');
    assert.ok(status.text.includes(phase));
    assert.doesNotMatch(status.text, /ABC123|secret|private/);
    assert.equal((await send('readback')).kind, 'error');
    for (const line of ['status', 'stop', 'readback']) assert.equal((await send(line, {})).kind, 'error');
  }
  publish('verified');
  assert.deepEqual(await send('readback'), { kind: 'success', text: 'ABC123' });
  assert.equal((await send('readback', {})).kind, 'error');
  assert.equal(existsSync(join(folder(), 'stop')), false);
  assert.equal((await send(start)).kind, 'success');
  assert.notEqual(launches[0].args[3], launches[1].args[3]);
  assert.equal((await send('readback')).kind, 'error');
});

test('status validates the parcel, counters, phase, file type and exact readback format', async t => {
  const { send, publish, folder, home } = fixture(t);
  await send(start);
  for (const readback of ['abc123', 'ABC123\n', 'ABC1234', 'ABC12', 123456, ['ABC123'], null]) {
    publish('verified', { readback });
    assert.equal((await send('readback')).kind, 'error');
  }
  for (const patch of [{ parcel: 'HX-428' }, { elapsed_ms: -1 }, { phase: 'approved' }, { step: 0.5 }]) {
    publish('verified', patch);
    assert.equal((await send('status')).kind, 'error');
    assert.equal((await send('readback')).kind, 'error');
  }
  const path = join(folder(), 'status.json');
  for (const contents of ['{', ' '.repeat(70000)]) {
    writeFileSync(path, contents);
    assert.equal((await send('status')).kind, 'error');
  }
  publish('verified');
  linkSync(path, join(home, 'second-copy'));
  assert.equal((await send('readback')).kind, 'error');
  assert.equal((await send('stop')).kind, 'success');
});

test('stop during approval signals only that ticket and does not fake a stopped result', async t => {
  const { send, launches, publish, folder } = fixture(t);
  await send(start);
  publish('pending');
  assert.equal((await send(start, {})).kind, 'error');
  assert.equal((await send(start)).kind, 'error');
  for (let i = 0; i < 2; i++) assert.equal((await send('stop')).kind, 'success');
  assert.equal(readFileSync(join(folder(), 'stop')).length, 0);
  assert.match((await send('status')).text, /pending/);
  launches[0].child.emit('exit', 1);
  assert.match((await send('status')).text, /stopped/);
  assert.equal((await send('readback')).kind, 'error');
});

test('unmount asks the active task to stop, cancellation during hashing launches nothing', async t => {
  const { send, bridge, folder, launches } = fixture(t);
  const pending = send(start);
  assert.equal((await send('stop')).kind, 'success');
  assert.equal((await pending).kind, 'error');
  assert.equal(launches.length, 0);
  await send(start);
  bridge.dispose();
  assert.ok(existsSync(join(folder(), 'stop')));
  assert.equal((await send(start)).kind, 'error');
});

test('a redirected bridge directory cannot issue a ticket', async t => {
  const { send, home, launches } = fixture(t);
  const target = join(home, 'redirect');
  mkdirSync(target);
  symlinkSync(target, join(home, 'SkydiveKit'), process.platform === 'win32' ? 'junction' : 'dir');
  assert.equal((await send(start)).kind, 'error');
  assert.equal(launches.length, 0);
  assert.deepEqual(readdirSync(target), []);
});

test('only fixed reason codes appear, and only after a stopped status', async t => {
  const { send, publish } = fixture(t);
  await send(start);
  for (const reason of ['cancelled', 'input_interlock', 'occluded', 'focus_lost', 'foreign_foreground',
    'foreground_changed', 'unexpected_edit', 'text_changed', 'document_changed', 'stale_page',
    'window_binding_changed', 'editor_changed', 'write_not_authorized', 'input_busy', 'task_expired',
    'provider_error', 'worker_stopped', 'other_editor_open', 'voice_stop', 'voice_unavailable',
    'voice_test_timeout', 'no_isolated_editor', 'overlay_present', 'setup_window_error',
    'setup_access_denied', 'setup_timeout', 'editor_launch_failed', 'browser_launch_failed',
    'window_gone', 'guard_unresponsive']) {
    publish('stopped', { reason });
    assert.ok((await send('status')).text.endsWith(' reason=' + reason));
    publish('running', { reason });
    assert.doesNotMatch((await send('status')).text, /reason=/);
  }
  for (const reason of [null, ['cancelled'], 'cancelled\nprivate', 'secret', 'ABC123', 'toString']) {
    publish('stopped', { reason });
    assert.match((await send('status')).text, /^NP-279 · DISPLAY6 · stopped · step=4 requests=5 elapsed_ms=400 reason=unknown$/);
  }
});

test('the command cannot activate voice, start a demo or grant consent', async t => {
  const { send, launches } = fixture(t);
  assert.match((await send('help')).text, /麦克风只能在本机应用中手动启用/);
  for (const line of ['voice', 'voice start', 'microphone', 'approve', '查询包裹',
    start + ' --voice', start + ' --voice-demo', start + ' --microphone', start + ' --approve']) {
    assert.equal((await send(line)).kind, 'error');
  }
  assert.equal(launches.length, 0);
});

test('optional stage and voice diagnostics preserve metrics without granting readback', async t => {
  const { send, publish } = fixture(t);
  await send(start);
  const metrics = 'NP-279 · DISPLAY6 · running · step=4 requests=5 elapsed_ms=400';
  const stages = ['idle', 'preparing', 'editor', 'browser', 'observing', 'planning', 'verifying', 'closing'];
  const voices = ['off', 'loading', 'ready', 'start', 'stop', 'error', 'demo'];
  for (const stage of stages) {
    for (const voice of voices) {
      publish('running', { stage, voice, reason: 'voice_stop', transcript: 'private' });
      assert.equal((await send('status')).text, metrics + ' stage=' + stage + ' voice=' + voice);
      assert.equal((await send('readback')).kind, 'error');
    }
  }
  publish('stopped', { stage: 'closing', voice: 'stop', reason: 'voice_stop' });
  assert.match((await send('status')).text, /stage=closing voice=stop reason=voice_stop$/);
  assert.equal((await send('readback')).kind, 'error');
});

test('missing or unrecognized optional fields stay out of logs', async t => {
  const { send, publish } = fixture(t);
  await send(start);
  const metrics = 'NP-279 · DISPLAY6 · running · step=4 requests=5 elapsed_ms=400';
  for (const value of [undefined, null, false, 1, 'toString', 'private', 'ready\nprivate',
    ['ready'], ['planning'], { stage: 'planning' }]) {
    publish('running', { stage: value, voice: value });
    assert.equal((await send('status')).text, metrics);
    publish('running', { stage: 'browser', voice: value });
    assert.equal((await send('status')).text, metrics + ' stage=browser');
    publish('running', { stage: value, voice: 'ready' });
    assert.equal((await send('status')).text, metrics + ' voice=ready');
  }
});
