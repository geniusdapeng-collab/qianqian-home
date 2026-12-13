import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { builtinVoices } from '../scripts/builtin-voice.mjs';
import { build } from '../scripts/build.mjs';
import { compileIntent } from '../src/intent.mjs';
import { baseRooms, baseScenes } from '../src/catalog.mjs';
import { indexMusic, musicAt, recommend } from '../src/music.mjs';

const birthday = compileIntent('今天我老婆过生日', baseRooms, {}).scene;
const tunes = [
  { id: 1, name: 'Happy', tags: ['庆祝'], seconds: 300 },
  { id: 2, name: 'Swing', tags: ['爵士', '庆祝'], seconds: 28 },
  { id: 3, name: 'Intro', tags: ['庆祝'], seconds: 3 },
  { id: 4, name: '警报', tags: ['庆祝'], seconds: 20 },
  { id: 5, name: 'Morning', tags: ['清晨'], seconds: 300 },
  { id: 6, name: 'Birthday', tags: ['庆祝'], avoid: true, seconds: 60 },
];

test('生日配乐考虑偏好、时长、排除项和已用曲目', () => {
  const ids = (prefs, recent) => recommend(tunes, birthday, prefs, recent).map((v) => v.id);
  assert.deepEqual(ids(['喜欢爵士'], []), [2, 1]);
  assert.deepEqual(ids([], [2]), [1, 2]);
  assert.deepEqual(ids([], [1]), [2, 1]);
  assert.deepEqual(recommend([], birthday), []);
  assert.equal(tunes[0].score, undefined);
});

test('必须等音箱动作才能入乐，静音和停止覆盖后续画面', () => {
  const home = baseScenes[0];
  assert.deepEqual(
    home.steps.map((_, i) => musicAt(home, i)),
    [-1, 1, 1, 1],
  );
  const quiet = { ...birthday, silent: true };
  assert.equal(musicAt(quiet, 0), -1);
  assert.deepEqual(recommend(tunes, quiet), []);
  const custom = structuredClone(home);
  custom.steps[2].fx.music = 0;
  assert.equal(musicAt(custom, 3), -1);
  delete custom.steps[1].actions.speaker;
  assert.equal(musicAt(custom, 1), -1);
});

test('无文件、非音乐、音效、体积边界与伪音频不能进入候选', async () => {
  const empty = { lib: [], duplicate: 0, excluded: 0, bad: 0 };
  assert.deepEqual(await indexMusic([]), empty);
  const tooLarge = { name: '超限.mp3', size: 80 * 1024 ** 2 + 1 };
  const files = ['示范.txt', '音效.wav', '伪造.mp3'].map((s) => new File([new Uint8Array(1024)], s));
  assert.deepEqual(await indexMusic([tooLarge, ...files, new File(['x'], '小.mp3')]), {
    ...empty,
    excluded: 4,
    bad: 1,
  });
});

test('公开构建仅打包 11 条内置录音且保留完整字幕，构建结果可复现', () => {
  const output = build(false, false);
  assert.doesNotMatch(output, /blob:http|@@(?:css|app)@@/);
  const pack = JSON.parse(output.match(/^const PACK=(.+);$/m)[1]);
  assert.equal(pack.localTracks.length + pack.localExpress.length, 0);
  assert.ok(JSON.stringify(pack.tracks) === JSON.stringify(builtinVoices()));
  assert.ok(JSON.stringify(pack.express) === JSON.stringify(builtinVoices(true)));
  assert.equal(output, build(false, false));
  for (const part of ['voice', 'express']) {
    const captions = JSON.parse(readFileSync(new URL('../player/' + part + '.json', import.meta.url)));
    assert.equal(captions.length, part === 'voice' ? 8 : 3);
    captions.forEach(({ lines, times, duration, src }, i) => {
      assert.equal(src, undefined);
      assert.equal(times[0], 0);
      assert.equal(lines.length, times.length);
      assert.ok(times.every((t, j) => (j === 0 || t > times[j - 1]) && t < duration));
      if (part === 'voice') {
        assert.equal(lines.length, baseScenes[i].steps.length + 2);
        lines.forEach((line) => assert.ok(output.includes(line)));
      }
    });
  }
});
