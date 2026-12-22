// DSH Web client entry. React and the command transport belong to the host.
window.__ModuleLoader__.load({ id: 'dsh-skydivekit', factory(require) {
  const { createElement: h, useLayoutEffect, useRef, useState } = require('react');
  const id = 'dsh-skydivekit';

  // Match the host's monochrome sidebar. Keep the pointer preset independent.
  function Icon({ size = 24 }) {
    return h('svg', { width:size, height:size, viewBox:'0 0 24 24', fill:'none', 'aria-hidden':true },
      h('path', { d:'M2 10v4m4-8v12m4-15v18m4-14v3m4-2v2', stroke:'currentColor', strokeWidth:2, strokeLinecap:'round' }),
      h('path', { d:'M13 12l10 3.8-4 1.3 3.2 3.3-1.9 1.9-3.2-3.4-1.5 4z', fill:'currentColor' }));
  }

  function PointerIcon({ size }) {
    return h('svg', { viewBox: '0 0 32 32', width: size, height: size, 'aria-hidden': true },
      h('rect', { width: 32, height: 32, rx: 8, fill: '#102951' }),
      h('path', { stroke: '#8ee9da', strokeWidth: 2, fill: 'none', strokeLinecap: 'round',
        d: 'M7 12V7h5m8 0h5v5m0 8v5h-5M12 25H7v-5' }),
      h('path', { fill: 'white', d: 'M10 11l13 4-6 2-2 6z' }));
  }

  const styles = `
    .sdk-pane{height:100%;overflow:auto;color:inherit;font-size:14px;line-height:1.55;container-type:inline-size}
    .sdk-pane *{box-sizing:border-box}
    .sdk-pane .sdk-content{padding:22px;display:grid;gap:16px;max-width:880px;margin:auto}
    .sdk-pane header,.sdk-pane .sdk-row{display:flex;flex-wrap:wrap;align-items:center;gap:10px}
    .sdk-pane header strong{font-size:18px;font-weight:600;letter-spacing:-.45px}
    .sdk-pane small{font-size:12px;opacity:.72}
    .sdk-pane header small{margin-left:auto}
    .sdk-pane .sdk-media{position:relative;overflow:hidden;border-radius:14px;background:#102951;color:white;
      background-image:radial-gradient(#ffffff16 1px,transparent 1px);background-size:17px 17px}
    .sdk-pane .sdk-intro{display:grid;justify-items:center;padding:30px 12px;gap:8px;text-align:center}
    .sdk-pane .sdk-intro strong{font-size:16px;font-weight:600}
    .sdk-pane .sdk-intro small{margin-bottom:8px}
    .sdk-pane .sdk-media video,.sdk-pane .sdk-media canvas,.sdk-pane .sdk-media img{width:100%;height:auto;display:block}
    .sdk-pane video[hidden]{display:none}
    .sdk-pane .sdk-point{position:absolute;width:19px;height:19px;transform:translate(-50%,-50%);pointer-events:none;
      border-radius:100%;box-shadow:0 0 0 2px white,0 0 0 4px #e03339;border:2px solid #e03339}
    .sdk-pane .sdk-ref{display:grid;place-items:center;position:absolute;pointer-events:none;
      transform:translate(-50%,-50%);background:#103552;color:white;border:1px solid white;
      min-width:23px;padding:2px 4px;border-radius:6px;font:600 12px system-ui}
    .sdk-pane .sdk-ref.current{background:#bd263a}
    .sdk-pane .sdk-point:after{content:"";position:absolute;inset:5px;background:#e03339;border-radius:50%}
    .sdk-pane button,.sdk-pane input{font:inherit;color:inherit;min-height:38px;padding:8px 14px;
      background:transparent;border:1px solid color-mix(in srgb,currentColor 19%,transparent);border-radius:10px}
    .sdk-pane button{cursor:pointer;font-weight:500}
    .sdk-pane button:disabled{opacity:.48;cursor:default}
    .sdk-pane button:enabled:hover{filter:brightness(1.1);box-shadow:0 0 0 2px #3487da33}
    .sdk-pane button:focus-visible,.sdk-pane input:focus{outline:2px solid #3595e5;outline-offset:2px}
    .sdk-pane button.sdk-primary{background:#205cbb;border-color:transparent;color:white}
    .sdk-pane .sdk-intro button{background:#94efda;color:#102951;border:none}
    .sdk-pane label{display:grid;gap:7px;font-weight:500}
    .sdk-pane input{width:100%;font-weight:400;min-width:0}
    .sdk-pane .sdk-watch{display:grid;gap:9px;padding:14px;background:#3487da0c;border:1px solid #3487da33;border-radius:12px}
    .sdk-pane .sdk-watch .sdk-row{justify-content:space-between}
    .sdk-pane .sdk-watch progress{width:100%;height:7px;accent-color:#178476}
    .sdk-pane .sdk-consent{display:flex;align-items:center;font-size:13px;cursor:pointer}
    .sdk-pane .sdk-consent input{min-height:0;width:16px;height:16px;flex:none;accent-color:#205cbb}
    .sdk-pane .sdk-note{display:block;overflow-wrap:anywhere}
    .sdk-pane textarea{font:inherit;line-height:1.7;padding:12px 14px;border-radius:10px;resize:vertical;
      width:100%;background:transparent;color:inherit;border:1px solid color-mix(in srgb,currentColor 22%,transparent)}
    .sdk-pane .sdk-fields{display:grid;gap:6px;border:1px solid #3487da33;border-radius:12px;padding:12px 14px}
    .sdk-pane .sdk-field{display:grid;align-items:center;grid-template-columns:22px 1fr 1fr;gap:8px;overflow-wrap:anywhere}
    .sdk-pane .sdk-field b{color:#159381}
    .sdk-pane .sdk-message{border-left:3px solid #329f8e;background:#329f8e12;padding:10px 12px;border-radius:4px 9px 9px 4px}
    .sdk-pane [role=alert]{border-color:#d28a33;background:#d28a3314}
    @container (max-width:380px){.sdk-pane .sdk-content{padding:14px;gap:12px}}
  `;

  const button = (text, onClick, primary = false, disabled = false) =>
    h('button', { type: 'button', onClick, disabled, className: primary ? 'sdk-primary' : '' }, text);
  const stopTracks = stream => stream?.getTracks().forEach(track => track.stop());

  const watchLimits = { interval: 250, settle: 500, spacing: 3000, duration: 60000, frames: 6 };

  // Compare local tiles as well as the whole image. A small control can be
  // significant even when it accounts for very few pixels on a large screen.
  function changed(a, b) {
    if (!a || a.width !== b.width || a.height !== b.height) return true;
    const { pixels: x, cols } = a;
    const y = b.pixels;
    const from = new Uint32Array(x.buffer, x.byteOffset, x.length / 4);
    const to = new Uint32Array(y.buffer, y.byteOffset, y.length / 4);
    const stride = Math.ceil(cols / 8);
    const tiles = new Uint8Array(stride * Math.ceil(x.length / (4 * cols * 8)));
    const limit = Math.max(5, Math.ceil(x.length / 4000));
    let count = 0;
    for (let i = 0; i < x.length; i += 4) {
      if (from[i / 4] === to[i / 4]) continue;
      if (Math.abs(x[i] - y[i]) < 24 && Math.abs(x[i+1] - y[i+1]) < 24 &&
          Math.abs(x[i+2] - y[i+2]) < 24) continue;
      const px = i / 4;
      const tile = Math.floor(px / (cols * 8)) * stride + Math.floor(px % cols / 8);
      if (++tiles[tile] >= 5 || ++count >= limit) return true;
    }
    return false;
  }

  // One request at a time. Sample while waiting, but never enqueue images.
  // Re-read the video when an answer arrives, including between timer ticks.
  function createObserver({ sample, encode, request, update, end, now = () => performance.now() }) {
    const started = now();
    let anchor, stableSince, pending, previous, result;
    let revision = 0, sentRevision = 0, sent = 0, stale = 0;
    let lastSend = -Infinity, closed = false, lastStatus;
    const finish = (message, finalFrame) => {
      if (closed) return;
      closed = true;
      anchor = null;
      end(message, sent, stale, finalFrame, finalFrame && result);
    };
    function refresh() {
      if (closed) return false;
      if (now() - started >= watchLimits.duration) {
        finish('已到 60 秒上限');
        return false;
      }
      const latest = sample();
      if (changed(anchor, latest)) {
        anchor = latest;
        stableSince = now();
        revision++;
        result = null;
      }
      return true;
    }
    function publish() {
      const seconds = Math.ceil((watchLimits.duration - (now() - started)) / 1000);
      const phase = pending ? pending === revision ? '正在定位' : '画面已变，等待旧请求结束'
        : sentRevision === revision ? '等待画面变化' : '等待画面稳定';
      const key = [seconds, phase, revision, sent, stale].join('/');
      if (key !== lastStatus) {
        lastStatus = key;
        update({ seconds, phase, sent, stale, result, revision });
      }
    }
    async function dispatch(version, frame) {
      const answer = await request(frame, previous);
      if (!refresh()) return;
      pending = null;
      if (answer.error) return finish('定位请求失败，已停止自动发送');
      if (version !== revision) {
        stale++;
      } else {
        result = answer;
        previous = result.point ? 'found' : 'unconfirmed';
      }
      if (sent >= watchLimits.frames) {
        return finish('已到 6 帧上限', version === revision ? frame : undefined);
      }
      publish();
    }
    function tick() {
      try {
        if (!refresh()) return;
        const time = now();
        if (!pending && sentRevision !== revision && sent < watchLimits.frames &&
            time - stableSince >= watchLimits.settle && time - lastSend >= watchLimits.spacing) {
          const frame = encode();
          if (frame.width !== anchor.width || frame.height !== anchor.height) {
            anchor = null;
            return;
          }
          sentRevision = pending = revision;
          sent++;
          lastSend = time;
          dispatch(revision, frame).catch(() => finish('无法完成定位，已停止自动发送'));
        }
        publish();
      } catch {
        finish('画面不可用或截图过大');
      }
    }
    return { tick, stop: () => { closed = true; anchor = null; } };
  }

  function dimensions(source) {
    const width = source.videoWidth;
    const height = source.videoHeight;
    const track = source.srcObject?.getVideoTracks()[0];
    if (!width || !height || source.readyState < 2 || track?.readyState !== 'live' ||
        track.muted || !['window', 'browser'].includes(track.getSettings().displaySurface)) {
      throw new Error('画面不可用，请重新选择窗口。');
    }
    if (width > 8192 || height > 8192 || width * height > 16_777_216) {
      throw new Error('窗口过大，请缩小窗口后重试。');
    }
    return { width, height };
  }

  function sampler(source) {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    return () => {
      const { width, height } = dimensions(source);
      const ratio = Math.min(1, 640 / Math.max(width, height));
      const cols = Math.max(1, Math.round(width * ratio));
      const rows = Math.max(1, Math.round(height * ratio));
      if (canvas.width !== cols) canvas.width = cols;
      if (canvas.height !== rows) canvas.height = rows;
      ctx.drawImage(source, 0, 0, cols, rows);
      return { width, height, cols, pixels: ctx.getImageData(0, 0, cols, rows).data };
    };
  }

  function capture(source) {
    const { width, height } = dimensions(source);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    canvas.getContext('2d').drawImage(source, 0, 0);
    const url = canvas.toDataURL('image/png');
    if (!url.startsWith('data:image/png;base64,') || url.length > 8 * 1024 * 1024) {
      throw new Error('截图超过 6 MiB 或编码失败，请缩小窗口后重试。');
    }
    return { width, height, url };
  }

  function suggestion(answer, frame) {
    const match = /^建议位置 \((\d+), (\d+)\) · 截图 (\d+) × (\d+) px/.exec(answer.text);
    let point;
    if (answer.kind === 'success' && match && +match[3] === frame.width &&
        +match[4] === frame.height && +match[1] < frame.width && +match[2] < frame.height) {
      point = { left: 100 * +match[1] / frame.width + '%', top: 100 * +match[2] / frame.height + '%' };
    }
    return { text: answer.text, error: answer.kind !== 'success', point };
  }

  // This entire exercise is local to the canvas. Shared-window pixels, screen
  // coordinates, keyboard input and OS control are not inputs to the executor.
  const letters = ['产品周报', '设计评审'];
  const labWidth = 800, labHeight = 360, validity = 30000;
  const rowTop = row => 100 + row * 124;

  function paintInbox(canvas, order, archived) {
    const g = canvas.getContext('2d', { willReadFrequently: true });
    function block(x, y, w, height, color, radius = 0) {
      g.fillStyle = color;
      g.beginPath();
      g.roundRect(x, y, w, height, radius);
      g.fill();
    }
    function text(label, x, y, size, color, align = 'left') {
      g.font = '600 ' + size + 'px "PingFang SC", "Microsoft YaHei", sans-serif';
      g.fillStyle = color;
      g.textAlign = align;
      g.textBaseline = 'middle';
      g.fillText(label, x, y);
    }
    block(0, 0, 800, 360, '#edf3fb');
    block(0, 0, 800, 84, '#102951');
    text('云帆收件箱', 36, 44, 30, '#ffffff');
    text('已归档 ' + archived.length + ' / 2', 760, 44, 22, '#94efda', 'right');
    order.forEach((letter, row) => {
      const y = rowTop(row);
      const saved = archived.includes(letter);
      block(20, y, 760, 108, '#fff', 14);
      block(42, y + 22, 64, 64, letter ? '#e4eefc' : '#d7f5ed', 32);
      text(letter ? '苏' : '林', 74, y + 56, 26, letter ? '#23559a' : '#137361', 'center');
      text(letters[letter], 132, y + 38, 28, '#1b3154');
      text(letter ? '苏遥  ·  新版首页方案' : '林青  ·  本周进展与计划', 132, y + 76, 20, '#647791');
      block(608, y + 22, 144, 64, saved ? '#d7f5ed' : '#205cbb', 12);
      text(saved ? '已归档' : '归档', 680, y + 55, 26, saved ? '#137361' : '#fff', 'center');
    });
  }

  // Check the intent against known controls, never by proximity to a button.
  function validHit(point, order, target) {
    const row = order.indexOf(target);
    if (row < 0 || !point || !Number.isSafeInteger(point.x) || !Number.isSafeInteger(point.y)) return false;
    const top = rowTop(row) + 22;
    return point.x >= 608 && point.x < 752 && point.y >= top && point.y < top + 64;
  }

  function readLabPoint(reply) {
    if (reply?.kind !== 'success') throw new Error('request failed');
    const value = JSON.parse(reply.text);
    if (value?.width !== labWidth || value?.height !== labHeight || Object.keys(value).length !== 3 ||
        !Object.hasOwn(value, 'point') || (value.point !== null && Object.keys(value.point).length !== 2)) {
      throw new Error('unexpected response');
    }
    return value.point;
  }

  // In-memory app. Its only accepted event is the exact one dispatched after
  // approval. Resolve the row again using browser coordinates at event time.
  function inbox(canvas) {
    let order = [0, 1], archived = [], clicks = 0, allowed;
    // Keep the exact rendering produced by this canvas. Text rasterization on
    // a separate canvas can differ. Check the two visible status colors too.
    let painted;
    function render() {
      paintInbox(canvas, order, archived);
      painted = canvas.toDataURL();
    }
    function read() {
      const pixels = canvas.toDataURL();
      const consistent = pixels === painted && order.every((letter, row) => {
        const rgb = canvas.getContext('2d').getImageData(625, rowTop(row) + 54, 1, 1).data;
        const expected = archived.includes(letter) ? [215, 245, 237] : [32, 92, 187];
        return expected.every((channel, index) => rgb[index] === channel);
      });
      return { order: [...order], archived: [...archived], clicks, pixels, consistent };
    }
    const onClick = event => {
      if (event !== allowed || event.defaultPrevented) return;
      allowed = null;
      const box = canvas.getBoundingClientRect();
      const x = (event.clientX - box.left) * labWidth / box.width;
      const y = (event.clientY - box.top) * labHeight / box.height;
      clicks++;
      for (const [row, id] of order.entries()) {
        if (x >= 608 && x < 752 && Math.abs(y - rowTop(row) - 54) < 32 && !archived.includes(id)) {
          archived.push(id);
          render();
          break;
        }
      }
    };
    canvas.addEventListener('click', onClick);
    render();
    return {
      read,
      swap() { order.reverse(); render(); },
      reset() { order = [0, 1]; archived = []; clicks = 0; render(); },
      dispose() { canvas.removeEventListener('click', onClick); },
      click(point, before) {
        if (!canvas.isConnected || document.hidden) return false;
        canvas.scrollIntoView({ block: 'nearest', behavior: 'instant' });
        const box = canvas.getBoundingClientRect();
        const clientX = Math.round(box.left + (point.x + 0.5) * box.width / labWidth);
        const clientY = Math.round(box.top + (point.y + 0.5) * box.height / labHeight);
        if (!box.width || !box.height || document.elementFromPoint(clientX, clientY) !== canvas ||
            canvas.toDataURL() !== before.pixels) return false;
        allowed = new MouseEvent('click', { clientX, clientY, cancelable: true });
        try { canvas.dispatchEvent(allowed); } finally { allowed = null; }
        return true;
      },
    };
  }

  function verified(before, after, target) {
    return before.consistent && after.consistent && after.clicks === before.clicks + 1 && after.pixels !== before.pixels &&
      after.order.join() === before.order.join() && !before.archived.includes(target) &&
      after.archived.length === before.archived.length + 1 &&
      after.archived.includes(target) && before.archived.every(id => after.archived.includes(id));
  }

  function createReview(app, notify, now = () => performance.now()) {
    let current, sequence = 0;
    const clear = () => { sequence++; current = undefined; };
    const update = (text, error = false, point) => notify({ text, error, point });
    const cancel = () => {
      const pending = current !== undefined;
      clear();
      if (pending) update('旧建议已失效，未执行点击。');
    };
    return {
      cancel, dispose: clear,
      async propose(target, provider) {
        clear();
        const before = app.read();
        if (!before.consistent) return update('模拟画面异常，请重置收件箱。', true);
        if (before.archived.includes(target)) return update('这封邮件已经归档。');
        const token = sequence;
        current = {};
        notify({ busy: true, text: '正在定位，请稍候…' });
        try {
          const point = await provider(before);
          if (sequence !== token) return;
          if (before.pixels !== app.read().pixels) return cancel();
          if (!validHit(point, before.order, target)) {
            clear();
            return update('未命中指定邮件的归档按钮，已拦截。', true);
          }
          current = { before, target, point, expires: now() + validity };
          update('建议点击「' + letters[target] + '」的归档按钮 (' + point.x + ', ' + point.y + ')。30 秒内有效。', false, point);
          return true;
        } catch {
          if (sequence !== token) return;
          clear();
          update('定位失败。请检查 DSH 模型配置或改用本地演练。', true);
        }
      },
      approve(target) {
        const ticket = current;
        if (!ticket?.point) return;
        clear(); // Single-use, including failed dispatch or verification.
        try {
          const { before, point, expires } = ticket;
          if (ticket.target !== target || now() >= expires ||
              !validHit(point, before.order, target) || !app.click(point, before)) {
            return update('建议已失效或目标被遮挡，未执行点击。', true);
          }
          const after = app.read();
          if (!verified(before, after, target)) return update('点击后的状态不符合预期，未自动重试。', true);
          update('已验证「' + letters[target] + '」归档成功，另一封邮件状态未变。');
          return after;
        } catch {
          update('无法验证操作结果，已停止。', true);
        }
      },
    };
  }

  // Only the two synthetic titles are in scope. The input selects a bounded
  // archive goal, never arbitrary instructions for the host or the OS.
  function archiveGoal(raw) {
    const text = raw.replace(/[\s「」“”。，、,]/gu, '');
    if (/^(?:把|将)?(?:产品周报和设计评审|设计评审和产品周报)?(?:这)?两封邮件(?:都|全部)?归档$/u.test(text) ||
        /^(?:归档两封邮件|归档全部邮件|归档产品周报和设计评审|归档设计评审和产品周报)$/u.test(text)) return [0, 1];
    if (text === '先归档产品周报再归档设计评审') return [0];
    if (text === '先归档设计评审再归档产品周报') return [1];
    return null;
  }

  function readChoice(reply) {
    if (reply?.kind !== 'success') throw new Error('request failed');
    const data = JSON.parse(reply.text);
    if (data?.width !== labWidth || data?.height !== labHeight ||
        Object.keys(data).length !== 3 || !Object.hasOwn(data, 'choice')) throw new Error('invalid envelope');
    const action = data.choice;
    if (action === null) return null;
    const target = letters.indexOf(action.target);
    if (target < 0 || Object.keys(action).length !== 3 ||
        !Number.isSafeInteger(action.x) || !Number.isSafeInteger(action.y)) throw new Error('invalid choice');
    return { target, point: { x: action.x, y: action.y } };
  }

  const planLimit = 3;
  function createArchiveRun(app, notify, now = () => performance.now()) {
    // Use the same single-use approval, pixel checks and readback as one click.
    const review = createReview(app, () => {}, now);
    let sequence = 0, attempts = 0, phase = 'idle', plan, first, ticket;
    const invalidate = () => {
      sequence++;
      ticket = null;
      review.dispose();
    };
    function report(next, text) {
      phase = next;
      notify({ phase, text, attempts, completed: app.read().archived, ticket });
    }
    function pause(reason) {
      invalidate();
      if (attempts >= planLimit) return report('blocked', reason + ' 已用完 3 次规划机会。');
      report('paused', reason);
    }
    function stop() {
      if (phase === 'planning' || phase === 'approval') pause('任务已暂停，旧建议已撤销。');
    }
    async function step() {
      invalidate();
      const before = app.read();
      if (!before.consistent) return report('blocked', '收件箱画面异常，请重置任务。');
      const pending = [0, 1].filter(id => !before.archived.includes(id));
      if (!pending.length) return report('done', '两封邮件都已归档，结果验证通过。');
      if (attempts >= planLimit) return report('blocked', '已用完 3 次规划机会。');
      const allowed = pending.length === 2 ? first : pending;
      const token = sequence;
      attempts++;
      report('planning', '正在根据当前收件箱选择下一步…');
      try {
        const choice = await plan(before, [...allowed]);
        if (token !== sequence) return;
        if (app.read().pixels !== before.pixels) return pause('画面已变化，已放弃旧建议。');
        if (!choice) return pause('没有找到可以确认的归档按钮。');
        const { target, point } = choice;
        if (before.archived.includes(target)) return pause('检测到重复操作，已拦截。');
        if (!allowed.includes(target) || !validHit(point, before.order, target)) {
          return pause('建议与任务顺序或目标位置不符，已拦截。');
        }
        const ready = await review.propose(target, () => point);
        if (token !== sequence) return;
        if (!ready) return pause('无法确认当前画面，请重新规划。');
        ticket = { token, target, point };
        report('approval', '下一步 · 归档「' + letters[target] + '」。本次确认仅对这一封有效，30 秒后失效。');
      } catch {
        if (token === sequence) pause('未取得有效定位，请检查模型配置。');
      }
    }
    return {
      start(goal, provider) {
        if (phase !== 'idle') return;
        first = archiveGoal(goal);
        if (!first) return report('idle', '目前只支持归档两封模拟邮件，请选择下方示例。');
        plan = provider;
        return step();
      },
      approve(token) {
        if (phase !== 'approval' || token !== ticket?.token) return;
        const { target } = ticket;
        ticket = null;
        const before = app.read();
        const after = review.approve(target);
        if (!after) {
          const current = app.read();
          if (!current.consistent || current.pixels !== before.pixels ||
              current.archived.join() !== before.archived.join()) {
            invalidate();
            return report('blocked', '点击结果异常，已停止。请重置后重试。');
          }
          return pause('本步未验证成功，未自动重试。');
        }
        return step();
      },
      resume() { if (phase === 'paused') return step(); },
      expire(token) {
        if (phase === 'approval' && token === ticket?.token) pause('建议已过期，请重新规划。');
      },
      swap() {
        stop();
        app.swap();
      },
      reset() {
        invalidate();
        app.reset();
        attempts = 0;
        plan = undefined;
        report('idle', '');
      },
      stop, dispose: invalidate,
    };
  }

  function ArchiveLab({ submit, back }) {
    const canvas = useRef(null);
    const runner = useRef(null);
    const [goal, setGoal] = useState('把产品周报和设计评审两封邮件都归档');
    const [state, setState] = useState({ phase: 'idle', attempts: 0, completed: [] });
    const [armed, setArmed] = useState(null);
    const { phase, completed, attempts, ticket } = state;
    const idle = phase === 'idle';
    useLayoutEffect(() => {
      const box = inbox(canvas.current);
      const run = createArchiveRun(box, setState);
      runner.current = run;
      const escape = event => { if (event.key === 'Escape') run.stop(); };
      const hide = () => { if (document.hidden) run.stop(); };
      document.addEventListener('keydown', escape);
      document.addEventListener('visibilitychange', hide);
      window.addEventListener('pagehide', run.stop);
      return () => {
        run.dispose();
        box.dispose();
        document.removeEventListener('keydown', escape);
        document.removeEventListener('visibilitychange', hide);
        window.removeEventListener('pagehide', run.stop);
      };
    }, []);
    useLayoutEffect(() => {
      if (!ticket) return;
      // A double click on the last approval must not accept the next one.
      const delay = setTimeout(() => setArmed(ticket.token), 600);
      const timer = setTimeout(() => runner.current.expire(ticket.token), validity);
      return () => { clearTimeout(delay); clearTimeout(timer); };
    }, [ticket]);

    const local = (view, allowed) => {
      const target = view.order.find(id => allowed.includes(id));
      return { target, point: { x: 680, y: rowTop(view.order.indexOf(target)) + 54 } };
    };
    const remote = async (view, allowed) => readChoice(await submit(
      allowed.map(i => letters[i]).join(' '), view.pixels.split(',')[1], 'plan'));
    return h('div', { className: 'sdk-content' },
      h('header', null, h(Icon, { size: 30 }), h('strong', null, '多步归档'), h('small', null, '仅限模拟收件箱')),
      h('div', { className: 'sdk-media' },
        h('canvas', { ref: canvas, width: labWidth, height: labHeight, 'aria-label': '云帆模拟收件箱' }),
        ticket && h('span', { className: 'sdk-point', style: {
          left: 100 * ticket.point.x / labWidth + '%', top: 100 * ticket.point.y / labHeight + '%',
        } })),
      h('div', { className: 'sdk-watch' },
        h('div', { className: 'sdk-row' }, h('strong', null, '已归档 ' + completed.length + ' / 2'),
          h('small', null, '已规划 ' + attempts + ' / ' + planLimit + ' 次')),
        letters.map((name, id) => h('div', { className: 'sdk-row', key: name },
          h('span', null, name), h('small', null, completed.includes(id) ? '✓ 已归档' :
            ticket?.target === id ? '待确认' : '待处理')))),
      idle ? h('label', null, '模拟任务', h('input', { value: goal, maxLength: 80,
        onChange: event => setGoal(event.target.value) })) : h('strong', null, goal),
      idle && h('div', { className: 'sdk-row' },
        button('自动排序', () => setGoal('归档两封邮件')),
        button('周报优先', () => setGoal('先归档产品周报，再归档设计评审')),
        button('评审优先', () => setGoal('先归档设计评审，再归档产品周报'))),
      state.text && h('div', { className: 'sdk-message', role: phase === 'blocked' ? 'alert' : 'status' }, state.text),
      h('div', { className: 'sdk-row', key: phase + attempts },
        idle && button('本地运行', () => runner.current.start(goal, local), true, !goal.trim()),
        idle && button('DeepSeek 运行', () => runner.current.start(goal, remote), false, !goal.trim()),
        ticket && button('确认本步', () => runner.current.approve(ticket.token), true, armed !== ticket.token),
        (phase === 'approval' || phase === 'planning') && button('暂停任务', () => runner.current.stop()),
        phase === 'paused' && button('重新规划', () => runner.current.resume(), true)),
      h('small', { className: 'sdk-note' }, '本地运行使用预设坐标。DeepSeek 运行会发送模拟图和待办标题，每步确认后自动规划下一步。最多 3 次规划、6 次模型调用，可能计费。'),
      h('div', { className: 'sdk-row' },
        button('交换顺序', () => runner.current.swap()),
        button('重置任务', () => runner.current.reset()),
        button('返回窗口定位', back)));
  }

  function ClickLab({ submit, back }) {
    const canvas = useRef(null);
    const app = useRef(null);
    const review = useRef(null);
    const [target, setTarget] = useState(0);
    const [state, setState] = useState({});
    useLayoutEffect(() => {
      const box = inbox(canvas.current);
      app.current = box;
      const controller = createReview(box, setState);
      review.current = controller;
      const key = e => { if (e.key === 'Escape') controller.cancel(); };
      const hide = () => { if (document.hidden) controller.cancel(); };
      document.addEventListener('keydown', key);
      document.addEventListener('visibilitychange', hide);
      window.addEventListener('pagehide', controller.cancel);
      return () => {
        controller.dispose();
        box.dispose();
        document.removeEventListener('keydown', key);
        document.removeEventListener('visibilitychange', hide);
        window.removeEventListener('pagehide', controller.cancel);
      };
    }, []);
    useLayoutEffect(() => {
      if (!state.point) return;
      const timer = setTimeout(review.current.cancel, validity);
      return () => clearTimeout(timer);
    }, [state.point]);

    const change = action => {
      setState({});
      review.current.cancel();
      action();
    };
    const local = () => review.current.propose(target, before =>
      ({ x: 680, y: rowTop(before.order.indexOf(target)) + 54 }));
    const remote = () => review.current.propose(target, async before =>
      readLabPoint(await submit(letters[target], before.pixels.split(',')[1], 'demo')));
    const point = state.point;
    const waiting = Boolean(state.busy || point);
    return h('div', { className: 'sdk-content' },
      h('header', null, h(Icon, { size: 30 }), h('strong', null, '模拟点击'), h('small', null, '仅限模拟收件箱')),
      h('div', { className: 'sdk-media' },
        h('canvas', { ref: canvas, width: labWidth, height: labHeight, 'aria-label': '云帆模拟收件箱' }),
        point && h('span', { className: 'sdk-point', style: {
          left: 100 * point.x / labWidth + '%', top: 100 * point.y / labHeight + '%',
        } })),
      h('div', { className: 'sdk-row' },
        h('strong', null, '任务 · 归档「' + letters[target] + '」'),
        button('更换目标', () => change(() => setTarget(1 - target))),
        button('交换顺序', () => change(() => app.current.swap()))),
      state.text && h('div', { role: state.error ? 'alert' : 'status', className: 'sdk-message' }, state.text),
      waiting
        ? h('div', { className: 'sdk-row', key: 'approval' },
          point && button('确认模拟点击', () => review.current.approve(target), true),
          button('取消', review.current.cancel))
        : h('div', { className: 'sdk-row' },
          button('本地演练', local, true), button('让 DeepSeek 定位', remote)),
      h('small', { className: 'sdk-note' },
        '本地演练使用预设坐标。DeepSeek 定位会发送上方模拟图和目标，最多调用两次，可能计费。确认后只在模拟图内点击一次。'),
      h('div', { className: 'sdk-row' },
        button('重置收件箱', () => change(() => app.current.reset())),
        button('返回窗口定位', back)));
  }

  const sampleForm = '昵称=青禾；场次=周六上午；材料=布料；接收提醒=是；注意事项=打开';

  function FormEditor({ layout, setLayout, edit, goal }) {
    const pick = (id, label) => h('button', { type: 'button', 'aria-pressed': layout === id,
      className: layout === id ? 'sdk-primary' : '', onClick: () => {
        setLayout(id); edit(id === 'example' ? sampleForm : '');
      } }, label);
    return h('div', { className: 'sdk-watch' },
      h('div', { className: 'sdk-row' }, h('strong', null, '填写要求'),
        h('div', { className: 'sdk-row' }, pick('example', '体验报名'), pick('sheet', '自备表单'))),
      layout === 'sheet' && h('small', null, '使用宿主预设的 SKYDIVEKIT_PAGE。仅用可信、无敏感信息的静态示例。'),
      h('textarea', { value: goal, rows: 3, 'aria-label': '填写要求', maxLength: 320,
        placeholder: '字段=内容，每行一项或用分号分隔', onChange: e => edit(e.target.value) }),
      h('small', null, '最多 6 项。选项填写页面原文，复选框填“是”或“否”，预览按钮填“打开”。'));
  }

  function FormReview({ rows }) {
    return h('div', { className: 'sdk-fields', 'aria-label': '字段核对' },
      ...rows.map(row => h('div', { key: row.label, className: 'sdk-field' },
        row.verified ? h('b', { 'aria-label': '已核对' }, '✓') : h('small', null, '○'),
        h('span', null, row.key === row.label ? row.label : row.key + ' → ' + row.label),
        h('strong', null, row.value))));
  }

  function tourCommand(raw, titles, current) {
    if (typeof raw !== 'string' || raw.length > 80 || /[\p{Cc}\p{Cf}]/u.test(raw)) return null;
    const text = raw.replace(/[\s《》。，,！!]/gu, '').replace(/^请|^請/u, '');
    if (/^(停止|结束|結束)(对话|對話|逛馆|逛館)?$/u.test(text)) return { stop: true };
    // This correction is scoped to a complete search in the two-topic
    // offline catalog. It never changes a filename, book title or free text.
    const search = /^(?:搜索|收索|搜尋|搜一下|查找)(星空|新空|潮汐)$/u.exec(text);
    if (search) {
      const topic = search[1] === '新空' ? '星空' : search[1];
      return { task: '搜索' + topic, correction: topic === search[1] ? '' : '听到“新空”，按馆藏主题“星空”搜索' };
    }
    const open = /^(?:打开|打開|查看|看看)(.+?)(?:的?详情|的?詳情)?$/u.exec(text);
    if (!open) return null;
    const ordinal = { 第一本: 0, 第1本: 0, 第二本: 1, 第2本: 1 };
    let index = Object.hasOwn(ordinal, open[1]) ? ordinal[open[1]] : titles.indexOf(open[1]);
    if (current >= 0) {
      if (open[1] === '下一本') index = current + 1;
      if (open[1] === '上一本') index = current - 1;
      if (/^(刚才|剛才)那本(?:书|書)?$/u.test(open[1])) index = current;
    }
    if (!titles[index]) return null;
    return { task: '查看《' + titles[index] + '》详情', index };
  }

  // Existing host-side tickets and fresh-page checks still run on every
  // step. The tour cannot enter the save, custom page or live model paths.
  async function browseTour(call, task, preview) {
    let frame = await call('local tour ' + task);
    const history = [];
    for (let step = 0; step <= 3; step++) {
      if (frame.step !== step || !frame.png) throw Error('stale frame');
      preview(frame.png, history.slice());
      if (frame.done && frame.tour) return frame.tour;
      if (step === 3 || frame.correction) break;
      const plan = await call('plan-' + step);
      if (plan.step !== step || !/^[a-f0-9-]{36}$/.test(plan.token) || !(plan.validMs > 0) ||
          !['type', 'click'].includes(plan.action?.kind)) throw Error('invalid ticket');
      frame = await call('go-' + plan.token);
      history.push(frame.last);
    }
    throw Error('unverified tour');
  }

  function VoiceLibrary({ web, back }) {
    const session = useRef(null);
    const [state, setState] = useState({ phase: '准备就绪' });
    const [aloud, setAloud] = useState(false);
    const [unavailable, setUnavailable] = useState(false);
    useLayoutEffect(() => {
      window.speechSynthesis?.getVoices();
      const stop = () => session.current?.finish('语音逛馆已停止');
      const escape = e => { if (e.key === 'Escape') stop(); };
      const hide = () => { if (document.hidden) stop(); };
      document.addEventListener('keydown', escape);
      document.addEventListener('visibilitychange', hide);
      window.addEventListener('pagehide', stop);
      return () => {
        session.current?.finish();
        document.removeEventListener('keydown', escape);
        document.removeEventListener('visibilitychange', hide);
        window.removeEventListener('pagehide', stop);
      };
    }, []);

    function start() {
      if (session.current || document.hidden) return;
      let turns = 0, titles = [], current = -1, pending, closed = false;
      const speaker = aloud ? localSpeaker(window.speechSynthesis, window.SpeechSynthesisUtterance,
        () => setUnavailable(true)) : null;
      setUnavailable(false);
      setState({ running: true, phase: '正在连接本机语音', turns });
      const update = patch => { if (!closed) setState(old => ({ ...old, ...patch })); };
      function cancel() {
        speaker?.stop();
        const old = pending;
        pending = null;
        if (!old) return;
        old.controller.abort();
        if (old.sent) void web(old.id, 'stop').catch(() => {});
      }
      function finish(phase) {
        if (closed) return;
        closed = true;
        session.current = null;
        clearTimeout(timer);
        cancel();
        close();
        if (phase) setState({ phase });
      }
      function begin() {
        if (closed) return;
        cancel();
        update({ phase: '正在听' });
      }
      async function utterance(audio) {
        if (closed || turns >= 6) return;
        const run = pending = { id: crypto.randomUUID(), controller: new AbortController() };
        turns++;
        if (turns === 6) close();
        update({ phase: '正在本机识别', turns, correction: '' });
        const valid = () => !closed && !document.hidden && pending === run;
        async function call(command) {
          if (!valid()) throw Error('stopped');
          run.sent = true;
          const reply = await web(run.id, command);
          if (!valid() || reply.kind !== 'success') throw Error('failed');
          return JSON.parse(reply.text);
        }
        try {
          const signal = AbortSignal.any([run.controller.signal, AbortSignal.timeout(12000)]);
          const { text } = await voiceCall('library', signal, audio);
          if (!valid()) return;
          const intent = tourCommand(text, titles, current);
          if (intent?.stop) return finish('已收到停止指令');
          if (!intent) {
            pending = null;
            const heard = typeof text === 'string' && text.trim() ? '听到「' + text.trim().slice(0, 80) + '」，' : '';
            return update({ phase: heard + '未找到对应书目或口令，未执行' });
          }
          const target = titles[intent.index];
          if (!target) { titles = []; current = -1; }
          update({ phase: '正在浏览 · ' + intent.task, history: [], png: null, correction: intent.correction });
          const info = await browseTour(call, intent.task, (png, history) => {
            if (valid()) update({ png, history });
          });
          if (!valid()) return;
          if (target) {
            if (info.title !== target) throw Error('wrong detail');
            current = intent.index;
          } else {
            if (info.titles?.length !== 2 || new Set(info.titles).size !== 2 ||
                !info.titles.every(t => typeof t === 'string' && /^[\p{L}]{1,32}$/u.test(t))) throw Error('bad results');
            titles = info.titles;
          }
          pending = null;
          const phase = target ? '正在查看《' + target + '》' : '找到两本书 · ' + titles.join('、');
          update({ phase });
          speaker?.say(phase);
        } catch {
          if (pending === run) finish('任务未通过核对，请检查本机语音服务和独立浏览器配置。');
        }
      }
      const timer = setTimeout(() => finish('已到 60 秒上限'), 60000);
      const close = connectMic({ begin, utterance, publish: phase => update({ phase }), finish });
      session.current = { finish };
    }

    return h('div', { className: 'sdk-content' },
      h('header', null, h(Icon, { size: 30 }), h('strong', null, '语音逛馆'),
        h('small', null, '独立浏览器 · 本地执行')),
      h('div', { className: 'sdk-watch' },
        h('strong', null, '说“搜索星空”或“搜索潮汐”'),
        h('div', null, '找到书目后，可以说“打开第一本”“打开下一本”或“打开上一本”。'),
        h('small', null, '只自动搜索和打开内置资料库详情。不开启屏幕共享，不收藏，不调用云端模型。DSH 可能保存任务和页面截图。'),
        state.running ? h('small', null, state.turns === 6 ? '麦克风已关闭，已到六段上限。' :
          '已识别 ' + state.turns + ' / 6 段 · 说“停止逛馆”或按 Esc 结束') :
          h('label', { className: 'sdk-consent' }, h('input', { type: 'checkbox', checked: aloud,
            onChange: e => setAloud(e.target.checked) }), '本机中文播报书名')),
      state.png && h('div', { className: 'sdk-media' }, h('img', { src: 'data:image/png;base64,' + state.png,
        alt: '语音逛馆当前页面' })),
      h('div', { role: 'status', className: 'sdk-message' }, state.phase),
      state.correction && h('small', null, state.correction),
      state.history?.length > 0 && h('small', null, state.history.join(' → ')),
      unavailable && h('small', null, '本机播报不可用，请查看文字。'),
      h('div', { className: 'sdk-row' },
        state.running ? button('停止逛馆', () => session.current?.finish('语音逛馆已停止')) :
          button('开启麦克风并自动查书', start, true),
        button('返回窗口定位', back)),
      h('small', null, '需启用 SKYDIVEKIT_BROWSER 和本机 voice.py。每次最多监听 60 秒，音频只在本机转写。'));
  }

  function NativeControls({ view, selected }) {
    const names = { button: '按钮', checkbox: '复选框', radio: '单选项', field: '输入框' };
    return h('div', { className: 'sdk-fields', 'aria-label': '原生控件列表' },
      ...view.controls.map(c => h('div', { key: c.ref, className: 'sdk-field',
        'aria-current': selected === c.ref ? 'true' : undefined,
        style: { padding: '7px 4px', background: selected === c.ref ? '#058d8126' : undefined } },
        h('b', null, c.ref), h('span', null, c.label),
        h('small', null, names[c.role] +
          (c.kind === 'type' ? c.filled ? ' · 已填写' : ' · 空白' :
           c.checked === undefined ? '' : c.checked ? ' · 已选中' : ' · 未选中')))),
      (view.up || view.down) && h('small', null, '纵向滚动位置 ' + Math.round(view.y * 100) + '%'));
  }

  function operatorIntent(raw) {
    if (typeof raw !== 'string' || raw.length > 180 || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(raw)) return;
    const line = raw.trim().replace(/[。.!！?？]+$/u, '').trim();
    const wake = /^(?:请帮我|請幫我)[\s，,、：:]*(.+)$/u.exec(line);
    const goal = (wake?.[1] || line).trim();
    if (/^(?:停止|结束|結束)(?:操作|监听|監聽)?$/u.test(goal)) return { mode: 'stop' };
    if (/^(?:暂停|暫停|取消|等一下|停一下|别动|別動)$/u.test(goal)) return { mode: 'pause' };
    const scroll = /^(?:向|往)?([上下])(?:滚动|滾動|滚|滾)$/u.exec(goal);
    if (scroll) return { mode: 'local', goal: '向' + scroll[1] + '滚动' };
    if (wake && goal.length <= 160 && /[\p{L}\p{N}]/u.test(goal)) return { mode: 'plan', goal };
  }

  // Speech can propose a new task but never redeem a review token.
  function operatorMic({ transcribe, interrupt, submit, end, publish, visible = () => !document.hidden }) {
    let pending, closed = false, turns = 0, goals = 0;
    const stop = () => {
      closed = true;
      pending?.abort();
    };
    function finish(reason) {
      if (closed) return;
      stop();
      end(reason);
    }
    function begin() {
      if (closed || !visible()) return;
      pending?.abort();
      pending = null;
      interrupt();
      publish('正在听');
    }
    async function utterance(audio) {
      if (closed || !visible()) return;
      if (++turns > 6) return finish('已到六段语音上限。');
      const task = pending = new AbortController();
      const valid = () => !closed && visible() && pending === task;
      publish('正在本机识别');
      try {
        const intent = operatorIntent(await transcribe(audio, task.signal));
        if (!valid()) return;
        if (!intent) return publish('未发送。请用“请帮我”开头');
        if (intent.mode === 'stop') return finish('已收到停止指令。');
        if (intent.mode === 'pause') return publish('已暂停，继续聆听');
        if (intent.mode === 'plan' && ++goals > 3) return finish('已到三个语音目标上限。');
        publish('正在聆听');
        submit(intent.mode, intent.goal);
      } catch {
        if (valid()) publish('本机识别失败，请再说一次');
      }
    }
    return { begin, utterance, finish, stop, publish: msg => { if (!closed) publish(msg); } };
  }

  function Operator({ web, back }) {
    const active = useRef(null);
    const [ui, show] = useState({});
    const [goal, edit] = useState('');
    const [consent, allow] = useState(false);
    const [listening, listen] = useState('');
    const [phase, setPhase] = useState('');
    function stopMic(s) {
      s.mic?.stop();
      s.mic = null;
      clearTimeout(s.micTimer);
      s.disconnect?.();
      s.disconnect = null;
      s.speaker?.stop();
      s.speaker = null;
    }
    function startMic() {
      const s = active.current;
      if (!s?.frame || s.mic || s.voice || s.busy || s.token || document.hidden) return;
      allow(false);
      setPhase('正在连接本机语音');
      s.speaker = localSpeaker(window.speechSynthesis, window.SpeechSynthesisUtterance,
        () => { if (active.current === s && s.mic) setPhase('正在聆听 · 播报不可用'); });
      const mic = s.mic = operatorMic({
        transcribe: async (audio, signal) => (await voiceCall('dialogue',
          AbortSignal.any([signal, AbortSignal.timeout(12000)]), audio)).text,
        interrupt: () => pause(true),
        submit: (mode, text) => {
          if (active.current !== s || !s.mic) return;
          edit(text);
          void step(mode, text, s.mic);
        },
        end: message => { if (active.current === s) close(message); },
        publish: setPhase,
      });
      s.disconnect = connectMic(mic);
      s.micTimer = setTimeout(() => mic.finish('连续语音已到 60 秒。'), 60000);
    }
    function close(message) {
      const s = active.current;
      active.current = null;
      if (s) {
        clearTimeout(s.timer);
        stopMic(s);
        s.voice?.stop();
        void web(s.id, 'ctrl-close').catch(() => {});
      }
      if (message) {
        show({ message });
        setPhase('');
        allow(false);
        listen('');
      }
    }
    useLayoutEffect(() => {
      window.speechSynthesis?.getVoices();
      const escape = e => { if (e.key === 'Escape') close('已结束操作。'); };
      const hide = () => { if (document.hidden) close('已隐藏，操作会话已结束。'); };
      const exit = () => close();
      document.addEventListener('keydown', escape);
      document.addEventListener('visibilitychange', hide);
      window.addEventListener('pagehide', exit);
      return () => {
        document.removeEventListener('keydown', escape);
        document.removeEventListener('visibilitychange', hide);
        window.removeEventListener('pagehide', exit);
        exit();
      };
    }, []);
    function pause(keepMic = false) {
      const s = active.current;
      if (!s) return;
      s.speaker?.stop();
      if (keepMic !== true) {
        stopMic(s);
        setPhase('');
      }
      s.epoch++;
      s.voice?.stop();
      s.voice = null;
      listen('');
      s.busy = false;
      s.token = null;
      allow(false);
      s.paused = web(s.id, 'ctrl-pause').catch(() => null);
      show({ ...s.frame, message: '已打断。已执行的操作保留，可刷新或换一条指令。' });
    }
    function speak() {
      const s = active.current;
      if (!s || s.voice || document.hidden) return;
      pause();
      const epoch = s.epoch;
      listen('正在连接');
      s.voice = dictate(listen, (message, text) => {
        if (active.current !== s || epoch !== s.epoch) return;
        s.voice = null;
        listen('');
        if (text && text.length <= 160) edit(text);
        show({ ...s.frame, message: text?.length > 160 ? '请精简到 160 字以内。' : message });
      });
    }
    async function step(which, shortcut, mic) {
      if (document.hidden) return;
      const opening = which === 'open' || which === 'mac' || which === 'trial';
      if (opening) {
        if (active.current) return;
        if (which === 'trial') edit('展开设置，将标签名称填写为北京，然后勾选显示预览。看到已填写和已选中就报告完成。');
        const fresh = active.current = { id: crypto.randomUUID(), epoch: 0 };
        fresh.timer = setTimeout(() => close('已到五分钟上限。'), 300000);
      }
      const s = active.current;
      if (!s || s.busy || s.voice || (mic && mic !== s.mic) ||
          (which === 'plan' && !consent && !mic)) return;
      if (which === 'run' && (!s.token || s.token !== ui.token)) return;
      const epoch = ++s.epoch;
      const current = () => active.current === s && epoch === s.epoch && !document.hidden;
      s.busy = true;
      allow(false);
      async function call(cmd, image) {
        if (!current()) throw Error('cancelled');
        const result = await web(s.id, 'ctrl-' + cmd, image);
        if (!current()) throw Error('cancelled');
        if (result.kind !== 'success') {
          s.error = result.text;
          throw Error('rejected');
        }
        return JSON.parse(result.text);
      }
      try {
        s.error = '';
        const token = s.token;
        s.token = null;
        const planning = which === 'plan' || which === 'local';
        if (planning) s.goal = shortcut || goal.trim();
        show({ ...s.frame, busy: true, message: which === 'trial' ? '正在本机编译并打开试用窗口…' :
          which === 'mac' ? '正在核对指定的原生窗口…' :
          which === 'open' ? '正在打开独立浏览器…' :
          which === 'plan' ? 'DeepSeek 正在查看当前状态…' : '正在核对状态和目标…' });
        if (s.paused) await s.paused;
        if (mic) {
          const fresh = await call('view');
          if (!current()) return;
          s.frame = fresh;
        }
        let next = planning
          ? await call(which + '-' + s.frame.frame + ' ' + s.goal, which === 'plan' ? s.frame.png : undefined)
          : await call(which === 'run' ? 'run-' + token : which);
        if (!current()) return;
        if (next.frame) {
          s.frame = next;
          if (!next.more) {
            const label = next.nativeView ? '控件状态' : '画面';
            if (which === 'run') s.speaker?.say(next.message ? '请检查当前状态。' : '操作已执行。');
            show({ ...next, message: next.message || (which === 'run' ? '已执行，' + label + '已更新。' : '已读取当前' + label + '。') });
            return;
          }
          show({ ...next, busy: true, message: '已更新状态，DeepSeek 正在检查结果…' });
          next = await call('next-' + next.frame, next.png);
        }
        if (!current()) return;
        if (next.done) {
          show({ ...s.frame, message: next.message });
          s.speaker?.say(next.message?.startsWith('DeepSeek ·') ? '规划结束，请查看结果。' : '请查看提示。');
          return;
        }
        if (!next.token || !next.review) throw Error('missing review');
        s.token = next.token;
        show({ ...s.frame, ...next, message: '请核对本步操作，30 秒内有效。' });
      } catch {
        if (!current()) return;
        if (!s.frame) return close(s.error || '无法打开浏览器。');
        s.paused = web(s.id, 'ctrl-pause').catch(() => null);
        show({ ...s.frame, message: s.error || '未收到有效回复，请刷新并核对页面。' });
      } finally {
        if (current()) s.busy = false;
      }
    }
    const locked = ui.busy || !!ui.review;
    const idle = !locked && !listening && !phase;
    const marker = ui.review;
    return h('div', { className: 'sdk-content' },
      h('header', null, h(Icon, { size: 30 }), h('strong', null, '通用操作'),
        h('small', null, ui.nativeView ? 'macOS · 逐步确认' : '逐步确认')),
      !ui.frame && !ui.busy && h('div', { className: 'sdk-watch' },
        h('strong', null, '快速试用'),
        h('small', null, '用自带的 Mac 窗口试试点击、输入和勾选。只在本机编译演示程序，无需辅助功能权限。'),
        button('试用 Mac 窗口', () => step('trial'), true),
        h('strong', null, '已配置的原生窗口'),
        h('small', null, '只连接宿主预先指定的窗口或 AppKit 演示。DSH 会接收控件名称和状态，不截屏。请避开私人内容。'),
        button('连接原生窗口', () => step('mac')),
        h('strong', null, '独立 Chrome'),
        h('small', null, '在独立浏览器打开宿主配置的可信页面，运行原网页脚本。请勿登录或使用敏感页面。DSH 可能记录截图和输入。'),
        button('打开操作会话', () => step('open'), true)),
      ui.frame && h('div', { className: 'sdk-watch' },
        h('div', { className: 'sdk-row' }, h('strong', null, ui.origin),
          h('small', null, '已执行 ' + ui.history.length + ' 步')),
        ui.history.length > 0 && h('small', null, ui.history.join(' → ')),
        ui.nativeView ? h(NativeControls, { view: ui.nativeView, selected: marker?.ref }) :
        h('div', { className: 'sdk-media' },
          h('img', { alt: '操作会话当前画面', src: 'data:image/png;base64,' + ui.png }),
          marker?.x !== undefined && h('span', { className: 'sdk-point',
            style: { left: marker.x / 9.6 + '%', top: marker.y / 6 + '%' } }))),
      ui.message && h('div', { className: 'sdk-message', role: 'status' }, ui.message),
      marker && h('div', { className: 'sdk-watch' },
        h('strong', null, marker.label),
        ui.nativeView && h('small', null, '请让目标完整可见。执行会更改目标应用，打断无法撤回已提交的操作。'),
        button('确认执行本步', () => step('run'), true)),
      ui.frame && h('div', { className: 'sdk-watch' },
        h('div', { className: 'sdk-row' },
          locked && button('打断并改口', pause),
          phase ? button('关闭连续语音', () => pause()) :
            listening ? button('取消语音', pause) : button(locked ? '打断并说话' : '语音输入', speak),
          listening === '正在听' && button('说完了', () => active.current?.voice?.recognize()),
          listening && h('small', null, listening),
          idle && button(ui.nativeView ? '刷新控件' : '刷新画面', () => step('view'))),
        phase && h('div', { className: 'sdk-message' },
          h('strong', null, '连续语音 · ' + phase),
          h('div', null, '说“请帮我…”提出新目标。开口即打断，执行仍需点击确认。说“停止”结束。')),
        h('label', null, '操作指令', h('input', { value: goal, disabled: !idle, maxLength: 160,
          placeholder: '说出目标，或输入本地指令',
          onChange: e => { edit(e.target.value); allow(false); } })),
        idle && h('div', { className: 'sdk-row' },
          button('向上滚动', () => step('local', '向上滚动')),
          button('向下滚动', () => step('local', '向下滚动')),
          button('本地解析', () => step('local'), false, !goal.trim())),
        idle && h('small', null, '本地指令支持“点击 名称”“填写 名称=文字”和上下滚动。语音由本机转写，只填入指令。'),
        idle && h('label', { className: 'sdk-consent' },
          h('input', { type: 'checkbox', checked: consent, disabled: !goal.trim(), onChange: e => allow(e.target.checked) }),
          ui.nativeView ? '同意将本次目标、控件名称和状态、操作记录发给 DeepSeek' :
            '同意将本次目标、逐步截图、控件和操作记录发给 DeepSeek'),
        idle && button('DeepSeek 规划', () => step('plan'), true, !goal.trim() || !consent),
        idle && h('details', null, h('summary', null, '连续语音操作 · 60 秒'),
          h('p', null, '麦克风在本机转写，建议戴耳机。上下滚动、暂停和停止在本机处理。以“请帮我”开头会自动发送目标、' +
            (ui.nativeView ? '控件名称和状态' : '逐步截图和控件') +
            '及操作记录给 DeepSeek，可能计费。最多 6 段语音、3 个模型目标。每步须点击确认，本机播报结果提示。'),
          button('同意并开启连续语音', startMic, true))),
      h('div', { className: 'sdk-row' },
        (ui.busy || ui.frame) && button('结束操作', () => close('已结束操作。')),
        button('返回窗口定位', back)),
      h('small', null, '每个目标最多 6 步、7 次模型请求，可能计费。确认后会执行本步并重新读取状态。Esc 结束，无法撤销已执行的操作。'));
  }

  function Explorer({ web, back }) {
    const active = useRef(null);
    const mic = useRef(null);
    const [listening, listen] = useState('');
    const [site, setSite] = useState('guide');
    const [address, setAddress] = useState('');
    const online = site === 'public';
    const missing = online && !address.trim();
    const [question, edit] = useState('周日的星空摄影课在哪里集合？');
    const [consent, allow] = useState(false);
    const [view, display] = useState({});
    function stop(message) {
      mic.current?.stop();
      mic.current = null;
      const run = active.current;
      active.current = null;
      if (run) {
        clearTimeout(run.timer);
        void web(run.id, 'stop').catch(() => {});
      }
      if (message) {
        listen('');
        allow(false);
        display({ message });
      }
    }
    useLayoutEffect(() => {
      const escape = e => { if (e.key === 'Escape') stop('已停止。'); };
      const hide = () => { if (document.hidden) stop('页面已隐藏，已停止。'); };
      const close = () => stop();
      document.addEventListener('keydown', escape);
      document.addEventListener('visibilitychange', hide);
      window.addEventListener('pagehide', close);
      return () => {
        document.removeEventListener('keydown', escape);
        document.removeEventListener('visibilitychange', hide);
        window.removeEventListener('pagehide', close);
        close();
      };
    }, []);

    function dictateQuestion() {
      if (mic.current || active.current || document.hidden) return;
      allow(false);
      listen('正在连接');
      mic.current = dictate(listen, (message, text) => {
        mic.current = null;
        listen('');
        if (text && text.length <= 100) edit(text);
        display({ message: text?.length > 100 ? '问题超过 100 字，请精简。' : message });
      });
    }
    async function advance(run, ref) {
      if (!run || run.busy || active.current !== run || document.hidden) return;
      run.busy = true;
      const current = () => active.current === run && !document.hidden;
      async function call(command, data) {
        if (!current()) throw Error('stopped');
        const reply = await web(run.id, command, data);
        if (!current()) throw Error('stopped');
        if (reply.kind !== 'success') {
          run.error = reply.text;
          throw Error('rejected');
        }
        return JSON.parse(reply.text);
      }
      const show = (message, extra) => display({ ...run.frame, message, live: run.live,
        running: true, calls: run.calls, history: [...run.history], ...extra });
      try {
        if (!run.frame) {
          show('正在启动独立浏览器…');
          run.frame = await call((run.live ? 'live ' : 'local ') + site + ' ' +
            (online ? address.trim() + ' ' : '') + run.question);
        }
        while (current()) {
          const frame = run.frame;
          if (frame.step !== run.history.length || !frame.png || !frame.navigation || frame.step > 6) throw Error('state');
          if (!run.live && !ref) {
            show(frame.navigation.actions.length ? '选择当前画面的操作，不调用模型。' : '没有更多操作。', { manual: true });
            return;
          }
          if (run.live) run.calls++;
          show(run.live ? '正在根据当前画面选择下一步…' : '正在核对目标…');
          const next = await call(run.live ? 'plan-' + frame.step : 'pick-' + frame.step + '-' + ref,
            run.live ? frame.png : undefined);
          if (!current()) return;
          if (next.step !== frame.step) throw Error('stale');
          if (next.done) {
            clearTimeout(run.timer);
            active.current = null;
            show(next.stopped ? '未找到足够的可见证据，已停止。' : '已在当前页面核对答案原文。',
              { running: false, answer: next.answer, evidence: next.evidence });
            return;
          }
          const choice = frame.navigation.actions.find(item => item.ref === next.action?.ref);
          if (!choice || !next.token || !(next.validMs > 0) || next.label !== choice.label) throw Error('invalid ticket');
          show('下一步 · ' + next.label, { choice });
          if (run.live) await new Promise(resolve => setTimeout(resolve, 450));
          run.frame = await call('go-' + next.token);
          run.history.push(next.label);
          ref = null;
        }
      } catch {
        if (active.current === run) stop(run.error || '寻答未完成，已关闭独立浏览器。');
      } finally {
        run.busy = false;
      }
    }
    function start(live) {
      if (active.current || mic.current || document.hidden || missing || (live && (!question.trim() || !consent))) return;
      if (online && /\s/u.test(address.trim())) return stop('网址不能包含空格。');
      const run = { id: crypto.randomUUID(), question: question.trim() || '手动浏览', history: [], calls: 0, live };
      active.current = run;
      allow(false);
      run.timer = setTimeout(() => stop('已到三分钟上限。'), 180000);
      void advance(run);
    }
    function select(value) {
      setSite(value);
      allow(false);
      edit(value === 'guide' ? '周日的星空摄影课在哪里集合？' : '');
      display({});
    }
    const { navigation, history, choice, running } = view;
    return h('div', { className: 'sdk-content' },
      h('header', null, h(Icon, { size: 30 }), h('strong', null, '网页寻答'), h('small', null, online ? '公开网页 · 只读阅读版' : '独立 Chrome · 离线站点')),
      !running && !view.answer && h('div', { className: 'sdk-watch' },
        h('div', { className: 'sdk-row' },
          button('青屿自然中心', () => select('guide'), site === 'guide', !!listening),
          button('自备站点', () => select('provided'), site === 'provided', !!listening),
          button('公开网页', () => select('public'), online, !!listening)),
        online && h('label', null, '起始网址', h('input', { value: address, maxLength: 216, disabled: !!listening,
          placeholder: 'https://docs.python.org/zh-cn/3/tutorial/', autoComplete: 'off', spellCheck: false,
          onChange: e => { setAddress(e.target.value); allow(false); display({}); } })),
        online && h('small', null, '仅限 SKYDIVEKIT_PUBLIC_SITES 允许的公开文档目录。手动和自动浏览都会联网读取网页，站点可看到访问记录。请勿输入私人链接。'),
        site === 'provided' && h('small', null, '使用宿主配置的 SKYDIVEKIT_SITE。仅用可信且无隐私的静态网页。'),
        h('label', null, '想查什么？', h('input', { value: question, maxLength: 100, disabled: !!listening,
          placeholder: online ? '例如，教程第二章建议把哪个目录加入 Unix 搜索路径？' : '例如，周日的活动几点开始？',
          onChange: e => { edit(e.target.value); allow(false); display({}); } })),
        h('div', { className: 'sdk-row' }, listening ? h('small', null, listening) : button('语音输入', dictateQuestion),
          listening ? button('取消语音', () => stop('已取消录音。')) :
            button(online ? '联网手动浏览' : '本地浏览', () => start(false), false, missing)),
        h('small', null, '语音输入最多 8 秒，由本机 voice.py 转写。手动浏览不调用模型。DSH 可能记录页面和输入。'),
        h('label', { className: 'sdk-consent' },
          h('input', { type: 'checkbox', checked: consent, disabled: missing || !!listening || !question.trim(),
            onChange: e => allow(e.target.checked) }), '同意自动浏览并将问题、截图、可见文字和操作记录交给 DeepSeek'),
        button('DeepSeek 自动寻答', () => start(true), true, missing || !consent || !!listening || !question.trim())),
      navigation && h('div', { className: 'sdk-watch' },
        h('strong', null, view.goal),
        view.answer && h('strong', null, '回答 · ' + view.answer),
        view.answer && h('div', null, '页面原文「' + view.evidence + '」'),
        h('div', { className: 'sdk-row' }, h('small', { style: { overflowWrap: 'anywhere' } }, (online ? '来源 ' : '当前页面 ') + navigation.path),
          h('small', null, '已执行 ' + view.step + ' / 6 步 · 模型调用 ' + view.calls + ' 次')),
        history.length > 0 && h('small', null, history.join(' → '))),
      view.png && h('div', { className: 'sdk-media' },
        h('img', { src: 'data:image/png;base64,' + view.png, alt: '寻答当前页面' }),
        choice?.x !== undefined && h('span', { className: 'sdk-point',
          style: { left: choice.x / 8 + '%', top: choice.y / 4.8 + '%' } })),
      view.message && h('div', { className: 'sdk-message', role: 'status' }, view.message),
      view.manual && h('div', { className: 'sdk-row' }, ...navigation.actions.map(c =>
        h('button', { key: c.ref, type: 'button', onClick: () => advance(active.current, c.ref) }, c.label))),
      h('div', { className: 'sdk-row' },
        view.answer && button('再问一个问题', () => { display({}); edit(''); }, true),
        running && button('停止寻答', () => stop('已停止，独立浏览器已关闭。')),
        button('返回窗口定位', back)),
      h('small', null, '仅可打开站内链接、展开、滚动和返回。每轮最多 6 步、7 次模型调用，可能计费。按 Esc 停止。请对照原文核实回答。'));
  }

  function BrowserLab({ web, back, options = false, form = false }) {
    const active = useRef(null);
    const [view, show] = useState({ step: 0 });
    const [goal, setGoal] = useState(form ? sampleForm : options ? '深海声学' : '把《潮汐图谱》加入书架');
    const [layout, setLayout] = useState(form ? 'example' : 'table');
    const [on, setOn] = useState(true);
    const limit = form ? 12 : options ? 2 : 7;
    const title = form ? '表单填写' : options ? '控件识别' : '网页任务';
    const layouts = [['table', '表格', '深海声学'], ['cards', '折叠卡片', '鸟鸣辨识'], ['custom', '自备页面', '']];
    const edit = value => { setGoal(value); show({ step: 0 }); };
    const [divert, setDivert] = useState(false);
    const [armed, setArmed] = useState(null);
    const { ticket, png, step, message, error, busy } = view;
    function stop(reason) {
      const run = active.current;
      if (!run) return;
      active.current = null;
      clearTimeout(run.timer);
      void web(run.id, 'stop').catch(() => {});
      if (reason) show({ step: run.step, message: reason });
    }
    useLayoutEffect(() => {
      const escape = e => { if (e.key === 'Escape') stop('任务已停止。'); };
      const hide = () => { if (document.hidden) stop('页面已隐藏，任务已停止。'); };
      const leave = () => stop('任务已停止。');
      document.addEventListener('keydown', escape);
      document.addEventListener('visibilitychange', hide);
      window.addEventListener('pagehide', leave);
      return () => {
        stop();
        document.removeEventListener('keydown', escape);
        document.removeEventListener('visibilitychange', hide);
        window.removeEventListener('pagehide', leave);
      };
    }, []);
    useLayoutEffect(() => {
      if (!ticket) return;
      const delay = setTimeout(() => setArmed(ticket.token), 600);
      return () => clearTimeout(delay);
    }, [ticket]);

    async function advance(run, cmd) {
      const request = async (command, image) => {
        const reply = await web(run.id, command, image);
        if (active.current !== run) throw Error('stopped');
        if (reply.kind !== 'success') {
          run.error = reply.text;
          throw Error('rejected');
        }
        return JSON.parse(reply.text);
      };
      try {
        const frame = await request(cmd);
        if (active.current !== run) return;
        if (frame.step !== run.step + (cmd.startsWith('go-') ? 1 : 0) || !frame.png) throw Error('invalid state');
        run.step = frame.step;
        if (frame.last) run.history.push(frame.last);
        frame.history = [...run.history];
        if (frame.done) {
          active.current = null;
          return show({ ...frame, message: form ? '字段已全部核对，停在提交前。独立浏览器已关闭，未提交。' : frame.unchanged ? '目标已满足，没有重复点击，独立浏览器已关闭。' :
            '已验证目标「' + frame.goal + '」，独立浏览器已关闭。' });
        }
        show({ ...frame, busy: true, message: '正在检查当前页面，规划下一步…' });
        const next = await request('plan-' + frame.step, run.live && (!form || frame.step === 0) ? frame.png : undefined);
        if (active.current !== run) return;
        if (form && next.done) {
          active.current = null;
          return show({ ...frame, ...next, message: '所有字段已符合要求，没有重复操作，未提交。' });
        }
        if (form) frame.review = next.review;
        if (next.step !== frame.step || !next.token || !next.action || !(next.validMs > 0)) throw Error('invalid proposal');
        run.token = next.token;
        run.timer = setTimeout(() => stop('建议已过期，任务已停止。'), next.validMs);
        show({ ...frame, busy: true, ticket: next, message: '下一步 · ' + next.label + '。仅本次有效。' });
      } catch {
        if (active.current !== run) return;
        stop();
        show({ step: run.step, error: true, message: run.error || '无法验证网页任务，已停止。' });
      }
    }
    function start(live) {
      if (active.current || document.hidden || !goal.trim()) return;
      const run = { id: crypto.randomUUID(), live, step: 0, history: [] };
      active.current = run;
      show({ step: 0, busy: true, message: '正在启动独立浏览器…' });
      const mode = form ? layout : options ? layout + (on ? '-on' : '-off') : divert ? 'divert' : 'normal';
      void advance(run, (live ? 'live ' : 'local ') + mode + ' ' + (form ? goal.trim().replace(/\r?\n/gu, '；') : goal.trim()));
    }
    function approve() {
      const run = active.current;
      if (!run || !ticket || ticket.token !== run.token || armed !== ticket.token || document.hidden) return;
      run.token = null;
      clearTimeout(run.timer);
      show({ ...view, ticket: null, busy: true, message: '正在执行并核对页面变化…' });
      void advance(run, 'go-' + ticket.token);
    }
    const point = ticket?.action;
    return h('div', { className: 'sdk-content' },
      h('header', null, h(Icon, { size: 30 }), h('strong', null, title),
        h('small', null, form ? '离线预览 · 不提交' : options ? '独立 Chrome · 离线页面' : '独立 Chrome · 内置页面')),
      form && !busy && !view.done && h(FormEditor, { layout, setLayout, edit, goal }),
      !busy && options && h('div', { className: 'sdk-row' },
        ...layouts.map(([key, label, example]) => h('button', { type: 'button', key,
          className: layout === key ? 'sdk-primary' : '', 'aria-pressed': layout === key,
          onClick: () => { setLayout(key); setOn(true); edit(example); } }, label))),
      !busy && options && layout === 'custom' && h('small', null,
        '读取宿主预设的 SKYDIVEKIT_PAGE。仅使用可信、无隐私的静态示例，页面和结果可能进入 DSH 记录。'),
      !busy && options && h('label', null, '目标行或选项',
        h('input', { value: goal, maxLength: 100, placeholder: '填写能唯一识别该项的名称',
          onChange: event => edit(event.target.value) })),
      !busy && options && h('label', { className: 'sdk-consent' },
        h('input', { type: 'checkbox', checked: !on, onChange: e => { setOn(!e.target.checked); edit(goal); } }),
        '取消勾选，保留其他选项'),
      !busy && !form && !options && h('label', null, '资料库任务', h('input', { value: goal, maxLength: 100, placeholder: '例如，查看《星空漫游》详情',
        onChange: event => { setGoal(event.target.value); show({ step: 0 }); } })),
      !busy && !form && !options && h('div', { className: 'sdk-row' },
        ...['搜索星空', '查看《潮汐观测手册》详情', '收藏《潮汐图谱》'].map(example =>
          h('button', { type: 'button', key: example, onClick: () => { setGoal(example); show({ step: 0 }); } }, example))),
      !busy && !form && !options && h('details', null, h('summary', { style: { cursor: 'pointer' } }, '馆藏与纠错演练'),
        h('p', null, '潮汐 · 《潮汐观测手册》《潮汐图谱》', h('br'), '星空 · 《星空漫游》《星空摄影入门》'),
        h('label', { className: 'sdk-consent' }, h('input', { type: 'checkbox', checked: divert,
          onChange: e => { setDivert(e.target.checked); show({ step: 0 }); } }), '首次打开详情时故意显示另一本书')),
      (busy || view.done) && h('div', { className: 'sdk-watch' },
        h('div', { className: 'sdk-row' }, h('strong', null, view.goal || '正在识别目标…'),
          h('small', null, '已执行 ' + step + ' 步 · 上限 ' + limit + ' 步')),
        form && view.review
          ? h('progress', { max: view.review.length, value: view.review.filter(r => r.verified).length,
            'aria-label': '已核对项目', 'data-step': step })
          : h('progress', { max: limit, value: step, 'aria-label': '已执行步骤', 'data-step': step }),
        busy && !form && !options && h('small', { className: 'sdk-note' }, '你的任务 · ' + goal),
        !form && view.history?.length > 0 && h('small', null, view.history.join(' → ')),
        view.correction ? h('strong', null, view.correction + '只允许返回结果。') :
          view.corrections > 0 && h('small', null, '已纠正一次详情页错跳')),
      png && h('div', { className: 'sdk-media' },
        h('img', { src: 'data:image/png;base64,' + png, alt: form ? '当前表单' : options ? '当前离线页面' : '资料库当前页面' }),
        view.controls?.map(c => h('span', { key: c.ref, className: 'sdk-ref' + (point?.ref === c.ref ? ' current' : ''),
          style: { left: Math.min(96, Math.max(4, (c.role === 'checkbox' && c.x > 72 ? c.x - 48 : c.x) / 8)) + '%',
            top: (c.role === 'checkbox' && c.x > 72 ? c.y : c.y < 48 ? c.y + 42 : c.y - 42) / 4.8 + '%' } }, c.ref)),
        point && point.kind !== 'scroll' && h('span', { className: 'sdk-point', style: {
          left: point.x / 8 + '%', top: point.y / 4.8 + '%',
        } })),
      form && view.review && h(FormReview, { rows: view.review }),
      view.controls && h('details', null,
        h('summary', { style: { cursor: 'pointer' } }, '可见控件 · ' + view.controls.length + ' 个'),
        view.controls.map(c => h('div', { key: c.ref }, c.ref + '　' + c.name + ' · ' +
          (c.role === 'checkbox' ? c.checked ? '已勾选' : '未勾选' : c.expanded ? '已展开' : '已折叠') + '　' + c.context))),
      message && h('div', { role: error ? 'alert' : 'status', className: 'sdk-message' }, message),
      h('div', { className: 'sdk-row' },
        !busy && form && view.done && button('再填一份', () => edit(goal), true),
        !busy && !(form && view.done) && button('本地运行', () => start(false), true, !goal.trim()),
        !busy && !(form && view.done) && button('DeepSeek 运行', () => start(true), false, !goal.trim()),
        ticket && button('确认本步', approve, true, armed !== ticket.token),
        busy && button('停止任务', () => stop('任务已停止。')),
        button('返回窗口定位', back)),
      h('small', { className: 'sdk-note' }, form ?
        '本地运行按字段名精确匹配。DeepSeek 运行会发送首屏截图、字段名与选项，最多一次计费调用。DSH 可能保存填写要求和截图。请只用虚构数据，每步核对后确认，按 Esc 停止。' : options ?
        '本地运行按文字匹配。DeepSeek 运行会经 DSH 发送目标、控件摘要和最多两张截图，最多四次模型调用，可能计费。每步需确认，按 Esc 停止。关闭后不保存选项。' :
        '仅限内置资料库。本地运行支持示例句式。DeepSeek 运行支持自由描述，会经 DSH 发送任务和最多 7 张截图，最多 15 次模型调用，可能计费。请勿输入隐私信息。核对目标后逐步确认，每步 30 秒内有效，按 Esc 停止。'));
  }


  const voiceBase = 'http://127.0.0.1:17653/';

  function pcm16(samples) {
    if (samples.length < 3200 || samples.length > 144000) throw Error('duration');
    const data = new DataView(new ArrayBuffer(samples.length * 2));
    samples.forEach((s, i) => data.setInt16(i * 2, Math.max(-32768, Math.min(32767, Math.round(s * 32768))), true));
    return data.buffer;
  }

  function localVoiceAvailable() {
    return location.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(location.hostname) &&
      navigator.mediaDevices?.getUserMedia && window.AudioContext;
  }

  async function voiceCall(path, signal, body) {
    const response = await fetch(voiceBase + path, {
      method: 'POST', signal, credentials: 'omit', redirect: 'error',
      cache: 'no-store', referrerPolicy: 'no-referrer', body,
      headers: { 'X-SkydiveKit': 'voice-v1', 'Content-Type': 'application/octet-stream' },
    });
    if (!response.ok) throw Error('helper unavailable');
    return response.json();
  }

  // A short pre-roll preserves the beginning of the wake phrase. Each
  // buffer holds 20 ms of mono audio. Overlong speech is never split into
  // several commands, and silence is never sent for recognition.
  function speechGate(begin, utterance, reject) {
    let blocks = [], loud = 0, quiet = 0, speaking = false, overflow = false;
    return block => {
      const energy = block.reduce((sum, n) => sum + n * n, 0) / block.length;
      const voiced = energy >= 0.012 ** 2;
      quiet = voiced ? 0 : quiet + 1;
      if (overflow) {
        if (quiet >= 32) overflow = false;
        return;
      }
      blocks.push(block);
      if (!speaking) {
        if (blocks.length > 16) blocks.shift();
        loud = voiced ? loud + 1 : 0;
        if (loud < 5) return;
        speaking = true;
        begin();
      } else if (voiced) loud++;
      if (blocks.length < 400 && quiet < 32) return;
      const audio = blocks;
      blocks = [];
      speaking = false;
      overflow = quiet < 32;
      const short = loud < 10;
      loud = 0;
      if (overflow || short) return reject(overflow ? '这句话太长，请分开说' : '声音太短，请再说一次');
      const samples = new Float32Array(audio.length * 320);
      audio.forEach((part, i) => samples.set(part, i * 320));
      utterance(pcm16(samples));
    };
  }

  // Only use installed Mandarin voices. Never send answers to a network
  // synthesizer or cancel another caller's existing speech queue.
  function localSpeaker(engine, Utterance, unavailable) {
    let active;
    const stop = () => {
      if (!active) return;
      active = null;
      try { engine.cancel(); } catch { /* The page may be closing. */ }
    };
    function say(text) {
      stop();
      try {
        const voice = engine?.getVoices().find(v => v.localService &&
          /^zh[-_](?:CN|Hans(?:[-_]CN)?)$/i.test(v.lang));
        if (!voice || !Utterance || engine.speaking || engine.pending) return unavailable();
        const line = new Utterance(text);
        active = line;
        line.voice = voice;
        line.lang = voice.lang;
        line.onend = () => { if (active === line) active = null; };
        line.onerror = () => {
          if (active !== line) return;
          active = null;
          unavailable();
        };
        engine.speak(line);
      } catch {
        active = null;
        unavailable();
      }
    }
    return { say, stop };
  }

  // References stay bound to the verified screen. Only a literal filename
  // or a user-supplied target can become the subject of a new question.
  function conversationItem(intent, result, anchor) {
    if (result.error) return null;
    if (result.point) return { anchor, result, subject: intent.subject || intent.task, speech: '已经标出位置。' };
    const value = /^读屏结果「(.{1,120})」$/u.exec(result.text)?.[1];
    if (!value) return null;
    const filename = /^[\p{L}\p{N}_ -]{1,64}\.[a-zA-Z0-9]{1,8}$/u.test(value);
    const subject = filename ? value : intent.subject;
    // Avoid reading back a wake phrase as a new command.
    const speech = /请问|請問|读屏|讀屏|定位|帮我找|幫我找|停止|再[说說]一遍/u.test(value)
      ? '请查看文字回答。' : '答案是，' + value;
    return { anchor, result, subject, speech };
  }

  function followUp(intent, prior) {
    const ref = /(?:刚才|剛才|上次)(?:的)?那[个個](?:文件|按钮|按鈕)?/u;
    if (!ref.test(intent.task)) return intent;
    if (!prior?.subject || prior.subject.length > 100) return null;
    const task = intent.task.replace(ref, () => '「' + prior.subject + '」');
    return task.length <= 500 ? { ...intent, task, subject: prior.subject, follow: true } : null;
  }

  function spokenIntent(raw) {
    if (typeof raw !== 'string' || raw.length > 500 || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(raw)) return null;
    const text = raw.trim().replace(/[！!。.?？]+$/u, '').trim();
    if (/^(?:停止|结束|結束)(?:对话|對話|共享|监听|監聽)?$/u.test(text)) return { mode: 'stop' };
    if (/^(?:请问|請問)?[\s，,]*再[说說]一遍$/u.test(text)) return { mode: 'repeat' };
    const match = /^(请问|請問|读屏|讀屏|定位|帮我找|幫我找)[\s，,：:、]*(.+)$/u.exec(text);
    if (!match || !/[\p{L}\p{N}]/u.test(match[2])) return null;
    const mode = /^(定位|帮我找|幫我找)$/u.test(match[1]) ? 'locate' : 'read';
    return { mode, task: match[2] };
  }

  // A speech onset invalidates all older work before ASR finishes. There is
  // never a queue of questions or images to replay after the page changes.
  function createDialogue({ sample, capture, transcribe, send, interrupt, update, end, speaker,
    mute = () => {}, now = () => performance.now(), visible = () => !document.hidden, uuid = () => crypto.randomUUID() }) {
    const deadline = now() + 60000;
    let epoch = 0, closed = false, sent = 0, turns = 0, stale = 0;
    let local, remote, anchor, waiting, result, memory, task = '', phase = '正在连接本机语音', last;
    function currentItem() {
      if (memory && changed(memory.anchor, sample())) memory = null;
      return memory;
    }
    function invalidate(keepItem = false) {
      epoch++;
      speaker?.stop();
      if (!keepItem) memory = null;
      local?.abort();
      local = null;
      if (remote) void interrupt(remote).catch(() => {});
      remote = null;
      waiting = anchor = result = null;
    }
    function stop() {
      if (closed) return;
      closed = true;
      invalidate();
    }
    function finish(reason) {
      if (closed) return;
      stop();
      end(reason, sent, stale);
    }
    function allowed() {
      if (!closed && !visible()) finish('页面已隐藏');
      if (!closed && now() >= deadline) finish('已到 60 秒上限');
      return !closed;
    }
    function publish(next = phase) {
      if (closed) return;
      phase = next;
      const seconds = Math.max(0, Math.ceil((deadline - now()) / 1000));
      const key = [phase, task, sent, stale, seconds, epoch].join('|');
      if (key === last) return;
      last = key;
      update({ phase, task, turns, sent, stale, seconds, result });
    }
    function discard() {
      stale++;
      invalidate();
      publish('画面已变化，请重新提问');
    }
    async function dispatch(intent, shot) {
      const ticket = epoch;
      remote = uuid();
      sent++;
      publish(intent.mode === 'read' ? '正在读屏' : '正在定位');
      try {
        const answer = await send(intent, shot, remote);
        if (!allowed() || ticket !== epoch) return;
        remote = null;
        // A change can occur after the last poll, before a response arrives.
        if (changed(anchor, sample())) return discard();
        result = intent.mode === 'read'
          ? { text: answer.text, error: answer.kind !== 'success' } : suggestion(answer, shot);
        memory = conversationItem(intent, result, anchor);
        publish(turns < 6 ? '可以继续说话' : '本轮已结束');
        if (memory) speaker?.say(memory.speech);
      } catch {
        if (!closed && ticket === epoch) finish('请求失败或画面不可用');
      }
    }
    function tick() {
      if (!allowed()) return;
      try {
        if (memory && !anchor) currentItem();
        if (anchor) {
          const current = sample();
          if (waiting) {
            const time = now();
            if (time >= waiting.until) {
              invalidate();
              return publish('画面未稳定，未发送');
            }
            if (changed(anchor, current)) {
              if (waiting.intent.follow) return discard();
              anchor = current;
              waiting.since = time;
            } else if (time - waiting.since >= 300) {
              const shot = capture();
              if (changed(anchor, sample())) return discard();
              if (!allowed()) return;
              const { intent } = waiting;
              waiting = null;
              void dispatch(intent, shot);
            }
          } else if (changed(anchor, current)) return discard();
        }
        publish();
      } catch {
        finish('共享画面不可用');
      }
    }
    function begin() {
      if (!allowed()) return;
      if (turns >= 6) return finish('已到六段语音上限');
      const pending = remote || local || waiting;
      invalidate(!pending);
      task = '';
      publish(pending ? '已打断，正在听' : '正在听');
    }
    async function utterance(audio) {
      if (!allowed()) return;
      if (turns >= 6) return finish('已到六段语音上限');
      turns++;
      if (turns === 6) mute();
      const ticket = epoch;
      const controller = local = new AbortController();
      publish('正在本机识别');
      try {
        const text = await transcribe(audio, controller.signal);
        if (!allowed() || ticket !== epoch) return;
        local = null;
        const heard = spokenIntent(text);
        if (heard?.mode === 'stop') return finish('已收到停止指令');
        if (!heard) return publish('未识别到口令，未发送');
        const prior = currentItem();
        if (heard.mode === 'repeat') {
          if (!prior) return publish('当前画面没有可重复的回答');
          anchor = prior.anchor;
          result = prior.result;
          publish('已重复上次回答，未发送新截图');
          speaker?.say(prior.speech);
          return;
        }
        const intent = followUp(heard, prior);
        if (!intent) return publish('请重新说出目标，未发送');
        task = intent.task;
        anchor = intent.follow ? prior.anchor : sample();
        memory = null;
        waiting = { intent, since: now(), until: now() + 2200 };
        publish('正在核对当前画面');
      } catch {
        if (!closed && ticket === epoch) finish('本机识别失败或画面不可用');
      }
    }
    return { begin, utterance, tick, stop, finish, publish };
  }

  // AudioWorklet runs on the audio clock, independently of sidebar repaint.
  // No microphone signal is copied to the worklet's speaker output.
  const processorCode = `
    class Blocks extends AudioWorkletProcessor {
      constructor() {
        super();
        this.block = new Float32Array(320);
        this.index = 0;
      }
      process(inputs) {
        const samples = inputs[0][0];
        if (samples) for (const sample of samples) {
          this.block[this.index++] = sample;
          if (this.index === 320) {
            this.port.postMessage(this.block, [this.block.buffer]);
            this.block = new Float32Array(320);
            this.index = 0;
          }
        }
        return true;
      }
    }
    registerProcessor('skydive-blocks', Blocks);
  `;

  function connectMic(dialogue) {
    const cancel = new AbortController();
    const { signal } = cancel;
    let mic, context, node;
    const timeout = setTimeout(() => dialogue.finish('麦克风启动超时'), 15000);
    function close() {
      if (signal.aborted) return;
      clearTimeout(timeout);
      cancel.abort();
      stopTracks(mic);
      if (node) {
        node.port.onmessage = null;
        node.port.close();
        node.disconnect();
      }
      context?.close().catch(() => {});
    }
    async function listen() {
      if (!localVoiceAvailable() || !window.AudioWorkletNode) {
        return dialogue.finish('请使用本机 Chrome 并允许麦克风');
      }
      try {
        const ready = await voiceCall('ready', AbortSignal.any([signal, AbortSignal.timeout(3500)]));
        if (ready.ready !== true) throw Error('offline');
      } catch {
        if (!signal.aborted) dialogue.finish('请启动本机 voice.py 并核对端口');
        return;
      }
      if (signal.aborted) return;
      if (document.hidden) return dialogue.finish('页面已隐藏');
      dialogue.publish('等待麦克风授权');
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 }, video: false });
      if (signal.aborted) return stopTracks(stream);
      mic = stream;
      const [track] = mic.getAudioTracks();
      if (!track || track.readyState !== 'live' || document.hidden) return dialogue.finish('麦克风不可用');
      track.addEventListener('ended', () => dialogue.finish('麦克风已断开'), { once: true });
      context = new AudioContext({ sampleRate: 16000 });
      if (context.sampleRate !== 16000) return dialogue.finish('不支持 16 kHz 采样');
      const url = URL.createObjectURL(new Blob([processorCode], { type: 'text/javascript' }));
      try {
        await context.audioWorklet.addModule(url);
      } finally {
        URL.revokeObjectURL(url);
      }
      if (signal.aborted) return;
      await context.resume();
      if (signal.aborted) return;
      const gate = speechGate(dialogue.begin, dialogue.utterance, dialogue.publish);
      node = new AudioWorkletNode(context, 'skydive-blocks');
      node.port.onmessage = event => { if (!signal.aborted) gate(event.data); };
      node.onprocessorerror = () => dialogue.finish('音频处理失败');
      context.createMediaStreamSource(mic).connect(node);
      node.connect(context.destination);
      clearTimeout(timeout);
      dialogue.publish('正在聆听');
    }
    queueMicrotask(() => {
      if (!signal.aborted) listen().catch(() => {
        if (!signal.aborted) dialogue.finish('无法开始录音，请检查麦克风权限');
      });
    });
    return close;
  }

  // Only the temporary audio buffer goes to the local helper. No DSH
  // command or attachment is created by dictation.
  function dictate(update, complete) {
    const cancel = new AbortController();
    const { signal } = cancel;
    let mic, recorder, context, timer, meter, closed = false;
    const chunks = [];
    function releaseMic() {
      clearInterval(meter);
      if (recorder?.state === 'recording') recorder.stop();
      stopTracks(mic);
      mic = null;
    }
    function stop() {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      cancel.abort();
      releaseMic();
      chunks.length = 0;
      context?.close().catch(() => {});
    }
    function finish(message, text) {
      if (closed) return;
      stop();
      complete(message, text);
    }
    function timeout(ms, message) {
      clearTimeout(timer);
      timer = setTimeout(() => finish(message), ms);
    }
    function recognize() {
      if (closed || recorder?.state !== 'recording') return;
      timeout(15000, '本机识别超时，请重试。');
      update('识别中');
      releaseMic();
    }
    async function decode() {
      if (closed) return;
      try {
        const encoded = await new Blob(chunks).arrayBuffer();
        const audio = await context.decodeAudioData(encoded);
        if (closed) return;
        if (audio.sampleRate !== 16000) throw Error('sample rate');
        const { text } = await voiceCall('transcribe', signal, pcm16(audio.getChannelData(0)));
        if (typeof text !== 'string' || !text.trim() || text.length > 500 || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(text)) {
          return finish('未听清，原输入已保留。请再说一次。');
        }
        finish('已转写，请核对后再发送。', text.trim());
      } catch {
        finish('本机识别失败，请检查语音服务或改用键盘输入。');
      }
    }
    async function start() {
      if (!localVoiceAvailable() || !window.MediaRecorder) {
        return finish('语音输入需要本机 DSH Web 和支持录音的浏览器。');
      }
      timeout(3500, '本机语音服务未响应。');
      try {
        if ((await voiceCall('ready', signal)).ready !== true) throw Error('not ready');
      } catch {
        return finish('请按插件说明启动本机 voice.py 服务，并核对 DSH 端口。');
      }
      if (closed) return;
      if (document.hidden) return finish('页面已隐藏。');
      update('等待麦克风');
      timeout(15000, '麦克风授权超时，已取消。');
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 }, video: false });
        if (closed) return stopTracks(stream);
        if (document.hidden) {
          stopTracks(stream);
          return finish('页面已隐藏。');
        }
        mic = stream;
        const [track] = stream.getAudioTracks();
        if (!track || track.readyState !== 'live') throw Error('track');
        track.addEventListener('ended', () => finish('麦克风已断开。'), { once: true });
        context = new AudioContext({ sampleRate: 16000 });
        await context.resume();
        if (closed) return;
        const analyser = context.createAnalyser();
        context.createMediaStreamSource(mic).connect(analyser);
        analyser.fftSize = 1024;
        const samples = new Float32Array(analyser.fftSize);
        recorder = new MediaRecorder(mic);
        recorder.ondataavailable = event => { if (!closed && event.data.size) chunks.push(event.data); };
        recorder.onstop = decode;
        recorder.onerror = () => finish('录音失败。');
        recorder.start();
        update('正在听');
        clearTimeout(timer);
        timer = setTimeout(recognize, 8000);
        let voiced = 0, quiet = 0;
        meter = setInterval(() => {
          analyser.getFloatTimeDomainData(samples);
          const energy = samples.reduce((sum, n) => sum + n * n, 0) / samples.length;
          if (energy > 0.012 ** 2) { voiced++; quiet = 0; }
          else if (voiced >= 4 && ++quiet >= 16) recognize();
        }, 50);
      } catch {
        finish('无法录音，请检查麦克风权限和浏览器设置。');
      }
    }
    // Allow the owner to install its cancellation handle before any callback.
    queueMicrotask(() => { if (!closed) void start(); });
    return { stop, recognize };
  }

  function desktopState(result, action) {
    // A lost RPC reply cannot tell us whether capture started or stopped.
    if (!result && action && action !== '界面') {
      return { phase: 'unknown', text: '正在重新连接 DSH，语音可能仍在运行。按 Esc 可在浮动栏中断。' };
    }
    const text = result?.text || '';
    if (/\/skydive (定位|桌面)/.test(text)) {
      return { phase: 'error', text: 'DSH 后台仍是旧版。请保存工作，按 ⌘Q 完全退出 DSH，再重新打开。' };
    }
    if (result?.kind !== 'success') return { phase: 'error', text: text || '无法连接桌面插件。' };
    if (text === '实验室') return { phase: 'lab' };
    if (text.startsWith('已暂停。')) return { phase: 'paused', text };
    if (text.startsWith('正在聆听')) return { phase: 'live', text };
    if (text.startsWith('正在启动') || text.startsWith('正在等待')) return { phase: 'starting', text };
    if (text.startsWith('正在停止')) return { phase: 'stopping', text };
    if (text.includes('已打开')) return { phase: 'legacy', text: '浮动栏已单独打开，请先停止再启动语音。' };
    return { phase: 'idle', text: '点击启动后，直接说出你想做的事。' };
  }

  const approvals = {
    all: ['每次确认', '每次操作前都要你确认。'],
    never: ['无需确认', '发送、删除和付款也会直接执行。按 Esc 可停止。'],
  };
  const logos = { whale:'DeepSeek', pointer:'SkydiveKit', wave:'声波', custom:'本机图片' };
  function dockLogo(icon, size) {
    if (icon === 'pointer') return h(PointerIcon, { size });
    if (icon === 'wave') return h('svg', { width:size,height:size,viewBox:'0 0 32 32' },
      h('rect',{width:32,height:32,rx:10,fill:'#2063dd'}),
      [6,13,21,10,6].map((v,i)=>h('rect',{key:i,x:6+i*4.4,y:16-v/2,width:2.6,height:v,rx:1.3,fill:'white'})));
    if (icon === 'custom') return h('span', { style:{fontSize:21} }, '+');
    if (/^data:image\/(png|jpeg);base64,/.test(icon)) return h('img', { src:icon, alt:'', width:size,height:size,style:{borderRadius:'24%',objectFit:'cover'} });
    return h('svg',{width:size,height:size,viewBox:'0 0 24 24', 'aria-hidden':true}, h('path',{fill:'#407BFF',d:'M23.748 4.482c-.254-.124-.364.113-.512.234-.051.039-.094.09-.137.136-.372.397-.806.657-1.373.626-.829-.046-1.537.214-2.163.848-.133-.782-.575-1.248-1.247-1.548-.352-.156-.708-.311-.955-.65-.172-.241-.219-.51-.305-.774-.055-.16-.11-.323-.293-.35-.2-.031-.278.136-.356.276-.313.572-.434 1.202-.422 1.84.027 1.436.633 2.58 1.838 3.393.137.093.172.187.129.323-.082.28-.18.552-.266.833-.055.179-.137.217-.329.14a5.526 5.526 0 01-1.736-1.18c-.857-.828-1.631-1.742-2.597-2.458a11.365 11.365 0 00-.689-.471c-.985-.957.13-1.743.388-1.836.27-.098.093-.432-.779-.428-.872.004-1.67.295-2.687.684a3.055 3.055 0 01-.465.137 9.597 9.597 0 00-2.883-.102c-1.885.21-3.39 1.102-4.497 2.623C.082 8.606-.231 10.684.152 12.85c.403 2.284 1.569 4.175 3.36 5.653 1.858 1.533 3.997 2.284 6.438 2.14 1.482-.085 3.133-.284 4.994-1.86.47.234.962.327 1.78.397.63.059 1.236-.03 1.705-.128.735-.156.684-.837.419-.961-2.155-1.004-1.682-.595-2.113-.926 1.096-1.296 2.746-2.642 3.392-7.003.05-.347.007-.565 0-.845-.004-.17.035-.237.23-.256a4.173 4.173 0 001.545-.475c1.396-.763 1.96-2.015 2.093-3.517.02-.23-.004-.467-.247-.588zM11.581 18c-2.089-1.642-3.102-2.183-3.52-2.16-.392.024-.321.471-.235.763.09.288.207.486.371.739.114.167.192.416-.113.603-.673.416-1.842-.14-1.897-.167-1.361-.802-2.5-1.86-3.301-3.307-.774-1.393-1.224-2.887-1.298-4.482-.02-.386.093-.522.477-.592a4.696 4.696 0 011.529-.039c2.132.312 3.946 1.265 5.468 2.774.868.86 1.525 1.887 2.202 2.891.72 1.066 1.494 2.082 2.48 2.914.348.292.625.514.891.677-.802.09-2.14.11-3.054-.614zm1-6.44a.306.306 0 01.415-.287.302.302 0 01.2.288.306.306 0 01-.31.307.303.303 0 01-.304-.308zm3.11 1.596c-.2.081-.399.151-.59.16a1.245 1.245 0 01-.798-.254c-.274-.23-.47-.358-.552-.758a1.73 1.73 0 01.016-.588c.07-.327-.008-.537-.239-.727-.187-.156-.426-.199-.688-.199a.559.559 0 01-.254-.078c-.11-.054-.2-.19-.114-.358.028-.054.16-.186.192-.21.356-.202.767-.136 1.146.016.352.144.618.408 1.001.782.391.451.462.576.685.914.176.265.336.537.445.848.067.195-.019.354-.25.452z'}));
  }

  const launchStyle = `
    .sdk-launch{--soft:color-mix(in srgb,currentColor 4%,transparent);--line:color-mix(in srgb,currentColor 11%,transparent);--dim:color-mix(in srgb,currentColor 65%,transparent);--accent:light-dark(#205ed3,#92b7ff);width:100%;height:100%;overflow:auto;display:grid;align-items:safe center;container-type:inline-size;color:inherit;font:inherit}
    .sdk-launch *{box-sizing:border-box}
    .sdk-wrap{width:min(100%,864px);margin:auto;padding:clamp(18px,5cqw,44px);font-size:14px;line-height:1.55}
    .sdk-wrap button{display:inline-flex;align-items:center;justify-content:center;gap:7px;color:inherit;font:inherit;cursor:pointer;border:1px solid transparent;border-radius:10px;background:none;padding:6px 11px}
    .sdk-wrap button:hover{background:var(--soft)}
    .sdk-wrap button:focus-visible{outline:3px solid #467fff66;outline-offset:2px}
    .sdk-wrap button:disabled{cursor:default;opacity:.58}
    .sdk-brand,.sdk-label,.sdk-logotypes,.sdk-top,.sdk-tabs{display:flex;align-items:center;gap:9px}
    .sdk-top{justify-content:space-between;margin-bottom:22px}
    .sdk-brand{font-size:25px;font-weight:720;letter-spacing:-1px;line-height:1.25;gap:8px}
    .sdk-brand svg,.sdk-brand b{color:var(--accent)}
    .sdk-brand b{font-weight:inherit}
    .sdk-logotypes button{position:relative}
    .sdk-logotypes button>*{pointer-events:none}
    .sdk-logotypes button[aria-checked=true]::after{content:'✓';position:absolute;bottom:-5px;right:-5px;display:grid;place-items:center;width:16px;height:16px;border-radius:50%;background:#205ed3;color:white;font:700 11px/1 system-ui}
    .sdk-icon-help{font-size:12px;margin-top:12px;color:var(--dim)}
    .sdk-icon-help[role=alert]{color:light-dark(#b42318,#ffa39b)}
    .sdk-top small{font-size:12px;color:var(--dim)}
    .sdk-grid{display:grid;grid-template-columns:1fr 1fr;gap:18px}
    .sdk-hero,.sdk-options{border-radius:22px;border:1px solid var(--line);padding:24px;min-width:0}
    .sdk-hero{display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;background:radial-gradient(ellipse at 50% 19%,#4caeff1a,transparent 69%),linear-gradient(155deg,#467aff0d,#10d8c806)}
    .sdk-orbit{position:relative;display:grid;place-items:center;width:144px;height:144px;margin:0 auto 14px;border-radius:50%;border:1px solid #478bff20;box-shadow:0 0 0 12px #529dff07}
    .sdk-orbit:before{content:'';position:absolute;inset:12px;border-radius:50%;border:1px solid #529dff30}
    .sdk-orbit>span{display:grid;place-items:center;width:92px;height:92px;background:light-dark(white,#202c42);border-radius:50%;box-shadow:0 7px 24px #1357bd1c}
    .sdk-hero h2{font-size:21px;letter-spacing:-.5px;margin:0 0 6px}
    .sdk-hero [role=status],.sdk-hero [role=alert]{color:var(--dim);text-wrap:balance;overflow-wrap:anywhere;font-size:13px}
    .sdk-hero [role=alert]{color:light-dark(#b42318,#ffa39b)}
    .sdk-wrap .sdk-start{border:none;color:white;background:#245fda;border-radius:30px;height:46px;width:min(100%,216px);font-weight:600;font-size:16px;margin:22px 0 6px;box-shadow:0 4px 12px #2767dd28}
    .sdk-wrap .sdk-start:hover{background:#174fc5}
    .sdk-wrap .sdk-start[data-stop=true]{background:#b33843}
    .sdk-check{display:grid;grid-template-columns:1fr auto;gap:4px;padding:12px 0;border-bottom:1px solid var(--line)}
    .sdk-check .sdk-note{grid-column:1 / -1}
    .sdk-tabs{border-bottom:1px solid var(--line);gap:16px;margin-bottom:20px}
    .sdk-tabs button{padding:0 0 12px;border-radius:0;color:var(--dim)}
    .sdk-tabs button[aria-pressed=true]{color:var(--accent);border-bottom:2px solid;font-weight:600}
    .sdk-label{font-weight:600;margin:4px 0 10px}
    .sdk-modes{display:grid;grid-template-columns:1fr 1fr;background:var(--soft);border-radius:12px;padding:4px}
    .sdk-modes button{font-size:13px;white-space:nowrap}
    .sdk-wrap button[aria-checked=true]{background:light-dark(white,#29354b);box-shadow:0 1px 5px #0d24491c;color:var(--accent);font-weight:600}
    .sdk-note,.sdk-bottom{font-size:12px;color:var(--dim);margin-top:9px}
    .sdk-note[data-warn=true]{color:light-dark(#a44b0a,#ffbb78)}
    .sdk-logotypes button{padding:0;width:46px;height:46px;border-radius:13px;border:1px solid var(--line)}
    .sdk-logotypes button[aria-checked=true]{border-color:var(--accent);box-shadow:0 0 0 2px #3485ff21}
    .sdk-bottom{display:flex;align-items:baseline;gap:7px;margin:19px 3px 0}
    .sdk-history{font-size:13px;line-height:1.55;user-select:text}
    .sdk-history input{display:block;width:100%;background:var(--soft);border:1px solid var(--line);padding:8px 10px;font:inherit;color:inherit;border-radius:10px}
    .sdk-tools{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:12px;color:var(--dim);margin:6px 0}
    .sdk-tools>:first-child{margin-right:auto}
    .sdk-history button[aria-pressed=true]{background:var(--soft);font-weight:600}
    .sdk-history button{color:var(--accent);font-size:12px;padding:3px 4px}
    .sdk-list{overflow:auto;max-height:260px;overflow-wrap:anywhere;overscroll-behavior:contain}
    .sdk-list article{border-top:1px solid var(--line);padding-bottom:9px}
    .sdk-list p,.sdk-list strong{white-space:pre-wrap;user-select:text}
    .sdk-list p{margin:6px 0 0;padding:8px 11px;background:var(--soft);border-radius:10px}
    .sdk-list summary{cursor:pointer;color:var(--accent);margin-top:4px}
    .sdk-confirm{padding:10px;border-radius:10px;background:var(--soft);margin-bottom:8px}
    .sdk-history [role=alert]{color:light-dark(#a44b0a,#ffbb78)}
    @media(prefers-reduced-motion:no-preference){.sdk-launch[data-phase=live] .sdk-orbit:before{animation:sdk-breathe 1.8s ease-in-out infinite alternate}@keyframes sdk-breathe{to{transform:scale(1.2);opacity:.3}}}
    @container(max-width:680px){.sdk-grid{grid-template-columns:1fr}.sdk-wrap{max-width:460px}.sdk-options,.sdk-hero{padding:18px}.sdk-orbit{width:100px;height:100px}.sdk-orbit>span{width:70px;height:70px}.sdk-top small{display:none}.sdk-top{margin-bottom:15px}}
  `;
  function HistoryPanel({desktop, running}) {
    const [data,setData] = useState(null);
    const [query,setQuery] = useState('');
    const [period,setPeriod] = useState('all');
    const [visible,setVisible] = useState(20);
    useLayoutEffect(()=>setVisible(20),[query,period]);
    const [confirm,setConfirm] = useState('');
    const [busy,setBusy] = useState(false);
    const [notice,setNotice] = useState('');
    const [offline,setOffline] = useState(false);
    const request = useRef(0);
    async function refresh(action='history') {
      const id = ++request.current;
      try {
        const result = await desktop(action);
        if (id !== request.current) return;
        if (!Array.isArray(result.turns)) throw Error();
        setData(result);
        setOffline(false);
        if (action==='clearHistory' && !result.error) setQuery('');
      } catch {
        if (id===request.current) setOffline(true);
      }
    }
    useLayoutEffect(()=>{
      if (busy) return;
      void refresh();
      const timer = running && !confirm ? setInterval(()=>void refresh(),3000) : null;
      return ()=>{clearInterval(timer);request.current++;};
    },[running,busy,confirm]);
    async function applyChange() {
      setBusy(true);
      setNotice('');
      await refresh(confirm);
      setConfirm('');
      setBusy(false);
    }
    async function copy(turn) {
      try {
        await navigator.clipboard.writeText(turn.question + '\n\n' + turn.answer);
        setNotice('已复制这轮对话');
      } catch { setNotice('复制失败，请选中文字手动复制。'); }
    }
    const terms = query.trim().toLowerCase();
    const all = data?.turns || [];
    const words = terms.split(/\s+/).filter(Boolean);
    const startOfDay = new Date(); startOfDay.setHours(0,0,0,0);
    const since = period==='today' ? startOfDay.getTime() : period==='week' ? Date.now()-7*86400000 : 0;
    const rows = all.filter(t => t.time>=since && words.every(word =>
      [t.question,t.answer].some(v=>v.toLowerCase().includes(word))));
    function exportHistory() {
      let url;
      try {
        const ordered = rows.slice().reverse();
        const content = '# SkydiveKit 历史对话\n\n' + ordered.map(turn =>
          '## ' + new Date(turn.time).toLocaleString('zh-CN') + '\n\n' +
          '用户\n\n' + turn.question + '\n\n助手\n\n' + turn.answer).join('\n\n---\n\n');
        url = URL.createObjectURL(new Blob([content],{type:'text/plain;charset=utf-8'}));
        const link=document.createElement('a');
        link.href=url;
        link.download='SkydiveKit-history-'+new Date().toISOString().slice(0,10)+'.txt';
        document.body.appendChild(link);
        link.click();
        link.remove();
        setNotice('已导出当前筛选的 '+ordered.length+' 轮对话。');
      } catch { setNotice('导出失败，请重试或复制对话。'); }
      finally { if(url) setTimeout(()=>URL.revokeObjectURL(url),1000); }
    }
    const runLabels={completed:'正常结束',paused:'已暂停',failed:'失败',interrupted:'用户打断'};
    const reasons={completed:'流程正常结束',interrupted:'任务被停止或新指令打断',
      limit:'达到执行轮次上限',loading:'页面等待超限',stalled:'连续无进展',blocked:'任务受阻',
      asr:'语音识别失败',screen:'屏幕观察失败',request:'模型请求失败',
      response:'模型回复处理失败',action:'桌面操作或校验失败',wait:'等待过程失败'};
    const stages={asr:'转写',screen:'屏幕观察',request:'请求等待',response:'回复处理',action:'准备与执行',wait:'等待页面'};
    const seconds=value=>(value/1000).toFixed(1)+' 秒';
    const runs=(data?.runs || []).filter(run=>run.time>=since &&
      words.every(word=>(run.question+' '+(runLabels[run.outcome]||'')+' '+(reasons[run.reason]||'')).toLowerCase().includes(word)));
    const prompts = {
      clearHistory:'清空全部历史？包括未显示的记录，清空后无法恢复。',
      saveHistory:'将已有和后续对话以明文保存在这台 Mac 上，最多 100 轮。仅保存文字和时间。',
      forgetHistory:'删除本机历史文件？当前记录仍保留在内存中，退出 DSH 后清除。',
    };
    return h('div',{className:'sdk-history'},
      h('input',{type:'search',placeholder:'搜索指令或回答','aria-label':'搜索历史对话',value:query,onChange:e=>{setQuery(e.target.value);setNotice('');}}),
      h('div',{className:'sdk-tools',role:'group','aria-label':'历史时间范围'},
        ...[['all','全部'],['today','今天'],['week','最近七天']].map(([value,label])=>
          h('button',{key:value,'aria-pressed':period===value,onClick:()=>setPeriod(value)},label)),
        (terms || period!=='all') && h('button',{onClick:()=>{setQuery('');setPeriod('all');}},'重置筛选')),
      h('div',{className:'sdk-tools'},
        h('span',null,terms || period!=='all' ? '找到 '+rows.length+' 轮' : '最近 '+all.length+' 轮'),
        h('button',{disabled:busy||!data,onClick:()=>{setNotice('');void refresh();}},'刷新'),
        h('button',{disabled:busy||offline||!rows.length,onClick:exportHistory},'导出结果'),
        h('button',{disabled:busy||(!all.length&&!data?.runs?.length&&!data?.unreadable),onClick:()=>setConfirm('clearHistory')},'清空历史')),
      offline && h('div',{role:'alert'},'暂时无法读取对话。',h('button',{onClick:()=>void refresh()},'重试')),
      data?.error && h('div',{role:'alert'},data.error),
      confirm && h('div',{className:'sdk-confirm'},
        h('div',null,prompts[confirm]),
        h('button',{disabled:busy,onClick:()=>setConfirm('')},'取消'),
        h('button',{disabled:busy,onClick:applyChange},confirm==='clearHistory'?'确认清空':confirm==='saveHistory'?'确认保存':'确认关闭')),
      h('div',{className:'sdk-list'},
        !data ? (offline?'':'正在读取…') : !all.length?'还没有对话。说出第一条指令后，结果会显示在这里。':
          !rows.length?'没有匹配的对话。':rows.slice(0,visible).map(({id,time,question,answer},i)=>{
            const date=new Date(time);
            return h('article',{key:id || time+'-'+(rows.length-i)},
              h('div',{className:'sdk-tools'},h('time',{dateTime:date.toISOString()},date.toLocaleString('zh-CN',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})),
                h('button',{onClick:()=>copy({question,answer})},'复制对话')),
              h('strong',null,question),
              answer.length>120 || answer.split('\n').length>4 ?
                h('details',null,h('summary',null,'查看完整回答'),h('p',null,answer)) : h('p',null,answer));
          })),
      rows.length>visible && h('button',{onClick:()=>setVisible(n=>n+20)},'显示更多（还有 '+(rows.length-visible)+' 轮）'),
      h('details',{className:'sdk-run-history'},
        h('summary',null,'执行记录（'+runs.length+'）'),
        h('p',{className:'sdk-note'},'从开始处理指令计时，不含开口前的时间。“准备与执行”包含操作确认；正常结束不代表已独立核实任务结果。'),
        !runs.length && h('p',null,'当前筛选下暂无执行记录。'),
        runs.slice(0,visible).map((run,i)=>h('article',{key:run.time+'-'+i,className:'sdk-confirm'},
          h('strong',null,run.question),
          h('div',null,new Date(run.time).toLocaleString('zh-CN')),
          h('div',null,(runLabels[run.outcome]||'')+' · 总耗时 '+seconds(run.totalMs)),
          h('div',null,reasons[run.reason]||'任务受阻'),
          run.outcome!=='completed' && h('div',null,'停止阶段 · '+(stages[run.phase]||run.phase)),
          h('div',{className:'sdk-note'},'模型请求 '+run.requests+' 次 · 成功返回的操作调用 '+run.actions+' 次'),
          h('div',{className:'sdk-note'},Object.entries(stages).map(([key,label])=>label+' '+seconds(run.stages[key])).join(' · ')))),
        runs.length>visible && h('button',{onClick:()=>setVisible(n=>n+20)},'显示更多执行记录')),
      h('div',{'aria-live':'polite'},notice),
      data && h('div',{className:'sdk-tools'},
        h('span',null,data.saved?'本机保存 · 最近 100 轮':'仅本次运行 · 退出 DSH 后清除'),
        typeof data.saved==='boolean' && h('button',{disabled:busy||data.unreadable,onClick:()=>setConfirm(data.saved?'forgetHistory':'saveHistory')},data.saved?'关闭保存':'保存到本机')));
  }

  function DiagnosticsPanel({desktop}) {
    const [data,setData]=useState(null);
    const [busy,setBusy]=useState(false);
    const [error,setError]=useState('');
    const request=useRef(0);
    async function check() {
      const id=++request.current;
      setBusy(true);setError('');
      try {
        const result=await desktop('diagnostics');
        if(!Array.isArray(result.checks)) throw Error();
        if(id===request.current) setData(result);
      } catch { if(id===request.current) setError('无法读取运行状态，请重开 DSH 后重试。'); }
      finally { if(id===request.current) setBusy(false); }
    }
    useLayoutEffect(()=>{void check();return()=>{request.current++;};},[]);
    return h('div',{className:'sdk-history'},
      h('div',{className:'sdk-tools'},h('span',null,data?'插件 v'+data.version:'正在检查…'),
        h('button',{disabled:busy,onClick:check},'重新检查')),
      error && h('div',{role:'alert'},error),
      data?.checks.map(item=>h('div',{key:item.label,className:'sdk-check'},
        h('strong',null,item.label),h('span',null,item.ready?'已就绪':'待准备'),
        !item.ready && h('div',{className:'sdk-note'},item.detail))),
      h('p',{className:'sdk-note'},'此页检查本机组件是否存在，不会录音、截屏或请求模型。麦克风、屏幕录制和辅助功能权限会在启动时检查。'),
      h('p',{className:'sdk-note'},'模型连接需要在 DSH 配置 DeepSeek 官方服务。已配置钥匙串直连的用户沿用原连接。'));
  }

  function Launcher({ desktop, ...panel }) {
    const [icon,setIcon]=useState(null);
    const [iconError,setIconError]=useState('');
    const reloadHint = 'DSH 后台版本较旧。请保存工作，按 ⌘Q 完全退出 DSH 后重新打开。';
    const [settingsTab,setSettingsTab]=useState(0);
    const [mode, setMode] = useState(null);
    const [saving, setSaving] = useState(false);
    const [state, update] = useState(() => desktopState({ kind: 'success' }));
    const [firstRun,setFirstRun] = useState(false);
    const [direct, setDirect] = useState(false);
    const sequence = useRef(0);
    const timer = useRef(null);
    async function send(action) {
      const id = ++sequence.current;
      clearTimeout(timer.current);
      if (action === '一键启动') update({ phase: 'starting', text: '正在连接麦克风和屏幕…' });
      if (action === '停止') update({ phase: 'stopping', text: '正在停止…' });
      let next;
      try {
        const reply = await desktop(action);
        if (sequence.current !== id) return;
        if (action === '界面' && reply.kind === 'success') {
          // Older hosts expose approval settings but have no icon RPCs.
          setFirstRun(!!reply.needsSetup);
          setIcon(reply.dockIcon || null);
          setIconError(reply.dockIcon ? '' : reloadHint);
        }
        setMode(Object.hasOwn(approvals, reply.reviewMode) ? reply.reviewMode : null);
        const prefix = 'DeepSeek 官方 API\n';
        if (action === '界面' && reply.text.startsWith(prefix)) {
          setDirect(true);
          next = desktopState({ ...reply, text: reply.text.slice(prefix.length) });
        } else next = desktopState(reply);
      } catch {
        next = desktopState(null, action);
      }
      if (sequence.current !== id) return;
      if (next.phase === 'live') setFirstRun(false);
      update(next);
      if (['starting', 'stopping', 'live', 'paused', 'legacy', 'unknown'].includes(next.phase)) {
        timer.current = setTimeout(() => send('状态'), next.phase === 'unknown' ? 3000 : 1200);
      }
    }
    useLayoutEffect(() => {
      void send('界面');
      return () => { sequence.current++; clearTimeout(timer.current); };
    }, []);
    async function changeMode(value) {
      if (!Object.hasOwn(approvals, value) || saving || stop || value === mode) return;
      const id = ++sequence.current;
      setSaving(true);
      try {
        const reply = await desktop(value);
        if (sequence.current !== id) return;
        if (reply.kind !== 'success' || reply.reviewMode !== value) {
          update({ phase: 'error', text: reply.text || '审批模式未保存。' });
          return;
        }
        setMode(value);
        update(desktopState(reply));
      } catch {
        // A lost acknowledgement does not tell us whether the write happened.
        if (sequence.current === id) {
          setMode(null);
          await send('界面');
        }
      } finally { setSaving(false); }
    }
    const live = state.phase === 'live';
    const stop = ['live', 'paused', 'legacy', 'starting', 'stopping', 'unknown'].includes(state.phase);
    async function selectIcon(name) {
      if (stop || saving || !icon || (icon === name && name !== 'custom')) return;
      setSaving(true);
      setIconError('');
      try {
        const reply = await desktop(name);
        if (reply.kind !== 'success') {
          setIconError(reply.text || '图标未能保存，请重试。');
        } else if (reply.dockIcon && (name === 'custom' || reply.dockIcon === name)) {
          setIcon(reply.dockIcon);
        } else {
          setIconError('未收到图标保存结果，请重新打开插件。');
        }
      } catch {
        setIconError('无法连接图标设置。请保存工作，按 ⌘Q 退出 DSH 后重开。');
      } finally { setSaving(false); }
    }
    if (state.phase === 'lab') return h(Panel, { ...panel, desktop });
    const locked = stop || saving || !mode;
    const action = stop ? state.phase === 'starting' ? '取消启动' : '停止' : '启动';
    return h('section', { className:'sdk-launch', 'aria-label':'SkydiveKit 桌面语音', 'data-phase':state.phase },
      h('style',null,launchStyle),
      h('div',{className:'sdk-wrap'},
        h('div',{className:'sdk-top'}, h('div',{className:'sdk-brand'},h(Icon,{size:28}),h('span',null,'Skydive',h('b',null,'Kit'))),
          h('small',null,direct?'DeepSeek 官方 API':'DeepSeek · DSH')),
        h('div',{className:'sdk-grid'},
          h('div',{className:'sdk-hero'},
            h('div',{className:'sdk-orbit','aria-hidden':true},h('span',null,dockLogo(icon || 'whale',48))),
            h('h2',null,state.phase==='paused'?'任务已暂停':live?'正在聆听你的指令':'桌面语音助手'),
            h('div',{role:state.phase==='error'?'alert':'status'},state.text),
            h('button',{className:'sdk-start','data-stop':stop,disabled:state.phase==='stopping'||(!stop&&locked),onClick:()=>send(stop?'停止':'一键启动')},
              h('svg',{width:17,height:17,viewBox:'0 0 20 20',fill:'currentColor','aria-hidden':true},
                h('path',{d:stop?'M4 4h12v12H4z':'M5 2L18 10L5 18Z'})),action)),
          h('div',{className:'sdk-options'},
            h('div',{className:'sdk-tabs'}, ...['偏好设置','历史对话','运行检查'].map((name,i)=>h('button',{key:name,'aria-pressed':settingsTab===i,onClick:()=>setSettingsTab(i)},name))),
            settingsTab===2 ? h(DiagnosticsPanel,{desktop}) : settingsTab===1 ? h(HistoryPanel,{desktop,running:stop})
            : h('div',null,
              h('div',{className:'sdk-label'},'操作确认'),
              h('div',{className:'sdk-modes',role:'radiogroup','aria-label':'操作确认'},Object.entries(approvals).map(([key,[name]])=>h('button',{key,role:'radio','aria-checked':mode===key,disabled:locked,onClick:()=>changeMode(key)},name))),
              h('div',{className:'sdk-note','data-warn':mode==='never'},mode?approvals[mode][1]:'正在读取设置…'),
              h('div',{className:'sdk-label',style:{marginTop:24}},'浮动栏图标'),
              h('div',{className:'sdk-logotypes',role:'radiogroup','aria-label':'浮动栏图标'},Object.entries(logos).map(([key,name])=>h('button',{key,title:name,'aria-label':name,role:'radio','aria-checked':key===(icon?.startsWith('data:')?'custom':icon),disabled:locked||!icon,onClick:()=>selectIcon(key)},dockLogo(key==='custom'&&icon?.startsWith('data:')?icon:key,26)))),
              h('div',{className:'sdk-icon-help',role:iconError?'alert':undefined,'aria-live':'polite'},
                iconError || (stop ? '关闭浮动栏后可修改设置。' : icon ? '当前图标 · ' + (logos[icon] || '本机图片') + '　支持 PNG / JPEG，最大 256 KB。' : '正在读取图标…'))))),
        h('div',{className:'sdk-bottom'}, firstRun && h('div',null,'首次启动将联网下载 Electron 和本机语音组件。准备期间可取消。'), direct?'语音在本机转写。复杂指令的文字和画面直连 DeepSeek 官方 API，密钥保存在 macOS 钥匙串。':'语音在本机转写。复杂指令的文字和画面会发给 DeepSeek，截图存入本机 DSH 附件库。')));
  }

  function Desktop({ desktop }) {
    const [message, update] = useState('');
    const [managed, select] = useState(false);
    const sequence = useRef(0);
    async function send(action) {
      const id = ++sequence.current;
      update(action === '启动' ? '正在启动…' : '正在停止…');
      try {
        const result = await desktop(action === '启动' && managed ? '使用DSH并保存截图' : action);
        if (id === sequence.current) update(result.text);
      } catch {
        if (id === sequence.current) update('无法连接桌面插件。');
      }
    }
    return h('div', { className: 'sdk-watch' },
      h('div', { className: 'sdk-row' },
        button('打开桌面语音', () => send('启动'), true, message === '正在启动…'),
        button('退出浮动栏', () => send('停止'))),
      h('label', null, h('input', { type: 'checkbox', checked: managed, onChange: e => select(e.target.checked) }),
        ' 使用 DSH 的 DeepSeek 配置，并将发送的截图保存到本机 DSH 附件库'),
      h('small', null, '在浮动栏开启麦克风后可操作 Mac。非本地指令会向 DeepSeek 发送文字和屏幕画面。说“停止”或按 Esc 可中断。'),
      message && h('small', { role: 'status' }, message));
  }

  function Panel({ submit, interrupt, web, desktop }) {
    const voice = useRef(null);
    const request = useRef(null);
    const [listening, setListening] = useState('');
    const [hint, setHint] = useState('');
    const video = useRef(null);
    const stream = useRef(null);
    const generation = useRef(0);
    const observer = useRef(null);
    const conversation = useRef(null);
    const [talk, setTalk] = useState(null);
    const [voiceConsent, setVoiceConsent] = useState(false);
    const [aloud, setAloud] = useState(false);
    const [speechError, setSpeechError] = useState(false);
    const [watch, setWatch] = useState(null);
    const [consent, setConsent] = useState(false);
    const [stage, setStage] = useState('idle');
    const [task, setTask] = useState('');
    const [frame, setFrame] = useState(null);
    const [result, setResult] = useState(null);

    function invalidate() {
      generation.current++;
      voice.current?.stop();
      voice.current = null;
      if (request.current) {
        void interrupt(request.current).catch(() => {});
        request.current = null;
      }
    }
    function cancelInput() {
      invalidate();
      setListening('');
      setStage('review');
      setResult(null);
      setHint('已中断，保留原输入。已发出的模型请求可能仍会计费。');
    }
    function speak() {
      if (!frame || voice.current || document.hidden) return;
      invalidate();
      const ticket = generation.current;
      setStage('review');
      setResult(null);
      setConsent(false);
      setHint('');
      setListening('连接中');
      voice.current = dictate(setListening, (message, text) => {
        if (ticket !== generation.current) return;
        voice.current = null;
        setListening('');
        setHint(message);
        if (text) setTask(text);
      });
    }
    function release() {
      invalidate();
      conversation.current?.stop();
      conversation.current = null;
      observer.current?.();
      observer.current = null;
      stopTracks(stream.current);
      stream.current = null;
      if (video.current) video.current.srcObject = null;
    }
    function reset(message) {
      release();
      setListening('');
      setHint('');
      setConsent(false);
      setTalk(null);
      setVoiceConsent(false);
      setAloud(false);
      setSpeechError(false);
      setWatch(null);
      setFrame(null);
      setStage('idle');
      setResult(message ? { text: message, error: true } : null);
    }
    useLayoutEffect(() => {
      const close = () => reset();
      const visibility = () => {
        if (document.hidden) conversation.current?.finish('页面已隐藏');
        if (document.hidden && (voice.current || request.current)) cancelInput();
        if (document.hidden && observer.current) reset('页面已隐藏，已结束连续观察。');
      };
      const escape = event => {
        if (event.key === 'Escape' && conversation.current) {
          event.preventDefault();
          conversation.current.finish('已按 Esc 停止');
        }
        if (event.key === 'Escape' && (voice.current || request.current)) {
          event.preventDefault();
          cancelInput();
        }
      };
      document.addEventListener('keydown', escape, true);
      document.addEventListener('visibilitychange', visibility);
      window.addEventListener('pagehide', close);
      return () => {
        document.removeEventListener('keydown', escape, true);
        document.removeEventListener('visibilitychange', visibility);
        window.removeEventListener('pagehide', close);
        release();
      };
    }, []);

    async function share() {
      reset();
      if (!navigator.mediaDevices?.getDisplayMedia) {
        reset('当前环境不支持窗口共享。请在本机浏览器中打开 DSH Web，或用 /skydive 附图定位。');
        return;
      }
      setStage('choosing');
      const ticket = generation.current;
      try {
        const selected = await navigator.mediaDevices.getDisplayMedia({
          video: { displaySurface: 'window', frameRate: { ideal: 5, max: 10 } },
          audio: false, monitorTypeSurfaces: 'exclude', selfBrowserSurface: 'exclude',
          surfaceSwitching: 'exclude',
        });
        if (ticket !== generation.current) return stopTracks(selected);
        stream.current = selected;
        const [track] = selected.getVideoTracks();
        if (!track || !['window', 'browser'].includes(track.getSettings().displaySurface)) {
          reset('请选择单个窗口或浏览器标签页。无法确认来源时会停止共享。');
          return;
        }
        const ended = () => {
          if (ticket === generation.current) reset('共享已结束，不再发送截图。');
        };
        track.addEventListener('ended', ended, { once: true });
        if (track.readyState === 'ended') return ended();
        video.current.srcObject = selected;
        await video.current.play();
        if (ticket === generation.current) setStage('preview');
      } catch (error) {
        if (ticket === generation.current) reset(error.name === 'NotAllowedError'
          ? '未获得共享权限或已取消选择。' : '无法预览窗口，请检查浏览器及系统录屏权限。');
      }
    }

    function freeze() {
      try {
        const shot = capture(video.current);
        release();
        setFrame(shot);
        setStage('review');
      } catch {
        reset('画面不可用或截图过大，未发送。');
      }
    }

    function converse() {
      if (stage !== 'preview' || !voiceConsent || conversation.current || document.hidden) return;
      const source = video.current;
      const speaker = aloud ? localSpeaker(window.speechSynthesis, window.SpeechSynthesisUtterance,
        () => setSpeechError(true)) : null;
      const dialogue = createDialogue({
        speaker,
        mute: () => close(),
        sample: sampler(source),
        capture: () => capture(source),
        transcribe: async (audio, signal) => {
          const cancel = AbortSignal.any([signal, AbortSignal.timeout(12000)]);
          return (await voiceCall('dialogue', cancel, audio)).text;
        },
        send: ({ mode, task }, shot, id) => submit(task, shot.url.split(',')[1], mode === 'read' ? 'read' : undefined, id),
        interrupt,
        update: info => {
          setTalk(info);
          setResult(info.result);
        },
        end: (reason, sent, stale) => {
          reset();
          setResult({ text: reason + '。已结束语音和共享，共发送 ' + sent + ' 帧，清除 ' + stale + ' 次过时画面。' });
        },
      });
      const close = connectMic(dialogue);
      const timer = setInterval(dialogue.tick, 150);
      conversation.current = {
        finish: dialogue.finish,
        stop() { clearInterval(timer); dialogue.stop(); close(); },
      };
      setStage('dialogue');
      dialogue.tick();
    }

    function observe() {
      if (stage !== 'preview' || !consent || !task.trim() || observer.current || document.hidden) return;
      const source = video.current;
      const watcher = createObserver({
        sample: sampler(source),
        encode: () => capture(source),
        request: async (shot, previous) => {
          const reply = await submit(task.trim(), shot.url.split(',')[1], previous ?? 'start');
          return suggestion(reply, shot);
        },
        update: info => {
          setWatch(info);
          setResult(info.result);
        },
        end: (reason, sent, stale, shot, answer) => {
          reset();
          const summary = reason + '。共享已结束，共发送 ' + sent + ' 帧，忽略 ' + stale + ' 个过时结果。';
          if (shot) {
            setFrame(shot);
            setStage('review');
            setResult({ ...answer, text: summary + '末帧中，' + answer.text });
          } else {
            setResult({ text: summary });
          }
        },
      });
      const timer = setInterval(watcher.tick, watchLimits.interval);
      observer.current = () => { clearInterval(timer); watcher.stop(); };
      setStage('observing');
      watcher.tick();
    }

    async function send(read = false) {
      if (stage !== 'review' || !task.trim() || !frame || voice.current || request.current) return;
      request.current = crypto.randomUUID();
      setHint('');
      const ticket = ++generation.current;
      setStage('sending');
      setResult(null);
      try {
        const answer = await submit(task.trim(), frame.url.split(',')[1], read ? 'read' : undefined, request.current);
        if (ticket !== generation.current) return;
        setResult(read ? { text: answer.text, error: answer.kind === 'error' } : suggestion(answer, frame));
      } catch {
        if (ticket === generation.current) setResult({ error: true,
          text: 'DSH 未返回结果。请确认会话已打开、模型已配置，或在对话中附图使用 /skydive。' });
      } finally {
        if (ticket === generation.current) {
          request.current = null;
          setStage('review');
        }
      }
    }

    if (stage === 'operator') return h('section', { className: 'sdk-pane', 'aria-label': 'SkydiveKit 通用操作' },
      h('style', null, styles), h(Operator, { web, back: () => reset() }));
    if (stage === 'explore') return h('section', { className: 'sdk-pane', 'aria-label': 'SkydiveKit 网页寻答' },
      h('style', null, styles), h(Explorer, { web, back: () => reset() }));
    if (stage === 'tour') return h('section', { className: 'sdk-pane', 'aria-label': 'SkydiveKit 语音逛馆' },
      h('style', null, styles), h(VoiceLibrary, { web, back: () => reset() }));
    if (stage === 'form') return h('section', { className: 'sdk-pane', 'aria-label': 'SkydiveKit 表单填写' },
      h('style', null, styles), h(BrowserLab, { web, form: true, back: () => reset() }));
    if (stage === 'options') return h('section', { className: 'sdk-pane', 'aria-label': 'SkydiveKit 控件识别' },
      h('style', null, styles), h(BrowserLab, { web, options: true, back: () => reset() }));
    if (stage === 'browser') return h('section', { className: 'sdk-pane', 'aria-label': 'SkydiveKit 网页任务' },
      h('style', null, styles), h(BrowserLab, { web, back: () => reset() }));
    if (stage === 'batch') return h('section', { className: 'sdk-pane', 'aria-label': 'SkydiveKit 多步归档' },
      h('style', null, styles), h(ArchiveLab, { submit, back: () => reset() }));
    if (stage === 'lab') return h('section', { className: 'sdk-pane', 'aria-label': 'SkydiveKit 模拟点击' },
      h('style', null, styles), h(ClickLab, { submit, back: () => reset() }));

    const pending = stage === 'sending';
    const active = stage === 'observing';
    const chatting = stage === 'dialogue';
    return h('section', { className: 'sdk-pane', 'aria-label': 'SkydiveKit 窗口定位' },
      h('style', null, styles),
      h('div', { className: 'sdk-content' },
        h('header', null, h(Icon, { size: 30 }), h('strong', null, 'SkydiveKit'),
          h('small', null, chatting ? '● 语音对话中' : active ? '● 连续观察中' : stage === 'preview' ? '● 本机预览' : frame ? '已停止共享' : stage === 'idle' ? 'DeepSeek' : '只读模式')),
        stage === 'idle' && h(Desktop, { desktop }),
        h('div', { className: 'sdk-media' },
          h('video', { muted: true, playsInline: true, ref: video, hidden: stage !== 'preview' && !active && !chatting }),
          stage === 'idle' && h('div', { className: 'sdk-intro' },
            h(Icon, { size: 48 }), h('strong', null, '在窗口里找一个控件'),
            h('small', null, '本机预览 · 不录音 · 不自动点击'), button('选择窗口', share, true)),
          stage === 'choosing' && h('div', { className: 'sdk-intro' }, '等待浏览器共享窗口…'),
          frame && h('img', { alt: '待核对的单帧截图', src: frame.url }),
          result?.point && h('span', { className: 'sdk-point', style: result.point, 'aria-label': '建议位置' })),
        stage === 'idle' && h('div', { className: 'sdk-row' },
          button('通用操作', () => { reset(); setStage('operator'); }, true),
          button('模拟点击', () => { reset(); setStage('lab'); }),
          button('多步归档', () => { reset(); setStage('batch'); }),
          button('网页任务', () => { reset(); setStage('browser'); }),
          button('网页寻答', () => { reset(); setStage('explore'); }),
          button('语音逛馆', () => { reset(); setStage('tour'); }),
          button('控件识别', () => { reset(); setStage('options'); }),
          button('表单填写', () => { reset(); setStage('form'); })),
        watch && h('div', { className: 'sdk-watch' },
          h('div', { className: 'sdk-row' }, h('strong', null, watch.phase),
            h('small', null, '剩余 ' + watch.seconds + ' 秒')),
          h('progress', { value: watch.sent, max: watchLimits.frames, 'aria-label': '已发送帧数' }),
          h('small', null, '已发送 ' + watch.sent + ' / 6 帧 · 已忽略 ' + watch.stale + ' 个过时结果')),
        chatting && talk && h('div', { className: 'sdk-watch', 'aria-label': '语音对话状态' },
          h('div', { className: 'sdk-row' },
            h('strong', { 'aria-live': 'polite' }, talk.phase),
            h('small', null, '剩余 ' + talk.seconds + ' 秒')),
          h('small', null, talk.turns < 6 ? '以“请问”或“帮我找”开头，可以直接插话。说“停止对话”或按 Esc 结束。'
            : '已到六段上限，麦克风已关闭。按 Esc 结束共享。'),
          talk.task && h('div', null, '本轮目标 · ' + talk.task),
          aloud && h('small', null, speechError ? '本机播报不可用，请查看文字。' : '本机播报已开启 · 说“再说一遍”可重听'),
          h('div', { className: 'sdk-row' },
            h('small', null, '语音 ' + talk.turns + ' / 6 段 · 已发送 ' + talk.sent + ' 帧 · 已清除 ' + talk.stale + ' 次过时画面'),
            button('停止对话并结束共享', () => conversation.current?.finish('已手动停止')))),
        !frame && !chatting && stage !== 'idle' && h('div', { className: 'sdk-row' },
          stage === 'preview' && button('截取一帧并停止共享', freeze, true),
          button(active ? '停止观察并结束共享' : '停止共享', () => reset())),
        frame && h('small', null, frame.width + ' × ' + frame.height + ' px · 仅分析上图'),
        stage === 'preview' && h('details', { className: 'sdk-watch',
          onToggle: e => { if (e.currentTarget.open) window.speechSynthesis?.getVoices();
            else { setVoiceConsent(false); setAloud(false); } } },
          h('summary', { style: { cursor: 'pointer', fontWeight: 600 } }, '语音对话 · 边看边问'),
          h('p', null, '说“请问第一行的文件名是什么”或“帮我找下载按钮”。无需逐次确认，只读，不点击。'),
          h('small', null, '最多 60 秒、6 段语音。音频由本机 voice.py 转写。口令触发后，DSH 保存并发送当前截图和文字给 DeepSeek，最多 12 次模型调用，可能计费。请避开私密内容和背景人声。'),
          h('label', { className: 'sdk-consent', style: { marginBlock: 12 } },
            h('input', { type: 'checkbox', checked: voiceConsent, onChange: e => setVoiceConsent(e.target.checked) }),
            '同意持续录音和按口令自动发送截图与文字'),
          h('label', { className: 'sdk-consent', style: { marginBottom: 12 } },
            h('input', { type: 'checkbox', checked: aloud, onChange: e => setAloud(e.target.checked) }),
            '本机中文播报回答（建议戴耳机）'),
          button('开始语音对话', converse, true, !voiceConsent)),
        !chatting && h('label', null, frame ? '查找目标或输入读屏问题' : '查找目标', h('input', { value: task, maxLength: 500, disabled: pending || active || !!listening,
          placeholder: '例如，设计规范.pdf 左侧的复选框',
          onChange: event => { setTask(event.target.value); setHint(''); setResult(null); setConsent(false); } })),
        frame && h('div', { className: 'sdk-watch' },
          h('div', { className: 'sdk-row' },
            h('strong', null, listening || '本机中文语音'),
            listening ? h('div', { className: 'sdk-row' },
              listening === '正在听' && button('说完了', () => voice.current?.recognize(), true),
              button('取消语音', cancelInput)) :
              button(pending ? '打断并重新说' : '语音输入', speak)),
          h('small', null, '点击才使用麦克风，最多 8 秒。音频交给本机 voice.py，核对文字后手动发送。按 Esc 中断。'),
          hint && h('small', { 'aria-live': 'polite' }, hint)),
        stage === 'preview' && h('div', { className: 'sdk-watch' },
          h('strong', null, '连续观察'),
          h('small', null, '画面稳定后发送首帧，之后只在变化时发送。60 秒内最多 6 帧、12 次模型调用，可能计费。'),
          h('label', { className: 'sdk-consent' },
            h('input', { type: 'checkbox', checked: consent, disabled: !task.trim(),
              onChange: e => setConsent(e.target.checked) }),
            '同意 DSH 保存截图并自动发送给 DeepSeek'),
          button('开始连续观察', observe, true, !consent || !task.trim())),
        result && h('div', { role: result.error ? 'alert' : 'status', className: 'sdk-message' }, active && !result.point ? '本帧未能确认目标，等待画面变化。' : result.text),
        frame && h('div', { className: 'sdk-row' },
          button(pending ? '正在核对…' : '发送这一帧并定位', () => send(), true, pending || !!listening || !task.trim()),
          button('发送这一帧并提问', () => send(true), false, pending || !!listening || !task.trim()),
          button(pending ? '清除并忽略结果' : '丢弃截图', () => reset())),
        h('small', { className: 'sdk-note' }, chatting
          ? '音频仅在本机转写。画面变化会清除旧答案，隐藏页面或关闭侧栏会结束对话。已发出的请求可能仍会计费。'
          : active
          ? '正在自动发送关键帧。隐藏页面或关闭侧栏会停止观察，已发送的请求无法撤回。'
          : frame
          ? '发送后，DSH 会保存附件并将截图和输入交给 DeepSeek Flash。提问调用一次，定位最多两次，可能计费。清除本地截图不会撤回请求。'
          : '仅在确认发送后上传截图。切换或关闭侧栏标签会清除预览。请避开敏感信息。')));
  }

  function Body({ useTabInfo, sessionKey, submit, interrupt, web, desktop }) {
    const { tab } = useTabInfo();
    if (!tab.visible) return null;
    return h(Launcher, { key: sessionKey, submit, interrupt, web, desktop });
  }

  const voiceMethods = { 界面: 'panel', 状态: 'status', 一键启动: 'start', 停止: 'stop',
    all: 'approvalAll', never: 'approvalNever', whale: 'iconWhale', pointer: 'iconPointer', wave: 'iconWave',
    custom: 'iconCustom', history: 'history', clearHistory: 'clearHistory',
    saveHistory:'saveHistory', forgetHistory:'forgetHistory', diagnostics:'diagnostics' };
  async function apply(ctx) {
    const namespace = 'skydiveVoice';
    const unmount = await ctx.remote.$mount({
      package: 'dsh-skydivekit',
      descriptors: Object.values(voiceMethods).map(method => ({
        id: 'dsh-skydivekit#' + namespace + '/' + method, service: namespace, namespace, method,
        invocation: { kind: 'direct' }, parameters: [], result: { mode: 'src-json' },
      })),
    });
    ctx.inject(['remote.skydiveVoice', 'remote', 'slots'], registerPanel);
    return unmount;
  }

  async function voiceControl(ctx, action) {
    if (!Object.hasOwn(voiceMethods, action)) throw Error('Unknown voice control');
    const reply = await ctx.remote.skydiveVoice[voiceMethods[action]]();
    if (!reply.ok || typeof reply.value?.text !== 'string') throw Error('DSH voice unavailable');
    return reply.value;
  }

  async function registerPanel(ctx) {
    const desktop = action => voiceControl(ctx, action);
    // Only the opt-in lab needs a conversation for its attachment commands.
    const mode = await desktop('界面').catch(() => null);
    if (mode?.text === '实验室') {
      ctx.inject(['remote.commands', 'remote', 'sidebarRightTabs', 'slots', 'remote.skydiveVoice'], registerLab);
      return;
    }
    // DSH places New Session above the panel list. Plugins has order 0.
    ctx.slots.inject('main', function* () {
      yield ctx.slots.register({ name: 'main', key: id, inject: () => ({ desktop }) }, Launcher);
      yield ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
        name: 'sidebar.panellist', id, order: -10, label: () => 'SkydiveKit',
      }, Icon));
    });
  }

  function registerLab(ctx) {
    ctx.effect(() => ctx.sidebarRightTabs.register({
      id, kind: 'skydivekit', title: () => 'SkydiveKit',
      guide: [{ id: 'locate', order: 32, icon: Icon, title: () => 'SkydiveKit',
        description: () => '启动 DeepSeek 桌面语音控制' }],
    }));
    const name = 'sidebar.right.pane.tab';
    ctx.effect(() => ctx.slots.inject(name, () => ctx.slots.register({
      name, key: id, inject: sessionId => ({
        sessionKey: sessionId,
        async desktop(action) {
          if (Object.hasOwn(voiceMethods, action)) return voiceControl(ctx, action);
          const response = await ctx.remote.commands.execute(sessionId, '/skydive 桌面 ' + action, []);
          if (!response.ok || !response.value?.result) throw Error('DSH command unavailable');
          return response.value.result;
        },
        async web(run, command, data) {
          const response = await ctx.remote.commands.execute(sessionId, '/skydive 浏览器 ' + run + ' ' + command,
            data ? [{ type: 'image', mediaType: 'image/png', data }] : []);
          if (!response.ok || !response.value?.result) throw Error('DSH command unavailable');
          return response.value.result;
        },
        interrupt(id) {
          return ctx.remote.commands.execute(sessionId, '/skydive 中断 ' + id, []);
        },
        async submit(task, data, previous, id) {
          const mode = previous === 'read' ? '读屏' : previous === 'plan' ? '多步' : previous === 'demo' ? '演练' : previous ? '观察 ' + previous : '定位';
          const prefix = id ? '单帧 ' + id + ' ' : '';
          const response = await ctx.remote.commands.execute(sessionId, '/skydive ' + prefix + mode + ' ' + task,
            [{ type: 'image', mediaType: 'image/png', data }]);
          if (!response.ok || !response.value?.result) throw new Error('DSH command unavailable');
          return response.value.result;
        },
      }),
    }, Body)));
  }
  return { desktopState, operatorMic, operatorIntent, tourCommand, browseTour, localSpeaker, speechGate, spokenIntent, createDialogue, dictate, pcm16, createArchiveRun, readChoice, createReview, readLabPoint, verified, createObserver, changed, inject: ['slots', 'remote'], apply };
} });
