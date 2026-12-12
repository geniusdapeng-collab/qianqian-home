import test from 'node:test';
import assert from 'node:assert/strict';
import { baseRooms, gear } from '../src/catalog.mjs';
import { createRooms, spacesReady, updateFloors, renderSpace } from '../src/space.mjs';

const project = (floors = 1, area = 120) => ({
  demo: false,
  profile: { floors, area },
  space: {},
  rooms: createRooms(baseRooms, floors, area),
});
test('无图新建 · 一二层互相隔离，归一化坐标与热点、投影、窗帘和点位一致', () => {
  for (const [count, area] of [
    [1, 10],
    [2, 220],
    [2, 10000],
  ]) {
    const p = project(count, area);
    assert.ok(spacesReady(p));
    assert.equal(count, Math.max(...Object.values(p.rooms).map((r) => r.floor)));
    const list = Object.values(p.rooms);
    assert.equal(
      list.reduce((a, r) => a + (r.items.host || 0), 0),
      1,
    );
    assert.equal(
      list.reduce((a, r) => a + (r.items.hub || 0), 0),
      1,
    );
    assert.ok(Math.abs(area - list.reduce((a, r) => a + r.area, 0)) < 1);
    for (const r of list) {
      const [x, y, w, h] = r.box.map((n, i) => Math.round(n * (i % 2 ? 1024 : 1536)));
      assert.equal(
        r.outline,
        [
          [x, y],
          [x + w, y],
          [x + w, y + h],
          [x, y + h],
        ].join(' '),
      );
      for (const [a, b, c = 0, d = 0] of [r.anchor, r.windowBox, r.mediaBox].filter(Boolean)) {
        assert.ok(a >= x && b >= y && a + c <= x + w && b + d <= y + h);
      }
      for (const [k, v] of Object.entries(r.items)) {
        assert.ok(Object.hasOwn(gear, k) && Number.isSafeInteger(v) && v > 0);
      }
      assert.notEqual(r.items, baseRooms[r.type].items);
    }
    assert.ok(p.rooms.living.windowBox && p.rooms.living.mediaBox);
  }
});
test('楼层切换 · 保留未涉及房间和图纸，移除无关二层，样板从原始数据恢复', () => {
  for (const demo of [true, false]) {
    const p = project(2);
    p.demo = demo;
    if (demo) p.rooms = structuredClone(baseRooms);
    p.space = { plans: { 1: 'A', 2: 'B' }, estimates: { 1: 'C', 2: 'D' } };
    p.rooms.living.name = '一家人的客厅';
    p.rooms.living.items.ac = 9;
    const keep = structuredClone(p.rooms.living);
    updateFloors(p, baseRooms, 1);
    assert.equal(p.profile.floors, 1);
    assert.deepEqual(p.space, { plans: { 1: 'A' }, estimates: { 1: 'C' } });
    assert.ok(Object.values(p.rooms).every((r) => r.floor === 1));
    assert.ok(spacesReady(p));
    updateFloors(p, baseRooms, 2);
    assert.equal(p.profile.floors, 2);
    assert.ok(spacesReady(p));
    assert.ok(p.rooms.study.floor === 2);
    assert.deepEqual(p.rooms.living, keep);
    assert.notEqual(p.rooms.study, baseRooms.study);
  }
});
test('拒绝空层、非法坐标、越界、重叠、未知房间类型，拒绝提前渲染', async () => {
  for (const damage of [
    (p) => (p.rooms = {}),
    (p) => (p.profile.floors = 2),
    (p) => (p.rooms.living.type = 'constructor'),
    (p) => (p.rooms.living.name = ' '),
    (p) => (p.rooms.living.box[2] = NaN),
    (p) => (p.rooms.living.box[1] = 3),
    (p) => (p.rooms.living.box = [0, 0, 0, 0]),
    (p) => (p.rooms.living.box = p.rooms.child.box),
  ]) {
    const p = project();
    damage(p);
    assert.equal(spacesReady(p), false);
    await assert.rejects(renderSpace(p), /标定/);
  }
});
