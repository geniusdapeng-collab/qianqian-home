// 可选端到端验收。依赖外部 playwright 与本机 Chrome，主程序本身不需要它们。
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { tmpdir } = require('node:os');
const studio = pathToFileURL(path.resolve('dist/studio.html')).href;
const out = process.env.QQ_SHOTS || fs.mkdtempSync(path.join(tmpdir(), 'qq-browser-'));
fs.mkdirSync(out, { recursive: true });
const errors = [];
async function check(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 955 }, offline: true });
  const page = await ctx.newPage();
  ctx.on('page', watch);
  watch(page);
  function watch(pg) {
    pg.on('pageerror', (e) => errors.push(e.message));
    pg.on('request', (r) => {
      if (/^https?:/.test(r.url())) errors.push('离线页发出了网络请求');
    });
    pg.on('dialog', (d) => d.accept());
    pg.setDefaultTimeout(7000);
  }
  const el = (id) => page.locator('#' + id),
    click = (id) => el(id).click(),
    tab = (n) => page.locator('#nav button').nth(n).click();
  async function shot(name, pg = page) {
    await pg.evaluate(() => window.scrollTo(0, 0));
    await pg.waitForTimeout(300);
    assert.ok(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), name);
    await pg.screenshot({ path: path.join(out, name + '.png') });
  }
  const saved = () =>
    page.waitForFunction(() => document.querySelector('#saved').innerText.includes('已保存'));
  async function open() {
    await tab(4);
    await el('theater').waitFor();
    const f = page.frames()[1];
    await f.locator('#play').waitFor();
    return f;
  }
  async function wish(f, text) {
    await f.locator('#wish').fill(text);
    await f.locator('#prompt button').click();
  }
  async function deliver(voice = true) {
    await click('deliver');
    assert.equal(await el('allowVoice').isChecked(), true);
    if (!voice) await el('allowVoice').uncheck();
    const [d] = await Promise.all([page.waitForEvent('download'), click('savePage')]);
    return fs.readFileSync(await d.path(), 'utf8');
  }
  await page.goto(studio);
  await saved();
  await page.waitForFunction(() => document.querySelector('#floorHero').naturalWidth === 1536);
  assert.deepEqual(await page.locator('.stats strong').allTextContents(), ['17', '8', '39', '304']);
  await shot('workspace');
  await tab(1);
  await shot('interview');
  await tab(2);
  await shot('layout');
  await tab(3);
  await shot('scenes');
  await tab(5);
  await shot('quote');
  let f = await open();
  assert.equal(await f.locator('.tile').count(), 8);
  assert.equal(await f.locator('#voice').isDisabled(), false);
  assert.equal(await f.evaluate(() => narrations.filter((x) => x.src).length), 8);
  const demo = await deliver();
  assert.equal((demo.match(/data:audio\/mpeg;base64,/g) || []).length, 11);
  assert.ok(!demo.includes('/api/narrate'));
  await f.locator('#play').click();
  await f.locator('#skip').click();
  assert.equal(await f.locator('.pin.current').getAttribute('data-room'), 'entry');
  await f.locator('#play').click();
  const paused = await f.evaluate(() => S.time);
  await page.waitForTimeout(200);
  assert.equal(await f.evaluate(() => S.time), paused);
  await f.locator('#replay').click();
  await f.locator('.stop').nth(1).click();
  await f.locator('#pin-living').click();
  assert.equal(await f.locator('#room').inputValue(), 'living');
  await f.locator('#close').click();
  await f.locator('[data-floor="2"]').click();
  assert.equal(await f.locator('#floor2').isVisible(), true);
  for (const text of ['今天家里来客人了，欢迎一下', '今天我老婆过生日，客厅和餐厅暖一点']) {
    const before = Date.now();
    await wish(f, text);
    await f.waitForFunction(
      () => S.playing && S.step === -1 && narrator.currentTime > 0.05 && !narrator.muted,
    );
    assert.ok(Date.now() - before < 2000);
    await f.locator('#skip').click();
    await f.waitForFunction(() => S.step === 0);
    const list = await f.evaluate(() => current().steps.map((x) => x.room));
    assert.deepEqual(list, text.includes('生日') ? ['living', 'dining'] : ['entry', 'living']);
    assert.equal(await f.evaluate(() => current().steps.some((x) => x.actions.lock)), false);
  }
  await page.waitForTimeout(1200);
  await shot('birthday');
  await f.locator('.examples button:last-child').click();
  await page.waitForFunction(() => p.custom.length === 1);
  await wish(f, '先把餐厅吊灯调到四成，再把客厅空调设成二十五度，别放音乐');
  assert.deepEqual(
    await f.evaluate(() => [current().steps[0].fx.b, current().steps[1].fx.t, current().silent]),
    [40, 25, true],
  );
  await wish(f, '车库开灯');
  assert.match(await f.locator('#feedback').innerText(), /车库/);
  await click('return');
  await tab(3);
  await page.locator('[data-scene-select="0"]').click();
  await el('b0').fill('38');
  await page.locator('[data-edit="0"] button').click();
  assert.equal(await page.evaluate(() => p.scenes[0].steps[0].fx.b), 38);
  await click('undo');
  assert.equal(await page.evaluate(() => p.scenes[0].steps[0].fx.b), 65);
  await el('roomPick').selectOption('living');
  await page.locator('[name=speaker]').fill('0');
  await page.locator('#quantities button').click();
  assert.equal(
    await page.evaluate(() =>
      p.scenes.some((s) => s.steps.some((x) => x.room === 'living' && 'speaker' in x.actions)),
    ),
    false,
  );
  await click('undo');
  await tab(0);
  await el('address').fill('NEVER-SHARE-PROJECT-1');
  await saved();
  await page.reload();
  await saved();
  assert.equal(await page.evaluate(() => p.custom.length), 1);
  await click('add');
  await el('client').fill('PRIVATE-FAMILY-2');
  await page.locator('#new button').click();
  await el('address').fill('HIDDEN-BLOCK-123');
  await el('city').fill('EXAMPLE-CITY-X');
  await el('focus').fill('晚归，别放音乐');
  await tab(1);
  assert.ok(await el('quiet').isChecked());
  await el('preferences').fill('手动选择暖光');
  await tab(0);
  await el('focus').fill('阅读');
  await tab(1);
  assert.equal(await el('quiet').isChecked(), false);
  assert.doesNotMatch(await el('priorities').inputValue(), /晚归/);
  assert.doesNotMatch(await el('constraints').inputValue(), /音乐/);
  assert.match(await el('preferences').inputValue(), /手动选择暖光/);
  await el('quiet').check();
  await tab(0);
  await el('focus').fill('晚归，别放音乐');
  await el('focus').blur();
  await el('focus').fill('回家');
  await tab(1);
  assert.ok(await el('quiet').isChecked());
  assert.doesNotMatch(await el('priorities').inputValue(), /晚归/);
  assert.match(await el('priorities').inputValue(), /回家/);
  await tab(1);
  await el('transcript').fill(
    'INTERNAL-TRANSCRIPT。夫妻经常晚归，不要放音乐，不要动儿童房。先把餐厅吊灯调到四成，再把客厅空调设成二十五度。',
  );
  await click('analyze');
  assert.ok(await el('quiet').isChecked());
  await el('preferences').fill('喜欢暖光\nPRIVATE-EVIDENCE');
  await tab(2);
  await page.locator('[data-style="现代极简"]').click();
  const reference = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 480;
    canvas.height = 360;
    const g = canvas.getContext('2d');
    g.fillStyle = '#cbc5b0';
    g.fillRect(0, 0, 480, 360);
    g.fillStyle = '#aa965d';
    g.font = '36px sans-serif';
    g.fillText('PRIVATE-REF-85376', 12, 132);
    return canvas.toDataURL().split(',')[1];
  });
  await page
    .locator('[data-media=photo]')
    .setInputFiles({ name: 'private.png', mimeType: 'image/png', buffer: Buffer.from(reference, 'base64') });
  await page.waitForFunction(() => !!p.space.reference);
  const secretRef = await page.evaluate(() => p.space.reference.slice(-500, -130));
  await tab(3);
  assert.equal(
    await page.evaluate(() =>
      p.scenes.every((s) => s.steps.every((x) => !x.actions.speaker && x.room !== 'child')),
    ),
    true,
  );
  await tab(5);
  assert.match(await page.locator('.qq-grand').innerText(), /待核价/);
  await page.locator('[data-tab=price]').click();
  await page.locator('[data-line=spot] .qq-more').click();
  await page.locator('[data-qfield="prices.spot.source"]').fill('PRIVATE-PRICE-CARD');
  f = await open();
  assert.equal(await f.locator('#floors').isVisible(), false);
  await wish(f, '今天我老婆过生日');
  assert.equal(await f.evaluate(() => current().silent), true);
  await page.waitForTimeout(2100);
  await shot('custom');
  const html = await deliver(false);
  for (const marker of [
    'PRIVATE-',
    'EXAMPLE-CITY',
    'HIDDEN-BLOCK',
    'INTERNAL-',
    'NEVER-SHARE',
    secretRef,
    reference,
    'data:audio',
    'blob:',
    '/api/',
    '@@tracks@@',
  ])
    assert.ok(!html.includes(marker), marker.slice(0, 13));
  const local = path.join(out, 'customer.html');
  fs.writeFileSync(local, html);
  const customer = await ctx.newPage();
  await customer.goto(pathToFileURL(local).href);
  await customer.locator('#play').waitFor();
  assert.equal(await customer.locator('.examples button:last-child').isVisible(), false);
  for (const width of [320, 390, 768, 1024, 1280, 1920]) {
    await customer.setViewportSize({ width, height: width < 800 ? 850 : 860 });
    await wish(customer, '今天家里来客人了，欢迎一下');
    assert.equal(await customer.evaluate(() => current().silent), true);
    assert.ok(
      await customer.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      '客户端宽度 ' + width,
    );
  }
  await customer.close();
  await click('return');
  await tab(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await shot('phone-home');
  await tab(5);
  await shot('phone-quote');
  f = await open();
  await wish(f, '先把餐厅吊灯调到四成，再把客厅空调设成二十五度，别放音乐');
  await page.waitForTimeout(1900);
  await shot('phone');
  await click('return');
  await tab(0);
  await saved();
  await click('manage');
  await click('duplicate');
  await saved();
  assert.equal(await page.evaluate(() => projects.length), 3);
  await click('manage');
  await click('erase');
  await page.waitForFunction(() => projects.length === 2);
  const second = await ctx.newPage();
  await second.goto(studio);
  await second.locator('#name').waitFor();
  await el('name').fill('窗口一');
  await saved();
  await second.locator('#name').fill('窗口二');
  await second.locator('#warning').waitFor();
  assert.match(await second.locator('#warning').innerText(), /其他窗口/);
  await second.close();
  await ctx.close();
  assert.deepEqual(errors, []);
  console.log('PASS · 双项目及副本、版本冲突、实时意图、局部修改、删设备、限制、6 档离线客户页、文件脱敏');
}
(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    await check(browser);
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error, errors);
  process.exitCode = 1;
});
