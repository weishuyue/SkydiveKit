import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setupEvent,runtimeName} from '../plugins/dsh-skydivekit/bootstrap.js';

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

import {watchSetup} from '../plugins/dsh-skydivekit/bootstrap.js';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';

test('cancellation escalates and cannot accept a late success', async () => {
  const child=new EventEmitter();
  child.stdout=new PassThrough();
  const controller=new AbortController(), signals=[];
  const done=watchSetup(child,controller.signal,()=>assert.fail('late progress'),
    ()=>true,sig=>{
      signals.push(sig);
      if(sig==='SIGKILL') queueMicrotask(()=>child.emit('close',0));
    },1000,5);
  controller.abort();
  child.stdout.write('electron\n');
  await assert.rejects(done,{name:'AbortError'});
  assert.deepEqual(signals,['SIGTERM','SIGKILL']);
});
test('timeout is distinguished from cancellation and spawn failure', async () => {
  const child=new EventEmitter();
  child.stdout=new PassThrough();
  await assert.rejects(watchSetup(child,new AbortController().signal,()=>{},()=>true,
    ()=>queueMicrotask(()=>child.emit('close',0)),5,5),/准备超时/);
  const broken=new EventEmitter();
  broken.stdout=new PassThrough();
  const done=watchSetup(broken,new AbortController().signal,()=>{},()=>true,
    ()=>assert.fail('timer leaked'),5,5);
  broken.emit('error',Error('private subprocess detail'));
  await assert.rejects(done,/无法启动 DSH/);
  await new Promise(resolve=>setTimeout(resolve,15));
});

test('runtime installation follows desktop content rather than plugin version', () => {
  const a=runtimeName(Buffer.from('desktop one'));
  assert.equal(a,runtimeName(Buffer.from('desktop one')));
  assert.notEqual(a,runtimeName(Buffer.from('desktop two')));
  assert.match(a,/^skydivekit-runtime-[a-f0-9]{24}$/);
});
