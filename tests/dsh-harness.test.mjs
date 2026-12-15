import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createHarness, localAction, describe } from '../plugins/dsh-skydivekit/harness.js';
import { parse } from '../plugins/dsh-skydivekit/grounding.js';
import { size } from '../plugins/dsh-skydivekit/control.js';

const click = { kind: 'click', ref: 'c1' };
const target = { ...click, label: '更多', x: 28, y: 50 };
const field = { kind: 'type', ref: 'c2', label: '名称', x: 42, y: 72 };
const view = { controls: [target, field], up: false, down: true, y: 0 };
const images = [{ type: 'image', attachment: size }];

function rig(decide = () => click) {
  const id = randomUUID(), signal = new AbortController().signal;
  const state = { now: 0, changed: false, closed: 0, events: [], observations: [] };
  const driver = {
    snapshot: () => ({ png: String(state.static ? 0 : state.events.length), view, origin: 'https://example.org' }),
    verify() { if (state.changed) throw Error('stale'); },
    perform(action) { state.events.push(action); },
    close() { state.closed++; },
  };
  const lab = createHarness({
    open: async () => driver,
    now: () => state.now,
    plan: async (llm, img, task, signal) => {
      state.observations.push(task);
      return decide(task, signal);
    },
  });
  const send = (cmd, attachments = [], owner = id) => lab.execute(null,
    { rawInput: '浏览器 ' + owner + ' ctrl-' + cmd, signal, attachments });
  const ok = async (...args) => {
    const reply = await send(...args);
    assert.equal(reply.kind, 'success', reply.text);
    return JSON.parse(reply.text);
  };
  return { state, driver, lab, send, ok };
}

test('strict action envelope does not accept scripts, URLs, unspecified coordinates or extra keys', () => {
  const read = obj => parse(JSON.stringify(obj), 'operate', size);
  assert.deepEqual(read(click), click);
  assert.equal(read({ kind: 'stop' }), null);
  for (const value of [{ ...click, url: 'https://elsewhere.invalid' }, { ...click, ref: 'c0' },
    { kind: 'type', ref: 'c2', text: 'a\nb' }, { kind: 'click', x: 1, y: 2 },
    { kind: 'script' }, { kind: 'scroll', direction: 'left' }, { kind: 'done', text: '' }]) {
    assert.throws(() => read(value));
  }
});

test('local commands require an exact unique label and literal input', () => {
  assert.deepEqual(localAction('点击 更多', view), click);
  assert.equal(localAction('不要点击 更多', view), null);
  assert.equal(localAction('点击 更多', { controls: [target, target] }), null);
  assert.equal(describe({ kind: 'type', ref: 'c2', text: '未指定' }, view, '填入姓名'), null);
  assert.equal(describe({ ...click, ref: 'c2' }, view, '点击'), null);
  assert.equal(describe({ kind: 'scroll', direction: 'up' }, view, '向上滚动'), null);
});

test('same browser accepts new tasks, local actions never invoke the model', async () => {
  const { ok, state } = rig();
  let frame = (await ok('open')).frame;
  for (const command of ['点击 更多', '填写 名称=小明']) {
    const ticket = await ok('local-' + frame + ' ' + command);
    frame = (await ok('run-' + ticket.token)).frame;
  }
  assert.deepEqual(state.events, [click, { kind: 'type', ref: 'c2', text: '小明' }]);
  assert.equal(state.observations.length, 0);
  await ok('close');
  assert.equal(state.closed, 1);
});

test('only one approval can run on the observed frame and only for its owner', async () => {
  const { ok, send, state } = rig(task => task.executed.length ? { kind: 'done', text: '已打开' } : click);
  const { frame } = await ok('open');
  const { token } = await ok('plan-' + frame + ' 打开更多', images);
  assert.equal(state.events.length, 0);
  assert.equal((await send('run-' + token, [], randomUUID())).kind, 'error');
  const next = await ok('run-' + token);
  assert.equal((await send('run-' + token)).kind, 'error');
  assert.equal((await send('next-' + frame, images)).kind, 'error');
  assert.equal((await ok('next-' + next.frame, images)).done, true);
  assert.deepEqual(state.observations[1].executed, ['点击「更多」']);
  assert.deepEqual(state.events, [click]);
});

test('pause, expiry and a changed target each prevent dispatch', async () => {
  for (const event of ['pause', 'expiry', 'changed']) {
    const { ok, send, state } = rig();
    const { frame } = await ok('open');
    const { token } = await ok('plan-' + frame + ' 操作', images);
    if (event === 'pause') await ok('pause');
    if (event === 'expiry') state.now = 30000;
    if (event === 'changed') state.changed = true;
    assert.equal((await send('run-' + token)).kind, 'error');
    assert.deepEqual(state.events, []);
  }
});

test('late inference and a second concurrent plan cannot bring back a paused task', async () => {
  const entered = Promise.withResolvers(), pending = Promise.withResolvers();
  const { ok, send, state } = rig((task, signal) => { entered.resolve(signal); return pending.promise; });
  const { frame } = await ok('open');
  const result = send('plan-' + frame + ' 操作', images);
  const signal = await entered.promise;
  assert.equal((await send('plan-' + frame + ' 重复', images)).kind, 'error');
  await ok('pause');
  assert.ok(signal.aborted);
  const replacement = await ok('local-' + frame + ' 点击 更多');
  pending.resolve(click);
  assert.equal((await result).kind, 'error');
  assert.deepEqual(state.events, []);
  assert.equal(state.observations.length, 1);
  await ok('run-' + replacement.token);
  assert.deepEqual(state.events, [click]);
});

test('pause keeps the driver locked until a pending verification settles', async () => {
  const { ok, send, driver, state } = rig();
  const { frame } = await ok('open');
  const entered = Promise.withResolvers(), pending = Promise.withResolvers();
  driver.verify = () => { entered.resolve(); return pending.promise; };
  const result = send('plan-' + frame + ' 操作', images);
  await entered.promise;
  await ok('pause');
  assert.equal((await send('view')).kind, 'error');
  pending.resolve();
  assert.equal((await result).kind, 'error');
  assert.ok((await ok('view')).frame);
  assert.equal(state.observations.length, 0);
});

test('an unchanged frame halts planning instead of repeating a click', async () => {
  const { ok, send, state } = rig();
  state.static = true;
  const { frame } = await ok('open');
  const { token } = await ok('plan-' + frame + ' 操作', images);
  const result = await ok('run-' + token);
  assert.equal(result.more, false);
  assert.equal((await send('next-' + result.frame, images)).kind, 'error');
  assert.deepEqual(state.events, [click]);
});

test('the seventh model response cannot authorize a seventh action', async () => {
  const { ok, state } = rig();
  let { frame } = await ok('open');
  for (let i = 0; i < 6; i++) {
    const { token } = await ok(i ? 'next-' + frame : 'plan-' + frame + ' 操作', images);
    frame = (await ok('run-' + token)).frame;
  }
  const reply = await ok('next-' + frame, images);
  assert.equal(reply.done, true);
  assert.equal(reply.token, undefined);
  assert.equal(state.events.length, 6);
  assert.equal(state.observations.at(-1).movesLeft, 0);
});
