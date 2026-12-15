// MIT · Copyright (c) 2026 weishuyue and SkydiveKit contributors
// Adapted from plugins/dsh-skydivekit/client.js at 22dd0a3.
// See LICENSE and docs/voice-provenance.md.
'use strict';
(() => {
  // Keep the operator's single-utterance checks. Only the current sample
  // lookup can be prepared. Speech cannot choose a target or grant consent.
  function intent(raw) {
    if (typeof raw !== 'string' || raw.length > 180 || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(raw)) return null;
    const line = raw.trim().replace(/[。.!！?？]+$/u, '').trim();
    const wake = /^(?:请帮我|請幫我)[\s，,、：:]*(.+)$/u.exec(line);
    const goal = (wake?.[1] || line).trim();
    if (/^(?:停止|结束|結束)(?:操作|监听|監聽|任务|任務)?$/u.test(goal)) return 'stop';
    if (/^(?:停下|暂停|暫停|取消|取消任务|取消任務|等一下|停一下|别动|別動)$/u.test(goal)) return 'stop';
    if (/^(?:查询包裹|查詢包裹|查询取件码|查詢取件碼)$/u.test(goal)) return 'start';
    return null;
  }

  // A new utterance supersedes all unfinished transcription. A ticket is
  // local to one listener and can only be consumed once, even on rejection.
  function session(emit) {
    let current = null, closed = false;
    function close() {
      current = null;
      closed = true;
    }
    function begin() {
      if (closed) return null;
      current = Symbol('utterance');
      return current;
    }
    function accept(ticket, text) {
      if (closed || !current || ticket !== current) return false;
      current = null;
      const event = intent(text);
      if (!event) return false;
      if (event === 'stop') close();
      emit(event);
      return true;
    }
    return Object.freeze({ begin, accept, close });
  }

  const labels = {
    ready: ['正在聆听', 'Listening'],
    start: ['请手动批准', 'Review in app'],
    stop: ['已请求停止', 'Stop requested'],
    error: ['语音不可用', 'Voice unavailable'],
    off: ['语音已关闭', 'Voice off']
  };
  function hint(event, lang = 'zh') {
    const key = typeof event === 'string' && Object.hasOwn(labels, event) ? event : 'error';
    return labels[key][lang === 'en' ? 1 : 0];
  }

  const api = Object.freeze({ intent, session, hint });
  if (typeof module === 'object' && module?.exports) module.exports = api;
  else if (typeof window === 'object') window.SkydiveVoice = api;
})();
