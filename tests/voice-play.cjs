'use strict';
const { chromium } = require('playwright');
const { createHash } = require('node:crypto');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');

// 只测公开工作台及其导出页。默认连续播放约 6 分半。
const root = path.resolve(__dirname, '..');
const output = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'qq-voice-'));
console.log('原速播放记录目录', output);
const customer = path.join(output, '客户演示-语音示范.html');
const resultFile = path.join(output, '客户页原速语音实测.json');
const report = {
  started: new Date().toISOString(),
  test: '断网打开工作台、默认导出、客户页原速播放',
  viewport: { width: 1080, height: 800 },
  thresholdMs: 250,
  offline: true,
  network: [],
  errors: [],
  sources: {},
  scenes: [],
};
const order = [
  ['home', '回家', 'entry living dining kitchen'],
  ['film', '观影', 'living cinema cinema cinema'],
  ['meal', '用餐', 'kitchen living dining dining'],
  ['welcome', '欢迎', 'garden entry stairs living'],
  ['festival', '节日', 'garden living dining garden'],
  ['sleep', '睡眠', 'living stairs child master'],
  ['morning', '起床', 'master bath closet dining'],
  ['away', '离家', 'entry living garden utility'],
  ['birthday', '生日', 'living dining', '今天我老婆过生日'],
  ['guest', '会客', 'entry living', '今天家里来客人了，欢迎一下'],
  ['late', '晚归', 'entry stairs living', '今晚加班回家，别放音乐'],
];
const read = (name) => fs.readFileSync(path.join(root, name));
const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const digest = (bytes) => ({ sha256: sha(bytes), bytes: bytes.length });
const label = (file) => path.relative(root, file);
const cues = ['voice', 'express'].flatMap((name) => JSON.parse(read('player/' + name + '.json')));
const mp3 = order.map(([slug]) => read('assets/narration/' + slug + '.mp3'));
assert.equal(cues.length, order.length);
report.assets = order.map(([slug], i) => ({ file: slug + '.mp3', ...digest(mp3[i]) }));

function compare(tracks, where) {
  assert.equal(tracks.length, 11, where + ' 旁白数量');
  for (const [i, { src, lines, times, duration }] of tracks.entries()) {
    const message = where + ' ' + order[i][1];
    assert.deepEqual({ lines, times, duration }, cues[i], message + ' 讲稿与时间轴');
    assert.ok(src === 'data:audio/mpeg;base64,' + mp3[i].toString('base64'), message + ' 原始字节');
  }
  report.sources[where] = { byteIdentical: tracks.length, matchingTimelines: tracks.length };
}
async function open(browser, file, scope) {
  const context = await browser.newContext({
    offline: true,
    acceptDownloads: true,
    viewport: report.viewport,
  });
  context.setDefaultTimeout(60000);
  context.on('request', (r) => {
    if (!/^(file|data|blob|about):/i.test(r.url()))
      report.network.push({ scope, type: r.resourceType(), url: r.url().slice(0, 160) });
  });
  context.on('page', (p) => {
    p.on('pageerror', (e) => report.errors.push({ scope, error: e.message.slice(0, 250) }));
    p.on('websocket', (s) => report.network.push({ scope, type: 'websocket', url: s.url().slice(0, 160) }));
  });
  const page = await context.newPage();
  await page.goto(pathToFileURL(file).href);
  if (scope === 'studio') await page.waitForURL(pathToFileURL(path.join(root, 'demo/studio.html')).href);
  assert.deepEqual(await page.evaluate(() => [navigator.onLine, document.visibilityState]), [
    false,
    'visible',
  ]);
  return page;
}
async function download(browser) {
  const files = ['demo/studio.html', 'dist/studio.html'].map((n) => path.join(root, n)).filter(fs.existsSync);
  assert.equal(files.length, 2, '请先构建工作台，确保 demo 与 dist 下都有 studio.html');
  report.files = files.map((file) => ({ name: label(file), ...digest(fs.readFileSync(file)) }));
  report.buildsIdentical = report.files[0].sha256 === report.files[1].sha256;
  assert.ok(report.buildsIdentical, '离线下载版和当前构建不一致');
  const page = await open(browser, path.join(root, 'index.html'), 'studio');
  try {
    await page.locator('#quick').waitFor();
    assert.equal(page.url(), pathToFileURL(files[0]).href);
    compare(await page.evaluate(() => [...PACK.tracks, ...PACK.express]), '工作台');
    await page.locator('#quick').click();
    const frame = page.frameLocator('#theater');
    await frame.locator('#play').waitFor();
    await page
      .frames()[1]
      .waitForFunction(() => S.playing && !narrator.paused && narrator.currentTime > 0.1 && !narrator.muted);
    compare(await frame.locator('#play').evaluate(() => [...narrations, ...edition.express]), '工作台预览');
    await page.locator('#deliver').click();
    const checks = await page
      .locator('#dialog input[type="checkbox"]')
      .evaluateAll((nodes) =>
        nodes.map((node) => ({ id: node.id, checked: node.checked, disabled: node.disabled })),
      );
    const [result] = await Promise.all([page.waitForEvent('download'), page.locator('#savePage').click()]);
    await result.saveAs(customer);
    assert.equal(await result.failure(), null);
    report.export = {
      from: label(files[0]),
      defaultOptions: checks,
      changedOptions: 0,
      name: result.suggestedFilename(),
    };
    console.log('已断网导出客户文件', report.export);
  } finally {
    await page.context().close();
  }
}

// 只读记录播放器事件和控制面板变化。不中途跳转、不修改速率或模拟时间。
function observe() {
  const state = (window.__playAudit = {
    cues: [],
    failures: [],
    samples: 0,
    seeking: 0,
    hidden: 0,
    played: [],
  });
  const listen = new AbortController();
  const on = (target, event, handler) => target.addEventListener(event, handler, { signal: listen.signal });
  const fail = (reason) => {
    if (state.failures.length < 5) state.failures.push(reason);
  };
  on(document, 'visibilitychange', () => {
    if (document.hidden) state.hidden++;
  });
  on(narrator, 'seeking', () => state.seeking++);
  on(narrator, 'error', () => fail('音轨解码失败'));
  on(narrator, 'ratechange', () => {
    if (narrator.playbackRate !== 1) fail('语速改变');
  });
  on(narrator, 'playing', () => {
    state.startedAt ??= performance.now();
  });
  on(narrator, 'ended', () => {
    state.endedAt = performance.now();
  });
  const intro = document.querySelector('#intro');
  let openingRoomLabel, openingStepIcon;
  function checkPanel() {
    if (!S.playing || !track().src || !S.voice || state.cues.some((v) => v.cue === S.cue)) return;
    if (S.cue === 0) {
      openingRoomLabel = document.querySelector('.pin .tag')?.firstChild;
      openingStepIcon = document.querySelector('#timeline .node svg');
    }
    if (S.cue === 1 && (!openingRoomLabel?.isConnected || !openingStepIcon?.isConnected))
      fail('过渡句重复绘制房间标签或时间轴');
    const active = document.querySelector('#timeline .stop[aria-current=true]');
    const room = document.querySelector('.pin.current');
    const icons = [...document.querySelectorAll('#timeline .node svg')];
    const bars = [...document.querySelectorAll('#timeline .waves')];
    state.cues.push({
      cue: S.cue,
      step: S.step,
      time: S.time,
      position: narrator.currentTime,
      slider: Number(document.querySelector('#seek').value),
      subtitle: intro.textContent,
      visible: intro.getClientRects().length > 0,
      activeStep: active ? Number(active.dataset.index) : -1,
      stepText: active?.querySelector('small')?.textContent ?? null,
      room: room?.dataset.room ?? null,
      floor: S.floor,
      highlighted: document.querySelectorAll('.pin.current').length,
      status: document.querySelector('#status').textContent,
      visibleIcons: icons.filter((node) => node.getClientRects().length).length,
      visibleBars: bars.filter((node) => node.getClientRects().length).length,
    });
  }
  const changes = new MutationObserver(checkPanel);
  changes.observe(intro, { childList: true, subtree: true, characterData: true });
  let raf;
  function sample() {
    if (S.playing && track().src && !narrator.paused && narrator.readyState >= 2) {
      if (
        narrator.playbackRate !== 1 ||
        narrator.muted ||
        !S.voice ||
        narrator.volume <= 0 ||
        document.hidden
      )
        fail('播放状态异常');
      if (intro.textContent !== track().lines[S.cue]) fail('字幕偏离当前讲稿');
      state.samples++;
      checkPanel();
    }
    raf = requestAnimationFrame(sample);
  }
  sample();
  window.__endAudit = () => {
    changes.disconnect();
    cancelAnimationFrame(raf);
    listen.abort();
    for (let n = 0; n < narrator.played.length; n++)
      state.played.push([narrator.played.start(n), narrator.played.end(n)]);
    return {
      ...state,
      scene: current().name,
      rate: narrator.playbackRate,
      voice: S.voice,
      seconds: narrator.currentTime,
      expectedDuration: duration,
      completed: narrator.ended && !S.playing,
      elapsed: (state.endedAt - state.startedAt) / 1000,
      status: document.querySelector('#status').textContent,
      steps: current().steps.map(({ room, brief }) => ({ room, brief, floor: rooms[room].floor })),
      actualSrc: narrator.currentSrc,
    };
  };
}

function validate(i, result) {
  const [, name, route] = order[i],
    expected = cues[i];
  // 即使整轨用时异常，也保留每一段实际测得的偏移量。
  for (const cue of result.cues) {
    cue.expected = expected.times[cue.cue];
    cue.positionDeltaMs = Math.round((cue.position - cue.expected) * 1000);
    cue.uiDeltaMs = Math.round((cue.time - cue.expected) * 1000);
  }
  const rooms = route.split(' ');
  assert.equal(result.scene, name);
  assert.deepEqual(
    result.steps.map((x) => x.room),
    rooms,
    name + ' 房间顺序',
  );
  assert.deepEqual(result.failures, [], name + ' 播放状态');
  assert.equal(result.hidden, 0, name + ' 页面进入后台');
  assert.equal(result.seeking, 0, name + ' 播放发生跳转');
  assert.ok(
    result.completed && result.voice && result.rate === 1 && result.status === '已完成',
    name + ' 完成状态',
  );
  assert.ok(
    result.samples > 0 && Math.abs(result.elapsed - expected.duration) < 2,
    name + ' 原速播放实际用时',
  );
  assert.equal(result.expectedDuration, expected.duration);
  assert.ok(Math.abs(result.seconds - expected.duration) < 0.2, name + ' 解码总时长');
  assert.equal(result.played.length, 1, name + ' 连续播放区间');
  assert.ok(
    result.played[0][0] < 0.1 && Math.abs(result.played[0][1] - result.seconds) < 0.1,
    name + ' 覆盖整轨',
  );
  assert.equal(result.cues.length, expected.lines.length, name + ' 讲稿段数');
  for (const [j, cue] of result.cues.entries()) {
    const step = Math.max(-1, j - 2),
      key = name + ' 第 ' + (j + 1) + ' 段';
    const target = result.steps[step];
    assert.equal(cue.cue, j, key);
    assert.ok(cue.visible && cue.subtitle === expected.lines[j], key + ' 字幕');
    assert.equal(cue.step, step, key);
    assert.equal(cue.activeStep, step, key);
    assert.equal(cue.visibleIcons, rooms.length, key + ' 每步只显示一个图标');
    assert.equal(cue.visibleBars, step < 0 ? 0 : 1, key + ' 当前联动提示');
    assert.equal(cue.stepText, target?.brief ?? null, key);
    assert.equal(cue.room, target?.room ?? null, key);
    assert.equal(cue.highlighted, step < 0 ? 0 : 1, key);
    if (target) assert.equal(cue.floor, target.floor, key + ' 楼层');
    assert.equal(cue.status, j === 0 ? '场景介绍' : j === 1 ? '即将演示' : '演示中', key);
    assert.ok(Math.abs(cue.slider - cue.time) < 0.002, key + ' 进度条');
  }
  for (const cue of result.cues) {
    assert.ok(
      Math.abs(cue.positionDeltaMs) <= report.thresholdMs && Math.abs(cue.uiDeltaMs) <= report.thresholdMs,
      name +
        ' 第 ' +
        (cue.cue + 1) +
        ' 段 时间偏移超过 ' +
        report.thresholdMs +
        ' 毫秒 ' +
        [cue.positionDeltaMs, cue.uiDeltaMs],
    );
  }
}

async function play(browser, list) {
  const page = await open(browser, customer, 'customer-' + list.join('-'));
  try {
    await page.locator('#play').waitFor();
    if (list.includes(0)) {
      assert.equal(await page.locator('#cards .tile').count(), 8);
      assert.equal(page.url(), pathToFileURL(customer).href);
      compare(await page.evaluate(() => [...narrations, ...edition.express]), '下载的客户页');
    }
    for (const i of list) {
      const [slug, name, , input] = order[i];
      if (input) await page.locator('#wish').fill(input);
      await page.evaluate(observe);
      if (input) {
        await page.locator('#prompt button').click();
      } else await page.locator('[data-scene="' + i + '"]').click();
      await page.waitForFunction(
        () => S.playing && !narrator.paused && narrator.currentTime > 0.12 && S.voice,
        null,
        { polling: 200 },
      );
      console.log('已开始播放', name);
      await page.waitForFunction(() => narrator.ended && !S.playing && S.time === duration, null, {
        polling: 300,
        timeout: Math.ceil(cues[i].duration * 1000) + 60000,
      });
      const { actualSrc, ...result } = await page.evaluate(() => window.__endAudit());
      result.byteIdentical = actualSrc === 'data:audio/mpeg;base64,' + mp3[i].toString('base64');
      Object.assign(result, { i, slug, input });
      report.scenes.push(result);
      assert.ok(result.byteIdentical, name + ' 实际播放源与 MP3 一致');
      try {
        validate(i, result);
        console.log('原速播放通过', name, result.cues.length, result.seconds, '秒');
      } catch (error) {
        result.verificationError = error.message;
        console.warn('原速播放异常', name, error.message.slice(0, 250));
      }
    }
  } catch (e) {
    const details = await page.evaluate(() => ({
      hidden: document.hidden,
      scene: current().name,
      current: narrator.currentTime,
      playing: S.playing,
      error: narrator.error?.message,
      paused: narrator.paused,
      ready: narrator.readyState,
      message: document.querySelector('#message').textContent,
    }));
    console.error('播放校验未通过', details, e.message.slice(0, 256));
    throw e;
  } finally {
    await page.context().close();
  }
}

async function run() {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    report.chrome = browser.version();
    await download(browser);
    report.customer = { name: path.basename(customer), ...digest(fs.readFileSync(customer)) };
    await play(
      browser,
      order.map((_, i) => i),
    );
    const failures = report.scenes
      .filter((s) => s.verificationError)
      .map((s) => new Error(s.verificationError));
    const cuesPlayed = report.scenes.flatMap((r) => r.cues);
    assert.equal(report.scenes.length, 11);
    assert.equal(cuesPlayed.length, 61);
    assert.deepEqual(report.network, []);
    assert.deepEqual(report.errors, []);
    const offsets = cuesPlayed.map((c) => Math.abs(c.positionDeltaMs)).sort((a, b) => a - b);
    report.summary = {
      tracks: report.scenes.length,
      cues: cuesPlayed.length,
      externalRequests: report.network.length,
      p50Ms: offsets[Math.floor(offsets.length * 0.5)],
      p95Ms: offsets[Math.floor(offsets.length * 0.95)],
      maxMs: offsets.at(-1),
      maxUiMs: Math.max(...cuesPlayed.map((c) => Math.abs(c.uiDeltaMs))),
      decodedSeconds: report.scenes.reduce((sum, r) => sum + r.seconds, 0),
    };
    console.log(report.summary);
    if (failures.length) throw new AggregateError(failures, '客户文件播放验收失败');
    report.passed = true;
  } catch (error) {
    report.passed = false;
    report.failures = (error.errors || [error]).map((e) => String(e.stack || e).slice(0, 1400));
    throw error;
  } finally {
    await browser.close();
    report.finished = new Date().toISOString();
    report.scenes.sort((a, b) => a.i - b.i);
    fs.writeFileSync(resultFile, JSON.stringify(report, null, 2) + '\n');
  }
}
run().catch((e) => {
  console.error(report.failures || String(e.stack || e).slice(0, 1400));
  process.exitCode = 1;
});
