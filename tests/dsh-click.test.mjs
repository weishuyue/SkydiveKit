import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { handle } from '../plugins/dsh-skydivekit/index.js';

let client;
const window = { __ModuleLoader__: { load: ({ factory }) => { client = factory(() => ({})); } } };
runInNewContext(await readFile(new URL('../plugins/dsh-skydivekit/client.js', import.meta.url), 'utf8'), { window });
const { createReview, readLabPoint, verified } = client;
const hit = { x: 680, y: 154 };
const initial = { consistent: true, clicks: 0, archived: [], order: [0, 1], pixels: 'A' };

function setup() {
  let time = 0;
  let view = initial;
  const log = [];
  const calls = [];
  const app = {
    read: () => view,
    click: (point, before) => {
      if (view.pixels !== before.pixels) return false;
      calls.push(point);
      view = { ...view, archived: [0], pixels: 'B', clicks: view.clicks + 1 };
      return true;
    },
  };
  const controller = createReview(app, v => log.push(v), () => time);
  return { controller, calls, log, advance: () => { time += 30000; },
    mutate: () => { view = { ...view, pixels: 'C' }; } };
}

test('no dispatch before approval, one-shot consumption even for double approval', async () => {
  const { controller, calls, log } = setup();
  await controller.propose(0, () => hit);
  assert.equal(calls.length, 0);
  controller.approve(0);
  controller.approve(0);
  assert.equal(calls.length, 1);
  assert.match(log.at(-1).text, /已验证/);
  await controller.propose(0, () => { throw Error('unreachable'); });
  assert.match(log.at(-1).text, /已经归档/);
});

test('missing or incorrect row, malformed point and exclusive edges all block dispatch', async () => {
  for (const point of [null, { x: 680, y: 278 }, { x: 752, y: 154 }, { x: 608, y: 186 },
    { x: '620', y: 130 }, { x: 621.5, y: 150 }, { x: NaN, y: 125 }]) {
    const { controller, calls, log } = setup();
    await controller.propose(0, () => point);
    controller.approve(0);
    assert.equal(calls.length, 0);
    assert.equal(log.at(-1).error, true);
  }
});

test('expiration, target edits, cancellation, disposal and pixel changes invalidate tickets', async () => {
  for (const action of ['expire', 'target', 'cancel', 'dispose', 'pixels']) {
    const { controller, calls, advance, mutate } = setup();
    await controller.propose(0, () => hit);
    if (action === 'expire') advance();
    if (action === 'cancel') controller.cancel();
    if (action === 'dispose') controller.dispose();
    if (action === 'pixels') mutate();
    controller.approve(action === 'target' ? 1 : 0);
    controller.approve(0);
    assert.equal(calls.length, 0, action);
  }
});

test('late response after cancellation never replaces the current proposal', async () => {
  const { controller, log } = setup();
  let respond;
  const slow = controller.propose(0, () => new Promise(resolve => { respond = resolve; }));
  controller.cancel();
  await controller.propose(1, () => ({ x: 680, y: 278 }));
  respond(hit);
  await slow;
  assert.equal(log.at(-1).point.y, 278);
});

test('postconditions reject no-op, duplicate, wrong-row, unrelated and extra state changes', () => {
  const good = { ...initial, clicks: 1, pixels: 'B', archived: [0] };
  assert.equal(verified(initial, good, 0), true);
  for (const bad of [initial, { ...good, consistent: false }, { ...good, clicks: 2 }, { ...good, pixels: 'A' },
    { ...good, archived: [1] }, { ...good, order: [1, 0] }, { ...good, archived: [0, 1] }]) {
    assert.equal(verified(initial, bad, 0), false);
  }
});

test('only the lab response format is accepted, never a free-form click instruction', () => {
  const reply = value => ({ kind: 'success', text: JSON.stringify(value) });
  const data = { width: 800, height: 360, point: hit };
  assert.equal(readLabPoint(reply(data)).x, 680);
  for (const bad of [{...data, width: 801}, {...data, action: 'click'}, {...data, point: { ...hit, key: 'x' }}]) {
    assert.throws(() => readLabPoint(reply(bad)));
  }
  assert.throws(() => readLabPoint({ kind: 'success', text: '点击 (680, 154)' }));
});

test('DSH command uses two independent calls and blocks invalid lab tasks and dimensions', async () => {
  const options = [];
  const llm = { async *stream(call) {
    options.push(call);
    const block = options.length === 1 ? { kind: 'point', ...hit } :
      { kind: 'box', left: 608, top: 122, right: 752, bottom: 186 };
    yield { type: 'text-delta', text: JSON.stringify(block) };
    yield { type: 'finish', reason: { kind: 'stop' } };
  } };
  const send = (rawInput, width = 800) => handle(llm, {
    rawInput, attachments: [{ type: 'image', attachment: { width, height: 360 } }],
    signal: new AbortController().signal,
  });
  assert.equal((await send('演练 产品周报', 801)).kind, 'error');
  assert.equal((await send('演练 任意操作')).kind, 'error');
  assert.equal(options.length, 0);
  const answer = await send('演练 产品周报');
  assert.equal(readLabPoint(answer).x, 680);
  assert.equal(options.length, 2);
  assert.deepEqual(options[0].messages, options[1].messages);
  assert.doesNotMatch(JSON.stringify(options[1].messages), /680|154/);
});
