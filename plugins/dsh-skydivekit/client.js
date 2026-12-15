// DSH Web client entry. React and the command transport belong to the host.
window.__ModuleLoader__.load({ id: 'dsh-skydivekit', factory(require) {
  const { createElement: h, useLayoutEffect, useRef, useState } = require('react');
  const id = 'dsh-skydivekit';

  function Icon({ size = 24 }) {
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
    .sdk-pane .sdk-media video,.sdk-pane .sdk-media img{width:100%;height:auto;display:block}
    .sdk-pane video[hidden]{display:none}
    .sdk-pane .sdk-point{position:absolute;width:19px;height:19px;transform:translate(-50%,-50%);pointer-events:none;
      border-radius:100%;box-shadow:0 0 0 2px white,0 0 0 4px #e03339;border:2px solid #e03339}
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

  function Panel({ submit }) {
    const video = useRef(null);
    const stream = useRef(null);
    const generation = useRef(0);
    const observer = useRef(null);
    const [watch, setWatch] = useState(null);
    const [consent, setConsent] = useState(false);
    const [stage, setStage] = useState('idle');
    const [task, setTask] = useState('');
    const [frame, setFrame] = useState(null);
    const [result, setResult] = useState(null);

    function release() {
      generation.current++;
      observer.current?.();
      observer.current = null;
      stopTracks(stream.current);
      stream.current = null;
      if (video.current) video.current.srcObject = null;
    }
    function reset(message) {
      release();
      setConsent(false);
      setWatch(null);
      setFrame(null);
      setStage('idle');
      setResult(message ? { text: message, error: true } : null);
    }
    useLayoutEffect(() => {
      const close = () => reset();
      const visibility = () => {
        if (document.hidden && observer.current) reset('页面已隐藏，已结束连续观察。');
      };
      document.addEventListener('visibilitychange', visibility);
      window.addEventListener('pagehide', close);
      return () => {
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

    async function send() {
      if (stage !== 'review' || !task.trim() || !frame) return;
      const ticket = ++generation.current;
      setStage('sending');
      setResult(null);
      try {
        const answer = await submit(task.trim(), frame.url.split(',')[1]);
        if (ticket !== generation.current) return;
        setResult(suggestion(answer, frame));
      } catch {
        if (ticket === generation.current) setResult({ error: true,
          text: 'DSH 未返回结果。请确认会话已打开、模型已配置，或在对话中附图使用 /skydive。' });
      } finally {
        if (ticket === generation.current) setStage('review');
      }
    }

    const pending = stage === 'sending';
    const active = stage === 'observing';
    return h('section', { className: 'sdk-pane', 'aria-label': 'SkydiveKit 窗口定位' },
      h('style', null, styles),
      h('div', { className: 'sdk-content' },
        h('header', null, h(Icon, { size: 30 }), h('strong', null, 'SkydiveKit'),
          h('small', null, active ? '● 连续观察中' : stage === 'preview' ? '● 本机预览' : frame ? '已停止共享' : '只读模式')),
        h('div', { className: 'sdk-media' },
          h('video', { muted: true, playsInline: true, ref: video, hidden: stage !== 'preview' && !active }),
          stage === 'idle' && h('div', { className: 'sdk-intro' },
            h(Icon, { size: 48 }), h('strong', null, '在窗口里找一个控件'),
            h('small', null, '本机预览 · 不录音 · 不自动点击'), button('选择窗口', share, true)),
          stage === 'choosing' && h('div', { className: 'sdk-intro' }, '等待浏览器共享窗口…'),
          frame && h('img', { alt: '待核对的单帧截图', src: frame.url }),
          result?.point && h('span', { className: 'sdk-point', style: result.point, 'aria-label': '建议位置' })),
        watch && h('div', { className: 'sdk-watch' },
          h('div', { className: 'sdk-row' }, h('strong', null, watch.phase),
            h('small', null, '剩余 ' + watch.seconds + ' 秒')),
          h('progress', { value: watch.sent, max: watchLimits.frames, 'aria-label': '已发送帧数' }),
          h('small', null, '已发送 ' + watch.sent + ' / 6 帧 · 已忽略 ' + watch.stale + ' 个过时结果')),
        !frame && stage !== 'idle' && h('div', { className: 'sdk-row' },
          stage === 'preview' && button('截取一帧并停止共享', freeze, true),
          button(active ? '停止观察并结束共享' : '停止共享', () => reset())),
        frame && h('small', null, frame.width + ' × ' + frame.height + ' px · 仅对上图定位'),
        h('label', null, '查找目标', h('input', { value: task, maxLength: 500, disabled: pending || active,
          placeholder: '例如，设计规范.pdf 左侧的复选框',
          onChange: event => { setTask(event.target.value); setResult(null); setConsent(false); } })),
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
          button(pending ? '正在核对…' : '发送这一帧并定位', send, true, pending || !task.trim()),
          button(pending ? '清除并忽略结果' : '丢弃截图', () => reset())),
        h('small', { className: 'sdk-note' }, active
          ? '正在自动发送关键帧。隐藏页面或关闭侧栏会停止观察，已发送的请求无法撤回。'
          : frame
          ? '发送后，DSH 会保存附件并将截图和目标交给 DeepSeek Flash，最多调用两次，可能计费。清除本地截图不会撤回请求。'
          : '仅在确认发送后上传截图。切换或关闭侧栏标签会清除预览。请避开敏感信息。')));
  }

  function Body({ useTabInfo, sessionKey, submit }) {
    const { tab } = useTabInfo();
    return tab.visible ? h(Panel, { key: sessionKey, submit }) : null;
  }

  function apply(ctx) {
    ctx.effect(() => ctx.sidebarRightTabs.register({
      id, kind: 'skydivekit', title: () => 'SkydiveKit',
      guide: [{ id: 'locate', order: 32, icon: Icon, title: () => 'SkydiveKit',
        description: () => '预览窗口并定位控件' }],
    }));
    const name = 'sidebar.right.pane.tab';
    ctx.effect(() => ctx.slots.inject(name, () => ctx.slots.register({
      name, key: id, inject: sessionId => ({
        sessionKey: sessionId,
        async submit(task, data, previous) {
          const mode = previous ? '观察 ' + previous : '定位';
          const response = await ctx.remote.commands.execute(sessionId, '/skydive ' + mode + ' ' + task,
            [{ type: 'image', mediaType: 'image/png', data }]);
          if (!response.ok || !response.value?.result) throw new Error('DSH command unavailable');
          return response.value.result;
        },
      }),
    }, Body)));
  }
  return { createObserver, changed, inject: ['slots', 'sidebarRightTabs', 'remote', 'remote.commands'], apply };
} });
