// 项目与客户页之间只有 editionData 一处数据边界。
const clone = structuredClone;
const uid = () => crypto.randomUUID();
const clean = (value) => String(value ?? '').trim();
const esc = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const encode = (value) => JSON.stringify(value).replaceAll('<', '\\u003c');
const colors = ['原木自然', '现代极简', '法式奶油', '意式轻奢', '东方雅韵'];
const lamps = ['spot', 'line', 'foot', 'pendant', 'bedlamp', 'tree', 'desk'];
const blinds = ['drape', 'sheer', 'blind'];
function makeProject(demo = false, name = '') {
  const profile = demo
    ? {
        name: '林女士',
        city: '杭州',
        address: '',
        floors: 2,
        area: 400,
        house: '双层别墅',
        members: '夫妻、女儿，周末父母偶尔来住',
        budget: 180000,
        focus: '回家、家庭聚会、灯光',
      }
    : {
        name,
        city: '',
        address: '',
        floors: 1,
        area: 120,
        house: '平层住宅',
        members: '',
        budget: '',
        focus: '',
      };
  const text = demo
    ? '三口之家，进门后从玄关到客厅，再到餐厅。喜欢暖光和爵士乐。周末常有客人来访，偶尔在家看电影。'
    : '';
  return {
    id: uid(),
    revision: 0,
    demo,
    profile,
    style: colors[0],
    text,
    analysis: analyzeInterview(text, profile),
    space: {},
    rooms: demo ? clone(baseRooms) : createRooms(baseRooms),
    custom: [],
    scenes: [],
    quote: {},
    locks: {},
    music: true,
    updated: Date.now(),
    engine: '本地解析',
  };
}
function isPlayable(s, p, limits) {
  return (
    s.steps.length &&
    s.steps.every((step) => {
      const room = p.rooms[step.room];
      return (
        room &&
        Object.keys(step.actions).length &&
        Object.keys(step.actions).every((k) => room.items[k] > 0 && allowedAction(step.room, k, limits))
      );
    })
  );
}
function themeOf(s) {
  if (s.name.includes('生日')) return 8;
  const m = baseScenes.findIndex((x) => s.name.includes(x.name));
  return m >= 0
    ? m
    : /庆祝|生日|纪念|浪漫/.test(s.name)
      ? 4
      : /会客/.test(s.name)
        ? 3
        : /夜|晚归/.test(s.name)
          ? 5
          : 0;
}
function label(s) {
  return s.name.endsWith('模式') ? s.name : s.name + '模式';
}
function personalize(p) {
  const result = [],
    notes = [];
  const insight = p.analysis,
    limits = publicLimits(p.rooms, insight);
  const priorities = insight.priorities.join('、');
  const add = (s) => {
    if (!s || !isPlayable(s, p, limits)) return false;
    if (result.some((t) => t.key === s.key || JSON.stringify(t.steps) === JSON.stringify(s.steps)))
      return false;
    result.push(s);
    return true;
  };
  for (const scene of p.custom) {
    if (!add(clone(scene))) notes.push(scene.name + ' 与现有空间、设备或禁用要求不符，暂缓演示。');
  }
  if (!p.demo) {
    const segments = [...insight.priorities, ...insight.preferences, ...p.text.split(/[。！？\n]/)];
    const route = insight.priorities.find((t) => /^从/.test(t));
    const activity = insight.priorities.find((t) => ['晚归', '起夜', '回家', '会客'].includes(t));
    if (route && activity) segments.unshift(activity + '，' + route);
    let count = 0;
    const seen = new Set();
    for (const text of segments) {
      if (count >= 3 || !/从.*到|先.*再|灯|窗帘|空调|温度|色温|亮度/.test(text)) continue;
      if (!Object.values(p.rooms).some((r) => text.includes(r.name))) continue;
      const { scene, warnings } = compileIntent(text, p.rooms, insight, { style: p.style });
      if (!scene || warnings.length) continue;
      const fingerprint = JSON.stringify(scene.steps);
      if (seen.has(fingerprint)) continue;
      seen.add(fingerprint);
      scene.theme = themeOf(scene);
      scene.key = 'interview-' + count;
      if (scene.name === '自定义联动') scene.name = '专属联动' + (count ? count + 1 : '');
      scene.intro =
        '按您描述的习惯，先从' +
        p.rooms[scene.steps[0].room].name +
        '开始。' +
        (scene.silent ? '这段时间不播放音乐。' : '');
      if (add(scene)) count++;
    }
  }
  const events = [
    '晚归',
    '起夜',
    '生日',
    '阅读',
    '回家',
    '会客',
    '观影',
    '用餐',
    '起床',
    '睡眠',
    '离家',
    '节日',
  ];
  const picks = p.demo
    ? []
    : events
        .filter((x) => priorities.includes(x))
        .sort((a, b) => priorities.indexOf(a) - priorities.indexOf(b));
  const order = [...new Set([...picks, ...baseScenes.map((s) => (s.name === '欢迎' ? '会客' : s.name))])];
  for (const event of order) {
    const n = baseScenes.findIndex((s) => s.name === (event === '会客' ? '欢迎' : event));
    const base = baseScenes[n];
    const key = 'default-' + event;
    if (result.some((t) => t.key === key || t.name === (event === '会客' ? '欢迎' : event))) continue;
    if (p.demo && base && isPlayable(base, p, limits)) {
      add({ ...clone(base), theme: n, key });
      continue;
    }
    const { scene } = compileIntent(event, p.rooms, insight, { style: p.style });
    if (!scene) continue;
    if (event === '会客') scene.name = '欢迎';
    scene.key = key;
    scene.theme = n >= 0 ? n : themeOf(scene);
    const experience = {
      生日: '先点亮一盏暖灯，等寿星走到餐桌旁，给今天留一个特别的时刻。',
      晚归: '入口留一点光，回家也可以很轻，不惊动先睡的家人。',
      起夜: '不用摸黑找开关，起身走过的地方有了轻柔的光。',
      阅读: '给手边的书留一束光，让自己安静地读几页。',
      会客: '亲友到家，迎接他们的灯依次亮起，开门仍由主人决定。',
      回家: '进门的第一束光，来自你熟悉的地方。把手里的东西放下，慢慢歇一会儿。',
      用餐: '让光落在餐桌上，把晚饭时间留给彼此。',
    };
    if (experience[event] && scene.steps.some((s) => s.fx.b > 0))
      scene.intro = experience[event] + (scene.silent ? ' 这一刻不播放音乐。' : '');
    add(scene);
  }
  if (!result.length) {
    for (const [id, r] of Object.entries(p.rooms)) {
      const { scene } = compileIntent(r.name + '灯光调到六成', p.rooms, insight);
      if (scene && add({ ...scene, theme: 0, key: 'light-' + id })) break;
    }
  }
  p.scenes = result;
  return notes;
}
function modifyStep(scene, index, fx) {
  const s = clone(scene),
    step = s.steps[index],
    actions = step.actions;
  const f = step.fx;
  for (const [k, v] of Object.entries(fx)) {
    if (f[k] === v) continue;
    const bounds = { b: [0, 100], cur: [0, 100], t: [16, 30], k: [2200, 6500] };
    if (!bounds[k] || !Number.isFinite(v) || v < bounds[k][0] || v > bounds[k][1])
      throw Error('请核对亮度、开度、色温与温度范围');
    f[k] = v;
    for (const key of Object.keys(actions)) {
      if (['k', 'b'].includes(k) && lamps.includes(key))
        actions[key] = f.b ? '调至 ' + f.b + '%' + (f.k ? ' · ' + f.k + 'K' : '') : '关闭';
      if (k === 'cur' && blinds.includes(key)) actions[key] = '开度 ' + f.cur + '%';
      if (k === 't' && key === 'ac') actions[key] = '设为 ' + f.t + '°C';
    }
  }
  step.brief = Object.entries(actions)
    .map(([k, v]) => gear[k][0] + v)
    .join('，');
  s.custom = true;
  s.intro = '按您的习惯调整，依次体验 ' + s.steps.length + ' 个联动步骤。';
  return s;
}
function cleanRooms(p) {
  return Object.fromEntries(
    Object.entries(p.rooms).map(([id, r]) => {
      if (
        !/^[a-z][a-z0-9_]{0,49}$/i.test(id) ||
        !/^([0-9]+,[0-9]+\s*)+$/.test(r.outline) ||
        !Object.hasOwn(baseRooms, r.type || id)
      )
        throw Error('房间坐标不正确');
      const safe = {
        name: String(r.name).slice(0, 36),
        area: Number(r.area),
        floor: Number(r.floor),
        type: r.type || id,
        outline: r.outline,
        items: Object.fromEntries(
          Object.entries(r.items).filter(
            ([k, v]) => Object.hasOwn(gear, k) && Number.isSafeInteger(v) && v > 0,
          ),
        ),
      };
      for (const k of ['windowBox', 'mediaBox', 'anchor']) {
        if (!r[k]) continue;
        if (!Array.isArray(r[k]) || !r[k].every(Number.isFinite)) throw Error('请重新校准空间位置');
        safe[k] = r[k];
      }
      return [id, safe];
    }),
  );
}
function editionData(p, studio) {
  const rooms = cleanRooms(p),
    limits = publicLimits(p.rooms, p.analysis);
  const scenes = p.scenes
    .filter((s) => isPlayable(s, p, limits))
    .map((s) => {
      const steps = s.steps.map(({ room, brief, fx, icon, actions }) => ({ room, brief, fx, icon, actions }));
      return {
        key: s.key,
        name: s.name,
        icon: s.icon,
        intro: s.intro,
        silent: !!s.silent,
        mood: s.mood || '',
        theme: s.theme,
        steps,
        custom: !!s.custom,
      };
    });
  if (!scenes.length) throw Error('暂无可演示的联动，请补充设备或调整需求限制');
  return {
    rooms,
    limits,
    scenes,
    gear,
    systems,
    meta: { demo: p.demo, studio, music: p.music && !limits.quiet, floors: p.profile.floors },
  };
}
// 仅绑定影响讲解的内容。修改报价或无关房间时无需重录。
function narrationSignature(s, p) {
  const steps = s.steps.map(({ room, brief, actions, fx }) => {
    const r = p.rooms[room];
    const inventory = Object.keys(actions)
      .sort()
      .map((key) => [key, actions[key], r?.items[key]]);
    return [room, r?.floor, r?.name, brief, inventory, fx];
  });
  return JSON.stringify([
    s.name,
    s.intro,
    !!s.silent,
    s.mood || '',
    steps,
    publicLimits(p.rooms, p.analysis),
  ]);
}
function customNarration(s, p) {
  const saved = p.voiceOverrides?.[s.key];
  if (!saved || saved.signature !== narrationSignature(s, p)) return null;
  const { src, times, duration, lines } = saved.track || {};
  if (
    typeof src !== 'string' ||
    !/^data:audio\/mpeg;base64,[a-zA-Z0-9+/]+={0,2}$/.test(src) ||
    !Array.isArray(lines) ||
    lines.length !== s.steps.length + 2 ||
    !lines.every((v) => typeof v === 'string' && v.trim() && v.length <= 180) ||
    !Number.isFinite(duration) ||
    duration > 180 ||
    !Array.isArray(times) ||
    times.length !== lines.length ||
    times[0] !== 0 ||
    !times.every((t, i) => Number.isFinite(t) && t < duration && (!i || t > times[i - 1]))
  )
    return null;
  return { src, times, duration, lines };
}
function expressBank(includeCustom) {
  return PACK.express.map((original, i) => (includeCustom && PACK.localExpress[i]) || original);
}
// 新场景从实际动作起稿。只讲每一步的主要变化，具体参数仍可在设备明细中核对。
function narrationLines(scene, rooms) {
  const first = rooms[scene.steps[0].room].name;
  const opening = {
    阅读: '书翻到哪一页了？给自己留一点时间，接着往下读吧。',
    晚归: '这么晚才回来，辛苦了。咱们轻一点，别惊动家人。',
    回家: '到家了。先放下手里的东西，慢慢歇一会儿吧。',
    起夜: '夜里醒来，最怕突然亮起的强光。看看这一路，您觉得合适吗？',
    会客: '朋友快到了。进门的这一刻，您希望他们感受到什么？',
    欢迎: '好朋友来做客，坐下来，就像在自己家一样自在。',
    生日: '今天，想给寿星留一份什么样的惊喜呢？',
    观影: '今晚想看哪部电影？找个舒服的位置，咱们要开场啦。',
    用餐: '饭菜上桌，先把手里的事放一放。一起好好吃顿饭吧。',
    节日: '今晚，难得大家聚在一起。给家里添一点节日的气氛吧。',
    睡眠: '夜深了。今天的事，到这里就好，明天再说吧。',
    起床: '早安。伸个懒腰，新的一天，就从这里开始吧。',
    离家: '出门前，您总要回头看看吗？咱们一起检查一遍。',
  };
  const title = opening[scene.name] || '按您刚才的想法，咱们一起看看，家里会有什么变化。';
  const bridge =
    scene.steps.length === 1
      ? '来，看看' + first + '的变化。'
      : '接下来，咱们从' + first + '开始，走一遍吧。';
  const describe = (step, i) => {
    const { brief, room, fx, actions } = step;
    const place = rooms[room].name;
    const prefix =
      i === 0 ? place + '里，' : room === scene.steps[i - 1].room ? '接着，' : '再看' + place + '，';
    const keys = Object.keys(actions);
    const k = keys[0];
    const lights = {
      desk: '台灯',
      foot: '脚灯',
      spot: '筒射灯',
      tree: '景观灯',
      line: '灯带',
      pendant: '吊灯',
      bedlamp: '床头灯',
    };
    if (keys.length === 1 && lights[k] && fx.b != null) {
      const end =
        scene.name === '阅读' && fx.b > 0 && i === scene.steps.length - 1 ? '翻开书，慢慢读吧。' : '';
      return prefix + lights[k] + (fx.b ? '慢慢亮到百分之' + fx.b + '。' : '轻轻熄灭了。') + end;
    }
    if (keys.length === 1 && k === 'ac' && fx.t != null)
      return prefix + '空调调到了' + fx.t + '度。这个温度，您觉得舒服吗？';
    const spoken = brief
      .replace(/(\d+(?:\.\d+)?)%/g, '百分之$1')
      .replace(/(\d+(?:\.\d+)?)°C/g, '$1度')
      .replace(/\s*·\s*(\d+)K/g, '，色温$1开尔文')
      .replace(/\s*·\s*/g, '，')
      .replaceAll(' ', '');
    return prefix + spoken + '。';
  };
  return [title, bridge, ...scene.steps.map(describe)];
}
function voiceTrack(s, p, includeCustom = true) {
  const custom = includeCustom && customNarration(s, p);
  if (custom) return custom;
  const matched = matchNarration(s, p.rooms, expressBank(includeCustom));
  if (matched) return matched;
  const ref = baseScenes[s.theme];
  if (
    p.demo &&
    !s.custom &&
    s.name === ref?.name &&
    s.intro === ref.intro &&
    s.steps.every(({ room, brief, actions, fx }, i) => {
      const old = ref.steps[i];
      return (
        old &&
        old.room === room &&
        old.brief === brief &&
        JSON.stringify(old.actions) === JSON.stringify(actions) &&
        JSON.stringify(old.fx) === JSON.stringify(fx) &&
        p.rooms[room].name === baseRooms[room].name
      );
    }) &&
    s.steps.length === ref.steps.length
  )
    return (includeCustom && PACK.localTracks[s.theme]) || PACK.tracks[s.theme];
  const lines = narrationLines(s, p.rooms);
  const times = [0];
  for (const line of lines) times.push(times.at(-1) + Math.max(2.5, Math.min(12, line.length * 0.18)));
  return { duration: times.pop(), times, lines };
}
// 未获外发许可时，从源头排除定制音频、讲稿和时标。只导出本场所需字段。
function customerPage(p, images, studio = false, allowVoice = true, allowCustom = studio) {
  const data = editionData(p, studio);
  const tracks = data.scenes.map((s) => {
    const { lines, times, duration, src } = voiceTrack(s, p, allowVoice && allowCustom);
    return { lines, times, duration, src: allowVoice ? src : undefined };
  });
  const hasImage = images.every((src) => /^data:image\/(?:png|webp|jpeg);base64,[a-zA-Z0-9+/]+=*$/.test(src));
  if (!hasImage) throw Error('效果图格式无效');
  data.express = allowVoice
    ? expressBank(allowCustom).map(({ lines, times, duration, src }) => ({ lines, times, duration, src }))
    : [];
  const origin = p.demo ? '示范户型' : Object.keys(p.space.plans || {}).length ? '标定示意' : '模拟布局';
  const parts = {
    property:
      Number(p.profile.area) + '㎡ · ' + (p.profile.floors === 1 ? '单层' : '双层') + ' · ' + esc(p.style),
    caption: origin + ' · ' + (p.art?.some(Boolean) ? '含模型效果图' : '软装示意') + ' · 模拟联动',
    f1: images[0],
    f2: images[1] || 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==',
    edition: encode(data),
    tracks: encode(tracks),
  };
  return PACK.frame.replace(/@@(\w+)@@/g, (_, key) => {
    if (!(key in parts)) throw Error('模板字段缺失');
    return parts[key];
  });
}
function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('qq-home-1', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('projects', { keyPath: 'id' });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(Error('其他窗口正在使用项目库'));
  });
}
function records(db) {
  return new Promise((resolve, reject) => {
    const req = db.transaction('projects').objectStore('projects').getAll();
    req.onsuccess = () => resolve(req.result.sort((a, b) => b.updated - a.updated));
    req.onerror = () => reject(req.error);
  });
}
// 同一读写事务校验旧修订号，跨窗口冲突时保留内存中的草稿。
function persist(db, snap, expected, remove = false) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction('projects', 'readwrite'),
      table = tx.objectStore('projects');
    const req = table.get(snap.id);
    req.onsuccess = () => {
      if ((req.result?.revision ?? null) !== expected) {
        tx.abort();
        return;
      }
      if (remove) table.delete(snap.id);
      else table.put(snap);
    };
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error || Error('其他窗口已修改项目，请保存为副本'));
  });
}
