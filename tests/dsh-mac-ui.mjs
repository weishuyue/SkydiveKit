import assert from 'node:assert/strict';

export async function exerciseMac(page, button, live, fixture) {
  await button('通用操作').click();
  const panel = page.getByRole('region', { name: 'SkydiveKit 通用操作' });
  const intro = button('连接原生窗口');
  const goal = panel.getByRole('textbox', { name: '操作指令' });
  const local = button('本地解析');
  const consent = panel.getByRole('checkbox');
  const plan = button('DeepSeek 规划');
  const confirm = button('确认执行本步');
  const status = panel.getByRole('status');
  const controls = panel.locator('.sdk-fields');
  await intro.click();
  await controls.waitFor({ timeout: 12000 }).catch(async () => { throw Error(await status.innerText()); });
  assert.ok((await panel.innerText()).includes(fixture ? 'macOS · ' + fixture.bundle : 'AppKit · 本机演示'));
  assert.equal(await panel.getByRole('img').count(), 0);
  assert.ok(await plan.isDisabled());
  await button('向下滚动').click();
  await confirm.waitFor();
  await button('打断并改口').click();
  await local.waitFor();
  assert.equal(await confirm.count(), 0);
  assert.match(await controls.innerText(), /滚动位置 0%/);

  await fixture?.verify(0);
  const actions = ['点击 展开设置', '填写 标签名称=青松', '点击 显示预览'];
  const names = ['点击「展开设置」', '将「标签名称」替换为「青松」', '点击「显示预览」'];
  const checks = ['空白', '已填写', '已选中'];
  const start = performance.now();
  if (live) {
    await goal.fill('点击展开设置，填写标签名称为青松，然后勾选显示预览。看到已填写并且已选中时就报告完成。');
    await consent.check();
    await plan.click();
  }
  for (const [i, action] of actions.entries()) {
    if (!live) {
      await goal.fill(action);
      await local.click();
    }
    await confirm.or(plan).waitFor({ timeout: 35000 });
    assert.ok(await confirm.isVisible(), await status.innerText());
    await panel.getByText(names[i], { exact: true }).last().waitFor();
    assert.equal(await controls.locator('[aria-current=true]').count(), 1);
    const proposed = performance.now();
    await confirm.click();
    await controls.getByText(new RegExp(checks[i])).waitFor();
    await fixture?.verify(i + 1);
    assert.doesNotMatch(await controls.innerText(), /青松/);
    console.log(i + 1, names[i], 'cumulative ms', Math.round(performance.now() - start),
      'confirm to observed ms', Math.round(performance.now() - proposed));
    if (!live) await local.waitFor();
  }
  if (live) {
    await plan.or(confirm).waitFor({ timeout: 35000 });
    assert.match(await status.innerText(), /DeepSeek ·/);
    console.log('Native goal finished ms', Math.round(performance.now() - start));
  }
  if (process.argv.includes('--preview')) {
    await panel.screenshot({ path: fixture ? '.local/dsh-mac-external.png' : '.local/dsh-mac17.png' });
  }
  if (!live) {
    const positions = fixture ? [25, 50, 75, 100, 75, 50, 25, 0] : [25, 0];
    let previous = 0;
    for (const position of positions) {
      await button(position > previous ? '向下滚动' : '向上滚动').click();
      await confirm.click();
      await local.waitFor();
      assert.ok((await controls.innerText()).includes('滚动位置 ' + position + '%'), await status.innerText());
      await fixture?.verify(3, position);
      previous = position;
    }
    if (fixture) {
      await button('向下滚动').click();
      await confirm.waitFor();
      await fixture.cover();
      await confirm.click();
      await local.waitFor();
      assert.match(await status.innerText(), /被遮挡/);
      await fixture.verify(3, 0);
      console.log('Covered scrollbar rejected.');
    }
  }
  await page.keyboard.press('Escape');
  await intro.waitFor();
  assert.equal(await controls.count(), 0);
  assert.equal(await page.evaluate(() => window.testCapture.requests.length), 0);
  console.log('Verified AppKit controls, interruption and stop without screen capture.');
}
