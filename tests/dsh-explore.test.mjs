import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { available, publicActions, readSite, resolveStep, verifyMove } from '../plugins/dsh-skydivekit/explore.js';
import { parse } from '../plugins/dsh-skydivekit/grounding.js';
import { createWebLab } from '../plugins/dsh-skydivekit/web.js';
import { viewport } from '../plugins/dsh-skydivekit/sandbox.js';

const use = { kind: 'use', ref: 'a1' };
const answer = { kind: 'answer', ref: 't1', text: '北门' };
const frame = [{ type: 'image', attachment: viewport }];
const view = i => ({
  path: '/' + i, y: 0, max: 0, expanded: [], back: i ? '/' + (i - 1) : null,
  controls: [{ kind: 'link', id: 7, label: '下一页', path: '/' + (i + 1), x: 40, y: 120 }],
  lines: [{ ref: 't1', text: i ? '请在北门集合。' : '本月活动' }],
});

function rig(planner = () => use) {
  const id = randomUUID(), signal = new AbortController().signal;
  const state = { i: 0, changed: false, hit: true, closed: 0, calls: [] };
  const app = {
    snapshot: () => ({ view: view(state.i), png: 'screen' + state.i + state.changed }),
    hit: () => state.hit,
    perform: () => { state.i++; },
    close: () => { state.closed++; },
  };
  const lab = createWebLab({
    explore: async () => app,
    navigate: (llm, image, observation, cancel) => {
      state.calls.push(structuredClone(observation));
      return planner(observation, cancel);
    },
  });
  const send = (cmd, attachments = []) => lab.execute(null, { rawInput: '浏览器 ' + id + ' ' + cmd, attachments, signal });
  const ok = async (...args) => {
    const reply = await send(...args);
    assert.equal(reply.kind, 'success', reply.text);
    return JSON.parse(reply.text);
  };
  return { state, ok, send };
}

test('only a bounded offline site with a root and canonical paths can load', () => {
  const site = { '/': '<a href="/faq">问题</a>', '/faq': '时间' };
  assert.deepEqual(readSite(JSON.stringify(site)), site);
  for (const bad of [null, [], {}, { '/': 1 }, { '/': ' ' }, { '/': 'a'.repeat(100000) },
    Object.fromEntries(Array.from({ length: 25 }, (_, i) => ['/' + (i || ''), 'ok'])),
    ...['//elsewhere', '/other/../ok', '/a?b', '/a#b', 'https://example.org', '/%2e'].map(p => ({ ...site, [p]: 'x' }))]) {
    assert.throws(() => readSite(JSON.stringify(bad)));
  }
});

test('the model can only choose a reference, quote a line or stop', () => {
  const read = obj => parse(JSON.stringify(obj), 'explore', viewport);
  assert.equal(read({ kind: 'stop' }), null);
  assert.deepEqual(read(use), use);
  assert.deepEqual(read(answer), answer);
  for (const malformed of [{ ...use, url: '/secret' }, { ...use, ref: 'a0' }, { ...use, x: 1 },
    { ...answer, text: ' ' }, { ...answer, ref: 'a1' }, { ...answer, text: 'a\nb' }, { kind: 'click' }]) {
    assert.throws(() => read(malformed));
  }
  assert.throws(() => resolveStep(answer, view(0), []));
  assert.throws(() => resolveStep({ ...answer, ref: 't2' }, view(1), []));
  assert.throws(() => resolveStep(use, view(0), []));
});

test('same-label disclosures remain distinct, repeated routes and internal metadata are withheld', () => {
  const page = view(0);
  page.controls.push(...[9, 10].map(id => ({ id, kind: 'expand', label: '查看' })));
  const all = available(page, new Set(), 0);
  const remaining = available(page, new Set(all.slice(0, 2).map(c => c.key)), 1);
  assert.deepEqual(remaining.map(c => c.id), [10]);
  assert.deepEqual(publicActions(all)[0], { kind: 'link', ref: 'a1', label: '下一页', x: 40, y: 120 });
  assert.deepEqual(available(page, new Set(), 6), []);
});

test('a changed screenshot alone cannot prove the requested transition', () => {
  const from = view(0);
  for (const [choice, to] of [
    [from.controls[0], view(2)],
    [{ kind: 'expand', id: 8 }, { ...from, expanded: [9] }],
    [{ kind: 'scroll', target: 360 }, { ...from, y: 35 }],
    [{ kind: 'back', path: '/3' }, view(1)],
  ]) assert.throws(() => verifyMove(choice, from, to));
});

test('live session uses fresh actions and returns a current quote only once', async () => {
  const { state, send, ok } = rig(task => task.previousActions.length ? answer : use);
  await ok('live provided 在哪里集合？');
  assert.equal((await send('pick-0-a1')).kind, 'error');
  const { token } = await ok('plan-0', frame);
  assert.equal((await send('plan-0', frame)).kind, 'error');
  await ok('go-' + token);
  assert.equal((await send('go-' + token)).kind, 'error');
  assert.deepEqual(await ok('plan-1', frame), { step: 1, done: true, answer: '北门', evidence: '请在北门集合。' });
  assert.deepEqual(state.calls.map(t => t.previousActions), [[], ['下一页']]);
  assert.equal(state.closed, 1);
});

test('manual selection cannot invoke the model or reuse old frame references', async () => {
  const { state, send, ok } = rig();
  await ok('local provided 试试');
  assert.equal((await send('plan-0', frame)).kind, 'error');
  await ok('go-' + (await ok('pick-0-a1')).token);
  assert.equal((await send('pick-0-a1')).kind, 'error');
  await ok('stop');
  assert.equal(state.calls.length, 0);
});

test('a changed image or replaced target voids the ticket before dispatch', async () => {
  for (const mutation of [{ changed: true }, { hit: false }]) {
    const { state, send, ok } = rig();
    await ok('live guide 查活动');
    const { token } = await ok('plan-0', frame);
    Object.assign(state, mutation);
    assert.equal((await send('go-' + token)).kind, 'error');
    assert.equal(state.i, 0);
    assert.equal(state.closed, 1);
  }
});

test('stop while waiting for the model discards its delayed response', async () => {
  const waiting = Promise.withResolvers(), reply = Promise.withResolvers();
  const { state, send, ok } = rig((task, signal) => { waiting.resolve(signal); return reply.promise; });
  await ok('live guide 查活动');
  const pending = send('plan-0', frame);
  const signal = await waiting.promise;
  await ok('stop');
  assert.ok(signal.aborted);
  reply.resolve(use);
  assert.equal((await pending).kind, 'error');
  assert.equal(state.closed, 1);
  assert.equal(state.i, 0);
});

test('six actions leave a final opportunity to answer but never a seventh move', async () => {
  for (const last of [answer, use, null]) {
    const { state, send, ok } = rig(task => task.movesLeft ? use : last);
    await ok('live guide 查活动');
    for (let i = 0; i < 6; i++) {
      const ticket = await ok('plan-' + i, frame);
      await ok('go-' + ticket.token);
    }
    const result = await send('plan-6', frame);
    assert.equal(result.kind, last === use ? 'error' : 'success');
    assert.equal((await send('plan-6', frame)).kind, 'error');
    assert.equal(state.i, 6);
    assert.equal(state.calls.length, 7);
    assert.deepEqual(state.calls.at(-1).actions, []);
    assert.equal(state.closed, 1);
  }
});
