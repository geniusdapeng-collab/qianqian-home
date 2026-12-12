// 户型、热区和软装共享一套投影。box 是归一化标定，播放器字段由它派生。
const W = 1536,
  H = 1024;
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
const layers = (count) => (Number(count) === 2 ? [1, 2] : [1]);
const entriesOn = (p, floor) => Object.entries(p.rooms).filter(([, r]) => r.floor === floor);
const pixels = (r) => r.box.map((v, i) => Math.round(v * (i % 2 ? H : W)));
const measure = (b) => b[2] * b[3];
const safeColor = (s) => /^#[0-9a-f]{6}$/i.test(s);
const styles = {
  原木自然: ['#5f3924', '#b68658', '#ffdda7'],
  现代极简: ['#34434c', '#949492', '#e2f3fb'],
  法式奶油: ['#91665a', '#e2b598', '#fff1d7'],
  意式轻奢: ['#302635', '#7c655e', '#ffcb87'],
  东方雅韵: ['#303b31', '#939565', '#efd4a1'],
};
const defaultStyle = '原木自然';

// 在原始素材中按墙面、家具、地面截取室内软装，不使用客户底图的任何像素。
const atlas = {
  entry: [1, 743, 479, 214, 365],
  living: [1, 288, 344, 405, 346],
  dining: [1, 1025, 423, 397, 264],
  kitchen: [1, 1073, 170, 319, 233],
  cinema: [1, 305, 152, 383, 178],
  garden: [1, 92, 361, 105, 326],
  stairs: [1, 718, 164, 125, 252],
  wc: [1, 862, 168, 85, 221],
  utility: [1, 973, 171, 67, 222],
  master: [2, 121, 367, 399, 371],
  closet: [2, 173, 128, 227, 220],
  bath: [2, 450, 118, 222, 191],
  landing: [2, 697, 127, 340, 307],
  guest: [2, 1078, 115, 320, 278],
  child: [2, 1114, 410, 298, 317],
  study: [2, 566, 471, 470, 243],
  balcony: [2, 570, 743, 461, 139],
};
const screen = { living: [430, 363, 151, 68], cinema: [411, 164, 187, 78] };
const doors = new Set(['living', 'dining', 'child', 'guest', 'master', 'study', 'kitchen']);

// 光照窗帘与影视动画也要使用同一裁切矩阵，不能沿用别墅坐标。
function projection(r) {
  const [x, y, w, h] = pixels(r);
  const edge = clamp(Math.round(Math.min(w, h) * 0.031), 2, 8);
  const frame = [x + edge, y + edge, w - 2 * edge, h - 2 * edge];
  let [dx, dy, dw, dh] = frame;
  let [asset, sx, sy, sw, sh] = atlas[r.type];
  if (r.type === 'stairs' && dw > dh * 1.5) {
    [asset, sx, sy, sw, sh] = [2, 549, 365, 489, 80];
  }
  // 适度裁侧边，限制对床、沙发等中心物件的横向拉伸。
  const ratio = dw / dh;
  const cw = Math.min(sw, Math.max(sw * 0.63, sh * ratio * 1.12));
  const ch = Math.min(sh, Math.max(sh * (screen[r.type] ? 0.88 : 0.66), (sw / ratio) * 1.12));
  sx += (sw - cw) * 0.5;
  sy += (sh - ch) * (screen[r.type] ? 0 : 0.48);
  if (r.type !== 'stairs') {
    // 狭长房间用地面或侧墙补足余量，避免家具被强行拉成扁平形状。
    const width = Math.max(1, Math.round(((dh * cw) / ch) * 1.25));
    if (dw > width) {
      dx += Math.floor((dw - width) / 2);
      dw = width;
    }
    dh = Math.max(1, Math.min(dh, Math.round(((dw * ch) / cw) * 1.22)));
  }
  return { asset, sx, sy, sw: cw, sh: ch, dx, dy, dw, dh, frame };
}

function place(r, [x, y, w, h]) {
  x = clamp(Math.round(x), 0, W - 36);
  y = clamp(Math.round(y), 0, H - 36);
  w = clamp(Math.round(w), 36, W - x);
  h = clamp(Math.round(h), 36, H - y);
  r.box = [x / W, y / H, w / W, h / H];
  r.anchor = [Math.round(x + w * 0.5), Math.round(y + h * (screen[r.type] ? 0.65 : 0.56))];
  r.outline = [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ].join(' ');
  const { sx, sy, sw, sh, dx, dy, dw, dh, frame } = projection(r);
  delete r.mediaBox;
  delete r.windowBox;
  if (screen[r.type]) {
    const [u, v, a, b] = screen[r.type];
    r.mediaBox = [dx + ((u - sx) * dw) / sw, dy + ((v - sy) * dh) / sh, (a * dw) / sw, (b * dh) / sh].map(
      Math.round,
    );
  }
  if (doors.has(r.type)) {
    const height = Math.max(5, Math.round(frame[3] * 0.19));
    r.windowBox = [Math.round(dx + 0.09 * dw), dy + frame[3] - height, Math.round(dw * 0.82), height];
  }
  return r;
}

function build(base, type, floor, box, area, name) {
  if (!Object.hasOwn(atlas, type) || !base[type]) throw Error('房间类型无效，请重新选择');
  return place({ type, floor, name: name || base[type].name, area, items: { ...base[type].items } }, box);
}

const layout = {
  1: [
    ['living', 538, 535, 546, 374],
    ['dining', 538, 115, 470, 335],
    ['entry', 1084, 535, 207, 374],
    ['kitchen', 1008, 115, 425, 335],
    ['master', 103, 115, 435, 335],
    ['child', 103, 535, 435, 374],
    ['wc', 1291, 535, 142, 374],
    ['stairs', 103, 450, 1330, 85, '走廊'],
  ],
  2: [
    ['study', 565, 520, 508, 296],
    ['guest', 103, 115, 462, 405],
    ['landing', 565, 115, 508, 405],
    ['closet', 1073, 115, 360, 405],
    ['bath', 103, 520, 462, 296],
    ['balcony', 565, 816, 508, 93],
    ['cinema', 1073, 520, 360, 296],
  ],
};

// 只有初始示意布局按占比分配暂估面积，手动修订后不再覆盖设计师的数字。
export function createRooms(baseRooms, floors = 1, area = 120) {
  const specs = layers(floors).flatMap((f) => layout[f].map((s) => [f, ...s]));
  const size = Number(area) > 0 && Number.isFinite(+area) ? +area : 120;
  const sum = specs.reduce((a, [, type, , , w, h]) => a + (type === 'balcony' ? 0 : w * h), 0);
  const result = {};
  for (const [floor, type, x, y, w, h, label] of specs) {
    const sqm = type === 'balcony' ? 0 : Math.round(((size * w * h) / sum) * 10) / 10;
    const r = (result[type] = build(baseRooms, type, floor, [x, y, w, h], sqm, label));
    // 主机、网关集中在入口。按居住面积缩减样板点位，后续可逐项核量。
    for (const k of ['spot', 'foot', 'line', 'panel', 'ac']) {
      if (r.items[k] > 1 && baseRooms[type].area > 0)
        r.items[k] = clamp(Math.ceil((r.items[k] * sqm) / baseRooms[type].area), 1, r.items[k]);
    }
  }
  result.entry.items.host = result.entry.items.hub = 1;
  delete result.landing?.items.hub;
  return result;
}

function uniqueKey(rooms, type) {
  if (!Object.hasOwn(rooms, type)) return type;
  let n = 2;
  while (Object.hasOwn(rooms, type + '_' + n)) n++;
  return type + '_' + n;
}

export function updateFloors(p, baseRooms, floors) {
  const count = layers(floors).length;
  const previous = layers(p.profile.floors).length;
  const defaults = !p.demo && previous !== count && createRooms(baseRooms, count, p.profile.area);
  if (count === 1) {
    for (const [key] of entriesOn(p, 2)) delete p.rooms[key];
    if (p.space?.plans) delete p.space.plans[2];
    if (p.space?.estimates) delete p.space.estimates[2];
    if (p.space?.touched) delete p.space.touched[2];
  } else if (!entriesOn(p, 2).length) {
    const layout = p.demo ? baseRooms : defaults || createRooms(baseRooms, 2, p.profile.area);
    for (const [k, r] of Object.entries(layout)) {
      if (r.floor === 2) p.rooms[uniqueKey(p.rooms, k)] = structuredClone(r);
    }
  }
  if (defaults && !p.space?.touched?.[1] && !p.space?.plans?.[1]) {
    const old = createRooms(baseRooms, previous, p.profile.area);
    for (const [id, r] of entriesOn(p, 1)) {
      if (old[id]?.area === r.area && defaults[id]) r.area = defaults[id].area;
    }
  }
  p.profile.floors = count;
}

function intersects(a, b) {
  return a[0] < b[0] + b[2] && a[0] + a[2] > b[0] && a[1] < b[1] + b[3] && a[1] + a[3] > b[1];
}

function validRect(b) {
  return (
    Array.isArray(b) &&
    b.length === 4 &&
    b.every(Number.isFinite) &&
    b[0] >= 0 &&
    b[1] >= 0 &&
    b[2] >= 36 &&
    b[3] >= 36 &&
    b[0] + b[2] <= W &&
    b[1] + b[3] <= H
  );
}

export function spacesReady(p) {
  if (!p?.rooms || !p.profile || ![1, 2].includes(Number(p.profile.floors))) return false;
  const levels = layers(p.profile.floors);
  if (Object.values(p.rooms).some((r) => !levels.includes(r?.floor))) return false;
  return levels.every((f) => {
    const rooms = entriesOn(p, f);
    return (
      rooms.length > 0 &&
      rooms.length <= 20 &&
      rooms.every(([id, r], i) => {
        if (typeof r.name !== 'string' || !r.name.trim() || !Object.hasOwn(atlas, r.type || id)) return false;
        if (p.demo) return !!r.outline && Array.isArray(r.anchor);
        return (
          Object.hasOwn(atlas, r.type) &&
          Array.isArray(r.box) &&
          r.box.every(Number.isFinite) &&
          validRect(pixels(r)) &&
          !rooms.slice(0, i).some(([, s]) => intersects(pixels(r), pixels(s)))
        );
      })
    );
  });
}

function surface(w = W, h = H) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw Error('浏览器无法分配画布，请关闭其他占用内存的标签页再试');
  ctx.imageSmoothingQuality = 'high';
  return ctx;
}

const copies = new Map();
async function source(which) {
  if (copies.has(which)) return copies.get(which);
  const response = await fetch(globalThis.qqFloors?.[which] || '/assets/f' + which + '.webp');
  if (!response.ok) throw Error('软装素材 ' + which + ' 载入失败，请重试');
  const img = await createImageBitmap(await response.blob());
  if (img.width !== W || img.height !== H) {
    img.close();
    throw Error('软装素材尺寸与标定不符，请检查本地安装');
  }
  copies.set(which, img);
  return img;
}

function gradient(ctx, x, y, u, v, ...colors) {
  const fill = ctx.createLinearGradient(x, y, u, v);
  colors.forEach((s, i) => fill.addColorStop(i / (colors.length - 1), s));
  return fill;
}

function fill(ctx, style, x, y, w, h) {
  ctx.fillStyle = style;
  ctx.fillRect(x, y, w, h);
}

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const hex = (color) =>
  '#' +
  color
    .map((n) =>
      Math.round(clamp(n, 0, 255))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('');
const mix = (a, b, t) => a.map((n, i) => n * (1 - t) + b[i] * t);
const value = ([r, g, b]) => r * 0.299 + g * 0.587 + b * 0.114;
function palette(p) {
  const colors = Object.hasOwn(styles, p.style) ? styles[p.style] : styles[defaultStyle];
  const ref = p.space?.colors;
  const k =
    Array.isArray(ref) && ref.length === 3 && ref.every(safeColor)
      ? clamp(Number(p.space.strength ?? 65), 0, 100) / 100
      : 0;
  return colors.map((s, i) => (k ? mix(rgb(s), rgb(ref[i]), k) : rgb(s)));
}

// 分别映射墙木阴影、中间调织物与灯具高光，保留原像素中的纹理和反射。
function applyMaterial(ctx, p, x, y, w, h) {
  const colors = palette(p);
  if (p.style === defaultStyle && (!p.space?.colors?.length || p.space.strength === 0)) return;
  const knots = [0, 65, 145, 220, 255];
  // 单色图仍应保留家具的明暗关系。
  const ramps = [
    [0, 0, 0],
    ...colors.map((color, i) => {
      const lum = value(color),
        desired = knots[i + 1];
      const delta = clamp(lum, desired - 39, desired + 39) - lum;
      return color.map((c) => clamp(c + delta, 0, 255));
    }),
    [255, 251, 242],
  ];
  const lut = Array.from({ length: 256 }, (_, n) => {
    const k = knots.findIndex((v, i) => i > 0 && n <= v);
    return mix(ramps[k - 1], ramps[k], (n - knots[k - 1]) / (knots[k] - knots[k - 1]));
  });
  const patch = ctx.getImageData(x, y, w, h),
    data = patch.data;
  const opacity = p.style === '现代极简' ? 0.86 : 0.74;
  for (let i = 0; i < data.length; i += 4) {
    const lum = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
    const mapped = lut[lum];
    for (let j = 0; j < 3; j++) data[i + j] += opacity * (mapped[j] - data[i + j]);
  }
  ctx.putImageData(patch, x, y);
}

function foundation(ctx, r, wood) {
  const [x, y, w, h] = pixels(r);
  ctx.save();
  ctx.shadowColor = '#000c';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 19;
  fill(ctx, '#16100e', x - 3, y - 3, w + 6, h + 18);
  ctx.restore();
  fill(ctx, gradient(ctx, x, y + h, x, y + h + 19, wood, '#44332a', '#211b17'), x - 3, y + h, w + 6, 17);
}

function furnish(ctx, r, p, sheet) {
  const { sx, sy, sw, sh, dx: u, dy: v, dw: a, dh: b, frame } = projection(r);
  const [dx, dy, dw, dh] = frame;
  const [x, y, w, h] = pixels(r);
  const [dark, mid, light] = palette(p).map(hex);
  // 墙帽、暖色收边、顶面反光和向室内投下的阴影分别绘制。
  fill(ctx, gradient(ctx, x, y, x + w, y + h, dark, mid, dark), x, y, w, h);
  fill(ctx, '#160c0740', x, y, w, h);
  if (b < dh) {
    // 连续铺地保留近处的可走动区域，纹理取自同一套素材。
    const grain = projectionFloor(sheet);
    const strip = Math.max(18, Math.round(a * 0.24));
    for (let i = b; i < dh; i += strip) {
      const length = Math.min(dh - i, strip);
      ctx.drawImage(sheet, ...grain, dx, dy + i, dw, length);
      fill(ctx, '#21171040', dx, dy + i, dw, 1);
    }
  }
  if (a < dw) {
    // 宽开间延续两侧木饰面和竖向分缝，保留家具中心区的真实比例。
    for (const [left, width] of [
      [dx, u - dx],
      [u + a, dx + dw - u - a],
    ]) {
      if (width <= 0) continue;
      const cuts = Math.max(1, Math.round(width / Math.max(14, dh * 0.16)));
      for (let i = 0; i < cuts; i++) {
        const at = left + Math.round((width * i) / cuts),
          size = left + Math.round((width * (i + 1)) / cuts) - at;
        const wood = sheet === copies.get(1) ? [799, 648, 82, 127] : [934, 135, 36, 99];
        ctx.drawImage(sheet, ...wood, at, dy, size, dh);
        fill(ctx, '#100d0966', at, dy, 1, dh);
      }
      fill(
        ctx,
        gradient(ctx, left, dy, left, dy + dh, '#100e0ca1', '#ffedc006', '#100c08aa'),
        left,
        dy,
        width,
        dh,
      );
    }
  }
  ctx.drawImage(sheet, sx, sy, sw, sh, u, v, a, b);
  applyMaterial(ctx, p, dx, dy, dw, dh);
  if (r.mediaBox) fill(ctx, '#111213', ...r.mediaBox);
  ctx.save();
  ctx.beginPath();
  ctx.rect(dx, dy, dw, dh);
  ctx.clip();
  const q = Math.min(dw, dh) * 0.12;
  fill(ctx, gradient(ctx, dx, dy, dx, dy + q, '#100a09a0', '#1a0e0900'), dx, dy, dw, q);
  fill(ctx, gradient(ctx, dx, dy, dx + q, dy, '#170f0a96', '#11060100'), dx, dy, q, dh);
  fill(ctx, gradient(ctx, dx + dw, dy, dx + dw - q, dy, '#120d0b82', '#11060100'), dx + dw - q, dy, q, dh);
  fill(ctx, gradient(ctx, dx, dy + dh, dx, dy + dh - q, '#0b060474', '#17090600'), dx, dy + dh - q, dw, q);
  if (r.windowBox) {
    const [a, b, c, d] = r.windowBox;
    fill(ctx, gradient(ctx, a, b, a + c, b + d, '#cadceb52', '#a8d0db10', '#93867354'), a, b, c, d);
    for (const frac of [0, 0.5, 1]) fill(ctx, '#241c17cf', a + c * frac - 1, b, 2, d);
    fill(ctx, '#edd1ae99', a, b - 1, c, 1);
    fill(ctx, '#170e0cce', a, b, c, 3);
    fill(ctx, '#261e19ca', a, b + d - 3, c, 3);
  }
  ctx.shadowColor = light;
  ctx.shadowBlur = 9;
  if (!['garden', 'balcony', 'cinema'].includes(r.type)) {
    fill(ctx, light + 'da', dx + 0.09 * dw, dy + 2, dw * 0.82, Math.min(2, dh * 0.011));
  }
  ctx.restore();
  fill(ctx, '#ffefd956', x, y, w, 1.2);
  fill(ctx, '#1007058d', x, y + h - 2, w, 2);
  fill(ctx, '#18110e69', x + w - 1, y, 1, h);
}

function projectionFloor(sheet) {
  return sheet === copies.get(1) ? [976, 471, 118, 72] : [578, 366, 121, 76];
}

async function project(p, floor) {
  const rooms = entriesOn(p, floor).map(([, r]) => r);
  const ctx = surface();
  if (p.demo) {
    ctx.drawImage(await source(floor), 0, 0);
    applyMaterial(ctx, p, 0, 0, W, H);
  } else {
    const assets = [...new Set(rooms.map((r) => projection(r).asset))];
    await Promise.all(assets.map(source));
    const studio = ctx.createRadialGradient(768, 512, 30, 768, 512, 830);
    studio.addColorStop(0, '#60483a');
    studio.addColorStop(1, '#131415');
    fill(ctx, studio, 0, 0, W, H);
    rooms.sort((a, b) => a.box[1] - b.box[1]);
    const wood = hex(palette(p)[0]);
    for (const r of rooms) foundation(ctx, r, wood);
    for (const r of rooms) furnish(ctx, r, p, copies.get(projection(r).asset));
  }
  return ctx.canvas.toDataURL('image/webp', 0.93);
}

export async function renderSpace(p) {
  if (!spacesReady(p)) throw Error('请先为每层标定有效的房间范围');
  const snapshot = {
    demo: p.demo,
    style: p.style,
    space: { colors: p.space?.colors, strength: p.space?.strength },
    rooms: structuredClone(p.rooms),
  };
  const out = [];
  for (const f of layers(p.profile.floors)) out.push(await project(snapshot, f));
  return out;
}

// 模型只接收无文字轮廓、色卡，永不复制带地址的原图或视频帧。
export function getReferences(p, floor = 1) {
  const ctx = surface(768, 512);
  fill(ctx, 'white', 0, 0, 768, 512);
  ctx.scale(0.5, 0.5);
  ctx.lineWidth = 5;
  ctx.strokeStyle = '#272722';
  for (const [, r] of entriesOn(p, floor)) {
    ctx.beginPath();
    for (const pair of r.outline.split(/\s+/)) ctx.lineTo(...pair.split(',').map(Number));
    ctx.closePath();
    ctx.stroke();
  }
  const out = [ctx.canvas.toDataURL('image/jpeg', 0.9)];
  if (p.space?.colors?.length === 3) {
    const tile = surface(600, 300);
    palette(p).forEach((color, i) => fill(tile, hex(color), 200 * i, 0, 200, 300));
    out.push(tile.canvas.toDataURL('image/jpeg', 0.9));
  }
  return out;
}

// 在 4:1 采样网格里分离长墙线。闭合间隔仅作为候选，门洞、弧形、文字均可能影响结果。
function estimate(plan) {
  const w = W / 4,
    h = H / 4;
  const data = plan.getContext('2d').getImageData(0, 0, W, H).data;
  const ink = new Uint8Array(w * h),
    wall = new Uint8Array(w * h);
  // 网格池化优先保留细墙线。直接缩成缩略图会把单像素线平均成白色。
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = 4 * (x + y * W);
      if (data[i] + data[i + 1] + data[i + 2] < 660) ink[(x >> 2) + (y >> 2) * w]++;
    }
  for (let i = 0; i < ink.length; i++) ink[i] = ink[i] >= 3;
  function trace(lines, count, step, stride) {
    for (let k = 0; k < lines; k++) {
      let start = -1,
        end = -1,
        previous = -1;
      for (let j = 0; j <= count + 2; j++) {
        if (j < count && ink[k * stride + j * step]) {
          if (start < 0) start = j;
          end = j;
        } else if (start >= 0 && j - end > 2) {
          if (end - start >= 12) {
            // 两侧均为连续长线段时，试着跨过门洞。不把单个文字笔画当作墙。
            const from = previous >= 0 && start - previous <= 19 ? previous + 1 : start;
            for (let t = from; t <= end; t++) wall[k * stride + t * step] = 1;
            previous = end;
          }
          start = -1;
        }
      }
    }
  }
  trace(h, w, 1, w);
  trace(w, h, w, 1);
  const blocks = [],
    queue = new Int32Array(w * h);
  for (let i = 0; i < wall.length; i++) {
    if (wall[i]) continue;
    let start = 0,
      end = 0,
      l = w,
      t = h,
      r = 0,
      b = 0;
    function push(k) {
      if (!wall[k]) {
        wall[k] = 1;
        queue[end++] = k;
      }
    }
    push(i);
    while (start < end) {
      const index = queue[start++];
      const x = index % w,
        y = Math.floor(index / w);
      l = Math.min(l, x);
      t = Math.min(t, y);
      r = Math.max(r, x);
      b = Math.max(b, y);
      if (x) push(index - 1);
      if (x < w - 1) push(index + 1);
      if (y) push(index - w);
      if (y < h - 1) push(index + w);
    }
    const a = r - l + 1,
      z = b - t + 1;
    if (l > 0 && t > 0 && r < w - 1 && b < h - 1 && a >= 14 && z >= 14 && end > 600 && end / (a * z) > 0.72) {
      blocks.push([l * 4, t * 4, a * 4, z * 4]);
    }
  }
  const proposed = [];
  for (const box of blocks.sort((a, b) => measure(b) - measure(a))) {
    if (proposed.length > 20) break;
    if (!proposed.some((other) => intersects(box, other))) proposed.push(box);
  }
  return { boxes: proposed.slice(0, 20), truncated: proposed.length > 20 };
}

// 颜色聚类仅处理本机缩略图。三档颜色按明度排序，写入阴影、织物和灯光。
function dominant(image) {
  const ctx = surface(72, 72);
  ctx.drawImage(image, 0, 0, 72, 72);
  const bytes = ctx.getImageData(0, 0, 72, 72).data;
  const points = [];
  for (let i = 0; i < bytes.length; i += 4) points.push([bytes[i], bytes[i + 1], bytes[i + 2]]);
  points.sort((a, b) => value(a) - value(b));
  let centers = [0.1, 0.5, 0.9].map((t) => points[Math.floor(t * points.length)]);
  for (let k = 0; k < 8; k++) {
    const sums = centers.map(() => [0, 0, 0]),
      counts = [0, 0, 0];
    for (const pt of points) {
      let best = Infinity,
        idx = 0;
      centers.forEach(([r, g, b], i) => {
        const d = (pt[0] - r) ** 2 + (pt[1] - g) ** 2 + (pt[2] - b) ** 2;
        if (d < best) {
          best = d;
          idx = i;
        }
      });
      counts[idx]++;
      pt.forEach((n, j) => (sums[idx][j] += n));
    }
    centers = sums.map((s, i) => (counts[i] ? s.map((n) => n / counts[i]) : centers[i]));
  }
  return centers.sort((a, b) => value(a) - value(b)).map(hex);
}

function extract(source) {
  const w = source.videoWidth || source.width,
    h = source.videoHeight || source.height;
  const scale = Math.min(1, 900 / Math.max(w, h));
  const ctx = surface(Math.max(1, Math.round(w * scale)), Math.max(1, Math.round(h * scale)));
  fill(ctx, 'white', 0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.drawImage(source, 0, 0, ctx.canvas.width, ctx.canvas.height);
  return {
    colors: dominant(ctx.canvas),
    reference: ctx.canvas.toDataURL('image/jpeg', 0.86),
    referenceKind: source.videoWidth ? '视频截帧' : '参考图片',
  };
}

async function readPhoto(file, plan) {
  if (!file?.size || file.size > 20 * 1024 * 1024) throw Error('请选择大小在 20 MB 以内的非空图片');
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type))
    throw Error('仅支持 PNG、JPEG、WebP 图片');
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const tag = String.fromCharCode(...bytes);
  if (!(
    tag.startsWith('\x89PNG\r\n\x1a\n') ||
    tag.startsWith('\xff\xd8\xff') ||
    (tag.startsWith('RIFF') && tag.endsWith('WEBP'))
  ))
    throw Error('图片内容与格式不符，请重新导出图片');
  let img;
  try {
    img = await createImageBitmap(file);
  } catch {
    throw Error('图片内容损坏或不受支持，请换图重试');
  }
  try {
    if (img.width * img.height > 50000000 || Math.min(img.width, img.height) < 16)
      throw Error('图片尺寸不合适，短边至少 16 像素，最多 5000 万像素');
    if (!plan) return extract(img);
    const ctx = surface();
    const k = Math.min((W - 128) / img.width, (H - 160) / img.height);
    const width = img.width * k,
      height = img.height * k;
    if (Math.min(width, height) < 80) throw Error('图纸过长，请按楼层裁切后重试');
    fill(ctx, '#fff', 0, 0, W, H);
    ctx.drawImage(img, (W - width) / 2, (H - height) / 2, width, height);
    return { plan: ctx.canvas.toDataURL('image/webp', 0.94), ...estimate(ctx.canvas) };
  } finally {
    img.close();
  }
}

function mood(colors) {
  const [r, g, b] = rgb(colors[1]);
  return (
    (value([r, g, b]) < 105 ? '低照度' : value([r, g, b]) > 175 ? '明亮' : '柔光') +
    (r - b > 20 ? ' · 暖调' : b - r > 15 ? ' · 冷调' : ' · 中性')
  );
}

function nextName(rooms, s, omit) {
  const names = new Set(
    Object.entries(rooms)
      .filter(([k]) => k !== omit)
      .map(([, r]) => r.name),
  );
  if (!names.has(s)) return s;
  let n = 2;
  while (names.has(s + n)) n++;
  return s + n;
}

function propose(p, base, floor, boxes) {
  const existing = entriesOn(p, floor).sort(([, a], [, b]) => measure(pixels(b)) - measure(pixels(a)));
  const result = Object.fromEntries(Object.entries(p.rooms).filter(([, r]) => r.floor !== floor));
  const total = boxes.reduce((s, b) => s + measure(b), 0);
  const area = Number(p.profile.area || 120) / layers(p.profile.floors).length;
  boxes.forEach((box, i) => {
    const [key, old] = existing[i] || [];
    const type = old?.type || (i === 0 ? 'living' : 'guest');
    const room = old
      ? place(structuredClone(old), box)
      : build(base, type, floor, box, 0, nextName(result, base[type].name));
    if (!old && i > 0) {
      // 超出已有清单的候选区只用于定位，选定用途后才分配设备。
      room.unassigned = true;
      room.name = nextName(result, '待核空间');
      room.items = {};
    }
    room.area = Math.round(((area * measure(box)) / total) * 10) / 10;
    result[key || uniqueKey(result, type)] = room;
  });
  // 客户图的房间数可能较少，跨房间的共享设备仍须保留且不重复。
  if (boxes.length) {
    const dest = Object.values(result).find((r) => r.floor === floor);
    for (const k of ['host', 'hub']) {
      if (!Object.values(result).some((r) => r.items[k] > 0) && existing.some(([, r]) => r.items[k] > 0)) {
        dest.items[k] = 1;
      }
    }
  }
  return result;
}

function plain(s) {
  return String(s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
}
function act(name, text, attrs = '') {
  return '<button type="button" data-act="' + name + '" ' + attrs + '>' + text + '</button>';
}
const press = (val) => 'aria-pressed="' + !!val + '"';
const bar = (colors) =>
  '<span class="qs-colors">' +
  colors
    .filter(safeColor)
    .map((c) => '<i style="background:' + c + '"></i>')
    .join('') +
  '</span>';
const mediaType = 'image/png,image/jpeg,image/webp';
const upload = (kind, title, video = false) =>
  act('pick-' + kind, title) +
  '<input type="file" hidden data-media="' +
  kind +
  '" aria-label="' +
  title +
  '" accept="' +
  (video ? 'video/*' : mediaType) +
  '">';
function part(r) {
  const [x, y, w, h] = r;
  return (
    'left:' +
    (x / W) * 100 +
    '%;top:' +
    (y / H) * 100 +
    '%;width:' +
    (w / W) * 100 +
    '%;height:' +
    (h / H) * 100 +
    '%;'
  );
}

function inspector(room, base, locked) {
  if (!room) return '<p>选「框选新增」，在图中沿对角线拖出首个房间。</p>';
  if (locked)
    return (
      '<h4>' +
      plain(room.name) +
      '</h4><p>样板热区与固定讲解配套。切换后可重新划分房间和配置设备。</p>' +
      act('custom', '转为可编辑布局', 'class="qs-primary"')
    );
  const opts =
    (room.unassigned ? '<option value="" disabled selected>待选择</option>' : '') +
    Object.keys(atlas)
      .map(
        (k) =>
          '<option value="' +
          k +
          '" ' +
          (!room.unassigned && room.type === k ? 'selected' : '') +
          '>' +
          plain(base[k].name) +
          '</option>',
      )
      .join('');
  const b = pixels(room);
  const parts = ['左边距', '上边距', '宽度', '高度']
    .map(
      (label, i) =>
        '<label>' +
        label +
        '<input data-coord="' +
        i +
        '" type="number" min="' +
        (i > 1 ? 36 : 0) +
        '" max="' +
        (i % 2 ? H : W) +
        '" value="' +
        b[i] +
        '"></label>',
    )
    .join('');
  return (
    '<div class="qs-fields"><label>房间名称<input data-field="name" maxlength="16" required value="' +
    plain(room.name) +
    '"></label>' +
    '<label>房间类型<select data-field="type">' +
    opts +
    '</select></label></div>' +
    '<label>暂估面积（㎡）<input data-field="area" type="number" min="0" max="10000" step=".1" required value="' +
    plain(room.area) +
    '"></label>' +
    '<p>' +
    (room.unassigned
      ? '暂借次卧示意，选定类型后才分配设备。'
      : '更改类型会套用相应软装和默认设备。面积请按图纸复核。') +
    '</p>' +
    '<details><summary>精调位置 · 1536 × 1024 像素</summary><div class="qs-fields">' +
    parts +
    '</div></details>' +
    '<div class="qs-row">' +
    act('reframe', '重新框选') +
    act('split', '平分房间', Math.max(b[2], b[3]) < 72 ? 'disabled' : '') +
    act('remove', '删除', 'class="qs-delete"') +
    '</div>'
  );
}

function appearance(p) {
  const s = p.space;
  const hasPhoto =
    /^data:image\/(jpeg|webp|png);base64,/.test(s.reference) &&
    s.colors?.length === 3 &&
    s.colors.every(safeColor);
  return (
    '<section class="qs-card qs-style"><div class="qs-row"><h3>软装风格</h3><p>观察材质与光色变化</p></div>' +
    '<div class="qs-choices">' +
    Object.entries(styles)
      .map(([style, colors]) =>
        act(
          'style',
          bar(colors) + style,
          press((p.style || defaultStyle) === style) + ' data-style="' + style + '"',
        ),
      )
      .join('') +
    '</div>' +
    '<div class="qs-upload"><div><h4>氛围参考</h4><p>只在本机保存缩略图或选定画面。不会上传原视频。</p></div>' +
    '<div class="qs-row">' +
    upload('photo', hasPhoto ? '更换图片' : '导入参考图') +
    upload('video', '视频截帧', true) +
    '</div></div>' +
    (hasPhoto
      ? '<div class="qs-reference"><img data-photo alt="已选的风格参考"><div><div class="qs-row">' +
        bar(s.colors) +
        '<b>' +
        mood(s.colors) +
        '</b></div><p>' +
        plain(s.referenceKind || '图片') +
        ' · ' +
        s.colors.map(plain).join(' / ') +
        '</p>' +
        '<label>配色强度 <output>' +
        Number(s.strength ?? 65) +
        '%</output><input data-field="strength" type="range" min="0" max="100" value="' +
        Number(s.strength ?? 65) +
        '"></label></div>' +
        act('clear-photo', '移除参考') +
        '</div>'
      : '') +
    '</section>'
  );
}

export function mountSpace(root, p, api) {
  const host = document.createElement('section');
  host.className = 'qq-space';
  root.replaceChildren(host);
  p.space ||= {};
  const base = api.baseRooms;
  const $ = (sel) => host.querySelector(sel);
  const history = [];
  let floor = 1,
    selected = '',
    tab = 'model',
    mode = '',
    busy = false,
    serial = 0,
    drag = null;
  const active = () => root.contains(host) && api.alive();
  const selectedRoom = () => p.rooms[selected];
  const rooms = () => entriesOn(p, floor);
  const plan = () => p.space.plans?.[floor];
  function warn(msg) {
    const slot = $('.qs-error');
    if (slot) slot.textContent = msg;
    api.toast(msg);
  }
  function record() {
    history.push({
      floor,
      selected,
      tab,
      demo: p.demo,
      style: p.style,
      rooms: structuredClone(p.rooms),
      space: structuredClone(p.space),
    });
    if (history.length > 12) history.shift();
    $('[data-act="undo"]').disabled = false;
    $('.qs-error').textContent = '';
  }
  function editRoom() {
    record();
    (p.space.touched ||= {})[floor] = true;
  }
  function changed(message) {
    mode = '';
    api.changed(message);
    if (active()) draw();
  }
  function select(id) {
    selected = id;
    mode = '';
    draw();
  }
  function custom() {
    p.demo = false;
    p.rooms = createRooms(base, p.profile.floors, p.profile.area);
    selected = '';
  }
  function chooseActive() {
    if (selectedRoom()?.floor !== floor) selected = rooms()[0]?.[0] || '';
  }
  function roomOverlay() {
    if (tab === 'photo') return '';
    return rooms()
      .map(([id, r]) => {
        const label = plain(r.name),
          chosen = selected === id;
        const marker = tab === 'model' || p.demo;
        const css = marker
          ? 'left:' + (r.anchor[0] / W) * 100 + '%;top:' + (r.anchor[1] / H) * 100 + '%;'
          : part(pixels(r));
        const grips =
          chosen && !marker
            ? ['nw', 'ne', 'sw', 'se'].map((dir) => '<i data-grip="' + dir + '"></i>').join('')
            : '';
        return (
          '<button type="button" data-room="' +
          plain(id) +
          '" aria-label="选择' +
          label +
          '" ' +
          press(chosen) +
          ' style="' +
          css +
          '" class="' +
          (marker ? 'qs-pin' : 'qs-box') +
          '"><span>' +
          label +
          '</span>' +
          grips +
          '</button>'
        );
      })
      .join('');
  }
  // 以当前选中的房间为最高优先级。空间不足时可从右侧列表点选其他标签。
  function arrange() {
    if (!active()) {
      observer.disconnect();
      return;
    }
    const stage = $('.qs-stage');
    const pins = [...host.querySelectorAll('.qs-pin')];
    if (!stage || !pins.length) return;
    const bounds = stage.getBoundingClientRect(),
      occupied = [];
    if (!bounds.width) return;
    pins.sort((a, b) => Number(b.dataset.room === selected) - Number(a.dataset.room === selected));
    for (const pin of pins) {
      const [x, y] = p.rooms[pin.dataset.room].anchor;
      pin.hidden = false;
      const w = pin.offsetWidth,
        h = pin.offsetHeight;
      const left = clamp((x / W) * bounds.width - w / 2, 2, bounds.width - w - 2);
      const top = clamp((y / H) * bounds.height - h / 2, 2, bounds.height - h - 2);
      const pos = [0, -0.65, 0.65, -1.15, 1.15]
        .map((offset) => [left, top + offset * h, w + 2, h + 2])
        .find((b) => b[1] >= 0 && b[1] + b[3] <= bounds.height && !occupied.some((a) => intersects(b, a)));
      if (pos) {
        occupied.push(pos);
        pin.style.left = pos[0] + w / 2 + 'px';
        pin.style.top = pos[1] + h / 2 + 'px';
      } else pin.hidden = true;
    }
  }
  const observer = new ResizeObserver(arrange);
  observer.observe(host);
  function draw() {
    chooseActive();
    const ticket = ++serial;
    const current = rooms();
    const shownPlan = !!plan();
    if (tab === 'photo' && !shownPlan) tab = 'edit';
    const tabs =
      act('model', '软装预览', press(tab === 'model')) +
      (!p.demo
        ? act('edit', '房间标定', press(tab === 'edit')) +
          (shownPlan ? act('photo', '原图对照', press(tab === 'photo')) : '')
        : '');
    const sourceText = p.demo ? '写实样板' : shownPlan ? '客户户型 · 本地合成' : '示意布局 · 本地合成';
    const note = p.space.estimates?.[floor];
    const tip = mode
      ? '在图内拖出' + (mode === 'add' ? '新房间' : '新的边界') + '，松开完成。按 Esc 取消。'
      : p.demo
        ? '样板仅供体验。上传图纸或切换布局后可自行标定。'
        : tab === 'model'
          ? '点击标签检查房间。标定位置决定软装、投影和灯光范围。'
          : tab === 'photo'
            ? '此页显示本机原图。回到「房间标定」可校正范围。'
            : '拖动房间或四角调节范围。选中后也可用方向键移动，按住 Shift 调大小。';
    host.innerHTML =
      '<section class="qs-card"><div class="qs-heading">' +
      '<div class="qs-row"><h3>户型与空间</h3><span class="qs-source">' +
      sourceText +
      '</span></div>' +
      '<div class="qs-row">' +
      layers(p.profile.floors)
        .map((n) => act('floor', n + 'F', 'data-floor="' + n + '" ' + press(n === floor)))
        .join('') +
      upload('plan', shownPlan ? '替换本层户型图' : '上传本层户型图') +
      '</div></div>' +
      '<div class="qs-layout"><div class="qs-left"><div class="qs-row qs-tabs">' +
      tabs +
      '</div>' +
      '<div class="qs-stage qs-' +
      tab +
      (mode ? ' qs-drawing' : '') +
      '" aria-label="户型图，可拖动房间边界">' +
      '<img alt="" hidden draggable="false"><div class="qs-overlay">' +
      roomOverlay() +
      '</div>' +
      '<span class="qs-draft" hidden></span><span class="qs-loading" role="status" hidden></span></div>' +
      '<div class="qs-row qs-actions">' +
      (p.demo
        ? ''
        : mode
          ? act('cancel', '取消框选', 'class="qs-primary"')
          : act('add', '＋ 框选新增', 'class="qs-primary" ' + (current.length >= 20 ? 'disabled' : ''))) +
      act('undo', '撤销上一步', history.length ? '' : 'disabled') +
      (shownPlan ? act('clear-plan', '移除底图') : '') +
      (p.demo ? '' : act('clear', '清空本层', current.length ? '' : 'disabled')) +
      '</div>' +
      '<p class="qs-tip">' +
      tip +
      '</p>' +
      (shownPlan && note
        ? '<p class="qs-note">' + plain(note) + ' ' + act('verify', '已核对') + '</p>'
        : '') +
      '<p class="qs-error" role="alert"></p></div>' +
      '<aside class="qs-tools"><h4>已绑定空间 <small>' +
      current.length +
      ' / 20</small></h4>' +
      '<div class="qs-list">' +
      current
        .map(([id, r]) =>
          act('choose', plain(r.name), press(selected === id) + ' data-key="' + plain(id) + '"'),
        )
        .join('') +
      '</div>' +
      inspector(selectedRoom(), base, p.demo) +
      '</aside></div>' +
      '<p class="qs-caption">每层一张 PNG、JPEG 或 WebP，最多 20 MB。房间采用矩形标定，开放区域和异形墙请手动核实。</p></section>' +
      appearance(p) +
      '<dialog class="qs-dialog"><h3>选择参考画面</h3><video controls muted playsinline preload="auto"></video>' +
      '<p role="status">正在解码本地视频…</p><div class="qs-row">' +
      act('close-video', '取消') +
      act('grab', '使用当前帧', 'disabled class="qs-primary"') +
      '</div></dialog>';
    if ($('[data-photo]')) $('[data-photo]').src = p.space.reference;
    const image = $('.qs-stage img'),
      loading = $('.qs-loading');
    image.onerror = () => {
      if (ticket !== serial || !active()) return;
      image.hidden = true;
      warn('图像显示失败，请刷新预览或重新选择本层图片');
    };
    if (tab === 'model' && current.length) {
      loading.hidden = false;
      loading.textContent = '正在排布软装…';
      project(p, floor)
        .then((src) => {
          if (ticket !== serial || !active()) return;
          loading.hidden = true;
          image.src = src;
          image.hidden = false;
        })
        .catch((err) => {
          if (ticket !== serial || !active()) return;
          loading.hidden = true;
          warn(err.message + '，点击「软装预览」重试');
        });
    } else if (tab !== 'model' && shownPlan && /^data:image\/(webp|jpeg|png);base64,/.test(plan())) {
      image.src = plan();
      image.hidden = false;
    } else if (!current.length) {
      loading.hidden = false;
      loading.textContent = '在这里拖动框选房间';
    }
    $('.qs-stage').onpointerdown = begin;
    $('.qs-stage').onpointermove = move;
    $('.qs-stage').onpointerup = finish;
    $('.qs-stage').onpointercancel = cancel;
    $('.qs-stage').onlostpointercapture = cancel;
    arrange();
  }
  function collision(box, except) {
    return rooms().some(([id, r]) => id !== except && intersects(box, pixels(r)));
  }
  function addRoom(box) {
    const type =
      ['living', 'master', 'dining', 'kitchen', 'entry', 'wc', 'guest', 'child', 'study'].find(
        (t) => !rooms().some(([, r]) => r.type === t),
      ) || 'guest';
    const id = uniqueKey(p.rooms, type);
    const area =
      Math.round(
        ((measure(box) / (W * H)) * Number(p.profile.area || 120) * 10) / layers(p.profile.floors).length,
      ) / 10;
    p.rooms[id] = build(base, type, floor, box, area, nextName(p.rooms, base[type].name));
    if (!Object.values(p.rooms).some((r) => r.items.host)) p.rooms[id].items.host = 1;
    if (!Object.values(p.rooms).some((r) => r.items.hub)) p.rooms[id].items.hub = 1;
    selected = id;
  }
  function commit(box, id) {
    if (!validRect(box)) return warn('请在图纸范围内框选，宽高至少 36 像素');
    if (collision(box, id)) return warn('房间有重叠，请缩小边界或先平分已有房间');
    if (!id && rooms().length >= 20) return warn('本层已标定 20 个空间');
    editRoom();
    if (id) place(p.rooms[id], box);
    else addRoom(box);
    changed(id ? '房间位置已更新' : '空间已加入，请核对名称和设备');
  }
  function point(e) {
    const rect = $('.qs-stage').getBoundingClientRect();
    return [
      clamp(Math.round(((e.clientX - rect.left) * W) / rect.width), 0, W),
      clamp(Math.round(((e.clientY - rect.top) * H) / rect.height), 0, H),
    ];
  }
  function begin(e) {
    if (p.demo || busy || !e.isPrimary || e.button !== 0 || tab !== 'edit') return;
    const id =
      mode === 'add' ? '' : mode === 'frame' ? selected : e.target.closest('[data-room]')?.dataset.room;
    if (!mode && !id) return;
    const [x, y] = point(e);
    drag = {
      id,
      x,
      y,
      initial: id ? pixels(p.rooms[id]) : null,
      grip: e.target.dataset.grip,
      token: e.pointerId,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  }
  function move(e) {
    if (!drag || e.pointerId !== drag.token) return;
    const [x, y] = point(e),
      tx = x - drag.x,
      ty = y - drag.y;
    if (!drag.box && Math.hypot(tx, ty) < 6) return;
    if (mode) drag.box = [Math.min(x, drag.x), Math.min(y, drag.y), Math.abs(tx), Math.abs(ty)];
    else {
      const [a, b, w, h] = drag.initial;
      if (drag.grip) {
        const west = drag.grip.endsWith('w'),
          north = drag.grip.startsWith('n');
        const u = west ? clamp(a + tx, 0, a + w - 36) : a;
        const v = north ? clamp(b + ty, 0, b + h - 36) : b;
        drag.box = [
          u,
          v,
          west ? a + w - u : clamp(w + tx, 36, W - a),
          north ? b + h - v : clamp(h + ty, 36, H - b),
        ];
      } else drag.box = [clamp(a + tx, 0, W - w), clamp(b + ty, 0, H - h), w, h];
    }
    const draft = $('.qs-draft');
    draft.hidden = false;
    draft.style.cssText = part(drag.box);
    draft.classList.toggle('qs-over', !validRect(drag.box) || collision(drag.box, drag.id));
  }
  function cancel() {
    drag = null;
    $('.qs-draft').hidden = true;
  }
  function finish(e) {
    if (!drag || e.pointerId !== drag.token || !active()) return;
    move(e);
    const { id, box } = drag;
    cancel();
    if (box) commit(box, id);
    else if (!mode && id) select(id);
    else warn('请沿房间对角线拖动完成框选');
  }
  host.onkeydown = (e) => {
    if (e.key === 'Escape' && (mode || drag)) {
      mode = '';
      drag = null;
      draw();
      return;
    }
    if (!e.target.matches('[data-room]') || tab !== 'edit' || mode || busy) return;
    const keys = { ArrowUp: [1, -1], ArrowDown: [1, 1], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    if (!Object.hasOwn(keys, e.key)) return;
    e.preventDefault();
    const id = e.target.dataset.room,
      box = pixels(p.rooms[id]);
    const [axis, direction] = keys[e.key];
    selected = id;
    box[axis + (e.shiftKey ? 2 : 0)] += direction * (e.altKey ? 1 : 4);
    commit(box, id);
    [...host.querySelectorAll('[data-room]')]
      .find((el) => el.dataset.room === id)
      ?.focus({ preventScroll: true });
  };

  function frame(file) {
    if (!file?.type.startsWith('video/') || !file.size || file.size > 512 * 1024 * 1024) {
      throw Error('请选择可在本机播放且小于 512 MB 的视频');
    }
    return new Promise((resolve, reject) => {
      const dialog = $('dialog');
      const video = $('video');
      const grab = $('[data-act="grab"]');
      const close = $('[data-act="close-video"]');
      const uri = URL.createObjectURL(file);
      const timer = setTimeout(() => done(null, Error('视频解码超时，请改用较短片段或参考图片')), 20000);
      const watcher = new MutationObserver(() => {
        if (!active()) done(null);
      });
      watcher.observe(document.body, { childList: true, subtree: true });
      let finished = false;
      function done(result, error) {
        if (finished) return;
        finished = true;
        clearTimeout(timer);
        watcher.disconnect();
        video.onerror = video.onloadeddata = video.onseeked = video.onseeking = null;
        dialog.onclose = null;
        close.onclick = grab.onclick = null;
        video.pause();
        video.removeAttribute('src');
        video.load();
        URL.revokeObjectURL(uri);
        if (dialog.open) dialog.close();
        if (error) reject(error);
        else resolve(result);
      }
      close.onclick = dialog.onclose = () => done(null);
      grab.onclick = () => {
        if (video.readyState < 2 || video.seeking) return;
        video.pause();
        try {
          done(extract(video));
        } catch {
          done(null, Error('当前画面无法读取，请换个时间点或改用图片'));
        }
      };
      video.onloadeddata = video.onseeked = () => {
        clearTimeout(timer);
        grab.disabled = false;
        $('dialog p').textContent = '拖动播放条选取画面，仅保存所选的这一帧。';
      };
      video.onseeking = () => (grab.disabled = true);
      video.onerror = () => done(null, Error('无法解码视频，请换用本机支持的格式或选择截图'));
      try {
        dialog.showModal();
        video.src = uri;
      } catch {
        done(null, Error('当前浏览器无法打开截帧工具，请改用图片'));
      }
    });
  }
  async function load(file, kind) {
    const ticket = ++serial,
      version = p.revision,
      projectId = p.id;
    const upToDate = () => active() && p.id === projectId && p.revision === version && serial === ticket;
    busy = true;
    const loading = $('.qs-loading');
    host.setAttribute('aria-busy', 'true');
    loading.hidden = false;
    loading.textContent = kind === 'plan' ? '正在查找闭合墙线…' : '正在提取参考色…';
    try {
      const result = await (kind === 'video' ? frame(file) : readPhoto(file, kind === 'plan'));
      if (!result || !upToDate()) {
        if (result && active()) warn('项目已更新，已丢弃旧的解析结果，请重新选择文件');
        return;
      }
      if (kind === 'plan') {
        const n = result.boxes.length;
        if (p.demo || plan() || p.space.touched?.[floor]) {
          const message =
            (p.demo
              ? '样板将转为可编辑布局，固定讲解会改为动态场景。'
              : '这会替换本层底图、标定和房间设备。') +
            (n ? '估计有 ' + n + ' 个闭合区域，将按大小暂配房间。' : '未找到闭合区域，请在新图上重新框选。') +
            '继续导入？';
          if (!confirm(message)) return;
        }
        editRoom();
        if (p.demo) custom();
        p.rooms = propose(p, base, floor, result.boxes);
        (p.space.plans ||= {})[floor] = result.plan;
        (p.space.estimates ||= {})[floor] = n
          ? (result.truncated
              ? '超过 20 个区域，已保留面积最大的 20 个。'
              : '估计有 ' + n + ' 个闭合区域。') + '名称和设备按面积暂配，请逐间核对。'
          : '未找到闭合墙线，请用「框选新增」标出房间。';
        selected = '';
        tab = 'edit';
        changed(n ? '请校准房间名称、范围和设备' : '请沿房间对角线拖动框选');
      } else {
        record();
        Object.assign(p.space, result);
        p.space.strength ??= 65;
        tab = 'model';
        changed('已从' + result.referenceKind + '提取配色');
      }
    } catch (error) {
      if (upToDate()) {
        draw();
        warn(error.message);
      }
    } finally {
      busy = false;
      host.removeAttribute('aria-busy');
      if (active() && ticket === serial) draw();
    }
  }
  host.oninput = (e) => {
    if (e.target.dataset.field === 'strength') $('output').textContent = e.target.value + '%';
  };
  host.onchange = (e) => {
    if (busy || !active()) return;
    const el = e.target;
    const { field, media, coord } = el.dataset;
    const r = selectedRoom();
    if (media) {
      const file = el.files[0];
      el.value = '';
      if (file) load(file, media);
    } else if (field === 'strength') {
      record();
      p.space.strength = +el.value;
      tab = 'model';
      changed();
      $('[data-field="strength"]')?.focus({ preventScroll: true });
    } else if (field === 'name') {
      const name = el.value.trim();
      if (!name || Object.entries(p.rooms).some(([k, other]) => k !== selected && other.name === name)) {
        el.value = r.name;
        return warn('房间名称不能为空或与已有名称重复');
      }
      if (name === r.name) return;
      editRoom();
      r.name = el.value = name;
      for (const node of host.querySelectorAll('[data-key],[data-room]')) {
        if (node.dataset.key === selected) node.textContent = name;
        if (node.dataset.room === selected) {
          node.querySelector('span').textContent = name;
          node.setAttribute('aria-label', '选择' + name);
        }
      }
      arrange();
      api.changed();
    } else if (field === 'area') {
      if (!el.checkValidity()) {
        el.value = r.area;
        return warn('面积需在 0 至 10000 ㎡ 之间，最多一位小数');
      }
      editRoom();
      r.area = Number(el.value);
      api.changed();
    } else if (field === 'type') {
      const type = el.value;
      if (type === r.type && !r.unassigned) return;
      editRoom();
      const oldLabel = base[r.type].name;
      const useLabel =
        r.name === oldLabel ||
        (r.unassigned && /^待核空间\d*$/.test(r.name)) ||
        (r.type === 'stairs' && r.name === '走廊') ||
        (r.name.startsWith(oldLabel) && /^\d+$/.test(r.name.slice(oldLabel.length)));
      const name = useLabel ? nextName(p.rooms, base[type].name, selected) : r.name;
      const replacement = build(base, type, floor, pixels(r), r.area, name);
      for (const k of ['host', 'hub']) {
        if (r.items[k]) replacement.items[k] = r.items[k];
        else if (Object.values(p.rooms).some((other) => other.items[k] > 0)) delete replacement.items[k];
      }
      p.rooms[selected] = replacement;
      changed('类型已更换，请复核设备点位');
    } else if (coord !== undefined) {
      const b = pixels(r);
      const original = b[+coord];
      b[+coord] = el.valueAsNumber;
      if (!el.checkValidity() || !validRect(b) || collision(b, selected)) {
        el.value = original;
        return warn('请检查数值，房间范围不能重叠或超出图纸');
      }
      commit(b, selected);
      $('details').open = true;
    }
  };
  host.onclick = (e) => {
    const el = e.target.closest('button');
    if (!el || busy || !active() || el.disabled) return;
    const { act: action, room, key, style } = el.dataset;
    if (room && !mode) return select(room);
    if (!action) return;
    if (action.startsWith('pick-')) return $('[data-media="' + action.slice(5) + '"]').click();
    const r = selectedRoom();
    switch (action) {
      case 'floor':
        floor = +el.dataset.floor;
        return select('');
      case 'photo':
      case 'model':
      case 'edit':
        tab = action;
        return select(selected);
      case 'choose':
        return select(key);
      case 'undo': {
        const last = history.pop();
        if (!last) return;
        ({ floor, selected, tab } = last);
        Object.assign(p, { demo: last.demo, style: last.style, space: last.space, rooms: last.rooms });
        return changed('已撤销空间修改');
      }
      case 'custom':
        if (!confirm('切换会将样板各层替换为可编辑的默认布局，并重新分配设备。继续？')) return;
        record();
        custom();
        tab = 'edit';
        return changed('已转为示意布局');
      case 'add':
      case 'reframe':
        mode = action === 'add' ? 'add' : 'frame';
        tab = 'edit';
        return draw();
      case 'cancel':
        return select(selected);
      case 'split': {
        const a = pixels(r),
          b = a.slice(),
          axis = a[2] > a[3] ? 0 : 1;
        if (rooms().length >= 20) return warn('本层已标定 20 个空间');
        editRoom();
        a[axis + 2] = Math.floor(a[axis + 2] / 2);
        b[axis] += a[axis + 2];
        b[axis + 2] -= a[axis + 2];
        place(r, a);
        const area = r.area;
        r.area = Math.round(area * 5) / 10;
        addRoom(b);
        selectedRoom().area = Math.round((area - r.area) * 10) / 10;
        return changed('已分成两个空间，请检查房间类型和设备');
      }
      case 'remove':
        editRoom();
        delete p.rooms[selected];
        selected = '';
        return changed('已删除房间和关联设备，可撤销');
      case 'clear':
        if (!confirm('清空本层所有房间和关联设备，保留底图重新标定？')) return;
        editRoom();
        for (const [id] of rooms()) delete p.rooms[id];
        delete p.space.estimates?.[floor];
        tab = 'edit';
        mode = 'add';
        api.changed('请重新框选房间');
        return draw();
      case 'clear-plan':
        record();
        delete p.space.plans[floor];
        delete p.space.estimates?.[floor];
        tab = 'edit';
        return changed('已移除底图，保留标定位置');
      case 'verify':
        if (!rooms().length) return warn('请先至少标定一个房间');
        if (rooms().some(([, room]) => room.unassigned))
          return warn('请先给待核空间选择房间类型，或删除不需要的区域');
        record();
        delete p.space.estimates[floor];
        return changed('已记录本层核对');
      case 'style':
        if (style !== p.style) {
          record();
          p.style = style;
          tab = 'model';
          return changed();
        }
        tab = 'model';
        return select(selected);
      case 'clear-photo':
        record();
        for (const k of ['colors', 'reference', 'referenceKind', 'strength']) delete p.space[k];
        return changed('已移除参考画面与配色');
    }
  };
  draw();
}
