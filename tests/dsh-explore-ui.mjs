import assert from 'node:assert/strict';

export async function exerciseExplorer(page, button, live) {
  await button('网页寻答').click();
  const lab = page.getByRole('region', { name: 'SkydiveKit 网页寻答' });
  const consent = lab.getByRole('checkbox', { name: /同意自动浏览/ });
  const question = lab.getByRole('textbox', { name: '想查什么？' });
  const auto = button('DeepSeek 自动寻答');
  const manual = button('本地浏览');
  await auto.waitFor();
  assert.ok(await auto.isDisabled());
  await consent.check();
  await question.fill('周日的星空摄影课在哪里集合？只回答地点名称');
  assert.ok(!await consent.isChecked() && await auto.isDisabled());
  async function preview(name) {
    if (!process.argv.includes('--preview')) return;
    await lab.getByRole('img', { name: '寻答当前页面' }).evaluate(el => el.decode());
    await lab.screenshot({ path: '.local/dsh-explore-' + name + '.png' });
  }
  async function search(name, answer, evidence, source) {
    await consent.check();
    const start = Date.now();
    await auto.click();
    await button('停止寻答').waitFor();
    const again = button('再问一个问题');
    await again.or(auto).waitFor({ timeout: 190000 });
    const result = await lab.innerText();
    const counts = /已执行 (\d+) \/ 6 步 · 模型调用 (\d+) 次/.exec(result);
    console.log(name, Date.now() - start, 'ms', result.slice(0, 240));
    assert.ok(counts && +counts[1] <= 6 && +counts[2] === +counts[1] + 1);
    assert.ok(result.split('\n').includes('回答 · ' + answer));
    if (source) {
      assert.ok(result.includes('来源 ' + source));
      assert.match(result, /页面原文「[^」]*\/usr\/local\/bin[^」]*Unix shell[^」]*」/);
    } else assert.ok(result.includes('页面原文「' + evidence + '」'));
    await preview(name);
    await again.click();
    assert.ok(!await consent.isChecked() && await auto.isDisabled());
  }
  if (process.argv.includes('--public')) {
    await button('公开网页').click();
    const url = lab.getByRole('textbox', { name: '起始网址' });
    const open = button('联网手动浏览');
    const start = 'https://docs.python.org/zh-cn/3/tutorial/';
    const source = start + 'interpreter.html';
    assert.ok(await open.isDisabled() && await consent.isDisabled());
    await url.fill('https://docs.python.org/zh-cn/');
    await open.click();
    await lab.getByText(/请填写允许目录内/).waitFor();
    await question.fill('在教程第 2 章“使用 Python 的解释器”中，应该把哪个目录加入 Unix shell 搜索路径？只回答目录路径。');
    await consent.check();
    await url.fill(start);
    assert.ok(!await consent.isChecked() && await auto.isDisabled());
    if (live) {
      await search('public', '/usr/local/bin', null, source);
    } else {
      await open.click();
      await lab.getByText('来源 ' + start, { exact: true }).waitFor({ timeout: 20000 });
      const chapter = lab.getByRole('button', { name: /2\. 使用 Python 的解释器/ });
      for (let i = 0; i < 4 && !await chapter.count(); i++) {
        await button('向下滚动').click();
        await lab.getByText('已执行 ' + (i + 1) + ' / 6 步 · 模型调用 0 次').waitFor();
      }
      await chapter.click();
      await lab.getByText('来源 ' + source, { exact: true }).waitFor({ timeout: 15000 });
      await preview('public-manual');
      await button('返回上一页').click();
      await lab.getByText('来源 ' + start, { exact: true }).waitFor();
      await page.keyboard.press('Escape');
      await open.waitFor();
    }
    assert.equal(await page.evaluate(() => window.testCapture.requests.length), 0);
    console.log('Public reader passed', live ? 'DeepSeek and source verification' : 'manual navigation and return');
    return;
  }
  if (live) {
    await search('guide', '北岸天文台', '星空摄影课在北岸天文台集合。');
  } else {
    await manual.click();
    await button('失物招领').click();
    await button('返回上一页').click();
    await button('活动与课程').waitFor();
    assert.equal(await button('失物招领').count(), 0);
    await button('活动与课程').click();
    await button('周日 · 星空摄影课').click();
    await lab.getByText('已执行 4 / 6 步 · 模型调用 0 次').waitFor();
    assert.equal(await button('周日 · 星空摄影课').count(), 0);
    await preview('guide-local');
    await page.keyboard.press('Escape');
    await lab.getByText('已停止。', { exact: true }).waitFor();
  }
  await button('自备站点').click();
  assert.ok(await consent.isDisabled());
  await question.fill('周日南线的末班船几点离港？仅回答 HH:MM');
  if (live) {
    await search('provided', '18:45', '周日南线末班船于 18:45 离港。');
  } else {
    await manual.click();
    await button('周末班次').click();
    await button('向下滚动').click();
    await button('向上滚动').waitFor();
    await lab.getByText('已执行 2 / 6 步 · 模型调用 0 次').waitFor();
    await preview('provided-local');
    await button('停止寻答').click();
    await manual.waitFor();
  }
  assert.equal(await page.evaluate(() => window.testCapture.requests.length), 0);
  console.log('Explorer passed', live ? 'live evidence' : 'offline back, expand, scroll, consent and stop');
}
