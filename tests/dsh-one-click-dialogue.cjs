// Exercise a real voice session from the production DSH launcher. Only the
// synthetic microphone, two canvas colors and completed text can reach DSH.
const assert = require('node:assert/strict');
const speech = require('../desktop/scripts/synthetic-speech');
const provider = require('../desktop/app/vercel');

function replay(index) {
  const content = ['蓝色', '这是一篇很长的文章', '蓝色、绿色'][index];
  const stream = new ReadableStream({
    start(controller) {
      const send = choice => controller.enqueue(Buffer.from('data: ' + JSON.stringify({ choices: [choice] }) + '\n\n'));
      send({ delta: { content } });
      // The middle request stays open until the next real speech onset.
      if (index === 1) return;
      send({ delta: {}, finish_reason: 'stop' });
      controller.close();
    },
  });
  return new Response(stream, { headers: { 'content-type': 'text/event-stream' } });
}

module.exports = function dialogue({ play, stop, run, live }) {
  const say = text => speech(16000, text, 'Tingting').toString('base64');
  const first = say('请只回答画面中圆形的颜色。');
  const long = say('请用两千字详细介绍大海。');
  const follow = say('请按顺序告诉我第一次和现在的圆形分别是什么颜色。');
  let stage = 'first question', calls = 0, old, answer, interrupted = false, spoken = false;
  let injectFault = !live;
  const checked = new Set();
  provider.DeepSeek = class extends provider.DeepSeek {
    constructor(key, callbacks, post) {
      assert.ok(!key && !process.env.DEEPSEEK_API_KEY && typeof post === 'function');
      super(key, {
        ...callbacks,
        act: assert.fail,
        cancel() {
          // A user takeover cancels the real request. Record that outcome
          // instead of waiting for an answer that can never arrive.
          if (stage === 'first answer' || stage === 'follow-up answer' || stage === 'long response') {
            stage = 'cancelled at ' + stage;
            setTimeout(() => play(stop), 500);
          }
          callbacks.cancel();
        },
        observe: () => '',
        point: () => false,
        async frame(background) {
          const frame = await callbacks.frame(background);
          const check = await run('display === window.testDisplay && video.srcObject === display && frameCanvas.width === 640 && frameCanvas.height === 480 && [frameCanvas.toDataURL("image/jpeg", 0.78), ...frameCanvas.getContext("2d").getImageData(320,240,1,1).data]');
          assert.ok(check && frame === check[0]);
          if (check[1] < 30 && (check[2] > 180 || check[3] > 180)) checked.add(frame);
          return frame;
        },
        status(text) {
          callbacks.status(text);
          if (stage === 'long response' && /[\u4e00-\u9fff]/.test(text)) {
            stage = 'interrupting';
            play(follow, '#00da30');
          }
        },
        done(text) {
          callbacks.done(text);
          if (stage === 'recovering' && text.includes('未能使用 DeepSeek')) {
            stage = 'first question';
            setTimeout(async () => {
              assert.ok(await run(`paused && voice && $("state").textContent===tr("Paused") &&
                !$("identity").classList.contains("listening") &&
                document.querySelector("#go .resume").getBoundingClientRect().width > 0 &&
                !document.querySelector("#go .waves").offsetWidth &&
                document.querySelector("#command img").naturalWidth>0 &&
                document.querySelector("#command img").src.endsWith("deepseek-color.svg")`));
              await run('$("go").click()');
              await new Promise(resolve => setTimeout(resolve,250));
              assert.ok(await run('!paused && voice && stream.active && display.active && document.querySelector("#go .pauseIcon").getBoundingClientRect().width>0'));
              play(first, '#003cff');
            }, 3000);
          } else if (stage === 'first answer' && /蓝|藍/.test(text)) {
            answer = text;
            stage = 'long question';
            play(long, '#003cff');
          } else if (stage === 'follow-up answer' && /[蓝藍][\s\S]*[绿綠]/.test(text)) {
            stage = 'stopping';
            play(stop);
          } else {
            stage = 'unexpected completion at ' + stage;
            play(stop);
          }
        },
        endVoice() {
          spoken = true;
          callbacks.endVoice();
        },
      }, async (url, options) => {
        const { messages, model } = JSON.parse(options.body);
        const parts = messages.at(-1).content;
        assert.equal(model, 'deepseek-flash');
        assert.equal(parts.length, 2);
        assert.equal(parts[0].type, 'text');
        assert.ok(checked.has(parts[1].image_url.url));
        assert.equal(messages.length, calls ? 4 : 2);
        if (calls) assert.equal(messages[2].content, answer);
        const pixel = await run('Array.from(frameCanvas.getContext("2d").getImageData(320,240,1,1).data)');
        if (calls === 0) {
          assert.equal(stage, 'first question');
          assert.ok(pixel[3] && pixel[2] > 180 && pixel[1] < 100);
          if (injectFault) {
            injectFault = false;
            stage = 'recovering';
            return new Response('malformed');
          }
          stage = 'first answer';
        } else if (calls === 1) {
          assert.equal(stage, 'long question');
          old = options.signal;
          old.addEventListener('abort', () => { interrupted = stage === 'interrupting'; }, { once: true });
          stage = 'long response';
        } else {
          assert.equal(calls, 2);
          assert.equal(stage, 'interrupting');
          assert.ok(interrupted && old.aborted);
          assert.ok(pixel[1] > 180 && pixel[2] < 100);
          stage = 'follow-up answer';
        }
        const index = calls++;
        return live ? post(url, options) : replay(index);
      });
    }
  };
  return {
    start: () => play(first, '#003cff'),
    result: () => spoken && stage === 'stopping' && calls === 3 && interrupted
      ? 'blue interrupted green stopped' : 'failed at ' + stage + ' after ' + calls + ' requests',
  };
};
