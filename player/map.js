const $ = (id) => document.getElementById(id);
const model = $('model'),
  view = $('view'),
  map = view.parentElement;
const S = {
  scene: 0,
  time: 0,
  step: -1,
  cue: 0,
  voice: true,
  playing: false,
  started: false,
  floor: 1,
  tags: true,
  volume: false,
};
const current = () => scenes[S.scene],
  stage = () => current().steps[S.step] || { room: '', actions: {} };
const zoom = { level: 1, x: 0, y: 0 };
let drag,
  dragged = false,
  pausedFx = [];
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const at = (x, y) => 'left:' + x / 15.36 + '%;top:' + y / 10.24 + '%';
function fit() {
  const w = view.clientWidth,
    h = view.clientHeight;
  const width = Math.min(w * 0.99, (h - (w < 620 ? 68 : 54)) * 1.82) * zoom.level;
  const dx = Math.max(0, (width - w) / 2),
    dy = Math.max(0, (width * 0.57 - h + 48) / 2);
  zoom.x = clamp(zoom.x, -dx, dx);
  zoom.y = clamp(zoom.y, -dy, dy);
  model.style.width = width + 'px';
  model.style.transform = 'translate(calc(-50% + ' + zoom.x + 'px),calc(-50% + ' + (zoom.y - 5) + 'px))';
  view.style.cursor = zoom.level > 1 ? 'grab' : 'default';
  view.style.touchAction = zoom.level > 1 ? 'none' : 'pan-y';
  $('minus').disabled = zoom.level <= 0.75;
  $('plus').disabled = zoom.level >= 2.25;
}
function resetView() {
  Object.assign(zoom, { level: 1, x: 0, y: 0 });
  fit();
}
$('reset').onclick = resetView;
for (const [id, d] of [
  ['minus', -0.25],
  ['plus', 0.25],
])
  $(id).onclick = () => {
    zoom.level = clamp(zoom.level + d, 0.75, 2.25);
    fit();
  };
// 标签尺寸随设备和字号变化。只让与当前信息重合的次要标签暂时隐去，房间仍可点击。
function spaceLabels() {
  const chosen = model.querySelector('.pin.current .tag'),
    pop = model.querySelector('.ping');
  if (!chosen && !pop) {
    model.querySelectorAll('.pin.covered').forEach((el) => el.classList.remove('covered'));
    return;
  }
  const occupied = [chosen, pop].filter(Boolean).map((n) => n.getBoundingClientRect());
  const changes = [...model.querySelectorAll('.pin')].map((el) => {
    const r = el.firstElementChild.getBoundingClientRect();
    const overlap = occupied.some(
      (s) => s.left < r.right + 4 && s.right > r.left - 4 && s.top < r.bottom + 6 && s.bottom > r.top - 6,
    );
    return [el, !el.classList.contains('current') && overlap];
  });
  changes.forEach(([el, hidden]) => el.classList.toggle('covered', hidden));
}
new ResizeObserver(() => {
  fit();
  spaceLabels();
}).observe(view);
// 由浏览器在完成布局后统一测量新提示，不在每句旁白触发时强制重排。
new ResizeObserver(spaceLabels).observe(model);
const markerLayout = new ResizeObserver(spaceLabels);
view.onpointerdown = (e) => {
  dragged = false;
  if (zoom.level > 1 && e.isPrimary && e.button === 0)
    drag = { x: e.clientX, y: e.clientY, a: zoom.x, b: zoom.y, id: e.pointerId };
};
view.onpointermove = (e) => {
  if (drag?.id !== e.pointerId) return;
  const x = e.clientX - drag.x,
    y = e.clientY - drag.y;
  if (Math.hypot(x, y) > 5 || drag.moved) {
    drag.moved = true;
    view.setPointerCapture(e.pointerId);
    zoom.x = drag.a + x;
    zoom.y = drag.b + y;
    fit();
  }
};
view.onpointerup = view.onpointercancel = (e) => {
  dragged = Boolean(drag?.moved);
  drag = null;
};
function mark(id, hover) {
  $('hit-' + id)?.classList.toggle('hover', hover);
  $('pin-' + id)?.classList.toggle('hover', hover);
}
function createFloor() {
  pausedFx = [];
  const f = S.floor;
  $('floor1').hidden = f !== 1;
  $('floor2').hidden = f !== 2;
  $('floors')
    .querySelectorAll('button')
    .forEach((b) => b.setAttribute('aria-pressed', Number(b.dataset.floor) === f));
  let effects = '',
    polygons = '',
    pins = '';
  for (const [id, r] of Object.entries(rooms)) {
    if (r.floor !== f) continue;
    let [x, y] = r.anchor;
    if (!meta.demo)
      effects += '<clipPath id="area-' + id + '"><polygon points="' + r.outline + '"/></clipPath>';
    const clip = meta.demo ? '' : ' clip-path="url(#area-' + id + ')"';
    effects +=
      '<g class="effect" id="fx-' +
      id +
      '"' +
      clip +
      '><polygon class="shade" points="' +
      r.outline +
      '" fill="#0b111e" opacity="0" filter="url(#soft)"/><polygon class="light" points="' +
      r.outline +
      '" fill="#ffb351" opacity="0" filter="url(#soft)"/><ellipse class="aura" cx="' +
      x +
      '" cy="' +
      y +
      '" rx="192" ry="159" fill="url(#gold)" opacity="0"/><ellipse class="mood" cx="' +
      x +
      '" cy="' +
      y +
      '" rx="259" ry="160" fill="url(#blush)" opacity="0"/>';
    if (r.mediaBox) {
      const [mx, my, mw, mh] = r.mediaBox;
      const projector = (r.type || id) === 'cinema';
      effects +=
        '<g transform="translate(' +
        mx +
        ' ' +
        my +
        ') scale(' +
        mw / (projector ? 187 : 151) +
        ' ' +
        mh / (projector ? 78 : 68) +
        ')"><use class="media" href="' +
        (projector ? '#film' : '#tvpic') +
        '" opacity="0"/><use class="media holly" href="#holiday" opacity="0"/></g>';
    }
    if (meta.demo && id === 'cinema')
      effects +=
        '<rect x="411" y="164" width="187" height="78" fill="#151413" opacity=".88"/><use class="media" href="#film" x="411" y="164" opacity="0"/>';
    if (meta.demo && id === 'living')
      effects +=
        '<use class="media" href="#tvpic" x="430" y="363" opacity="0"/><use class="media holly" href="#holiday" x="430" y="363" opacity="0"/>';
    if (r.windowBox) {
      const [u, v, w, h] = r.windowBox;
      effects += [u, u + w]
        .map(
          (a) =>
            '<rect class="curtain" fill="url(#linen)" x="' +
            a +
            '" y="' +
            v +
            '" height="' +
            h +
            '" width="0"/>',
        )
        .join('');
    }
    effects += '</g>';
    polygons +=
      '<polygon class="hit" id="hit-' +
      id +
      '" data-room="' +
      id +
      '" points="' +
      r.outline +
      '"><title>' +
      escapeHTML(r.name) +
      ' · 查看设备</title></polygon>';
    const minor = meta.demo && ['wc', 'utility'].includes(id);
    pins +=
      '<button data-room="' +
      id +
      '" aria-label="' +
      escapeHTML(r.name) +
      '，查看空间设备" id="pin-' +
      id +
      '" class="pin' +
      (minor ? ' minor' : '') +
      '" style="' +
      at(x, y) +
      '"><span class="tag">' +
      escapeHTML(r.name) +
      '</span></button>';
  }
  $('effects').innerHTML = effects;
  $('hotspots').innerHTML = polygons;
  $('markers').innerHTML = pins;
  for (const node of model.querySelectorAll('[data-room]')) {
    const id = node.dataset.room;
    node.onpointerenter = (e) => {
      if (e.pointerType !== 'touch') mark(id, true);
    };
    node.onpointerleave = () => mark(id, false);
    node.onclick = (e) => {
      if (!dragged || !e.detail) openSheet('house', id);
    };
  }
  fit();
}
function starting(id) {
  const base = { b: 65, k: 3200, cur: 100 };
  if (!S.started) return base;
  const theme = current().theme;
  const involved = current().steps.some((s) => s.room === id);
  if (!involved) return base;
  const local = current().steps.filter((s) => s.room === id);
  if ((theme === 0 || current().custom) && local.some((s) => s.fx.b > 20)) base.b = 11;
  if (theme === 1 || theme === 2 || theme === 5 || theme === 7)
    base.tv = local.some((s) => s.fx.tv === 0) ? 1 : 0;
  if (theme === 3 && ['entry', 'garden', 'stairs'].includes(id)) base.b = 15;
  if (theme === 3 && id === 'living') base.cur = 25;
  if (theme === 4 && local.some((s) => s.fx.b)) base.b = 40;
  if (theme === 6) {
    if (local.some((s) => s.fx.b)) base.b = 6;
    if (local.some((s) => s.fx.cur)) base.cur = 0;
  }
  return base;
}
function environment(through) {
  const env = Object.create(null);
  for (const id of Object.keys(rooms)) env[id] = starting(id);
  if (S.started)
    current()
      .steps.slice(0, through + 1)
      .forEach((s) => Object.assign(env[s.room], s.fx));
  return env;
}
function paint(through) {
  const states = environment(through);
  const active = through >= 0 ? stage().room : '';
  for (const [id, r] of Object.entries(rooms)) {
    if (r.floor !== S.floor) continue;
    const group = $('fx-' + id),
      fx = states[id],
      on = active === id;
    const set = (selector, n) => (group.querySelector(selector).style.opacity = n);
    set('.shade', Math.max(0, (65 - fx.b) * 0.0112));
    set('.light', fx.day ? 0.26 : Math.max(0, (fx.b - 56) * 0.0045) + (on && fx.b > 20 ? 0.09 : 0));
    group.querySelector('.light').style.fill =
      fx.k >= 3800 ? '#fff4e3' : fx.k <= 2600 ? '#ff832b' : '#ffbc62';
    set('.aura', on ? (fx.b > 15 ? 0.54 : 0.14) : 0);
    set('.mood', fx.fest ? 0.76 : 0);
    if ((r.type || id) === 'cinema' && group.querySelector('.media')) {
      set('.media', fx.movie ? 1 : 0);
    }
    if ((r.type || id) === 'living' && group.querySelector('.media')) {
      set('.media', fx.tv && !fx.fest ? 0.95 : 0);
      set('.holly', fx.tv && fx.fest ? 1 : 0);
    }
    if (r.windowBox) {
      const [u, v, w] = r.windowBox,
        portion = (w * (100 - fx.cur)) / 200;
      group.querySelectorAll('.curtain').forEach((a, i) => {
        a.setAttribute('x', i ? u + w - portion : u);
        a.setAttribute('width', portion + 0.05);
        a.style.opacity = fx.fabric === '纱' ? 0.55 : fx.b < 10 ? 0.34 : 0.91;
      });
    }
  }
}
function animateStep(seed = false, snap = false) {
  pausedFx = [];
  if (seed || snap) {
    $('effects').classList.add('instant');
    paint(snap ? S.step : S.step - 1);
    model.getBoundingClientRect();
    $('effects').classList.remove('instant');
  }
  if (!snap) paint(S.step);
  const step = stage(),
    id = step.room;
  model.classList.toggle('theater', meta.demo && current().theme === 1);
  model.querySelectorAll('.pin').forEach((node) => {
    const on = node.dataset.room === id,
      room = rooms[node.dataset.room];
    if (!on && !node.classList.contains('current')) return;
    node.classList.toggle('current', on);
    node.firstElementChild.innerHTML = (on ? icon(step.icon, 16) : '') + escapeHTML(room.name);
  });
  markerLayout.disconnect();
  model.querySelector('.ping')?.remove();
  if (S.started && id && rooms[id].floor === S.floor) {
    const r = rooms[id],
      fx = step.fx;
    const [x, y] = r.anchor;
    const badges = [];
    if (fx.t) badges.push(['temp', fx.t + '°C']);
    if (fx.status) badges.push([step.icon, fx.status]);
    if (fx.music && !fx.status) badges.push(['music', '音乐']);
    if (fx.b != null) badges.push(['bulb', fx.b + '%' + (fx.b && fx.k ? ' · ' + fx.k + 'K' : '')]);
    if (fx.cur != null) badges.push(['curtain', fx.cur ? '开度 ' + fx.cur + '%' : '已合帘']);
    const pop = document.createElement('div');
    pop.className = 'ping';
    // 1536 × 1024 的户型中向下偏移 62 个图面单位，小屏至少留出 26.37 像素。
    pop.style.cssText = at(clamp(x, 200, 1330), y);
    pop.style.top = 'calc(' + y / 10.24 + '% + max(' + 62 / 10.24 + '%, 26.37px))';
    if (meta.demo && id === 'cinema') pop.style.cssText = at(493, 345);
    if (meta.demo && id === 'garden') pop.style.left = 'max(11%, min(112px, 17%))';
    pop.innerHTML =
      badges
        .slice(0, 2)
        .map(
          ([key, name], i) =>
            '<span class="' +
            (i ? 'secondary' : 'primary') +
            '" style="display:inline-flex;gap:4px;align-items:center">' +
            icon(key, 14) +
            escapeHTML(name) +
            '</span>',
        )
        .join('') + (fx.music ? waves : '');
    $('markers').append(pop);
    markerLayout.observe(pop);
  } else spaceLabels();
}
function pauseEffects() {
  if (!S.started) return;
  pausedFx = $('effects')
    .getAnimations({ subtree: true })
    .filter((a) => a.playState === 'running');
  pausedFx.forEach((a) => a.pause());
}
function resumeEffects() {
  pausedFx.forEach((a) => {
    if (a.playState === 'paused') a.play();
  });
  pausedFx = [];
}
function floorTo(n) {
  if (n !== S.floor) {
    S.floor = n;
    resetView();
    createFloor();
    return true;
  }
  return false;
}
function syncTags() {
  map.classList.toggle('quiet', !S.tags);
  $('tags').setAttribute('aria-pressed', S.tags);
  $('tags').innerHTML = icon(S.tags ? 'eye' : 'hidden', 18) + '空间标签';
  $('tags').title = S.tags ? '隐藏空间标签' : '显示空间标签';
}
$('tags').onclick = () => {
  S.tags = !S.tags;
  syncTags();
  if (S.tags) spaceLabels();
};
$('floors').onclick = (e) => {
  const n = Number(e.target.closest('button')?.dataset.floor);
  if (n && n !== S.floor) {
    if (S.playing) pause();
    floorTo(n);
    animateStep(false, true);
  }
};
