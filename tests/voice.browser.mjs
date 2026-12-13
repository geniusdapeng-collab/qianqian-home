// 用真实工作台、Chrome 音频解码器和本机 HTTP 路由。合成测试仅替换服务端生成器，不外发讲稿。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from '../scripts/build.mjs';
import { builtinVoices } from '../scripts/builtin-voice.mjs';
import { NarrationError, narrationPlan } from '../scripts/narrate.mjs';
import { serve } from '../server.mjs';

const driver = process.env.VOICETEST_PLAYWRIGHT || process.env.MODELTEST_PLAYWRIGHT;
const options = { skip: !driver && '通过 VOICETEST_PLAYWRIGHT 指定外部 playwright 的 index.mjs' };

async function studio(t, makeTrack) {
  const { chromium } = await import(driver);
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage({ offline: !makeTrack, viewport: { width: 1440, height: 940 } });
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('request', (r) => {
    if (/^https?:/.test(r.url()) && (!makeTrack || !r.url().startsWith('http://127.0.0.1:')))
      errors.push('意外联网');
  });
  if (makeTrack) {
    const server = serve(build(false, true), {}, undefined, makeTrack);
    t.after(() => {
      server.close();
      server.closeAllConnections();
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    await page.goto('http://127.0.0.1:' + server.address().port);
  } else {
    const dir = await mkdtemp(join(tmpdir(), 'qq-voice-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const file = join(dir, 'studio.html');
    await writeFile(file, build());
    await page.goto(pathToFileURL(file).href);
  }
  const el = (id) => page.locator('#' + id);
  const click = (id) => el(id).click();
  const tab = (i) => page.locator('#nav button').nth(i).click();
  const line = (i) => page.locator('[data-line="' + i + '"]');
  const stamp = (i) => page.locator('[data-time="' + i + '"]');
  const message = (text) => el('voiceMessage').filter({ hasText: text }).waitFor();
  const confirm = (ok = true) => page.once('dialog', (d) => ok ? d.accept() : d.dismiss());
  async function download(id) {
    const [d] = await Promise.all([page.waitForEvent('download'), click(id)]);
    return readFile(await d.path(), 'utf8');
  }
  async function shot(name) {
    const root = el('narration');
    assert.ok(await root.evaluate((panel) =>
      document.documentElement.scrollWidth <= innerWidth + 1 && panel.scrollWidth <= panel.clientWidth + 1));
    if (process.env.QQ_SHOTS)
      await root.screenshot({ path: join(process.env.QQ_SHOTS, 'voice-' + name + '.png') });
  }
  await el('address').fill('PRIVATE-ADDR');
  await tab(3);
  await click('editVoice');
  return { page, el, click, tab, line, stamp, message, confirm, download, shot, errors };
}

test('Chrome 离线 · 试听、分段改稿、录音校时、采用、导出授权、过期隔离和复原', options, async (t) => {
  const { page, el, click, tab, line, stamp, message, confirm, download, shot, errors } = await studio(t);
  assert.equal(await el('voiceGenerate').count(), 0);
  assert.equal(await el('voiceState').textContent(), '内置原声');
  assert.equal(await el('voiceName').inputValue(), 'zh-CN-XiaoxiaoNeural');
  assert.equal(await page.locator('[data-line]').count(), 6);
  await page.locator('[data-jump="2"]').click();
  await page.waitForFunction(() => !voicePreview.paused && voicePreview.currentTime > 14.87);
  await page.locator('[data-jump="2"]').click();
  assert.ok(await el('voicePreview').evaluate((a) => a.paused));
  for (const width of [320, 390, 768, 1001, 1101, 1440]) {
    await page.setViewportSize({ width, height: 940 });
    await shot(width);
  }
  await line(0).fill(' ');
  assert.ok(await el('voiceScript').isDisabled());
  await line(0).fill('多行\n不提交');
  assert.ok(await el('voiceScript').isDisabled());
  for (let i = 0; i < 4; i++) await line(i).fill('测'.repeat(180));
  assert.match(await el('voiceValidation').innerText(), /600/);
  confirm();
  await click('voiceDiscard');
  const intro = '定制试音 <欢迎> & “回家”';
  await line(0).fill(intro);
  await el('voiceName').selectOption('other');
  await el('voiceId').fill('invalid');
  assert.ok(await el('voiceScript').isDisabled());
  await el('voiceId').fill('zh-CN-YunxiNeural');
  await el('voiceMood').selectOption('晚归');
  await el('voiceRate').press('End');
  await el('voicePitch').press('Home');
  const script = JSON.parse(await download('voiceScript'));
  assert.deepEqual(Object.keys(script).sort(), ['lines', 'pitch', 'preset', 'rate', 'voice']);
  assert.equal(script.lines[0], intro);
  assert.equal(script.rate, 8);
  assert.equal(script.pitch, -8);
  assert.equal(script.voice, 'zh-CN-YunxiNeural');
  assert.equal(script.preset, '晚归');
  await page.locator('[data-scene-select="1"]').click();
  assert.notEqual(await line(0).inputValue(), intro);
  await page.locator('[data-scene-select="0"]').click();
  assert.equal(await line(0).inputValue(), intro);
  const mp3 = await readFile(new URL('../assets/narration/home.mp3', import.meta.url));
  const upload = (buffer, json = false) => el('voiceFile').setInputFiles({
    name: json ? '音轨.json' : '录音.mp3',
    mimeType: json ? 'application/json' : 'audio/mpeg',
    buffer,
  });
  await upload(Buffer.alloc(0));
  await message('非空');
  await upload(Buffer.alloc(2 * 1024 * 1024 + 1));
  await message('2 MB');
  await upload(Buffer.from('ID3-invalid-data'));
  await message('无法解码');
  await upload(Buffer.from('{'), true);
  await message('格式');
  await upload(mp3);
  await message('试听已就绪');
  assert.equal(await page.evaluate(() => !!p.voiceOverrides), false);
  assert.ok(await stamp(0).isDisabled());
  await stamp(1).fill('180');
  assert.ok(await el('voiceAdopt').isDisabled());
  await stamp(1).fill('0');
  assert.ok(await el('voiceAdopt').isDisabled());
  for (const [i, time] of builtinVoices()[0].times.entries()) if (i) await stamp(i).fill(String(time));
  const track = JSON.parse(await download('voiceSave'));
  assert.deepEqual(track.lines, script.lines);
  assert.ok(Math.abs(track.duration - 43) < 0.15);
  assert.equal(Buffer.compare(Buffer.from(track.src.split(',')[1], 'base64'), mp3), 0);
  for (const [changes, reason] of [
    [{ times: [0, 1, 1, 3, 4, 5] }, '晚于'],
    [{ duration: 179 }, '时长'],
    [{ src: 'https://example.invalid/unused.mp3' }, '完整 MP3'],
    [{ lines: track.lines.slice(1) }, '6 段'],
  ]) {
    await upload(Buffer.from(JSON.stringify({ ...track, ...changes })), true);
    await message(reason);
    assert.equal(await page.evaluate(() => !!p.voiceOverrides), false);
  }
  await upload(Buffer.from(JSON.stringify(track)), true);
  await message('试听已就绪');
  await shot('import');
  await click('voiceAdopt');
  assert.equal(await el('voiceState').textContent(), '已用定制配音');
  await page.waitForFunction(() => saved.textContent.includes('已保存'));
  await page.reload();
  await tab(3);
  assert.equal(await line(0).inputValue(), intro);
  await tab(4);
  await click('deliver');
  assert.ok(!await el('allowCustom').isChecked());
  assert.doesNotMatch(await download('savePage'), /定制试音|PRIVATE-ADDR/);
  await click('deliver');
  await el('allowCustom').check();
  const html = await download('savePage');
  assert.match(html, /定制试音/);
  assert.doesNotMatch(html, /PRIVATE-ADDR|voiceSettings|voiceOverrides/);
  await click('return');
  await el('b0').fill('31');
  await page.locator('[data-edit="0"] button').click();
  await el('voiceStale').waitFor();
  assert.equal(await el('voiceState').textContent(), '同步字幕');
  assert.notEqual(await line(0).inputValue(), intro);
  await click('undo');
  assert.equal(await line(0).inputValue(), intro);
  confirm();
  await click('voiceReset');
  assert.equal(await el('voiceState').textContent(), '内置原声');
  await el('sentence').fill('阅读');
  await page.locator('#compose button').first().click();
  assert.equal(await page.locator('[data-line]').count(), 3);
  assert.equal(await el('voiceState').textContent(), '同步字幕');
  assert.equal(await el('voiceMood').inputValue(), '睡眠');
  assert.equal(await el('voiceSave').isDisabled(), true);
  await upload(mp3);
  await message('试听已就绪');
  assert.equal(await el('voiceAdopt').isEnabled(), true);
  await shot('custom');
  assert.deepEqual(errors, []);
});

test('Chrome 本机服务 · 确认后发送、逐场试听、改参失效、拒绝错稿、取消与切项目隔离', options, async (t) => {
  const calls = [];
  const original = builtinVoices()[0];
  const { page, el, click, tab, line, message, confirm, shot, errors } = await studio(t, async (data, { signal }) => {
    narrationPlan(data);
    calls.push(data);
    if (data.lines[0] === '延迟') {
      if (!signal.aborted) await once(signal, 'abort');
      throw new NarrationError(499, '已取消');
    }
    if (data.lines[0] === '模拟异常') throw new NarrationError(503, '测试服务暂不可用');
    return { ...original, lines: data.lines[0] === '返回错稿' ? original.lines : data.lines };
  });
  await el('voiceName').selectOption('zh-CN-YunxiNeural');
  await el('voiceMood').selectOption('观影');
  await line(0).fill('本机测试');
  confirm(false);
  await click('voiceGenerate');
  assert.equal(calls.length, 0);
  confirm();
  await click('voiceGenerate');
  await message('试听已就绪');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].voice, 'zh-CN-YunxiNeural');
  assert.equal(calls[0].preset, '观影');
  assert.doesNotMatch(JSON.stringify(calls[0]), /PRIVATE-ADDR|林女士/);
  assert.ok(await el('voiceAdopt').isEnabled());
  await shot('generated');
  await el('voicePitch').press('End');
  assert.ok(await el('voiceAdopt').isDisabled());
  await el('voicePitch').press('Home');
  for (let i = 0; i < 8; i++) await el('voicePitch').press('ArrowRight');
  await click('voiceAdopt');
  await tab(0);
  await tab(3);
  assert.equal(await el('voiceName').inputValue(), 'zh-CN-YunxiNeural');
  assert.equal(await line(0).inputValue(), '本机测试');
  for (const [text, expected] of [['返回错稿', '不符'], ['模拟异常', '暂不可用']]) {
    await line(0).fill(text);
    confirm();
    await click('voiceGenerate');
    await message(expected);
    assert.ok(await el('voiceAdopt').isDisabled());
  }
  await line(0).fill('延迟');
  confirm();
  await click('voiceGenerate');
  await message('逐段合成');
  assert.ok(await el('voiceGenerate').isDisabled());
  await click('voiceCancel');
  await message('已取消');
  confirm();
  await click('voiceGenerate');
  await message('逐段合成');
  await click('manage');
  await click('example');
  await tab(3);
  assert.equal(await el('voiceState').textContent(), '内置原声');
  assert.equal(await line(0).inputValue(), original.lines[0]);
  assert.equal(await el('voiceName').inputValue(), 'zh-CN-XiaoxiaoNeural');
  assert.deepEqual(errors, []);
});
