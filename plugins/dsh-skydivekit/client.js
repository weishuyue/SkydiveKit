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
    .sdk-pane .sdk-note{display:block;overflow-wrap:anywhere}
    .sdk-pane .sdk-message{border-left:3px solid #329f8e;background:#329f8e12;padding:10px 12px;border-radius:4px 9px 9px 4px}
    .sdk-pane [role=alert]{border-color:#d28a33;background:#d28a3314}
    @container (max-width:380px){.sdk-pane .sdk-content{padding:14px;gap:12px}}
  `;

  const button = (text, onClick, primary = false, disabled = false) =>
    h('button', { type: 'button', onClick, disabled, className: primary ? 'sdk-primary' : '' }, text);
  const stopTracks = stream => stream?.getTracks().forEach(track => track.stop());

  function Panel({ submit }) {
    const video = useRef(null);
    const stream = useRef(null);
    const generation = useRef(0);
    const [stage, setStage] = useState('idle');
    const [task, setTask] = useState('');
    const [frame, setFrame] = useState(null);
    const [result, setResult] = useState(null);

    function release() {
      generation.current++;
      stopTracks(stream.current);
      stream.current = null;
      if (video.current) video.current.srcObject = null;
    }
    function reset(message) {
      release();
      setFrame(null);
      setStage('idle');
      setResult(message ? { text: message, error: true } : null);
    }
    useLayoutEffect(() => {
      const close = () => reset();
      window.addEventListener('pagehide', close);
      return () => {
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
          if (ticket === generation.current) reset('共享已结束，未发送截图。');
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
      const source = video.current;
      const width = source.videoWidth;
      const height = source.videoHeight;
      const track = stream.current?.getVideoTracks()[0];
      if (!width || !height || source.readyState < 2 || track?.readyState !== 'live' || track.muted) {
        reset('画面不可用，请重新选择窗口。');
        return;
      }
      if (width > 8192 || height > 8192 || width * height > 16_777_216) {
        reset('窗口过大，请缩小窗口后重试。');
        return;
      }
      try {
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        canvas.getContext('2d').drawImage(source, 0, 0);
        release();
        const url = canvas.toDataURL('image/png');
        if (!url.startsWith('data:image/png;base64,') || url.length > 8 * 1024 * 1024) {
          reset('截图超过 6 MiB 或编码失败，请缩小窗口后重试。');
          return;
        }
        setFrame({ width, height, url });
        setStage('review');
      } catch {
        reset('截图失败，未发送。');
      }
    }

    async function send() {
      if (stage !== 'review' || !task.trim() || !frame) return;
      const ticket = ++generation.current;
      setStage('sending');
      setResult(null);
      try {
        const answer = await submit(task.trim(), frame.url.split(',')[1]);
        if (ticket !== generation.current) return;
        const match = /^建议位置 \((\d+), (\d+)\) · 截图 (\d+) × (\d+) px/.exec(answer.text);
        let point;
        if (answer.kind === 'success' && match && +match[3] === frame.width &&
            +match[4] === frame.height && +match[1] < frame.width && +match[2] < frame.height) {
          point = { left: 100 * +match[1] / frame.width + '%', top: 100 * +match[2] / frame.height + '%' };
        }
        setResult({ text: answer.text, error: answer.kind === 'error', point });
      } catch {
        if (ticket === generation.current) setResult({ error: true,
          text: 'DSH 未返回结果。请确认会话已打开、模型已配置，或在对话中附图使用 /skydive。' });
      } finally {
        if (ticket === generation.current) setStage('review');
      }
    }

    const pending = stage === 'sending';
    return h('section', { className: 'sdk-pane', 'aria-label': 'SkydiveKit 窗口定位' },
      h('style', null, styles),
      h('div', { className: 'sdk-content' },
        h('header', null, h(Icon, { size: 30 }), h('strong', null, 'SkydiveKit'),
          h('small', null, stage === 'preview' ? '● 本机预览' : frame ? '已停止共享' : '只读模式')),
        h('div', { className: 'sdk-media' },
          h('video', { muted: true, playsInline: true, ref: video, hidden: stage !== 'preview' }),
          stage === 'idle' && h('div', { className: 'sdk-intro' },
            h(Icon, { size: 48 }), h('strong', null, '在窗口里找一个控件'),
            h('small', null, '本机预览 · 不录音 · 不自动点击'), button('选择窗口', share, true)),
          stage === 'choosing' && h('div', { className: 'sdk-intro' }, '等待浏览器共享窗口…'),
          frame && h('img', { alt: '待核对的单帧截图', src: frame.url }),
          result?.point && h('span', { className: 'sdk-point', style: result.point, 'aria-label': '建议位置' })),
        !frame && stage !== 'idle' && h('div', { className: 'sdk-row' },
          stage === 'preview' && button('截取一帧并停止共享', freeze, true),
          button('停止共享', () => reset())),
        frame && h('small', null, frame.width + ' × ' + frame.height + ' px · 仅对上图定位'),
        h('label', null, '查找目标', h('input', { value: task, maxLength: 500, disabled: pending,
          placeholder: '例如，设计规范.pdf 左侧的复选框',
          onChange: event => { setTask(event.target.value); setResult(null); } })),
        result && h('div', { role: result.error ? 'alert' : 'status', className: 'sdk-message' }, result.text),
        frame && h('div', { className: 'sdk-row' },
          button(pending ? '正在核对…' : '发送这一帧并定位', send, true, pending || !task.trim()),
          button(pending ? '清除并忽略结果' : '丢弃截图', () => reset())),
        h('small', { className: 'sdk-note' }, frame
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
        async submit(task, data) {
          const response = await ctx.remote.commands.execute(sessionId, '/skydive 定位 ' + task,
            [{ type: 'image', mediaType: 'image/png', data }]);
          if (!response.ok || !response.value?.result) throw new Error('DSH command unavailable');
          return response.value.result;
        },
      }),
    }, Body)));
  }
  return { inject: ['slots', 'sidebarRightTabs', 'remote', 'remote.commands'], apply };
} });
