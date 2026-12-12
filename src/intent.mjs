// 独立作用域供工作台和离线客户页共用。仅从内置短句学习，不保存用户输入。
const localIntentEngine = (() => {
  const norm = (s) =>
    String(s ?? '')
      .normalize('NFKC')
      .replace(/\s+/g, '')
      .toLowerCase()
      .replace(/特别/g, '非常')
      .replace(/分别/g, '各自')
      .replace(/别墅/g, '住宅');
  const unique = (values) => [...new Set(values.filter(Boolean))];
  const inputList = (v) => (Array.isArray(v) ? v : [v || '']);

  // 每个样本是一个已标注的活动，不包含设备动作或播放脚本。
  const corpus = {
    生日: '生日|过生日|生日快乐|寿星许愿|给太太庆生|吹蜡烛|切蛋糕|庆祝生辰|过大寿|寿宴|给爷爷祝寿',
    会客: '会客|来朋友了|朋友来了|待客|迎宾|迎客|欢迎|客人来了|家里有客人|有访客|客人来访|朋友到访|朋友来家里坐坐|招待朋友|亲戚来做客|同事要来做客|朋友们来家聚一聚|请朋友上门|朋友来家里玩|来宾到了|有人来串门|接待客人',
    阅读: '阅读|看书|读书|看会儿书|看一会书|翻几页书|读小说|写作业|学习|办公|赶稿|写报告|专心工作|读绘本|看报纸|自习|做功课',
    晚归: '深夜回家|晚归|半夜回家|夜里回家|夜归|晚上到家|晚上进门|夜里到家|深夜返回|加班回来|很晚才到家|凌晨进门|抱孩子回家|孩子睡着回来了|夜间入户',
    回家: '回家|我到家了|回到家|进家门|进门后|回来了|下班进门|入户模式|放学回来|下班到家',
    起夜: '起夜|夜起|半夜去厕所|夜里上厕所|夜间如厕|半夜起身|夜间通行|夜里喝水|夜里去卫生间',
    睡眠: '睡眠|睡觉|就寝|晚安|准备入睡|我要睡了|睡前|午睡|午休|哄睡|休息一下',
    起床: '起床|早安|早上好|清晨唤醒|晨起|起身洗漱|天亮了|早起',
    观影: '看电影|电影之夜|观影|看大片|追剧|看剧|看球赛|看电视|看个片子|放电影|看一部电影',
    用餐: '用餐|吃饭|开饭|晚餐|晚饭|午餐|早餐|吃火锅|家宴|吃点东西|聚餐|进餐',
    节日: '过节|节日|过年|春节|跨年|庆祝|纪念日|派对|聚会|圣诞|家庭聚会|新年|约会|浪漫二人世界',
    离家: '离家|出门|外出|全家都走了|离开家|出差|上班去了|家里没人',
  };
  // 带 IDF 权重的最近邻分类。汉字只补充相似度，至少命中一段有效的连续词才推荐活动。
  function features(s) {
    const out = new Set();
    for (let i = 0; i < s.length; ++i)
      for (let n = 1; n <= 3 && i + n <= s.length; ++n) out.add(s.slice(i, i + n));
    return out;
  }
  const docs = [],
    frequency = new Map();
  for (const [label, examples] of Object.entries(corpus)) {
    for (const sample of examples.split('|')) {
      const grams = features(sample);
      docs.push({ label, grams });
      for (const g of grams) frequency.set(g, (frequency.get(g) || 0) + 1);
    }
  }
  const weights = new Map(
    [...frequency].map(([g, n]) => [g, (g.length === 1 ? 0.07 : 1) * Math.log((docs.length + 1) / n) ** 2]),
  );
  const normSquared = (set) => [...set].reduce((v, g) => v + (weights.get(g) || 0), 0);
  for (const doc of docs) doc.size = normSquared(doc.grams);
  const generic = new Set(
    '卫生间 请朋 工作 过生 卧室 给我 今天 家里 晚上 白天 朋友 孩子 夜间 夜里 深夜 半夜 凌晨 睡着 给我 爷爷 太太 我要 准备 电视 一下 打开 一会 会儿 进门 回来 家门 有人 上班 去卫 卫生 生间 早上 同事 亲戚 全家 过来'.split(
      ' ',
    ),
  );
  function recognize(s) {
    s = s.split(/取消|拒绝|不要|别|不用|不想|不许|不是|不会|不再|不看|不去|不做|不打算|不需要/)[0];
    if (!s || /门锁|开门|解锁|上锁|密码|买电视|有多少钱/.test(s)) return '';
    const query = features(s),
      size = normSquared(query);
    if (!size) return '';
    let winner = '',
      best = 0.29;
    for (const doc of docs) {
      let overlap = 0,
        hit = false;
      for (const g of doc.grams)
        if (query.has(g)) {
          if (g.length > 1 && !generic.has(g)) hit = true;
          overlap += weights.get(g);
        }
      const score = overlap / Math.sqrt(size * doc.size);
      if (hit && score > best) {
        best = score;
        winner = doc.label;
      }
    }
    if (winner === '回家' && /夜|加班|晚|凌晨|睡着|抱.{0,3}(?:娃|孩子)/.test(s)) return '晚归';
    if (winner === '节日' && /生日|寿星|庆生/.test(s)) return '生日';
    return winner;
  }

  const aliases = {
    entry: '玄关|门厅|入户区|门口',
    living: '客厅|起居室|会客区|客座区|大厅',
    dining: '餐厅|餐桌|饭厅|用餐区',
    kitchen: '厨房|灶间',
    cinema: '影音室|家庭影院|影院|视听室|影厅',
    garden: '庭院|花园|院子|院落',
    stairs: '楼梯走廊|一楼走廊|楼梯|走廊|过道|走道',
    wc: '客卫|公卫|次卫|厕所|洗手间|卫生间',
    utility: '设备间|家政间',
    master: '主卧室|主卧|主人房|卧室',
    closet: '衣帽间|更衣室',
    bath: '主卫|主卫生间|浴室',
    landing: '二楼走廊|二层走廊|楼上走廊|楼上过道',
    guest: '次卧|客房|客卧|老人房|父母房',
    child: '儿童房|孩子的房间|宝宝的房间|小孩的房间|女儿的房间|儿子的房间|孩子房|小孩房|宝宝房|女儿房|儿子房',
    study: '书房|工作室|阅读区|学习区',
    balcony: '阳台|露台',
  };
  const unknown =
    '会议室|茶水间|办公室|房间|游戏房|影音房|休闲室|储藏室|书屋|车库|车位|地下室|阁楼|泳池|健身房|茶室|琴房|游戏室|保姆房|书吧|酒窖|影音厅|阳光房|储物间|玄厅|杂物间|洗衣房|天台';
  const groups = {
    客餐厅: ['living', 'dining'],
    公共区: ['entry', 'living', 'dining', 'stairs'],
    全屋: [],
    全家所有房间: [],
    所有房间: [],
    所有卧室: ['master', 'guest', 'child'],
  };
  const titles = Object.fromEntries(
    Object.entries(aliases).map(([type, names]) => [type, names.split('|')[0]]),
  );
  const noMusic =
    /(?:别|不要|不许|不想|禁止|不用|无需|不需要|不装|不放|不播|不听|不喜欢|不接受|不能|不再|不响|不开|拒绝|避免|取消|关掉|关上|关闭|停掉|停播|停止|关|停|无|不允许)[^灯帘调扇视影]{0,6}(?:音乐|曲子|音箱|音响|歌单|歌|配乐|bgm|爵士|声音)|(?:音乐|音箱|音响|歌|配乐|bgm).{0,3}(?:不要|不播|别放|关闭|关掉|关了|不响|不放|停|静音|禁用|不开|不装)|静音|禁乐|不要声音|怕吵|别响|不出声|别出声|(?:别|不要|不|不能|不要去|避免).{0,3}(?:吵醒|吵到|打扰|惊醒)|(?:孩子|宝宝|小孩|幼儿|娃|家人|老人).{0,3}(?:睡着|睡了|睡觉|睡下|在睡)|(?:需要|要|请|保持|喜欢|希望|想|尽量|务必|偏好)安静|^安静$/;
  const musicWish =
    /(?:放|播|听|响起|来|喜欢|想要|保留|开启|打开|需要).{0,5}(?:音乐|歌|曲|爵士|钢琴|配乐|音响|音箱|bgm)/;
  const negative =
    /别|取消|禁止|严禁|不(?:允许|准|可|得|买|听|看|希望|碰|要|用|需要|想|许|能|装|放|播|开|动|亮|点|进|联动|接受|喜欢|打扰|参与|涉及|做|去|配|安装)|暂缓|避开|跳过|排除|除了|除外|例外|保持原样|保持不变|保持暗|保持黑暗|无需|谢绝|没有/;
  const genrePattern = /爵士|轻音乐|古典|钢琴|民谣|摇滚|流行|电子乐|纯音乐|舒缓|国风|蓝调|白噪音|自然声/;
  const tastes = [
    '暖白',
    '暖光',
    '暖色',
    '冷白',
    '冷光',
    '自然白',
    '柔光',
    '柔和',
    '低亮',
    '明亮',
    '原木',
    '奶油',
    '极简',
    '现代',
    '中式',
    '侘寂',
    '轻奢',
    '北欧',
    '侘寂风',
    '安静',
  ];
  const concerns = [
    '照明',
    '灯光',
    '节能',
    '安全',
    '安防',
    '预算',
    '便捷',
    '适老',
    '护眼',
    '隐私',
    '无障碍',
    '舒适',
    '宠物',
    '空气质量',
    '通风',
    '省电',
  ];
  const people =
    /(?:一家|我们家|家有)?[一二三四五六七八九十两\d]+口(?:之家|人)?|(?:[一二三四五六七八九十两\d]+(?:位|名|个|岁))?(?:老人|长辈|家人|父母|小孩(?:子)?|幼儿|婴儿|宝宝|孩子|儿童|女儿|儿子|小朋友|娃|狗狗|猫咪)|夫妻(?:俩|二人)?|夫妇|两口子|情侣|老公|老婆|太太|丈夫|妻子|爷爷|奶奶|外婆|外公|爸爸|妈妈|独居|一个人住|三代同堂|二人世界/g;
  const clauses = (s) =>
    String(s ?? '')
      .split(/[，,。！？!?；;、\n]|不过|但是|可是|然后|接着|最后|再把|再去|再让|但|却/)
      .map((t) => t.trim())
      .filter(Boolean);

  function analyzeInterview(text, profile = {}) {
    const lines = clauses(text),
      focus = inputList(profile.focus).flatMap(clauses);
    const originals = new Set(lines);
    const priorities = [],
      constraints = [],
      preferences = [],
      conflicts = [],
      evidence = [],
      suggestions = [],
      members = [];
    const styles = [norm(profile.style), ...focus].filter(Boolean);
    let quiet = false,
      wantsMusic = false,
      lastRoute = -1;
    for (const line of [...lines, ...focus]) {
      const s = norm(line),
        denied = negative.test(s),
        quietHere = noMusic.test(s);
      const roles = [...s.matchAll(people)]
        .filter((m) => !/(?:没有|无|不跟|不和|没|尚无)$/.test(s.slice(0, m.index)))
        .map((m) => m[0]);
      const kind = recognize(s);
      const route = s.match(/从[^。；,，]{1,14}(?:到|去|经过)[^。；,，]{1,14}/)?.[0];
      const interests = concerns.filter((v) => s.includes(v));
      const taste = [...tastes.filter((v) => s.includes(v)), s.match(genrePattern)?.[0]].filter(Boolean);
      if (roles.length) members.push(...roles);
      if (kind) priorities.push(kind);
      const continuation = lastRoute >= 0 && /^(?:再)?(?:到|经由|经过|去|进|进入)/.test(s);
      if (route) {
        lastRoute = priorities.length;
        priorities.push(route);
      } else if (continuation) priorities[lastRoute] += '，' + s;
      else lastRoute = -1;
      if (!denied && /灯|脚边|照明|亮点|要亮|有光|亮起|别太暗/.test(s)) priorities.push('照明');
      if (quietHere) quiet = true;
      if (denied || quietHere || /不超过|最多|上限|只要|只做|仅限|仅做|限定/.test(s)) constraints.push(line);
      if (!denied) {
        priorities.push(...interests);
        preferences.push(...taste);
        if (musicWish.test(s)) wantsMusic = true;
        if (
          /喜欢|偏爱|偏好|希望|习惯|习惯于|倾向|要亮|有光|暗一点|暖一点|(?:\d|[一二三四五六七八九])(?:成|度|%|k)|色温/.test(
            s,
          )
        )
          preferences.push(line);
      }
      if (
        kind ||
        roles.length ||
        route ||
        continuation ||
        interests.length ||
        taste.length ||
        denied ||
        quietHere ||
        musicWish.test(s) ||
        preferences.includes(line)
      )
        evidence.push(line);
    }
    for (const s of styles)
      if (!negative.test(s))
        preferences.push(...tastes.filter((v) => s.includes(v)), s.match(genrePattern)?.[0]);
    if (quiet && wantsMusic) conflicts.push('同时提出播放音乐与安静要求，先按静音处理，请核对适用时段。');
    for (const [name, re] of [
      ['灯光', /灯|照明/],
      ['窗帘', /窗帘|布帘|纱帘/],
      ['空调', /空调/],
      ['电视', /电视/],
    ]) {
      if (
        constraints.some((t) => negative.test(t) && re.test(t)) &&
        lines.some((t) => !negative.test(t) && re.test(t) && /打开|亮起|开启|安装|想要|调到|调至/.test(t))
      ) {
        conflicts.push(name + '有启用与限制两种要求，请核对涉及的房间与时段。');
      }
    }
    const known = String(profile.members || '');
    const family = known
      ? unique([known, ...members.filter((t) => !known.includes(t))]).join('、')
      : unique(members).join('、');
    if (!family) suggestions.push('家里常住几位，夜里谁最容易被声音或灯光吵醒？');
    if (!priorities.length) suggestions.push('最想先试哪件日常小事，例如回家、阅读或会客？');
    if (!priorities.some((t) => /^从/.test(t)))
      suggestions.push('从哪里开始，经过哪些房间，哪里要保留原样？');
    if (!preferences.length) suggestions.push('偏爱什么光色和亮度，有喜欢的曲风吗？');
    if (quiet) suggestions.push('试演默认静音，请核对其他时段能否播放音乐。');
    return {
      members: family,
      priorities: unique([...priorities, ...focus.filter((t) => !negative.test(t))]),
      constraints: unique(constraints),
      preferences: unique(preferences),
      conflicts,
      evidence: unique(evidence.filter((t) => originals.has(t))),
      suggestions,
      quiet,
    };
  }

  const numberWord = /[零〇一二两三四五六七八九十百千]+/g;
  function chineseNumber(word) {
    const digits = '零一二三四五六七八九',
      units = { 十: 10, 百: 100, 千: 1000 };
    let sum = 0,
      value = 0;
    for (const ch of word.replace(/两/g, '二').replace(/〇/g, '零')) {
      if (units[ch]) {
        sum += (value || 1) * units[ch];
        value = 0;
      } else value = value * 10 + digits.indexOf(ch);
    }
    return sum + value;
  }
  function quantities(s) {
    return s
      .replace(/百分之([零〇一二两三四五六七八九十百千\d.]+)/g, '$1%')
      .replace(/负(?=[\d零〇一二两三四五六七八九十百千])/g, '-')
      .replace(numberWord, (word, index, full) =>
        /^(?:成|度|摄氏度|开尔文|°|%|k|[点.][零一二三四五六七八九\d])/.test(
          full.slice(index + word.length),
        ) || /(?:亮度|色温|音量|开度|空调|温度|调到|设为|调至|设成)$/.test(full.slice(0, index))
          ? String(chineseNumber(word))
          : word,
      )
      .replace(
        /(\d+)点([零一二三四五六七八九\d])(?=度|成|摄氏度)/g,
        (_, a, b) => a + '.' + (/\d/.test(b) ? b : chineseNumber(b)),
      )
      .replace(/(-?\d+(?:\.\d+)?)成(半)?/g, (_, n, half) => String(10 * Number(n) + (half ? 5 : 0)) + '%');
  }
  const devices = {
    pendant: '吊灯',
    foot: '脚灯|地脚灯|夜灯|小夜灯',
    desk: '书桌灯|台灯|阅读灯',
    line: '灯带|灯条|线性灯',
    bedlamp: '床头灯',
    tree: '景观灯|庭院灯',
    spot: '主灯|大灯|筒射灯|筒灯|射灯|顶灯',
    light: '灯光|照明|灯|亮度|色温|光线',
    drape: '布帘|遮光帘',
    sheer: '纱帘',
    blind: '遮阳帘|百叶帘',
    curtain: '窗帘|帘子|开度',
    ac: '空调|室温|温度|温控',
    heat: '地暖',
    vent: '新风主机',
    air: '新风|换气|通风',
    fan: '排风扇|排气扇',
    speaker: '背景音乐|音乐|音箱|音响|配乐|歌单|放歌|歌曲|播歌|曲子|音量|bgm|爵士|轻音乐|钢琴曲|古典乐',
    tv: '电视机|电视',
    projector: '投影仪|投影机|投影',
  };
  const keys = Object.fromEntries(
    Object.entries(devices).flatMap(([k, words]) => words.split('|').map((w) => [w, k])),
  );
  const noun = new RegExp(
    Object.keys(keys)
      .sort((a, b) => b.length - a.length)
      .join('|'),
    'g',
  );
  const unsupported =
    /湿度|加湿器|除湿机|净化器|净水器|扫地机|机器人|洗衣机|洗烘机|洗碗机|油烟机|落地灯|壁灯|氛围灯|镜前灯|水龙头|车库门|冰箱|门铃|阳伞|电梯|晾衣架|喷淋|喂食器/g;
  const lampKeys = ['spot', 'pendant', 'desk', 'line', 'foot', 'bedlamp', 'tree'];
  const curtains = ['drape', 'sheer', 'blind'];
  const familyOf = (k) => (lampKeys.includes(k) ? 'light' : curtains.includes(k) ? 'curtain' : k);
  const labelOf = (k) => devices[k].split('|')[0];
  const stop =
    /关掉|关闭|关上|关了|合上|合拢|合起|拉上|拉拢|拉严|闭合|全关|停掉|停播|停止|熄灭|熄灯|关灯|关机|关空调|关电视|关投影|关音乐|关窗帘|暂停|^关|关$|^停|静音/;
  const bright =
    /要暖|暖一点|暖一些|暖点|暖黄|暖些|暖光|暖白|暖色|温暖|偏暖|调暖|调亮|亮些|亮一点|亮起来|亮起|亮灯|点亮|明亮|全亮|柔和|暗一点|暗些|调暗|暗点|暗下来|微光|柔光|低亮|冷白|冷光|白光|自然白|冷一点|\d+k/;
  const blockedRoom =
    /不允许|不准|不涉及|不做|不打扰|别打扰|不要打扰|不要动|别动|不动|跳过|排除|除了|除外|例外|避开|不参与|别进|不进|不要进|不联动|保持原样|保持不变|保持暗|保持黑暗|不要碰|别碰|不碰|不影响|不经过|别去|不要去|不要涉及/;
  const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  // 房间名优先；类型别名仅映射到真实存在的房间，歧义时不替用户选。
  function spatialIndex(rooms) {
    const list = Object.entries(rooms || {})
      .filter(
        ([id, r]) =>
          id && r && typeof r === 'object' && !['__proto__', 'constructor', 'prototype'].includes(id),
      )
      .map(([id, r]) => ({
        id,
        name: norm(r.name),
        type: r.type || id,
        floor: Number(r.floor) || 1,
        items: r.items || {},
      }));
    const names = new Map(
      Object.entries(aliases).flatMap(([k, words]) => words.split('|').map((w) => [w, k])),
    );
    const tokens = unique([
      ...list.map((r) => r.name),
      ...names.keys(),
      ...Object.keys(groups),
      ...unknown.split('|'),
    ]);
    const level = '(?:[一二三四五六七八九十\\d]{1,3}[楼层]|楼上|楼下)';
    const locate = new RegExp(
      level +
        '?(?:' +
        tokens
          .sort((a, b) => b.length - a.length)
          .map(escape)
          .join('|') +
        ')|' +
        level,
      'g',
    );
    function resolve(token, warn) {
      const prefix = token.match(/^([一二三四五六七八九十\d]+)[楼层]|^楼上|^楼下/)?.[0];
      const word = prefix ? token.slice(prefix.length) : token;
      const floor = !prefix
        ? 0
        : prefix === '楼上'
          ? 2
          : prefix === '楼下'
            ? 1
            : Number(prefix.slice(0, -1)) || chineseNumber(prefix.slice(0, -1));
      const available = list.filter((r) => !floor || floor === r.floor);
      if (prefix && !word) {
        if (!available.length) warn('当前户型未配置第 ' + floor + ' 层。');
        return available;
      }
      const group = groups[word];
      if (Array.isArray(group)) return available.filter((r) => !group.length || group.includes(r.type));
      let hits = available.filter((r) => r.name === token || r.name === word);
      const type = names.get(token) || names.get(word);
      if (!hits.length && type) hits = available.filter((r) => r.type === type);
      if (!hits.length && /走廊|过道|走道/.test(word))
        hits = available.filter((r) => ['landing', 'stairs'].includes(r.type));
      if (!hits.length && /^(?:卫生间|厕所|洗手间)$/.test(word))
        hits = available.filter((r) => ['bath', 'wc'].includes(r.type));
      if (!hits.length && word === '卧室')
        hits = available.filter((r) => ['guest', 'master', 'child'].includes(r.type));
      if (hits.length === 1) return hits;
      const safeName = names.has(word) || unknown.split('|').includes(word) ? token : '指定空间';
      warn(
        hits.length
          ? safeName + '对应多间房，请补上楼层或完整房名。'
          : '当前户型没有' + safeName + '，已跳过。',
      );
      return [];
    }
    return { list, locate, resolve };
  }

  // 由动作词与相邻参数构成设备短语。数字只在本短语内解释，如「窗帘 40% 灯光 60%」。
  function actionsIn(text) {
    const s = quantities(text),
      matches = [...s.matchAll(noun)],
      ops = [];
    if (
      /多少钱|价钱|价格|买一|想买|要买|买个|选购|哪里买|品牌|坏了|维修|费用|报价|安装费|型号|参数表|报价单/.test(
        s,
      )
    )
      return [];
    if (
      matches.length &&
      !matches.some((m) => familyOf(keys[m[0]]) === 'light') &&
      bright.test(s.slice(0, matches[0].index))
    ) {
      const prefix = s.slice(0, matches[0].index).split(/和|并|同时|加上/)[0];
      ops.push({ key: 'light', s: prefix });
    }
    if (!matches.length) {
      if (
        s.includes('未支持设备') ||
        /咖啡机|机器人|机器|饮水机|电器|冰箱|加热器|浴缸|热水|气温|天气|室外温度/.test(s)
      )
        return [];
      if (
        bright.test(s) ||
        /^(?:请|帮我|把|让|将|先|调|调节|设|成|到|给|在|为|至|开|改|设定|设置|调整|变|就|再|仅|只|留|保留|要|的|也|能|有|用|降|升|保持|亮|暗|都|是)*-?\d+(?:\.\d+)?%|调到一半|亮点|暗点/.test(
          s,
        )
      )
        ops.push({ key: 'light', s });
      else if (/\d(?:\.\d+)?(?:摄氏度|度|°c?)/.test(s)) ops.push({ key: 'ac', s });
      else if (musicWish.test(s) || genrePattern.test(s)) ops.push({ key: 'speaker', s });
      return ops;
    }
    let start = 0;
    for (const [i, m] of matches.entries()) {
      let end = matches[i + 1]?.index ?? s.length;
      const key = keys[m[0]],
        prev = ops.at(-1);
      if (matches[i + 1]) {
        const gap = s.slice(m.index + m[0].length, end);
        const verb = gap.match(
          /(?:(?:和|并且|同时|并|还要|还有|以及|再|又|把|将)?(?:不要|不要再|别|禁止|不许|不想|不用|不|无需)?(?:动|用|开|关|开到|开启|打开|关闭|关掉|停掉|关上|拉开|拉上|点亮|调节|播放|放点|放首|来点|放|播|听|调|设置|留|保留|开着|合上|只开|只要|以及|和|并且|同时|加上|配上|配|亮起|再))$/,
        )?.[0];
        if (verb) end -= verb.length;
      }
      const phrase = s.slice(start, end);
      start = end;
      const append =
        prev &&
        ((familyOf(prev.key) === familyOf(key) && ['色温', '亮度', '开度', '音量', '温度'].includes(m[0])) ||
          (key === 'speaker' && prev.key === 'speaker') ||
          (key === 'light' && prev.key !== 'light' && familyOf(prev.key) === 'light' && m[0] === '灯光'));
      if (append && !negative.test(phrase)) prev.s += phrase;
      else {
        const linked = prev && /^(?:和|以及|与|并|还有)/.test(phrase);
        const inherited =
          linked && negative.test(prev.s)
            ? '不要'
            : linked && stop.test(prev.s) && !/(?:打开|点亮|播放)/.test(phrase)
              ? '关闭'
              : '';
        ops.push({ key, s: inherited + phrase });
      }
    }
    if (ops.length > 1 && /都(?:关|停|合|不要|不)/.test(s)) {
      for (const op of ops) op.s = (/都不/.test(s) ? '不要' : '关闭') + op.s;
    }
    return ops;
  }
  function splitInstructions(text, index, warn) {
    const parts = [];
    let seq = 0;
    // 先按先后关系分段，避免同一个房间的两次动作相互覆盖。
    for (const section of norm(text)
      .replace(/(?:不要再|别再)/g, '不要')
      .replace(/、/g, '和')
      .split(
        /然后|接着|最后|之后|接下来|再(?=把|将|让|到|去|开|打|关|调|点|放|播|进|拉|设置|换|看|[一二三四五六七八九十\d]+(?:楼|成|%)|客厅|餐厅|主卧|书房|玄关)/,
      )) {
      for (const chunk of clauses(section)) {
        const mentions = [...chunk.matchAll(index.locate)];
        let start = 0,
          targets = [];
        function push(end) {
          const s = chunk
            .slice(start, end)
            .replace(index.locate, '')
            .replace(unsupported, (word) => {
              warn('当前试演暂不支持' + word + '。');
              return '未支持设备';
            });
          parts.push({
            s,
            seq,
            targets: unique(targets),
            explicit: targets.length > 0,
            ops: actionsIn(s),
            kind: recognize(s),
          });
          start = end;
          targets = [];
        }
        for (const [i, m] of mentions.entries()) {
          if (i > 0) {
            const prev = mentions[i - 1],
              gap = chunk.slice(prev.index + prev[0].length, m.index);
            if (!/^(?:和|跟|到|与|及|以及|还有|或|加上|再到|去|经过|、)*$/.test(gap)) push(m.index);
          }
          const found = index.resolve(m[0], warn);
          targets.push(...(found.length ? found : [null]));
        }
        push(chunk.length);
      }
      seq++;
    }
    // “客厅只要灯带，别开主灯，餐厅开主灯”中的否定只约束前一处。
    // 背景音乐只有一条音轨，任一位置的禁乐都让本次试演静音。
    let scope;
    for (const p of parts) {
      if (p.explicit) scope = p;
      else if (
        scope &&
        scope.seq === p.seq &&
        p.ops.some((op) => op.key !== 'speaker' && negative.test(op.s))
      ) {
        p.targets = scope.targets;
        p.explicit = true;
      }
    }
    return parts;
  }

  // 推荐的是活动所需的条件。实际房间、设备键、参数和步骤在本次运行时组合。
  const activities = {
    生日: { icon: 'spark', b: 65, k: 2700, types: ['living', 'dining'], mood: '欢快', fest: true },
    会客: { icon: 'users', b: 82, k: 3400, types: ['entry', 'living'], mood: '轻快' },
    阅读: { icon: 'bulb', b: 85, k: 4200, types: ['study', 'living', 'master'], one: true },
    晚归: { icon: 'moon', b: 14, k: 2300, types: ['entry', 'stairs', 'living'], quiet: true },
    回家: { icon: 'home', b: 72, k: 3100, types: ['entry', 'living', 'dining'], mood: '舒缓' },
    起夜: { icon: 'moon', b: 12, k: 2300, types: ['master', 'landing', 'bath'], quiet: true },
    睡眠: { icon: 'bed', b: 0, k: 2300, types: ['living', 'master'], quiet: true },
    起床: { icon: 'sun', b: 45, k: 3400, types: ['master', 'bath', 'dining'], mood: '清新' },
    观影: { icon: 'film', b: 12, k: 2500, types: ['cinema', 'living'], one: true },
    用餐: { icon: 'dining', b: 75, k: 3200, types: ['dining', 'living'], one: true, mood: '轻音乐' },
    节日: { icon: 'spark', b: 75, k: 2600, types: ['living', 'dining', 'garden'], mood: '欢快', fest: true },
    离家: { icon: 'shield', b: 0, k: 3000, types: ['entry', 'living', 'dining'], quiet: true },
    自定义: { icon: 'panel', b: 65, k: 3200, types: ['living'] },
  };
  const has = (room, k) =>
    Object.hasOwn(room.items, k) && Number.isInteger(room.items[k]) && room.items[k] > 0;
  function chooseLights(kind, r) {
    const prefer =
      kind === '阅读'
        ? ['desk', 'spot', 'bedlamp']
        : ['晚归', '起夜', '观影'].includes(kind)
          ? ['foot', 'line', 'bedlamp']
          : { dining: ['pendant'], garden: ['tree'], master: ['bedlamp'] }[r.type] || [];
    return unique([...prefer, ...lampKeys]);
  }
  const num = (s, re) => {
    const value = s.match(re)?.[1];
    return value == null ? undefined : Number(value);
  };
  function renderAction(key, s, activity, preferences, mood, warn) {
    const clampValue = (name, x, min, max, unit) => {
      const v = Math.min(max, Math.max(min, x));
      if (x !== v) warn(name + ' ' + x + unit + ' 超出试演范围，已调为 ' + v + unit + '。');
      return v;
    };
    const off = stop.test(s),
      family = familyOf(key);
    const ratio = num(s, /(-?\d+(?:\.\d+)?)%/) ?? (/一半|半开|半合|半拉|对半/.test(s) ? 50 : undefined);
    if (family === 'light') {
      const temp = num(s, /(-?\d+)\s*(?:k|开尔文)/) ?? num(s, /色温\D{0,4}?(-?\d+)/);
      const brightness =
        ratio ??
        num(
          s.replace(/色温[^\d]{0,4}-?\d+|-?\d+(?:k|开尔文)/g, ''),
          /(?:亮度|调至|调到|调成|开到|设为|设成|亮到|亮至)\D{0,3}?(-?\d+(?:\.\d+)?)(?!\d)/,
        );
      const b = off
        ? 0
        : clampValue(
            '亮度',
            brightness ??
              (/全亮|最亮/.test(s)
                ? 100
                : /微光|低亮/.test(s)
                  ? 15
                  : /暗/.test(s)
                    ? 30
                    : /亮一点|亮点|亮些|明亮|调亮/.test(s)
                      ? 85
                      : activity.b),
            0,
            100,
            '%',
          );
      const tone = /暖|冷|白光|自然白/.test(s) ? s : preferences;
      const k = clampValue(
        '色温',
        temp ??
          (/暖白/.test(tone)
            ? 3200
            : /暖|原木/.test(tone)
              ? Math.min(2800, activity.k)
              : /冷/.test(tone)
                ? 5400
                : /白光|自然白/.test(tone)
                  ? 4200
                  : activity.k),
        2200,
        6500,
        'K',
      );
      const fx = b ? { b, k } : { b };
      if (b && activity.fest) fx.fest = 1;
      return {
        fx,
        icon: key === 'pendant' ? 'lamp' : key === 'tree' ? 'tree' : 'bulb',
        value: b ? '调至 ' + b + '% · ' + k + 'K' : '关闭',
      };
    }
    if (family === 'curtain') {
      const amount = ratio ?? num(s, /(?:开度|开到|调至|调到)\D{0,3}?(-?\d+)/);
      const cur = clampValue(
        '窗帘开度',
        amount == null ? (off ? 0 : 100) : off ? 100 - amount : amount,
        0,
        100,
        '%',
      );
      return {
        fx: { cur, fabric: key === 'sheer' ? '纱' : '布' },
        icon: 'curtain',
        value: cur ? '开度 ' + cur + '%' : '完全闭合',
      };
    }
    if (key === 'ac' || key === 'heat') {
      if (off) return { fx: { status: labelOf(key) + '关闭' }, icon: 'temp', value: '关闭' };
      const temp = num(s, /(-?\d+(?:\.\d+)?)(?:度|摄氏度|°c?)/) ?? num(s, /(-?\d+(?:\.\d+)?)/);
      const t = clampValue(
        labelOf(key) + '温度',
        temp ?? (/暖/.test(s) ? 26 : /凉|冷/.test(s) ? 22 : 24),
        16,
        30,
        '°C',
      );
      return {
        fx: key === 'ac' ? { t } : { status: '地暖 ' + t + '°C' },
        icon: 'temp',
        value: '设为 ' + t + '°C',
      };
    }
    if (key === 'speaker') {
      const volume = clampValue('音量', ratio ?? num(s, /音量\D{0,3}?(-?\d+)/) ?? 18, 0, 100, '%');
      return off || volume === 0
        ? { fx: { music: 0 }, icon: 'mute', value: '停止播放' }
        : { fx: { music: 1 }, icon: 'music', value: '播放' + mood + ' · 音量 ' + volume + '%' };
    }
    if (key === 'tv' || key === 'projector')
      return {
        fx: { [key === 'tv' ? 'tv' : 'movie']: off ? 0 : 1 },
        icon: key === 'tv' ? 'tv' : 'film',
        value: off ? '关闭' : '开启',
      };
    const value = off ? '关闭' : /低速|静音|轻柔/.test(s) ? '低速送风' : '开启';
    return { fx: { status: labelOf(key) + value }, icon: 'wind', value };
  }

  // 导出只携带实际空间及设备键。原始访谈、家庭档案、原句和正向偏好不进入此对象。
  function restrictions(index, insights, parts) {
    const blockedRooms = new Set(),
      blockedActions = [];
    const quiet =
      Boolean(insights.quiet) ||
      parts.some(
        (p) =>
          noMusic.test(p.s) ||
          p.ops.some(
            (op) =>
              op.key === 'speaker' && (negative.test(op.s) || /音量(?:调到|为|设为)?0(?:%|$)/.test(op.s)),
          ),
      );
    for (const r of index.list) {
      const here = parts.filter((p) => p.targets.includes(r) || !p.explicit);
      if (
        (Array.isArray(insights.blockedRooms) && insights.blockedRooms.includes(r.id)) ||
        here.some((p) => p.explicit && !p.ops.length && (blockedRoom.test(p.s) || negative.test(p.s)))
      ) {
        blockedRooms.add(r.id);
        continue;
      }
      const keys = new Set(
        here.flatMap((p) => p.ops.filter((op) => negative.test(op.s)).map((op) => op.key)),
      );
      for (const key of Object.keys(r.items)) {
        if (!Object.hasOwn(devices, key) && key !== 'surround') continue;
        if (
          keys.has(key) ||
          keys.has(familyOf(key)) ||
          (Array.isArray(insights.blockedActions) &&
            insights.blockedActions.some((a) => a?.room === r.id && a.key === key))
        ) {
          blockedActions.push({ room: r.id, key });
        }
      }
    }
    return { quiet, blockedRooms: [...blockedRooms], blockedActions };
  }
  function publicLimits(rooms, insights = {}) {
    const index = spatialIndex(rooms);
    const parts = inputList(insights.constraints).flatMap((s) =>
      splitInstructions(s, index, () => undefined),
    );
    return restrictions(index, insights, parts);
  }
  function allowedAction(roomId, key, limits = {}) {
    if (limits.quiet && (key === 'speaker' || key === 'surround')) return false;
    if (limits.blockedRooms?.includes(roomId)) return false;
    return !limits.blockedActions?.some((a) => a.room === roomId && a.key === key);
  }
  function compileIntent(text, rooms, insights = {}, profile = {}) {
    const messages = new Set(),
      warn = (t) => messages.add(t);
    const done = (scene = null) => ({ scene, warnings: [...messages] });
    const source = norm(text);
    if (!source) {
      warn('请说出希望演示的房间、活动或设备。');
      return done();
    }
    if (source.length > 2000) {
      warn('输入超过 2000 字，请分段试演，避免漏掉限制。');
      return done();
    }
    const index = spatialIndex(rooms);
    if (!index.list.length) {
      warn('还没有可用房间，请先标注空间。');
      return done();
    }
    if (
      /门锁|开门|开大门|解锁|开防盗门|打开门|自动开门|门禁|上锁|密码|摄像头|报警|烟感|燃气|煤气|明火|烤箱|灶具|热水器|电源总闸|插座|放水|开窗(?!帘)/.test(
        source,
      )
    )
      warn('门锁、安防与高风险设备不参与文字联动，请由本人现场处理。');
    if (/定时|\d+分钟后|\d+秒后|\d+小时后|每天|每晚|每周/.test(source))
      warn('本次只演示先后顺序，不设置定时任务。');
    const parts = splitInstructions(source, index, warn);
    const limits = inputList(insights.constraints)
      .concat(inputList(profile.focus))
      .flatMap((s) => splitInstructions(s, index, () => undefined));
    const household = restrictions(index, insights, limits);
    const policy = restrictions(index, household, parts);
    const blocked = new Set(policy.blockedRooms);
    const allowed = (r, k) => allowedAction(r.id, k, policy);
    const isPositive = (op) => !negative.test(op.s);
    const events = unique(parts.map((p) => p.kind));
    const primary = events[0] || '自定义';
    const preferences = inputList(insights.preferences).concat(inputList(profile.style)).map(norm).join('，');
    const quiet = policy.quiet;
    const wantsMusic = parts.some((p) =>
      p.ops.some((op) => op.key === 'speaker' && isPositive(op) && !stop.test(op.s)),
    );
    const silent = quiet || (!wantsMusic && activities[primary].quiet === true);
    const mood =
      source.match(genrePattern)?.[0] ||
      preferences.match(genrePattern)?.[0] ||
      activities[primary].mood ||
      '轻音乐';
    const silenceRequest = parts.find(
      (p) =>
        p.ops.some((op) => op.key === 'speaker' && (noMusic.test(op.s) || negative.test(op.s))) ||
        /^(?:静音|禁乐|安静|保持安静|不要声音|别出声)$/.test(p.s) ||
        /音量(?:调到|为|设为)?0(?:%|$)/.test(p.s),
    );
    if (
      !events.length &&
      silenceRequest &&
      !parts.some((p) => p.ops.some((op) => op.key !== 'speaker' && isPositive(op)))
    ) {
      if (household.quiet) {
        warn('家庭已设置静音，本次保持静音。');
        return done();
      }
      const pool = silenceRequest.explicit ? silenceRequest.targets : index.list;
      const available = pool.filter(
        (r) => !blocked.has(r.id) && has(r, 'speaker') && allowedAction(r.id, 'speaker', household),
      );
      const target = available.find((r) => r.type === 'living') || available[0];
      if (!target) {
        warn('已按要求静音，所选空间没有可用音箱，不增加设备动作。');
        return done();
      }
      return done({
        name: '静音',
        icon: 'mute',
        intro: '停止本次演示的背景音乐。',
        silent: true,
        mood,
        steps: [
          {
            room: target.id,
            icon: 'mute',
            brief: '背景音乐停止播放',
            fx: { music: 0 },
            actions: { speaker: '停止播放' },
          },
        ],
      });
    }
    const steps = [];
    const candidates = (r, key, kind) =>
      key === 'light' ? chooseLights(kind, r) : key === 'curtain' ? curtains : [key];
    const selectKey = (r, key, kind) => candidates(r, key, kind).find((k) => has(r, k) && allowed(r, k));
    // 访谈中成对出现的起点与终点只用于相关活动，现场明确指定的空间优先。
    function interviewRoute(kind) {
      if (!['回家', '晚归', '起夜'].includes(kind)) return [];
      for (const entry of inputList(insights.priorities)) {
        const path = norm(entry);
        if (!path.startsWith('从')) continue;
        const rooms = unique([...path.matchAll(index.locate)].flatMap((m) => index.resolve(m[0], warn)));
        const from = rooms[0]?.type;
        if (
          rooms.length >= 2 &&
          (kind === '起夜'
            ? ['master', 'guest'].includes(from)
            : ['entry', 'garden', 'stairs'].includes(from))
        ) {
          return rooms.filter((r) => !blocked.has(r.id));
        }
      }
      return [];
    }
    function route(kind) {
      const specified = interviewRoute(kind);
      if (specified.length) return specified;
      const spec = activities[kind];
      let types = spec.types;
      if (kind === '起夜') {
        const main = index.list.find((r) => r.type === 'master');
        const near = (types) =>
          index.list.find((r) => types.includes(r.type) && (!main || r.floor === main.floor))?.type;
        types = ['master', near(['stairs', 'landing']), near(['bath', 'wc'])].filter(Boolean);
      }
      const picks = [];
      for (const type of types) {
        const r = index.list.find((r) => r.type === type && !blocked.has(r.id));
        if (r) {
          if (
            spec.one &&
            !selectKey(r, 'light', kind) &&
            !(kind === '观影' && (has(r, 'tv') || has(r, 'projector')))
          )
            continue;
          picks.push(r);
          if (spec.one) break;
        }
      }
      return picks;
    }
    let previousSeq = -1;
    function emit(r, op, kind, seq) {
      const title = titles[r.type] || '指定空间';
      if (blocked.has(r.id)) {
        warn(title + '按避让要求保持原样。');
        return;
      }
      if (op.key === 'speaker' && silent && !stop.test(op.s)) {
        warn('已按安静要求取消音乐。');
        return;
      }
      if (op.key === 'light' && stop.test(op.s)) {
        const lamps = lampKeys.filter((k) => has(r, k) && allowed(r, k));
        if (lamps.length) {
          for (const key of lamps) emit(r, { key, s: op.s }, kind, seq);
          return;
        }
      }
      const key = selectKey(r, op.key, kind);
      if (!key) {
        const forbidden = candidates(r, op.key, kind).some((k) => has(r, k) && !allowed(r, k));
        warn(title + (forbidden ? '已按限制跳过' : '未配置可用的') + labelOf(op.key) + '。');
        return;
      }
      const { fx, icon, value } = renderAction(key, op.s, activities[kind], preferences, mood, warn);
      let step = steps.at(-1);
      const overlap = step && Object.keys(fx).some((k) => Object.hasOwn(step.fx, k) && step.fx[k] !== fx[k]);
      if (!step || previousSeq !== seq || step.room !== r.id || overlap) {
        if (steps.length >= 8) {
          warn('一次最多试演 8 步，后续动作请另行输入。');
          return;
        }
        step = { room: r.id, icon, brief: '', fx: {}, actions: {} };
        steps.push(step);
        previousSeq = seq;
      }
      Object.assign(step.fx, fx);
      step.actions[key] = value;
      step.brief = Object.entries(step.actions)
        .map(([k, v]) => labelOf(k) + v)
        .join('，');
    }
    // 有地点就不扩大范围。无地点的指令延续上一个房间，独立活动才按住宅条件选路。
    let scope = null,
      currentKind = '自定义';
    const sections = new Map();
    for (const p of parts) {
      if (!sections.has(p.seq)) sections.set(p.seq, []);
      sections.get(p.seq).push(p);
    }
    for (const [seq, section] of sections) {
      const local = section.find((p) => p.kind)?.kind;
      if (local) {
        currentKind = local;
        scope = null;
      }
      const spec = activities[currentKind];
      const requests = new Map();
      const add = (r, op) => {
        if (!requests.has(r)) requests.set(r, []);
        if (!op) return;
        const ops = requests.get(r),
          prev = ops.at(-1);
        const parameter = op.key === 'light' && !/灯|照明/.test(op.s);
        const sameDevice = prev && familyOf(prev.key) === familyOf(op.key);
        if (
          prev &&
          ((parameter &&
            (sameDevice ||
              (!/亮度|色温|k/.test(op.s) && ['curtain', 'speaker'].includes(familyOf(prev.key))))) ||
            (sameDevice && /开度|音量|温度/.test(op.s)))
        ) {
          prev.s += '，' + op.s;
        } else {
          const previous = steps.at(-1);
          const priorKey = previous?.room === r.id ? Object.keys(previous.actions).at(-1) : null;
          const inherit = parameter && !prev && priorKey && familyOf(priorKey) === 'light';
          ops.push({ ...op, key: inherit ? priorKey : op.key });
        }
      };
      const positive = section.filter((p) =>
        p.ops.length ? p.ops.some(isPositive) : !blockedRoom.test(p.s) && !negative.test(p.s),
      );
      const named = positive.some((p) => p.explicit);
      const direct = positive.some((p) => p.ops.some(isPositive));
      const implicit = named ? [] : route(currentKind);
      if (
        local &&
        !named &&
        (!direct ||
          (!positive.some((p) => p.ops.some((op) => familyOf(op.key) === 'light')) &&
            !/只要|仅|只放|只开/.test(source)))
      )
        for (const r of implicit) add(r);
      if (!scope && named) scope = positive.find((p) => p.explicit).targets;
      for (const p of section) {
        if (p.explicit && (p.ops.length || positive.includes(p))) scope = p.targets;
        if (!positive.includes(p)) continue;
        const ops = p.ops.filter(
          (op) => isPositive(op) && !(op.key === 'speaker' && quiet && stop.test(op.s)),
        );
        if (!ops.length) {
          if (p.explicit && /也一样|相同|也要|同样|照旧/.test(p.s)) {
            const previous = [...requests.values()].at(-1) || [];
            for (const r of p.targets) for (const op of previous.slice()) add(r, op);
          } else if (p.explicit && currentKind !== '自定义') for (const r of p.targets) add(r);
          continue;
        }
        for (const op of ops) {
          let goals = scope;
          if (!goals && !named && currentKind !== '自定义' && familyOf(op.key) === 'light') goals = implicit;
          if (!goals) {
            const options = unique([...implicit, ...index.list]).filter(
              (r) => !blocked.has(r.id) && selectKey(r, op.key, currentKind),
            );
            goals = options.slice(0, 1);
            if (!goals.length) warn('当前没有可联动的' + labelOf(op.key) + '，请检查房间设备或家庭限制。');
          }
          for (const r of goals) add(r, op);
        }
      }
      if (!requests.size) continue;
      if (!scope) scope = [...requests.keys()].slice(-1);
      const withMusic =
        spec.mood &&
        !silent &&
        !wantsMusic &&
        !steps.some((s) => s.fx.music) &&
        !/只(?:要|开|调|让|用|保留)|仅/.test(source);
      const musicRoom = withMusic && [...requests.keys()].find((r) => selectKey(r, 'speaker', currentKind));
      if (withMusic && !musicRoom) warn('所选空间缺少可用音箱，已略过配乐。');
      for (const [r, ops] of requests) {
        if (
          local &&
          !ops.some((op) => familyOf(op.key) === 'light') &&
          (!ops.length || !/只要|仅|只放|只开/.test(source))
        )
          ops.unshift({ key: 'light', s: '' });
        else if (!ops.length && currentKind !== '自定义') ops.push({ key: 'light', s: '' });
        if (local === '观影' && !ops.some((op) => ['projector', 'tv'].includes(op.key))) {
          const screen = ['projector', 'tv'].find((k) => selectKey(r, k, currentKind));
          if (screen) ops.push({ key: screen, s: '' });
          else warn('所选空间没有可用的电视或投影，无法展示画面。');
        }
        if (r === musicRoom) ops.push({ key: 'speaker', s: '' });
        for (const op of ops) emit(r, op, currentKind, seq);
      }
    }
    if (!steps.length) {
      warn('没有匹配到可演示的动作，请补充房间和设备，例如「客厅灯光调到六成」。');
      return done();
    }
    const count = new Set(steps.map((s) => s.room)).size;
    const sound = steps.some((s) => s.fx.music === 1);
    const name = events.join(' · ') || '自定义联动';
    const intro =
      name +
      '，共 ' +
      count +
      ' 个空间、' +
      steps.length +
      ' 步。' +
      (sound ? '配乐选用' + mood + '。' : silent ? '本次保持安静。' : '');
    return done({
      name,
      icon: primary === '自定义' ? steps[0].icon : activities[primary].icon,
      intro,
      steps,
      silent: silent || !sound,
      mood,
    });
  }
  return { analyzeInterview, compileIntent, publicLimits, allowedAction };
})();

export function analyzeInterview(text, profile = {}) {
  return localIntentEngine.analyzeInterview(text, profile);
}

export function compileIntent(text, rooms, insights = {}, profile = {}) {
  return localIntentEngine.compileIntent(text, rooms, insights, profile);
}

export function publicLimits(rooms, insights = {}) {
  return localIntentEngine.publicLimits(rooms, insights);
}

export function allowedAction(roomId, deviceKey, limits = {}) {
  return localIntentEngine.allowedAction(roomId, deviceKey, limits);
}
