import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { formEntries, bindForm, formDecision, formSchema, verifyForm } from '../plugins/dsh-skydivekit/form.js';
import { mapForm, parse } from '../plugins/dsh-skydivekit/grounding.js';
import { createWebLab } from '../plugins/dsh-skydivekit/web.js';
import { viewport } from '../plugins/dsh-skydivekit/sandbox.js';

const box = { visible: true, covered: false, x: 100, y: 100 };
const name = { ref: 'f1', index: 0, label: '昵称', kind: 'text', current: '', valid: false, required: true, maxLength: 5, box };
const time = { ref: 'f2', index: 1, label: '时段', kind: 'select', current: 0, valid: true,
  options: [{ index: 0, label: '早上' }, { index: 1, label: '傍晚' }, { index: 2, label: '夜间', disabled: true }], box };
const button = { ref: 'f3', index: 2, label: '须知', kind: 'button', current: false, valid: true, box };
const fields = [name, time, button];
const entries = formEntries('须知=打开；昵称=松子；时段=傍晚');
const plan = bindForm(entries, fields);
const image = { type: 'image', attachment: viewport };
const signal = new AbortController().signal;

test('map exact names, keep user values, fill in document order and open preview last', () => {
  assert.deepEqual(plan.map(t => t.desired), ['松子', 1, true]);
  const alias = formEntries('可选时间=傍晚；代号=青禾');
  const result = bindForm(alias, fields, ['f2', 'f1']);
  assert.equal(result[0].desired, '青禾');
  assert.equal(result[0].key, '代号');
  assert.equal(result[1].desired, 1);
});

test('empty, duplicate, oversized and missing requests fail before filling', () => {
  for (const text of ['', 'A=', '=A', 'X=1;X=2', '输入一段话', 'a=1;b=2;c=3;d=4;e=5;f=6;g=7']) {
    assert.throws(() => formEntries(text));
  }
  for (const text of ['时段=早上', '昵称=123456', '昵称=松子；时段=夜间', '昵称=松子；须知=提交',
    '昵称=松子；提交=打开', '昵称=松子；时段=午后']) assert.throws(() => bindForm(formEntries(text), fields));
  assert.throws(() => bindForm(entries, [...fields, { ...name, ref: 'f4' }]));
});

test('reject conflicting, unknown, duplicate and incomplete field mappings', () => {
  for (const refs of [['f3', 'f2', 'f1'], ['f3', 'f1', 'f7'], ['f3', 'f1', 'f1'], ['f1']]) {
    assert.throws(() => bindForm(entries, fields, refs));
  }
  for (const extra of [{ values: ['inserted'] }, { action: 'submit' }, { refs: ['f1','f1'] },
    { refs: [] }, { refs: ['#input'] }, { refs: ['f0'] }]) {
    assert.throws(() => parse(JSON.stringify({ kind: 'mapping', refs: ['f1'], ...extra }), 'form', viewport));
  }
});

test('the mapping prompt omits requested values, current field values, and disabled labels', async () => {
  let calls = 0;
  const llm = { async *stream(options) {
    calls++;
    const [message, screenshot] = options.messages[0].content;
    assert.equal(screenshot, image);
    assert.doesNotMatch(message.text, /松子|旧值|夜间|current|maxLength/);
    yield { type: 'text-delta', text: '{"kind":"mapping","refs":["f3","f1","f2"]}' };
    yield { type: 'finish', reason: { kind: 'stop' } };
  } };
  const refs = await mapForm(llm, image, entries.map(e => e.key),
    formSchema([{ ...name, current: '旧值' }, time, button]), signal);
  assert.deepEqual(refs, ['f3', 'f1', 'f2']);
  assert.equal(calls, 1);
});

test('a scroll cannot change field values and must expose the intended control', () => {
  const before = { fields: [{ ...name, box: { ...box, visible: false } }, time, button] };
  const { choice } = formDecision(plan, before);
  assert.ok(choice.scroll);
  verifyForm(choice, before, { fields });
  assert.throws(() => verifyForm(choice, before, before));
  assert.throws(() => verifyForm(choice, before, { fields: [name, { ...time, current: 1 }, button] }));
  assert.throws(() => formDecision(plan, { fields: [{ ...name, box: { ...box, covered: true } }, time, button] }));
});

test('verify field readback, validation and unchanged neighbors', () => {
  const before = { fields };
  const done = { ...name, current: '松子', valid: true };
  const { choice } = formDecision(plan, before);
  verifyForm(choice, before, { fields: [done, time, button] });
  for (const next of [[name, time, button], [done, { ...time, current: 1 }, button],
    [{ ...done, valid: false }, time, button], [done, time], [done, { ...time, options: [] }, button]]) {
    assert.throws(() => verifyForm(choice, before, { fields: next }));
  }
  const after = [done, { ...time, current: 1 }, { ...button, current: true }];
  assert.throws(() => formDecision(plan, { fields: after, valid: false }));
  assert.equal(formDecision(plan, { fields: after, valid: true }).done, true);
});

test('one model request covers the run and each write needs a new approval', async () => {
  let calls = 0, writes = 0, closed = 0;
  let state = [name, time];
  const app = {
    snapshot: () => ({ view: { fields: state, valid: !!writes }, png: 'frame-' + writes }),
    hit: () => true,
    perform(c) {
      writes++;
      state = state.map(f => f.ref === c.ref ? { ...f, current: c.desired, valid: true } : f);
    },
    close() { closed++; },
  };
  const lab = createWebLab({ form: async () => app, mapper: async () => { calls++; return ['f2', 'f1']; } });
  const id = randomUUID();
  const send = (cmd, attachments = []) => lab.execute(null, {
    rawInput: '浏览器 ' + id + ' ' + cmd, attachments, signal,
  });
  await send('live sheet 时间=傍晚；代号=松子');
  for (const i of [0, 1]) {
    const reply = await send('plan-' + i, i ? [] : [image]);
    const ticket = JSON.parse(reply.text);
    assert.equal(writes, i);
    const cmd = 'go-' + ticket.token;
    const frame = JSON.parse((await send(cmd)).text);
    assert.equal(frame.done, i === 1);
    assert.equal((await send(cmd)).kind, 'error');
  }
  assert.deepEqual([writes, calls, closed], [2, 1, 1]);
});
