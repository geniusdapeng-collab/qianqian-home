// 每场语速（%）与音高（Hz）的基础值。合成器和配音面板共用场景判定。
export const narrationProfiles = {
  回家: [-7, -4],
  观影: [-6, -5],
  用餐: [-5, -2],
  欢迎: [-3, 0],
  节日: [1, 3],
  睡眠: [-12, -7],
  起床: [-4, 2],
  离家: [-5, -3],
  生日: [0, 2],
  会客: [-5, -2],
  晚归: [-11, -7],
};
const keywords = [
  ['晚归', /晚归|夜归|加班|夜行|起夜|夜间/],
  ['生日', /生日|庆生/],
  ['睡眠', /睡眠|睡前|入睡|晚安|午休|安眠|阅读/],
  ['起床', /起床|早安|晨起|清晨|唤醒/],
  ['节日', /节日|过节|春节|聚会|派对|庆祝/],
  ['观影', /观影|电影|影院|影音/],
  ['用餐', /用餐|餐厅|晚餐|午餐|早餐|吃饭/],
  ['欢迎', /欢迎|迎宾|迎客/],
  ['会客', /会客|待客|来客|朋友|茶叙/],
  ['离家', /离家|外出|出门/],
];

export function resolveNarrationPreset(name) {
  const scene = typeof name === 'string' ? name.trim().replace(/模式$/, '') : '';
  if (Object.hasOwn(narrationProfiles, scene)) return scene;
  return keywords.find(([, pattern]) => pattern.test(scene))?.[0] || '回家';
}
