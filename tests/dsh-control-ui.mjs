import assert from 'node:assert/strict';

export async function exerciseControl(page, button, live) {
  await button('通用操作').click();
  const panel = page.getByRole('region', { name: 'SkydiveKit 通用操作' });
  const image = panel.getByRole('img', { name: '操作会话当前画面' });
  const goal = panel.getByRole('textbox', { name: '操作指令' });
  const authorize = panel.getByRole('checkbox');
  const plan = button('DeepSeek 规划');
  const local = button('本地解析');
  const confirm = button('确认执行本步');
  const pause = button('打断并改口');
  const status = panel.getByRole('status');
  const pixels = () => image.getAttribute('src');
  async function preview(name) {
    if (process.argv.includes('--preview')) {
      await image.evaluate(img => img.decode());
      await panel.screenshot({ path: '.local/dsh-control-' + name + '.png' });
    }
  }
  await button('打开操作会话').click();
  await image.waitFor({ timeout: 16000 });
  const original = await pixels();
  assert.ok(await plan.isDisabled());
  await goal.fill('点击 展开设置');
  await authorize.check();
  await goal.fill('点击 不存在');
  assert.ok(await plan.isDisabled());
  await local.click();
  await status.filter({ hasText: '未匹配唯一目标' }).waitFor();
  await button('向下滚动').click();
  await confirm.waitFor();
  if (process.argv.includes('--mic')) {
    await page.evaluate(() => { window.testVoice.mode = 'question'; });
    await button('打断并说话').click();
    await status.filter({ hasText: '已转写' }).waitFor({ timeout: 22000 });
    assert.match(await goal.inputValue(), /第[一1]行的文[件檔]名/);
    assert.equal(await page.evaluate(() => window.testVoice.requests), 1);
    await page.waitForFunction(() => window.testVoice.tracks.every(t => t.readyState === 'ended'));
    assert.ok(await plan.isDisabled());
    console.log('Voice interrupted pending approval and replaced the command without dispatch.');
  } else await pause.click();
  await local.waitFor();
  assert.equal(await pixels() === original, true);
  assert.equal(await confirm.count(), 0);
  const commands = ['点击 展开设置', '填写 标签名称=青松', '点击 生成预览'];
  const reviews = ['点击「展开设置」', '将「标签名称」替换为「青松」', '点击「生成预览」'];
  const start = Date.now();
  if (live) {
    await goal.fill('展开设置，将标签名称填为青松，然后点击生成预览。看到预览结果就停止并报告显示的名称。');
    await authorize.check();
    await plan.click();
  }
  for (const [i, label] of reviews.entries()) {
    if (!live) {
      await goal.fill(commands[i]);
      await local.click();
    }
    await confirm.or(plan).waitFor({ timeout: 35000 });
    if (!await confirm.count()) throw Error('No proposal: ' + await status.innerText());
    await panel.getByText(label, { exact: true }).last().waitFor();
    assert.equal(await panel.locator('.sdk-point').count(), 1);
    await preview((live ? 'model-' : 'local-') + (i + 1));
    const before = await pixels();
    await confirm.click();
    await page.waitForFunction(prev => document.querySelector('img[alt="操作会话当前画面"]')?.src !== prev, before);
    if (!live) await local.waitFor();
    console.log(i + 1, label, Date.now() - start, 'ms');
  }
  await plan.or(confirm).waitFor({ timeout: 35000 });
  assert.ok(await plan.isVisible(), await status.innerText());
  if (live) {
    assert.match(await status.innerText(), /DeepSeek .*青松/);
    assert.ok((await panel.innerText()).includes('已执行 3 步'));
    console.log('DeepSeek verified after three steps in', Date.now() - start, 'ms');
    await preview('done');
  } else {
    for (const name of ['向下滚动', '向上滚动']) {
      await button(name).click();
      await confirm.click();
      await local.waitFor();
      assert.match(await status.innerText(), /已更新/);
    }
    await preview('manual');
  }
  await page.keyboard.press('Escape');
  await button('打开操作会话').waitFor();
  assert.equal(await image.count(), 0);
  assert.equal(await page.evaluate(() => window.testCapture.requests.length), 0);
  console.log('Controlled tab passed consent, interruption, action review, fresh frames and stop.');
}
