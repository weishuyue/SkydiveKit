import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createWebLab } from '../plugins/dsh-skydivekit/web.js';
import { decide, localGoal, transition } from '../plugins/dsh-skydivekit/goals.js';
import { parse, planLibrary, interpretLibrary } from '../plugins/dsh-skydivekit/grounding.js';
import { viewport } from '../plugins/dsh-skydivekit/library.js';

const input = { kind: 'type', x: 300, y: 200 };
const click = { kind: 'click', x: 610, y: 200 };
const scroll = { kind: 'scroll' };
const image = { type: 'image', attachment: viewport };
const signal = new AbortController().signal;
const normal = [
  { page: 'home', query: '', shortcut: '星空' }, { page: 'home', query: '潮汐' },
  { page: 'results', query: '潮汐', results: ['atlas', 'manual'] },
  { page: 'detail', book: 'atlas', below: true }, { page: 'detail', book: 'atlas', canSave: true },
  { page: 'shelf', book: 'atlas' },
];
const goal = localGoal('收藏《潮汐图谱》');
function rig(plan, views = normal) {
  const id = randomUUID();
  const events = [];
  let now = 0, version = 0, closed = 0;
  const page = {
    snapshot: async () => ({ png: 'frame-' + version, view: views[version] }),
    local: async c => ({ type: input, click, scroll })[c.kind],
    hit: () => true,
    async perform(i, action) { events.push([i, action]); version++; },
    close() { closed++; },
  };
  const lab = createWebLab({ open: async () => page, now: () => now, plan, interpret: async () => goal });
  const send = (command, attachments = [], owner = id) => lab.execute(null,
    { rawInput: '浏览器 ' + owner + ' ' + command +
      (['local', 'live'].includes(command) ? ' normal 收藏《潮汐图谱》' : ''), attachments, signal });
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
  page.perform = c => events.push(c.id);
  await success('local');
  const ticket = await success('plan-0');
  assert.equal((await send('go-' + ticket.token)).kind, 'error');
  assert.equal((await send('plan-1')).kind, 'error');
  assert.deepEqual(events, ['query']);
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
  const options = i => ({ goal, ...decide(goal, normal[i]) });
  for (const [step, action] of [input, click, click, scroll, click].entries()) {
    replies.push(action);
    if (action !== scroll) replies.push({ kind: 'box', left: action.x - 30, top: 180, right: action.x + 30, bottom: 220 });
    assert.deepEqual(await planLibrary(llm, image, options(step), signal), action);
    if (action !== scroll) assert.doesNotMatch(calls.at(-1).messages[0].content[0].text, /300|610/);
  }
  assert.equal(calls.length, 9);
  replies.push(scroll, click, { kind: 'box', left: 10, top: 180, right: 60, bottom: 220 });
  assert.equal(await planLibrary(llm, image, options(0), signal), null);
  assert.equal(await planLibrary(llm, image, options(1), signal), null);
});

test('search, book details and saving have distinct terminal states', () => {
  const stars = localGoal('搜索星空');
  const detail = localGoal('打开《潮汐图谱》');
  assert.deepEqual(decide(stars, normal[0]).choices.map(c => c.id), ['hot', 'query']);
  assert.deepEqual(decide(goal, normal[0]).choices.map(c => c.id), ['query']);
  assert.equal(decide(stars, { ...normal[2], query: '星空', results: ['stars', 'photo'] }).done, true);
  assert.equal(decide(detail, normal[3]).done, true);
  assert.equal(decide(goal, normal[3]).choices[0].kind, 'scroll');
  assert.equal(decide(goal, normal[4]).choices[0].id, 'save');
  assert.equal(decide(goal, normal[5]).done, true);
  assert.throws(() => decide(detail, normal[5]));
  assert.throws(() => decide(goal, { ...normal[5], book: 'manual' }));
  assert.throws(() => decide(goal, { ...normal[2], results: ['manual'] }));
  assert.throws(() => decide(goal, { ...normal[3], book: 'stars', canReturn: true }));
  assert.equal(transition({ id: 'save' }, normal[4], normal[3], goal), false);
});

test('invalid, negative or unrelated goals do not open the browser', async () => {
  let calls = 0;
  const lab = createWebLab({ open: async () => { calls++; }, interpret: () => { calls++; } });
  for (const cmd of ['live normal 不要收藏《潮汐图谱》', 'live normal 删除全部书籍',
    'local normal 搜索外部网站', 'local normal 打开未知书籍', 'live normal ' + '书'.repeat(101)]) {
    const result = await lab.execute(null, { rawInput: '浏览器 ' + randomUUID() + ' ' + cmd, attachments: [], signal });
    assert.equal(result.kind, 'error');
  }
  assert.equal(calls, 0);
});

test('natural language yields only a catalog goal, never injected text or unrequested saving', async () => {
  const interpret = (request, answer) => interpretLibrary({ async *stream(options) {
    assert.equal(options.messages[0].content.length, 1);
    assert.equal(JSON.parse(options.messages[0].content[0].text).request, request);
    yield { type: 'text-delta', text: JSON.stringify(answer) };
    yield { type: 'finish', reason: { kind: 'stop' } };
  } }, request, signal);
  const save = { intent: 'save', target: '潮汐观测手册' };
  assert.equal((await interpret('收藏那本讲野外记录的书', save)).book.id, 'manual');
  assert.equal(await interpret('查看潮汐观测手册', save), null);
  assert.equal(await interpret('收藏《潮汐图谱》', save), null);
  assert.equal(await interpret('收藏《潮汐预报》', save), null);
  assert.equal(await interpret('收藏星空摄影入门', save), null);
  assert.equal(await interpret('收藏潮汐观测手册', { ...save, intent: 'detail' }), null);
  assert.equal(await interpret('打开某书', { kind: 'stop' }), null);
  assert.equal(await interpret('搜索地理', { intent: 'search', target: '地理' }), null);
  await assert.rejects(interpret('收藏一本书', { ...save, url: '/shelf/manual' }));
});

const wrong = { page: 'detail', book: 'manual', canReturn: true, canSave: true };
test('wrong detail permits only a freshly approved return, never saving the wrong book', async () => {
  const { success, events, closed } = rig(null, [...normal.slice(0, 3), wrong, ...normal.slice(2)]);
  await success('local');
  for (let i = 0; i < 7; i++) {
    const ticket = await success('plan-' + i);
    assert.equal(events.length, i);
    if (i === 3) assert.equal(ticket.label, '点击「返回结果」');
    const frame = await success('go-' + ticket.token);
    if (i === 2) assert.match(frame.correction, /潮汐观测手册/);
    assert.equal(frame.done, i === 6);
  }
  assert.deepEqual(events.map(([choice]) => choice.id), ['query', 'search', 'atlas', 'back', 'atlas', undefined, 'save']);
  assert.equal(closed(), 1);
});

test('repeated diversion terminates rather than looping or writing', async () => {
  const { success, send, events, closed } = rig(null, [...normal.slice(0, 3), wrong, normal[2], wrong]);
  await success('local');
  for (let i = 0; i < 5; i++) {
    const ticket = await success('plan-' + i);
    const frame = await send('go-' + ticket.token);
    assert.equal(frame.kind, i === 4 ? 'error' : 'success');
  }
  assert.equal((await send('plan-5')).kind, 'error');
  assert.equal(events.some(([choice]) => choice.id === 'save'), false);
  assert.equal(closed(), 1);
});

test('same pixels with different semantic state invalidate approval', async () => {
  const { success, page, send, events } = rig();
  await success('local');
  const ticket = await success('plan-0');
  page.snapshot = async () => ({ png: 'frame-0', view: normal[1] });
  assert.equal((await send('go-' + ticket.token)).kind, 'error');
  assert.equal(events.length, 0);
});

test('the tour never opens a browser for a save, a live model or an unsupported goal', async () => {
  let opened = 0;
  const lab = createWebLab({ open: async () => { opened++; throw Error('unexpected browser'); } });
  for (const task of ['local tour 收藏《星空漫游》', 'live tour 搜索星空', 'local tour 查看网页',
    'local tour 搜索星空并收藏', 'local tour 打开网址']) {
    const reply = await lab.execute(null, { rawInput: '浏览器 ' + randomUUID() + ' ' + task,
      attachments: [], signal });
    assert.equal(reply.kind, 'error');
  }
  assert.equal(opened, 0);
});

test('tour reports the verified browser order rather than catalog order', async () => {
  const { success } = rig(null, normal);
  await success('local tour 搜索潮汐');
  const first = await success('plan-0');
  await success('go-' + first.token);
  const second = await success('plan-1');
  const result = await success('go-' + second.token);
  assert.equal(result.done, true);
  assert.deepEqual(result.tour.titles, ['潮汐图谱', '潮汐观测手册']);
});
