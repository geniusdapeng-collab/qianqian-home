// 金额在输入边界才用元。计算、版本及意向均按整分保存。
const examplePrices = {
  host: 3680,
  hub: 680,
  panel: 328,
  screen: 1690,
  spot: 198,
  line: 258,
  pendant: 1290,
  bedlamp: 328,
  foot: 128,
  tree: 360,
  desk: 498,
  drape: 1190,
  sheer: 990,
  blind: 1380,
  ac: 3890,
  air: 380,
  heat: 328,
  climate: 168,
  fan: 490,
  vent: 6980,
  tv: 5599,
  projector: 12800,
  surround: 7490,
  speaker: 698,
  lock: 2290,
  contact: 128,
  motion: 368,
  lux: 190,
  cam: 780,
  leak: 136,
  smoke: 248,
  bell: 898,
  oven: 4990,
  hood: 3390,
  water: 2990,
  heater: 4690,
  seat: 4190,
  bot: 3190,
  washer: 6690,
};
const freeOfService = new Set([
  'oven',
  'hood',
  'water',
  'heater',
  'seat',
  'bot',
  'washer',
  'ac',
  'tv',
  'projector',
  'vent',
]);
const extras = [
  ['design', '专项设计', '独立灯光深化与照度方案'],
  ['parts', '辅材', '专用线材、线槽与配件'],
  ['works', '施工增项', '第三方开孔、布线与墙面复原'],
];
const clean = (value) => String(value ?? '').trim();
const clone = (value) => JSON.parse(JSON.stringify(value));
const pad = (n) => String(n).padStart(2, '0');
const dateText = (d) => [d.getFullYear(), pad(d.getMonth() + 1), pad(d.getDate())].join('-');
const localTime = (stamp) => {
  const d = new Date(stamp);
  return dateText(d) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
};
const validDay = (date) => /^\d{4}-\d\d-\d\d$/.test(date) && dateText(new Date(date + 'T12:00')) === date;
const dec = (cents) => Math.floor(cents / 100) + '.' + pad(cents % 100);
const amount = (cents) => (cents == null ? '待核价' : '¥' + dec(cents).replace(/\B(?=(\d{3})+\.)/g, ','));
const space = (row) => row.floor + 'F · ' + row.room;
const chosen = (row) => JSON.stringify([row.id, row.key]);
const included = (line) => line.parts.filter((row) => row.selected);
const publicRoom = (id, room) =>
  /^(entry|living|dining|kitchen|hall|hallway|corridor|stairs|landing|foyer|lounge|guestwc|wc|public)$/i.test(
    room.type || id,
  ) || /玄关|门厅|入户|客厅|餐厅|客餐|厨房|西厨|走廊|过道|楼梯|客卫|会客厅|起居室/.test(room.name);
const fixedGear = (key) => key === 'host' || key === 'hub';
const plainField = (key) => !['__proto__', 'prototype', 'constructor'].includes(key);

export function toCents(input) {
  const raw = clean(input);
  if (!/^\d{1,8}(?:\.\d{1,2})?$/.test(raw)) return null;
  const [whole, fraction = ''] = raw.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
}

function priceRecord(q, key, demo, day) {
  const saved = q.prices?.[key];
  if (saved && (!saved.example || demo)) return { eligible: true, ...saved };
  if (demo && Object.hasOwn(examplePrices, key)) {
    const price = String(examplePrices[key]);
    return {
      brand: '示例系列',
      model: 'QQ-' + key.toUpperCase(),
      source: '虚构演示价',
      date: '2026-12-12',
      unitPrice: price,
      retail: price,
      eligible: !freeOfService.has(key),
      example: true,
    };
  }
  return { brand: '', model: '', source: '门店录入', date: day, unitPrice: '', retail: '', eligible: true };
}

function settings(q, demo) {
  const terms = {
    shop: '千千智能家',
    consultant: '',
    days: '15',
    install: '待工勘',
    tax: '待核实税费',
    exclusions: '未列明的设备、第三方土建与水电、现场拆改及恢复',
    next: '预约现场工勘，核实点位、供电、网络与施工条件。',
    ...q.terms,
  };
  const service = {
    mode: demo ? 'rate' : 'fixed',
    fixed: '',
    rate: demo ? '15' : '',
    scope: '普通方案、现场工勘、设备安装与联调、交付验收',
    provider: '本店',
    ...(!demo && q.service?.example ? {} : q.service),
  };
  return { terms, service };
}

// 仅从空间清单取数量。场景只用于说明暂缓的影响，不增加设备。
export function calculate(p, gear, now = new Date()) {
  const demo = p.demo === true;
  const profile = p.profile || {};
  const day = dateText(now);
  const q = p.quote || {};
  const { terms, service } = settings(q, demo);
  const errors = [];
  const open = [];
  const reasons = {};
  const fail = (field, msg) => {
    if (!Object.hasOwn(reasons, field)) {
      reasons[field] = msg;
      errors.push(msg);
    }
  };
  const cents = (value, field, name) => {
    const result = toCents(value);
    if (result == null && clean(value)) fail(field, name + '应为 0 至 99,999,999.99 元，最多两位小数');
    return result;
  };
  const add = (sum, value) => {
    if (!Number.isSafeInteger(value) || !Number.isSafeInteger(sum + value)) {
      fail('amount', '金额合计超出计算上限，请检查用量和单价');
      return sum;
    }
    return sum + value;
  };
  const expiry = new Date(now);
  const days = Number(terms.days);
  if (!/^\d{1,3}$/.test(terms.days) || days < 1 || days > 365) fail('terms.days', '有效期须为 1 至 365 天');
  else expiry.setDate(expiry.getDate() + days - 1);
  for (const [key, label] of [
    ['shop', '门店名称'],
    ['next', '下一步'],
    ['exclusions', '排除项'],
  ]) {
    if (!clean(terms[key])) fail('terms.' + key, '请填写' + label);
  }
  const blocked = new Set((q.exclude || []).map((a) => JSON.stringify(a)));
  const lines = [];
  const rooms = [];
  const deferred = [];
  const sceneUse = new Map();
  for (const scene of p.scenes || []) {
    for (const step of scene.steps || []) {
      for (const key of Object.keys(step.actions || {})) {
        const token = JSON.stringify([step.room, key]);
        if (!sceneUse.has(token)) sceneUse.set(token, new Set());
        sceneUse.get(token).add(scene.name);
      }
    }
  }
  const byKey = new Map();
  for (const [id, room] of Object.entries(p.rooms || {})) {
    const area = { id, room: room.name, floor: room.floor, isPublic: publicRoom(id, room), parts: [] };
    for (const [key, n] of Object.entries(room.items || {})) {
      if (n === 0) continue;
      if (!Number.isInteger(n) || n < 1 || n > 9999 || !plainField(key) || !Object.hasOwn(gear, key)) {
        fail('stock.' + id + '.' + key, room.name + '的设备「' + key + '」或用量异常，请先核对空间清单');
        continue;
      }
      const [name, unit, group] = gear[key];
      if (!byKey.has(key)) {
        const record = priceRecord(q, key, demo, day);
        const line = { key, name, unit, group, record, parts: [], qty: 0, later: 0 };
        lines.push(line);
        byKey.set(key, line);
      }
      const line = byKey.get(key);
      const locked = fixedGear(key);
      const part = { id, key, room: room.name, floor: room.floor, name, unit, n, locked };
      const token = chosen(part);
      part.selected = locked || !blocked.has(token);
      part.scenes = [...(sceneUse.get(token) || [])];
      area.parts.push(part);
      line.parts.push(part);
      if (part.selected) line.qty += n;
      else {
        line.later += n;
        deferred.push(part);
      }
    }
    rooms.push(area);
  }
  lines.sort((a, b) => a.group - b.group);
  const active = lines.filter((line) => line.qty > 0);
  if (!active.length) {
    open.push('未选用设备');
    fail('stock', lines.length ? '请至少选用一种设备' : '请先在空间中配置设备和数量');
  }
  const brands = new Set();
  const missingBase = [];
  let equipmentCents = 0;
  let baseCents = 0;
  let count = 0;
  for (const line of lines) {
    const { record, qty, key, name } = line;
    const prefix = 'prices.' + key + '.';
    const verified = !!clean(record.source) && validDay(record.date);
    line.priceCents = cents(record.unitPrice, prefix + 'unitPrice', name + '单价');
    line.retailCents = cents(record.retail, prefix + 'retail', name + '零售基数');
    line.costCents = null;
    if (!qty) continue;
    count += qty;
    if (line.priceCents == null || !verified) {
      line.reason = line.priceCents == null ? '缺报价单价' : '需补价源或日期';
      open.push(name + ' · ' + line.reason);
    } else {
      line.costCents = add(0, line.priceCents * qty);
      equipmentCents = add(equipmentCents, line.costCents);
    }
    if (record.eligible && service.mode === 'rate') {
      if (line.retailCents == null || !verified) missingBase.push(name);
      else baseCents = add(baseCents, line.retailCents * qty);
      brands.add(clean(record.brand) || '未标品牌');
    }
  }

  let serviceCents = null;
  let serviceMethod = '';
  if (!clean(service.scope)) fail('service.scope', '请说明普通方案与安装调试的服务范围');
  if (!clean(service.provider)) fail('service.provider', '请填写服务方');
  if (service.mode === 'fixed') {
    serviceMethod = '整单固定';
    serviceCents = cents(service.fixed, 'service.fixed', '固定服务费');
    if (serviceCents == null) open.push('服务费 · 待门店核价');
  } else if (service.mode === 'included') {
    serviceMethod = '已含在设备报价中';
    serviceCents = 0;
  } else if (service.mode === 'rate') {
    const rate = toCents(service.rate);
    if (clean(service.rate) && (rate == null || rate > 10000))
      fail('service.rate', '服务费率应为 0 至 100%，最多两位小数');
    const reason = !brands.size
      ? '尚未选择适用设备'
      : brands.size > 1
        ? '适用设备跨品牌，请调整参与项或改用固定费'
        : missingBase.length
          ? '缺零售基数或价源（' + missingBase.join('、') + '）'
          : rate == null || rate > 10000
            ? '待核费率'
            : '';
    if (reason) open.push('服务费 · ' + reason);
    else serviceCents = Number((BigInt(baseCents) * BigInt(rate) + 5000n) / 10000n);
    const base = missingBase.length || !brands.size || brands.size > 1 ? '基数待核' : amount(baseCents);
    serviceMethod =
      '适用设备零售基数 ' + base + ' × ' + (clean(service.rate) ? clean(service.rate) + '%' : '费率待核');
  } else fail('service.mode', '请选择服务计费方式');

  let extraCents = 0;
  const additions = extras.map(([key, label, scope]) => {
    const entry = { key, label, scope, mode: 'off', price: '', ...q.extras?.[key] };
    if (!['off', 'included', 'survey', 'once'].includes(entry.mode))
      fail('extras.' + key + '.mode', '请选择' + label + '计费方式');
    if (entry.mode !== 'off' && !clean(entry.scope))
      fail('extras.' + key + '.scope', '请填写' + label + '范围');
    if (entry.mode === 'once') {
      entry.costCents = cents(entry.price, 'extras.' + key + '.price', label);
      if (entry.costCents == null) open.push(label + ' · 待核价');
      else extraCents = add(extraCents, entry.costCents);
    }
    if (entry.mode === 'survey') open.push(label + ' · 待勘测');
    return entry;
  });
  const gross = add(add(equipmentCents, serviceCents ?? 0), extraCents);
  const discountCents = cents(q.discount, 'discount', '整单优惠') ?? 0;
  if (discountCents > gross) fail('discount', '整单优惠不能高于已核价金额 ' + amount(gross));
  const totalCents = discountCents > gross ? gross : gross - discountCents;
  const budgetCents = toCents(profile.budget);
  const hasEquipmentPrice = active.some((line) => line.costCents != null);
  const hasPrice =
    hasEquipmentPrice ||
    additions.some((item) => item.costCents != null && item.mode === 'once') ||
    (service.mode !== 'included' && serviceCents != null);
  const pending = open.length + errors.length;
  const budgetDiffCents = pending || !budgetCents ? null : budgetCents - totalCents;
  const impacted = [...new Set(deferred.flatMap((part) => part.scenes))];
  return {
    demo,
    day,
    expiry: dateText(expiry),
    terms,
    service,
    client: clean(profile.name) || '业主',
    city: clean(profile.city),
    area: clean(profile.area),
    rooms,
    lines,
    count,
    deferred,
    impacted,
    open,
    errors,
    reasons,
    pending,
    equipmentCents,
    baseCents,
    serviceMethod,
    serviceCents,
    additions,
    extraCents,
    gross,
    discountCents,
    totalCents,
    total: totalCents / 100,
    hasEquipmentPrice,
    hasPrice,
    budgetCents,
    budgetDiffCents,
  };
}

function revisionOf(p) {
  // 主应用的 revision 在跟进时也可能递增。用可影响交付的内容判断报价是否已变。
  return JSON.stringify([
    p.demo,
    p.profile?.name,
    p.profile?.city,
    p.profile?.area,
    p.profile?.budget,
    Object.entries(p.rooms || {}).map(([id, r]) => [id, r.name, r.floor, r.items]),
    (p.scenes || []).map((s) => [s.name, s.steps?.map((t) => [t.room, t.actions])]),
    p.quote?.prices,
    p.quote?.exclude,
    p.quote?.service,
    p.quote?.terms,
    p.quote?.extras,
    p.quote?.discount,
  ]);
}

export function snapshot(p, gear, now = new Date()) {
  const sheet = calculate(p, gear, now);
  if (sheet.errors.length) throw new Error(sheet.errors[0]);
  const version = (p.quote?.history?.at(-1)?.version ?? 0) + 1;
  const stamp = now.getTime().toString(36).toUpperCase();
  const ref = 'QQ-' + stamp + '-V' + version;
  // 在序列化前去掉界面索引，历史不再从活动项目读取任何交付字段。
  const { rooms, reasons, ...copy } = sheet;
  return {
    version,
    ref,
    revision: p.revision,
    createdAt: now.toISOString(),
    signature: revisionOf(p),
    sheet: clone(copy),
  };
}

const eventNames = {
  accept: '认可本版报价',
  visit: '预约工勘',
  intent: '定金意向',
  done: '已跟进',
  withdraw: '已撤销意向',
};
function outstanding(events, reference) {
  return !events.some((e) => e.target === reference && (e.kind === 'withdraw' || e.kind === 'done'));
}
function promised(events) {
  const withdrawn = new Set(events.filter((e) => e.kind === 'withdraw').map((e) => e.target));
  return events
    .filter((e) => e.kind === 'intent' && !withdrawn.has(e.id))
    .reduce((sum, e) => sum + e.amountCents, 0);
}
// 示范项目可转为自定义项目，留存旧记录，但不把演示用意向当作实际预约或占用实际限额。
function sameUseEvents(quote, snap) {
  const versions = new Set(
    quote.history.filter((h) => h.sheet.demo === snap.sheet.demo).map((h) => h.version),
  );
  return (quote.events || []).filter((event) => versions.has(event.version));
}
export function followUp(quote, version, kind, data = {}, now = new Date()) {
  const snap = quote.history?.find((s) => s.version === version);
  if (!snap || !Object.hasOwn(eventNames, kind)) throw new Error('请先选择有效的报价版本');
  const events = sameUseEvents(quote, snap);
  const event = {
    id: (quote.events?.length ?? 0) + 1,
    version,
    kind,
    createdAt: now.toISOString(),
    note: clean(data.note),
  };
  if (event.note.length > 400) throw new Error('跟进备注限 400 字');
  if (kind === 'accept' && events.some((e) => e.version === version && e.kind === kind))
    throw new Error('已记录该版认可');
  if (kind === 'visit' || (kind === 'intent' && data.visit)) {
    const visit = new Date(data.visit);
    if (
      !/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(data.visit) ||
      !Number.isFinite(+visit) ||
      localTime(visit) !== data.visit.replace('T', ' ') ||
      visit <= now
    )
      throw new Error('请选择未来的有效工勘时间');
    if (events.some((e) => e.visit === data.visit && outstanding(events, e.id)))
      throw new Error('该时间已预约，无需重复记录');
    event.visit = data.visit;
  }
  if (kind === 'intent') {
    const contract = toCents(data.contract);
    const payment = toCents(data.payment);
    if (!contract) throw new Error('请填写实际主合同标的额，大于 0 且最多两位小数');
    if (!payment) throw new Error('拟付金额须大于 0 且最多两位小数');
    const remaining = Math.max(0, Math.floor(contract / 5) - promised(events));
    if (payment > remaining)
      throw new Error('累计拟付不能超过主合同标的额的 20%，本次最多 ' + amount(remaining));
    event.contractCents = contract;
    event.amountCents = payment;
    event.status = '仅意向，未收款';
  }
  if (kind === 'done' || kind === 'withdraw') {
    const target = events.find((e) => e.id === data.target && e.version === version);
    if (
      !target ||
      !['visit', 'intent'].includes(target.kind) ||
      (kind === 'withdraw' &&
        (target.kind !== 'intent' || events.some((e) => e.kind === 'withdraw' && e.target === target.id))) ||
      (kind === 'done' && !outstanding(events, target.id))
    )
      throw new Error('该记录已更新，请重新查看');
    event.target = target.id;
  }
  return event;
}

const escape = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (token) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[token],
  );
const badge = (label, tone = '') => `<span class="qq-tag ${tone}">${escape(label)}</span>`;
function activeNames(sheet) {
  const floors = new Map();
  for (const part of sheet.lines.flatMap(included)) {
    if (!floors.has(part.floor)) floors.set(part.floor, new Map());
    floors.get(part.floor).set(part.id, part.room);
  }
  return (
    [...floors.keys()]
      .sort((a, b) => a - b)
      .map((floor) => floor + 'F · ' + [...floors.get(floor).values()].join('、'))
      .join('　/　') || '未选用'
  );
}
const subtotal = (sheet) => (sheet.hasPrice ? amount(sheet.totalCents) : '待核价');
const gap = (sheet) => {
  if (sheet.pending) return '待核齐后比较预算';
  const diff = sheet.budgetDiffCents;
  if (diff == null) return '未设预算';
  if (diff === 0) return '与预算持平';
  return (diff > 0 ? '预算内余 ' : '超预算 ') + amount(Math.abs(diff));
};
const heading = (s) => (s.pending ? '已核价小计' : '本次选用合计');
const extraNames = { off: '未选', included: '已含', survey: '待勘测', once: '单列计费' };
const includedText = (row) => `${space(row)} × ${row.n}${row.unit}${row.locked ? '（共用）' : ''}`;
const listPrice = (n) => (n == null ? '待核' : dec(n));

function documentRows(snap) {
  const s = snap.sheet;
  const priceBasis = s.demo ? '示例价，仅供演示' : '门店初稿，待双方核实';
  const info = [
    ['报价编号', snap.ref, '版本', 'V' + snap.version, '价格说明', priceBasis],
    ['门店', s.terms.shop, '设计师', s.terms.consultant || '待指定', '客户称呼', s.client],
    ['出单时间', localTime(snap.createdAt), '有效至', s.expiry, '税费', s.terms.tax],
    ['城市', s.city || '待确认', '安装阶段', s.terms.install, '档案面积', s.area ? s.area + ' ㎡' : '待确认'],
    ['选用空间', activeNames(s)],
  ];
  const devices = s.lines
    .filter((line) => line.qty)
    .map((line) => [
      line.name,
      [line.record.brand, line.record.model].filter(Boolean).join(' · ') || '待选型',
      line.qty,
      line.unit,
      listPrice(line.priceCents),
      line.costCents == null ? line.reason : dec(line.costCents),
      line.record.eligible ? listPrice(line.retailCents) : '不参与',
      [line.record.source, line.record.date].filter(Boolean).join(' / ') || '待核',
      included(line).map(includedText).join('、'),
    ]);
  const costs = [
    ['设备小计', '按空间清单核量', s.hasEquipmentPrice ? dec(s.equipmentCents) : '待核价'],
    [
      '服务费 · ' + s.service.provider,
      s.service.scope + ' · ' + s.serviceMethod,
      s.service.mode === 'included' ? '已含' : listPrice(s.serviceCents),
    ],
    ...s.additions.map((x) => [
      x.label,
      x.scope,
      x.mode === 'once' ? listPrice(x.costCents) : extraNames[x.mode],
    ]),
    ['整单优惠', '一次性扣减', dec(s.discountCents)],
    [heading(s), '人民币（元）', s.hasPrice ? dec(s.totalCents) : '待核价'],
    ['预算对比', s.budgetCents ? amount(s.budgetCents) : '未设预算', gap(s)],
  ];
  const notes = [
    ...(s.open.length ? [['待定 ' + s.pending + ' 项', s.open.join('、') + '。以上仅为已核价部分。']] : []),
    ['不含项目', s.terms.exclusions],
    ['下一步', s.terms.next],
    ['说明', '本单为方案沟通初稿。现场条件、最终价格与交付范围以双方另行签订的合同为准。'],
  ];
  const deferred = s.deferred.map((part) => [
    space(part),
    part.name,
    part.n + part.unit,
    part.scenes.join('、') || '无直接场景联动',
  ]);
  return { info, devices, costs, notes, deferred };
}
const deviceHeader = [
  '设备',
  '品牌 / 规格',
  '数量',
  '单位',
  '单价',
  '金额',
  '零售基数 / 件',
  '价源 / 日期',
  '空间分摊',
];
const costHeader = ['收费项目', '范围与计费方式', '金额（元）'];
const deferredHeader = ['暂缓空间', '设备', '数量', '受影响场景'];
function csvCell(value) {
  const str = String(value ?? '');
  const safe = /^[\s\u0000-\u001f\u200b]*[=+\-@＝＋－＠]|^[\t\r\n]/u.test(str) ? "'" + str : str;
  return '"' + safe.replaceAll('"', '""') + '"';
}
export function quoteCSV(snap) {
  const { info, devices, costs, notes, deferred } = documentRows(snap);
  const rows = [
    ['智能家居方案报价 · 人民币（元）'],
    ...info,
    [],
    deviceHeader,
    ...devices,
    [],
    costHeader,
    ...costs,
    ...(deferred.length ? [[], deferredHeader, ...deferred] : []),
    [],
    ...notes,
  ];
  return '\ufeff' + rows.map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

function table(rows, header = null) {
  const cols = Math.max(...rows.map((row) => row.length));
  return `<table>${header ? `<thead><tr>${header.map((label) => `<th>${escape(label)}</th>`).join('')}</tr></thead>` : ''}
    <tbody>${rows.map((row) => `<tr>${row.map((item, i) => `<td colspan="${i === row.length - 1 ? 1 + cols - row.length : 1}">${escape(item)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}

function printDevices(devices) {
  return `<table class="items"><thead><tr><th>设备</th><th>品牌 / 规格</th><th>数量</th>
    <th>报价单价</th><th>金额</th><th>零售基数 / 件</th><th>价源 / 日期</th></tr></thead>
    ${devices
      .map(
        ([name, spec, qty, unit, price, cost, retail, source, rooms]) => `<tbody>
      <tr><td>${escape(name)}</td><td>${escape(spec)}</td><td>${escape(qty + unit)}</td>
      <td>${escape(price)}</td><td>${escape(cost)}</td><td>${escape(retail)}</td><td>${escape(source)}</td></tr>
      <tr><td colspan="7">分摊　${escape(rooms)}</td></tr></tbody>`,
      )
      .join('')}</table>`;
}

export function printHTML(snap) {
  const { info, devices, costs, notes, deferred } = documentRows(snap);
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${escape(snap.ref)} · 方案报价</title>
    <style>
    @page{size:A4;margin:14mm 10mm}body{font:12px/1.6 system-ui,sans-serif;color:#22332f;margin:0 auto}
    h1{font: bold 23px serif;margin:0 0 12px}h2{font: bold 15px serif;break-after:avoid}
    table{font-size:11px;line-height:1.5;width:100%;border-collapse:collapse;margin-bottom:14px}
    th,td{padding:5px;text-align:left;border-bottom:1px solid #ccc;max-width:175px;overflow-wrap:anywhere;vertical-align:top}
    th{color:#165246;border-bottom:1.5px solid}tr{break-inside:avoid}
    td:first-child{min-width:60px} .cost td:last-child{min-width:96px;text-align:right}
    .items tbody{break-inside:avoid}.items tr:first-child td{border-bottom:0;padding-bottom:2px}
    .items tbody tr:last-child td{padding-top:0;color:#556760;font-size:10px}
    .items th,.items tr:first-child td:nth-child(n+3):nth-child(-n+6){white-space:nowrap}
    .items tr:first-child :is(th,td):nth-child(n+4):nth-child(-n+6){text-align:right}
    .items tr:first-child td:nth-child(5){font-weight:700}
    .cost tr:nth-last-child(2){font-weight:700;font-size:14px}
    @media screen{body{max-width:950px;padding:25px}}
    </style></head><body><h1>智能家居方案报价 ${snap.sheet.demo ? ' · 示例价，仅供演示' : ' · 初稿'}</h1>
    ${table(info)}<h2>费用与交付范围</h2><div class="cost">${table(costs, costHeader)}</div>
    ${table(notes)}<h2>选用设备 · 人民币（元）</h2>${printDevices(devices)}
    ${deferred.length ? `<h2>暂缓项目 · 未计入本次费用</h2>${table(deferred, deferredHeader)}` : ''}
    </body></html>`;
}

function exportSnapshot(snap, mode) {
  if (mode === 'csv') {
    const url = URL.createObjectURL(new Blob([quoteCSV(snap)], { type: 'text/csv;charset=utf-8' }));
    try {
      const link = document.createElement('a');
      link.href = url;
      link.download = '千千智能家-报价-' + snap.ref + '.csv';
      link.click();
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    }
    return;
  }
  const win = window.open('', '_blank');
  if (!win) throw new Error('未能打开打印页，请允许本地页面弹窗后重试');
  win.opener = null;
  win.document.open();
  win.document.write(printHTML(snap));
  win.document.close();
  win.focus();
  win.print();
}

const btn = (action, label, style = '', disabled = false, extra = '') =>
  `<button type="button" data-qaction="${escape(action)}" class="qq-btn ${style}" ${extra} ${disabled ? 'disabled' : ''}>${escape(label)}</button>`;
const input = (path, title, value, hint = '', type = 'text', max = 80) =>
  `<input data-qfield="${escape(path)}" aria-label="${escape(title)}" placeholder="${escape(hint)}" value="${escape(value)}" maxlength="${max}"
    ${type === 'money' ? 'type="text" inputmode="decimal" class="qq-num"' : `type="${type}"`}>`;
const field = (path, title, value, hint, type, max) => {
  const control =
    max >= 200
      ? `<textarea rows="2" data-qfield="${escape(path)}" aria-label="${escape(title)}" maxlength="${max}" placeholder="${escape(hint)}">${escape(value)}</textarea>`
      : input(path, title, value, hint, type, max);
  return `<label class="qq-field">${escape(title)}${control}</label>`;
};
const options = (labels, current) =>
  Object.entries(labels)
    .map(
      ([value, label]) =>
        `<option value="${escape(value)}" ${value === current ? 'selected' : ''}>${escape(label)}</option>`,
    )
    .join('');
const select = (path, title, current, labels) =>
  `<label class="qq-field">${escape(title)}<select data-qfield="${escape(path)}" aria-label="${escape(title)}">${options(labels, current)}</select></label>`;
const actions = (disabled, history = false) =>
  `<div class="qq-row">${btn('csv', '导出 CSV', '', disabled)}${btn('print', '打印 / PDF', '', disabled)}
    ${history ? '' : btn('save', '保存报价版本', 'qq-primary', disabled)}</div>`;

function summary(s, q) {
  const latest = q.history?.at(-1);
  const versionText = latest ? '最近保存 V' + latest.version : '草稿';
  return `<div class="qq-hero">
    <div class="qq-grand"><div>${escape(heading(s))} ${s.demo ? badge('虚构示例价 · 仅演示', 'qq-gold') : badge('门店报价初稿')}</div>
      <strong>${s.errors.length ? '请修正录入' : subtotal(s)}</strong>
      <small>${s.count} 件设备　·　${s.lines.filter((l) => l.qty).length} 种规格　·　${escape(gap(s))}</small>
    </div>
    <div class="qq-hero-side">
      <div class="qq-sums">${[
        ['设备', s.hasEquipmentPrice ? s.equipmentCents : null],
        ['服务', s.serviceCents],
        ['增项', s.extraCents],
        ['优惠', s.discountCents],
      ]
        .map(
          ([name, n]) =>
            `<span>${name}<b>${name === '优惠' && n ? '−' : ''}${name === '服务' && s.service.mode === 'included' ? '已含' : amount(n)}</b></span>`,
        )
        .join('')}</div>
      ${actions(!!s.errors.length)}
    </div>
    </div>
    <div class="qq-status">
      <span>${escape(s.terms.shop)}　·　${escape(s.client)}　·　${escape(versionText)}　·　有效至 ${s.expiry}</span>
      ${s.errors.length ? badge(s.errors.length + ' 项需修正', 'qq-warn') : s.open.length ? badge(s.pending + ' 项待定', 'qq-warn') : badge('核价齐全')}
    </div>
    ${s.errors.length ? `<div class="qq-alert" role="alert">${s.errors.map(escape).join('　·　')}</div>` : ''}
    ${
      s.open.length
        ? `<details class="qq-pending"><summary>仅含已核价部分 · 查看 ${s.open.length} 项待定明细</summary>
      <p>${s.open.map(escape).join('　/　')}</p></details>`
        : ''
    }`;
}

function scopeView(s, systems, picked) {
  const selected = s.rooms.find((r) => r.id === picked) || s.rooms[0];
  const floors = [...new Set(s.rooms.map((r) => r.floor))].sort((a, b) => a - b);
  const selectable = (room) => room.parts.filter((row) => !row.locked);
  const allOn = (room) => selectable(room).every((part) => part.selected);
  const lineMap = new Map(s.lines.map((l) => [l.key, l]));
  return `<div class="qq-head"><div><h3>本次做哪些空间？</h3>
    <p>点房间核对数量，勾选本次采购。共用主机和网关始终保留。</p></div>
    <div class="qq-row">${btn('public', '只选公共区', '', !s.rooms.some((r) => r.isPublic && selectable(r).length))}
      ${btn('all', '选用全屋', '', !s.deferred.length)}</div></div>
    ${
      selected
        ? `<div class="qq-scope">
      <div class="qq-rooms">${floors
        .map(
          (floor) =>
            `<div class="qq-floor"><b>${escape(floor)}F</b></div>${s.rooms
              .filter((room) => room.floor === floor)
              .map((room) => {
                const checked = room.parts
                  .filter((part) => part.selected)
                  .reduce((sum, part) => sum + part.n, 0);
                const qty = room.parts.reduce((sum, part) => sum + part.n, 0);
                return `<div class="qq-room ${room === selected ? 'qq-here' : ''}">
          <input type="checkbox" aria-label="选用${escape(space(room))}" data-qroom="${escape(room.id)}" ${!selectable(room).length ? 'disabled' : ''}
            ${allOn(room) && qty ? 'checked' : ''} ${!allOn(room) && checked ? 'data-mixed' : ''}>
          ${btn('room', room.room, '', false, `data-rid="${escape(room.id)}" aria-pressed="${room === selected}"`)}
          <span>${checked}/${qty}</span></div>`;
              })
              .join('')}`,
        )
        .join('')}</div>
      <div class="qq-room-lines"><div class="qq-head"><h3>${escape(space(selected))}</h3>
        <span>本次选用 ${selected.parts.filter((part) => part.selected).reduce((sum, part) => sum + part.n, 0)} 件</span></div>
        ${
          selected.parts
            .map((part) => {
              const l = lineMap.get(part.key);
              const cost = !part.selected
                ? '暂缓'
                : l.costCents == null
                  ? '待核价'
                  : amount(part.n * l.priceCents);
              return `<label class="qq-part">
            <input type="checkbox" aria-label="选用${escape(space(part))}的${escape(part.name)}" data-qitem="${escape(chosen(part))}" ${part.locked ? 'disabled' : ''} ${part.selected ? 'checked' : ''}>
            <span><b>${escape(part.name)}</b>${part.locked ? badge('跨区共用') : ''}
              <small>${escape(systems[l.group] || '设备')} ${part.scenes.length ? ' · ' + escape(part.scenes.join('、')) : ''}</small></span>
            <span>${part.n} ${escape(part.unit)}</span><b>${escape(cost)}</b></label>`;
            })
            .join('') || '<p>还没有设备。请先在空间清单中添加。</p>'
        }
        <p>数量取自空间清单。暂缓只影响本次报价，演示仍保留完整方案。</p>
      </div></div>`
        : '<p>请先在空间页添加房间和设备，再回到这里核量。</p>'
    }
    <div class="qq-note"><b>本次涉及</b>　${escape(activeNames(s))}</div>
    ${
      s.deferred.length
        ? `<details class="qq-pending"><summary>暂缓 ${s.deferred.length} 个设备分项 · ${s.impacted.length ? '影响' + escape(s.impacted.join('、')) : '暂无直接场景依赖'}</summary>
      ${s.deferred.map((row) => `<p>${escape(includedText(row) + ' ' + row.name + '　·　' + (row.scenes.join('、') || '无直接场景联动'))}</p>`).join('')}</details>`
        : ''
    }`;
}

const lineAmount = (line) => (!line.qty ? '暂缓' : line.reason || amount(line.costCents));
function priceView(s, systems, filter) {
  const rows = s.lines.filter(
    (line) =>
      filter === 'all' ||
      (filter === 'pending' &&
        line.qty &&
        (line.reason || (s.service.mode === 'rate' && line.record.eligible && line.retailCents == null))) ||
      String(line.group) === filter,
  );
  return `<div class="qq-head"><div><h3>门店价目 · 按规格合并</h3>
    <p>报价单价与零售基数分开填写。展开名称可核对房间分摊、品牌与价源。</p></div>
    <select data-qfilter aria-label="筛选设备">${options({ all: '全部设备', pending: '只看缺价', ...systems }, filter)}</select></div>
    ${s.demo ? '<div class="qq-alert">当前为演示项目，价格均为虚构示例。真实项目从待核价开始。</div>' : ''}
    <div class="qq-grid-price qq-column"><b>设备 / 规格</b><span>选用数量</span><span>报价单价（元）</span><span>零售基数（元）</span><span>设备小计</span></div>
    ${
      rows
        .map((line) => {
          const record = line.record;
          const path = 'prices.' + line.key + '.';
          return `<div class="qq-price" data-line="${escape(line.key)}">
        <div class="qq-grid-price">
          <button class="qq-more" type="button" data-qaction="expand" aria-expanded="false">${escape(line.name)}
            <small data-qbrand>${escape([record.brand, record.model].filter(Boolean).join(' · ') || '填写品牌与型号')}</small>
          </button>
          <span>${line.qty} ${escape(line.unit)}${line.later ? `<small>暂缓 ${line.later}</small>` : ''}</span>
          <label><small>单价（元）</small>${input(path + 'unitPrice', line.name + '报价单价', record.unitPrice, '待核价', 'money')}</label>
          <label><small>零售基数（元）</small>${record.eligible ? input(path + 'retail', line.name + '零售基数', record.retail, '待核实', 'money') : '不参与计费'}</label>
          <b data-qcost>${escape(lineAmount(line))}</b>
        </div>
        <div class="qq-edit" hidden>
          <div class="qq-form">
          ${field(path + 'brand', '品牌', record.brand, '待选型')}
          ${field(path + 'model', '型号规格', record.model, '待选型')}
          ${field(path + 'source', '单价来源', record.source, '如门店价目表')}
          ${field(path + 'date', '核价日期', record.date, '', 'date')}</div>
          <label class="qq-inline"><input type="checkbox" data-qfield="${escape(path)}eligible" ${record.eligible ? 'checked' : ''}>适用比例服务费</label>
          <p>${line.parts.map((row) => escape(includedText(row)) + (row.selected ? '' : '（暂缓）')).join('　/　')}</p>
        </div>
      </div>`;
        })
        .join('') || '<p>这个筛选条件下没有设备，可改选其他分类。</p>'
    }`;
}

function feesView(s, q) {
  const { terms: t, service: v } = s;
  return `<div class="qq-head"><div><h3>服务与优惠</h3>
    <p>三种计费方式只用一种。普通方案与安装联调已包含时，请勿另列。</p></div><b data-fee>${amount(s.serviceCents)}</b></div>
    <div class="qq-form">
      ${select('service.mode', '服务计费', v.mode, { fixed: '固定金额', rate: '按适用设备零售基数', included: '已含在设备报价中' })}
      ${
        v.mode === 'fixed'
          ? field('service.fixed', '固定服务费（元）', v.fixed, '待核价', 'money')
          : v.mode === 'rate'
            ? field('service.rate', '门店费率（%）', v.rate, '待核实', 'money')
            : ''
      }
      ${field('service.provider', '服务方', v.provider)}
      ${field('discount', '整单优惠（元）', q.discount, '0.00', 'money')}
    </div>
    ${field('service.scope', '包含的交付范围', v.scope, '', 'text', 240)}
    <p class="qq-note" data-method>${escape(s.serviceMethod)}</p>
    ${v.mode === 'rate' ? '<p>在门店价目展开设备可调整是否适用。同一费率限同品牌选用项，缺基数暂不计服务费。</p>' : ''}
    <h3>可选费用</h3>
    ${s.additions
      .map(
        (item) => `<div class="qq-addon">
      ${select('extras.' + item.key + '.mode', item.label, item.mode, extraNames)}
      ${field('extras.' + item.key + '.scope', '范围与供应方', item.scope, '', 'text', 200)}
      ${item.mode === 'once' ? field('extras.' + item.key + '.price', item.label + '（元）', item.price, '待核价', 'money') : ''}
    </div>`,
      )
      .join('')}
    <h3>出单信息</h3>
    <div class="qq-form">
      ${field('terms.shop', '门店名称', t.shop)}
      ${field('terms.consultant', '设计师', t.consultant, '待指定')}
      ${field('terms.days', '有效天数（含出单日）', t.days, '1 至 365', 'text', 3)}
      ${select('terms.install', '安装阶段', t.install, { 待工勘: '待工勘', 前装: '前装', 后装: '后装' })}
      ${select('terms.tax', '税费口径', t.tax, { 待核实税费: '待核实税费', 含税: '含税', 未含税: '未含税' })}
    </div>
    ${field('terms.exclusions', '不含项目', t.exclusions, '没有请填无', 'text', 320)}
    ${field('terms.next', '下一步', t.next, '', 'text', 240)}
    <p>出单信息、房间名、品牌、价格来源与范围说明会出现在客户报价中。请避免写入联系方式和内部资料。</p>`;
}

function eventView(events, version) {
  return (
    events
      .filter((e) => e.version === version)
      .reverse()
      .map((e) => {
        const active = outstanding(events, e.id);
        const withdrawn = events.some((a) => a.kind === 'withdraw' && a.target === e.id);
        return `<div class="qq-event"><b>#${escape(e.id)}　${escape(eventNames[e.kind])}${e.target ? ' #' + escape(e.target) : ''}</b>
      ${e.kind === 'intent' ? badge('仅意向，未收款', 'qq-gold') : ''}<small>${escape(localTime(e.createdAt))}</small>
      ${e.kind === 'intent' ? `<p>拟付 ${amount(e.amountCents)}　·　主合同标的额 ${amount(e.contractCents)}</p>` : ''}
      ${e.visit ? `<p>预约工勘　${escape(e.visit.replace('T', ' '))}</p>` : ''}
      ${e.note ? `<p>${escape(e.note)}</p>` : ''}
      <div class="qq-row">
        ${active && ['visit', 'intent'].includes(e.kind) ? btn('done', '标记已跟进', '', false, `data-ref="${escape(e.id)}"`) : ''}
        ${!withdrawn && e.kind === 'intent' ? btn('withdraw', '撤销本条意向', '', false, `data-ref="${escape(e.id)}"`) : ''}
      </div></div>`;
      })
      .join('') || '<p>本版还没有跟进记录。</p>'
  );
}

function historyView(p, snap, kind) {
  if (!snap)
    return `<div class="qq-empty"><h3>先保存这次报价</h3>
    <p>保存后可以回看原单、记录客户认可、工勘预约和定金意向。改价不会覆盖旧版。</p></div>`;
  const { version, sheet: s } = snap;
  const { history } = p.quote;
  const events = sameUseEvents(p.quote, snap);
  const rows = documentRows(snap);
  const accepted = events.some((e) => e.version === version && e.kind === 'accept');
  const pending = events.filter(
    (e) => ['visit', 'intent'].includes(e.kind) && outstanding(events, e.id),
  ).length;
  const outdated = revisionOf(p) !== snap.signature || history.at(-1).version !== version;
  const intent = kind === 'intent';
  return `<div class="qq-head"><div><h3>报价版本与到店跟进</h3><p>共 ${history.length} 版　·　项目待跟进 ${pending} 条</p></div>
    <select aria-label="查看报价版本" data-qversion>${[...history]
      .reverse()
      .map(
        (h) =>
          `<option value="${escape(h.version)}" ${h === snap ? 'selected' : ''}>V${escape(h.version)} · ${escape(localTime(h.createdAt))}</option>`,
      )
      .join('')}</select></div>
    <div class="qq-note">
      <div class="qq-head"><div><h3>V${escape(version)}　${heading(s)} ${subtotal(s)}</h3>
        <p>${escape(s.client)}　·　${escape(snap.ref)}　·　有效至 ${escape(s.expiry)}　${s.demo ? badge('仅演示', 'qq-gold') : ''}</p></div>
        ${actions(false, true)}</div>
      ${outdated ? '<p class="qq-alert">正在查看历史版本。下方导出和跟进均绑定这份原单。保存新报价可使用当前草稿。</p>' : ''}
      ${s.open.length ? `<p>待定 ${s.pending} 项　·　${s.open.map(escape).join('、')}</p>` : ''}
      <details><summary>展开原单与计价明细</summary>
        <div class="qq-scroll">${table(rows.info)}${table(rows.devices, deviceHeader)}${table(rows.costs, costHeader)}
          ${table(rows.notes)}${rows.deferred.length ? table(rows.deferred, deferredHeader) : ''}</div>
      </details>
    </div>
    <div class="qq-event-grid">
      <div><h3>记录 V${escape(version)} 跟进</h3>
        <p>仅保存在本项目内。不会收款、抵扣、发凭证或向客户发送消息。</p>
        <form data-qevent novalidate>
          ${select('kind', '跟进类型', kind, { accept: '认可本版报价', visit: '预约工勘', intent: '定金意向' })}
          ${kind === 'accept' && accepted ? '<p>本版已记录认可。</p>' : ''}
          ${
            intent
              ? `<div class="qq-split">
            ${field('contract', '主合同标的额（元）', '', '按实际合同填写', 'money')}
            ${field('payment', '拟付金额（元）', '', '请填写', 'money')}</div>
            <p>仅意向，未收款。门店限制累计拟付不超过主合同标的额的 20%。本项目已有 ${amount(promised(events))} 未撤销意向。</p>
            <p data-limit></p>`
              : ''
          }
          ${kind !== 'accept' ? field('visit', intent ? '预约工勘时间（可选）' : '预约工勘时间', '', '', 'datetime-local') : ''}
          <label class="qq-field">跟进备注<textarea data-qfield="note" maxlength="400" placeholder="记录待核事项与下次沟通重点"></textarea></label>
          <div role="alert" data-event-error hidden class="qq-alert"></div>
          <button class="qq-btn qq-primary" type="submit" ${kind === 'accept' && accepted ? 'disabled' : ''}>记录${escape(eventNames[kind])}</button>
        </form>
      </div>
      <div><h3>V${escape(version)} 跟进记录</h3>${eventView(events, version)}</div>
    </div>`;
}

export function mountQuote(root, p, api) {
  const { gear, systems = [] } = api;
  const q = (p.quote ||= {});
  const panel = document.createElement('div');
  panel.className = 'qq-quote';
  root.replaceChildren(panel);
  let tab = 'scope';
  let picked;
  let filter = 'all';
  let version = q.history?.at(-1)?.version;
  let kind = 'accept';
  let s = calculate(p, gear);
  const active = () => panel.isConnected && (!api.alive || api.alive());
  const find = (selector) => panel.querySelector(selector);
  const each = (selector, callback) => panel.querySelectorAll(selector).forEach(callback);
  const current = () => q.history?.find((h) => h.version === version);
  const changed = (message) => api.changed(message);

  function markErrors() {
    each('[data-qfield]', (field) => {
      const problem = s.reasons[field.dataset.qfield];
      field.setAttribute('aria-invalid', problem ? 'true' : 'false');
      if (problem) field.title = problem;
      else field.removeAttribute('title');
    });
  }

  function render() {
    const previous = panel.contains(document.activeElement) ? document.activeElement : null;
    const oldRoomTop = find('.qq-rooms')?.scrollTop || 0;
    const opened = new Set(
      [...panel.querySelectorAll('[data-line]')]
        .filter((node) => !node.querySelector('.qq-edit').hidden)
        .map((node) => node.dataset.line),
    );
    s = calculate(p, gear);
    const views = { scope: '逐房核量', price: '门店价目', fees: '服务与优惠', history: '版本与跟进' };
    panel.innerHTML = `<div class="qq-summary">${summary(s, q)}</div>
      <nav class="qq-tabs" aria-label="报价工作区">${Object.entries(views)
        .map(([key, name]) => btn('tab', name, '', false, `data-tab="${key}" aria-pressed="${tab === key}"`))
        .join('')}</nav>
      <section class="qq-main">${
        tab === 'scope'
          ? scopeView(s, systems, picked)
          : tab === 'price'
            ? priceView(s, systems, filter)
            : tab === 'fees'
              ? feesView(s, q)
              : historyView(p, current(), kind)
      }</section>`;
    each('[data-mixed]', (checkbox) => {
      checkbox.indeterminate = true;
    });
    if (find('.qq-rooms')) find('.qq-rooms').scrollTop = oldRoomTop;
    each('[data-line]', (row) => {
      if (!opened.has(row.dataset.line)) return;
      row.querySelector('.qq-edit').hidden = false;
      row.querySelector('.qq-more').setAttribute('aria-expanded', 'true');
    });
    markErrors();
    if (previous) {
      const id = ['qfield', 'qitem', 'qroom', 'rid', 'tab', 'qfilter', 'qversion', 'qaction'].find((key) =>
        Object.hasOwn(previous.dataset, key),
      );
      if (id)
        [...panel.querySelectorAll('input,select,button')]
          .find((node) => node.dataset[id] === previous.dataset[id])
          ?.focus({ preventScroll: true });
    }
  }

  function updateTotals() {
    s = calculate(p, gear);
    const expanded = find('.qq-summary details')?.open;
    find('.qq-summary').innerHTML = summary(s, q);
    if (expanded && find('.qq-summary details')) find('.qq-summary details').open = true;
    if (find('[data-method]')) find('[data-method]').textContent = s.serviceMethod;
    if (find('[data-fee]')) find('[data-fee]').textContent = amount(s.serviceCents);
    const lines = new Map(s.lines.map((line) => [line.key, line]));
    each('[data-line]', (node) => {
      const line = lines.get(node.dataset.line);
      node.querySelector('[data-qcost]').textContent = lineAmount(line);
      node.querySelector('[data-qbrand]').textContent =
        [line.record.brand, line.record.model].filter(Boolean).join(' · ') || '填写品牌与型号';
    });
    markErrors();
  }

  function excludeWhere(predicate, remove) {
    const blocked = new Set((q.exclude || []).map((a) => JSON.stringify(a)));
    for (const room of s.rooms) {
      for (const part of room.parts) {
        if (part.locked) blocked.delete(chosen(part));
        else if (predicate(part, room)) {
          if (remove(part, room)) blocked.add(chosen(part));
          else blocked.delete(chosen(part));
        }
      }
    }
    q.exclude = [...blocked].map((item) => JSON.parse(item));
    changed();
    render();
  }

  function updateField(target) {
    const [group, key, field] = target.dataset.qfield.split('.');
    if (![group, key, field].every(plainField)) return;
    const value = target.type === 'checkbox' ? target.checked : target.value;
    if (group === 'prices') {
      const rec = priceRecord(q, key, p.demo === true, s.day);
      (q.prices ||= {})[key] = { ...rec, [field]: value };
    } else if (group === 'extras') {
      (q.extras ||= {})[key] = { ...q.extras[key], [field]: value };
    } else if (group === 'terms') {
      q.terms = { ...q.terms, [key]: value };
    } else if (group === 'service') {
      q.service = { ...s.service, [key]: value, example: p.demo === true };
    } else if (group === 'discount') q.discount = value;
    else return;
    changed();
    if (target.matches('select,[type=checkbox]')) render();
    else updateTotals();
  }

  function record(type, data) {
    const event = followUp(q, version, type, data);
    (q.events ||= []).push(event);
    changed(type === 'intent' ? '已记录定金意向，未收款' : '已记录 · ' + eventNames[type]);
    if (type === 'accept') kind = 'visit';
    render();
  }

  panel.addEventListener('input', (event) => {
    const target = event.target;
    if (!active() || !target.matches('[data-qfield]') || target.matches('select,[type=checkbox]')) return;
    if (target.closest('form')) {
      find('[data-event-error]').hidden = true;
      const limit = find('[data-limit]');
      if (limit) {
        const contract = toCents(find('[data-qfield="contract"]').value);
        limit.textContent = contract
          ? '本次拟付上限 ' +
            amount(Math.max(0, Math.floor(contract / 5) - promised(sameUseEvents(q, current()))))
          : '';
      }
    } else updateField(target);
  });

  panel.addEventListener('change', (event) => {
    if (!active()) return;
    const target = event.target;
    const { qfield, qroom, qitem, qfilter, qversion } = target.dataset;
    if (qroom !== undefined) {
      picked = qroom;
      excludeWhere(
        (part) => part.id === qroom,
        () => !target.checked,
      );
    } else if (qitem)
      excludeWhere(
        (part) => chosen(part) === qitem,
        () => !target.checked,
      );
    else if (qfilter !== undefined) {
      filter = target.value;
      render();
    } else if (qversion !== undefined) {
      version = Number(target.value);
      kind = 'accept';
      render();
    } else if (qfield === 'kind') {
      kind = target.value;
      render();
    } else if (qfield && target.matches('select,[type=checkbox]')) updateField(target);
  });

  panel.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!active() || !event.target.matches('[data-qevent]')) return;
    const values = {};
    each('form [data-qfield]', (node) => {
      values[node.dataset.qfield] = node.value;
    });
    try {
      record(kind, values);
    } catch (err) {
      const box = find('[data-event-error]');
      box.hidden = false;
      box.textContent = err.message;
    }
  });

  panel.addEventListener('click', (event) => {
    const trigger = event.target.closest('button[data-qaction]');
    if (!active() || !trigger || trigger.disabled) return;
    const { qaction, rid, ref } = trigger.dataset;
    try {
      if (qaction === 'room') {
        picked = rid;
        render();
      }
      if (qaction === 'tab') {
        tab = trigger.dataset.tab;
        render();
      }
      if (qaction === 'public')
        excludeWhere(
          () => true,
          (_, room) => !room.isPublic,
        );
      if (qaction === 'all')
        excludeWhere(
          () => true,
          () => false,
        );
      if (qaction === 'expand') {
        const edit = trigger.closest('[data-line]').querySelector('.qq-edit');
        edit.hidden = !edit.hidden;
        trigger.setAttribute('aria-expanded', String(!edit.hidden));
      }
      if (qaction === 'done' || qaction === 'withdraw') {
        if (qaction === 'withdraw' && !window.confirm('撤销这条拟付意向？原记录保留在本版跟进中。')) return;
        record(qaction, { target: Number(ref) });
      }
      if (['csv', 'print', 'save'].includes(qaction)) {
        const fromHistory = Boolean(trigger.closest('.qq-main'));
        let snap = fromHistory ? current() : q.history?.at(-1);
        if (
          !fromHistory &&
          (qaction === 'save' ||
            !snap ||
            revisionOf(p) !== snap.signature ||
            snap.sheet.day !== dateText(new Date()))
        ) {
          snap = snapshot(p, gear);
          (q.history ||= []).push(snap);
          version = snap.version;
          kind = 'accept';
          changed('已记录报价 V' + version + (snap.sheet.pending ? ' · 仍有待定项' : ''));
          if (qaction === 'save') tab = 'history';
          render();
        }
        if (qaction !== 'save') exportSnapshot(snap, qaction);
      }
    } catch (err) {
      api.toast('未完成操作 · ' + err.message);
    }
  });
  render();
}
