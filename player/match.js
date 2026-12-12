// 讲稿不念固定数值，只有房间、灯型、声音和明暗都与旁白一致才匹配。
function matchNarration(scene, rooms, bank) {
  const s = scene.steps;
  const fits = (i, name, key) => rooms[s[i]?.room]?.name === name && s[i].actions[key] && s[i].fx.b > 0;
  if (
    scene.name === '生日' &&
    s.length === 2 &&
    fits(0, '客厅', 'spot') &&
    s[0].fx.k <= 3200 &&
    fits(1, '餐厅', 'pendant') &&
    s[0].fx.music &&
    !scene.silent
  )
    return bank[0];
  if (
    ['欢迎', '会客'].includes(scene.name) &&
    s.length === 2 &&
    fits(0, '玄关', 'spot') &&
    fits(1, '客厅', 'spot') &&
    s[1].fx.music &&
    !scene.silent
  )
    return bank[1];
  if (
    scene.name === '晚归' &&
    s.length === 3 &&
    fits(0, '玄关', 'foot') &&
    /走廊/.test(rooms[s[1].room]?.name) &&
    s[1].actions.foot &&
    fits(2, '客厅', 'line') &&
    scene.silent &&
    s.every((x) => x.fx.b > 0 && x.fx.b < 20 && x.fx.k < 3000)
  )
    return bank[2];
  return null;
}
