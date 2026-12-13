const fmt = (n) => String(n).padStart(2, '0');
let last = 0,
  frame = 0,
  scrollFrame = 0,
  toastId;
const sheet = $('drawer');
function say(text) {
  $('message').textContent = text;
  clearTimeout(toastId);
  toastId = setTimeout(() => ($('message').textContent = ''), 2400);
}
function control(id, key, tip, size = 21) {
  const b = $(id);
  if (b.title === tip && b.firstElementChild) return;
  b.innerHTML = icon(key, size);
  b.title = tip;
  b.setAttribute('aria-label', tip);
}
function drawCopy() {
  const scene = current(),
    list = related(scene);
  $('subject').innerHTML = icon(scene.icon, 28) + escapeHTML(scene.name) + '模式';
  $('intro').textContent = scene.intro;
  $('hint').textContent = track().src ? '点击场景，听语音讲解' : '点击场景，体验联动';
  $('sceneList').innerHTML =
    icon('layers', 19) +
    '联动设备<span><b>' +
    kinds(list) +
    '</b> 种 · 共 <b>' +
    count(list) +
    '</b> 项</span>' +
    icon('next', 16);
  $('index').innerHTML = '<b>00</b> / ' + fmt(scene.steps.length);
  const floors = new Set(scene.steps.map((s) => rooms[s.room].floor));
  $('timeline').innerHTML = scene.steps
    .map((s, i) => {
      const r = rooms[s.room];
      return (
        '<button class="stop" data-index="' +
        i +
        '" title="跳至第 ' +
        (i + 1) +
        ' 步"><span class="node">' +
        icon(s.icon, 18) +
        icon('check', 18) +
        '</span><span class="stepcopy"><strong>' +
        escapeHTML(r.name) +
        (floors.size > 1 ? ' · ' + r.floor + 'F' : '') +
        waves +
        '</strong><small>' +
        escapeHTML(s.brief) +
        '</small></span></button>'
      );
    })
    .join('');
  renderCards();
  $('detailname').textContent = scene.name + '模式 · 联动明细';
  $('breakdown').innerHTML = scene.steps
    .map((s, i) => {
      const r = rooms[s.room];
      return (
        '<article class="part"><h3>' +
        icon(s.icon, 19) +
        fmt(i + 1) +
        '　' +
        r.floor +
        'F · ' +
        escapeHTML(r.name) +
        '</h3><p>' +
        escapeHTML(s.brief) +
        '</p><dl>' +
        Object.entries(s.actions)
          .map(
            ([key, action]) =>
              '<dt>' +
              gear[key][0] +
              '<b>' +
              r.items[key] +
              ' ' +
              gear[key][1] +
              '</b></dt><dd>' +
              escapeHTML(action) +
              '</dd>',
          )
          .join('') +
        '</dl></article>'
      );
    })
    .join('');
}
function progress() {
  $('seek').value = S.time;
  $('seek').style.setProperty('--pct', (S.time * 100) / duration + '%');
  const seconds = clock(S.time);
  if ($('elapsed').textContent !== seconds) $('elapsed').textContent = seconds;
}
function drawCaption() {
  const end = S.time >= duration;
  $('status').textContent = end
    ? '已完成'
    : !S.playing
      ? S.started
        ? '已暂停'
        : '待播放'
      : S.step < 0
        ? S.cue === 0
          ? '场景介绍'
          : '即将演示'
        : '演示中';
  $('intro').textContent = S.started && !end ? track().lines[S.cue] : current().intro;
}
function drawPanel() {
  const end = S.time >= duration;
  document.body.classList.toggle('running', S.playing);
  control(
    'play',
    S.playing ? 'pause' : 'play',
    S.playing ? '暂停演示' : end ? '再次播放' : S.started ? '继续演示' : '播放演示',
    20,
  );
  drawCaption();
  const early = S.step < 0;
  $('skip').hidden = !(early && S.started);
  $('index').hidden = !$('skip').hidden;
  $('index').firstElementChild.textContent = fmt(S.step + 1);
  const list = $('timeline');
  const stops = list.querySelectorAll('.stop');
  stops.forEach((b, i) => {
    const done = i < S.step || end,
      active = i === S.step;
    if (b.getAttribute('aria-current') === String(active) && b.classList.contains('done') === done) return;
    b.setAttribute('aria-current', active);
    b.classList.toggle('done', done);
    $('breakdown').children[i].classList.toggle('active', active);
  });
  const active = stops[S.step];
  cancelAnimationFrame(scrollFrame);
  if (active)
    scrollFrame = requestAnimationFrame(() => {
      const d = active.offsetTop - list.offsetTop;
      if (d < list.scrollTop || d + active.offsetHeight > list.scrollTop + list.clientHeight)
        list.scrollTop = d;
    });
  progress();
  try {
    syncMusic();
  } catch (err) {
    console.warn('声音播放受限', err);
    say('演示声音暂不可用，画面继续播放');
    mute();
  }
}
// 所有视觉状态均从当前音轨位置派生。只有音轨解码失败并由用户选择无声演示时才启用独立时钟。
const track = () => narrations[S.scene],
  narrator = $('narrator');
let duration = track().duration,
  runID = 0,
  fallback = false;
const clock = (t) => fmt(Math.floor(t / 60)) + ':' + fmt(Math.floor(t % 60));
function prepare() {
  duration = track().duration;
  fallback = !track().src;
  $('seek').max = duration;
  $('seek').step = 0.001;
  document.querySelector('.length').textContent = ' / ' + clock(duration);
  if (fallback) narrator.removeAttribute('src');
  else narrator.src = track().src;
  updateVoice();
  narrator.load();
}
function updateVoice() {
  narrator.muted = !S.voice;
  const b = $('voice');
  b.disabled = !track().src;
  if (b.disabled) {
    b.innerHTML = icon('panel', 17) + '<span>字幕</span>';
    b.title = b.ariaLabel = '本场使用同步字幕';
    b.setAttribute('aria-pressed', false);
    return;
  }
  b.innerHTML = icon(S.voice ? 'volume' : 'mute', 17) + '<span>旁白</span>';
  b.setAttribute('aria-pressed', S.voice);
  b.title = b.ariaLabel = S.voice ? '关闭语音讲解' : '开启语音讲解';
}
$('voice').onclick = () => {
  S.voice = !S.voice;
  updateVoice();
  sound.stop();
  syncMusic();
  if (fallback && S.voice) {
    const at = S.time;
    pause();
    prepare();
    jump(at);
    toggle();
  }
};
function updateMusic() {
  const b = $('audio');
  control('audio', 'music', S.volume ? '关闭演示配乐' : '开启演示配乐');
  b.setAttribute('aria-pressed', S.volume);
}
function showAt(t, snap = false) {
  S.time = clamp(t, 0, duration);
  const idx = track().times.reduce((a, b, i) => (S.time + 0.00001 >= b ? i : a), 0);
  const previous = S.cue;
  if (idx !== previous || snap) {
    S.cue = idx;
    S.step = Math.max(-1, idx - 2);
    // 开场到过渡句的房间状态相同。正常播放只换字幕，拖动和跳转仍完整恢复画面。
    if (!snap && previous === 0 && idx === 1) {
      drawCaption();
      progress();
      return;
    }
    if (zoom.level !== 1) resetView();
    const changed = floorTo(rooms[current().steps[Math.max(0, S.step)].room].floor);
    animateStep(changed, !S.started || snap || S.step < 0);
    drawPanel();
    return;
  }
  progress();
}
function finish() {
  cancelAnimationFrame(frame);
  S.playing = false;
  showAt(duration);
  drawPanel();
}
narrator.onended = () => {
  if (narrator.ended && !fallback) finish();
};
function tick(now) {
  if (!S.playing) return;
  if (fallback) {
    showAt(S.time + Math.max(0, now - last) / 1000);
    last = now;
    if (S.time >= duration) return finish();
  } else if (!narrator.seeking && narrator.readyState >= 2) showAt(narrator.currentTime);
  frame = requestAnimationFrame(tick);
}
function playFromHere() {
  const ticket = ++runID;
  S.playing = true;
  drawPanel();
  last = performance.now();
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(tick);
  if (fallback) return;
  narrator.play().catch((error) => {
    if (ticket !== runID || !S.playing) return;
    console.warn('旁白播放失败', error.name);
    pause();
    if (narrator.error || error.name === 'NotSupportedError') {
      fallback = true;
      S.voice = false;
      updateVoice();
      say('旁白无法解码，点播放可看无声演示，点旁白可重试');
    } else say('未能开始播放，请再点一次播放按钮');
  });
}
function start(i) {
  if (!scenes[i]) return;
  sound.stop();
  if (S.volume) sound.enable().catch(failMusic);
  ++runID;
  cancelAnimationFrame(frame);
  narrator.pause();
  Object.assign(S, { scene: i, cue: 0, step: -1, time: 0, playing: false, started: true });
  resetView();
  prepare();
  if (!floorTo(rooms[current().steps[0].room].floor)) createFloor();
  drawCopy();
  animateStep(false, true);
  playFromHere();
}
function pause() {
  if (!S.playing) return;
  ++runID;
  cancelAnimationFrame(frame);
  narrator.pause();
  S.playing = false;
  pauseEffects();
  drawPanel();
}
function toggle() {
  if (S.playing) return pause();
  if (!S.started || S.time >= duration - 0.001) return start(S.scene);
  if (floorTo(rooms[current().steps[Math.max(0, S.step)].room].floor)) animateStep(false, true);
  else resumeEffects();
  playFromHere();
}
function jump(t) {
  sound.stop();
  S.started = true;
  const dest = clamp(t, 0, duration);
  if (dest >= duration - 0.001) {
    pause();
    t = duration;
  }
  if (!fallback) narrator.currentTime = clamp(t, 0, duration);
  showAt(t, true);
  last = performance.now();
}
$('skip').onclick = () => jump(track().times[2]);
$('play').onclick = toggle;
$('replay').onclick = () => start(S.scene);
$('seek').oninput = (e) => jump(Number(e.target.value));
$('timeline').onclick = (e) => {
  const node = e.target.closest('[data-index]');
  if (node) jump(track().times[Number(node.dataset.index) + 2]);
};
$('cards').onclick = (e) => {
  const node = e.target.closest('[data-scene]');
  if (node) start(Number(node.dataset.scene));
};
function mute() {
  sound.disable();
  S.volume = false;
  band.pause();
  songTicket++;
  updateMusic();
}
$('audio').onclick = async () => {
  if (S.volume) return mute();
  $('audio').disabled = true;
  try {
    await sound.enable();
    S.volume = true;
    updateMusic();
    syncMusic();
    if (!S.playing) say('配乐已开启，播放场景时响起');
  } catch (err) {
    console.warn('演示配乐不可用', err);
    mute();
    say('当前环境无法启用配乐');
  } finally {
    $('audio').disabled = false;
  }
};
function screenMode() {
  control(
    'full',
    document.fullscreenElement ? 'small' : 'full',
    document.fullscreenElement ? '退出全屏' : '全屏演示',
  );
}
$('full').onclick = async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else {
      await document.documentElement.requestFullscreen();
      window.scrollTo(0, 0);
    }
  } catch (err) {
    console.warn('无法切换全屏', err);
    say('此窗口不支持全屏，可使用浏览器投屏');
  }
};
document.onfullscreenchange = screenMode;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pause();
});
document.addEventListener('keydown', (e) => {
  if (
    sheet.open ||
    e.altKey ||
    e.metaKey ||
    e.ctrlKey ||
    ['INPUT', 'SELECT', 'TEXTAREA'].includes(e.target.tagName)
  )
    return;
  if (e.code === 'Space' && !e.repeat && e.target.tagName !== 'BUTTON') {
    e.preventDefault();
    toggle();
  }
  if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
    e.preventDefault();
    jump(track().times[clamp(S.cue + (e.key === 'ArrowRight' ? 1 : -1), 0, track().times.length - 1)]);
  }
  if (/^[1-8]$/.test(e.key) && !e.repeat) start(Number(e.key) - 1);
});
// 明细和导出使用同一组筛选条件，按楼层、房间与设备键计数。
let scope = 'house',
  shown = [],
  grouped = [];
function totalsByKey(list) {
  return Object.keys(gear)
    .map((key) => {
      const matches = list.filter((r) => r.key === key);
      if (!matches.length) return null;
      const [name, unit, g] = gear[key];
      return {
        name,
        unit,
        system: systems[g],
        total: count(matches),
        where: matches.map((r) => r.floor + 'F ' + r.room + ' × ' + r.n).join('、'),
      };
    })
    .filter(Boolean);
}
const notesFor = (r) =>
  current()
    .steps.flatMap((s, i) => (involves(s, r) ? ['第' + (i + 1) + '步 · ' + s.actions[r.key]] : []))
    .join('。');
function filterList() {
  const room = $('room').value,
    sys = $('system').value,
    q = $('search').value.trim().toLowerCase();
  const sum = scope === 'sum',
    list = scope === 'scene' ? related(current()) : rows;
  shown = list.filter(
    (r) =>
      (!room || room === r.id || room === String(r.floor)) &&
      (!sys || sys === systems[r.group]) &&
      (!q || [r.name, systems[r.group], r.room].join(' ').toLowerCase().includes(q)),
  );
  grouped = totalsByKey(shown);
  const z = rooms[room];
  $('sheetname').textContent = sum
    ? '设备数量汇总'
    : scope === 'scene'
      ? current().name + '模式 · 联动设备'
      : z
        ? z.floor + 'F · ' + z.name + '  ' + (z.area ? z.area + '㎡' : '室外附属')
        : '全屋设备清单';
  $('tabs')
    .querySelectorAll('button')
    .forEach((b) => b.setAttribute('aria-pressed', b.dataset.scope === scope));
  const ids = new Set(shown.map((r) => r.id));
  $('totals').innerHTML =
    '<b>' + ids.size + '</b> 个空间　<b>' + kinds(shown) + '</b> 种设备　共 <b>' + count(shown) + '</b> 项';
  $('results').innerHTML = shown.length
    ? '<table><thead><tr><th>所在空间</th><th>设备名称</th><th>数量</th><th>' +
      escapeHTML(current().name) +
      '模式动作</th></tr></thead><tbody>' +
      shown
        .map(
          (r) =>
            '<tr class="' +
            (involves(stage(), r) ? 'now' : '') +
            '"><td>' +
            escapeHTML(r.room) +
            '<small>' +
            r.floor +
            'F</small></td><td>' +
            escapeHTML(r.name) +
            '<small>' +
            systems[r.group] +
            '</small></td><td>' +
            r.n +
            ' ' +
            r.unit +
            '</td><td>' +
            escapeHTML(notesFor(r) || '—') +
            '</td></tr>',
        )
        .join('') +
      '</tbody></table>'
    : '<p>暂无匹配设备，请调整筛选条件。</p>';
  if (sum && shown.length)
    $('results').innerHTML =
      '<table><thead><tr><th>系统</th><th>设备名称</th><th>合计</th><th>各空间数量</th></tr></thead><tbody>' +
      grouped
        .map(
          (g) =>
            '<tr><td>' +
            g.system +
            '</td><td>' +
            g.name +
            '</td><td>' +
            g.total +
            ' ' +
            g.unit +
            '</td><td>' +
            escapeHTML(g.where) +
            '</td></tr>',
        )
        .join('') +
      '</tbody></table>';
  $('results').scrollTop = 0;
  $('explain').textContent =
    '报价参考 · ' +
    (scope === 'scene'
      ? '本场设备按房间去重，同一设备参与多场时只采购一次。'
      : '统计包含灯带回路、单件与成套设备，室外附属空间另列。') +
    ' 导出保留原单位，实际用量与价格以现场复尺和选型为准。';
  $('export').disabled = !shown.length;
  $('downloadMsg').textContent = '';
}
function resetFilters(room = '') {
  $('room').value = room;
  $('system').value = '';
  $('search').value = '';
  filterList();
}
function openSheet(type, room = '') {
  pause();
  scope = type;
  resetFilters(room);
  if (!sheet.open) sheet.showModal();
}
$('tabs').onclick = (e) => {
  const b = e.target.closest('[data-scope]');
  if (b) {
    scope = b.dataset.scope;
    resetFilters();
  }
};
$('clear').onclick = () => resetFilters();
$('room').onchange = $('system').onchange = $('search').oninput = filterList;
$('close').onclick = () => sheet.close();
sheet.onclick = (e) => {
  if (e.target === sheet) sheet.close();
};
$('all').onclick = () => openSheet('house');
$('quote').onclick = () => openSheet('sum');
$('sceneList').onclick = () => openSheet('scene');
$('export').onclick = () => {
  let url;
  try {
    const sum = scope === 'sum',
      name = sum ? '设备汇总' : scope === 'house' ? '全屋设备' : current().name + '模式设备';
    const fields = sum
      ? ['系统', '设备名称', '数量', '单位', '所在空间与数量', '参考单价（元）', '备注']
      : [
          '楼层',
          '空间',
          '系统',
          '设备名称',
          '数量',
          '单位',
          '参与场景',
          current().name + '模式动作',
          '参考单价（元）',
          '备注',
        ];
    const matrix = sum
      ? grouped.map((g) => [g.system, g.name, g.total, g.unit, g.where, '', '模拟数量，待复尺'])
      : shown.map((r) => [
          r.floor + 'F',
          r.room,
          systems[r.group],
          r.name,
          r.n,
          r.unit,
          scenes
            .filter((c) => c.steps.some((s) => involves(s, r)))
            .map((c) => c.name)
            .join('、'),
          notesFor(r),
          '',
          '模拟数量，待复尺',
        ]);
    const csv = [fields, ...matrix]
      .map((line) =>
        line
          .map(
            (v) =>
              '"' +
              String(v)
                .replace(/^(?=\s*[=+@-])/, "'")
                .replaceAll('"', '""') +
              '"',
          )
          .join(','),
      )
      .join('\r\n');
    url = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = '千千智能家-' + name + '-' + matrix.length + '行.csv';
    document.body.append(a);
    a.click();
    a.remove();
    $('downloadMsg').textContent = '已发起下载 · ' + matrix.length + (sum ? ' 条设备汇总' : ' 条逐房记录');
  } catch (err) {
    console.warn('导出失败', err);
    $('downloadMsg').textContent = '导出失败，请在本地浏览器中重试。';
  } finally {
    if (url) setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
};
function boot() {
  document.querySelectorAll('[data-ico]').forEach((b) => (b.innerHTML = icon(b.dataset.ico)));
  $('floors').hidden = meta.floors === 1;
  $('floor2').onerror = null;
  S.floor = rooms[current().steps[0].room].floor;
  $('room').innerHTML =
    '<option value="">所有空间</option>' +
    [1, 2]
      .slice(0, meta.floors)
      .map(
        (f) =>
          '<option value="' +
          f +
          '">' +
          f +
          'F · 整层</option>' +
          Object.entries(rooms)
            .filter(([, r]) => r.floor === f)
            .map(([id, r]) => '<option value="' + id + '">' + f + 'F · ' + escapeHTML(r.name) + '</option>')
            .join(''),
      )
      .join('');
  $('system').innerHTML =
    '<option value="">所有系统</option>' + systems.map((s) => '<option>' + s + '</option>').join('');
  for (const img of document.images) {
    const failed = () => say('户型图载入失败，请检查文件是否完整');
    img.onerror = failed;
    if (img.complete && !img.naturalWidth) failed();
  }
  prepare();
  updateVoice();
  S.volume = meta.music;
  updateMusic();
  screenMode();
  syncTags();
  createFloor();
  drawCopy();
  animateStep(false, true);
  drawPanel();
}
boot();
