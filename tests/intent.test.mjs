import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { baseRooms, gear } from '../src/catalog.mjs';
import { analyzeInterview, compileIntent, publicLimits, allowedAction } from '../src/intent.mjs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const icons = runInNewContext(read('../player/icons.js') + '\nObject.keys(strokes)');
const compile = (text, rooms = baseRooms, insights = {}, profile = {}) =>
  compileIntent(text, rooms, insights, profile);
const valid = (text, rooms = baseRooms, insights = {}, profile = {}) => {
  const { scene, warnings } = compile(text, rooms, insights, profile);
  assert.ok(scene, text + ' ' + warnings.join(' '));
  assert.ok(icons.includes(scene.icon), scene.icon);
  assert.ok(scene.steps.length > 0 && scene.steps.length <= 8);
  for (const { room, icon, brief, fx, actions } of scene.steps) {
    assert.ok(Object.hasOwn(rooms, room));
    assert.ok(icons.includes(icon), icon);
    assert.ok(brief && Object.keys(actions).length > 0);
    for (const k of Object.keys(actions)) {
      assert.ok(gear[k] && rooms[room].items[k] > 0, room + ' ' + k);
      assert.ok(!['lock', 'cam', 'oven', 'heater', 'smoke', 'water'].includes(k));
      assert.ok(brief.includes(actions[k]), brief);
    }
    if (fx.b != null) assert.ok(Object.keys(actions).some((k) => gear[k][2] === 1));
    if (fx.cur != null) assert.ok(Object.keys(actions).some((k) => gear[k][2] === 2));
    if (fx.t != null) assert.ok(actions.ac);
    if (fx.music) assert.ok(actions.speaker && !scene.silent);
    if (fx.tv != null) assert.ok(actions.tv);
    if (fx.movie != null) assert.ok(actions.projector);
  }
  return scene;
};
const route = (scene) => scene.steps.map((s) => s.room);

test('空访谈不编造人物或活动，采用已有档案并给出具体追问', () => {
  const empty = analyzeInterview(' ');
  assert.equal(empty.members, '');
  assert.deepEqual(empty.priorities, []);
  assert.deepEqual(empty.evidence, []);
  assert.ok(empty.suggestions.length > 0);
  const a = analyzeInterview('', { members: '两位长者', focus: '节能', style: '北欧' });
  assert.equal(a.members, '两位长者');
  assert.ok(a.priorities.includes('节能'));
  assert.ok(a.preferences.includes('北欧'));
  assert.deepEqual(a.evidence, []);
});

test('访谈按原句举证，识别动线、偏好、家庭与冲突', () => {
  const text = '夫妻和女儿常住，老人起夜从主卧到卫生间。喜欢原木和爵士，希望播放音乐，但不要放音乐。';
  const a = analyzeInterview(text);
  for (const p of ['夫妻', '女儿', '老人']) assert.ok(a.members.includes(p));
  for (const p of ['起夜', '从主卧到卫生间']) assert.ok(a.priorities.includes(p));
  assert.ok(a.preferences.includes('原木') && a.preferences.includes('爵士'));
  assert.ok(a.constraints.includes('不要放音乐') && a.quiet);
  assert.ok(a.conflicts.some((t) => t.includes('安静')));
  assert.ok(a.evidence.length >= 4 && a.evidence.every((t) => text.includes(t)));
  assert.equal(analyzeInterview('没有孩子，夫妻两人').members, '夫妻');
});

test('新短句按活动分类，优先采用现有房间，音乐偏好与暖光跟随用户', () => {
  const a = analyzeInterview('太太喜欢爵士和原木');
  const b = valid('今天我老婆过生日，客厅和餐厅暖一点', baseRooms, a);
  assert.equal(b.name, '生日');
  assert.deepEqual(route(b), ['living', 'dining']);
  assert.ok(b.steps.every((s) => s.fx.k <= 3000 && s.fx.fest));
  assert.equal(b.mood, '爵士');
  assert.ok(b.steps.some((s) => s.actions.speaker?.includes('爵士')));
  const cases = [
    ['给父亲切一块蛋糕', '生日'],
    ['邀请几位老同学来家里坐坐', '会客'],
    ['小朋友要做功课啦', '阅读'],
    ['加班到很晚才到家', '晚归'],
    ['晨起洗漱', '起床'],
    ['想看一部电影', '观影'],
    ['准备就寝了', '睡眠'],
    ['今晚一起享用晚餐', '用餐'],
    ['明天新年啦', '节日'],
    ['我马上要出门了', '离家'],
    ['老人夜里起夜', '起夜'],
    ['下班到家了', '回家'],
  ];
  for (const [text, kind] of cases) assert.equal(valid(text).name, kind, text);
});

test('会客依照单层现有玄关与客厅，绝不自动开门', () => {
  const rooms = {
    door: { ...baseRooms.entry, type: 'entry' },
    lounge: { ...baseRooms.living, type: 'living' },
  };
  const s = valid('今天家里来客人了，欢迎一下', rooms);
  assert.deepEqual(route(s), ['door', 'lounge']);
  assert.equal(s.name, '会客');
  const mixed = compile('客人来了，请自动开门，客厅开灯', rooms);
  assert.ok(mixed.warnings.some((w) => w.includes('门锁')));
  assert.equal(mixed.scene.steps[0].room, 'lounge');
  assert.ok(mixed.scene.steps.every((step) => !step.actions.lock));
});

test('晚归照亮脚边，起夜走同层路线，主卧可保持暗', () => {
  const late = valid('深夜抱孩子回家，不要吵醒宝宝，儿童房不要点亮');
  assert.ok(late.silent && late.steps.every((s) => !s.actions.speaker && s.fx.b <= 20));
  assert.equal(late.steps[0].room, 'entry');
  assert.ok(late.steps[0].actions.foot);
  assert.ok(!route(late).includes('child'));
  const night = valid('起夜，主卧保持暗');
  assert.deepEqual(route(night), ['landing', 'bath']);
  assert.ok(night.steps.every((s) => s.actions.foot));
});

test('明确设备与参数按顺序编排，两种标点输入等价', () => {
  for (const text of [
    '先把餐厅吊灯调到四成，再把客厅空调设成二十五度，别放音乐',
    '先把餐厅吊灯调到四成再把客厅空调设成二十五度别放音乐',
  ]) {
    const scene = valid(text);
    assert.deepEqual(route(scene), ['dining', 'living']);
    const [first, second] = scene.steps;
    assert.deepEqual(Object.keys(first.actions), ['pendant']);
    assert.deepEqual(Object.keys(second.actions), ['ac']);
    assert.equal(first.fx.b, 40);
    assert.equal(second.fx.t, 25);
    assert.equal(scene.silent, true);
  }
  const chain = valid('先打开客厅灯带再调到40%，然后关掉书房台灯，最后客厅开电视');
  assert.deepEqual(route(chain), ['living', 'living', 'study', 'living']);
  assert.equal(chain.steps[1].fx.b, 40);
  assert.ok(chain.steps[1].actions.line);
  assert.equal(chain.steps[2].fx.b, 0);
  assert.equal(chain.steps[3].fx.tv, 1);
});

test('同一设备的亮度与色温合并，数字紧邻和分句皆可', () => {
  const s = valid('书房看书，亮度七成，色温4200K');
  assert.equal(s.steps.length, 1);
  assert.deepEqual(s.steps[0].fx, { b: 70, k: 4200 });
  assert.ok(s.steps[0].actions.desk);
  assert.equal(valid('书房点亮台灯，开到百分之四十').steps[0].fx.b, 40);
  const all = valid('客厅灯光50%色温3000K空调25度窗帘开一半音乐15%');
  assert.equal(all.steps.length, 1);
  assert.deepEqual(all.steps[0].fx, { b: 50, k: 3000, t: 25, cur: 50, fabric: '布', music: 1 });
  assert.match(all.steps[0].actions.speaker, /15%/);
  const mix = valid('客厅纱帘开到３０%，灯光百分之六十，色温三千五百K，空调二十六点五度');
  assert.deepEqual(mix.steps[0].fx, { cur: 30, fabric: '纱', b: 60, k: 3500, t: 26.5 });
});

test('超界数值逐项提示，含负数与 0，设备停用不退回默认开启', () => {
  const text = '客厅灯光120%，色温9000K，空调5度，窗帘开到130%，音乐音量150%';
  const { scene, warnings } = compile(text);
  assert.deepEqual(scene.steps[0].fx, { b: 100, k: 6500, t: 16, cur: 100, fabric: '布', music: 1 });
  assert.equal(warnings.length, 5);
  const low = compile('餐厅亮度-20%，空调35度');
  assert.equal(low.scene.steps[0].fx.b, 0);
  assert.equal(low.scene.steps[0].fx.t, 30);
  assert.equal(low.warnings.length, 2);
  const off = valid('客厅灯和窗帘都关掉，关闭空调，电视待机关机');
  assert.equal(off.steps[0].fx.b, 0);
  assert.equal(off.steps[0].fx.cur, 0);
  assert.equal(off.steps[0].fx.tv, 0);
  assert.equal(off.steps[0].fx.t, undefined);
});

test('不访问不存在的房间，不用别的设备替换明确指定但数量为零的吊灯', () => {
  const rooms = structuredClone(baseRooms);
  delete rooms.garden;
  rooms.dining.items.pendant = 0;
  const result = compile('先开庭院景观灯，再把餐厅吊灯调到四成，最后打开客厅新风', rooms);
  assert.deepEqual(route(result.scene), ['living']);
  assert.ok(result.warnings.some((w) => w.includes('庭院')));
  assert.ok(result.warnings.some((w) => w.includes('吊灯')));
  for (const n of [0, -1, NaN, 0.5, '1', null]) {
    rooms.dining.items.pendant = n;
    assert.equal(compile('餐厅吊灯调到一半', rooms).scene, null);
  }
});

test('自定义房名、同类型歧义与楼层限定按实际 id 匹配', () => {
  const rooms = {
    a: { type: 'living', name: '茶室', floor: 1, items: { spot: 1 } },
    b: { type: 'living', name: '阅览厅', floor: 2, items: { spot: 1 } },
  };
  assert.deepEqual(route(valid('茶室开灯，然后二楼客厅调到70%', rooms)), ['a', 'b']);
  assert.equal(compile('客厅开灯', rooms).scene, null);
  assert.ok(compile('客厅开灯', rooms).warnings.some((w) => w.includes('多间房')));
  assert.equal(compile('三楼客厅开灯', rooms).scene, null);
  assert.deepEqual(route(valid('客厅、餐厅和书房灯光打开')), ['living', 'dining', 'study']);
});

test('家庭限制应用于新句与旧场景，脱敏结果可重复计算，不复制原句和私密内容', () => {
  const marker = '私密标记7749';
  const a = analyzeInterview(marker + '不要音乐，儿童房不要联动，客厅不要开主灯，书房不要开窗帘');
  const limits = publicLimits(baseRooms, a);
  assert.equal(limits.quiet, true);
  assert.deepEqual(limits.blockedRooms, ['child']);
  assert.deepEqual(publicLimits(baseRooms, limits), limits);
  assert.equal(allowedAction('child', 'air', limits), false);
  assert.equal(allowedAction('living', 'speaker', limits), false);
  assert.equal(allowedAction('living', 'spot', limits), false);
  assert.equal(allowedAction('living', 'line', limits), true);
  assert.equal(allowedAction('study', 'blind', limits), false);
  assert.equal(allowedAction('dining', 'spot', limits), true);
  const text = '客厅打开主灯和灯带，儿童房开台灯，书房百叶帘打开，餐厅播放爵士';
  const direct = compile(text, baseRooms, a);
  assert.deepEqual(direct, compile(text, baseRooms, limits));
  assert.deepEqual(route(direct.scene), ['living']);
  assert.deepEqual(Object.keys(direct.scene.steps[0].actions), ['line']);
  assert.equal(direct.scene.silent, true);
  assert.ok(!JSON.stringify([limits, direct]).includes(marker));
});

test('同句否定优先，室内局部修改不影响其他房间', () => {
  const s = valid('生日，客厅只要灯带，别开主灯，餐厅开主灯，别放音乐');
  assert.equal(s.silent, true);
  assert.ok(s.steps.every((v) => !v.actions.speaker));
  assert.ok(s.steps[0].actions.line && !s.steps[0].actions.spot);
  assert.ok(s.steps[1].actions.spot);
  const room = valid('客厅不要开窗帘，只开空调26度');
  assert.deepEqual(room.steps[0].fx, { t: 26 });
});

test('空白、不支持、纯危险动作、否定活动、无户型或超长输入均保留原场景', () => {
  for (const text of [
    '',
    '   ',
    '我不想看电影',
    '昨天喝了咖啡',
    '我想买电视',
    '给客人开门',
    '帮我解锁',
    '关闭烟感',
    '启动烤箱',
    '打开燃气阀',
    '车库开灯',
    '客厅'.repeat(1001) + '开灯',
  ]) {
    const { scene, warnings } = compile(text);
    assert.equal(scene, null, text);
    assert.ok(warnings.length > 0);
  }
  assert.equal(compile('客厅开灯', {}).scene, null);
  assert.equal(compile('打开客厅窗帘', { living: { name: '客厅', items: { spot: 2 } } }).scene, null);
  const full = compile('全屋开灯，儿童房除外');
  assert.equal(full.scene.steps.length, 8);
  assert.ok(full.warnings.some((w) => w.includes('8 步')));
});

test('无需网络或浏览器对象，客户脚本与模块同结果，输入中的原话和标签不进入场景', () => {
  const script = read('../src/intent.mjs').replaceAll('export function ', 'function ');
  const offline = runInNewContext(script + '\n({compileIntent,publicLimits,allowedAction})', {});
  const text = '访谈标记9746 <script>私密内容</script>：今天生日，餐厅吊灯四成';
  const { scene } = compile(text);
  assert.ok(scene);
  assert.doesNotMatch(JSON.stringify(scene), /script|私密内容|9746/);
  const limits = publicLimits(baseRooms, { quiet: true });
  assert.equal(
    JSON.stringify(offline.compileIntent(text, baseRooms, limits)),
    JSON.stringify(compile(text, baseRooms, limits)),
  );
});

test('两个项目交替调用保持隔离，房间和档案只读', async () => {
  const rooms = structuredClone(baseRooms);
  const a = analyzeInterview('不要放音乐');
  const b = analyzeInterview('喜欢爵士乐');
  const before = JSON.stringify({ rooms, a, b });
  const results = await Promise.all(
    Array.from({ length: 16 }, async (_, i) => valid('生日', rooms, i % 2 ? a : b)),
  );
  results.forEach((s, i) => assert.equal(s.silent, Boolean(i % 2)));
  assert.equal(JSON.stringify({ rooms, a, b }), before);
});

test('纯禁乐只在有可用音箱时生成停止动作，已禁乐和无音箱时仍发出静音提示', () => {
  for (const phrase of ['别放音乐', '把音量设为0%', '关掉音乐', '静音']) {
    const scene = valid(phrase);
    assert.equal(scene.silent, true);
    assert.equal(scene.steps[0].fx.music, 0);
    assert.deepEqual(scene.steps[0].actions, { speaker: '停止播放' });
    assert.equal(publicLimits(baseRooms, { constraints: [phrase] }).quiet, true);
  }
  for (const [rooms, insights] of [
    [{ entry: baseRooms.entry }, {}],
    [baseRooms, { quiet: true }],
  ]) {
    const result = compile('别放音乐', rooms, insights);
    assert.equal(result.scene, null);
    assert.match(result.warnings.join(''), /静音/);
  }
});

test('访谈动线影响相应活动，明确现场范围覆盖推测路径，携带离线限制不泄露原话', () => {
  const insight = analyzeInterview('晚归从玄关到厨房，再到过道。主卧保持暗，不允许联动儿童房。');
  assert.ok(insight.priorities.includes('从玄关到厨房，再到过道'));
  assert.deepEqual(route(valid('晚归', baseRooms, insight)), ['entry', 'kitchen', 'stairs']);
  assert.deepEqual(route(valid('晚归只亮客厅灯', baseRooms, insight)), ['living']);
  const limits = publicLimits(baseRooms, insight);
  assert.equal(allowedAction('child', 'spot', limits), false);
  assert.equal(allowedAction('master', 'foot', limits), false);
  assert.equal(compile('儿童房打开台灯', baseRooms, limits).scene, null);
  assert.doesNotMatch(JSON.stringify(limits), /晚归|玄关|厨房|过道|主卧|儿童房/);
});

test('限定整层后可排除单间，关灯只作用于允许的实际灯具', () => {
  const a = valid('二楼全部关灯，除了儿童房');
  assert.ok(a.steps.every((s) => baseRooms[s.room].floor === 2 && s.room !== 'child' && s.fx.b === 0));
  assert.equal(compile('三楼全部关灯').scene, null);
  const b = valid('餐厅关灯', baseRooms, { constraints: ['餐厅不要动灯带'] });
  assert.deepEqual(Object.keys(b.steps[0].actions).sort(), ['pendant', 'spot']);
});

test('未知设备与温湿度、缺音箱不转成无关照明，局部能演示时保留其余动作', () => {
  for (const s of [
    '咖啡机调到80%',
    '客厅湿度50%',
    '主卧落地灯调至三成',
    '厨房别动窗帘，只放音乐',
    '儿童房空气净化器开到80%',
  ]) {
    assert.equal(compile(s).scene, null, s);
  }
  const mixed = compile('厨房打开油烟机，客厅空调调到二十六度');
  assert.deepEqual(route(mixed.scene), ['living']);
  assert.match(mixed.warnings.join(''), /油烟机/);
});

test('明确的顺序独立处理，各步不复用后续活动或其他空间参数', () => {
  const s = valid('客厅关灯，再去书房看书');
  assert.deepEqual(route(s), ['living', 'study']);
  assert.deepEqual(Object.keys(s.steps[0].actions).sort(), ['line', 'spot']);
  assert.ok(s.steps[1].actions.desk);
  assert.deepEqual(
    valid('餐厅吊灯先四成再六成').steps.map((s) => s.fx.b),
    [40, 60],
  );
  const sound = valid('客厅不要开灯只听音乐');
  assert.equal(sound.silent, false);
  assert.deepEqual(Object.keys(sound.steps[0].actions), ['speaker']);
});

test('样板每个房间逐设备验证显式开启和禁止，关闭音乐由静音用例覆盖', () => {
  const names = {
    pendant: '吊灯',
    spot: '主灯',
    line: '灯带',
    bedlamp: '床头灯',
    foot: '脚灯',
    desk: '台灯',
    tree: '景观灯',
    ac: '空调',
    air: '新风',
    fan: '排风扇',
    vent: '新风主机',
    heat: '地暖',
    drape: '布帘',
    sheer: '纱帘',
    blind: '遮阳帘',
    tv: '电视',
    speaker: '音乐',
    projector: '投影',
  };
  for (const [id, r] of Object.entries(baseRooms))
    for (const [key, name] of Object.entries(names)) {
      const phrase = '打开' + r.name + name;
      if (r.items[key] > 0) {
        const scene = valid(phrase);
        assert.deepEqual(route(scene), [id], phrase);
        assert.deepEqual(Object.keys(scene.steps[0].actions), [key], phrase);
      } else {
        const { scene, warnings } = compile(phrase);
        assert.equal(scene, null, phrase);
        assert.ok(warnings.length > 0);
      }
      if (key !== 'speaker') assert.equal(compile('不要开' + r.name + name).scene, null, phrase);
    }
});
