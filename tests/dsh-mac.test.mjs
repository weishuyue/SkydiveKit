import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createHarness } from '../plugins/dsh-skydivekit/harness.js';
import { macTarget, MacError } from '../plugins/dsh-skydivekit/mac.js';

const cfg = {
  SKYDIVEKIT_MAC_HELPER: '/opt/skydivekit/mac',
  SKYDIVEKIT_MAC_BUNDLE: 'org.example.target',
  SKYDIVEKIT_MAC_TITLE: 'private title',
  DEEPSEEK_API_KEY: 'must not reach native worker',
  DSH_HOME: '/private/path',
};

test('native helper accepts only explicit host configuration and a minimal environment', () => {
  assert.throws(() => macTarget({}), MacError);
  assert.throws(() => macTarget({ ...cfg, SKYDIVEKIT_MAC_TITLE: '' }), MacError);
  assert.throws(() => macTarget({ ...cfg, SKYDIVEKIT_MAC_HELPER: 'relative' }), MacError);
  const target = macTarget(cfg);
  assert.equal(target.arg, '--window');
  assert.deepEqual(Object.keys(target.childEnv), ['SKYDIVEKIT_MAC_BUNDLE', 'SKYDIVEKIT_MAC_TITLE']);
  const demo = macTarget({ ...cfg, SKYDIVEKIT_MAC_DEMO: '1' });
  assert.equal(demo.arg, '--demo');
  assert.deepEqual(demo.childEnv, {});
});

const field = { ref: 'c1', label: '名称', role: 'field', kind: 'type', filled: false };
const input = { kind: 'type', ref: 'c1', text: '松树' };
function rig() {
  const state = { revision: 1, applied: [], closed: 0, seen: [] };
  const native = async () => ({
    snapshot: () => ({ origin: 'AppKit', revision: state.revision, view: {
      controls: [{ ...field, filled: state.revision > 1 }], up: false, down: false, y: 0,
    } }),
    verify: () => { if (state.changed) throw new MacError('stale'); },
    perform(action) {
      state.applied.push(action);
      if (!state.static) state.revision++;
    },
    close() { state.closed++; },
  });
  const harness = createHarness({ native, browser: false });
  const id = randomUUID();
  const llm = { async *stream(request) {
    state.seen.push(request.messages);
    const action = state.seen.length === 1 ? input : { kind: 'done', text: '已完成' };
    yield { type: 'text-delta', text: JSON.stringify(action) };
    yield { type: 'finish', reason: { kind: 'stop' } };
  } };
  const send = (cmd, attachments = []) => harness.execute(llm, {
    signal: new AbortController().signal, attachments, rawInput: '浏览器 ' + id + ' ctrl-' + cmd,
  });
  const ok = async cmd => {
    const reply = await send(cmd);
    assert.equal(reply.kind, 'success', reply.text);
    return JSON.parse(reply.text);
  };
  return { state, send, ok };
}

test('no screenshot required or accepted on native plans, real adapter gets fresh structured observations', async () => {
  const { ok, state, send } = rig();
  assert.equal((await send('open')).kind, 'error');
  const scene = await ok('mac');
  assert.ok(!('png' in scene));
  const cmd = 'plan-' + scene.frame + ' 将名称填写为松树';
  assert.equal((await send(cmd, [{ type: 'image', attachment: { width: 960, height: 600 } }])).kind, 'error');
  const proposal = await ok(cmd);
  assert.deepEqual(proposal.review, { ref: 'c1', label: '将「名称」替换为「松树」' });
  assert.equal(state.applied.length, 0);
  const after = await ok('run-' + proposal.token);
  assert.equal(after.more, true);
  assert.deepEqual(state.applied, [input]);
  assert.equal((await ok('next-' + after.frame)).done, true);
  const snapshots = state.seen.map(messages => {
    assert.deepEqual(messages[0].content.map(block => block.type), ['text']);
    return JSON.parse(messages[0].content[0].text);
  });
  assert.deepEqual(snapshots.map(s => s.controls[0].filled), [false, true]);
  assert.deepEqual(snapshots[1].executed, [proposal.review.label]);
  await ok('close');
  assert.equal(state.closed, 1);
});

test('stale native actions, duplicate approvals, and fabricated field values are refused', async () => {
  const { ok, state, send } = rig();
  const { frame } = await ok('mac');
  assert.equal((await ok('plan-' + frame + ' 填写名称为松林')).done, true);
  const ticket = await ok('local-' + frame + ' 填写 名称=松树');
  state.changed = true;
  assert.match((await send('run-' + ticket.token)).text, /已变化/);
  state.changed = false;
  assert.equal((await send('run-' + ticket.token)).kind, 'error');
  assert.equal(state.applied.length, 0);
  await ok('close');
});

test('an unchanged native revision halts without resubmitting the action', async () => {
  const { ok, state } = rig();
  state.static = true;
  const { frame } = await ok('mac');
  const ticket = await ok('plan-' + frame + ' 填写名称为松树');
  const result = await ok('run-' + ticket.token);
  assert.equal(result.more, false);
  assert.match(result.message, /已暂停/);
  assert.equal(state.applied.length, 1);
  await ok('close');
});

test('missing accessibility permission does not fall back to another target', async () => {
  const harness = createHarness({ native: async () => { throw new MacError('permission'); } });
  const open = () => harness.execute(null, {
    signal: new AbortController().signal, rawInput: '浏览器 ' + randomUUID() + ' ctrl-mac',
  });
  for (let i = 0; i < 2; i++) assert.match((await open()).text, /辅助功能权限/);
});
