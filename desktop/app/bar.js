const $ = (id) => document.getElementById(id);
const input = $("prompt");
const defaultPrompt = input.placeholder;
let wording;
function applyLanguage(settings) {
  const entry = settings.languages.find((l) => l.id === settings.language);
  wording = entry?.status;
  input.lang = $("answer").lang = entry?.id || "";
  input.placeholder =
    entry?.examples && entry.id !== "en"
      ? "“" + entry.examples[0] + "”"
      : tr(defaultPrompt);
  refresh();
}
let voice = false,
  busy = false,
  paused = false,
  stream,
  context,
  recorder,
  display,
  opening,
  version = 0,
  displayVersion = 0;
const video = document.createElement("video");
video.muted = true;
const panel = document.querySelector("main");
function resizeBar() {
  const style = getComputedStyle(panel);
  const height =
    panel.offsetHeight +
    parseFloat(style.marginTop) +
    parseFloat(style.marginBottom);
  sky.send("resize", height, !$("settings").hidden);
}
new ResizeObserver(resizeBar).observe(panel);

// The live state already has a dedicated line. Avoid opening an answer
// panel for a second copy of "Listening" on every quiet turn.
let listeningMessage = false;
function syncResponse() {
  $("response").hidden =
    !$("answer").textContent ||
    (listeningMessage && voice && !$("identity").hidden);
}
function refresh() {
  const text = !!input.value.trim();
  $("go").classList.toggle("text", text);
  $("go").classList.toggle("voice", voice);
  $("go").classList.toggle("paused", paused);
  $("go").title = text
    ? tr("Run command")
    : paused
      ? tr("Resume listening")
      : voice
        ? tr("End voice")
        : tr("Start voice");
  if (prefs?.oneClick) $("go").title = paused ? "开始" : "暂停";
  $("go").setAttribute("aria-label", $("go").title);
  $("stop").hidden = !prefs?.oneClick && !busy && !voice;
  $("state").textContent = paused
    ? tr("Paused")
    : voice
      ? prefs?.liveModels?.[prefs.provider] || prefs?.provider === "minicpm"
        ? tr("Sharing mic + screen")
        : wording?.listening || tr("Listening")
      : busy
        ? wording?.working || tr("Working")
        : "";
  if (prefs?.oneClick && voice && !paused && busy && !listeningMessage)
    $("state").textContent = "执行中";
  $("identity").classList.toggle("listening", voice && !paused);
  $("identity").classList.toggle("paused", paused);
  syncResponse();
}
function status(text) {
  listeningMessage = text === "Listening…" || text === tr("Listening…");
  $("answer").textContent =
    wording && text === "Listening…"
      ? wording.listening + "…"
      : wording && text === "Done"
        ? wording.done
        : text;
  if (prefs?.oneClick) {
    $("answer").textContent = $("answer")
      .textContent.replaceAll("**", "")
      .split(/\n\s*\|/)[0]
      .trim()
      .slice(0, 150);
    refresh();
  } else syncResponse();
  $("answer").scrollTop = $("answer").scrollHeight;
}
function fail(e) {
  status(
    tr(e.message.replace(/^Error invoking remote method '[^']+': Error: /, "")),
  );
}
input.oninput = () => {
  refresh();
  if (input.value.length === 1 && $("settings").hidden) sky.send("warm");
};
$("dismiss").onclick = () => status("");
function release() {
  version++;
  releaseDisplay();
}
function releaseDisplay() {
  displayVersion++;
  if (recorder?.state === "recording") recorder.stop();
  display?.getTracks().forEach((t) => t.stop());
  display = null;
  video.srcObject = null;
  frameCanvas.width = 0;
  opening = null;
}
function reset() {
  release();
  context?.close();
  context = null;
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  paused = voice = busy = false;
  refresh();
}
async function startVoice(automatic) {
  const v = version;
  const session = await sky.invoke("voice", automatic);
  if (v !== version || !session) return;
  voice = true;
  refresh();
  const mic = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
  });
  if (v !== version) {
    mic.getTracks().forEach((t) => t.stop());
    return;
  }
  stream = mic;
  stream.getAudioTracks()[0].onended = () => {
    if (stream === mic) sky.send("stop", "mic");
  };
  context = new AudioContext({ sampleRate: session.rate || 24000 });
  await context.audioWorklet.addModule("audio.js");
  if (v !== version) return;
  const processor = new AudioWorkletNode(context, "pcm");
  // For a DSH start the first packet acknowledges a complete voice session.
  let ready = !prefs?.oneClick;
  processor.port.onmessage = (e) => {
    if (ready && voice && v === version) sky.send("audio", e.data);
  };
  context
    .createMediaStreamSource(stream)
    .connect(processor)
    .connect(context.destination);
  await context.resume();
  if (v === version && session.capture) await capture();
  if (v === version && prefs?.oneClick) {
    if (!mic.active || context.state !== "running" || !display?.active)
      throw Error("Voice capture unavailable");
    ready = true;
  }
}
$("command").onsubmit = async (e) => {
  e.preventDefault();
  if (!$("settings").hidden) return;
  if (prefs?.oneClick) {
    if (voice) sky.send(paused ? "resume" : "pause");
    return;
  }
  if (input.value.trim()) {
    sky.send("command", input.value);
    input.value = "";
    refresh();
  } else if (paused) sky.send("resume");
  else if (voice) sky.send("stop");
  else await beginVoice();
};
async function beginVoice(automatic = false) {
  const requested = version;
  try {
    if (!prefs?.onboarded) {
      await openSettings();
      return;
    }
    await startVoice(automatic);
  } catch (e) {
    // Stop can close the AudioContext while addModule is still loading.
    // A cancelled start must never shut down the next recording.
    if (requested !== version) return;
    sky.send(
      "stop",
      !voice
        ? "asr"
        : !stream || context?.state !== "running"
          ? "mic"
          : "screen",
    );
    setTimeout(() => fail(e), 60);
  }
}
$("stop").onclick = () => sky.send(prefs?.oneClick ? "hide" : "stop");
document.onkeydown = (e) => {
  if (e.isComposing) return;
  if (e.key === "Escape") {
    if (!$("settings").hidden) $("back").click();
    else sky.send("hide");
  }
};
function capture() {
  if (opening) return opening;
  const v = displayVersion;
  opening = (async () => {
    const s = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: 24 },
      audio: false,
    });
    if (v !== displayVersion) {
      s.getTracks().forEach((t) => t.stop());
      throw Error("Cancelled");
    }
    display = s;
    s.getVideoTracks()[0].onended = () => {
      if (s === display) sky.send("stop", "screen");
    };
    video.srcObject = s;
    await video.play();
    if (v !== displayVersion || display !== s) throw Error("Cancelled");
  })();
  return opening;
}
const frameCanvas = document.createElement("canvas");
async function media(kind, arg) {
  if (kind === "switchDisplay") {
    // Keep the live microphone, audio worklet and speech session intact.
    releaseDisplay();
    if (arg) {
      if (!voice) throw Error("Cancelled");
      await capture();
    }
    return true;
  }
  const v = displayVersion;
  await capture();
  if (v !== displayVersion) throw Error("Cancelled");
  if (kind === "record") {
    const parts = [];
    const blob = await new Promise((resolve, reject) => {
      recorder = new MediaRecorder(display, { mimeType: "video/webm" });
      const current = recorder;
      current.ondataavailable = (e) => parts.push(e.data);
      current.onerror = () => reject(Error("Recording failed"));
      current.onstop = () => resolve(new Blob(parts));
      current.start();
      setTimeout(() => {
        if (current.state === "recording") current.stop();
      }, arg * 1000);
    });
    return blob.arrayBuffer();
  }
  const { videoWidth: w, videoHeight: h } = video;
  const c = kind === "crop" ? document.createElement("canvas") : frameCanvas;
  const r = kind === "crop" ? arg : { x: 0, y: 0, w: 1000, h: 1000 };
  const scale = kind === "crop" ? 1 : Math.min(1, 1440 / Math.max(w, h));
  const width = Math.max(1, Math.round(((w * r.w) / 1000) * scale));
  const height = Math.max(1, Math.round(((h * r.h) / 1000) * scale));
  if (c.width !== width) c.width = width;
  if (c.height !== height) c.height = height;
  c.getContext("2d").drawImage(
    video,
    (w * r.x) / 1000,
    (h * r.y) / 1000,
    (w * r.w) / 1000,
    (h * r.h) / 1000,
    0,
    0,
    c.width,
    c.height,
  );
  if (kind === "frame" && arg?.dock) {
    const [x, y, w, h] = arg.dock,
      ctx = c.getContext("2d");
    // Exclude the assistant itself from model input and visual change checks.
    ctx.fillStyle = "#e5e8ef";
    ctx.fillRect(
      Math.floor(x * width),
      Math.floor(y * height),
      Math.ceil(w * width) + 1,
      Math.ceil(h * height) + 1,
    );
  }
  return kind === "crop" ? c.toDataURL() : c.toDataURL("image/jpeg", 0.78);
}
sky.on("ui", async (name, data) => {
  if (name === "updateProgress") {
    $("checkUpdates").disabled = !!data;
    $("updateStatus").textContent = data || tr("Updates from GitHub");
    return;
  }
  switch (name) {
    case "setup":
      input.value = data;
      refresh();
      if ($("settings").hidden) $("gear").click();
      break;
    case "reconnect":
      if ($("settings").hidden) openSettings(null, true);
      break;
    case "model":
      displayModel(prefs.provider, data);
      break;
    case "focus":
      input.focus();
      break;
    case "status":
      status(data);
      break;
    case "goal":
      $("activeModel").textContent = "DeepSeek";
      $("goal").textContent = $("goal").title = data;
      break;
    case "progress":
      if (prefs?.oneClick) $("activeModel").textContent = data;
      break;
    case "muted":
      for (const track of [
        ...(stream?.getTracks() || []),
        ...(display?.getTracks() || []),
      ])
        track.enabled = !data;
      break;
    case "paused":
      paused = voice && data;
      refresh();
      break;
    case "busy":
      busy = data;
      refresh();
      break;
    case "reset":
      reset();
      break;
    case "release":
      release();
      break;
    case "cancel":
      if (recorder?.state === "recording") recorder.stop();
      break;
    case "media":
      try {
        sky.send("result", data.id, await media(data.kind, data.arg));
      } catch (e) {
        sky.send("result", data.id, null, e.message);
      }
  }
});
input.focus();
