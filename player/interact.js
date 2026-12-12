// 现场与导出共用一个模拟器。仅在工作台的沙箱内回传已编排场景。
const liveIndex = scenes.length;
const saveButton = document.querySelector('.examples button:last-child');
const themes = ['回家', '观影', '用餐', '欢迎', '节日', '睡眠', '起床', '离家'];
function themeFor(s) {
  if (s.name.includes('生日')) return 8;
  if (s.name.includes('会客')) return 3;
  const i = themes.findIndex((x) => s.name.includes(x));
  return i >= 0 ? i : /庆祝|生日|浪漫|纪念/.test(s.name) ? 4 : /阅读|夜/.test(s.name) ? 5 : 0;
}
function captions(s) {
  const lines = [
    s.intro,
    '接下来，看看家里的变化。',
    ...s.steps.map((x) => rooms[x.room].name + ' · ' + x.brief),
  ];
  const times = [0, 0.38, 0.85];
  for (let i = 2; i < lines.length; i++) times.push(times.at(-1) + clamp(lines[i].length * 0.16, 3.3, 8));
  return { lines, duration: times.pop(), times };
}
function renderCards() {
  const cards = $('cards');
  cards.innerHTML = scenes
    .map(
      (s, i) =>
        '<button class="tile" data-theme="' +
        s.theme +
        '" aria-pressed="' +
        (i === S.scene) +
        '" data-scene="' +
        i +
        '">' +
        icon(s.icon, 26) +
        escapeHTML(s.name) +
        '模式' +
        waves +
        '</button>',
    )
    .join('');
  const tile = cards.querySelector('[aria-pressed=true]');
  if (tile)
    cards.scrollLeft = tile.offsetLeft - cards.offsetLeft - cards.clientWidth / 2 + tile.clientWidth / 2;
  saveButton.disabled = S.scene !== liveIndex || current().kept;
  const spoken = matchNarration(current(), rooms, edition.express);
  $('spoken').hidden = !spoken || !!track().src;
  if (meta.studio) parent.postMessage({ kind: 'focus', index: S.scene }, '*');
}
function attempt(input) {
  const { scene, warnings } = compileIntent(input, rooms, limits, {});
  $('feedback').textContent = warnings.join(' · ');
  if (!scene) {
    pause();
    say(warnings[0] || '请描述具体空间和动作');
    return;
  }
  if (scene.name === '生日' && scene.steps.some((s) => s.fx.fest))
    scene.intro = '今天的主角是寿星。灯光替你准备好惊喜，最想说的那句祝福，留给你。';
  if (scene.name === '会客') scene.intro = '亲友到家，迎接他们的灯光依次亮起。开门仍由主人决定。';
  scene.custom = true;
  scene.theme = themeFor(scene);
  scenes[liveIndex] = scene;
  narrations[liveIndex] = captions(scene);
  start(liveIndex);
  if (meta.studio) parent.postMessage({ kind: 'draft', scene }, '*');
  $('hint').textContent = scene.silent
    ? '本场静音'
    : '已编排 ' + scene.steps.length + ' 步 · 点击房间可查看设备';
}
$('spoken').onclick = () => {
  const selected = matchNarration(current(), rooms, edition.express);
  if (!selected) return;
  narrations[S.scene] = selected;
  S.voice = true;
  start(S.scene);
};
$('prompt').onsubmit = (e) => {
  e.preventDefault();
  attempt($('wish').value.trim());
};
for (const b of document.querySelectorAll('.examples button:not(:last-child)')) {
  b.onclick = () => {
    $('wish').value = b.textContent;
    attempt(b.textContent);
  };
}
saveButton.hidden = !meta.studio;
saveButton.onclick = () => {
  if (S.scene !== liveIndex) return;
  parent.postMessage({ kind: 'keep', scene: current() }, '*');
  saveButton.disabled = true;
  current().kept = true;
};
const songs = new Map();
const band = new Audio();
band.loop = true;
let activeSong = '',
  songTicket = 0;
function failMusic(error) {
  console.warn('无法播放配乐', error.name);
  if (S.volume) {
    mute();
    say('音频无法播放，已暂停配乐');
  }
}
function syncMusic() {
  const s = current(),
    entry = musicAt(s, S.step),
    key = s.key || 'live';
  const should = S.volume && S.playing && entry >= 0;
  if (!should || !songs.has(key)) {
    songTicket++;
    band.pause();
    activeSong = '';
    sound.sync(s.theme === 8 ? 4 : s.theme, S.step, should, Boolean(track().src && S.voice));
    return;
  }
  sound.stop();
  const t = ++songTicket;
  if (activeSong !== key) {
    band.pause();
    band.src = songs.get(key);
    activeSong = key;
  }
  const go = () => {
    if (t !== songTicket) return;
    if (!Number.isFinite(band.duration) || band.duration < 1) return failMusic(Error('曲目太短'));
    const pos = (S.time - track().times[entry + 2]) % band.duration;
    if (Math.abs(band.currentTime - pos) > 0.32) band.currentTime = pos;
    band.volume = S.voice && track().src ? 0.075 : 0.23;
    band.play().catch((err) => {
      if (t === songTicket) failMusic(err);
    });
  };
  band.onloadedmetadata = go;
  band.onerror = () => {
    if (t === songTicket) failMusic(Error('音频解码失败'));
  };
  if (band.readyState >= 1) go();
}
if (meta.studio)
  window.addEventListener('message', (e) => {
    if (e.source !== parent) return;
    const { kind, files, text, index } = e.data || {};
    if (kind === 'pause') pause();
    if (kind === 'scene') start(index);
    if (kind === 'say') {
      $('wish').value = text;
      attempt(text);
    }
    if (kind === 'songs') {
      band.pause();
      activeSong = '';
      for (const url of songs.values()) URL.revokeObjectURL(url);
      songs.clear();
      for (const [key, file] of files) if (file instanceof Blob) songs.set(key, URL.createObjectURL(file));
      syncMusic();
    }
    if (kind === 'kept') say('已收进本项目，可在「场景与设备」继续修改');
  });
