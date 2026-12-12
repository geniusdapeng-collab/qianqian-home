import test from 'node:test';
import assert from 'node:assert/strict';
import { gear, baseRooms as rooms, baseScenes as scenes } from '../src/catalog.mjs';
import { toCents, calculate, snapshot, quoteCSV, printHTML, followUp } from '../src/quote.mjs';

const now = new Date('2026-12-12T12:00');
const price = (unitPrice, retail = unitPrice) => ({
  brand: '本地品牌',
  model: 'LX',
  source: '价单',
  date: '2026-12-01',
  unitPrice,
  retail,
});
const project = () => ({
  demo: false,
  profile: {
    name: '林先生',
    budget: '1200.50',
    area: 90,
    city: '北京',
    address: '私密地址',
    phone: '私密手机',
  },
  revision: 1,
  rooms: {
    living: { floor: 1, name: '客厅', items: { spot: 2, line: 1 } },
    master: { floor: 2, name: '主卧', items: { spot: 1, hub: 1 } },
  },
  scenes: [
    {
      name: '晚归',
      steps: [
        { room: 'living', actions: { spot: '亮' } },
        { room: 'master', actions: { spot: '暗' } },
      ],
    },
  ],
  quote: {
    prices: { spot: price('10.01', '10.03'), line: price('5.15'), hub: price('0') },
    service: { mode: 'fixed', fixed: '10.00' },
  },
});

test('按分解析，明确零价与缺价，拒绝负数、指数、超长金额及超精度输入', () => {
  assert.equal(toCents('99999999.99'), 9999999999);
  assert.equal(toCents('0.00'), 0);
  assert.equal(toCents(' 0.1 '), 10);
  for (const raw of [
    '',
    null,
    undefined,
    '1.003',
    '-1',
    '+9',
    '1e4',
    '.02',
    '100000000',
    NaN,
    '-0.00',
    Infinity,
  ])
    assert.equal(toCents(raw), null);
});

test('样板用量与 8 个场景解耦，重复使用仅计一次，不改变原清单', () => {
  const p = { demo: true, rooms, scenes, quote: {}, profile: {} };
  const before = JSON.stringify(p);
  const result = calculate(p, gear);
  assert.equal(result.pending, 0);
  assert.equal(result.lines.length, Object.keys(gear).length);
  assert.equal(
    result.count,
    Object.values(rooms)
      .flatMap((room) => Object.values(room.items))
      .reduce((a, b) => a + b, 0),
  );
  assert.equal(result.totalCents, calculate({ ...p, scenes: [...scenes, ...scenes] }, gear).totalCents);
  assert.equal(JSON.stringify(p), before);
  const real = calculate({ ...p, demo: false }, gear);
  assert.equal(real.totalCents, 0);
  assert.equal(real.open.length, result.lines.length + 1);
  assert.equal(
    real.lines.some((line) => line.record.example),
    false,
  );
});

test('按规格合并、归属房间、原单位、零价、预算、固定费及单次优惠', () => {
  const p = project();
  p.quote.discount = '0.28';
  p.quote.extras = {
    parts: { mode: 'once', price: '1.11' },
    design: { mode: 'included', price: '66' },
    works: { mode: 'off', price: '89' },
  };
  const s = calculate(p, gear);
  const l = s.lines.find((row) => row.key === 'spot');
  assert.deepEqual(
    l.parts.map((row) => row.n),
    [2, 1],
  );
  assert.deepEqual([l.unit, l.qty, l.costCents], ['盏', 3, 3003]);
  assert.equal(s.pending, 0);
  assert.equal(s.equipmentCents, 3518);
  assert.equal(s.serviceCents, 1000);
  assert.equal(s.totalCents, 4601);
  assert.equal(s.total, 46.01);
  assert.equal(s.budgetDiffCents, 115449);
});

test('按适用基数合计后四舍五入至分，固定、比例与已含互斥', () => {
  const p = project();
  p.quote.service = { mode: 'rate', rate: '25.00', fixed: '80' };
  p.quote.prices.line.eligible = false;
  const s = calculate(p, gear);
  assert.equal(s.baseCents, 3009);
  assert.equal(s.serviceCents, 752);
  p.quote.prices.spot.retail = '0.02';
  assert.equal(calculate(p, gear).serviceCents, 2);
  p.quote.service.mode = 'included';
  assert.equal(calculate(p, gear).serviceCents, 0);
  p.quote.service.mode = 'fixed';
  assert.equal(calculate(p, gear).serviceCents, 8000);
});

test('部分选用不移除共用网关，受影响场景明示，基数跟随勾选', () => {
  const p = project();
  p.quote.service = { mode: 'rate', rate: '10' };
  p.quote.exclude = [
    ['master', 'hub'],
    ['master', 'spot'],
  ];
  const s = calculate(p, gear);
  assert.equal(s.lines.find((x) => x.key === 'hub').qty, 1);
  assert.equal(s.deferred.length, 1);
  assert.deepEqual(s.impacted, ['晚归']);
  assert.equal(s.baseCents, 2521);
  assert.equal(s.serviceCents, 252);
  assert.equal(s.count, 4);
});

test('缺报价、基数、来源或待勘测时保留空值，不输出预算结余和全案合计', () => {
  const p = project();
  p.quote.service = { mode: 'rate', rate: '10' };
  p.quote.prices.line.source = '';
  p.quote.prices.spot.retail = '';
  p.quote.extras = { works: { mode: 'survey' } };
  const snap = snapshot(p, gear, now);
  const s = snap.sheet;
  assert.equal(s.serviceCents, null);
  assert.equal(s.pending, 3);
  assert.equal(s.equipmentCents, 3003);
  assert.equal(s.budgetDiffCents, null);
  assert.equal(s.expiry, '2026-12-26');
  for (const text of [quoteCSV(snap), printHTML(snap)]) {
    assert.match(text, /已核价小计/);
    assert.match(text, /待勘测/);
    assert.match(text, /需补价源/);
    assert.doesNotMatch(text, /本次选用合计|超预算|预算内余|私密/);
  }
});

test('不同品牌拒绝混用费率，示例价不流入真实项目', () => {
  const p = project();
  p.quote.service = { mode: 'rate', rate: '12' };
  p.quote.prices.line.brand = '另一个品牌';
  assert.match(calculate(p, gear).open.join(''), /跨品牌/);
  p.quote.prices.line.example = true;
  p.quote.service.example = true;
  const s = calculate(p, gear);
  assert.equal(s.serviceCents, null);
  assert.equal(s.equipmentCents, 3003);
});

test('不合法的价格、优惠、库存和有效期阻止出单，金额不变成负数', () => {
  for (const mutate of [
    (p) => {
      p.quote.discount = '45.19';
    },
    (p) => {
      p.quote.discount = '-1';
    },
    (p) => {
      p.quote.prices.spot.unitPrice = '1.001';
    },
    (p) => {
      p.quote.service = { mode: 'rate', rate: '100.01' };
    },
    (p) => {
      p.quote.terms = { days: '0' };
    },
    (p) => {
      p.rooms.master.items.hub = -1;
    },
    (p) => {
      p.rooms.living.items.spot = 1.1;
    },
    (p) => {
      p.rooms = {};
    },
  ]) {
    const p = project();
    mutate(p);
    assert.throws(() => snapshot(p, gear));
    assert.ok(calculate(p, gear).totalCents >= 0);
  }
  const p = project();
  p.quote.discount = '45.18';
  assert.equal(snapshot(p, gear).sheet.totalCents, 0);
});

test('历史版本冻结，导出转义公式和 HTML，剔除地址、手机与跟进记录', () => {
  const p = project();
  p.profile.name = '  =123';
  p.quote.terms = { shop: '@公式', consultant: '-1+"文本"' };
  p.quote.prices.spot.model = '<script>异常</script>';
  p.quote.prices.spot.source = '+1';
  const before = snapshot(p, gear, now);
  p.quote.history = [before];
  p.quote.events = [followUp(p.quote, 1, 'accept', { note: '私密备注' }, now)];
  p.quote.prices.spot.unitPrice = '998';
  p.rooms.master.name = '新房间';
  const next = snapshot(p, gear, now);
  assert.equal(next.version, 2);
  assert.notEqual(next.sheet.totalCents, before.sheet.totalCents);
  assert.equal(before.sheet.totalCents, 4518);
  assert.equal(p.quote.events[0].version, 1);
  const csv = quoteCSV(before);
  assert.ok(csv.startsWith('\ufeff'));
  for (const val of ["'=123", "'@公式", "'-1+", "'+1"]) assert.ok(csv.includes(val));
  assert.doesNotMatch(csv, /私密|新房间/);
  assert.doesNotMatch(printHTML(before), /<script>|私密|新房间/);
  assert.match(printHTML(before), /&lt;script&gt;/);
});

test('认可与预约独立，无合同可预约，过期和重复预约均阻止，跟进保留原记录', () => {
  const p = project();
  const q = p.quote;
  q.history = [snapshot(p, gear, now)];
  q.events = [followUp(q, 1, 'accept', {}, now)];
  assert.throws(() => followUp(q, 1, 'accept', {}, now));
  assert.throws(() => followUp(q, 7, 'visit', {}, now));
  for (const visit of ['2026-12-12T11:59', '2027-02-30T10:00', ''])
    assert.throws(() => followUp(q, 1, 'visit', { visit }, now));
  const info = { visit: '2026-12-15T09:30' };
  q.events.push(followUp(q, 1, 'visit', info, now));
  assert.throws(() => followUp(q, 1, 'visit', info, now));
  q.events.push(followUp(q, 1, 'done', { target: 2 }, now));
  assert.equal(q.events[1].visit, info.visit);
  assert.equal(q.events[2].target, 2);
});

test('意向按同项目跨版本累计，主合同标的额不以预算替代，整分上限和撤销', () => {
  const p = project();
  const q = p.quote;
  q.history = [snapshot(p, gear, now)];
  for (const [contract, payment] of [
    ['', '1'],
    ['100', '20.01'],
    ['100', '0'],
    ['100.04', '20.01'],
    ['100', '-1'],
    ['100', '0.001'],
  ]) {
    assert.throws(() => followUp(q, 1, 'intent', { contract, payment }, now));
  }
  const entry = { contract: '100.04', payment: '20.00' };
  q.events = [followUp(q, 1, 'intent', entry, now)];
  assert.equal(q.events[0].amountCents, 2000);
  assert.equal(q.events[0].status, '仅意向，未收款');
  q.history.push(snapshot(p, gear, now));
  assert.equal(q.history[0].sheet.totalCents, q.history[1].sheet.totalCents);
  assert.throws(() => followUp(q, 2, 'intent', { ...entry, payment: '0.01' }, now));
  q.events.push(followUp(q, 1, 'withdraw', { target: 1 }, now));
  assert.throws(() => followUp(q, 1, 'withdraw', { target: 1 }, now));
  assert.equal(followUp(q, 2, 'intent', entry, now).version, 2);
});

test('示范转自定义时保留旧版回溯，但示范意向不占用实际项目限额', () => {
  const p = project();
  p.demo = true;
  p.quote = {};
  const q = p.quote;
  q.history = [snapshot(p, gear, now)];
  const value = { contract: '1000', payment: '200', visit: '2027-10-20T08:00' };
  q.events = [followUp(q, 1, 'intent', value, now)];
  p.demo = false;
  q.history.push(snapshot(p, gear, now));
  const actual = followUp(q, 2, 'intent', value, now);
  assert.equal(actual.id, 2);
  assert.equal(actual.amountCents, 20000);
  assert.equal(q.history[1].sheet.hasPrice, false);
  assert.match(quoteCSV(q.history[1]), /"已核价小计","人民币（元）","待核价"/);
  assert.doesNotMatch(quoteCSV(q.history[1]), /示例|演示|合同标的/);
});
