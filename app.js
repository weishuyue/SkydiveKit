'use strict';

const $ = selector => document.querySelector(selector);
const pick = pair => pair[language];
const t = key => pick(labels[key]);
const escapeHTML = value => String(value).replace(/[&<>"']/g,
  c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'})[c]);
const svg = key => '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + paths[key] + '"/></svg>';
const icon = key => '<i>' + svg(key) + '</i>';
const label = (node, text) => { node.title = text; node.setAttribute('aria-label', text); };
const clone = value => JSON.parse(JSON.stringify(value));
const createInbox = () => ({
  id: 0, query: '', folder: false, version: 0,
  mail: messages.map(() => ({archive: false, draft: null, sent: null}))
});
const examples = [
  ['reply', 'replyTask', 'replyCmd'], ['search', 'searchTask', 'searchCmd'], ['archive', 'archiveTask', 'archiveCmd']
];
let language = 0, inbox = createInbox(), state = 'ready', task = '', events = [];
let pending = null, epoch = 0, replayState = null, recognition = null, toastTimer;
const busy = () => state === 'running' || !!replayState;
const current = () => inbox.mail[inbox.id];
const snapshot = () => ({version:inbox.version, id:inbox.id, draft:current()?.draft});
const isCurrent = () => pending && pending.version === inbox.version &&
  pending.id === inbox.id && pending.draft === current()?.draft;

function toast(text) {
  clearTimeout(toastTimer);
  $('#toast').textContent = text;
  $('#toast').hidden = false;
  toastTimer = setTimeout(() => { $('#toast').hidden = true; }, 3400);
}

function info(title, detail, confirm, callback) {
  const dialog = $('#dialog');
  $('#dialog h2').textContent = t(title);
  $('#dialog p').textContent = t(detail);
  $('#close').textContent = t(confirm ? 'cancel' : 'ok');
  $('#confirm').hidden = !confirm;
  if (confirm) $('#confirm').textContent = t(confirm);
  $('#confirm').onclick = () => { dialog.close(); callback(); };
  dialog.showModal();
}

function localize() {
  document.documentElement.lang = language ? 'zh-CN' : 'en';
  document.title = 'SkydiveKit · ' + t('playground');
  document.querySelectorAll('[data-i]').forEach(el => { el.textContent = t(el.dataset.i); });
  $('#language span').textContent = language ? 'EN' : '中文';
  label($('#language'), language ? 'English' : '简体中文');
  $('#search').placeholder = t('search');
  label($('#search'), t('search'));
  label($('#voice'), t('voice'));
  label($('#reset'), t('reset'));
  label($('#about'), t('local'));
  label($('#prompt'), t('prompt'));
  $('#samples').innerHTML = examples.map(([sym, name], i) =>
    '<button data-example="' + i + '">' + icon(sym) + t(name) + '</button>').join('');
  sizePrompt();
  renderInbox();
  renderTrace();
}

function sizePrompt() {
  $('#prompt').placeholder = t(window.innerWidth < 680 ? 'shortPrompt' : 'prompt');
}

function searchText(mail) {
  return [mail.name, ...mail.aliases, ...mail.subject, ...mail.body].join(' ').toLowerCase();
}

function visibleIds() {
  const query = inbox.query.trim().toLowerCase();
  return messages.map((_, i) => i).filter(i => inbox.mail[i].archive === inbox.folder &&
    (!query || searchText(messages[i]).includes(query)));
}

function renderInbox() {
  const ids = visibleIds();
  const selected = messages[inbox.id], record = current();
  $('#search').value = inbox.query;
  $('#folder-name').textContent = t(inbox.folder ? 'archived' : 'inbox');
  $('#count').textContent = ids.length;
  $('#folder').innerHTML = icon(inbox.folder ? 'inbox' : 'archive');
  label($('#folder'), t(inbox.folder ? 'inbox' : 'archived'));
  $('#threads').innerHTML = ids.map(i => {
    const mail = messages[i];
    const summary = pick(mail.body).split('\n\n')[1];
    return '<button data-id="' + i + '" class="thread' + (inbox.id === i ? ' selected' : '') +
      '" aria-pressed="' + (inbox.id === i) + '"><span class="who"><strong>' +
      mail.name + '</strong><time>' + mail.time + '</time></span><span class="sub">' +
      pick(mail.subject) + '</span><span class="snippet">' + summary + '</span></button>';
  }).join('') || '<p class="empty">' + t('noResults') + '</p>';
  $('#message').scrollTop = 0;
  if (!selected) {
    $('#message').innerHTML = '<p class="empty">' + t('noMessage') + '</p>' +
      (inbox.query ? '<div class="actions"><button id="clear">' + t('clear') + '</button></div>' : '');
    return;
  }
  const initials = selected.name.split(' ').map(word => word[0]).join('');
  const art = inbox.id === 0 ? '<div class="poster"><small>FIELD GUIDE &nbsp; / &nbsp; 01</small><strong>Into the Alps</strong></div>' : '';
  const sent = record.sent !== null ? '<p class="sent">' + t('sent') + ' · ' + escapeHTML(record.sent) + '</p>' : '';
  const actions = record.draft === null ?
    '<div class="actions"><button id="reply">' + icon('reply') + t('reply') +
      '</button><button id="archive">' + icon(record.archive ? 'inbox' : 'archive') +
      t(record.archive ? 'restore' : 'archive') + '</button></div>' :
    '<div class="reply"><div class="reply-top">' + icon('reply') + t('recipient') + ' · ' + selected.name +
      '</div><textarea id="draft" rows="2" maxlength="500" aria-label="' + t('write') + '" placeholder="' +
      t('write') + '"></textarea><div class="actions"><button id="send" class="primary">' + icon('shield') +
      t('send') + '</button><button id="discard">' + t('discard') + '</button></div></div>';
  $('#message').innerHTML = '<div class="sender"><div class="avatar">' + initials + '</div><div><strong>' +
    selected.name + '</strong><small>' + t('to') + '</small></div><time>' + selected.time + '</time></div>' +
    '<h2>' + pick(selected.subject) + '</h2><p class="prose">' + pick(selected.body) + '</p>' + art + sent + actions;
  $('.avatar').style.background = selected.bg;
  $('.avatar').style.color = selected.fg;
  if ($('#draft')) {
    $('#draft').value = record.draft;
    $('#message').scrollTop = $('#message').scrollHeight;
  }
  if (replayState) $('#message').querySelectorAll('button,textarea').forEach(el => { el.disabled = true; });
}

function eventHTML(symbol, name, detail, tone = '') {
  return '<div class="event ' + tone + '">' + icon(symbol) + '<div><strong>' + t(name) +
    '</strong><p>' + escapeHTML(detail) + '</p></div></div>';
}

function renderTrace() {
  const trace = replayState ? events.slice(0, replayState.index + 1) : events;
  if (!trace.length) {
    $('#events').innerHTML = '<div class="intro"><div class="intro-icon">' + icon('cursor') + '</div><h2>' +
      t('title') + '</h2><p>' + t('intro') + '</p><button id="example" class="primary">' + icon('play') +
      t('sample') + '</button><div class="run-title">' + t('hints') + '</div>' +
      eventHTML('search','observe',t('observeHelp')) + eventHTML('swap','interrupt',t('interruptHelp')) +
      eventHTML('shield','guard',t('guardHelp')) + '</div>';
  } else {
    $('#events').innerHTML = '<div class="run-title">' + t('task') + '</div><p class="goal">' + escapeHTML(task) +
      '</p>' + trace.map(e => eventHTML(e.icon, e.action, e.detail, e.tone)).join('');
  }
  renderReview();
  controls();
  const body = $('.trace-body');
  if (trace.length) body.scrollTop = body.scrollHeight;
}

function renderReview() {
  let html = '';
  if (pending && !replayState) {
    const changed = !isCurrent();
    html = '<div class="review' + (changed ? ' stale' : '') + '"><div class="review-title">' +
      icon('shield') + t(changed ? 'changedCheck' : 'check') + '</div><p>' + t('recipient') + ' · <b>' +
      messages[pending.id].name + '</b><br>' + escapeHTML(pending.draft) + '</p><small>' + t('simulated') +
      '</small><div class="actions"><button id="approve" class="primary">' + t('approve') +
      '</button><button id="reject">' + t('reject') + '</button></div>' +
      (!changed ? '<button id="switch">' + icon('swap') + t('switch') + '</button>' : '') + '</div>';
  } else if (!replayState && state === 'blocked' && events.at(-1)?.action === 'stale') {
    html = '<div class="actions"><button id="recheck">' + icon('reset') + t('verify') + '</button></div>';
  }
  $('#review').innerHTML = html;
}

function controls() {
  const key = replayState ? 'replaying' : state;
  $('#state').textContent = t(key);
  $('#state').className = replayState ? 'replay' : state;
  const stop = busy() && !$('#prompt').value.trim();
  $('#go').classList.toggle('stop', stop);
  $('#go').innerHTML = '<span>' + t(stop ? 'stop' : 'run') + '</span>' + icon(stop ? 'stop' : 'right');
  label($('#go'), t(stop ? 'stop' : 'run'));
  $('#replay').disabled = !events.length || busy();
  $('#export').disabled = !events.length || !!replayState;
  $('.workspace').inert = !!replayState;
  $('#search').disabled = !!replayState;
}

function log(action, detail, symbol, tone = '') {
  events.push({step:events.length + 1, action, detail, icon:symbol, tone, snapshot:clone(inbox)});
  renderTrace();
}

function pointAt(selector) {
  clearPointer();
  const node = $(selector);
  if (!node) return;
  for (const container of [$('#threads'), $('#message')]) {
    if (container.contains(node)) {
      const a = node.getBoundingClientRect(), b = container.getBoundingClientRect();
      if (a.bottom > b.bottom || a.top < b.top) container.scrollTop += a.top - b.top - 30;
      if (a.right > b.right || a.left < b.left) container.scrollLeft += a.left - b.left - 10;
    }
  }
  const stage = $('.stage').getBoundingClientRect(), box = node.getBoundingClientRect();
  node.classList.add('focus-target');
  const pointer = $('#pointer');
  pointer.hidden = false;
  pointer.style.transform = 'translate(' + (box.left - stage.left + box.width * .62) + 'px,' +
    (box.top - stage.top + box.height * .62) + 'px)';
}

function clearPointer() {
  $('#pointer').hidden = true;
  $('.focus-target')?.classList.remove('focus-target');
}

function stopRun(annotate = true) {
  epoch++;
  clearPointer();
  if (replayState) {
    inbox = replayState.original;
    replayState = null;
    renderInbox();
    renderTrace();
  } else if (state === 'running' || pending) {
    pending = null;
    state = 'stopped';
    if (annotate) log('stopped', t('stoppedHelp'), 'stop');
  }
}

function manualEdit() {
  if (busy()) stopRun();
  inbox.version++;
}

function choose(id) {
  inbox.id = id;
  inbox.query = '';
  inbox.folder = inbox.mail[id].archive;
  inbox.version++;
  renderInbox();
}

function requestReview() {
  if (!current()?.draft?.trim()) return toast(t('emptyDraft'));
  pending = snapshot();
  state = 'review';
  clearPointer();
  log('pending', messages[inbox.id].name, 'shield', 'pause');
  if (innerWidth <= 960) $('#review').scrollIntoView({block:'nearest'});
}

function changeFolder() {
  const old = inbox.id;
  current().archive = !current().archive;
  inbox.id = visibleIds()[0] ?? -1;
  inbox.version++;
  renderInbox();
  state = 'done';
  log(inbox.mail[old].archive ? 'archived' : 'restore', messages[old].name, 'archive', 'good');
}

function approve() {
  if (!pending || busy()) return;
  const previous = pending;
  // Deliberately recheck at the point of mutation, including A → B → A.
  if (!isCurrent()) {
    pending = null;
    state = 'blocked';
    log('stale', t('staleInfo'), 'shield', 'warn');
    events.at(-1).originalId = previous.id;
    return;
  }
  pending = null;
  current().sent = previous.draft;
  current().draft = null;
  inbox.version++;
  state = 'done';
  renderInbox();
  log('sent', messages[previous.id].name + ' · ' + t('simulated'), 'check', 'good');
}

function parse(command) {
  const text = command.trim();
  const actionText = text.split(/[:：]/, 1)[0].toLowerCase();
  const search = text.match(/^(?:search(?:\s+for)?|find|look up|搜索|查找|查询|找一下|搜)\s*[:：]?\s*(.+)$/i);
  if (search) return {op:'search', query:search[1].trim().slice(0,80)};
  const id = messages.findIndex(mail => mail.aliases.some(alias => {
    if (/^[a-z ]+$/.test(alias)) return new RegExp('\\b' + alias + '\\b').test(actionText);
    return actionText.includes(alias);
  }));
  const reply = /reply|respond|draft|send|回复|起草|发送|回信/.test(actionText);
  const archive = /archive|归档/.test(actionText);
  const open = /open|show|select|read|打开|查看|选择|选中/.test(actionText);
  if (id < 0 && !/^(?:archive|reply|send|draft|回复|归档|发送|起草)(?:\s+(?:this|it))?\s*(?:[:：]|$)/i.test(text)) return null;
  const target = id < 0 ? inbox.id : id;
  if (!messages[target]) return null;
  if (reply) {
    const raw = text.match(/[:：]\s*(.+)$/)?.[1];
    const draft = raw || inbox.mail[target].draft || (messages[target].example ? pick(messages[target].example) : t('defaultReply'));
    return {op:'reply', id:target, draft, send:/send|发送/.test(actionText)};
  }
  if (archive) return {op:'archive', id:target};
  if (open) return {op:'open', id:target};
  return null;
}

const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
async function run(command) {
  stopRun(false);
  const token = ++epoch;
  const plan = parse(command);
  task = command;
  state = 'running';
  events = [];
  pending = null;
  $('#prompt').value = '';
  if (!plan) {
    state = 'blocked';
    log('unsupported', t('help'), 'alert', 'warn');
    if (innerWidth <= 960) toast(t('help'));
    return;
  }
  const step = async (selector, ms = 680) => {
    pointAt(selector);
    await delay(ms);
    clearIfCurrent();
    return token === epoch;
  };
  const clearIfCurrent = () => { if (token === epoch) clearPointer(); };
  log('see', t('local') + ' · ' + messages.length, 'search');
  if (!await step('#folder-name', 520)) return;
  if (plan.op === 'search') {
    if (!await step('.search')) return;
    inbox.query = plan.query;
    inbox.folder = false;
    const ids = visibleIds();
    inbox.id = ids[0] ?? -1;
    inbox.version++;
    state = 'done';
    renderInbox();
    log('searched', plan.query + ' · ' + (ids.length || t('noResults')), 'search', 'good');
    return;
  }
  const person = messages[plan.id].name;
  inbox.folder = inbox.mail[plan.id].archive;
  inbox.query = '';
  renderInbox();
  log('found', person, 'mail');
  if (!await step('[data-id="' + plan.id + '"]')) return;
  choose(plan.id);
  if (plan.op === 'open') state = 'done';
  log('opened', pick(messages[plan.id].subject), 'cursor', plan.op === 'open' ? 'good' : '');
  if (plan.op === 'open') return;
  if (plan.op === 'archive') {
    if (!await step($('#archive') ? '#archive' : '.sender')) return;
    if (current().archive) {
      state = 'done';
      log('already', person, 'archive', 'good');
    } else changeFolder();
    return;
  }
  if (!await step($('#reply') ? '#reply' : '#draft')) return;
  current().draft = '';
  inbox.version++;
  renderInbox();
  pointAt('#draft');
  const chunk = Math.max(1, Math.ceil(plan.draft.length / 22));
  for (let i = chunk; i < plan.draft.length; i += chunk) {
    await delay(32);
    if (token !== epoch) return;
    current().draft = plan.draft.slice(0,i);
    $('#draft').value = current().draft;
  }
  current().draft = plan.draft;
  $('#draft').value = plan.draft;
  inbox.version++;
  clearPointer();
  if (!plan.send) state = 'done';
  log('drafted', person + ' · ' + plan.draft, 'write', plan.send ? '' : 'good');
  if (plan.send && await step('#send', 570)) requestReview();
}

async function replay() {
  if (!events.length || busy()) return;
  const token = ++epoch;
  replayState = {original:inbox, index:0};
  toast(t('replayHelp'));
  for (let i = 0; i < events.length; i++) {
    if (token !== epoch) return;
    replayState.index = i;
    inbox = clone(events[i].snapshot);
    renderInbox();
    renderTrace();
    await delay(620);
  }
  if (token === epoch) stopRun(false);
}

function exportTrace() {
  if (replayState || !events.length) return;
  const data = {format:'skydivekit.playground.v1', simulated:true, task, state, events};
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], {type:'application/json'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'skydivekit-trace.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function startVoice() {
  try {
    const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
    const mic = new Speech();
    mic.lang = language ? 'zh-CN' : 'en-US';
    mic.onresult = event => {
      if (mic !== recognition) return;
      $('#prompt').value = event.results[0][0].transcript.slice(0,500);
      controls();
      $('#prompt').focus();
    };
    mic.onerror = () => { if (mic === recognition) toast(t('voiceError')); };
    mic.onend = () => {
      if (mic !== recognition) return;
      recognition = null;
      $('#voice').classList.remove('listening');
    };
    mic.start();
    recognition = mic;
    $('#voice').classList.add('listening');
  } catch { toast(t('voiceError')); }
}

function stopVoice() {
  const mic = recognition;
  recognition = null;
  $('#voice').classList.remove('listening');
  mic?.abort();
}

function reset() {
  stopRun(false);
  stopVoice();
  inbox = createInbox();
  events = [];
  pending = null;
  state = 'ready';
  task = '';
  $('#prompt').value = '';
  $('#toast').hidden = true;
  localize();
}

$('#language').addEventListener('click', () => { language = 1 - language; localize(); });
$('#about').addEventListener('click', () => info('local','privacy'));
$('#close').addEventListener('click', () => $('#dialog').close());
$('#reset').addEventListener('click', reset);
$('#replay').addEventListener('click', replay);
$('#export').addEventListener('click', exportTrace);
$('#voice').addEventListener('click', () => {
  if (recognition) recognition.stop();
  else if (!(window.SpeechRecognition || window.webkitSpeechRecognition)) toast(t('voiceError'));
  else info('voice','voiceInfo','allowVoice',startVoice);
});
$('#samples').addEventListener('click', e => {
  const button = e.target.closest('[data-example]');
  if (button) run(t(examples[Number(button.dataset.example)][2]));
});
$('#events').addEventListener('click', e => {
  if (e.target.closest('#example')) run(t('replyCmd'));
});
$('#command').addEventListener('submit', e => {
  e.preventDefault();
  const text = $('#prompt').value.trim();
  if (text) run(text);
  else if (busy()) stopRun();
  else run(t('replyCmd'));
});
$('#prompt').addEventListener('input', controls);
$('#search').addEventListener('input', e => {
  const value = e.target.value;
  manualEdit();
  inbox.query = value;
  inbox.id = visibleIds()[0] ?? -1;
  renderInbox();
  renderReview();
});
$('#folder').addEventListener('click', () => {
  manualEdit();
  inbox.folder = !inbox.folder;
  inbox.query = '';
  inbox.id = visibleIds()[0] ?? -1;
  renderInbox();
  renderReview();
});
$('#threads').addEventListener('click', e => {
  const button = e.target.closest('[data-id]');
  if (!button || replayState) return;
  manualEdit();
  inbox.id = Number(button.dataset.id);
  renderInbox();
  renderReview();
});
$('#message').addEventListener('input', e => {
  if (e.target.id !== 'draft' || replayState) return;
  manualEdit();
  current().draft = e.target.value;
  renderReview();
});
$('#message').addEventListener('click', e => {
  const button = e.target.closest('button');
  if (!button || replayState) return;
  manualEdit();
  switch (button.id) {
    case 'clear':
      inbox.query = '';
      inbox.id = visibleIds()[0] ?? -1;
      break;
    case 'archive':
      stopRun(false);
      events = [];
      task = t('manual');
      changeFolder();
      return;
    case 'reply': current().draft = ''; break;
    case 'discard': current().draft = null; break;
    case 'send':
      if (!current().draft.trim()) return toast(t('emptyDraft'));
      if (!events.length || state !== 'done' || events.at(-1).action !== 'drafted') {
        task = t('manual');
        events = [];
      }
      requestReview();
      return;
  }
  renderInbox();
  renderReview();
  if (button.id === 'reply') $('#draft').focus();
});
$('#review').addEventListener('click', e => {
  const button = e.target.closest('button');
  if (!button || busy()) return;
  if (button.id === 'recheck') {
    const id = events.at(-1).originalId;
    if (!messages[id]) return;
    choose(id);
    state = 'done';
    log('refreshed', messages[id].name, 'search');
    if (current().draft?.trim()) requestReview();
    return;
  }
  if (!pending) return;
  if (button.id === 'approve') approve();
  if (button.id === 'reject') {
    pending = null;
    state = 'stopped';
    log('denied', t('stoppedHelp'), 'stop');
  }
  if (button.id === 'switch') {
    choose((pending.id + 1) % messages.length);
    log('changed', messages[inbox.id].name, 'swap', 'warn');
  }
});

document.addEventListener('keydown', e => {
  if (e.key !== 'Escape' || $('#dialog').open) return;
  stopVoice();
  stopRun();
});
window.addEventListener('resize', sizePrompt);
document.querySelectorAll('[data-icon]').forEach(el => { el.innerHTML = svg(el.dataset.icon); });
if (window.__TAURI__) {
  $('#desktop').hidden = false;
  $('#desktop').addEventListener('click', () => { window.location.href = './desktop.html'; });
}
reset();
if (new URLSearchParams(location.search).get('demo') === 'review') run(t('replyCmd'));
