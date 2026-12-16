import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { handle } from '../plugins/dsh-skydivekit/index.js';

let client;
const window = { __ModuleLoader__: { load: ({ factory }) => { client = factory(() => ({})); } } };
runInNewContext(await readFile(new URL('../plugins/dsh-skydivekit/client.js', import.meta.url), 'utf8'), { window });
const { createArchiveRun, readChoice } = client;
const goal = '把产品周报和设计评审两封邮件都归档';
const choice = target => ({ target, point: { x: 680, y: target ? 278 : 154 } });

function setup() {
  let time = 0;
  const calls = [], events = [], history = [];
  let view = { pixels: 'start', clicks: 0, order: [0, 1], archived: [], consistent: true };
  const app = {
    read: () => view,
    click(point, before) {
      if (view.pixels !== before.pixels) return false;
      const id = view.order[point.y > 200 ? 1 : 0];
      events.push(id);
      view = { ...view, clicks: view.clicks + 1, pixels: 'after-' + id, archived: [...view.archived, id] };
      return true;
    },
    swap() { view = { ...view, order: [...view.order].reverse(), pixels: 'swap' }; },
    reset() { view = { ...view, clicks: 0, archived: [], pixels: 'start' }; },
  };
  const run = createArchiveRun(app, s => history.push(s), () => time);
  const state = () => history.at(-1);
  const provider = (snapshot, pending) => {
    calls.push({ pixels: snapshot.pixels, pending: Array.from(pending) });
    return choice(pending.at(-1));
  };
  return { run, calls, events, state, app, provider, expire: () => { time += 30000; },
    disturb: () => { view = { ...view, pixels: 'changed' }; } };
}

test('one task uses a fresh screenshot per step and exactly one approval per action', async () => {
  const { run, state, events, provider, calls } = setup();
  await run.start(goal, provider);
  const first = state().ticket.token;
  assert.equal(state().ticket.target, 1);
  assert.deepEqual(events, []);
  await run.approve(first);
  await run.approve(first);
  assert.deepEqual(events, [1]);
  assert.deepEqual(calls, [{ pixels: 'start', pending: [0, 1] }, { pixels: 'after-1', pending: [0] }]);
  await run.approve(state().ticket.token);
  assert.deepEqual(events, [1, 0]);
  assert.equal(state().phase, 'done');
  await run.resume();
  await run.start(goal, provider);
  assert.equal(calls.length, 2);
});

test('unsupported or contradictory requests never start the model', async () => {
  const { run, state, provider, calls } = setup();
  for (const task of ['删除两封邮件', '不要归档两封邮件', '把产品周报归档，然后发邮件', '']) {
    await run.start(task, provider);
    assert.equal(state().phase, 'idle');
  }
  assert.equal(calls.length, 0);
});

test('explicit order is binding, a repeated target cannot consume a second click', async () => {
  const { run, state, events } = setup();
  let n = 0;
  await run.start('先归档产品周报，再归档设计评审', () => choice(n++ === 0 ? 1 : 0));
  assert.equal(state().phase, 'paused');
  await run.resume();
  await run.approve(state().ticket.token);
  assert.match(state().text, /重复操作/);
  assert.equal(state().phase, 'blocked');
  assert.deepEqual(events, [0]);
  await run.resume();
  assert.equal(n, 3);
});

test('pause, late response, stale ticket, expiration and reset never auto-click', async () => {
  const { run, state, events, expire } = setup();
  let done;
  const pending = run.start(goal, () => new Promise(resolve => { done = resolve; }));
  run.stop();
  done(choice(0));
  await pending;
  assert.equal(state().phase, 'paused');
  run.reset();
  await run.start(goal, () => choice(0));
  const first = state().ticket.token;
  run.stop();
  await run.resume();
  run.expire(first);
  await run.approve(first);
  assert.equal(state().phase, 'approval');
  expire();
  await run.approve(state().ticket.token);
  assert.equal(state().phase, 'paused');
  run.reset();
  assert.deepEqual(events, []);
});

test('provider error, no proposal and invalid point share a hard three-plan budget', async () => {
  const { run, state, events } = setup();
  let n = 0;
  await run.start(goal, () => {
    n++;
    if (n === 1) throw new Error('private');
    if (n === 2) return null;
    return { target: 0, point: choice(1).point };
  });
  assert.doesNotMatch(state().text, /private/);
  for (let i = 0; i < 5; ++i) await run.resume();
  assert.equal(n, 3);
  assert.equal(state().phase, 'blocked');
  assert.deepEqual(events, []);
});

test('failed click requires new planning and approval without discarding progress', async () => {
  const { run, state, events, app, provider, calls } = setup();
  await run.start(goal, provider);
  await run.approve(state().ticket.token);
  const click = app.click;
  app.click = () => true;
  await run.approve(state().ticket.token);
  assert.equal(state().phase, 'paused');
  assert.deepEqual(state().completed, [1]);
  assert.equal(calls.length, 2);
  app.click = click;
  await run.resume();
  assert.deepEqual(events, [1]);
  await run.approve(state().ticket.token);
  assert.deepEqual(events, [1, 0]);
  assert.equal(state().phase, 'done');
  assert.equal(calls.length, 3);
});

test('unexpected state mutation, hidden side effects and changed frames stop the loop', async () => {
  const { run, state, events, app, provider, disturb } = setup();
  await run.start(goal, provider);
  disturb();
  await run.approve(state().ticket.token);
  assert.deepEqual(events, []);
  await run.resume();
  const click = app.click;
  app.click = (point, before) => { click(point, before); disturb(); return false; };
  await run.approve(state().ticket.token);
  assert.equal(state().phase, 'blocked');
  await run.resume();
  assert.deepEqual(events, [1]);
});

test('dispose before model return ignores late steps', async () => {
  const { run, state, events } = setup();
  const pending = run.start(goal, () => choice(0));
  run.dispose();
  await pending;
  assert.equal(state().phase, 'planning');
  assert.deepEqual(events, []);
});

const pick = { kind: 'pick', target: '产品周报', x: 680, y: 154 };
const box = { kind: 'box', left: 608, top: 122, right: 752, bottom: 186 };
async function host(rawInput, replies) {
  const calls = [];
  const llm = { async *stream(options) {
    calls.push(options);
    yield { type: 'text-delta', text: JSON.stringify(replies.shift()) };
    yield { type: 'finish', reason: { kind: 'stop' } };
  } };
  const result = await handle(llm, {
    rawInput, attachments: [{ type: 'image', attachment: { width: 800, height: 360 } }],
    signal: new AbortController().signal,
  });
  return { calls, result };
}

test('DeepSeek chooses a pending title and the second call checks it without coordinates', async () => {
  const { calls, result } = await host('多步 产品周报 设计评审', [pick, box]);
  assert.equal(calls.length, 2);
  const task = i => JSON.parse(calls[i].messages[0].content[0].text).task;
  assert.match(task(0), /设计评审/);
  assert.match(task(1), /产品周报/);
  assert.doesNotMatch(task(1), /设计评审|680|154/);
  assert.equal(readChoice(result).target, 0);
  assert.equal(readChoice(result).point.x, 680);
});

test('invalid requests, disallowed titles, unexpected fields and verifier disagreement are rejected', async () => {
  assert.equal((await host('多步 非法', [])).calls.length, 0);
  const wrong = await host('多步 设计评审', [pick]);
  assert.equal(wrong.calls.length, 1);
  assert.equal(readChoice(wrong.result), null);
  for (const value of [{ ...pick, target: '邮件' }, { ...pick, x: 800 }, { ...pick, execute: true }]) {
    const { result } = await host('多步 产品周报', [value]);
    assert.equal(result.kind, 'error');
  }
  const mismatch = await host('多步 产品周报', [pick, { ...box, top: 246, bottom: 310 }]);
  assert.equal(readChoice(mismatch.result), null);
  assert.throws(() => readChoice({ kind: 'success', text: '{"choice":null,"width":800,"height":360,"extra":true}' }));
});
