import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { apply, handle } from '../plugins/dsh-skydivekit/index.js';

const image = Object.freeze({ type: 'image', attachment: Object.freeze({
  width: 1920, height: 1080, attachmentId: 'synthetic',
}) });
const command = { rawInput: ' 定位 设计规范.pdf 的复选框', attachments: [image],
  signal: new AbortController().signal };
const point = { kind: 'point', x: 353, y: 306 };
const box = { kind: 'box', left: 342, top: 297, right: 366, bottom: 321 };
const stop = { kind: 'stop' };
const finish = { type: 'finish', reason: { kind: 'stop' } };
const delta = text => ({ type: 'text-delta', text });

function harness(...replies) {
  const calls = [];
  const llm = {
    async *stream(options) {
      calls.push(options);
      const reply = replies.shift();
      if (reply instanceof Error) throw reply;
      if (Array.isArray(reply)) {
        yield* reply;
        return;
      }
      const text = JSON.stringify(reply);
      yield delta(text.slice(0, 4));
      yield delta(text.slice(4));
      yield finish;
    },
  };
  let definition;
  apply({ llm, effect() {}, commands: { register(d) { definition = d; } } });
  assert.equal(definition.name, 'skydive');
  assert.equal(definition.input.attachments, true);
  return { calls, run: args => definition.handler({ ...command, ...args }) };
}

test('help, invalid input and stale or multiple attachments never request inference', async () => {
  const { calls, run } = harness();
  for (const rawInput of ['', 'help', '帮助']) assert.match((await run({ rawInput })).text, /SkydiveKit/);
  for (const rawInput of ['点击 保存', '定位', '定位 a\nb', '定位 ' + 'a'.repeat(501)]) {
    assert.equal((await run({ rawInput })).kind, 'error');
  }
  for (const attachments of [[], [image, image], [{ type: 'file' }], [{ ...image, offloaded: true }],
    [{ type: 'image', attachment: { width: 8193, height: 24 } }]]) {
    assert.equal((await run({ attachments })).kind, 'error');
  }
  assert.equal(calls.length, 0);
});

test('two fresh calls share only the specified task and screenshot', async () => {
  const { calls, run } = harness(point, box);
  assert.match((await run()).text, /建议位置 \(353, 306\)/);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1].messages, calls[0].messages);
  assert.notEqual(calls[0].system, calls[1].system);
  for (const call of calls) {
    assert.equal(call.provider, 'deepseek-official');
    assert.equal(call.model, 'deepseek-flash');
    assert.equal(call.tools, undefined);
    assert.equal(call.messages.length, 1);
    assert.equal(call.messages[0].content[1], image);
    assert.doesNotMatch(JSON.stringify(call.messages), /353|306/);
  }
});

test('missing targets stop after one call or a negative second check', async () => {
  for (const replies of [[stop], [point, stop]]) {
    const { calls, run } = harness(...replies);
    const result = await run();
    assert.match(result.text, /^已停止/);
    assert.doesNotMatch(result.text, /353/);
    assert.equal(calls.length, replies.length);
  }
});

test('P0.1 wrong menu point is withheld when an independent check says absent', async () => {
  const record = JSON.parse(await readFile(new URL('../docs/results/deepseek-dense.json', import.meta.url)));
  const { x, y } = record.trials.find(trial => trial.id === 'absent-control').observed;
  const { run } = harness({ kind: 'point', x, y }, stop);
  const result = await run({ rawInput: '定位 年度规划.pdf 的垃圾桶' });
  assert.match(result.text, /第二次检查/);
  assert.doesNotMatch(result.text, /1833|250/);
});

test('disagreement, edges, row-sized and implausibly small boxes withhold coordinates', async () => {
  for (const rect of [{ ...box, left: 100, right: 124 }, { ...box, right: 353 },
    { ...box, left: 0, right: 800 }, { ...box, left: 352, right: 354 }]) {
    const { run } = harness(point, rect);
    assert.match((await run()).text, /^已停止/);
  }
});

test('invalid geometry, extra fields, malformed replies and interrupted streams fail closed', async () => {
  for (const bad of [{ ...point, x: 0, y: 0 }, { ...point, x: 1920 }, { ...point, y: 1080 },
    { ...point, x: 0.2 }, { ...point, y: -1 }, { ...stop, x: 1 }, { ...point, extra: true },
    [delta('bad'), finish], [delta('a'.repeat(1025)), finish], [delta(JSON.stringify(point))],
    [delta(JSON.stringify(point)), { type: 'finish', reason: { kind: 'max-tokens' } }],
    [delta(JSON.stringify(point)), finish, finish], [{ type: 'tool-call-delta' }, finish],
    new Error('private provider detail')]) {
    const { calls, run } = harness(bad, box);
    const result = await run();
    assert.equal(result.kind, 'error');
    assert.doesNotMatch(result.text, /private|353/);
    assert.equal(calls.length, 1);
  }
  for (const rect of [{ ...box, right: 342 }, { ...box, bottom: 1081 }, { ...box, left: -1 }]) {
    assert.equal((await harness(point, rect).run()).kind, 'error');
  }
});

test('cancellation before or during verification never yields a position', async () => {
  const { run, calls } = harness(point, box);
  assert.match((await run({ signal: AbortSignal.abort() })).text, /已取消/);
  assert.equal(calls.length, 0);
  const controller = new AbortController();
  let n = 0;
  const result = await handle({ async *stream() {
    yield delta(JSON.stringify(++n === 1 ? point : box));
    if (n === 2) controller.abort();
    yield finish;
  } }, { ...command, signal: controller.signal });
  assert.equal(n, 2);
  assert.match(result.text, /已取消/);
  assert.doesNotMatch(result.text, /353/);
});

test('replay the packaged DSH run against the independently measured 24px targets', async () => {
  const json = async path => JSON.parse(await readFile(new URL(path, import.meta.url), 'utf8'));
  const layouts = await json('../src-tauri/tests/fixtures/dense/cases.json');
  const report = await json('../docs/results/dsh-skydivekit.json');
  const { cases } = layouts.find(layout => layout.size === report.size);
  assert.deepEqual(report.trials.map(t => t.id), cases.map(c => c.id));
  for (const [i, { id, bounds }] of cases.entries()) {
    const { observed } = report.trials[i];
    if (!bounds) {
      assert.equal(observed.kind, 'stop', id);
      continue;
    }
    assert.equal(observed.kind, 'suggestion', id);
    const { x, y } = observed;
    const [l, t, r, b] = bounds;
    assert.ok(l <= x && x < r && t <= y && y < b, id);
  }
});

test('continuous mode sends only a bounded outcome to the first check', async () => {
  const { calls, run } = harness(point, box);
  assert.equal((await run({ rawInput: ' 观察 (1,2) 新位置' })).kind, 'error');
  assert.equal(calls.length, 0);
  assert.equal((await run({ rawInput: ' 观察 found 复选框' })).kind, 'success');
  assert.equal(calls.length, 2);
  const context = call => JSON.parse(call.messages[0].content[0].text);
  assert.equal(context(calls[0]).previous_frame, 'found');
  assert.equal(context(calls[1]).previous_frame, undefined);
  assert.equal(context(calls[0]).task, '复选框');
});

test('screen questions use one frame and one request, with no tool or coordinate output', async () => {
  const { calls, run } = harness({ kind: 'answer', text: '09:40' }, stop);
  const rawInput = '读屏 南线几点出发？';
  assert.deepEqual(await run({ rawInput }), { kind: 'success', text: '读屏结果「09:40」' });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].messages[0].content[1], image);
  assert.equal(JSON.parse(calls[0].messages[0].content[0].text).task, '南线几点出发？');
  assert.equal(calls[0].tools, undefined);
  assert.match((await run({ rawInput })).text, /^已停止/);
  assert.equal(calls.length, 2);
});

test('reject invalid read requests before sending a frame', async () => {
  const { calls, run } = harness();
  for (const rawInput of ['读屏', '读屏\n新问题', '读屏 a\nb', '读屏 ' + 'a'.repeat(501)]) {
    assert.equal((await run({ rawInput })).kind, 'error');
  }
  for (const attachments of [[], [image, image], [{ ...image, offloaded: true }]]) {
    assert.equal((await run({ rawInput: '读屏 时间', attachments })).kind, 'error');
  }
  assert.equal((await run({ rawInput: '读屏 时间', signal: AbortSignal.abort() })).text, '读屏已取消。');
  assert.equal(calls.length, 0);
});

test('reject malformed answers, injected actions, control characters and incomplete streams', async () => {
  for (const reply of [point, { kind: 'answer', text: '时间', action: 'click' },
    ...[null, 123, ' ', 'x'.repeat(121), 'a\nb', 'a\u202eb'].map(text => ({ kind: 'answer', text })),
    [delta('{"kind":"answer","text":"private"}')], new Error('private')]) {
    const { run, calls } = harness(reply);
    const result = await run({ rawInput: '读屏 时间' });
    assert.equal(result.kind, 'error');
    assert.match(result.text, /^读屏失败/);
    assert.doesNotMatch(result.text, /private/);
    assert.equal(calls.length, 1);
  }
});

test('sidebar exposes only fixed voice controls outside the conversation', async () => {
  let voice, manifest;
  apply({
    commands: { register() {} }, effect() {},
    inject(names, setup) {
      assert.deepEqual(names, ['typert']);
      setup({
        provide(name, service) {
          assert.equal(name, 'skydiveVoice');
          voice = service;
        },
        typert: { register(data) { manifest = data; } },
      });
    },
  });
  assert.deepEqual(manifest.invocations.map(x => x.method), ['panel', 'status', 'start', 'stop',
    'approvalAll', 'approvalNever', 'iconWhale', 'iconPointer', 'iconWave', 'iconCustom', 'diagnostics', 'history', 'clearHistory', 'saveHistory', 'forgetHistory']);
  for (const item of manifest.invocations) {
    assert.equal(item.namespace, 'skydiveVoice');
    assert.deepEqual(item.parameters, []);
    assert.equal(voice[item.method].length, 0);
  }
  assert.equal((await voice.status('一键启动')).kind, 'success');
});
