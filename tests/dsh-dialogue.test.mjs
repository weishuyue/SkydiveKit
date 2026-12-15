import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

let client;
const window = { __ModuleLoader__: { load: ({ factory }) => { client = factory(() => ({})); } } };
runInNewContext(await readFile(new URL('../plugins/dsh-skydivekit/client.js', import.meta.url), 'utf8'), { window, AbortController });
const { spokenIntent, speechGate, createDialogue } = client;
const flush = () => new Promise(resolve => setImmediate(resolve));

test('wake phrases admit only read or locate tasks and local stop commands', () => {
  for (const prefix of ['请问', '請問', '读屏', '讀屏', '帮我找', '幫我找', '定位']) {
    const intent = spokenIntent(prefix + '， 文件名？');
    assert.equal(intent.mode, ['帮我找', '幫我找', '定位'].includes(prefix) ? 'locate' : 'read');
    assert.equal(intent.task, '文件名');
  }
  for (const text of ['停止', '停止对话。', '結束對話', '结束共享！']) assert.equal(spokenIntent(text).mode, 'stop');
  for (const text of ['下载', '这不是请问', '请问', '请问，？', '定位。', '定位\n按钮',
    '帮我找\u202e文件', '请问' + '字'.repeat(500), null]) assert.equal(spokenIntent(text), null);
});

test('audio gate holds a short pre-roll, detects barge-in and rejects clicks and long speech', () => {
  const events = [];
  const push = speechGate(() => events.push('start'), audio => events.push(audio.byteLength), () => events.push('skip'));
  const input = (count, amplitude = 0) => {
    for (let i = 0; i < count; i++) push(new Float32Array(320).fill(amplitude));
  };
  input(100); input(4, .3); input(100);
  assert.deepEqual(events, []);
  input(5, .3);
  assert.deepEqual(events, ['start']);
  input(10, .3); input(32);
  assert.deepEqual(events, ['start', (11 + 15 + 32) * 640]);
  input(820, .2); input(50);
  assert.deepEqual(events.slice(2), ['start', 'skip']);
  input(6, .2); input(32);
  assert.deepEqual(events.slice(-2), ['start', 'skip']);
});

function setup() {
  let time = 0, value = 0, visible = true, muted = false;
  const calls = [], stops = [], changes = [], ends = [], local = [];
  const dialogue = createDialogue({
    mute: () => { muted = true; }, now: () => time, visible: () => visible, uuid: () => String(calls.length),
    sample: () => ({ width: 8, height: 8, cols: 8, pixels: new Uint8ClampedArray(256).fill(value) }),
    capture: () => ({ width: 8, height: 8, value }),
    transcribe: (audio, signal) => new Promise(resolve => local.push({ audio, signal, resolve })),
    send: (intent, frame, id) => new Promise(resolve => calls.push({ intent, frame, id, resolve })),
    interrupt: async id => { stops.push(id); },
    update: state => changes.push(state), end: (...args) => ends.push(args),
  });
  const tick = (ms, newValue = value) => { time += ms; value = newValue; dialogue.tick(); };
  const voice = async text => {
    dialogue.begin();
    const done = dialogue.utterance('audio');
    local.at(-1).resolve(text);
    await done;
  };
  return { dialogue, calls, tick, stops, changes, ends, local, voice, state: () => changes.at(-1),
    muted: () => muted, change: pixel => { value = pixel; }, hide: () => { visible = false; } };
}

test('wait for a stable frame and re-check it when a reply arrives between polls', async () => {
  const h = setup();
  await h.voice('请问文件名');
  h.tick(250, 100); h.tick(299);
  assert.equal(h.calls.length, 0);
  h.tick(1);
  assert.equal(h.calls[0].frame.value, 100);
  h.change(0);
  h.calls[0].resolve({ kind: 'success', text: '过期答案' });
  await flush();
  assert.equal(h.state().stale, 1);
  assert.ok(!h.state().result);
  h.tick(500);
  assert.equal(h.calls.length, 1);
});

test('barge-in aborts ASR, interrupts a pending model and discards late completions', async () => {
  const h = setup();
  h.dialogue.begin();
  const old = h.dialogue.utterance('old');
  await h.voice('请问集合时间');
  assert.ok(h.local[0].signal.aborted);
  h.local[0].resolve('请问过期问题');
  await old;
  h.tick(300);
  assert.equal(h.calls[0].intent.task, '集合时间');
  h.dialogue.begin();
  assert.deepEqual(h.stops, ['0']);
  assert.match(h.state().phase, /打断/);
  const done = h.dialogue.utterance('new');
  h.local.at(-1).resolve('帮我找按钮');
  await done;
  h.tick(300);
  h.calls[1].resolve({ kind: 'success', text: '建议位置 (4, 2) · 截图 8 × 8 px' });
  await flush();
  h.calls[0].resolve({ kind: 'success', text: '过期答案' });
  await flush();
  assert.equal(h.state().result.point.left, '50%');
  h.tick(150, 200);
  assert.ok(!h.state().result);
  assert.equal(h.state().stale, 1);
});

test('screen motion, hidden page, and time limit independently prevent dispatch', async () => {
  const h = setup();
  await h.voice('请问文件名');
  for (let i = 0; i < 12; i++) h.tick(200, i % 2 ? 0 : 255);
  assert.match(h.state().phase, /未稳定/);
  assert.equal(h.calls.length, 0);
  await h.voice('定位用户按钮');
  h.hide();
  h.tick(350);
  assert.equal(h.calls.length, 0);
  assert.match(h.ends[0][0], /隐藏/);
  const other = setup();
  await other.voice('请问时间');
  other.tick(300);
  other.tick(59700);
  assert.deepEqual(other.stops, ['0']);
  assert.match(other.ends[0][0], /60 秒/);
});

test('stop stays local, ending a session is idempotent, six utterances is a hard limit', async () => {
  const h = setup();
  await h.voice('背景人声');
  await h.voice('停止對話。');
  h.dialogue.finish('again');
  assert.equal(h.ends.length, 1);
  assert.equal(h.calls.length, 0);
  const other = setup();
  for (let i = 0; i < 6; i++) {
    await other.voice('定位按钮');
    other.tick(300);
  }
  assert.ok(other.muted());
  other.dialogue.begin();
  await other.dialogue.utterance('over budget');
  other.tick(300);
  assert.equal(other.local.length, 6);
  assert.equal(other.calls.length, 6);
  assert.match(other.ends[0][0], /六段/);
});
