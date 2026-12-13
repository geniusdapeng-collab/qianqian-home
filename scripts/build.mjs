import { readFileSync as read, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { builtinVoices } from './builtin-voice.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const file = (name) => resolve(root, name);
const source = (name) => read(file(name), 'utf8');
const json = (obj) => JSON.stringify(obj).replaceAll('<', '\\u003c');
const webp = (name) => 'data:image/webp;base64,' + read(file('assets/' + name + '.webp')).toString('base64');
// 纯模块的命名导出在离线文件中各有独立作用域。遇到未支持的语法在构建阶段失败。
function embed(name, expose) {
  const code = source('src/' + name + '.mjs')
    .replace(/^export\s*\{[^}]+\};?/gm, '')
    .replace(/^export /gm, '');
  const names = Object.keys(expose);
  const entries = names.map((k) => k + ':' + expose[k]);
  const wrapper =
    'const {' + names.join(',') + '}=(()=>{\n' + code + '\nreturn {' + entries.join(',') + '};})();\n';
  new vm.Script(wrapper, { filename: name + '.mjs' });
  return wrapper;
}
const expose = (str) => Object.fromEntries(str.split(' ').map((x) => [x, x]));
// 仅把有差异的门店录音作为额外覆盖层。普通构建不探测私有目录。
function overrides(local, pack, defaults) {
  if (!local || !existsSync(file('private/' + pack + '.json'))) return [];
  const tracks = JSON.parse(source('private/' + pack + '.json'));
  if (!Array.isArray(tracks) || tracks.length !== defaults.length) throw Error('旁白场景数不匹配');
  return tracks.map(({ src, times, duration, lines }, i) => {
    if (
      JSON.stringify(lines) !== JSON.stringify(defaults[i].lines) ||
      !/^data:audio\/mpeg;base64,[a-zA-Z0-9+/]+=*$/.test(src) ||
      !Array.isArray(times) ||
      times.length !== lines.length ||
      times[0] !== 0 ||
      !Number.isFinite(duration) ||
      duration <= times.at(-1) ||
      times.some((t, j) => !Number.isFinite(t) || (j && t <= times[j - 1]))
    )
      throw Error('旁白与第 ' + (i + 1) + ' 场讲稿或时标不匹配');
    const original = defaults[i];
    if (
      src === original.src &&
      duration === original.duration &&
      JSON.stringify(times) === JSON.stringify(original.times)
    )
      return null;
    return { src, times, duration, lines, privateVoice: true };
  });
}
export function build(local = false, online = false) {
  const intent = embed('intent', expose('analyzeInterview compileIntent publicLimits allowedAction'));
  const music = embed('music', expose('musicAt recommend indexMusic'));
  const thumbs = [
    'home',
    'filmroom',
    'meal',
    'welcome',
    'festival',
    'sleep',
    'morning',
    'away',
    'birthday',
  ].map(webp);
  const parts = {
    intent: intent + music + source('player/match.js'),
    css:
      source('player/style.css') +
      thumbs.map((s, i) => '.tile[data-theme="' + i + '"]{--thumb:url(' + s + ')}').join('\n'),
  };
  for (const n of ['film', 'holiday', 'tvpic', 'fabric']) parts[n] = webp(n);
  for (const n of ['icons', 'sound', 'ui', 'map', 'interact', 'data'])
    parts[n] = source('player/' + n + '.js');
  const frame = source('player/index.tpl').replace(/@@(\w+)@@/g, (s, k) => parts[k] ?? s);
  const tracks = builtinVoices(),
    express = builtinVoices(true);
  const bundle = [
    "'use strict';",
    'const PACK=' +
      json({
        online,
        frame,
        tracks,
        express,
        localTracks: overrides(local, 'audio', tracks),
        localExpress: overrides(local, 'dynamic', express),
        thumbs,
      }) +
      ';',
    'globalThis.qqFloors=' + json([null, webp('f1'), webp('f2')]) + ';',
    embed('catalog', { ...expose('gear systems'), baseRooms: 'rooms', baseScenes: 'scenes' }),
    intent,
    music,
    embed('space', expose('createRooms spacesReady updateFloors mountSpace getReferences renderSpace')),
    embed('quote', expose('calculate mountQuote')),
    source('player/icons.js'),
    source('player/match.js'),
    source('src/project.js'),
    embed('voice-presets', expose('resolveNarrationPreset')),
    source('src/voice.js'),
    source('src/app.js'),
  ].join('\n');
  new vm.Script(bundle, { filename: 'studio.js' });
  const css = ['studio', 'space', 'quote', 'voice'].map((n) => source('src/' + n + '.css')).join('\n');
  return source('src/studio.tpl')
    .replace('@@css@@', () => css)
    .replace('@@app@@', () => bundle.replace(/<\/script/gi, '<\\/script'));
}
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const local = process.argv.includes('--private');
  const out = file(local ? 'dist/studio-local.html' : 'dist/studio.html');
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, build(local));
  console.log('已构建', out);
}
