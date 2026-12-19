import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setupEvent} from '../plugins/dsh-skydivekit/bootstrap.js';

test('setup reports bytes with and without a download length', () => {
  assert.match(setupEvent('{"download":1048576,"total":2097152}','下载').text,/1.0 \/ 2.0 MB · 50%/);
  assert.equal(setupEvent('{"download":1048576,"total":0}','下载').text,'下载 · 1.0 MB');
  assert.ok(setupEvent('electron','').stage);
});
test('setup ignores raw output and only exposes known errors', () => {
  for(const line of ['private traceback','null','{"download":-1,"total":3}','{"error":"private path"}'])
    assert.equal(setupEvent(line,'下载'), null);
  assert.match(setupEvent('{"error":"disk"}','下载').error,/磁盘空间不足/);
});
