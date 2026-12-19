import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const limit = 100;
function entry({question, answer, time, id}) {
  if (typeof question !== 'string' || !question.trim() || typeof answer !== 'string' ||
      !Number.isSafeInteger(time) || time < 0 || time > 8640000000000000) throw Error('Invalid turn');
  return { id: typeof id==="string" && /^[a-f0-9-]{36}$/.test(id) ? id : randomUUID(), question: question.slice(0,1000), answer: answer.slice(0,3000), time };
}

// A separate, owner-only file exists only after explicit opt-in. Never copy
// model context, screenshots, credentials or arbitrary fields from the pipe.
export function createHistory(dir) {
  const file = join(dir, 'voice-history.json');
  let turns = [], saved = false, error = '', unreadable = false;
  try {
    turns = JSON.parse(readFileSync(file, 'utf8')).slice(-limit).map(entry);
    saved = true;
  } catch (err) {
    if (err.code !== 'ENOENT') {
      unreadable = true;
      error = '本机记录无法读取。清空历史会删除损坏的文件。';
    }
  }
  function write(items) {
    mkdirSync(dir, { recursive:true, mode:0o700 });
    const tmp = file + '.' + randomUUID();
    try {
      writeFileSync(tmp, JSON.stringify(items), {flag:'wx', mode:0o600});
      renameSync(tmp,file);
    } finally { rmSync(tmp,{force:true}); }
  }
  function record(data) {
    turns.push(entry({...data,time:Date.now()}));
    if (turns.length > limit) turns.shift();
    if (!saved) return;
    try { write(turns); error = ''; }
    catch { error = '最新对话仅保存在内存中，请检查磁盘权限或空间。'; }
  }
  function snapshot() {
    return {kind:'success',text:'历史对话',saved,limit,unreadable,error,turns:turns.slice().reverse()};
  }
  function change(action) {
    try {
      if (action === 'clear') {
        if (saved) write([]);
        else if (unreadable) rmSync(file,{force:true});
        unreadable = false;
        turns = [];
      } else if (action === 'save' && !unreadable) {
        write(turns);
        saved = true;
      } else if (action === 'forget' && saved) {
        rmSync(file,{force:true});
        saved = false;
      } else return snapshot();
      error = '';
    } catch { error = '历史记录未修改，请检查本机文件权限后重试。'; }
    return snapshot();
  }
  return {record,snapshot,change};
}
