// 全部使用虚构讲稿、本机回环地址和替身音频。无需联网、FFmpeg 或语音工具。
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { narrate, narrationPlan, NarrationError, narrationBodyLimit } from '../scripts/narrate.mjs';
import { serve } from '../server.mjs';
import { resolveNarrationPreset } from '../src/voice-presets.mjs';

const lines = ['想读一会儿书吗？', '咱们试试阅读模式。', '书房里的台灯慢慢亮了。'];
const input = { lines, preset: '阅读' };
const missing = { code: 'ENOENT' };

test('面板与后端共享预设优先级，阅读、夜间、生日和未识别活动保持一致', () => {
  for (const [preset, expected] of [
    ['夜间回家', '晚归'],
    ['生日聚会', '生日'],
    ['阅读', '睡眠'],
    ['起夜', '晚归'],
    ['午休', '睡眠'],
    ['影院', '观影'],
    ['一家人吃饭', '用餐'],
    ['茶叙', '会客'],
    ['欢迎朋友', '欢迎'],
    ['派对', '节日'],
    ['早安', '起床'],
    ['出门', '离家'],
    ['其他', '回家'],
    ['constructor', '回家'],
    ['', '回家'],
  ]) {
    assert.equal(resolveNarrationPreset(preset), expected);
    assert.deepEqual(narrationPlan({ preset, lines }), narrationPlan({ preset: expected, lines }));
  }
});

test('按原先 11 个场景逐段复核 61 组语速、音调和默认音色', async () => {
  const tracks = [];
  for (const name of ['voice', 'express'])
    tracks.push(...JSON.parse(await readFile(new URL('../player/' + name + '.json', import.meta.url))));
  const profiles = [
    ['回家', -7, -4],
    ['观影', -6, -5],
    ['用餐', -5, -2],
    ['欢迎', -3, 0],
    ['节日', 1, 3],
    ['睡眠', -12, -7],
    ['起床', -4, 2],
    ['离家', -5, -3],
    ['生日', 0, 2],
    ['会客', -5, -2],
    ['晚归', -11, -7],
  ];
  assert.equal(tracks.length, profiles.length);
  assert.equal(tracks.flatMap((track) => track.lines).length, 61);
  for (const [i, [name, rate, pitch]] of profiles.entries()) {
    const { lines } = tracks[i];
    const plan = narrationPlan({ lines, preset: name + '模式' });
    assert.deepEqual(
      plan,
      lines.map((line, j) => ({
        line,
        voice: 'zh-CN-XiaoxiaoNeural',
        rate: rate + [0, 3, 2, 1, 0, -3][j],
        pitch: pitch + [2, 0, 1, 0, -1, -2][j],
      })),
    );
  }
});

test('自定义音色、语速、音调、未识别场景、关键词和十段上限', () => {
  assert.deepEqual(narrationPlan(input), narrationPlan({ lines, preset: '睡眠' }));
  assert.deepEqual(narrationPlan({ lines, preset: '手工' }), narrationPlan({ lines }));
  const voice = 'zh-CN-liaoning-XiaobeiNeural';
  const long = Array(10).fill('灯'.repeat(60));
  const plan = narrationPlan({ lines: long, preset: '深夜加班回家', rate: -8, pitch: 8, voice });
  assert.equal(plan.length, 10);
  assert.deepEqual(plan[0], { voice, rate: -19, pitch: 3, line: long[0] });
  assert.deepEqual(plan[8], { voice, rate: -19, pitch: 0, line: long[8] });
  assert.deepEqual(plan[9], { voice, rate: -22, pitch: -1, line: long[9] });
  assert.equal(narrationPlan({ lines: ['灯'.repeat(180), ...lines] })[0].line.length, 180);
});

test('拒绝空值、异常长度、命令拼接、越界微调与额外字段，校验失败时不启动子进程', async () => {
  let called = 0;
  const runner = () => {
    called++;
  };
  for (const data of [
    null,
    '晚归',
    [],
    {},
    { lines: [1, ...lines] },
    { lines: ['  ', ...lines] },
    { lines: ['a\n', ...lines] },
    { lines: ['a\0b', ...lines] },
    { lines: lines.slice(1) },
    { lines: Array(11).fill('一句话') },
    { lines: ['灯'.repeat(181), ...lines] },
    { lines: Array(10).fill('灯'.repeat(61)) },
    { lines, rate: 1.2 },
    { lines, pitch: '8' },
    { lines, rate: 9 },
    { lines, pitch: -9 },
    { lines, preset: null },
    { lines, preset: '大'.repeat(81) },
    { lines, voice: [] },
    { lines, voice: '--proxy=invalid' },
    { lines, voice: 'zh-CN-YunxiNeural;exit' },
    { lines, voice: 'zh-CN-XiaoyiNeural\n' },
    { lines, token: '不可外发' },
  ])
    await assert.rejects(narrate(data, { runner }), { status: 400 });
  assert.equal(called, 0);
});

// 伪造确定长度的 PCM 和编码器写入，验证有限工具参数、段间留白与样本时钟。
function audioTools({ wave = Buffer.alloc(48000, 1), bytes = 1024, uvx = false, fail } = {}) {
  const calls = [];
  async function runner(cmd, args, options) {
    const { cwd, input } = options;
    calls.push({ cmd, args, cwd, input });
    if (args.includes('-encoders')) return Buffer.from('libmp3lame');
    if (args.includes('-filters')) return Buffer.from('highpass equalizer loudnorm');
    if (args.includes('--version')) {
      if (uvx && cmd === 'edge-tts') throw Object.assign(new Error('未安装'), missing);
      return Buffer.from('test');
    }
    if (cmd !== 'ffmpeg') {
      if (fail) throw fail;
      return Buffer.alloc(8000, 1);
    }
    if (args.at(-1) === 'pipe:1') return wave;
    await writeFile(args.at(-1), Buffer.alloc(bytes, 2));
    return Buffer.alloc(0);
  }
  return { runner, calls };
}

test('讲稿仅走 stdin，保留特殊符号，两种启动路径各自返回同一格式，清理临时目录', async () => {
  const text = ['  您好。  ', '--file 不是参数', '<>& $(示范)'];
  for (const uvx of [false, true]) {
    const { calls, runner } = audioTools({ uvx });
    const track = await narrate({ lines: text, voice: 'zh-CN-XiaoyiNeural', preset: '生日' }, { runner });
    const part1 = 2400 + 24000 + 6300;
    const part2 = 1152 + 24000 + 8600;
    const part3 = 1152 + 24000 + 11600;
    assert.deepEqual(track, {
      lines: text.map((s) => s.trim()),
      times: [0, 1.3625, Number(((part1 + part2) / 24000).toFixed(5))],
      duration: (part1 + part2 + part3) / 24000,
      src: 'data:audio/mpeg;base64,' + Buffer.alloc(1024, 2).toString('base64'),
    });
    const spoken = calls.filter((call) => call.args.includes('--voice'));
    assert.deepEqual(
      spoken.map((c) => c.input),
      track.lines,
    );
    assert.equal(spoken[0].cmd, uvx ? 'uvx' : 'edge-tts');
    assert.deepEqual(spoken[0].args.slice(-6), [
      '--voice',
      'zh-CN-XiaoyiNeural',
      '--rate=+0%',
      '--pitch=+4Hz',
      '--file',
      '-',
    ]);
    assert.ok(calls.every((call) => call.args.every((arg) => !track.lines.includes(arg))));
    assert.ok(calls.some(({ args }) => args.some((s) => s.includes('loudnorm=I=-17:TP=-2.3:LRA=8'))));
    assert.equal(calls.at(-1).input.length, (part1 + part2 + part3) * 2);
    await assert.rejects(stat(calls[0].cwd), missing);
  }
});

test('缺少工具、静音、损坏、超时、过长或过大的音轨均拒绝，出错不残留临时目录', async () => {
  await assert.rejects(narrate(input, { runner: async () => Buffer.alloc(0) }), { status: 503 });
  for (const [options, status] of [
    [{ wave: Buffer.alloc(48000) }, 502],
    [{ wave: Buffer.alloc(47999, 1) }, 502],
    [{ wave: Buffer.alloc(60 * 48000, 1) }, 413],
    [{ bytes: 0 }, 502],
    [{ bytes: 2 * 1024 * 1024 + 1 }, 413],
    [{ fail: new NarrationError(504, '配音已超时') }, 504],
    [{ fail: new Error('模拟上游原文') }, 500],
  ]) {
    const { runner, calls } = audioTools(options);
    await assert.rejects(
      narrate(input, { runner }),
      (e) => e.status === status && !e.message.includes('模拟上游'),
    );
    await assert.rejects(stat(calls[0].cwd), missing);
  }
  await assert.rejects(narrate(input, { signal: AbortSignal.abort() }), { status: 499 });
});

async function local(t, makeTrack) {
  const server = serve('<title>本地</title>', {}, () => assert.fail('不调用模型网关'), makeTrack);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  const base = 'http://127.0.0.1:' + server.address().port;
  return async (data = input, { origin = base, type = 'application/json', signal } = {}) =>
    fetch(base + '/api/narrate', {
      method: 'POST',
      headers: { 'Content-Type': type, Origin: origin },
      body: typeof data === 'string' ? data : JSON.stringify(data),
      signal: signal || AbortSignal.timeout(30000),
    });
}

test('配音接口仅接受本机同源 JSON，限制 16 KiB，错误无敏感内容', async (t) => {
  const { calls, runner } = audioTools();
  const post = await local(t, (data, args) => narrate(data, { runner, ...args }));
  for (const [data, options, status] of [
    [input, { origin: 'https://other.invalid' }, 403],
    [input, { origin: 'null' }, 403],
    [input, { type: 'text/plain' }, 400],
    ['{错误', {}, 400],
    [' '.repeat(narrationBodyLimit + 1), {}, 413],
    [{ ...input, private: '私有资料' }, {}, 400],
    [{ lines: ['', ...lines] }, {}, 400],
  ]) {
    const response = await post(data, options);
    assert.equal(response.status, status);
    assert.doesNotMatch((await response.json()).error, /私有资料|参考图/);
  }
  assert.equal(calls.length, 0);
  const exact = JSON.stringify(input);
  const response = await post(exact + ' '.repeat(narrationBodyLimit - Buffer.byteLength(exact)));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  assert.equal(response.headers.get('access-control-allow-origin'), null);
  assert.deepEqual((await response.json()).lines, lines);
});

test('仅允许一条合成任务，断开后能取消并释放占用，失败可恢复', { timeout: 60000 }, async (t) => {
  let start,
    stop,
    n = 0;
  const started = new Promise((resolve) => {
    start = resolve;
  });
  const stopped = new Promise((resolve) => {
    stop = resolve;
  });
  const post = await local(t, async (data, { signal }) => {
    n++;
    if (n === 1) {
      start();
      await once(signal, 'abort');
      stop();
      throw new NarrationError(499, '取消');
    }
    if (n === 2) throw Object.assign(new Error('上游原文'), { status: 502 });
    if (n === 3) throw new NarrationError(504, '配音超时');
    return narrate(data, audioTools());
  });
  const cancel = new AbortController();
  const first = post(input, { signal: cancel.signal });
  await started;
  assert.equal((await post()).status, 429);
  cancel.abort();
  await assert.rejects(first, { name: 'AbortError' });
  await stopped;
  const unexpected = await post();
  assert.equal(unexpected.status, 500);
  assert.doesNotMatch(await unexpected.text(), /上游原文/);
  assert.equal((await post()).status, 504);
  assert.equal((await post()).status, 200);
  assert.equal(n, 4);
});

test('命令行需要明确确认，拒绝覆盖已有文件，缺工具不留下空输出', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'qq-cli-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, '讲稿.json');
  const out = join(dir, '音轨.json');
  const script = fileURLToPath(new URL('../scripts/narrate.mjs', import.meta.url));
  const run = (...args) => {
    const result = spawnSync(process.execPath, [script, '--input', path, '--output', out, ...args], {
      encoding: 'utf8',
      timeout: 30000,
      env: { PATH: dir, SYSTEMROOT: process.env.SYSTEMROOT },
    });
    assert.ifError(result.error);
    assert.equal(result.status, 1);
    return result;
  };
  await writeFile(path, JSON.stringify(input));
  assert.match(run().stderr, /未发送/);
  await writeFile(out, '已保存的旧录音');
  assert.match(run('--confirm-send').stderr, /已存在/);
  assert.equal(await readFile(out, 'utf8'), '已保存的旧录音');
  await rm(out);
  const failed = run('--confirm-send');
  assert.match(failed.stderr, /ffmpeg/);
  assert.doesNotMatch(failed.stderr, /书房/);
  await assert.rejects(stat(out), missing);
});
