import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { describeControls, optionDecision, verifyOption } from '../plugins/dsh-skydivekit/accessibility.js';
import { chooseControl, parse } from '../plugins/dsh-skydivekit/grounding.js';
import { createWebLab } from '../plugins/dsh-skydivekit/web.js';
import { viewport } from '../plugins/dsh-skydivekit/sandbox.js';

const first = { ref: 'c1', backend: 12, group: 7, name: '提醒', context: '周一', on: false,
  kind: 'toggle', x: 100, y: 100, width: 30, height: 30 };
const other = { ...first, ref: 'c2', backend: 18, group: 13, context: '周三', y: 300 };
const view = { controls: [first, other] };
const goal = { on: true, target: '周一', label: '勾选「周一」' };
const changed = { ...first, on: true };
const signal = new AbortController().signal;
const image = { type: 'image', attachment: viewport };

test('only public control fields reach the planner and the client', () => {
  const data = describeControls([{ ...first, html: 'private', href: '/not-for-planner', value: 'private' }]);
  assert.deepEqual(data, [{ ref: 'c1', role: 'checkbox', name: '提醒', context: '周一', checked: false, x: 100, y: 100 }]);
});

test('duplicate names stop, unique context disambiguates, matching state does not click', () => {
  assert.throws(() => optionDecision({ ...goal, target: '提醒' }, view, null, true));
  assert.throws(() => optionDecision({ ...goal, target: '缺失' }, view, null, false));
  assert.equal(optionDecision(goal, view).choices[0].ref, 'c1');
  assert.equal(optionDecision({ ...goal, on: false }, view).unchanged, true);
});

test('an expansion must reveal a new checkbox in the same group and stay there', () => {
  const disclosure = { ...first, kind: 'expand' };
  const opened = { ...disclosure, on: true };
  const start = { controls: [disclosure, other] };
  const child = { ...first, backend: 25, ref: 'c3' };
  const after = { controls: [opened, other, child] };
  verifyOption(disclosure, start, after, goal);
  assert.deepEqual(optionDecision(goal, after, disclosure, true).choices.map(c => c.ref), ['c3']);
  assert.throws(() => verifyOption(disclosure, start, { controls: [opened, other] }, goal));
  assert.throws(() => verifyOption(disclosure, start, { controls: [opened, other, { ...child, group: 13 }] }, goal));
});

test('reject missing, replaced, unmodified or jointly changed checkboxes', () => {
  verifyOption(first, view, { controls: [changed, other] }, goal);
  for (const controls of [[other], [first, other], [{ ...changed, backend: 48 }, other],
    [{ ...changed, group: 22 }, other], [changed, { ...other, on: true }]]) {
    assert.throws(() => verifyOption(first, view, { controls }, goal));
  }
});

test('model cannot supply selectors, coordinates, script, multiple refs or malformed handles', () => {
  for (const action of [{ ref: 'c1', x: 2 }, { ref: 'c1', selector: 'input' },
    { ref: ['c1'] }, { ref: 'c1,c2' }, { ref: 'c1', script: 'click' }, { ref: 'c0' }]) {
    assert.throws(() => parse(JSON.stringify({ kind: 'control', ...action }), 'control', viewport));
  }
});

test('independent visual check never receives candidate refs or geometry', async () => {
  const requests = [];
  const results = [{ kind: 'control', ref: 'c1' }, { kind: 'point', x: 104, y: 96 }];
  const llm = { async *stream(options) {
    requests.push(JSON.parse(options.messages[0].content[0].text));
    yield { type: 'text-delta', text: JSON.stringify(results.shift()) };
    yield { type: 'finish', reason: { kind: 'stop' } };
  } };
  const answer = await chooseControl(llm, image, { goal, controls: describeControls(view.controls), literal: false }, signal);
  assert.equal(answer.ref, 'c1');
  assert.equal(requests[0].task.controls.length, 2);
  assert.doesNotMatch(JSON.stringify(requests[1]), /c1|c2|100|300|controls/);
});

function setup(proposal) {
  let current = view;
  const clicks = [];
  const id = randomUUID();
  const app = {
    snapshot: () => ({ png: current.controls[0].on ? 'after' : 'before', view: current }),
    local: ({ kind, x, y, ref }) => ({ kind, x, y, ref }),
    hit: () => true,
    perform(choice, action) {
      clicks.push(action);
      current = { controls: [changed, other] };
    },
    close() {},
  };
  const lab = createWebLab({ options: async () => app, choose: async () => proposal });
  const send = cmd => lab.execute(null, { rawInput: '浏览器 ' + id + ' ' + cmd, signal,
    attachments: cmd === 'plan-0' ? [image] : [] });
  return { send, clicks, replace: () => { current = { controls: [{ ...first, backend: 99 }, other] }; } };
}

test('deny a different row, unknown ref and independent visual disagreement', async () => {
  for (const proposal of [{ ref: 'c2' }, { ref: 'c7' }, { ref: 'c1', point: { x: 100, y: 300 } }]) {
    const { send, clicks } = setup(proposal);
    await send('live table-on ' + (proposal.point ? '工作日第一天' : '周一'));
    assert.equal((await send('plan-0')).kind, 'error');
    assert.equal(clicks.length, 0);
  }
});

test('a replaced DOM node invalidates the approval even when screenshot and labels are unchanged', async () => {
  const { send, replace, clicks } = setup({ ref: 'c1' });
  await send('live table-on 周一');
  const ticket = JSON.parse((await send('plan-0')).text);
  replace();
  assert.equal((await send('go-' + ticket.token)).kind, 'error');
  assert.equal(clicks.length, 0);
});

test('dispatch uses the browser center once even if the visual check was offset', async () => {
  const { send, clicks } = setup({ ref: 'c1', point: { x: 107, y: 102 } });
  await send('live custom-on 工作日第一天');
  const ticket = JSON.parse((await send('plan-0')).text);
  const result = JSON.parse((await send('go-' + ticket.token)).text);
  assert.ok(result.done && result.controls[0].checked);
  assert.equal((await send('go-' + ticket.token)).kind, 'error');
  assert.deepEqual(clicks, [{ ref: 'c1', kind: 'toggle', x: 100, y: 100 }]);
});
