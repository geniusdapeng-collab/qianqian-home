import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const regular = ['home', 'film', 'meal', 'welcome', 'festival', 'sleep', 'morning', 'away'];
const express = ['birthday', 'guest', 'late'];
const prefix = 'data:audio/mpeg;base64,';

// 仅复制公开旁白所需文件，避免从开发机上的私有包意外读到音频。
async function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), '千千 旁白-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const file = (name) => join(root, name);
  for (const dir of ['scripts', 'player', 'assets/narration']) mkdirSync(file(dir), { recursive: true });
  const entry = 'scripts/builtin-voice.mjs';
  for (const path of [
    entry,
    'player/voice.json',
    'player/express.json',
    ...regular.concat(express).map((slug) => 'assets/narration/' + slug + '.mp3'),
  ]) copyFileSync(new URL('../' + path, import.meta.url), file(path));
  const { builtinVoices } = await import(pathToFileURL(file(entry)).href);
  return { file, builtinVoices };
}

test('公开文件独立载入 11 场 61 段，讲稿、时标和 MP3 字节逐项对应', async (t) => {
  const { file, builtinVoices } = await fixture(t);
  writeFileSync(file('assets/narration/client.mp3'), '不应打包的录音');
  let count = 0;
  for (const [tracks, names, script] of [
    [builtinVoices(), regular, 'voice'],
    [builtinVoices(true), express, 'express'],
  ]) {
    const cues = JSON.parse(readFileSync(file('player/' + script + '.json'), 'utf8'));
    assert.equal(tracks.length, names.length);
    tracks.forEach(({ src, ...cue }, i) => {
      assert.deepEqual(cue, cues[i]);
      const { lines, times, duration } = cue;
      assert.equal(times.length, lines.length);
      assert.equal(times[0], 0);
      assert.ok(times.every((v, j) => (j === 0 || v > times[j - 1]) && v < duration));
      assert.ok(src.startsWith(prefix));
      const bytes = readFileSync(file('assets/narration/' + names[i] + '.mp3'));
      assert.ok(bytes.length > 0 && src.slice(prefix.length) === bytes.toString('base64'), names[i]);
      count += lines.length;
    });
  }
  assert.equal(count, 61);
});

test('缺失、空白和替换的内置音轨报出具体文件，不回退至其他音色', async (t) => {
  const { file, builtinVoices } = await fixture(t);
  const home = file('assets/narration/home.mp3');
  rmSync(home);
  assert.throws(() => builtinVoices(), /无法读取.*home\.mp3/);
  writeFileSync(home, '');
  assert.throws(() => builtinVoices(), /home\.mp3.*校验失败/);
  copyFileSync(file('assets/narration/guest.mp3'), file('assets/narration/birthday.mp3'));
  assert.throws(() => builtinVoices(true), /birthday\.mp3.*校验失败/);
});

test('讲稿、时间轴错配及损坏的 JSON 在构建旁白时被拒绝', async (t) => {
  const { file, builtinVoices } = await fixture(t);
  const script = file('player/express.json');
  const cues = JSON.parse(readFileSync(script, 'utf8'));
  writeFileSync(script, JSON.stringify(cues));
  assert.equal(builtinVoices(true).length, express.length);
  cues[0].times[1] += 0.1;
  writeFileSync(script, JSON.stringify(cues));
  assert.throws(() => builtinVoices(true), /express.*时间轴/);
  const standard = file('player/voice.json');
  const edited = JSON.parse(readFileSync(standard, 'utf8'));
  edited[0].lines[0] = '另一份讲稿';
  writeFileSync(standard, JSON.stringify(edited));
  assert.throws(() => builtinVoices(), /voice.*讲稿/);
  writeFileSync(script, '{');
  assert.throws(() => builtinVoices(true), /无法解析.*express\.json/);
});
