const { rooms, scenes, gear, systems, meta, limits } = edition;
const escapeHTML = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const rows = Object.entries(rooms).flatMap(([id, r]) =>
  Object.entries(r.items)
    .filter(([, n]) => n > 0)
    .map(([key, n]) => {
      const [name, unit, group] = gear[key];
      return { id, room: r.name, floor: r.floor, key, name, n, unit, group };
    }),
);
const involves = (s, r) => s.room === r.id && Object.hasOwn(s.actions, r.key);
const related = (scene) => rows.filter((row) => scene.steps.some((s) => involves(s, row)));
const count = (list) => list.reduce((sum, r) => sum + r.n, 0);
const kinds = (list) => new Set(list.map((r) => r.key)).size;
