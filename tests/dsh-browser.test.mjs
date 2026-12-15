import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createWebLab } from '../plugins/dsh-skydivekit/web.js';
import { parse, planLibrary } from '../plugins/dsh-skydivekit/grounding.js';
import { viewport } from '../plugins/dsh-skydivekit/library.js';

const input = { kind: 'type', x: 300, y: 200 };
const click = { kind: 'click', x: 610, y: 200 };
const scroll = { kind: 'scroll' };
const image = { type: 'image', attachment: viewport };
const signal = new AbortController().signal;
function rig(plan) {
  const id = randomUUID();
  const events = [];
  let now = 0, version = 0, closed = 0;
  const page = {
    snapshot: async () => 'frame-' + version,
    local: async i => [input, click, click, scroll, click][i],
    hit: () => true,
    async perform(i, action) { events.push([i, action]); version++; },
    close() { closed++; },
  };
  const lab = createWebLab({ open: async () => page, now: () => now, plan });
  const send = (command, attachments = [], owner = id) => lab.execute(null,
    { rawInput: '浏览器 ' + owner + ' ' + command, attachments, signal });
  async function success(...args) {
    const reply = await send(...args);
    assert.equal(reply.kind, 'success', reply.text);
    return JSON.parse(reply.text);
  }
  return { page, send, success, events, closed: () => closed,
    change() { version++; }, tick(ms) { now += ms; } };
}

test('one approval per action, no duplicate or cross-run execution, close after step five', async () => {
  const { send, success, events, closed } = rig();
  assert.equal((await send('open https://example.com')).kind, 'error');
  await success('local');
  assert.equal((await send('live')).kind, 'error');
  assert.equal((await send('plan-2')).kind, 'error');
  for (let i = 0; i < 5; i++) {
    const ticket = await success('plan-' + i);
    assert.equal((await send('plan-' + i)).kind, 'error');
    const cmd = 'go-' + ticket.token;
    assert.equal((await send(cmd, [], randomUUID())).kind, 'error');
    assert.equal(events.length, i);
    const [done, duplicate] = await Promise.all([success(cmd), send(cmd)]);
    assert.equal(duplicate.kind, 'error');
    assert.equal(done.step, i + 1);
    assert.equal(done.done, i === 4);
    assert.equal(events.length, i + 1);
    assert.equal((await send(cmd)).kind, 'error');
  }
  assert.equal(closed(), 1);
});

for (const cause of ['timeout', 'overlap', 'stale', 'stop', 'deadline']) {
  test('approval rejected after ' + cause, async () => {
    const { tick, page, send, success, change, events, closed } = rig();
    await success('local');
    if (cause === 'deadline') tick(175000);
    const ticket = await success('plan-0');
    if (cause === 'deadline') {
      assert.equal(ticket.validMs, 5000);
      tick(5000);
    }
    if (cause === 'timeout') tick(30000);
    if (cause === 'overlap') page.hit = () => false;
    if (cause === 'stale') change();
    if (cause === 'stop') await success('stop');
    assert.equal((await send('go-' + ticket.token)).kind, 'error');
    assert.equal(closed(), 1);
    assert.deepEqual(events, []);
  });
}

test('a late provider answer cannot grant a new ticket after stop', async () => {
  let resolve;
  const { send, success, closed, events } = rig(() => new Promise(r => { resolve = r; }));
  await success('live');
  const pending = send('plan-0', [image]);
  await success('stop');
  resolve(input);
  assert.equal((await pending).kind, 'error');
  assert.equal(closed(), 1);
  assert.deepEqual(events, []);
});

test('an unexpectedly unchanged page stops after one dispatch', async () => {
  const { page, send, success, closed, events } = rig();
  page.perform = i => events.push(i);
  await success('local');
  const ticket = await success('plan-0');
  assert.equal((await send('go-' + ticket.token)).kind, 'error');
  assert.equal((await send('plan-1')).kind, 'error');
  assert.deepEqual(events, [0]);
  assert.equal(closed(), 1);
});

test('unexpected image rejected before calling DeepSeek', async () => {
  let calls = 0;
  const { send, success } = rig(() => { calls++; });
  for (const images of [[], [image, image], [{ ...image, offloaded: true }],
    [{ type: 'image', attachment: { width: 800, height: 360 } }]]) {
    await success('live');
    assert.equal((await send('plan-0', images)).kind, 'error');
  }
  assert.equal(calls, 0);
});

test('model cannot supply text, URL, script, scroll distance or out-of-bounds point', () => {
  for (const raw of [{ ...input, text: '潮汐' }, { ...click, url: '/' }, { kind: 'eval' },
    { ...scroll, delta: 20 }, { ...click, x: 800 }, { ...input, y: -1 }, { ...click, x: 0.2 }]) {
    assert.throws(() => parse(JSON.stringify(raw), 'library', viewport));
  }
});

test('four separate point checks and one scroll call, no point leaked to verifier', async () => {
  const calls = [];
  const replies = [];
  const llm = { async *stream(opt) {
    calls.push(opt);
    yield { type: 'text-delta', text: JSON.stringify(replies.shift()) };
    yield { type: 'finish', reason: { kind: 'stop' } };
  } };
  for (const [step, action] of [input, click, click, scroll, click].entries()) {
    replies.push(action);
    if (action !== scroll) replies.push({ kind: 'box', left: action.x - 30, top: 180, right: action.x + 30, bottom: 220 });
    assert.deepEqual(await planLibrary(llm, image, step, signal), action);
    if (action !== scroll) assert.doesNotMatch(calls.at(-1).messages[0].content[0].text, /300|610/);
  }
  assert.equal(calls.length, 9);
  replies.push(scroll, click, { kind: 'box', left: 10, top: 180, right: 60, bottom: 220 });
  assert.equal(await planLibrary(llm, image, 0, signal), null);
  assert.equal(await planLibrary(llm, image, 1, signal), null);
});
