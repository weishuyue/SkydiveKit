// Independent browser assertions, without model access or a DSH profile.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { openSandbox } from '../plugins/dsh-skydivekit/sandbox.js';
import { formDriver } from '../plugins/dsh-skydivekit/form-page.js';
import { bindForm, formEntries, formDecision, verifyForm } from '../plugins/dsh-skydivekit/form.js';

const html = await readFile(new URL('./fixtures/form.html', import.meta.url), 'utf8');
const signal = AbortSignal.timeout(45000);
const origin = 'https://form.skydive.test';
const entries = formEntries('队员代号=松子；出发时段=清晨；交通方式=集体大巴；补充说明=偏好林间路线；借用望远镜=是；装备提示=打开');
await openSandbox(signal, origin, path => path === '/' ? html : undefined, async (page, context, close) => {
  try {
    const app = await formDriver(page, context, close, signal);
    await page.evaluate(() => {
      window.testEvents = { submissions: 0, submitClicks: 0 };
      document.addEventListener('submit', () => window.testEvents.submissions++, true);
      document.addEventListener('click', e => {
        if (e.target.type === 'submit') window.testEvents.submitClicks++;
      }, true);
    });
    let { view } = await app.snapshot();
    const plan = bindForm(entries, view.fields);
    assert.equal(view.fields.some(f => f.label === '提交报名'), false);
    assert.throws(() => bindForm([...entries.slice(0, 2), { key: '提交报名', value: '打开' }], view.fields));
    assert.throws(() => bindForm(formEntries('出发时段=傍晚；队员代号=小明'), view.fields));
    let steps = 0;
    for (; steps < 12; steps++) {
      const { choice, done } = formDecision(plan, view);
      if (done) break;
      assert.ok(await app.hit(choice));
      await app.perform(choice);
      const next = await app.snapshot();
      verifyForm(choice, view, next.view);
      view = next.view;
    }
    assert.equal(steps, 7);
    assert.equal(await page.getByLabel('队员代号').inputValue(), '松子');
    assert.equal(await page.getByLabel('出发时段').inputValue(), '清晨');
    assert.equal(await page.getByLabel('补充说明').inputValue(), '偏好林间路线');
    assert.ok(await page.getByLabel('集体大巴').isChecked());
    assert.ok(!await page.getByLabel('自行前往').isChecked());
    assert.ok(await page.getByLabel('借用望远镜').isChecked());
    assert.ok(await page.getByText('建议携带水壶，穿防滑鞋。').isVisible());
    assert.ok(await page.evaluate(() => scrollY > 0));
    assert.deepEqual(await page.evaluate(() => window.testEvents), { submissions: 0, submitClicks: 0 });
    assert.equal(page.url(), origin + '/');
    await page.getByLabel('队员代号').evaluate(el => el.replaceWith(el.cloneNode(true)));
    await assert.rejects(app.snapshot());
    await page.setContent('<form><label>代号<input></label><label>密钥<input type="password"></label></form>');
    const privateForm = await formDriver(page, context, close, signal);
    await assert.rejects(privateForm.snapshot());
    console.log('Verified six native controls and scrolling. Zero submit clicks or events. Replacement and password form rejected.');
  } finally {
    await close();
  }
});
