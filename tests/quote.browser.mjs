// 可选 Chrome 实测。QUOTETEST_PLAYWRIGHT 指向外部 playwright 的 index.mjs，未提供时不引入依赖。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { gear, systems, baseRooms as rooms, baseScenes as scenes } from '../src/catalog.mjs';
import { calculate } from '../src/quote.mjs';

const path = process.env.QUOTETEST_PLAYWRIGHT;
const screenshots = process.env.QUOTETEST_SCREENSHOTS;
const code = await readFile(new URL('../src/quote.mjs', import.meta.url), 'utf8');
const style = await readFile(new URL('../src/quote.css', import.meta.url), 'utf8');
const demo = {
  id: 'demo',
  revision: 1,
  profile: { name: '林先生', area: 380, city: '北京', budget: 240000, address: '不应导出私密地址' },
  demo: true,
  rooms,
  scenes,
  quote: {},
};
const real = {
  ...demo,
  id: 'real',
  demo: false,
  rooms: {
    living: { name: '一楼客厅', floor: 1, items: { spot: 2 } },
    master: { name: '主卧', floor: 2, items: { spot: 1, hub: 1 } },
  },
};
test(
  'Chrome · 桌面与手机核量、调价、保存快照、跟进、导出与项目重挂载',
  { skip: !path && '未指定外部 Chrome 测试驱动' },
  async () => {
    const { chromium } = await import(path);
    const browser = await chromium.launch({ channel: 'chrome', headless: true });
    if (screenshots) await mkdir(screenshots, { recursive: true });
    try {
      for (const width of [1160, 390, 320]) {
        const page = await browser.newPage({ viewport: { width, height: 900 } });
        page.setDefaultTimeout(4000);
        const errors = [];
        page.on('pageerror', (err) => errors.push(err.message));
        const find = (selector) => page.locator(selector);
        const value = (id) => find(`[data-qfield="${id}"]`);
        const tab = (id) => find(`[data-tab="${id}"]`).click();
        const take = async (id) => {
          const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
          assert.ok(overflow <= 0, id + ' 水平溢出 ' + overflow);
          if (screenshots) {
            await page.evaluate(() => scrollTo(0, 0));
            await page.screenshot({
              path: join(screenshots, width + '-' + id + '.png'),
              fullPage: id !== 'price',
            });
          }
        };
        await page.setContent(
          '<!doctype html><html lang="zh-CN"><style>body{margin:12px;background:#f5f3ed;font-family:system-ui,sans-serif}</style><main></main></html>',
        );
        await page.addStyleTag({ content: style });
        await page.evaluate(
          async ({ code, gear, systems }) => {
            const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
            const { mountQuote } = await import(url);
            URL.revokeObjectURL(url);
            window.openQuote = (p) => {
              window.p = p;
              window.messages = [];
              mountQuote(document.querySelector('main'), p, {
                gear,
                systems,
                alive: () => p === window.p,
                changed(message) {
                  p.revision++;
                  if (message) window.messages.push(message);
                },
                toast(message) {
                  window.messages.push(message);
                },
              });
            };
          },
          { code, gear, systems },
        );
        await page.evaluate((p) => window.openQuote(p), demo);
        await take('scope');
        await find('[data-qaction=public]').click();
        const after = await page.evaluate(() => window.p);
        assert.deepEqual(after.rooms, rooms);
        assert.ok(after.quote.exclude.length > 0);
        assert.equal(
          after.quote.exclude.some(([, k]) => ['hub', 'host'].includes(k)),
          false,
        );
        assert.ok(calculate(after, gear).total < calculate(demo, gear).total);
        await find('[data-qaction=all]').click();
        await find('[data-rid=living]').click();
        await find('[data-qitem]').first().uncheck();
        await tab('price');
        await find('.qq-more').first().click();
        await take('price');
        await tab('fees');
        await value('extras.parts.mode').selectOption('once');
        await value('extras.parts.price').fill('19.99');
        await value('discount').fill('-0.01');
        assert.ok(await find('[data-qaction=save]').isDisabled());
        await value('discount').fill('9.99');
        assert.ok(await find('[data-qaction=save]').isEnabled());
        await take('fees');
        await find('[data-qaction=save]').click();
        await find('form [type=submit]').click();
        await value('visit').fill('2099-10-29T14:30');
        await find('form [type=submit]').click();
        await value('kind').selectOption('intent');
        await value('contract').fill('1000.04');
        await value('payment').fill('200.01');
        await find('form [type=submit]').click();
        assert.match(await find('[data-event-error]').innerText(), /200.00/);
        await value('payment').fill('200');
        await value('note').fill('跟进内容不导出');
        await find('form [type=submit]').click();
        const v1 = await page.evaluate(() => window.p.quote);
        assert.deepEqual(
          v1.events.map((x) => x.kind),
          ['accept', 'visit', 'intent'],
        );
        assert.equal(
          v1.history[0].sheet.totalCents,
          calculate(await page.evaluate(() => window.p), gear).totalCents,
        );
        await take('history');
        await tab('price');
        await value('prices.hub.unitPrice').fill('120');
        await find('[data-qaction=save]').click();
        await find('[data-qversion]').selectOption('1');
        assert.match(await find('.qq-main').innerText(), /历史版本/);
        const download = page.waitForEvent('download');
        await find('.qq-main [data-qaction=csv]').click();
        const csv = await readFile(await (await download).path(), 'utf8');
        assert.ok(csv.includes(v1.history[0].ref));
        assert.doesNotMatch(csv, /不应导出私密地址|跟进内容不导出/);
        const popup = page.waitForEvent('popup');
        await find('.qq-main [data-qaction=print]').click();
        const print = await popup;
        assert.match(await print.locator('body').innerText(), /初稿/);
        const proof = await browser.newPage();
        await proof.setContent(await print.content());
        const pdf = await proof.pdf({
          preferCSSPageSize: true,
          path: screenshots ? join(screenshots, width + '-quote.pdf') : undefined,
        });
        assert.ok(pdf.length > 5000);
        await proof.close();
        await print.close();

        await page.evaluate((p) => window.openQuote(p), real);
        assert.match(await find('.qq-grand').innerText(), /已核价小计/);
        await tab('price');
        await value('prices.hub.unitPrice').fill('0');
        await value('prices.spot.unitPrice').fill('100.05');
        await find('[data-line=spot] .qq-more').click();
        await value('prices.spot.source').fill('报价清单');
        await value('prices.spot.brand').fill('门店自有');
        await tab('fees');
        await value('service.fixed').fill('10.01');
        assert.match(await find('.qq-grand').innerText(), /310.16/);
        await value('service.mode').selectOption('rate');
        await value('service.rate').fill('5');
        assert.match(await find('.qq-grand').innerText(), /已核价小计/);
        await value('service.mode').selectOption('included');
        assert.match(await find('.qq-grand').innerText(), /本次选用合计/);
        await page.evaluate(() => {
          window.open = () => null;
        });
        await find('[data-qaction=print]').click();
        assert.match(await page.evaluate(() => window.messages.at(-1)), /弹窗/);
        assert.deepEqual(errors, []);
        await page.close();
      }
    } finally {
      await browser.close();
    }
  },
);

test(
  '工作台集成 · 本机项目重开后保留历史和跟进，新建与复制项目保持隔离',
  { skip: !path && '未指定外部 Chrome 测试驱动' },
  async (t) => {
    const { chromium } = await import(path);
    const { build } = await import('../scripts/build.mjs');
    const { serve } = await import('../server.mjs');
    const { once } = await import('node:events');
    const server = serve(build(false, true), {});
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(async () => {
      const done = once(server, 'close');
      server.close();
      server.closeAllConnections();
      await done;
    });
    const browser = await chromium.launch({ channel: 'chrome', headless: true });
    try {
      for (const width of [1366, 390]) {
        const page = await browser.newPage({ viewport: { width, height: 900 } });
        const errors = [];
        page.on('pageerror', (err) => errors.push(err.message));
        page.setDefaultTimeout(6000);
        const click = (selector) => page.locator(selector).click();
        const open = () => click('#nav [data-go="5"]');
        const balance = () => page.locator('.qq-grand strong').innerText();
        const saved = () =>
          page.waitForFunction(() => document.querySelector('#saved').textContent.includes('已保存到本机'));
        await page.goto('http://127.0.0.1:' + server.address().port);
        await open();
        const before = await balance();
        assert.match(before, /¥/);
        if (screenshots) {
          await mkdir(screenshots, { recursive: true });
          await page.screenshot({ path: join(screenshots, width + '-studio-quote.png') });
        }
        await click('[data-qaction=public]');
        const after = await balance();
        assert.notEqual(before, after);
        await click('[data-qaction=save]');
        await click('[data-qevent] [type=submit]');
        await saved();
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
        await page.reload();
        await open();
        assert.equal(await balance(), after);
        await click('[data-tab=history]');
        assert.match(await page.locator('.qq-event').innerText(), /认可本版报价/);
        await click('#manage');
        await click('#duplicate');
        await open();
        await click('[data-tab=history]');
        assert.equal(await page.locator('.qq-event').count(), 0);
        assert.equal(await page.locator('[data-qversion]').count(), 0);
        await click('#add');
        await page.locator('#client').fill('未核价家庭');
        await click('#new button');
        await open();
        assert.equal(await balance(), '待核价');
        assert.equal(await page.locator('.qq-grand .qq-gold').count(), 0);
        await saved();
        assert.deepEqual(errors, []);
        await page.close();
      }
    } finally {
      await browser.close();
    }
  },
);
