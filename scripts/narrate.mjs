// 仅在设计师明确提交新讲稿后调用。内置 MP3 的构建与播放不经过此模块。
import { spawn } from 'node:child_process';
import { mkdtemp, open, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { narrationProfiles, resolveNarrationPreset } from '../src/voice-presets.mjs';

const audioRate = 24000;
const maxBytes = 2 * 1024 * 1024;
const pcmBytes = 180 * audioRate * 2;
const format = ['-f', 's16le', '-ar', String(audioRate), '-ac', '1'];
const filters = [
  'highpass=f=72',
  'equalizer=f=220:width_type=q:width=1:g=1.1',
  'equalizer=f=6100:width_type=q:width=1.4:g=-1.35',
  'loudnorm=I=-17:TP=-2.3:LRA=8',
].join(',');
export const narrationBodyLimit = 16384;

export class NarrationError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function narrationPlan(data) {
  if (
    !data ||
    typeof data !== 'object' ||
    Array.isArray(data) ||
    Object.keys(data).some((k) => !['lines', 'preset', 'voice', 'rate', 'pitch'].includes(k))
  )
    throw new NarrationError(400, '请只提交讲稿、场景和声音参数');
  const { lines, preset = '回家', voice = 'zh-CN-XiaoxiaoNeural', rate = 0, pitch = 0 } = data;
  if (
    !Array.isArray(lines) ||
    lines.length < 3 ||
    lines.length > 10 ||
    lines.some((s) => typeof s !== 'string' || !s.trim() || s.length > 180 || /[\p{Cc}\p{Cs}]/u.test(s)) ||
    lines.join('').length > 600
  )
    throw new NarrationError(400, '需要 3–10 段非空讲稿，每段不超过 180 字，总计不超过 600 字');
  if (
    typeof preset !== 'string' ||
    preset.length > 80 ||
    typeof voice !== 'string' ||
    voice.length > 80 ||
    !/^[a-z]{2,3}-[A-Z]{2}-(?:[A-Za-z0-9]+-)?[A-Za-z0-9]+Neural$/.test(voice) ||
    ![rate, pitch].every((v) => Number.isInteger(v) && Math.abs(v) <= 8)
  )
    throw new NarrationError(400, '请检查场景和音色 ID，语速、音调微调限 −8 到 +8 的整数');
  const [speed, tone] = narrationProfiles[resolveNarrationPreset(preset)];
  return lines.map((line, i) => {
    // 保留原 4、5、6 段的逐句参数。更长的场景在末句才收慢。
    const j = i < 5 ? i : i === lines.length - 1 ? 5 : 4;
    return {
      line: line.trim(),
      voice,
      rate: speed + [0, 3, 2, 1, 0, -3][j] + rate,
      pitch: tone + [2, 0, 1, 0, -1, -2][j] + pitch,
    };
  });
}

// 子进程只继承定位可执行文件、用户目录和临时目录所需的变量。
function toolEnv() {
  const env = { PYTHONUTF8: '1' };
  for (const k of ['PATH', 'HOME', 'USERPROFILE', 'SYSTEMROOT', 'LOCALAPPDATA', 'TMPDIR', 'TEMP', 'TMP'])
    if (process.env[k]) env[k] = process.env[k];
  return env;
}
const timeoutError = () => new NarrationError(504, '配音已超时，请检查网络或缩短讲稿后重试');
const tooLong = () => new NarrationError(413, '音轨超过 180 秒或 2 MiB，请缩短讲稿');
const missing = () =>
  new NarrationError(503, '生成新配音需要 ffmpeg（含 libmp3lame）和 edge-tts 或 uvx，也可直接导入录音');
const failed = () => new NarrationError(502, '未取得有效配音，请检查网络、音色 ID 和讲稿后重试');

function runTool(command, args, { cwd, signal, input, limit, timeout = 15000 }) {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const group = process.platform !== 'win32';
    const child = spawn(command, args, {
      cwd,
      env: toolEnv(),
      detached: group,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'ignore'],
    });
    let failure,
      size = 0;
    const chunks = [];
    function stop(error) {
      if (failure) return;
      failure = error;
      if (!child.pid) return;
      try {
        // uvx 会再启动一个合成进程，POSIX 下同时终止这一组。
        if (group) process.kill(-child.pid, 'SIGKILL');
        else child.kill('SIGKILL');
      } catch (e) {
        if (e.code !== 'ESRCH') failure = new NarrationError(500, '配音进程未能安全停止');
      }
    }
    const timer = setTimeout(() => stop(timeoutError()), timeout);
    const abort = () => stop(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    child.on('error', (err) => {
      failure ??= err;
    });
    child.stdin.on('error', () => stop(failed()));
    child.stdout.on('error', () => stop(failed()));
    child.stdout.on('data', (buf) => {
      if ((size += buf.length) > limit) stop(tooLong());
      else chunks.push(buf);
    });
    child.once('close', (code) => {
      clearTimeout(timer);
      signal.removeEventListener('abort', abort);
      if (failure) reject(failure);
      else if (code !== 0) reject(failed());
      else resolve(Buffer.concat(chunks));
    });
    child.stdin.end(input);
  });
}

async function prepare(run) {
  try {
    const encoders = await run('ffmpeg', ['-hide_banner', '-encoders']);
    const available = new Set((await run('ffmpeg', ['-hide_banner', '-filters'])).toString().split(/\s+/));
    if (
      !encoders.includes('libmp3lame') ||
      !['highpass', 'equalizer', 'loudnorm'].every((k) => available.has(k))
    )
      throw missing();
    try {
      await run('edge-tts', ['--version']);
      return ['edge-tts', []];
    } catch (e) {
      if (e.code !== 'ENOENT') throw e;
      await run('uvx', ['--version']);
      return ['uvx', ['edge-tts@7.4.2']];
    }
  } catch (e) {
    if ([499, 504].includes(e.status)) throw e;
    throw missing();
  }
}

function trim(wave) {
  let start = 0,
    end = wave.length / 2;
  if (!Number.isInteger(end)) throw failed();
  while (start < end && Math.abs(wave.readInt16LE(start * 2)) < 80) start++;
  while (end > start && Math.abs(wave.readInt16LE((end - 1) * 2)) < 80) end--;
  if (end - start < audioRate / 10) throw failed();
  return wave.subarray(Math.max(0, start - 1400) * 2, (end + 3300) * 2);
}

const signed = (n) => (n < 0 ? '' : '+') + n;
async function synthesize(plan, dir, signal, runner) {
  const run = (command, args, options) =>
    runner(command, args, { cwd: dir, signal, limit: maxBytes, ...options });
  const [command, prefix] = await prepare(run);
  const ffmpeg = (args, options) =>
    run('ffmpeg', ['-nostdin', '-hide_banner', '-loglevel', 'error', ...args], options);
  const parts = [],
    times = [];
  let size = 0;
  for (const [i, { line, voice, rate, pitch }] of plan.entries()) {
    signal.throwIfAborted();
    // 讲稿走标准输入，不写进进程参数、日志或临时文本文件。
    const mp3 = await run(
      command,
      [
        ...prefix,
        '--voice',
        voice,
        '--rate=' + signed(rate) + '%',
        '--pitch=' + signed(pitch) + 'Hz',
        '--file',
        '-',
      ],
      { input: line, timeout: 45000 },
    );
    if (!mp3.length) throw failed();
    const wave = trim(
      await ffmpeg(
        ['-protocol_whitelist', 'pipe', '-f', 'mp3', '-i', 'pipe:0', '-af', filters, ...format, 'pipe:1'],
        { input: mp3, limit: pcmBytes },
      ),
    );
    const before = Buffer.alloc(2 * (i === 0 ? 2400 : 1152));
    const after = Buffer.alloc(2 * (i === 1 ? 8600 : i === plan.length - 1 ? 11600 : 6300));
    times.push(Number((size / (2 * audioRate)).toFixed(5)));
    size += before.length + wave.length + after.length;
    if (size > pcmBytes) throw tooLong();
    parts.push(before, wave, after);
  }
  // 可寻址的临时 MP3 让编码器写入 Xing 信息，播放器可据此按样本定位。
  const output = join(dir, 'narration.mp3');
  await ffmpeg(
    [
      ...format,
      '-i',
      'pipe:0',
      '-c:a',
      'libmp3lame',
      '-b:a',
      '80k',
      '-write_xing',
      '1',
      '-map_metadata',
      '-1',
      '-n',
      output,
    ],
    { input: Buffer.concat(parts) },
  );
  const info = await stat(output);
  if (info.size > maxBytes) throw tooLong();
  if (info.size < 512) throw failed();
  const bytes = await readFile(output);
  return {
    src: 'data:audio/mpeg;base64,' + bytes.toString('base64'),
    lines: plan.map((p) => p.line),
    times,
    duration: size / (2 * audioRate),
  };
}

export async function narrate(data, { signal, runner = runTool } = {}) {
  const plan = narrationPlan(data);
  const deadline = AbortSignal.timeout(180000);
  const cancel = signal ? AbortSignal.any([deadline, signal]) : deadline;
  let dir;
  try {
    cancel.throwIfAborted();
    dir = await mkdtemp(join(tmpdir(), 'qq-narrate-'));
    return await synthesize(plan, dir, cancel, runner);
  } catch (e) {
    if (deadline.aborted) throw timeoutError();
    if (signal?.aborted) throw new NarrationError(499, '已取消配音');
    if (e instanceof NarrationError) throw e;
    throw new NarrationError(500, '本机配音处理失败，请检查工具和临时目录权限');
  } finally {
    if (dir) await rm(dir, { recursive: true, force: true, maxRetries: 2 });
  }
}

const usage = 'node scripts/narrate.mjs --input 讲稿.json --output 音轨.json --confirm-send';
async function main() {
  const { values } = parseArgs({
    options: {
      input: { type: 'string' },
      output: { type: 'string' },
      'confirm-send': { type: 'boolean' },
      help: { type: 'boolean' },
    },
  });
  if (values.help) {
    console.log(usage + '\n仅在获得许可后发送讲稿至在线语音服务。输出文件须为新路径。');
    return;
  }
  if (!values.input || !values.output || !values['confirm-send'])
    throw new NarrationError(400, '未发送。请确认允许在线合成后使用 ' + usage);
  const file = await stat(values.input);
  if (!file.isFile() || file.size > narrationBodyLimit)
    throw new NarrationError(413, '请提供不超过 16 KiB 的讲稿 JSON 文件');
  const data = JSON.parse(await readFile(values.input, 'utf8'));
  narrationPlan(data);
  // 先独占输出路径，避免覆盖旧录音或写入失败后重新发送整份讲稿。
  const out = await open(values.output, 'wx', 0o600);
  const cancel = new AbortController();
  const stop = () => cancel.abort();
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  try {
    try {
      const track = await narrate(data, { signal: cancel.signal });
      await out.writeFile(JSON.stringify(track) + '\n');
      console.log('已生成 %d 段配音，共 %s 秒', track.lines.length, track.duration.toFixed(2));
    } finally {
      process.off('SIGINT', stop);
      process.off('SIGTERM', stop);
      await out.close();
    }
  } catch (e) {
    await rm(values.output, { force: true });
    throw e;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    if (e instanceof NarrationError) console.error(e.message);
    else if (e.code === 'EEXIST') console.error('输出文件已存在，请选择新路径。未发送讲稿。');
    else if (e instanceof SyntaxError) console.error('讲稿 JSON 格式有误，未发送。');
    else console.error('配音失败，请检查参数、路径和读写权限。用法 ' + usage);
    process.exitCode = 1;
  });
}
