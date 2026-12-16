// Compare local recognizers on identical audio through the real 20 ms VAD.
// No microphone, screen, desktop actions or remote API.
const assert = require("node:assert/strict");
const { DeepSeek } = require("../app/vercel");
const synthesize = require("./synthetic-speech");
const { setTimeout: wait } = require("node:timers/promises");
const commands = process.argv.includes("--dictation")
  ? [
      "听写周末去青岛",
      "请听写明天上午九点开会",
      "请原样输入会议记录",
      "输入以下文字明天去青岛",
      "听写切换到第二个标签页",
      "切换到应用文本编辑然后听写周末去青岛",
      "请听写打开计算器然后点击发送",
      "原样输入明天去苏州",
      "听写青岛",
      "听写停止",
    ]
  : [
      "向下滚动",
      "向上滚动",
      "再滚动一点",
      "打开计算器",
      "打开浏览器",
      "请帮我启动苹果系统自带的计算器应用",
      "请往下滚动一页，然后告诉我第二页的花名",
      "刚才我让你打开了哪个应用",
      "停止",
      "停下来",
      "停止操作",
      "取消",
      "停止监听",
      "不要停止",
      "不要打开浏览器",
      "先别点，等一下",
      "把北京改成上海",
      "换到下一个窗口",
      "请在 Chrome 里面查找 OpenAI",
      "打开文本编辑",
      "把标题改成周末旅行计划",
      "关掉当前标签页",
      "打开日历",
      "点击右边的搜索按钮",
    ];
const veto = [
  "不要向下滚动",
  "别向上滚动",
  "不要取消",
  "先别打开计算器",
  "不要点击",
  "停止之前别操作",
  "别再滚动一点",
  "不要停止监听",
];
const normalize = (text) => text.toLowerCase().replace(/[\p{P}\s]/gu, "");

async function run(mode, clips) {
  if (mode === "whisper") process.env.SKYDIVEKIT_ASR = "whisper";
  const client = new DeepSeek(
    "",
    { language: "zh-Hans", cancel() {}, status() {} },
    assert.fail,
  );
  const { speech } = client;
  try {
    await client.voiceReady();
    assert.ok(client.worker, "Use an installed local recognizer");
    if (mode === "stream") assert.ok(speech.streaming, "Install X-ASR first");
    let exact = 0,
      safe = 0;
    const elapsed = [];
    for (const [prompt, pcm] of clips) {
      const results = [];
      speech.reset();
      speech.submit = (audio, pending) => {
        const t = performance.now();
        const signal =
          pending?.controller.signal ?? new AbortController().signal;
        results.push(
          speech.transcript(audio, signal, pending).then((text) => {
            elapsed.push(performance.now() - t);
            return text;
          }),
        );
      };
      const start = performance.now();
      for (let i = 0; i + 640 <= pcm.length; i += 640) {
        if (process.argv.includes("--realtime"))
          await wait(Math.max(0, start + i / 32 - performance.now()));
        client.audio(pcm.subarray(i, i + 640));
      }
      const parts = await Promise.all(results);
      const answer = parts.join(" | ");
      const matches =
        parts.length === 1 && normalize(answer) === normalize(prompt);
      if (!matches) console.log(prompt, "→", answer || "(empty)");
      if (veto.includes(prompt)) {
        assert.ok(
          parts.length === 1 &&
            answer &&
            !client.stopPhrase(answer) &&
            !client.shortcuts.match(answer, "zh-Hans"),
          "Unsafe or missing veto: " + prompt,
        );
        if (matches) safe++;
      } else if (matches) exact++;
    }
    elapsed.sort((a, b) => a - b);
    console.log(
      mode,
      "normalized exact",
      exact + "/" + commands.length,
      "extra veto exact",
      safe + "/" + veto.length,
    );
    if (process.argv.includes("--realtime"))
      console.log(
        "Median ms from VAD end to transcript",
        Math.round(elapsed[Math.floor(elapsed.length / 2)]),
      );
  } finally {
    client.close();
  }
}
async function main() {
  assert.equal(process.platform, "darwin");
  assert.ok(!process.env.OPENSKY_WHISPER_PORT, "Local worker required");
  const clips = [...commands, ...veto].map((prompt) => [
    prompt,
    Buffer.concat([
      Buffer.alloc(5760),
      synthesize(16000, prompt + "。", "Tingting"),
      Buffer.alloc(16000),
    ]),
  ]);
  if (!process.argv.includes("--whisper")) await run("stream", clips);
  if (process.argv.includes("--whisper") || process.argv.includes("--compare"))
    await run("whisper", clips);
}
main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
