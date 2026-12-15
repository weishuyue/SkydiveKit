import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { Duplex } from 'node:stream';
import { createDesktop } from '../plugins/dsh-skydivekit/desktop.js';

function fixture() {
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
  const desktop = createDesktop(() => { count++; return child; });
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
