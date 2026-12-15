'use strict';
const $ = id => document.getElementById(id);
const invoke = window.__TAURI__?.core?.invoke;
const cloudProviders = {
  deepseek: { name: 'DeepSeek', env: 'DEEPSEEK_API_KEY', model: 'deepseek-flash' },
  openai: { name: 'OpenAI', env: 'OPENAI_API_KEY', model: 'gpt-6.1-terra' }
};
const example = 'type Hello from SkydiveKit!';
let zh = navigator.language.startsWith('zh');
let frame = null, phase = 'idle', epoch = 0;
let proposal = null, upload = null;
let status = ['', '', false];
const tr = (en, cn) => zh ? cn : en;
const mode = () => $('provider').value;
const cloud = () => cloudProviders[mode()];
const busy = () => ['capture', 'suggest', 'approve', 'stopping'].includes(phase);

function note(en = '', cn = en, error = false) {
  status = [en, cn, error];
  $('status').textContent = tr(en, cn);
  $('status').classList.toggle('error', error);
}

function request() {
  return { id: frame?.id, provider: mode(), model: $('model').value, task: $('task').value };
}

function sameRequest(saved) {
  const now = request();
  return saved && ['id', 'provider', 'model', 'task'].every(key => saved[key] === now[key]);
}

function revokeUpload() {
  upload = null;
  $('consent').checked = false;
}

function canPlan() {
  return phase === 'preview' && !!frame && !!$('task').value.trim() &&
    (!cloud() || ($('consent').checked && sameRequest(upload)));
}

function render() {
  $('missionTab').disabled = phase !== 'idle';
  const manual = mode() === 'manual', ocr = mode() === 'ocr', remote = cloud();
  const verifying = phase === 'verify', reviewing = phase === 'review';
  $('empty').hidden = !!frame;
  $('frame').hidden = !frame;
  $('result').hidden = $('after').hidden = !verifying;
  $('controls').hidden = verifying;
  $('heading').textContent = verifying ? tr('Check result', '核对结果') : tr('Next action', '下一步操作');
  $('preview').alt = verifying ? tr('Window after input', '操作后的窗口截图') : tr('Local window preview', '本地窗口预览');
  $('preview').classList.toggle('locked', !manual || phase !== 'preview');
  $('modelBox').hidden = manual || ocr;
  $('model').readOnly = mode() === 'deepseek';
  $('cloud').hidden = !remote || reviewing || phase === 'approve' || verifying;
  if (remote) {
    $('disclosure').textContent = tr(
      'Send this screenshot and instruction once to ' + remote.name + '. API charges may apply.',
      '仅本次将这张截图和指令发送至 ' + remote.name + '。可能产生 API 费用。'
    );
  }
  $('task').placeholder = manual ? tr('Type a command or click the preview', '输入指令或点击截图')
    : ocr ? tr('Visible text', '窗口中的文字') : tr('Describe one step', '描述一个步骤');
  $('hint').textContent = manual
    ? tr('Try “key tab” or “scroll down”. Click the preview to pick a point. No network calls.', '可试“按键 tab”或“滚动 下”。点击截图选取坐标，指令不联网。')
    : ocr ? tr('Enter a unique visible label only. Windows reads this image locally.', '只输入窗口中一处可见文字。Windows 会在本机识别截图。')
    : mode() === 'color' ? tr('Experimental. Enter red, blue, yellow or green. Ollama classifies up to four solid blocks.', '实验功能。输入红、蓝、黄或绿。Ollama 将分别识别最多四块纯色区域。')
    : mode() === 'deepseek' ? tr('Uses DEEPSEEK_API_KEY or the key saved in Task lab. Review each image before sharing.',
      '使用 DEEPSEEK_API_KEY 或在多步任务中保存的密钥。发送前请先核对截图。')
    : remote ? tr('Uses ' + remote.env + ' from the app environment. Review each image before sharing.',
      '使用应用启动环境中的 ' + remote.env + '。每次发送前请先核对截图。')
    : tr('Requires a local vision model served by Ollama on port 11434.', '需要本机 11434 端口的 Ollama 视觉模型。');
  $('title').textContent = frame ? frame.title + '  ·  ' + frame.width + ' × ' + frame.height
    : tr('Window preview · Stored in memory', '窗口预览 · 仅在内存保留');
  $('capture').disabled = busy() || !invoke;
  $('stop').hidden = phase === 'stopping' || (!busy() && !reviewing);
  $('clear').hidden = !frame || busy() || reviewing || verifying;
  $('plan').hidden = reviewing || phase === 'approve' || verifying;
  $('plan').disabled = !canPlan();
  $('review').hidden = !reviewing && phase !== 'approve';
  $('approve').disabled = !reviewing;
  $('next').disabled = !verifying;
  $('consent').disabled = !remote || phase !== 'preview' || !frame;
  $('provider').disabled = busy() || verifying;
  $('model').disabled = $('task').disabled = busy() || reviewing || verifying;
}

function translate() {
  document.documentElement.lang = tr('en', 'zh-CN');
  document.title = 'SkydiveKit · ' + tr('Desktop', '桌面控制');
  document.querySelectorAll('[data-t]').forEach(el => { el.textContent = el.dataset.t.split('|')[+zh]; });
  $('lang').textContent = tr('中文', 'English');
  if (invoke) note(...status);
  else note('Desktop control needs the Windows app. Try the playground above in your browser.',
    '请使用 Windows 应用控制电脑。浏览器中可打开上方实验台体验。');
  render();
  document.dispatchEvent(new Event('desktop-language'));
}

function discard() {
  frame = proposal = null;
  phase = 'idle';
  $('preview').removeAttribute('src');
  $('pin').hidden = true;
  $('previous').textContent = $('action').textContent = '';
  revokeUpload();
}

async function stop(changed = false) {
  if (phase === 'stopping') return;
  const hadApproval = phase === 'approve';
  const token = ++epoch;
  discard();
  phase = 'stopping';
  render();
  if (changed) note('Controller or instruction changed. The proposal was discarded. Capture again.',
    '控制方式或指令已改变，原建议已丢弃。请重新截取窗口。', true);
  else if (hadApproval) note('Stopped. Check the target before retrying. Input already sent cannot be undone.',
    '已停止。请先核对目标窗口。已发送的输入无法撤回。', true);
  else note('Stopped. Frame discarded.', '已停止，截图已丢弃。');
  try { if (invoke) await invoke('stop'); }
  catch (e) { if (token === epoch) note(String(e), String(e), true); }
  finally {
    if (token === epoch) { phase = 'idle'; render(); }
  }
}

function fit() {
  if (!frame) return;
  const area = $('canvas');
  const scale = Math.min((area.clientWidth - 54) / frame.width, (area.clientHeight - 54) / frame.height, 1);
  $('frame').style.width = frame.width * scale + 'px';
  $('frame').style.height = frame.height * scale + 'px';
}

function pin(x, y) {
  $('pin').hidden = false;
  $('pin').style.left = ((x + .5) * 100 / frame.width) + '%';
  $('pin').style.top = ((y + .5) * 100 / frame.height) + '%';
}

// Keep planning and acknowledgement locked until the new image can actually be displayed.
async function displayFrame(result, token) {
  if (!result || !Number.isSafeInteger(result.id) || result.id === frame?.id ||
      !Number.isInteger(result.width) || result.width <= 0 || !Number.isInteger(result.height) ||
      result.height <= 0 || typeof result.png !== 'string' || !result.png) {
    throw new Error('Missing or invalid window preview.');
  }
  const src = 'data:image/png;base64,' + result.png;
  const decoded = new Image();
  decoded.src = src;
  await decoded.decode();
  if (token !== epoch) return;
  revokeUpload();
  frame = result;
  $('preview').src = src;
  $('pin').hidden = true;
  fit();
}

$('lang').onclick = () => { zh = !zh; translate(); };
$('provider').onchange = () => {
  const provider = mode();
  $('model').value = cloud()?.model ?? (provider === 'color' ? 'ahmadwaqar/smolvlm2-256m-video:q8_0'
    : provider === 'ollama' ? 'qwen3-vl:2b' : '');
  if (provider === 'color') $('task').value = 'red';
  if (provider === 'ocr' && $('task').value === example) $('task').value = '';
  if (!['manual', 'ocr'].includes(provider) && $('task').value === example) {
    $('task').value = tr('Type Hello from SkydiveKit! into this document.', '在这个文档中输入你好，SkydiveKit！');
  }
  $('pin').hidden = true;
  revokeUpload();
  if (proposal || busy()) return stop(true);
  render();
};
$('task').oninput = $('model').oninput = () => {
  revokeUpload();
  $('pin').hidden = true;
  if (proposal || busy()) return stop(true);
  render();
};
$('consent').onchange = () => {
  upload = $('consent').checked && phase === 'preview' && cloud() ? request() : null;
  render();
};

$('capture').onclick = async () => {
  if (phase !== 'idle' || !invoke) return;
  const token = ++epoch;
  phase = 'capture';
  render();
  note('Capturing the foreground window in 3 seconds…', '3 秒后截取前台窗口…');
  try {
    const result = await invoke('capture_window');
    if (token !== epoch) return;
    await displayFrame(result, token);
    if (token !== epoch) return;
    phase = 'preview';
    note('Check the window, then request one action.', '确认窗口内容后，再请求一个动作。');
  } catch (e) {
    if (token !== epoch) return;
    discard();
    note('Capture failed. ' + e, '截图失败。' + e, true);
  } finally { if (token === epoch) render(); }
};

$('preview').onclick = e => {
  if (!frame || phase !== 'preview' || mode() !== 'manual') return;
  const rect = e.target.getBoundingClientRect();
  const pixel = (p, start, size, n) => Math.min(n - 1, Math.max(0, Math.floor((p + .5 - start) * n / size)));
  const x = pixel(e.clientX, rect.left, rect.width, frame.width);
  const y = pixel(e.clientY, rect.top, rect.height, frame.height);
  $('task').value = 'click ' + x + ' ' + y;
  pin(x, y);
  render();
};

$('plan').onclick = async () => {
  if (!canPlan()) return;
  const token = ++epoch;
  const args = request();
  const consent = !!cloud();
  revokeUpload();
  phase = 'suggest';
  render();
  note('Preparing a proposal…', '正在准备动作…');
  try {
    const action = await invoke('suggest', { ...args, consent });
    if (token !== epoch) return;
    if (!sameRequest(args)) return stop(true);
    if (action.kind === 'done') {
      phase = 'preview';
      note(action.message);
      return;
    }
    proposal = args;
    phase = 'review';
    $('action').textContent = JSON.stringify(action);
    if (action.kind === 'click') pin(action.x, action.y);
    note();
  } catch (e) {
    if (token !== epoch) return;
    phase = 'preview';
    note('Proposal failed. ' + e, '生成建议失败。' + e, true);
  } finally {
    if (token === epoch) {
      render();
      if (proposal) $('approve').scrollIntoView({ block: 'nearest' });
    }
  }
};

$('approve').onclick = async () => {
  if (!frame || phase !== 'review' || !proposal) return;
  if (!sameRequest(proposal)) return stop(true);
  const token = ++epoch;
  const id = frame.id;
  phase = 'approve';
  render();
  note('Return to the selected window. Hold Esc to stop.', '请切回目标窗口，按住 Esc 可停止。');
  let sent = false;
  try {
    const result = await invoke('approve', { id });
    if (token !== epoch) return;
    sent = true;
    await displayFrame(result, token);
    if (token !== epoch) return;
    proposal = null;
    $('previous').textContent = $('action').textContent;
    $('action').textContent = '';
    phase = 'verify';
    note('The new screenshot stays local until you choose to share it.',
      '新截图保留在本机。只有再次同意，才会发送至云端。');
  } catch (e) {
    if (token !== epoch) return;
    discard();
    if (sent || String(e).startsWith('Input sent,')) {
      note('Input sent, but the new screenshot is unavailable. Check the window before retrying.',
        '输入已发送，但未能回读新截图。请核对窗口，避免重复操作。', true);
    } else note('Approval failed. ' + e, '审批未完成。' + e, true);
  } finally {
    if (token === epoch) {
      render();
      if (phase === 'verify') $('next').scrollIntoView({ block: 'nearest' });
    }
  }
};

$('next').onclick = () => {
  if (phase !== 'verify' || !frame) return;
  phase = 'preview';
  $('task').value = '';
  $('previous').textContent = '';
  revokeUpload();
  note('Enter a new instruction for the reviewed screenshot.', '请为已核对的这张截图输入下一步指令。');
  render();
  $('task').focus();
};
$('stop').onclick = $('clear').onclick = $('finish').onclick = () => stop();
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('singleStep').hidden) stop(); });
window.addEventListener('resize', fit);
window.addEventListener('pagehide', () => { if (invoke && !$('singleStep').hidden) invoke('stop').catch(() => {}); });
translate();
if (invoke) invoke('desktop_ready').catch(e => note(String(e), String(e), true));
