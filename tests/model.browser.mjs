// 走工作台实际页面与同源网关，在最后一跳提供固定返回，不调用第三方服务。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { once } from 'node:events';
import { build } from '../scripts/build.mjs';
import { serve } from '../server.mjs';
const driver = process.env.MODELTEST_PLAYWRIGHT;
const options = { skip: !driver && '通过 MODELTEST_PLAYWRIGHT 指定外部 playwright 的 index.mjs' };
test('Chrome · 模型复核、否定保留、改写预览、图像采纳与撤回、丢弃过期响应', options, async (t) => {
  const { chromium } = await import(driver);
  const image = (await readFile(new URL('../assets/f1.webp', import.meta.url))).toString('base64');
  const calls = [];
  let unblock;
  const mock = async (endpoint, options) => {
    if (endpoint.pathname === '/image') {
      const { body } = options;
      calls.push({
        kind: 'image',
        prompt: body.get('prompt'),
        refs: body.getAll('image').length + body.getAll('image[]').length,
      });
      return Response.json({ data: [{ b64_json: image }] });
    }
    const { messages } = JSON.parse(options.body);
    const command = messages[0].content.includes('command');
    calls.push({ kind: command ? 'rewrite' : 'analyze', sent: messages[1].content });
    if (messages[1].content.includes('等待结果'))
      await new Promise((resolve) => {
        unblock = resolve;
      });
    const out = command
      ? { command: '餐厅吊灯调到四成' }
      : {
          members: '两人',
          priorities: ['阅读'],
          constraints: [],
          preferences: ['暖光'],
          conflicts: [],
          evidence: ['不要音乐', '没有说过的句子'],
          suggestions: [],
          quiet: false,
        };
    return Response.json({ choices: [{ message: { content: JSON.stringify(out) } }] });
  };
  const server = serve(
    build(false, true),
    {
      QQ_TEXT_URL: 'https://example.invalid/text',
      QQ_TEXT_MODEL: 'local-fixture',
      QQ_IMAGE_URL: 'https://example.invalid/image',
      QQ_IMAGE_MODEL: 'local-fixture',
    },
    mock,
  );
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    if (unblock) unblock();
    server.close();
    server.closeAllConnections();
  });
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  t.after(() => browser.close());
  const pg = await browser.newPage({ viewport: { width: 1400, height: 940 } });
  pg.setDefaultTimeout(6500);
  const errors = [];
  pg.on('pageerror', (e) => errors.push(e.message));
  await pg.goto('http://127.0.0.1:' + server.address().port);
  const el = (id) => pg.locator('#' + id),
    click = (id) => el(id).click(),
    tab = (n) => pg.locator('#nav button').nth(n).click();
  await el('address').fill('PRIVATE-ADDR');
  await tab(1);
  await el('transcript').fill('林女士，住在PRIVATE-ADDR。喜欢看书，不要音乐。');
  await click('model');
  assert.equal(calls.length, 0);
  assert.doesNotMatch(await el('outgoing').inputValue(), /林女士|PRIVATE-ADDR/);
  await click('send');
  await click('acceptAi');
  assert.equal(await el('people').inputValue(), '两人');
  assert.ok(await el('quiet').isChecked());
  assert.deepEqual(await pg.evaluate(() => p.analysis.evidence), ['不要音乐']);
  await tab(3);
  await el('sentence').fill('餐厅暗一点');
  await click('propose');
  await click('send');
  await pg.waitForFunction(() => document.getElementById('sentence').value === '餐厅吊灯调到四成');
  assert.equal(await pg.evaluate(() => p.custom.length), 0);
  await pg.locator('#compose button').first().click();
  assert.equal(await pg.evaluate(() => p.custom[0].steps[0].fx.b), 40);
  await tab(2);
  await click('render0');
  assert.equal(calls.length, 2);
  await click('renderSend');
  await el('adopt').waitFor();
  assert.equal(await pg.evaluate(() => Boolean(p.art?.[0])), false);
  await click('adopt');
  await el('revert0').waitFor();
  assert.ok(await pg.evaluate(() => p.art[0].startsWith('data:image/webp;base64,')));
  await click('revert0');
  assert.equal(await pg.evaluate(() => p.art[0]), null);
  assert.deepEqual(
    calls.map((x) => x.kind),
    ['analyze', 'rewrite', 'image'],
  );
  assert.equal(calls[2].refs, 1);
  assert.doesNotMatch(JSON.stringify(calls), /PRIVATE-ADDR|林女士/);
  await tab(1);
  await el('transcript').fill('等待结果');
  await click('model');
  await click('send');
  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      clearInterval(timer);
      reject(Error('未收到复核请求'));
    }, 2000);
    const timer = setInterval(() => {
      if (unblock) {
        clearInterval(timer);
        clearTimeout(timeout);
        resolve();
      }
    }, 10);
  });
  await click('dismiss');
  await el('transcript').fill('临时修改，想起夜');
  await click('analyze');
  const finished = pg.waitForResponse((r) => r.url().endsWith('/api/analyze'));
  unblock();
  await finished;
  await pg.waitForFunction(() => document.getElementById('toast').textContent.includes('忽略旧模型结果'));
  assert.match(await el('priorities').inputValue(), /起夜/);
  assert.equal(await el('acceptAi').count(), 0);
  assert.deepEqual(errors, []);
});
test('Chrome · 本机存储被禁用时提示失败并可导出私有资料', options, async (t) => {
  const { chromium } = await import(driver);
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ offline: true });
  page.setDefaultTimeout(5500);
  await page.addInitScript(() =>
    Object.defineProperty(window, 'indexedDB', {
      get() {
        throw new DOMException('测试拒绝本机存储', 'SecurityError');
      },
    }),
  );
  await page.goto(new URL('../dist/studio.html', import.meta.url).href);
  await page.locator('#warning').waitFor();
  await page.locator('#name').fill('未保存示范');
  await page.waitForFunction(() => document.getElementById('saved').textContent.includes('失败'));
  await page.locator('#manage').click();
  const [file] = await Promise.all([page.waitForEvent('download'), page.locator('#backup').click()]);
  const snapshot = JSON.parse(await readFile(await file.path(), 'utf8'));
  assert.equal(snapshot.project.profile.name, '未保存示范');
});
