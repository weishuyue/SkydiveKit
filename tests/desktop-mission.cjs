// Renderer-only. Every desktop command is a stub, with synthetic results and no network.
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const file = name => pathToFileURL(path.resolve(__dirname, '..', name)).href;
const desktop = file('playground/desktop.html');
const harness = '?mission=NP-279&display=6';

function mock() {
  window.commands = [];
  window.started = [];
  window.info = { ready: true, credential: true, issue: '', displays: [2, 6] };
  window.report = {
    phase: location.search.includes('mission=') ? 'pending' : 'idle',
    parcel: 'NP-279', readback: '', reason: '', step: 0, requests: 0, events: [], elapsed_ms: 0
  };
  window.__TAURI__ = { core: { invoke: async (name, args) => {
    commands.push(name);
    switch (name) {
      case 'mission_info': return { ...info };
      case 'mission_voice':
        window.sequence = (window.sequence || 0) + 1;
        return window.voiceView = {epoch:sequence,mode:args.mode==='off'?'':args.mode,
          event:args.mode==='off'?'off':'loading'};
      case 'mission_voice_state': return {...voiceView};
      case 'mission_save_key':
        if (!['synthetic-test-input', 'synthetic-test-replacement'].includes(args.key))
          throw new Error('bad synthetic input');
        return new Promise(resolve => {
          window.finishSave = () => { info.credential = true; resolve(true); };
        });
      case 'mission_test_key':
        if (JSON.stringify(args) !== '{"consent":true}') throw 'bad_probe_arguments';
        if (window.probeError) throw window.probeError;
        return new Promise(resolve => { window.finishProbe = () => resolve(372); });
      case 'mission_delete_key':
        if (JSON.stringify(args) !== '{"confirm":true}' || window.failDelete) return false;
        info.credential = false;
        return true;
      case 'mission_start':
        started.push(args);
        if (window.refuse) throw 'approval_required';
        report = { ...report, parcel: args.parcel, phase: 'starting' };
        if (window.delayStart) return new Promise(resolve => {
          const initial = report;
          window.releaseStart = () => resolve(initial);
        });
        return report;
      case 'mission_status':
        if (window.delayStatus) return new Promise(resolve => {
          const old = report;
          window.releaseStatus = () => resolve(old);
        });
        return report;
      case 'mission_stop':
        report = { ...report, phase: 'stopped', reason: 'cancelled' };
        return report;
      case 'stop': case 'desktop_ready': return;
      default: throw new Error('Unexpected IPC');
    }
  } } };
}

async function main() {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true });
  try {
    const page = await browser.newPage({
      viewport: { width: 1130, height: 790 }, locale: 'en-US', offline: true, serviceWorkers: 'block'
    });
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.route(/^https?:/, route => { errors.push('Unexpected network request'); return route.abort(); });
    page.setDefaultTimeout(6000);
    const open = search => page.goto(desktop + search);
    const count = name => page.evaluate(n => commands.filter(c => c === n).length, name);
    const panel = phase => page.waitForSelector('#missionProgress[data-phase="' + phase + '"]');
    const update = next => page.evaluate(next => {
      report = { ...report, ...next };
      window.dispatchEvent(new Event('focus'));
    }, next);
    const run = async () => {
      await page.check('#missionConsent');
      await page.click('#missionStart');
    };
    const fits = async (...selectors) => {
      const clipping = await page.evaluate(selectors => selectors.filter(s => {
        const el = document.querySelector(s), rect = el.getBoundingClientRect();
        return rect.height === 0 || rect.left < 0 || rect.top < 0 || rect.right > innerWidth ||
          rect.bottom > innerHeight || el.scrollWidth > el.clientWidth + 1;
      }), selectors);
      assert.deepEqual(clipping, []);
    };
    const verified = {
      phase: 'verified', step: 5, requests: 6, elapsed_ms: 12890, readback: 'XY7JR4',
      events: ['click', 'click', 'click', 'switch', 'type', 'done']
    };

    await page.goto(file('docs/lab/dispatch.html'));
    const ids = await page.evaluate(() => window.labIds());
    await open('?lab=1');
    assert.match(await page.innerText('#missionPackage'), /Windows app/);
    assert.ok(await page.isDisabled('#missionStart'));

    await page.addInitScript(mock);
    await open('');
    assert.ok(await page.isHidden('#missionLab'));
    assert.equal(await count('mission_info'), 0);
    await page.evaluate(() => { info.credential = false; });
    await page.click('#missionTab');
    assert.ok(await page.isDisabled('#missionConsent'));
    await page.click('#missionSettings');
    assert.ok(await page.isHidden('#missionTest'));
    await page.click('#missionEdit');
    assert.equal(await page.getAttribute('#missionKey', 'type'), 'password');
    assert.equal(await page.getAttribute('#missionKey', 'autocomplete'), 'off');
    assert.ok(await page.isDisabled('#missionConsent'));
    await page.fill('#missionKey', 'synthetic-test-input');
    await page.click('#missionSave');
    assert.equal(await page.locator('#missionKey').count(), 0);
    await page.evaluate(() => window.finishSave());
    await page.waitForSelector('#missionTest:enabled');
    assert.equal(await count('mission_save_key'), 1);
    assert.equal(await count('mission_start'), 0);
    assert.equal(await count('mission_test_key'), 0);
    assert.match(await page.innerText('#serviceMessage'), /not yet tested/i);
    await page.click('#missionEdit');
    assert.equal(await page.inputValue('#missionKey'), '');
    await page.fill('#missionKey', 'synthetic-test-replacement');
    await page.click('#missionSave');
    assert.ok(await page.isDisabled('#missionEdit'));
    await page.evaluate(() => window.finishSave());
    await page.waitForSelector('#missionTest:enabled');
    assert.equal(await count('mission_save_key'), 2);
    await page.click('#servicesClose');
    await page.selectOption('#missionDisplay', '6');
    await page.check('#missionConsent');
    await page.click('#missionSettings');
    assert.ok(!await page.isChecked('#missionConsent'));
    assert.ok(await page.isDisabled('#missionStart'));
    await page.click('#missionTest');
    assert.match(await page.innerText('#confirmInfo'), /synthetic image.*billed/i);
    await page.evaluate(() => document.querySelector('#confirmAction').click());
    await page.click('#cancelAction');
    assert.equal(await count('mission_test_key'), 0);
    await page.click('#missionTest');
    await page.click('#confirmAction');
    for (const id of ['missionTest', 'missionDelete', 'missionEdit', 'missionStart'])
      assert.ok(await page.isDisabled('#' + id));
    await page.evaluate(() => window.finishProbe());
    assert.match(await page.innerText('#serviceMessage'), /target located.*372 ms/i);
    assert.equal(await count('mission_test_key'), 1);
    for (const [error, expected] of [['auth', /key rejected/i], ['miss', /target was missed/i],
      ['busy', /current operation/i], ['synthetic-test-private', /test failed/i]]) {
      await page.evaluate(code => { window.probeError = code; }, error);
      await page.click('#missionTest');
      await page.click('#confirmAction');
      assert.match(await page.innerText('#serviceMessage'), expected);
    }
    assert.equal(await count('mission_test_key'), 5);
    await page.click('#missionDelete');
    await page.click('#cancelAction');
    assert.equal(await count('mission_delete_key'), 0);
    for (const fail of [true, false]) {
      await page.evaluate(value => { window.failDelete = value; }, fail);
      await page.click('#missionDelete');
      await page.click('#confirmAction');
      assert.match(await page.innerText('#serviceMessage'), fail ? /could not remove/i : /key removed/i);
      assert.equal(await page.isHidden('#missionTest'), !fail);
    }
    assert.equal(await count('mission_delete_key'), 2);
    await page.click('#missionEdit');
    await page.fill('#missionKey', 'synthetic-test-input');
    await page.click('#servicesClose');
    await page.waitForSelector('#missionKey', {state: 'detached'});
    assert.equal(await page.locator('#missionKey').count(), 0);
    assert.equal(await count('mission_save_key'), 2);
    assert.equal(await count('mission_start'), 0);
    assert.equal(await count('mission_voice'), 0);
    assert.ok(await page.isDisabled('#missionConsent'));
    assert.doesNotMatch(await page.content(), /synthetic-test-/);
    assert.equal(await page.evaluate(() => localStorage.length + sessionStorage.length), 0);
    await page.click('#singleTab');
    await open('?lab=1');

    assert.deepEqual(await page.locator('#missionParcel option').allTextContents(), ids);
    for (const mode of ['mic-off', 'permission-denied', 'speech-unavailable']) {
      await open('?lab=1&display=6');
      await page.evaluate(mode => {
        window.mediaCalls = 0;
        Object.defineProperty(navigator, 'mediaDevices', { configurable:true, value:
          mode === 'speech-unavailable' ? undefined : { getUserMedia() { mediaCalls++; throw Error('denied'); } } });
        window.speechSynthesis.speak = () => { mediaCalls++; };
        if (mode === 'speech-unavailable') window.SpeechRecognition = undefined;
      }, mode);
      await page.waitForSelector('#missionConsent:enabled');
      await page.check('#missionConsent');
      await page.fill('#missionText','查 RK-374');
      assert.ok(!await page.isChecked('#missionConsent'));
      assert.ok(await page.isDisabled('#missionStart'));
      await page.evaluate(() => {
        const field = document.getElementById('missionText');
        field.dispatchEvent(new CompositionEvent('compositionstart'));
      });
      await page.keyboard.press('Enter');
      assert.equal(await page.inputValue('#missionParcel'), 'NP-279');
      await page.evaluate(() => document.getElementById('missionText').dispatchEvent(new CompositionEvent('compositionend')));
      await page.keyboard.press('Enter'); // Some IMEs finish composition before the keydown.
      assert.equal(await page.inputValue('#missionParcel'), 'NP-279');
      await page.keyboard.press('Enter');
      assert.equal(await page.inputValue('#missionParcel'), 'RK-374');
      assert.match(await page.innerText('#missionGoal'), /RK-374/);
      assert.ok(!await page.isChecked('#missionConsent'));
      assert.equal(await count('mission_start'), 0);
      await page.focus('#missionDemo');
      await page.keyboard.press('Enter');
      await page.keyboard.press('Escape');
      await page.waitForSelector('#practiceDialog',{state:'hidden'});
      assert.equal(await page.inputValue('#practiceEditor'),'');
      await page.click('#missionDemo');
      await page.waitForFunction(() => document.querySelector('#practiceStatus').textContent.includes('matched'));
      assert.equal(await page.inputValue('#practiceEditor'), await page.innerText('#practiceRows [aria-current] span'));
      assert.ok(await page.isHidden('#missionResult'));
      await page.click('#practiceClose');
      for (const invalid of ['查', '查 RK-374 NP-279', '查 RK-374 并发送', 'Look up AB-123']) {
        await page.fill('#missionText',invalid);
        await page.press('#missionText','Enter');
        assert.equal(await page.inputValue('#missionText'),invalid);
        assert.equal(await page.getAttribute('#missionText','aria-invalid'),'true');
        assert.ok(await page.isDisabled('#missionDemo'));
        assert.ok(await page.isDisabled('#missionConsent'));
      }
      await page.fill('#missionText', 'Look up NP-279');
      await page.press('#missionText','Enter');
      assert.equal(await page.inputValue('#missionParcel'), 'NP-279');
      assert.equal(await count('mission_start'),0);
      await run();
      await update(verified);
      await panel('verified');
      assert.equal(await page.innerText('#missionReadback'), verified.readback);
      assert.equal(await count('mission_voice'),0);
      assert.equal(await page.evaluate(()=>mediaCalls),0);
      assert.deepEqual(await page.evaluate(()=>started),[{display:6,parcel:'NP-279',consent:true}]);
    }
    await open('?lab=1');
    assert.ok(await page.isChecked('#missionPair'));
    assert.equal(await page.inputValue('#missionDisplay'), '');
    assert.ok(await page.isDisabled('#missionConsent'));
    await page.selectOption('#missionDisplay', '2');
    await page.check('#missionConsent');
    await page.selectOption('#missionDisplay', '6');
    assert.ok(!await page.isChecked('#missionConsent'));
    await page.check('#missionConsent');
    await page.selectOption('#missionParcel', 'RK-374');
    assert.ok(await page.isDisabled('#missionStart'));
    await page.check('#missionConsent');
    await page.click('#missionRefresh');
    assert.ok(!await page.isChecked('#missionConsent'));
    assert.match(await page.innerText('#missionGoal'), /RK-374/);
    await page.check('#missionConsent');
    await page.evaluate(() => document.getElementById('missionStart').click());
    assert.equal(await count('mission_start'), 0);
    await page.focus('#missionStart');
    await page.keyboard.down('Enter');
    await page.keyboard.press('Escape');
    await page.keyboard.up('Enter');
    assert.equal(await count('mission_start'), 0);
    await page.keyboard.down('Enter');
    await page.keyboard.down('Enter');
    assert.equal(await count('mission_start'), 0);
    await page.keyboard.up('Enter');
    await panel('starting');
    assert.deepEqual(await page.evaluate(() => started), [{ display: 6, parcel: 'RK-374', consent: true }]);
    assert.ok(!await page.isChecked('#missionConsent'));
    assert.ok(await page.isDisabled('#singleTab'));
    assert.ok(await page.isHidden('#playground'));
    await update({ phase: 'running', requests: 2, step: 1, events: ['click'], elapsed_ms: 1700 });
    await panel('running');
    await page.setViewportSize({ width: 780, height: 580 });
    await fits('#missionStop', '#missionSafety', '#missionRequests', '#missionPhase', '#missionEvents');
    assert.equal(await page.innerText('#missionRequests'), '2 / 8');
    await page.click('#lang');
    assert.match(await page.innerText('#missionStop'), /接管/);
    await fits('#missionStop', '#missionSafety', '#missionRequests', '#missionPhase');
    await update(verified);
    await panel('verified');
    assert.equal(await page.innerText('#missionReadback'), verified.readback);
    assert.equal(await page.innerText('#missionStep'), '5');
    assert.equal(await page.locator('#missionEvents li').count(), 6);
    assert.match(await page.innerText('#missionElapsed'), /12\.9/);
    await fits('#missionReadback', '#missionPhase', '#missionReset');
    await page.click('#missionReset');
    assert.ok(await page.isDisabled('#missionStart'));
    assert.equal(await page.innerText('#missionReadback'), '');

    // A cancellation invalidates both a late start reply and a late progress poll.
    for (const stage of ['Start', 'Status']) {
      await open('?lab=1&display=6');
      assert.equal(await page.inputValue('#missionDisplay'), '6');
      await page.evaluate(stage => { window['delay' + stage] = true; }, stage);
      await run();
      await page.waitForFunction(stage => !!window['release' + stage], stage);
      if (stage === 'Start') await page.click('#missionStop');
      else await page.keyboard.press('Escape');
      await panel('stopped');
      await page.evaluate(stage => window['release' + stage](), stage);
      assert.equal(await count('mission_stop'), 1);
      assert.equal(await count('stop'), 0);
      assert.equal(await page.getAttribute('#missionProgress', 'data-phase'), 'stopped');
      assert.ok(await page.isHidden('#missionResult'));
    }

    await open(harness);
    await page.waitForSelector('#missionConsent:enabled');
    assert.ok(await page.isHidden('#missionCompose'));
    assert.ok(await page.isDisabled('#missionText'));
    assert.ok(await page.isHidden('#missionDemo'));
    assert.ok(await page.isDisabled('#missionParcel'));
    assert.ok(await page.isDisabled('#missionDisplay'));
    assert.ok(await page.isDisabled('#singleTab'));
    assert.equal(await page.inputValue('#missionDisplay'), '6');
    assert.ok(await page.isDisabled('#missionStart'));
    assert.match(await page.innerText('#missionStop'), /Reject/);
    await page.click('#missionStop');
    await panel('stopped');
    assert.equal(await count('mission_start'), 0);
    assert.ok(await page.isHidden('#missionReset'));
    await open(harness);
    await page.check('#missionConsent');
    await update({ phase: 'stopped', reason: 'task_expired', readback: 'HIDDEN' });
    await panel('stopped');
    assert.match(await page.innerText('#missionReason'), /expired/);
    assert.equal(await page.innerText('#missionReadback'), '');
    assert.equal(await count('mission_start'), 0);
    await open(harness);
    await run();
    await update(verified);
    await panel('verified');
    assert.ok(await page.isHidden('#missionReset'));
    assert.equal(await page.innerText('#missionReadback'), verified.readback);

    await open('?mission=NP-279&display=99');
    assert.ok(await page.isDisabled('#missionConsent'));
    assert.equal(await page.inputValue('#missionDisplay'), '');
    await open('?lab=1&display=6');
    await run();
    await update({ ...verified, parcel: 'HX-739' });
    await panel('stopped');
    assert.equal(await page.innerText('#missionReadback'), '');
    await open('?lab=1&display=6');
    await page.evaluate(() => { window.refuse = true; });
    await run();
    await panel('stopped');
    assert.match(await page.innerText('#missionReason'), /Recheck/);
    await page.click('#missionReset');
    await page.evaluate(() => { info = { ...info, ready: false, displays: [], issue: 'no_display' }; });
    await page.click('#missionRefresh');
    assert.match(await page.innerText('#missionPackage'), /1560 × 870/);
    assert.ok(await page.isDisabled('#missionConsent'));
    await open('?lab=1&display=6');
    assert.equal(await count('mission_voice'),0);
    await page.check('#missionConsent');
    await page.click('#voiceDrill');
    assert.ok(await page.isDisabled('#missionConsent'));
    assert.ok(!await page.isChecked('#missionConsent'));
    await page.evaluate(()=>{voiceView.event='demo';});
    await page.waitForSelector('#drillTerms:visible');
    await page.check('#missionConsent');
    await page.click('#voiceMic');
    assert.ok(!await page.isChecked('#missionConsent'));
    assert.ok(await page.isHidden('#drillTerms'));
    await page.click('#voiceSample');
    await page.evaluate(()=>{voiceView={event:'start',mode:'',epoch:4};});
    await page.waitForFunction(()=>document.querySelector('#voiceHelp').innerText.includes('Recognized'));
    assert.equal(await count('mission_start'),0);
    await page.click('#voiceMic');
    await page.evaluate(()=>{voiceView.event='ready'; window.refuse=true;});
    await page.waitForSelector('#missionConsent:enabled');
    await run();
    await panel('stopped');
    assert.equal(await page.evaluate(()=>voiceView.event),'off');
    assert.equal(await page.evaluate(()=>started[0].voiceTicket),4);
    assert.deepEqual(errors, []);
    console.log('Passed offline task lab checks for setup, one-run consent, progress, stop, readback and pinned requests');
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
