'use strict';
// Uses the shared desktop renderer's $, tr and Tauri invoke bindings.
(() => {
  const parcels = ['RK-374', 'RK-962', 'RK-683', 'NP-643', 'NP-279', 'NP-836', 'HX-428', 'HX-739', 'HX-964'];
  const params = new URLSearchParams(location.search);
  const pinned = params.has('mission');
  const lab = $('missionLab'), parcel = $('missionParcel'), display = $('missionDisplay');
  const consent = $('missionConsent'), start = $('missionStart'), stop = $('missionStop');
  const phases = {
    starting: ['Preparing test windows', '正在准备测试窗口'],
    running: ['Running task', '正在执行任务'],
    stopping: ['Stopping…', '正在停止…'],
    stopped: ['Stopped · Unverified', '已停止 · 未核验'],
    verified: ['Result verified', '结果已核验']
  };
  const actions = {
    click: ['Click', '点击'], switch: ['Switch window', '切换窗口'],
    type: ['Type code', '输入取件码'], done: ['Finish', '完成']
  };
  const fixes = {
    voice_stop: ['Spoken stop detected. Check the test document.', '已识别「停止」，请核对测试文档。'],
    guard_unresponsive: ['Input monitoring lost its heartbeat or acknowledgement. Check the target before retrying.', '输入监控失去响应或未收到确认，请先检查目标窗口。'],
    voice_test_timeout: ['The stop drill timed out. No input was enabled.', '打断演练超时，未启用系统输入。'],
    voice_unavailable: ['Check Windows Mandarin speech and microphone permissions.', '请检查 Windows 中文语音组件和麦克风权限。'],
    overlay_present: ['A floating overlay covers a test window. Close it before retrying.', '悬浮层覆盖了测试窗口。关闭指针特效或录屏浮窗后重试。'],
    no_isolated_editor: ['No fresh blank editor was found. Check Notepad startup and tab settings.', '未找到新的空白编辑区，请检查记事本启动和标签页设置。'],
    setup_window_error: ['Windows could not prepare a task window. Check for dialogs and retry.', 'Windows 未能准备测试窗口，请检查弹窗。'],
    setup_access_denied: ['Windows denied access. Keep both apps at normal privileges.', 'Windows 拒绝访问，请让两个应用以普通权限运行。'],
    window_gone: ['A required window disappeared. Inspect it before starting again.', '窗口已消失，请核对后再发起任务。'],
    runtime_missing: ['Extract the full Windows task package and run the included app.', '请完整解压 Windows 任务包并启动其中的应用。'],
    chrome_missing: ['Install Chrome and recheck.', '请安装 Chrome 后重新检查。'],
    planner_mismatch: ['Planner verification failed. Reinstall the complete matching package.', '规划器校验失败，请重新安装同一版本的完整任务包。'],
    no_display: ['Choose a display with at least 1560 × 870 pixels of usable space and recheck.', '请选择可用工作区至少为 1560 × 870 像素的屏幕并重新检查。'],
    approval_required: ['Recheck the display, package and DeepSeek key before approving.', '请重新检查屏幕、任务包和 DeepSeek 密钥后再批准。'],
    cannot_minimize: ['Cannot minimize the app. Restart SkydiveKit and retry.', '应用无法最小化，请重启 SkydiveKit 后重试。'],
    input_busy: ['Release the keyboard and mouse as soon as you approve.', '批准后请立即松开键鼠，保持静止。'],
    input_interlock: ['You took over. Check Notepad before trying again.', '检测到键鼠接管，请先核对记事本再重试。'],
    cancelled: ['Run cancelled. Check for input already sent.', '任务已取消，请检查是否已有输入。'],
    task_expired: ['This request expired. Start a new task.', '请求已过期，请重新发起任务。'],
    other_editor_open: ['Close unrelated Notepad windows and retry.', '请关闭无关记事本窗口后重试。'],
    provider_error: ['Check the DeepSeek key, account and connection before retrying.', '请检查 DeepSeek 密钥、账户和网络后重试。'],
    planner_stopped: ['The planner stopped. Check the task package and the DeepSeek configuration.', '规划器已停止，请检查任务包与 DeepSeek 配置。'],
    write_not_authorized: ['The proposed text did not pass the safety check. Inspect the test page.', '拟输入内容未通过安全检查，请核对测试页。'],
    unexpected_editor_content: ['The editor changed. Inspect the document before starting a new task.', '记事本内容发生变化，请核对文档后再发起任务。'],
    final_verification_failed: ['The readback could not be verified. Check Notepad.', '回读结果未通过核验，请检查记事本。'],
    failed: ['Check the test windows, display and package before retrying.', '请检查测试窗口、屏幕和任务包后重试。'],
    offline: ['Open Task lab in the Windows app.', '请在 Windows 应用中打开多步任务。'],
    unavailable: ['Cannot check the package. Recheck or restart the Windows app.', '无法检查任务包，请重新检查或重启 Windows 应用。'],
    save: ['Could not store the key. Check Windows Credential Manager.', '密钥保存失败，请检查 Windows 凭据管理器。'],
    invalid: ['This request is unavailable. Reject it and request a valid parcel and display.', '请求不可用，请拒绝后重新选择有效包裹和屏幕。'],
    disconnected: ['Status unavailable. Press Esc to take over. Check the test windows before retrying.', '无法获取状态，请按 Esc 接管并核对测试窗口。']
  };
  function reason(code) {
    if (['focus_lost', 'foreground_changed', 'setup_foreground_changed', 'occluded', 'window_binding_changed'].includes(code)) {
      return tr('A test window lost focus, moved or was covered. Clear the display and retry.',
        '测试窗口失焦、移动或被遮挡。请清空测试屏幕后重试。');
    }
    return tr(...(Object.hasOwn(fixes, code) ? fixes[code] : fixes.failed));
  }

  let info, checking = false, editing = false, saving = false, warning = '';
  let state = null, generation = 0, timer, disconnected = false;
  let approved = '', initialDisplay = params.get('display');
  let voice = {event:'off', mode:''}, voiceGeneration = 0, voiceTimer;
  const drill = () => voice.event === 'demo' && voice.mode === 'drill';
  const active = () => ['starting', 'running', 'stopping'].includes(state?.phase);
  const pending = () => pinned && (!state || state.phase === 'pending');
  const scope = () => parcel.value + '/' + display.value + '/' + voice.mode + '/' + (voice.epoch || 0);
  const valid = () => parcels.includes(parcel.value) && info?.displays.includes(Number(display.value)) &&
    (!pinned || (parcel.value === params.get('mission') && display.value === params.get('display')));
  const ready = () => info?.ready && voice.event !== 'loading' && (info.credential || drill()) && valid() && $('missionPair').checked &&
    !checking && !saving && !editing && !disconnected && (pinned ? state?.phase === 'pending' : !state);

  function revoke() {
    approved = '';
    consent.checked = false;
  }

  function voicePanel(setup) {
    $('voiceBox').hidden = !invoke || !setup;
    if (!invoke || !setup) return;
    const on = !!voice.mode;
    const hint = voice.event === 'loading' ? tr('Starting…', '启动中…') :
      drill() ? tr('Drill armed', '演练就绪') : SkydiveVoice.hint(voice.event, zh ? 'zh' : 'en');
    $('voiceHint').textContent = hint;
    $('voiceBox').dataset.mode = voice.mode || 'off';
    $('voiceMic').textContent = on ? tr('Turn off', '关闭语音') : tr('Enable mic', '开启麦克风');
    $('voiceSample').disabled = $('voiceDrill').disabled = on || saving || checking;
    $('voiceMic').disabled = !on && (saving || checking);
    $('voiceHelp').textContent = voice.event === 'error' ? reason('voice_unavailable') :
      drill() ? tr('Approve to test a synthetic stop before the first request.', '批准后在首次请求前，用合成语音测试打断。') :
      voice.mode === 'mic' ? tr('Local mic on. Say 查询包裹 to prepare or 停止 to stop.', '正在本地聆听。说「查询包裹」准备，或「停止」打断。') :
      voice.event === 'start' ? tr('Recognized 查询包裹. Review the selected task.', '已识别「查询包裹」，请核对当前任务。') :
      tr('Mic off. Both tests use synthetic speech. Approval stays manual.', '麦克风已关闭。试音和演练仅用合成语音，任务需手动批准。');
    $('missionTerms').hidden = drill();
    $('drillTerms').hidden = !drill();
    start.textContent = drill() ? tr('Approve stop drill','批准打断演练') : tr('Approve one run','批准本次任务');
  }

  async function changeVoice(mode) {
    if (!invoke) return;
    clearTimeout(voiceTimer);
    const gen = ++voiceGeneration;
    if (mode) {
      revoke();
      voice = {event:'loading', mode:mode === 'off' ? '' : mode};
      paint();
    }
    try {
      const value = await invoke(mode ? 'mission_voice' : 'mission_voice_state', mode ? {mode} : {});
      if (gen !== voiceGeneration) return;
      if (voice.event !== value.event || voice.epoch !== value.epoch) revoke();
      voice = value;
      if (drill() && editing) editKey(false);
      if (voice.mode) voiceTimer = setTimeout(() => changeVoice(), 300);
    } catch {
      if (gen !== voiceGeneration) return;
      revoke();
      voice = {event:'error', mode:''};
      if (mode !== 'off') invoke('mission_voice', {mode:'off'}).catch(() => {});
    }
    paint();
  }

  for (const [id, mode] of [['voiceMic','mic'],['voiceSample','sample'],['voiceDrill','drill']]) {
    $(id).onclick = e => {
      if (!e.isTrusted || active() || lab.hidden || $(id).disabled) return;
      changeVoice(voice.mode ? 'off' : mode);
    };
  }

  function editKey(open) {
    revoke();
    editing = open;
    const secret = $('missionSecret');
    if ($('missionKey')) $('missionKey').value = '';
    secret.replaceChildren();
    if (!open) return;
    const key = document.createElement('input');
    Object.assign(key, { type: 'password', id: 'missionKey', autocomplete: 'off', spellcheck: false, maxLength: 512 });
    key.oninput = () => { $('missionSave').disabled = !key.value.trim(); };
    secret.append(key);
  }

  function renderSetup() {
    const unavailable = !invoke || checking || saving;
    $('missionRefresh').disabled = unavailable;
    $('missionPackage').textContent = !invoke ? reason('offline') : checking ? tr('Checking…', '检查中…')
      : info?.ready ? tr('Components available', '组件就绪') : info ? reason(info.issue) : reason('unavailable');
    $('missionPackage').parentElement.classList.toggle('ready', !!info?.ready);
    $('missionCredential').textContent = info?.credential ? tr('Local key available', '已配置本地密钥')
      : saving ? tr('Saving locally…', '正在本地保存…') : info ? tr('Key required', '需要配置密钥') : '—';
    $('missionCredential').parentElement.classList.toggle('ready', !!info?.credential);
    $('missionEdit').hidden = !info?.credential || unavailable;
    $('missionEdit').textContent = editing ? tr('Cancel', '取消') : tr('Replace', '更换');
    $('missionEntry').hidden = !editing;
    $('missionSave').disabled = unavailable || !$('missionKey')?.value.trim();
    let issue = warning;
    if (disconnected) issue = 'disconnected';
    else if (info && !valid() && pinned) issue = 'invalid';
    else if (info?.ready && !info.displays.length) issue = 'no_display';
    $('missionAlert').textContent = issue ? reason(issue) : '';
    consent.disabled = !ready();
    start.disabled = !ready() || !consent.checked || approved !== scope();
  }

  function renderProgress() {
    const { phase, step, requests, elapsed_ms, events } = state;
    const verified = phase === 'verified';
    $('missionProgress').dataset.phase = phase;
    const label = tr(...phases[phase]);
    if ($('missionPhase').textContent !== label) $('missionPhase').textContent = label;
    $('missionStep').textContent = step;
    $('missionRequests').textContent = requests + ' / 8';
    $('missionElapsed').textContent = (elapsed_ms / 1000).toFixed(1) + tr(' s', ' 秒');
    $('missionReason').textContent = disconnected ? reason('disconnected') :
      phase === 'stopped' ? reason(state.reason) : '';
    const timings = [];
    if (Number.isSafeInteger(state.setup_ms)) timings.push(tr('Setup ','准备 ') + (state.setup_ms/1000).toFixed(1) + ' s');
    if (Number.isSafeInteger(state.voice_ms)) timings.push(tr('Synthetic recognition ','合成音频识别 ') + state.voice_ms + ' ms');
    $('missionTiming').hidden = !timings.length;
    $('missionTiming').textContent = timings.join(' · ');
    $('missionReset').hidden = active() || pinned;
    $('missionResult').hidden = !verified;
    $('missionReadback').textContent = verified ? state.readback : '';
    $('missionHistory').hidden = !events.length;
    $('missionEvents').replaceChildren(...events.map(event => {
      const li = document.createElement('li');
      li.textContent = tr(...actions[event]);
      return li;
    }));
  }

  function paint() {
    if (lab.hidden) return;
    const setup = !state || pending();
    voicePanel(setup);
    const locked = pinned || !setup || saving;
    lab.classList.toggle('active', active());
    $('singleTab').disabled = $('playground').hidden = pinned || active() || saving;
    $('missionPinned').hidden = !pinned;
    parcel.disabled = $('missionPair').disabled = locked;
    display.disabled = locked || checking || !info?.displays.length;
    $('missionGoal').textContent = parcel.value ? tr(
      'Find the collection code for parcel ' + parcel.value + ' and write only that code in Notepad.',
      '查询 ' + parcel.value + '，只将取件码写入记事本。'
    ) : reason('invalid');
    $('missionSetup').hidden = !setup;
    $('missionProgress').hidden = setup;
    $('missionSafety').hidden = !setup && !active();
    $('missionPrepare').hidden = !setup;
    stop.hidden = !invoke || (!active() && !pending());
    stop.disabled = state?.phase === 'stopping' && !disconnected;
    stop.textContent = pending() ? tr('Reject request', '拒绝请求') : tr('Stop and take over', '停止并接管');
    if (setup) {
      $('missionHistory').hidden = true;
      $('missionReadback').textContent = '';
      renderSetup();
    } else renderProgress();
  }

  async function refresh() {
    if (checking || saving || !invoke || (state && !pending())) return;
    checking = true;
    warning = '';
    editKey(false);
    const previous = pinned ? params.get('display') : initialDisplay ?? display.value;
    info = null;
    paint();
    try {
      const result = await invoke('mission_info');
      const displays = result.displays.filter(n => Number.isSafeInteger(n) && n > 0);
      info = { ...result, displays };
      const placeholder = new Option(tr('Select…', '请选择…'), '');
      placeholder.dataset.t = 'Select…|请选择…';
      placeholder.disabled = true;
      display.replaceChildren(placeholder, ...displays.map(n => new Option('DISPLAY' + n, n)));
      display.value = previous || (!pinned && displays.length === 1 ? String(displays[0]) : '');
      if (!display.value) display.value = '';
      initialDisplay = null;
      if (!lab.hidden && (!state || pending()) && !info.credential && !drill()) editKey(true);
    } catch {
      display.replaceChildren();
    } finally {
      checking = false;
      paint();
    }
  }

  // Supersede in-flight responses when stopping or closing. Never retry a start.
  async function sync(command, args) {
    const token = ++generation;
    clearTimeout(timer);
    timer = null;
    try {
      const result = await invoke(command, args);
      if (token !== generation) return;
      disconnected = false;
      if (result.phase === 'pending' && pending() && (!result.parcel || result.parcel === parcel.value)) {
        state = { phase: 'pending' };
      } else {
        const match = result.parcel === parcel.value && /^[A-Z0-9]{6}$/.test(result.readback);
        const accepted = Object.hasOwn(phases, result.phase) && (result.phase !== 'verified' || match);
        state = {
          ...result,
          phase: accepted ? result.phase : 'stopped',
          reason: accepted ? result.reason : 'failed',
          events: (result.events || []).filter(e => Object.hasOwn(actions, e)).slice(0, 8)
        };
        editKey(false);
      }
    } catch (error) {
      if (token !== generation) return;
      if (command === 'mission_start' && args?.voiceTicket !== undefined) {
        invoke('mission_voice', {mode:'off'}).catch(() => {});
      }
      if (command === 'mission_start' && ['approval_required', 'cannot_minimize', 'task_expired','voice_unavailable'].includes(error)) {
        state = { ...state, phase: 'stopped', reason: error };
      } else disconnected = true;
      revoke();
    }
    paint();
    if (active() || pending()) timer = setTimeout(() => sync('mission_status'), 600);
    else $('missionPanel').scrollTop = 0;
  }

  function run(command, args) {
    const phase = command === 'mission_start' ? 'starting' : 'stopping';
    state = { step: 0, requests: 0, elapsed_ms: 0, events: [], ...state, phase };
    editKey(false);
    disconnected = false;
    paint();
    $('missionPanel').scrollTop = 0;
    sync(command, args);
  }

  function openLab(open) {
    if (open === !lab.hidden || $('missionTab').disabled || $('singleTab').disabled) return;
    lab.hidden = !open;
    $('singleStep').hidden = open;
    $('missionTab').setAttribute('aria-pressed', open);
    $('singleTab').setAttribute('aria-pressed', !open);
    if (!open) {
      if (voice.mode) changeVoice('off');
      return editKey(false);
    }
    paint();
    if (pinned && invoke) sync('mission_status');
    refresh();
  }

  $('missionTab').onclick = () => openLab(true);
  $('singleTab').onclick = () => openLab(false);
  $('missionRefresh').onclick = refresh;
  $('missionEdit').onclick = () => {
    editKey(!editing);
    paint();
    $('missionKey')?.focus();
  };
  $('missionSave').onclick = async event => {
    if (!event.isTrusted || !editing || saving || $('missionSave').disabled) return;
    const key = $('missionKey').value.trim();
    editKey(false);
    saving = true;
    paint();
    try {
      if (!await invoke('mission_save_key', { key })) throw new Error();
      saving = false;
      refresh();
    } catch {
      saving = false;
      if (!state || pending()) editKey(true);
      warning = 'save';
      paint();
    }
  };
  parcel.onchange = display.onchange = $('missionPair').onchange = () => { revoke(); paint(); };
  consent.onchange = event => {
    if (event.isTrusted && ready() && consent.checked) approved = scope();
    else revoke();
    paint();
  };
  start.onclick = event => {
    if (!event.isTrusted || lab.hidden || !ready() || !consent.checked || approved !== scope()) return;
    ++voiceGeneration;
    clearTimeout(voiceTimer);
    const args = { display: Number(display.value), parcel: parcel.value, consent: true };
    if (voice.mode) args.voiceTicket = voice.epoch;
    voice = {event:'off', mode:''};
    run('mission_start', args);
  };
  stop.onclick = () => {
    if (invoke && !lab.hidden && !stop.disabled && (active() || pending())) run('mission_stop');
  };
  $('missionReset').onclick = () => {
    if (active() || pinned) return;
    state = null;
    refresh();
  };
  document.addEventListener('desktop-language', paint);
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && !lab.hidden && !e.repeat) stop.onclick();
  });
  window.addEventListener('focus', () => {
    if (!lab.hidden && invoke && (active() || pending()) && timer) sync('mission_status');
  });
  window.addEventListener('pagehide', () => {
    if (voice.mode && invoke) invoke('mission_voice', {mode:'off'}).catch(() => {});
    editKey(false);
    if (!lab.hidden && invoke && (active() || pending())) {
      ++generation;
      clearTimeout(timer);
      invoke('mission_stop').catch(() => {});
    }
  });
  parcel.replaceChildren(...parcels.map(id => new Option(id, id)));
  parcel.value = pinned ? params.get('mission') : 'NP-279';
  if (pinned || params.get('lab') === '1') openLab(true);
})();
