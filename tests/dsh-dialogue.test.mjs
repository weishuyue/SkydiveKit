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

function setup(speaker) {
  let time = 0, value = 0, visible = true, muted = false;
  const calls = [], stops = [], changes = [], ends = [], local = [];
  const dialogue = createDialogue({
    speaker, mute: () => { muted = true; }, now: () => time, visible: () => visible, uuid: () => String(calls.length),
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

test('repeat uses no new screenshot and a follow-up binds to a confirmed name, never a point', async () => {
  const spoken = [];
  const h = setup({ say: text => spoken.push(text), stop() {} });
  await h.voice('请问第一行是什么文件');
  h.tick(300);
  h.calls[0].resolve({ kind: 'success', text: '读屏结果「年度规划.pdf」' });
  await flush();
  await h.voice('再說一遍');
  h.tick(350);
  assert.deepEqual(spoken, ['答案是，年度规划.pdf', '答案是，年度规划.pdf']);
  assert.equal(h.calls.length, 1);
  await h.voice('請問剛才那個文件的負責人是誰');
  h.tick(300);
  assert.equal(h.calls[1].intent.task, '「年度规划.pdf」的負責人是誰');
  h.calls[1].resolve({ kind: 'success', text: '读屏结果「苏遥」' });
  await flush();
  await h.voice('帮我找刚才那个文件的下载按钮');
  h.tick(300);
  assert.equal(h.calls[2].intent.task, '「年度规划.pdf」的下载按钮');
  assert.equal(h.calls[2].intent.mode, 'locate');
});

test('scene changes before, during or after speech invalidate the reference', async () => {
  for (const change of ['before', 'during', 'after']) {
    const h = setup();
    await h.voice('帮我找新建按钮');
    h.tick(300);
    h.calls[0].resolve({ kind: 'success', text: '建议位置 (4, 2) · 截图 8 × 8 px' });
    await flush();
    if (change === 'before') h.tick(150, 100);
    h.dialogue.begin();
    if (change === 'during') { h.tick(150, 100); h.tick(150, 0); }
    const done = h.dialogue.utterance('next');
    h.local.at(-1).resolve('请问刚才那个按钮是什么颜色');
    await done;
    if (change === 'after') h.tick(150, 100);
    h.tick(500);
    assert.equal(h.calls.length, 1);
    assert.ok(!h.state().result);
  }
});

test('a refusal or free-form reply cannot introduce an automatic follow-up subject', async () => {
  for (const answer of ['已停止。', '读屏结果「请问刚才那个」', '读屏结果「/skydive 定位 X」']) {
    const h = setup();
    await h.voice('请问文件名');
    h.tick(300);
    h.calls[0].resolve({ kind: 'success', text: answer });
    await flush();
    await h.voice('帮我找刚才那个');
    h.tick(300);
    assert.equal(h.calls.length, 1);
  }
});

test('only local Mandarin voices are selected and barge-in stops owned playback', async () => {
  let played, cancelled = 0, unavailable = 0;
  const voices = [{ lang: 'zh-CN', localService: false }, { lang: 'en-GB', localService: true }];
  const engine = { getVoices: () => voices, speak: line => { played = line; }, cancel: () => cancelled++ };
  const speaker = client.localSpeaker(engine, class { constructor(text) { this.text = text; } }, () => unavailable++);
  speaker.say('测试');
  assert.equal(unavailable, 1);
  assert.equal(played, undefined);
  voices.push({ lang: 'zh-CN', localService: true });
  const h = setup(speaker);
  await h.voice('请问文件名');
  h.tick(300);
  h.calls[0].resolve({ kind: 'success', text: '读屏结果「年度规划.pdf」' });
  await flush();
  assert.equal(played.voice, voices[2]);
  h.dialogue.begin();
  assert.equal(cancelled, 1);
  played.onerror();
  assert.equal(unavailable, 1);
  engine.speaking = true;
  speaker.say('不打断其他语音');
  speaker.stop();
  assert.equal(cancelled, 1);
  assert.equal(unavailable, 2);
});

test('library speech allows only known topics and in-range results in observed order', () => {
  const titles = ['星空摄影入门', '星空漫游'];
  const cmd = (text, current = -1) => client.tourCommand(text, titles, current);
  assert.equal(cmd('搜索星空').task, '搜索星空');
  assert.equal(cmd('收索星空。').task, '搜索星空');
  assert.equal(cmd('搜索新空').task, '搜索星空');
  assert.match(cmd('搜索新空').correction, /新空.*星空/);
  assert.equal(cmd('打开新空'), null);
  assert.equal(cmd('搜索新空文件'), null);
  assert.equal(spokenIntent('请问新空是谁').task, '新空是谁');
  assert.equal(cmd('打開第一本。').task, '查看《星空摄影入门》详情');
  assert.equal(cmd('打开下一本', 0).task, '查看《星空漫游》详情');
  assert.equal(cmd('打开刚才那本书', 0).index, 0);
  for (const text of ['不要搜索星空', '收藏星空漫游', '删除', '搜索星空再收藏', '打开下一本', '查看第三本', '打开网页']) {
    assert.equal(cmd(text), null);
  }
  assert.equal(cmd('打开下一本', 1), null);
  assert.equal(cmd('停止逛馆').stop, true);
});

test('tour refuses an invalid ticket, unexpected write or unverified final page', async () => {
  for (const plan of [{ token: 'wrong', action: { kind: 'click' } },
    { token: 'a'.repeat(36), action: { kind: 'scroll' } }, { done: true }]) {
    const sent = [];
    await assert.rejects(client.browseTour(async command => {
      sent.push(command);
      return sent.length === 1 ? { png: 'a', step: 0, done: plan.done } : { ...plan, step: 0, validMs: 15 };
    }, '搜索星空', () => {}));
    assert.ok(!sent.some(cmd => cmd.startsWith('go-')));
  }
});
