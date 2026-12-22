import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHistory } from '../plugins/dsh-skydivekit/history.js';

function fixture(t) {
  const dir=mkdtempSync(join(tmpdir(),'history-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  return {dir,file:join(dir,'voice-history.json')};
}

test('history is memory-only until opted in and limits saved fields and size', t=>{
  const {dir,file}=fixture(t);
  const log=createHistory(dir);
  for (let i=0;i<101;i++) log.record({question:String(i),answer:'test',image:'excluded'});
  assert.equal(existsSync(file),false);
  assert.equal(createHistory(dir).snapshot().turns.length,0);
  assert.equal(log.change('save').saved,true);
  log.record({question:'new',answer:'blue'});
  const next=createHistory(dir);
  const rows=next.snapshot().turns;
  assert.equal(rows.length,100);
  assert.equal(rows[0].question,'new');
  assert.equal(rows.at(-1).question,'2');
  assert.doesNotMatch(readFileSync(file,'utf8'),/excluded/);
  if(process.platform!=='win32') assert.equal(statSync(file).mode & 0o777,0o600);
  next.change('clear');
  assert.equal(createHistory(dir).snapshot().turns.length,0);
  next.record({question:'session',answer:'reply'});
  assert.equal(next.change('forget').turns.length,1);
  assert.equal(existsSync(file),false);
  assert.equal(createHistory(dir).snapshot().saved,false);
});
test('invalid history is not overwritten without an explicit clear', t=>{
  const {dir,file}=fixture(t);
  writeFileSync(file,'bad');
  const log=createHistory(dir);
  log.record({question:'one',answer:'two'});
  assert.equal(log.change('save').unreadable,true);
  assert.equal(readFileSync(file,'utf8'),'bad');
  assert.equal(log.change('clear').error,'');
  assert.equal(existsSync(file),false);
});

test('history rows retain identity through polling, append and saved reload', t=>{
  const {dir,file}=fixture(t);
  writeFileSync(file,JSON.stringify([{question:'legacy',answer:'reply',time:1}]));
  const log=createHistory(dir);
  const id=log.snapshot().turns[0].id;
  assert.equal(log.snapshot().turns[0].id,id);
  log.record({question:'new',answer:'reply'});
  assert.equal(log.snapshot().turns[1].id,id);
  assert.equal(createHistory(dir).snapshot().turns[1].id,id);
  assert.notEqual(log.snapshot().turns[0].id,id);
});

test('execution reports share opt-in retention and clearing with history', t=>{
  const {dir,file}=fixture(t);
  const log=createHistory(dir);
  const report={question:'目标512',outcome:'paused',reason:'stalled',phase:'action',
    totalMs:12,requests:2,actions:1,
    stages:{asr:1,screen:2,request:3,response:2,action:4,wait:0},secret:'excluded'};
  log.recordRun(report);
  assert.equal(existsSync(file),false);
  log.change('save');
  assert.equal(createHistory(dir).snapshot().runs[0].reason,'stalled');
  assert.doesNotMatch(readFileSync(file,'utf8'),/excluded/);
  assert.throws(()=>log.recordRun({...report,totalMs:NaN}));
  log.change('clear');
  assert.equal(createHistory(dir).snapshot().runs.length,0);
});
