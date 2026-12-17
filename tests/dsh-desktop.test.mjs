import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Duplex } from 'node:stream';
import { createDesktop } from '../plugins/dsh-skydivekit/desktop.js';

function fixture(direct = false, userData, setup) {
  const child = new EventEmitter();
  const commands = [];
  const pipe = new Duplex({
    read() {},
    write(data, _, done) {
      commands.push(data.toString());
      done();
    },
    final(done) {
      this.push(null);
      queueMicrotask(() => child.emit('close', 0));
      done();
    },
  });
  child.stdio = [null, null, null, pipe];
  let count = 0;
  const desktop = createDesktop(() => { count++; return child; }, direct ? undefined : { attachments }, direct, userData, setup);
  return { desktop, child, commands, pipe, count: () => count };
}

test('desktop launcher accepts only fixed commands and shares one ready handshake', async () => {
  const { desktop, commands, pipe, count } = fixture();
  assert.equal((await desktop.execute('启动 ./another-app')).kind, 'error');
  assert.equal(count(), 0);
  const first = desktop.execute('启动');
  const second = desktop.execute('启动');
  pipe.push('ignored\nready 10');
  pipe.push('1 0\n');
  const reply = await first;
  assert.match(reply.text, /待授权 屏幕录制/);
  assert.match(reply.text, /设置 DeepSeek/);
  assert.deepEqual(await second, reply);
  await desktop.execute('启动');
  await desktop.dispose();
  assert.equal(count(), 1);
  assert.deepEqual(commands, ['show\n', 'quit\n']);
  assert.equal((await desktop.execute('启动')).kind, 'error');
});

test('stopping while starting cannot leave a late bar running', async () => {
  const { desktop, commands } = fixture();
  const launch = desktop.execute('启动');
  await Promise.all([desktop.execute('停止'), desktop.execute('停止')]);
  assert.equal((await launch).kind, 'error');
  assert.deepEqual(commands, ['quit\n']);
  assert.match((await desktop.execute('状态')).text, /已关闭/);
});

test('a failed spawn never includes private paths or raw errors in DSH', async () => {
  const desktop = createDesktop(() => { throw Error('private-path'); });
  const result = await desktop.execute('启动');
  assert.equal(result.kind, 'error');
  assert.doesNotMatch(result.text, /private-path/);
});

import { modelPipe, relay } from '../plugins/dsh-skydivekit/desktop-model.js';
import { transport } from '../desktop/app/dsh.js';
import { readMessage } from '../desktop/app/chat-stream.js';

const jpeg = { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,/9j/2Q==' } };
const body = { model: 'deepseek-flash', tools: [{ function: { name: 'desktop' } }],
  messages: [{ role: 'system', content: 'test' }, { role: 'user', content: [{ type: 'text', text: 'test' }, jpeg] }] };
const api = 'https://api.deepseek.com/chat/completions';
const attachments = { saveImages: async ([image]) => {
  assert.equal(image.mediaType, 'image/jpeg');
  return [{ attachmentId: 'example' }];
} };
function pair(stream) {
  const child = new EventEmitter();
  const host = new EventEmitter();
  host.writable = child.writable = true;
  const server = modelPipe({ llm: { stream }, attachments }, host);
  const client = transport(child);
  host.write = line => queueMicrotask(() => client.receive(line));
  child.write = line => queueMicrotask(() => server.receive(line));
  return async (request, signal) => readMessage(await client.post(api, {
    body: JSON.stringify(request), signal, headers: { Authorization: 'not-forwarded' },
  }), signal, () => {});
}

test('DSH translates a complete desktop tool call and keeps source metadata on the next frame', async () => {
  const ask = pair(async function* (request) {
    assert.equal(request.model, 'deepseek-flash');
    assert.equal(request.provider, 'deepseek-official');
    assert.ok(!JSON.stringify(request).includes('not-forwarded'));
    if (request.messages.length === 1) {
      yield { type: 'block-end', block: { type: 'tool-call', name: 'desktop', id: 'xyz', arguments: '{"steps":[]}' } };
      yield { type: 'finish', reason: { kind: 'tool-calls' } };
    } else {
      assert.equal(request.messages[1].source.kind, 'model');
      assert.equal(request.messages[2].toolCallId, 'xyz');
      yield { type: 'text-delta', text: '完成' };
      yield { type: 'finish', reason: { kind: 'stop' } };
    }
  });
  const signal = AbortSignal.timeout(2000);
  const call = await ask(body, signal);
  assert.equal(call.tool_calls[0].id, 'xyz');
  const next = await ask({ ...body, messages: [body.messages[0], { role: 'user', content: 'test' }, call,
    { role: 'tool', tool_call_id: 'xyz', content: 'ok' }, body.messages[1]] }, signal);
  assert.equal(next.content, '完成');
});

test('incomplete tools, non-DeepSeek models and historical images fail closed', async () => {
  const signal = AbortSignal.timeout(2000);
  const ask = pair(async function* () {
    yield { type: 'block-end', block: { type: 'tool-call', id: 'bad', name: 'desktop', arguments: '{}' } };
  });
  await assert.rejects(ask(body, signal));
  const ctx = { attachments: { saveImages: assert.fail } };
  await assert.rejects(relay(ctx, { ...body, model: 'other' }, signal), /Invalid/);
  await assert.rejects(relay(ctx, { ...body, messages: [...body.messages, body.messages.at(-1)] }, signal), /Invalid/);
});

test('cancelling voice aborts the DSH request and discards late tool output', async () => {
  const started = Promise.withResolvers();
  const controller = new AbortController();
  const ask = pair(async function* ({ signal }) {
    started.resolve(signal);
    await new Promise(resolve => signal.addEventListener('abort', resolve, { once: true }));
    yield { type: 'finish', reason: { kind: 'stop' } };
  });
  const result = ask(body, controller.signal);
  const remote = await started.promise;
  controller.abort();
  await assert.rejects(result);
  assert.ok(remote.aborted);
});

test('read-only comparison requires at least two current images in order and rejects any tool invocation', async () => {
  const signal = AbortSignal.timeout(2000);
  const comparison = { model: body.model, messages: [body.messages[0],
    { role: 'user', content: [jpeg, { type: 'text', text: 'current' }, jpeg] }] };
  const ctx = {
    attachments: { saveImages(images) {
      assert.equal(images.length, 2);
      return [{ attachmentId: 'before' }, { attachmentId: 'after' }];
    } },
    llm: { async *stream({ messages, tools }) {
      assert.deepEqual(tools, []);
      const parts = messages.at(-1).content;
      assert.equal(parts[0].attachment.attachmentId, 'before');
      assert.equal(parts[2].attachment.attachmentId, 'after');
      yield { type: 'text-delta', text: 'green' };
      yield { type: 'finish', reason: { kind: 'stop' } };
    } },
  };
  const replies = [];
  await relay(ctx, comparison, signal, reply => replies.push(reply));
  assert.equal(replies[0].delta.content, 'green');
  ctx.llm.stream = async function* () {
    yield { type: 'block-end', block: { type: 'tool-call', id: 'call', name: 'desktop', arguments: '{}' } };
  };
  await assert.rejects(relay(ctx, comparison, signal, assert.fail), /Invalid/);
  ctx.attachments.saveImages = assert.fail;
  await assert.rejects(relay(ctx, { ...comparison, tools: body.tools }, signal), /Invalid/);
  await assert.rejects(relay(ctx, { ...body, tools: undefined }, signal), /Invalid/);
  comparison.messages.at(-1).content.push(jpeg, jpeg, jpeg);
  await assert.rejects(relay(ctx, comparison, signal), /Invalid/);
});

test('DSH preserves ordered intermediate and repeated frames only on read-only turns', async () => {
  const signal = AbortSignal.timeout(3000);
  const image = id => ({ type: 'image_url', image_url: {
    url: 'data:image/jpeg;base64,' + Buffer.from([255, 216, id, 255, 217]).toString('base64'),
  } });
  for (const ids of [[1, 2, 1], [1, 2, 3, 1]]) {
    const comparison = { model: body.model, messages: [body.messages[0], { role: 'user', content: ids.map(image) }] };
    const ctx = {
      attachments: { async saveImages(list) {
        assert.deepEqual(list.map(item => item.data[2]), ids);
        return list.map(item => ({ attachmentId: String(item.data[2]) }));
      } },
      llm: { async *stream({ messages, tools }) {
        assert.deepEqual(tools, []);
        assert.deepEqual(messages.at(-1).content.map(item => item.attachment.attachmentId), ids.map(String));
        yield { type: 'finish', reason: { kind: 'stop' } };
      } },
    };
    await relay(ctx, comparison, signal, () => {});
    ctx.attachments.saveImages = assert.fail;
    await assert.rejects(relay(ctx, { ...comparison, tools: body.tools }, signal), /Invalid/);
  }
  const large = image(5);
  large.image_url.url = 'data:image/jpeg;base64,/9gA' + 'A'.repeat(2_000_000);
  const ctx = { attachments: { saveImages: assert.fail } };
  await assert.rejects(relay(ctx, { model: body.model, messages: [body.messages[0],
    { role: 'user', content: [large, large, large] }] }, signal), /Invalid/);
});

test('one click waits for capture and audio, shares one start and closes on spoken stop', async () => {
  const { desktop, pipe, count, commands } = fixture();
  const first = desktop.execute('一键启动');
  const second = desktop.execute('一键启动');
  pipe.push('ready 111 1 dsh listen\n');
  await new Promise(resolve => setImmediate(resolve));
  assert.match((await desktop.execute('状态')).text, /正在启动/);
  pipe.push('listening\n');
  assert.deepEqual(await first, { kind: 'success', text: '正在聆听' });
  assert.deepEqual(await second, await first);
  assert.deepEqual(await desktop.execute('状态'), await first);
  assert.equal(count(), 1);
  pipe.push('stopped\n');
  await new Promise(resolve => setImmediate(resolve));
  assert.match((await desktop.execute('状态')).text, /已关闭/);
  assert.deepEqual(commands, ['quit\n']);
});

test('one click fails clearly on incompatible runtime, permissions or capture failure', async () => {
  for (const [reply, expected] of [
    ['ready 111 1 dsh', /版本较旧/],
    ['ready 100 1 dsh listen', /屏幕录制、麦克风/],
    ['ready 111 1 dsh listen\nfailed asr', /语音识别/],
    ['ready 111 1 dsh listen\nfailed screen', /读取屏幕/],
    ['ready 111 1 dsh listen\nfailed mic', /麦克风/],
  ]) {
    const { desktop, pipe, commands } = fixture();
    const start = desktop.execute('一键启动');
    pipe.push(reply + '\nlistening\n');
    const result = await start;
    assert.equal(result.kind, 'error');
    assert.match(result.text, expected);
    await desktop.dispose();
    assert.deepEqual(commands, ['quit\n']);
  }
});

test('waiting for system grants does not spend the recognizer startup deadline', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { desktop, pipe } = fixture();
  const start = desktop.execute('一键启动');
  pipe.push('access mic\n');
  assert.match((await start).text, /等待麦克风/);
  for (const [stage, label] of [['input', /等待辅助功能/], ['screen', /等待屏幕录制/]]) {
    t.mock.timers.tick(90000);
    pipe.push('access ' + stage + '\n');
    await new Promise(resolve => setImmediate(resolve));
    assert.match((await desktop.execute('状态')).text, label);
  }
  t.mock.timers.tick(90000);
  pipe.push('ready 111 1 dsh listen\n');
  await new Promise(resolve => setImmediate(resolve));
  t.mock.timers.tick(29000);
  assert.match((await desktop.execute('状态')).text, /正在启动/);
  pipe.push('listening\n');
  await new Promise(resolve => setImmediate(resolve));
  t.mock.timers.tick(121000);
  assert.equal((await desktop.execute('一键启动')).text, '正在聆听');
  await desktop.dispose();
});

test('permission timeout preserves the missing permission after shutdown, cancel clears it', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { desktop, pipe, commands } = fixture();
  const start = desktop.execute('一键启动');
  pipe.push('access input\n');
  await start;
  t.mock.timers.tick(120001);
  await new Promise(resolve => setImmediate(resolve));
  const status = await desktop.execute('状态');
  assert.equal(status.kind, 'error');
  assert.match(status.text, /辅助功能授权等待已结束/);
  assert.deepEqual(commands, ['quit\n']);
  assert.match((await desktop.execute('停止')).text, /已关闭/);
  assert.match((await desktop.execute('状态')).text, /已关闭/);
});

test('cancel while permission pending ignores all late readiness signals', async () => {
  const { desktop, pipe, commands } = fixture();
  const start = desktop.execute('一键启动');
  pipe.push('access mic\n');
  await start;
  const stopped = desktop.execute('停止');
  if (!pipe.readableEnded && !pipe.destroyed) pipe.emit('data', Buffer.from('ready 111 1 dsh listen\nlistening\n'));
  assert.match((await stopped).text, /已关闭/);
  assert.match((await desktop.execute('状态')).text, /已关闭/);
  assert.deepEqual(commands, ['quit\n']);
});

test('a failed live session leaves a useful sidebar error after the child exits', async () => {
  for (const [reason, expected] of [
    ['provider', /DeepSeek 请求失败/], ['mic', /麦克风连接中断/], ['screen', /屏幕共享已中断/],
    ['asr', /本机语音识别中断/], ['input', /辅助功能/], ['action', /桌面操作中断/],
    ['session', /桌面语音会话意外中断/], ['display', /显示器已变更/], ['exit', /意外退出/],
    ['disconnect', /连接已断开/],
  ]) {
    const { desktop, pipe, child } = fixture();
    const start = desktop.execute('一键启动');
    pipe.push('ready 111 1 dsh listen\nlistening\n');
    assert.equal((await start).text, '正在聆听');
    if (reason === 'exit') child.emit('close', 1);
    else if (reason === 'disconnect') pipe.emit('error', Error('sensitive data'));
    else pipe.push('failed ' + reason + '\nstopped\n');
    await new Promise(resolve => setImmediate(resolve));
    const state = await desktop.execute('状态');
    assert.equal(state.kind, 'error');
    assert.match(state.text, expected);
    assert.doesNotMatch(state.text, /sensitive/);
    assert.deepEqual(await desktop.execute('状态'), state);
    await desktop.execute('停止');
    assert.match((await desktop.execute('状态')).text, /已关闭/);
    await desktop.dispose();
  }
});

test('Keychain mode does not require attachments and refuses a DSH relay handshake', async () => {
  const { desktop, pipe, commands } = fixture(true);
  assert.match((await desktop.execute('界面')).text, /^DeepSeek 官方 API/);
  const start = desktop.execute('一键启动');
  pipe.push('ready 111 1 dsh listen\nlistening\n');
  assert.equal((await start).kind, 'error');
  await desktop.dispose();
  assert.deepEqual(commands, ['quit\n']);
});

test('Keychain mode surfaces missing credentials and HTTP failures without switching routes', async () => {
  for (const [reason, label] of [['keychain', /钥匙串/], ['auth', /拒绝/], ['balance', /余额/], ['limit', /限流/], ['official', /网络/]]) {
    const { desktop, pipe } = fixture(true);
    const start = desktop.execute('一键启动');
    if (reason !== 'keychain') {
      pipe.push('ready 111 1 keychain listen\nlistening\n');
      assert.equal((await start).text, '正在聆听');
    }
    pipe.push('failed ' + reason + '\n');
    await new Promise(resolve => setImmediate(resolve));
    const result = await desktop.execute('状态');
    assert.equal(result.kind, 'error');
    assert.match(result.text, label);
    await desktop.dispose();
  }
});

test('recoverable turn warnings preserve a single active voice session', async () => {
  for (const direct of [true, false]) {
    const { desktop, pipe, commands, count } = fixture(direct);
    const start = desktop.execute('一键启动');
    pipe.push('ready 111 1 ' + (direct ? 'keychain' : 'dsh') + ' listen\nlistening\n');
    const initial = await start;
    for (const [code, detail] of [['network', /网络/], ['action', /直接说新指令/], ['response', /回复/]]) {
      pipe.push('paused ' + code + '\n');
      await new Promise(resolve => setImmediate(resolve));
      const status = await desktop.execute('状态');
      assert.equal(status.kind, 'success');
      assert.match(status.text, /^已暂停。上一条指令未完成/);
      assert.match(status.text, detail);
      assert.deepEqual(await desktop.execute('一键启动'), status);
      pipe.push('resumed\n');
      await new Promise(resolve => setImmediate(resolve));
      assert.deepEqual(await desktop.execute('状态'), initial);
    }
    assert.equal(count(), 1);
    assert.deepEqual(commands, []);
    await desktop.dispose();
    assert.deepEqual(commands, ['quit\n']);
  }
});

test('settings pause keeps one-click session open until resumed or stopped', async () => {
  const { desktop, pipe, count, commands } = fixture(true);
  const started = desktop.execute('一键启动');
  pipe.push('ready 111 1 keychain listen\nlistening\n');
  assert.equal((await started).text, '正在聆听');
  pipe.push('paused settings\n');
  await new Promise(resolve => setImmediate(resolve));
  assert.match((await desktop.execute('状态')).text, /麦克风和屏幕共享已暂停/);
  assert.deepEqual(commands, []);
  pipe.push('listening\n');
  await new Promise(resolve => setImmediate(resolve));
  assert.equal((await desktop.execute('状态')).text, '正在聆听');
  assert.equal(count(), 1);
  pipe.push('paused settings\nstopped\n');
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(commands, ['quit\n']);
});

test('home approval persists across opens without starting capture or exposing other settings', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'skydive-approval-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'preferences.json');
  const { desktop, count, pipe } = fixture(true, dir);
  assert.equal((await desktop.panel('界面')).reviewMode, 'all');
  writeFileSync(file, JSON.stringify({ reviewMode: 'smart', secret: 'private', language: 'zh-Hans' }));
  const panel = await desktop.panel('界面');
  assert.equal(panel.reviewMode, 'all');
  assert.equal(desktop.setApproval('smart').kind, 'error');
  assert.equal(desktop.setApproval('clicks').kind, 'error');
  assert.doesNotMatch(JSON.stringify(panel), /private|secret/);
  for (const mode of ['never', 'all']) {
    assert.equal(desktop.setApproval(mode).reviewMode, mode);
    assert.equal((await fixture(true, dir).desktop.panel('状态')).reviewMode, mode);
    assert.deepEqual(JSON.parse(readFileSync(file)), { reviewMode: mode, secret: 'private', language: 'zh-Hans' });
  }
  assert.equal(desktop.setApproval('bad').kind, 'error');
  assert.equal((await desktop.execute('approvalNever')).kind, 'error');
  assert.equal(count(), 0);
  const started = desktop.panel('一键启动');
  assert.equal(desktop.setApproval('never').kind, 'error');
  pipe.push('ready 111 1 keychain listen\nlistening\n');
  assert.equal((await started).reviewMode, 'all');
  pipe.push('dialogue ' + JSON.stringify({question:'合成 512',answer:'最大 64',key:'private'}) + '\n');
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(desktop.history().turns[0].question,'合成 512');
  assert.doesNotMatch(JSON.stringify(await desktop.panel('状态')),/512/);
  assert.doesNotMatch(JSON.stringify(desktop.history()),/private/);
  assert.equal(desktop.history(true).turns.length,0);
  assert.equal(desktop.setApproval('never').kind, 'error');
  writeFileSync(file, '{"reviewMode":"smart"}');
  assert.equal((await desktop.panel('停止')).reviewMode, 'all');
  writeFileSync(file, '{');
  assert.equal((await desktop.panel('界面')).reviewMode, null);
  assert.equal(desktop.setApproval('never').kind, 'error');
  assert.equal(readFileSync(file, 'utf8'), '{');
});

test('home always reports the persisted dock preset, including with the direct API', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'skydive-icon-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'preferences.json');
  writeFileSync(file, JSON.stringify({ reviewMode: 'never', other: 42 }));
  const { desktop } = fixture(true, dir);
  assert.equal((await desktop.panel('界面')).dockIcon, 'whale');
  for (const icon of ['pointer', 'wave', 'whale']) {
    assert.equal((await desktop.setIcon(icon)).dockIcon, icon);
    const view = await fixture(true, dir).desktop.panel('界面');
    assert.equal(view.dockIcon, icon);
    assert.equal(view.reviewMode, 'never');
    assert.equal(JSON.parse(readFileSync(file)).other, 42);
  }
});

test('first launch reports progress, shares setup and never starts after cancellation', async () => {
  const tasks = [];
  let needed = true;
  const {desktop,count} = fixture(true, undefined, {
    needsSetup: () => needed,
    prepareRuntime(signal, progress) {
      const task = Promise.withResolvers();
      tasks.push({...task, signal});
      progress('准备本机语音模型');
      return task.promise;
    }
  });
  assert.equal((await desktop.panel('界面')).needsSetup, true);
  assert.equal(tasks.length, 0);
  await desktop.panel('一键启动');
  await desktop.panel('一键启动');
  assert.equal(tasks.length, 1);
  assert.match((await desktop.panel('状态')).text, /^正在启动.*语音模型/);
  assert.equal(desktop.setApproval('never').kind, 'error');
  await desktop.panel('停止');
  assert.ok(tasks[0].signal.aborted);
  tasks[0].resolve();
  await new Promise(setImmediate);
  assert.equal(count(), 0);
  await desktop.panel('一键启动');
  tasks[1].reject(Error('准备失败'));
  await new Promise(setImmediate);
  assert.equal((await desktop.panel('状态')).kind, 'error');
  await desktop.panel('一键启动');
  needed = false;
  tasks[2].resolve();
  await new Promise(setImmediate);
  assert.equal(count(), 1);
  await desktop.dispose();
});
