"""One user-requested, synthetic Qianwen Token Plan turn for the Codex skill."""
import base64
import ctypes
import http.client
import io
import json
import os
from pathlib import Path
import re
import secrets
import ssl
import subprocess
import sys
import time

import websocket
from PIL import Image, ImageDraw


HOST = "token-plan.maas.qianwenaiapi.com"
API = "/compatible-mode/v1"
MODELS = {"vision": "qwen3.8-flash", "audio": "qwen-audio-3.0-realtime-plus",
          "omni": "qwen3.8-omni-flash-realtime"}
COLORS = {"红": "#ef2020", "蓝": "#1854ed", "黄": "#ffe500", "绿": "#0ab23f"}
COMMANDS = {"停止": "停止任务", "查询": "查询包裹", "取消": "取消任务"}
INTENTS = {"查询": "lookup", "停止": "stop", "取消": "cancel"}
SPEECH = r"""
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
$m = New-Object System.IO.MemoryStream
try {
  $voice = $s.GetInstalledVoices() | Where-Object {
    $_.Enabled -and $_.VoiceInfo.Culture.Name -eq 'zh-CN'
  } | Select-Object -First 1
  if (!$voice) { throw 'Chinese voice unavailable' }
  $s.SelectVoice($voice.VoiceInfo.Name)
  $fmt = [System.Speech.AudioFormat.SpeechAudioFormatInfo]::new(16000,
      [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen,
      [System.Speech.AudioFormat.AudioChannel]::Mono)
  $s.SetOutputToAudioStream($m,$fmt)
  $s.Speak('__UTTERANCE__')
  $s.SetOutputToNull()
  [Console]::Write([Convert]::ToBase64String($m.ToArray()))
} finally {
  $s.Dispose()
  $m.Dispose()
}
"""
QUESTION = "请问图中的圆形是什么颜色？只说颜色。"


class Stop(Exception):
    """Only call with fixed, public reason codes."""


def credentials(env):
    if env.get("QIANWEN_OPENAI_BASE_URL") not in ("https://" + HOST + API, "https://" + HOST + API + "/"):
        raise Stop("plan_endpoint_required")
    token = env.get("QIANWEN_TOKEN_PLAN_API_KEY", "")
    if not re.fullmatch(r"sk-sp-[a-zA-Z0-9_.-]{8,256}", token):
        raise Stop("plan_key_required")
    return "Bearer " + token


def synthesize(utterance):
    if utterance not in (*COMMANDS.values(), QUESTION):
        raise Stop("unknown_fixture")
    root = Path(os.environ["SystemRoot"])
    ps = root / "System32/WindowsPowerShell/v1.0/powershell.exe"
    # No key, profile, user script, microphone, speaker or audio file in this process.
    environment = {k: os.environ[k] for k in ("SystemRoot", "WINDIR", "SystemDrive", "TEMP", "TMP")}
    environment["PATH"] = str(root / "System32")
    try:
        output = subprocess.run(
            [str(ps), "-NoLogo", "-NoProfile", "-NonInteractive", "-Command",
             SPEECH.replace("__UTTERANCE__", utterance)],
            env=environment, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
            cwd=str(root / "System32"), creationflags=subprocess.CREATE_NO_WINDOW, timeout=15, check=True)
        pcm = base64.b64decode(output.stdout, validate=True)
    except (OSError, ValueError, subprocess.SubprocessError):
        raise Stop("local_zh_synthesis_failed") from None
    if len(pcm) % 2 or not 6400 <= len(pcm) <= 192000 or not any(pcm) or pcm.startswith(b"RIFF"):
        raise Stop("invalid_pcm")
    return pcm


def image_fixture():
    color, other = secrets.SystemRandom().sample(list(COLORS), 2)
    img = Image.new("RGB", (640, 480), "white")
    draw = ImageDraw.Draw(img)
    draw.ellipse((64, 128, 288, 352), fill=COLORS[color])
    draw.rectangle((352, 128, 576, 352), fill=COLORS[other])
    data = io.BytesIO()
    img.save(data, format="JPEG", quality=90)
    encoded = base64.b64encode(data.getvalue()).decode("ascii")
    if len(encoded) > 256000:
        raise Stop("invalid_jpeg")
    return encoded, color


def matches(text, expected):
    text = re.sub(r"[\s，。？！,.?!、：“”\"']", "", text)
    return text in (expected, COMMANDS.get(expected, expected + "色"))


def http_status(status, result):
    result["http_status"] = status
    if 300 <= status < 400:
        raise Stop("redirect_blocked")
    if status in (401, 403):
        raise Stop("authorization_rejected")
    if status == 429:
        raise Stop("rate_or_quota_limit")
    if status >= 400:
        raise Stop("request_rejected")


def vision(auth, result):
    image, expected = image_fixture()
    data = {"model": MODELS["vision"], "max_tokens": 32, "enable_thinking": False,
            "messages": [{"role": "user", "content": [
                {"type": "image_url", "image_url": {"url": "data:image/jpeg;base64," + image}},
                {"type": "text", "text": QUESTION}]}]}
    connection = http.client.HTTPSConnection(HOST, timeout=25, context=ssl.create_default_context())
    try:
        result["phase"] = "request"
        connection.request("POST", API + "/chat/completions", body=json.dumps(data).encode(),
                           headers={"Content-Type": "application/json", "Authorization": auth})
        result["images_sent"] = 1
        response = connection.getresponse()
        http_status(response.status, result)
        if response.status != 200:
            raise Stop("unexpected_http_status")
        content = json.loads(response.read(65536))["choices"][0]["message"]["content"]
        result["color_match"] = matches(content, expected)
        if not result["color_match"]:
            raise Stop("color_mismatch")
    finally:
        connection.close()


def receive(ws, until, deadline, result, text, command, turn=None):
    for _ in range(512):
        left = deadline - time.monotonic()
        if left <= 0:
            raise Stop("timeout")
        ws.settimeout(min(15.0, left))
        raw = ws.recv()
        if not raw or len(raw) > 2_000_000:
            raise Stop("closed_or_oversized")
        try:
            data = json.loads(raw)
        except (json.JSONDecodeError, UnicodeError):
            raise Stop("non_json_event") from None
        if not isinstance(data, dict):
            raise Stop("invalid_event")
        event = data.get("type")
        if event == "error" or ("code" in data and not event) or "error" in data:
            # Do not echo provider text, URLs, request IDs, transcripts or headers.
            err = data.get("error")
            if not isinstance(err, dict):
                err = data
            code = err.get("code")
            if code in {"InvalidApiKey", "invalid_api_key", "access_denied", "AccessDenied",
                        "ModelNotFound", "model_not_found", "InvalidParameter", "invalid_request_error",
                        "ModelNotSupported", "UnsupportedModel", "InvalidModel", "Throttling",
                        "AccessDenied.Unpurchased", "AllocationQuota.FreeTierOnly",
                        "Model.AccessDenied", "InvalidParameter.Model", "InvalidRequest",
                        "Forbidden", "PermissionDenied", "InvalidModelId", "ModelNotAvailable"}:
                result["error_code"] = code
            message = str(err.get("message", "")).lower()
            if any(w in message for w in ("model is not supported", "unsupported model", "not support",
                                           "does not support", "not available for", "不支持")):
                result["category"] = "unsupported"
            elif any(w in message for w in ("permission", "access denied", "no access", "not authorized", "权限")):
                result["category"] = "permission"
            elif any(w in message for w in ("not exist", "not found", "不存在")):
                result["category"] = "unavailable"
            raise Stop("provider_error")
        if not event:
            raise Stop("missing_event_type")
        if event == "conversation.item.input_audio_transcription.failed" and command:
            raise Stop("asr_failed")
        if event == "conversation.item.input_audio_transcription.completed" and command:
            if turn is not None:
                if "asr" in turn:
                    raise Stop("duplicate_asr")
                turn["asr"] = data.get("item_id")
            result["asr_match"] = matches(data["transcript"], command)
        if event == "response.audio.delta":
            pcm = base64.b64decode(data["delta"], validate=True)
            if pcm and len(pcm) % 2 == 0:
                result["output_audio_bytes"] += len(pcm)
                result["audio_chunks"] += 1
        if event == "response.audio_transcript.delta":
            text.append(data["delta"])
        if event == "response.audio_transcript.done" and data.get("transcript"):
            if turn is not None:
                if "reply" in turn:
                    raise Stop("duplicate_reply")
                turn["reply"] = data["transcript"]
            text[:] = [data["transcript"]]
        if event == until:
            return data
        if event == "response.done":
            raise Stop("unexpected_response")
    raise Stop("event_limit")


def realtime(mode, auth, result, fixture=None):
    omni = mode == "omni"
    result["phase"] = "fixture"
    turn = None
    if fixture is not None:
        if mode != "audio" or fixture not in INTENTS.values():
            raise Stop("unknown_fixture")
        command = next(k for k, v in INTENTS.items() if v == fixture)
        turn = {}
    else:
        command = None if omni else secrets.choice(tuple(COMMANDS))
    audio = synthesize(QUESTION if omni else COMMANDS[command])
    if omni:
        image, expected = image_fixture()
        instructions = "请按语音要求看图作答。只回答一种颜色。"
    else:
        expected = command
        instructions = "听取中文命令。查询包裹只回答查询，停止任务只回答停止，取消任务只回答取消。不要说其他内容。"
    result.update(phase="handshake", session_created=False, session_updated=False,
                  input_audio_ms=0, output_audio_bytes=0, audio_chunks=0, response_completed=False)
    text = []
    deadline = time.monotonic() + 40

    def wait_for(event):
        result["phase"] = event
        return receive(ws, event, deadline, result, text, command, turn)

    def send(event, **fields):
        ws.send(json.dumps(dict(type=event, **fields)))

    try:
        ws = websocket.create_connection(
            "wss://" + HOST + "/api-ws/v1/realtime?model=" + MODELS[mode],
            header={"Authorization": auth}, http_no_proxy=[HOST], timeout=12,
            redirect_limit=0, suppress_origin=True, sslopt={"context": ssl.create_default_context()})
    except websocket.WebSocketBadStatusException as exc:
        http_status(exc.status_code, result)
        raise Stop("handshake_rejected") from None
    try:
        # websocket-client 1.8 returns a connected object even on a 3xx with zero redirects.
        http_status(ws.getstatus(), result)
        if ws.getstatus() != 101:
            raise Stop("upgrade_required")
        session = wait_for("session.created")["session"]
        if session.get("model") and not session["model"].startswith(MODELS[mode]):
            raise Stop("unexpected_model")
        result["session_created"] = True
        send("session.update", session={"modalities": ["audio", "text"], "instructions": instructions,
                                        "turn_detection": None, "input_audio_format": "pcm",
                                        "output_audio_format": "pcm"})
        updated = wait_for("session.updated")["session"]
        if updated.get("turn_detection") is not None:
            raise Stop("manual_mode_required")
        result["session_updated"] = True
        result["phase"] = "send_media"
        for offset in range(0, len(audio), 1280):
            chunk = audio[offset:offset + 1280]
            send("input_audio_buffer.append", audio=base64.b64encode(chunk).decode("ascii"))
            result["input_audio_ms"] += len(chunk) / 32
            if omni and not offset:
                send("input_image_buffer.append", image=image)
                result["images_sent"] = 1
            time.sleep(len(chunk) / 32000)
        send("input_audio_buffer.commit")
        committed = wait_for("input_audio_buffer.committed")
        send("response.create")
        response = wait_for("response.done")["response"]
        if response["status"] != "completed":
            raise Stop("response_incomplete")
        result["response_completed"] = True
        match = matches("".join(text), expected)
        result["color_match" if omni else "intent_match"] = match
        if not result["audio_chunks"]:
            raise Stop("no_audio_stream")
        if not match:
            raise Stop("color_mismatch" if omni else "intent_mismatch")
        if turn is not None:
            # The final ASR event may arrive after response.done. Accept only a
            # final reply that agrees with the same committed audio item.
            if "asr" not in turn:
                wait_for("conversation.item.input_audio_transcription.completed")
            item = committed.get("item_id")
            if not isinstance(item, str) or not item or item != turn["asr"]:
                raise Stop("wrong_audio_item")
            if not result.get("asr_match"):
                raise Stop("asr_mismatch")
            detected = [v for k, v in INTENTS.items() if matches(turn.get("reply", ""), k)]
            if detected != [fixture]:
                raise Stop("final_intent_mismatch")
            if time.monotonic() > deadline:
                raise Stop("timeout")
            result["intent"] = detected[0]
            result["item_match"] = True
    finally:
        ws.close(timeout=1)


def single_turn(mode, result, fixture=None):
    if sys.platform != "win32":
        raise Stop("requires_windows")
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.CreateMutexW.restype = ctypes.c_void_p
    handle = kernel.CreateMutexW(None, 0, r"Local\SkydiveKit-Qianwen-OneTurn")
    if not handle:
        raise Stop("lock_failed")
    try:
        if ctypes.get_last_error() == 183:
            raise Stop("already_running")
        auth = credentials(os.environ)
        if mode == "vision":
            vision(auth, result)
        else:
            realtime(mode, auth, result, fixture)
    finally:
        kernel.CloseHandle(ctypes.c_void_p(handle))


def main(args):
    fixture = None
    if len(args) == 2 and args[0] == "audio" and args[1] in INTENTS.values():
        fixture = args[1]
    elif len(args) != 1 or args[0] not in MODELS:
        print('{"verified":false,"reason":"choose_one_of_vision_audio_omni"}')
        return 2
    mode = args[0]
    os.environ.pop("SSLKEYLOGFILE", None)
    started = time.monotonic()
    result = dict(mode=mode, model=MODELS[mode], verified=False, phase="preflight", images_sent=0)
    try:
        single_turn(mode, result, fixture)
        result.update(verified=True, phase="complete")
    except Stop as exc:
        result["reason"] = str(exc)
    except (TimeoutError, websocket.WebSocketTimeoutException):
        result["reason"] = "timeout"
    except (ssl.SSLError,):
        result["reason"] = "tls_failed"
    except (OSError, websocket.WebSocketException):
        result["reason"] = "connection_failed"
    except KeyboardInterrupt:
        result["reason"] = "interrupted"
    except Exception:
        result["reason"] = "unexpected_response_or_runtime"
    result["elapsed_ms"] = round((time.monotonic() - started) * 1000)
    print(json.dumps(result, separators=(",", ":")))
    return 0 if result["verified"] else 1


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
