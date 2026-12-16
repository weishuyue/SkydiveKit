// Launch a disposable local DSH web profile. Never echo its browser token.
import { createRequire } from 'node:module';
import { symlink, mkdir, mkdtemp, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import assert from 'node:assert/strict';

const journey = process.argv.includes('--journey');
const quick = process.argv.includes('--quick');
const external = process.argv.includes('--external');
const trial = process.argv.includes('--trial');
if (trial && (external || !process.argv.includes('--mac'))) throw Error('--trial requires --mac without --external.');
if (external && !process.argv.includes('--mac')) throw Error('--external requires --ui --mac.');
const ui = process.argv.includes('--ui');
const dense = process.argv.includes('--live-dense');
const scenarios = ['--desktop', '--mac', '--control', '--public', '--explore', '--tour', '--dialogue', '--voice', '--read', '--lab', '--watch', '--tab', '--archive', '--browser', '--options', '--form'].filter(flag => process.argv.includes(flag));
const cross = process.argv.includes('--cross-app');
const tabs = process.argv.includes('--tabs');
const windows = process.argv.includes('--windows');
const editor = process.argv.includes('--editor');
const roundTrip = process.argv.includes('--round-trip');
if (roundTrip && !editor) throw Error('Use --round-trip with --editor --tabs --cross-app.');
if (editor && !tabs) throw Error('Use --editor with --cross-app --tabs.');
if (windows && (!cross || tabs)) throw Error('Use --windows with --cross-app without --tabs.');
if (tabs && !cross) throw Error('Use --tabs with --cross-app.');
const replay = process.argv.includes('--replay');
const transfer = process.argv.includes('--transfer');
const byApp = process.argv.includes('--by-app');
const across = process.argv.includes('--across-screens');
if (across && !byApp) throw Error('Use --across-screens with --by-app.');
if (byApp && (!roundTrip || transfer)) throw Error('Use --by-app with --round-trip without --transfer.');
const divertInput = process.argv.includes('--divert-input');
const cancelInput = process.argv.includes('--cancel-input');
if (cancelInput && !(transfer && replay && !divertInput)) throw Error('Use --cancel-input with --transfer --replay without --divert-input.');
if (transfer && !roundTrip) throw Error('Use --transfer with --round-trip.');
if (divertInput && !(transfer && replay && !process.argv.includes('--native-screen'))) throw Error('Use --divert-input with --transfer --replay and an isolated capture.');
const nativeScreen = process.argv.includes('--native-screen');
const stopReturn = process.argv.includes('--stop-return');
if (stopReturn && !(across && replay && nativeScreen)) throw Error('Use --stop-return with --across-screens --replay --native-screen.');
if (nativeScreen && !((windows || (editor && !process.argv.includes('--before-speech'))) && replay && !process.argv.includes('--live'))) {
  throw Error('--native-screen is offline only. Use --cross-app --replay with --windows or --tabs --editor.');
}
const changes = process.argv.includes('--changes');
const visualPoint = process.argv.includes('--visual-point');
const movedPoint = process.argv.includes('--moved-point');
if (movedPoint && !(visualPoint && replay)) throw Error('Use --moved-point with --visual-point --replay.');
if (visualPoint && (changes || cross || !ui || !scenarios.includes('--desktop') || process.argv.includes('--calculator') || !(replay || process.argv.includes('--live')))) throw Error('Use --visual-point with --ui --desktop and either --live or --replay.');
const transient = process.argv.includes('--transient');
const beforeSpeech = process.argv.includes('--before-speech');
if (beforeSpeech && !transient && !nativeScreen) throw Error('Use --before-speech with --changes --transient or --native-screen.');
if (transient && !changes) throw Error('Use --transient with --changes.');
if (replay && ((!cross && !changes && !visualPoint) || dense || journey || process.argv.includes('--live'))) throw Error('Use --replay with --ui --desktop and --changes, --visual-point or --cross-app, without --live.');
const calculator = cross || process.argv.includes('--calculator');
if (changes && (calculator || !ui || !scenarios.includes('--desktop') || (!replay && !process.argv.includes('--live')))) throw Error('Use --changes with --ui --desktop and either --live or --replay.');
if (calculator && !(scenarios.includes('--desktop') && (replay || process.argv.includes('--live')) && ui)) throw Error('--calculator requires --ui --desktop --live.');
if (scenarios.length > 1 || (scenarios.length && !ui)) {
  throw new Error('Select one --ui scenario: --desktop, --mac, --control, --public, --explore, --tour, --dialogue, --voice, --read, --lab, --watch, --tab, --archive, --browser, --options or --form.');
}
if (process.argv.includes('--mic') && !scenarios.includes('--control') && !external) {
  throw Error('--mic requires --ui --control or --ui --mac --external.');
}
if (process.argv.includes('--divert') && !scenarios.includes('--browser')) throw Error('--divert requires --ui --browser.');
if (ui && dense) throw new Error('Use --ui with --live or by itself.');
const live = dense || process.argv.includes('--live');
const displayQuestions = process.argv.includes('--display-questions');
const displays = process.argv.includes('--displays');
if (displayQuestions && !(ui && scenarios.includes('--desktop') && !displays && !dense && live && !replay && !calculator && !changes && !visualPoint && !nativeScreen)) {
  throw Error('Use --display-questions with --ui --desktop --live only.');
}
const titles = process.argv.includes('--titles');
const interrupt = process.argv.includes('--interrupt');
if (interrupt && !titles) throw Error('Use --interrupt with --titles.');
if (titles && !(ui && scenarios.includes('--desktop') && !displays && !dense && !displayQuestions && !replay && !calculator && !changes && !visualPoint && !nativeScreen && !process.argv.includes('--combined'))) {
  throw Error('Use --titles with --ui --desktop and optionally --live.');
}
const displayCheck = displays || displayQuestions || titles;
const combined = process.argv.includes('--combined');
const documentTitle = process.argv.includes('--document-title');
if (documentTitle && !(combined && displays)) throw Error('Use --document-title with --displays --combined.');
if (combined && !displayCheck) throw Error('Use --combined with --displays or --display-questions.');
if (displays && !(ui && scenarios.includes('--desktop') && !live && !replay && !calculator && !changes && !visualPoint)) {
  throw Error('Use --displays with --ui --desktop by itself. This check is offline only.');
}
if (live && scenarios.includes('--tour')) throw Error('The tour is offline only.');
if (process.argv.includes('--follow') && !(live && scenarios.includes('--dialogue') && !process.argv.includes('--point'))) {
  throw Error('Use --follow with --ui --dialogue --live.');
}
if (process.argv.includes('--point') && !(live && scenarios.includes('--dialogue'))) {
  throw Error('Use --point with --ui --dialogue --live.');
}
if (scenarios.includes('--read') && !live) throw Error('Use --ui --read --live for the single-question smoke test.');
if ((journey && (ui || dense)) || (quick && !journey)) throw Error('Use --journey [--quick] [--live] by itself.');
if (live && !process.env.DEEPSEEK_API_KEY) throw new Error('Set DEEPSEEK_API_KEY for --live.');
const launchApp = process.argv.includes('--one-click-app');
const oneClickDialogue = process.argv.includes('--one-click-dialogue');
const keychain = process.argv.includes('--keychain');
if (keychain && (!oneClickDialogue || live || process.platform !== 'darwin')) {
  throw Error('Use --keychain with --one-click-dialogue on macOS, without --live.');
}
const spokenStop = process.argv.includes('--spoken-stop') || launchApp;
if (oneClickDialogue && (spokenStop || !ui || !scenarios.includes('--desktop') || replay || displayCheck || calculator || visualPoint || changes)) {
  throw Error('Use --one-click-dialogue with --ui --desktop and optionally --live.');
}
if (spokenStop && (!ui || !scenarios.includes('--desktop') || live || replay || displayCheck)) {
  throw Error('Use --spoken-stop with --ui --desktop only.');
}
if (launchApp) {
  const state = execFileSync('/usr/bin/osascript', ['-l', 'JavaScript', '-e', `
    ObjC.import("AppKit");
    const current = ObjC.unwrap($.NSWorkspace.sharedWorkspace.frontmostApplication.bundleIdentifier);
    current === "com.apple.UserNotificationCenter" ? "prompt" :
      Number($.NSRunningApplication.runningApplicationsWithBundleIdentifier("com.apple.calculator").count) ? "calculator" : "ready";
  `], { encoding: 'utf8' }).trim();
  if (state === 'prompt') throw Error('macOS has a permission or notification dialog in front. Resolve it before the foreground test.');
  if (state !== 'ready') throw Error('Close Calculator before the foreground test.');
}
const home = await mkdtemp(join(tmpdir(), 'skydive-dsh-'));
const env = { ...process.env, DSH_HOME: home, SKYDIVE_TEST_LIVE: dense ? 'dense' : live ? '1' : '0' };
delete env.DEEPSEEK_API_KEY;
env.SKYDIVEKIT_LAB = ui && !oneClickDialogue && (!scenarios.includes('--desktop') || live || replay || displayCheck) ? '1' : '0';
env.SKYDIVE_QUICK = quick ? '1' : '0';
env.SKYDIVEKIT_BROWSER = scenarios.some(s => ['--control', '--public', '--explore', '--tour', '--browser', '--options', '--form'].includes(s)) ? '1' : '0';
for (const key of Object.keys(env)) if (key.startsWith('SKYDIVEKIT_MAC_')) delete env[key];
if (scenarios.includes('--mac') && !trial) {
  env.SKYDIVEKIT_MAC_HELPER = process.env.SKYDIVEKIT_TEST_MAC_HELPER || fileURLToPath(new URL('../.local/skydivekit-mac', import.meta.url));
  if (!external) env.SKYDIVEKIT_MAC_DEMO = '1';
}
if (process.argv.includes('--visible') && !scenarios.includes('--control')) throw Error('--visible requires --ui --control.');
env.SKYDIVEKIT_CONTROL_VISIBLE = process.argv.includes('--visible') ? '1' : '0';
delete env.SKYDIVEKIT_CONTROL_URL;
delete env.SKYDIVEKIT_CONTROL_HTML;
if (scenarios.includes('--control')) {
  env.SKYDIVEKIT_CONTROL_HTML = await readFile(new URL('./fixtures/control.html', import.meta.url), 'utf8');
}
delete env.SKYDIVEKIT_PUBLIC_SITES;
if (scenarios.includes('--public')) env.SKYDIVEKIT_PUBLIC_SITES = 'https://docs.python.org/zh-cn/3/tutorial/';
delete env.SKYDIVEKIT_SITE;
if (scenarios.includes('--explore')) {
  env.SKYDIVEKIT_SITE = await readFile(new URL('./fixtures/guide-site.json', import.meta.url), 'utf8');
}
delete env.SKYDIVEKIT_PAGE;
if (scenarios.includes('--form')) {
  env.SKYDIVEKIT_PAGE = await readFile(new URL('./fixtures/form.html', import.meta.url), 'utf8');
} else if (scenarios.includes('--options')) {
  env.SKYDIVEKIT_PAGE = await readFile(new URL('./fixtures/options.html', import.meta.url), 'utf8');
}
const root = fileURLToPath(new URL('../', import.meta.url));
if (scenarios.includes('--desktop')) env.SKYDIVEKIT_DESKTOP_DIR ??= join(root, 'desktop');
const options = { env, cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] };
const dsh = (...args) => execFileSync('dsh', args, options);
let host, fixture;
try {
  console.log('Testing DSH', dsh('--version').trim());
  dsh('web', '--dump-config');
  if (keychain) {
    await mkdir(join(home, 'local-plugins'), { recursive: true });
    await writeFile(join(home, 'local-plugins', 'skydivekit-use-keychain'), '');
  }
  const pkg = JSON.parse(await readFile(new URL('../plugins/dsh-skydivekit/package.json', import.meta.url)));
  const bundle = process.argv.includes('--packed')
    ? `./.local/${pkg.name}-${pkg.version}.tgz` : './plugins/dsh-skydivekit';
  dsh('plugin', '--profile', 'web', 'add', bundle);
  assert.match(dsh('web', '--dump-config'), /name: ['"]?dsh-skydivekit/);
  const probe = fileURLToPath(new URL(journey ? './dsh-journey.mjs' : './dsh-probe.mjs', import.meta.url));
  const patch = join(home, 'test.yml');
  await writeFile(patch, '- insert:\n    - id: skydivekit-probe\n      name: ' + JSON.stringify(probe) + '\n');
  if (external) {
    const { launchMacFixture } = await import('./mac-window.mjs');
    fixture = await launchMacFixture(home, process.argv.includes('--mic') ? '北京' : '青松');
    env.SKYDIVEKIT_MAC_BUNDLE = fixture.bundle;
    env.SKYDIVEKIT_MAC_TITLE = fixture.title;
  }
  if ((live || replay || displayCheck || spokenStop || oneClickDialogue) && scenarios.includes('--desktop')) {
    const dir = env.SKYDIVEKIT_DESKTOP_DIR = join(home, 'test-runtime');
    await mkdir(dir);
    env.SKYDIVEKIT_DESKTOP_USER_DATA = dir;
    await symlink(join(root, 'desktop/node_modules'), join(dir, 'node_modules'));
    await writeFile(join(dir, 'package.json'), JSON.stringify({ name: 'skydivekit-desktop', main: 'index.cjs' }));
    const entry = spokenStop || oneClickDialogue ? 'tests/dsh-spoken-stop.cjs' : displayCheck ? 'desktop/scripts/check-mac-displays.js'
      : calculator || changes || visualPoint ? 'desktop/scripts/check-mac-app.js' : 'tests/dsh-desktop-live.cjs';
    const flags = oneClickDialogue ? ['--one-click-dialogue', ...(live || keychain ? ['--live'] : [])] : launchApp ? ['--one-click-app'] : titles ? ['--voice', '--titles', ...(interrupt ? ['--interrupt'] : live ? ['--display-questions'] : []), ...(live ? ['--live'] : [])] : displayCheck ? ['--voice', '--apps', ...(combined ? ['--combined'] : []), ...(documentTitle ? ['--document-title'] : []), ...(displayQuestions ? ['--display-questions', '--live'] : [])] : [...editor ? ['--editor'] : [], ...roundTrip ? ['--round-trip'] : [], ...byApp ? ['--by-app'] : [], ...across ? ['--across-screens'] : [], ...stopReturn ? ['--stop-return'] : [], ...transfer ? ['--transfer'] : [], ...divertInput ? ['--divert-input'] : [], ...cancelInput ? ['--cancel-input'] : [], ...beforeSpeech ? ['--before-speech'] : [], ...movedPoint ? ['--moved-point'] : [], ...visualPoint ? ['--visual-point'] : [], ...replay ? ['--replay'] : [], ...changes ? ['--changes'] : [], ...transient ? ['--transient'] : [], ...cross ? ['--cross-app'] : [], ...tabs ? ['--tabs'] : [], ...windows ? ['--windows'] : [], ...nativeScreen ? ['--native-screen'] : []];
    const prepare = 'process.argv.push(...' + JSON.stringify(flags) + ');' + (cross || visualPoint || displayCheck ? 'Object.assign(process.env,' + JSON.stringify({
      SKYDIVEKIT_TEST_PLAYWRIGHT: createRequire(import.meta.url).resolve('playwright'),
      CHROME_PATH: process.env.CHROME_PATH,
    }) + ');' : '');
    await writeFile(join(dir, 'index.cjs'), prepare + 'process.env.SKYDIVEKIT_CHECK_TMP=__dirname;require(' + JSON.stringify(join(root, entry)) + ');');
    fixture = { result: join(dir, 'result') };
  }
  if (live) env.DEEPSEEK_API_KEY = process.env.DEEPSEEK_API_KEY;
  host = spawn('dsh', ['web', ...ui ? [] : ['--patch', patch], '--no-open', '--host', '127.0.0.1', '--port', '0'], options);
  const timer = setTimeout(() => host.kill(), journey ? 115000 : dense || (live && ui) ? 245000 : live || ui ? 85000 : 12000);
  host.once('exit', () => clearTimeout(timer));
  const out = createInterface({ input: host.stdout });
  host.stderr.on('data', data => {
    if (String(data).includes('listen EPERM')) console.error('Loopback listener denied');
  });
  let report;
  for await (const line of out) {
    if (ui) {
      const address = line.match(/http:\/\/127\.0\.0\.1:\d+\/\?token=\S+/)?.[0];
      if (!address) continue;
      const { exercisePanel } = await import('./dsh-ui.mjs');
      await exercisePanel(address, live || keychain || replay || displayCheck, fixture);
      report = { results: [] };
      break;
    }
    if (line.startsWith('SKYDIVE_TEST ')) {
      report = JSON.parse(line.slice('SKYDIVE_TEST '.length));
      break;
    }
  }
  assert.ok(report, 'DSH exited without a test report');
  assert.ok(!report.error, JSON.stringify(report));
  if (journey) {
    const { score } = await import('./journey-score.mjs');
    const summary = score(report.trace);
    const path = '.local/journey-' + report.trace.mode + (quick ? '-quick' : '') + '.json';
    await mkdir('.local', { recursive: true });
    await writeFile(path, JSON.stringify(report.trace, null, 2) + '\n');
    console.log(path, JSON.stringify(summary));
    assert.equal(summary.passed, summary.total, 'Journey missed a cue');
  } else {
    verifyProbe(report);
  }
} finally {
  if (host && host.exitCode === null && !host.signalCode) {
    const exit = once(host, 'exit');
    host.kill();
    // The disposable web host can keep idle sockets open after live runs.
    const force = setTimeout(() => host.kill('SIGKILL'), 6000);
    try { await exit; } finally { clearTimeout(force); }
  }
  await fixture?.close?.();
  await rm(home, { recursive: true, force: true });
}

function verifyProbe(report) {
  if (!ui) console.log('Passed bundle installation, command registration, help and image admission checks.');
  for (const result of report.results) console.log(JSON.stringify(result));
  assert.equal(report.results.length, dense ? 6 : live && !ui ? 2 : 0);
  assert.ok(report.results.every(item => item.hit), 'Live result missed a target');
}
