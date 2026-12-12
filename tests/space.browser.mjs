// 可选实测驱动放在工作目录之外，不打包到客户页面。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { baseRooms, gear } from '../src/catalog.mjs';
const driver = process.env.SPACETEST_PLAYWRIGHT;
const shots = process.env.SPACETEST_SCREENSHOTS;
const file = (path) => readFile(new URL('../' + path, import.meta.url));
const moduleCode = (await file('src/space.mjs')).toString();
const moduleCss = (await file('src/space.css')).toString();

test(
  'Chrome · 分层离线软装、上传、异步作废、移动/缩放/重框、视频截帧、原图隔离',
  {
    skip: !driver && '通过 SPACETEST_PLAYWRIGHT 指定外部 playwright 的 index.mjs',
    timeout: 120000,
  },
  async () => {
    const { chromium } = await import(driver);
    const browser = await chromium.launch({ channel: 'chrome', headless: true });
    const assets = [
      null,
      ...(await Promise.all(
        [1, 2].map(
          async (n) => 'data:image/webp;base64,' + (await file('assets/f' + n + '.webp')).toString('base64'),
        ),
      )),
    ];
    if (shots) await mkdir(shots, { recursive: true });
    try {
      for (const width of [1180, 390, 320]) {
        const page = await browser.newPage({ viewport: { width, height: 880 } });
        page.setDefaultTimeout(5000);
        const errors = [];
        page.on('pageerror', (error) => errors.push(error.message));
        page.on('dialog', (dialog) => dialog.accept());
        const elem = (s) => page.locator(s);
        const click = (name) => elem('[data-act="' + name + '"]').click();
        const input = (name, data) => elem('[data-media="' + name + '"]').setInputFiles(data);
        const inspect = async (name) => {
          await page.waitForFunction(() => !document.querySelector('.qq-space[aria-busy=true]'));
          await page.waitForFunction(() => document.querySelector('.qs-loading').hidden);
          assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
          const clash = await page.evaluate(() => {
            const pins = [...document.querySelectorAll('.qs-pin:not([hidden])')].map((b) =>
              b.getBoundingClientRect(),
            );
            return pins.some((a, i) =>
              pins
                .slice(i + 1)
                .some((b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom),
            );
          });
          assert.equal(clash, false, '标签相互遮挡 ' + name);
          if (shots) {
            await page.evaluate(() => window.scrollTo(0, 0));
            await page.screenshot({ path: join(shots, width + '-' + name + '.png'), fullPage: true });
          }
        };
        const drag = async (a, b, c, d) => {
          const box = await elem('.qs-stage').boundingBox();
          await page.mouse.move(box.x + box.width * a, box.y + box.height * b);
          await page.mouse.down();
          await page.mouse.move(box.x + box.width * c, box.y + box.height * d, { steps: 5 });
          await page.mouse.up();
        };
        await page.setContent(
          '<!doctype html><html lang="zh-CN"><style>body{margin:12px;background:#f5f3ed;font-family:system-ui,sans-serif}</style><main></main></html>',
        );
        await page.addStyleTag({ content: moduleCss });
        await page.evaluate(
          async ({ moduleCode, baseRooms, gear, assets }) => {
            const uri = URL.createObjectURL(new Blob([moduleCode], { type: 'text/javascript' }));
            globalThis.space = await import(uri);
            URL.revokeObjectURL(uri);
            globalThis.qqFloors = assets;
            globalThis.launch = (demo = false, floors = 2) => {
              globalThis.p = {
                id: 'sample',
                revision: 0,
                profile: { area: 200, floors },
                rooms: demo ? structuredClone(baseRooms) : space.createRooms(baseRooms, floors, 200),
                demo,
                style: '原木自然',
                space: {},
              };
              globalThis.messages = [];
              const source = p;
              space.mountSpace(document.querySelector('main'), p, {
                baseRooms,
                gear,
                alive: () => p === source,
                changed: (m) => {
                  p.revision++;
                  if (m) messages.push(m);
                },
                toast: (m) => messages.push(m),
              });
            };
            globalThis.photo = (blank = false, grid = false) => {
              const c = document.createElement('canvas');
              c.width = 900;
              c.height = 600;
              const ctx = c.getContext('2d');
              ctx.fillStyle = 'white';
              ctx.fillRect(0, 0, 900, 600);
              if (grid) {
                ctx.lineWidth = 1;
                for (let i = 0; i < 20; i++) {
                  ctx.strokeRect(20 + (i % 5) * 170, 20 + Math.floor(i / 5) * 140, 170, 140);
                }
                ctx.fillRect(66, 155, 22, 12);
              } else if (!blank) {
                ctx.lineWidth = 8;
                ctx.strokeRect(30, 30, 530, 300);
                ctx.strokeRect(560, 30, 310, 300);
                ctx.strokeRect(30, 330, 840, 240);
                ctx.fillText('隐私样本', 60, 80);
              }
              return c.toDataURL().split(',')[1];
            };
            launch();
          },
          { moduleCode, baseRooms, gear, assets },
        );
        await inspect('layout');
        const images = await page.evaluate(() => space.renderSpace(p));
        assert.equal(images.length, 2);
        assert.ok(images.every((src) => src.startsWith('data:image/webp;base64,') && src.length > 150000));
        if (shots && width === 1180) {
          for (const [i, src] of images.entries())
            await writeFile(
              join(shots, 'layer' + (i + 1) + '.webp'),
              Buffer.from(src.split(',')[1], 'base64'),
            );
        }
        await elem('[data-floor="2"]').click();
        await inspect('upper');
        await elem('[data-floor="1"]').click();
        await elem('[data-style="现代极简"]').click();
        await inspect('cool');
        assert.notEqual(await page.evaluate(async () => (await space.renderSpace(p))[0]), images[0]);
        const picture = Buffer.from(await page.evaluate(() => photo()), 'base64');
        const plan = { name: '我的图纸.png', mimeType: 'image/png', buffer: picture };
        const before = await page.evaluate(() => p.revision);
        await input('plan', { ...plan, buffer: Buffer.from('wrong') });
        await page.waitForFunction(() => messages.some((s) => s.includes('格式不符')));
        assert.equal(await page.evaluate(() => p.revision), before);
        await input('plan', plan);
        await elem('.qs-stage.qs-edit').waitFor();
        await inspect('upload');
        assert.equal(
          await page.evaluate(() => Object.values(p.rooms).filter((r) => r.floor === 1).length),
          3,
        );
        assert.ok(await page.evaluate(() => space.spacesReady(p)));
        await click('photo');
        assert.equal(await elem('.qs-overlay button').count(), 0);
        await click('edit');
        await click('verify');
        await elem('[data-field="name"]').fill('书房 <R&L>');
        await elem('[data-field="name"]').blur();
        assert.equal(await elem('.qs-list button[aria-pressed=true]').innerText(), '书房 <R&L>');
        await elem('[data-field="type"]').selectOption('cinema');
        assert.equal(await elem('[data-field="name"]').inputValue(), '书房 <R&L>');
        assert.ok(
          await page.evaluate(() =>
            Object.values(p.rooms).some((r) => r.type === 'cinema' && r.mediaBox && r.floor === 1),
          ),
        );
        await click('split');
        assert.equal(await elem('.qs-box').count(), 4);
        await click('remove');
        assert.equal(await elem('.qs-box').count(), 3);
        await click('undo');
        assert.equal(await elem('.qs-box').count(), 4);
        await click('clear');
        assert.equal(await page.evaluate(() => space.spacesReady(p)), false);
        await page.evaluate(() => window.scrollTo(0, 0));
        await drag(0.13, 0.18, 0.5, 0.48);
        await elem('.qs-box').waitFor();
        const orig = await page.evaluate(() => p.rooms.living.anchor);
        await drag(0.26, 0.32, 0.37, 0.46);
        const moved = await page.evaluate(() => p.rooms.living.anchor);
        assert.ok(moved[0] > orig[0] && moved[1] > orig[1]);
        const grip = await elem('[data-grip="se"]').boundingBox();
        await page.mouse.move(grip.x + 6, grip.y + 6);
        await page.mouse.down();
        await page.mouse.move(grip.x + 30, grip.y + 20);
        await page.mouse.up();
        assert.ok(await page.evaluate(() => p.rooms.living.box[2] > 0.39));
        await click('reframe');
        await page.evaluate(() => window.scrollTo(0, 0));
        await drag(0.11, 0.15, 0.61, 0.81);
        assert.ok(await page.evaluate(() => Math.abs(p.rooms.living.box[0] - 0.11) < 0.01));
        await click('add');
        await page.evaluate(() => window.scrollTo(0, 0));
        await drag(0.2, 0.22, 0.4, 0.44);
        assert.match(await elem('.qs-error').innerText(), /重叠/);
        await drag(0.64, 0.15, 0.88, 0.81);
        assert.equal(await elem('.qs-box').count(), 2);
        await click('model');
        await inspect('custom');
        const ref = {
          name: '氛围.webp',
          mimeType: 'image/webp',
          buffer: Buffer.from(assets[2].split(',')[1], 'base64'),
        };
        await input('photo', ref);
        await elem('.qs-reference').waitFor();
        assert.equal(await page.evaluate(() => p.space.colors.length), 3);
        await elem('[data-field="strength"]').focus();
        await page.keyboard.press('Home');
        const plain = await page.evaluate(async () => (await space.renderSpace(p))[0]);
        await elem('[data-field="strength"]').focus();
        await page.keyboard.press('End');
        const painted = await page.evaluate(async () => (await space.renderSpace(p))[0]);
        assert.notEqual(plain, painted);
        const isolated = await page.evaluate(() => {
          const refs = space.getReferences(p);
          const copy = structuredClone(p);
          copy.space.plans = { 1: '地址' };
          copy.space.reference = '私密原图';
          Object.values(copy.rooms).forEach((r) => (r.name = '住户姓名'));
          return (
            refs.length === 2 &&
            refs.every((s) => s.startsWith('data:image/jpeg;')) &&
            JSON.stringify(refs) === JSON.stringify(space.getReferences(copy))
          );
        });
        assert.ok(isolated);
        await inspect('reference');
        await click('clear-photo');
        assert.ok(await page.evaluate(() => !p.space.reference && !p.space.colors));
        if (width === 1180) {
          const video = await page.evaluate(async () => {
            const c = document.createElement('canvas');
            c.width = 240;
            c.height = 160;
            const ctx = c.getContext('2d'),
              stream = c.captureStream(20);
            const recorder = new MediaRecorder(stream, { mimeType: 'video/webm' });
            const blobs = [];
            recorder.ondataavailable = (e) => blobs.push(e.data);
            const done = new Promise((resolve) => (recorder.onstop = resolve));
            recorder.start();
            for (const color of ['#d67c86', '#dee3dd', '#6eb9a4', '#f6b827']) {
              ctx.fillStyle = color;
              ctx.fillRect(0, 0, c.width, c.height);
              await new Promise((resolve) => setTimeout(resolve, 120));
            }
            recorder.stop();
            await done;
            stream.getTracks().forEach((track) => track.stop());
            return [...new Uint8Array(await new Blob(blobs).arrayBuffer())];
          });
          await input('video', { name: '生活.webm', mimeType: 'video/webm', buffer: Buffer.from(video) });
          await elem('dialog[open]').waitFor();
          await elem('[data-act="grab"]:enabled').waitFor();
          if (shots) await page.screenshot({ path: join(shots, 'video.png') });
          await click('grab');
          await page.waitForFunction(() => p.space.referenceKind === '视频截帧');
          assert.ok(await page.evaluate(() => p.space.reference.startsWith('data:image/jpeg;')));
          await click('clear-photo');
          await input('video', { name: '过期.webm', mimeType: 'video/webm', buffer: Buffer.from(video) });
          await elem('[data-act="grab"]:enabled').waitFor();
          await page.evaluate(() => p.revision++);
          await click('grab');
          await page.waitForFunction(() => messages.some((s) => s.includes('丢弃旧')));
          assert.ok(await page.evaluate(() => !p.space.reference));
          await input('video', { name: '非法.webm', mimeType: 'video/webm', buffer: Buffer.from('broken') });
          await page.waitForFunction(() => messages.some((s) => s.includes('无法解码')));
        }
        await page.evaluate(() => launch(true));
        await inspect('demo');
        await click('custom');
        assert.ok(await page.evaluate(() => !p.demo && space.spacesReady(p)));
        await click('undo');
        assert.ok(await page.evaluate(() => p.demo && space.spacesReady(p)));
        await page.evaluate(() => launch(false, 1));
        assert.equal((await page.evaluate(() => space.renderSpace(p))).length, 1);
        const grid = Buffer.from(await page.evaluate(() => photo(false, true)), 'base64');
        await input('plan', { ...plan, buffer: grid });
        await page.waitForFunction(() => p.space.plans?.[1]);
        assert.equal(await elem('.qs-box').count(), 20);
        assert.equal(await elem('[data-act=add]').isDisabled(), true);
        assert.equal(
          await page.evaluate(
            () => Object.values(p.rooms).filter((r) => r.unassigned && !Object.keys(r.items).length).length,
          ),
          12,
        );
        await click('verify');
        assert.match(await elem('.qs-error').innerText(), /待核空间/);
        await elem('.qs-list button').nth(8).click();
        await elem('[data-field="type"]').selectOption('guest');
        assert.equal(
          await page.evaluate(() => Object.values(p.rooms).filter((r) => r.unassigned).length),
          11,
        );
        await click('model');
        await inspect('max');
        await page.evaluate(() => launch(false, 1));
        await input('plan', {
          ...plan,
          buffer: Buffer.from(await page.evaluate(() => photo(true)), 'base64'),
        });
        await page.waitForFunction(() => p.space.plans?.[1]);
        assert.ok(await page.evaluate(() => !space.spacesReady(p)));
        assert.deepEqual(errors, []);
        await page.close();
      }
    } finally {
      await browser.close();
    }
  },
);
