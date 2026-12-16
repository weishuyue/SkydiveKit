// Exercises the packaged protocol. No real user app is ever selected.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { openMac } from '../plugins/dsh-skydivekit/mac.js';

const helper = process.env.SKYDIVEKIT_TEST_MAC_HELPER || fileURLToPath(new URL('../.local/skydivekit-mac', import.meta.url));
const env = { ...process.env, SKYDIVEKIT_MAC_HELPER: helper, SKYDIVEKIT_MAC_DEMO: '1' };
const controller = new AbortController();
const app = openMac(controller.signal, env);
const apply = action => app.perform(action, controller.signal);
try {
  const first = await app.snapshot();
  assert.equal(first.view.controls.length, 1);
  assert.equal(first.png, undefined);
  await app.verify();
  await apply({ kind: 'click', ref: 'c1' });
  await assert.rejects(app.verify(), /已变化/);
  const second = await app.snapshot();
  assert.equal(second.view.controls.length, 2);
  await apply({ kind: 'type', ref: 'c1', text: '测试值不应出现在输出' });
  const third = await app.snapshot();
  assert.ok(third.view.controls[0].filled);
  assert.ok(!JSON.stringify(third).includes('测试值'));
  assert.ok(third.revision > second.revision);
  await apply({ kind: 'type', ref: 'c1', text: '另一个值' });
  const fourth = await app.snapshot();
  assert.ok(fourth.revision > third.revision);
  assert.deepEqual(third.view, fourth.view);
  await apply({ kind: 'click', ref: 'c2' });
  assert.equal((await app.snapshot()).view.controls[1].checked, true);
  await apply({ kind: 'scroll', direction: 'down' });
  assert.equal((await app.snapshot()).view.y, .25);
  const stop = AbortSignal.abort();
  await assert.rejects(app.perform({ kind: 'scroll', direction: 'down' }, stop));
  assert.equal((await app.snapshot()).view.y, .25);
  controller.abort();
  await assert.rejects(app.snapshot());
  console.log('AppKit worker passed stale guard, value privacy, revision, checkbox, scroll and cancel.');
} finally { app.close(); }

const { accessibility } = JSON.parse(execFileSync(helper, ['--check'], { encoding: 'utf8' }));
const unavailable = openMac(new AbortController().signal, { ...env, SKYDIVEKIT_MAC_DEMO: '0',
  SKYDIVEKIT_MAC_BUNDLE: 'test.skydivekit.nonexistent-target', SKYDIVEKIT_MAC_TITLE: 'Not a window' });
try {
  await assert.rejects(unavailable.snapshot(), accessibility ? /标准窗口/ : /辅助功能权限/);
  console.log('External window guard passed:', accessibility ? 'no matching window' : 'no AX permission');
} finally { unavailable.close(); }
