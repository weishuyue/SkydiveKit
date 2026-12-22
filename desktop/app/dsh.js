// Private parent pipe. Only model input, never credentials, crosses the pipe.
const { Socket } = require("node:net");
const { createInterface } = require("node:readline");
const keychain =
  process.env.SKYDIVEKIT_DSH === "1" &&
  process.env.SKYDIVEKIT_DSH_LISTEN === "1" &&
  process.env.SKYDIVEKIT_DSH_MODEL === "keychain";
const managed =
  keychain ||
  (process.env.SKYDIVEKIT_DSH === "1" &&
    process.env.SKYDIVEKIT_DSH_MODEL === "1");
const oneClick = managed && process.env.SKYDIVEKIT_DSH_LISTEN === "1";
const attached = Promise.withResolvers();
let request, channel;
function voiceState(state) {
  if (oneClick && channel?.writable) channel.write(state + "\n");
}
function transport(pipe) {
  let serial = 0,
    current;
  const fail = () => current?.fail();
  pipe.on("error", fail);
  pipe.on("close", fail);
  function receive(line) {
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      return fail();
    }
    if (!current || message.id !== current.id) return;
    if (!message.choice) return fail();
    current.push(message.choice);
  }
  async function post(url, { body, signal }) {
    signal.throwIfAborted();
    if (
      url !== "https://api.deepseek.com/chat/completions" ||
      !pipe.writable ||
      current
    )
      throw Error("DSH connection unavailable.");
    const id = ++serial;
    const error = () =>
      Error("DSH DeepSeek request failed. Check your model connection.");
    function clear() {
      signal.removeEventListener("abort", abort);
      if (current?.id === id) current = null;
    }
    function abort() {
      if (current?.id !== id) return;
      if (pipe.writable)
        pipe.write(JSON.stringify({ id, cancel: true }) + "\n");
      current.fail();
    }
    const stream = new ReadableStream({
      start(controller) {
        current = {
          id,
          fail() {
            clear();
            controller.error(signal.reason ?? error());
          },
          push(choice) {
            controller.enqueue(
              Buffer.from(
                "data: " + JSON.stringify({ choices: [choice] }) + "\n\n",
              ),
            );
            if (choice.finish_reason) {
              clear();
              controller.close();
            }
          },
        };
        signal.addEventListener("abort", abort, { once: true });
        pipe.write(JSON.stringify({ id, body: JSON.parse(body) }) + "\n");
      },
      cancel: abort,
    });
    return new Response(stream, {
      headers: { "content-type": "text/event-stream" },
    });
  }
  return { receive, post };
}
async function attach({ quit, show, permissions, configured, requestAccess }) {
  const pipe = new Socket({ fd: 3, readable: true, writable: true });
  const startup = new AbortController();
  const close = () => {
    if (startup.signal.aborted) return;
    startup.abort();
    quit();
  };
  pipe.once("error", close);
  pipe.once("close", close);
  const adapter = managed && !keychain && transport(pipe);
  if (adapter) request = adapter.post;
  createInterface({ input: pipe })
    .on("line", (line) => {
      if (line === "quit") return close();
      if (line === "show") return show();
      if (adapter) adapter.receive(line);
    })
    .on("error", close);
  if (keychain) {
    try {
      request = await require("./deepseek-keychain").officialConnection(
        startup.signal,
      );
    } catch {
      if (!startup.signal.aborted && pipe.writable)
        pipe.write("failed keychain\n");
      return;
    }
  }
  if (oneClick && requestAccess) {
    try {
      await requestAccess((permission) => {
        if (!startup.signal.aborted && pipe.writable)
          pipe.write("access " + permission + "\n");
      }, startup.signal);
    } catch {
      // Report the actual missing permission even when macOS declines the request.
    }
  }
  if (startup.signal.aborted || !pipe.writable) return;
  const state = permissions();
  const ready = ["input", "screen", "mic"]
    .map((key) => Number(state[key] === "ready"))
    .join("");
  pipe.write(
    "ready " +
      ready +
      " " +
      Number(configured || managed) +
      (keychain
        ? " keychain listen\n"
        : oneClick
          ? " dsh listen\n"
          : managed
            ? " dsh\n"
            : "\n"),
  );
  channel = pipe;
  attached.resolve(ready === "111");
}
function dialogue(question, answer) {
  if (oneClick && channel?.writable)
    channel.write(
      "dialogue " +
        JSON.stringify({
          question: question.slice(0, 1000),
          answer: String(answer).slice(0, 3000),
        }) +
        "\n",
    );
}
function runReport(report) {
  if (oneClick && channel?.writable)
    channel.write("runreport " + JSON.stringify(report) + "\n");
}
module.exports = {
  runReport,
  attach,
  oneClick,
  keychain,
  voiceState,
  dialogue,
  transport,
  managed,
  ready: attached.promise,
  post: (...args) => request(...args),
};
