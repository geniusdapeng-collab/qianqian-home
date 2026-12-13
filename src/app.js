const $ = (id) => document.getElementById(id);
const root = $('root'),
  dialog = $('dialog');
const steps = ['客户档案', '需求访谈', '户型与风格', '场景与设备', '客户演示', '报价与跟进'];
const icons = ['users', 'panel', 'layers', 'spark', 'play', 'list'];
let db,
  p,
  projects = [],
  section = 0,
  epoch = 0,
  request = 0,
  timer,
  saveQueue = Promise.resolve(),
  dirty = false;
const versions = new Map(),
  conflicts = new Set();
let undo = [],
  activeRoom = '',
  activeScene = 0,
  library = [],
  previewAudio = null,
  releaseNarration = null;
let sceneOnShow = 0;
const toast = (t) => {
  clearTimeout(timer);
  $('toast').textContent = t;
  timer = setTimeout(() => ($('toast').textContent = ''), 4000);
};
function issue(t) {
  $('warning').textContent = t;
  $('warning').hidden = !t;
}
function showError(e) {
  const msg = e.message || '操作未完成，请重试';
  if (!dialog.open) return toast(msg);
  let error = dialog.querySelector('[role=alert]');
  if (!error) {
    error = document.createElement('p');
    error.className = 'alert';
    error.role = 'alert';
    dialog.append(error);
  }
  error.textContent = msg;
}
function refresh() {
  $('project').textContent =
    (p.demo ? '示范 · ' : '') + (p.profile.name || '未命名') + '　/　' + p.profile.area + ' ㎡';
  $('saved').textContent = conflicts.has(p.id) ? '保存失败' : dirty ? '正在保存…' : '已保存到本机';
}
function changed(message) {
  p.updated = Date.now();
  p.revision++;
  const snap = clone(p);
  dirty = true;
  refresh();
  saveQueue = saveQueue.then(async () => {
    if (conflicts.has(snap.id)) return;
    try {
      if (!db) throw Error('本地存储不可用');
      await persist(db, snap, versions.get(snap.id) ?? null);
      versions.set(snap.id, snap.revision);
      if (p.id === snap.id && p.revision === snap.revision) dirty = false;
    } catch (err) {
      conflicts.add(snap.id);
      if (p.id === snap.id)
        issue('当前草稿未保存。' + err.message + '。请在「项目管理」下载私有备份或保存为副本。');
    } finally {
      refresh();
    }
  });
  if (message) toast(message);
}
window.onbeforeunload = (e) => {
  if (dirty || conflicts.size) {
    e.preventDefault();
    e.returnValue = true;
  }
};
function snapshotEdit(removedKey) {
  const state = clone({ rooms: p.rooms, custom: p.custom, locks: p.locks });
  // 撤销移除场景时只还原该场的配音，其他场次后续采用的录音不受影响。
  if (removedKey) {
    for (const name of ['voiceOverrides', 'voiceSettings']) {
      if (!p[name]?.[removedKey]) continue;
      (state.removed ??= []).push([name, removedKey, p[name][removedKey]]);
      delete p[name][removedKey];
    }
  }
  undo.push(state);
  if (undo.length > 15) undo.shift();
}
function activate(project) {
  p = project;
  library = [];
  undo = [];
  activeRoom = '';
  activeScene = 0;
  sceneOnShow = 0;
  issue(conflicts.has(p.id) ? '项目尚未写入本机，请另存副本或下载备份' : '');
  dirty = conflicts.has(p.id);
  go(0);
}
function download(blob, name) {
  const a = document.createElement('a'),
    link = URL.createObjectURL(blob);
  a.href = link;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(link), 60000);
}
const btn = (id, text, klass = '', ic = '') =>
  '<button type="button" class="btn ' +
  klass +
  '" id="' +
  id +
  '">' +
  (ic ? icon(ic, 17) : '') +
  text +
  '</button>';
const next = (n, t) => '<button class="btn dark" data-go="' + n + '">' + t + icon('arrow', 17) + '</button>';
const fields = (label, key, value, attr = '') =>
  '<label class="input">' +
  label +
  '<input id="' +
  key +
  '" value="' +
  esc(value) +
  '" ' +
  attr +
  '></label>';
const areaField = (label, key, value, attr = '') =>
  '<label class="input">' +
  label +
  '<textarea id="' +
  key +
  '" ' +
  attr +
  '>' +
  esc(value) +
  '</textarea></label>';
const line = (title, subtitle, right = '') =>
  '<div class="heading"><div><h1>' +
  title +
  '</h1><p>' +
  subtitle +
  '</p></div><div class="actions">' +
  right +
  '</div></div>';
const panel = (html, extra = '') => '<section class="pane ' + extra + '">' + html + '</section>';
const tags = (a) =>
  a
    .filter(Boolean)
    .map((v) => '<span class="tag">' + esc(v) + '</span>')
    .join('');
const check = (id, content, on = false) =>
  '<label class="check"><input type="checkbox" id="' +
  id +
  '" ' +
  (on ? 'checked' : '') +
  '>' +
  content +
  '</label>';
function modal(title, html) {
  if (dialog.open) dialog.close();
  dialog.innerHTML =
    '<div class="heading"><h2>' + esc(title) + '</h2>' + btn('dismiss', '关闭') + '</div>' + html;
  $('dismiss').onclick = () => dialog.close();
  dialog.showModal();
}
function addProject() {
  modal(
    '新建家庭项目',
    '<form id="new">' +
      fields('客户称呼', 'client', '', 'required maxlength="30" placeholder="例如 陈先生"') +
      '<div class="two">' +
      fields('建筑面积（㎡）', 'sq', 120, 'type="number" min="10" max="10000" step=".1" required') +
      '<label class="input">住宅层数<select id="levels"><option value="1">单层住宅</option><option value="2">双层住宅</option></select></label></div><p>按面积预置可修改的房间和设备。新项目没有示例单价。</p><button class="btn dark">开始设计</button></form>',
  );
  $('new').onsubmit = (e) => {
    e.preventDefault();
    if (!$('client').value.trim()) return toast('请填写客户称呼');
    const project = makeProject(false, $('client').value.trim()),
      floors = +$('levels').value,
      area = +$('sq').value;
    Object.assign(project.profile, { area, floors, house: floors === 1 ? '平层住宅' : '双层住宅' });
    project.rooms = createRooms(baseRooms, floors, area);
    projects.unshift(project);
    dialog.close();
    activate(project);
    changed('新项目已建立');
  };
}
function projectManager() {
  modal(
    '本机项目',
    '<p>项目仅保存在当前浏览器。本机备份含私人资料、定制配音和图片，请与客户演示文件分开保管。</p><div class="projectlist">' +
      projects
        .map(
          (t, i) =>
            '<button data-project="' +
            i +
            '"><strong>' +
            esc(t.profile.name || '未命名') +
            ' ' +
            (t.demo ? '· 示范' : '') +
            '</strong><span>' +
            t.profile.area +
            ' ㎡ · ' +
            esc(t.style) +
            '</span><small>' +
            (p === t ? '正在编辑' : '打开') +
            '</small></button>',
        )
        .join('') +
      '</div><div class="actions">' +
      btn('duplicate', '保存为副本') +
      btn('backup', '私有备份') +
      btn('example', '新建示范') +
      btn('erase', '删除当前项目', 'red') +
      '</div>',
  );
  dialog.querySelectorAll('[data-project]').forEach(
    (b) =>
      (b.onclick = () => {
        dialog.close();
        activate(projects[+b.dataset.project]);
      }),
  );
  $('backup').onclick = () =>
    download(
      new Blob([JSON.stringify({ schema: 1, project: p })], { type: 'application/json' }),
      '千千智能家-私有资料-' + p.id.slice(0, 6) + '.json',
    );
  $('example').onclick = () => {
    const q = makeProject(true);
    projects.unshift(q);
    dialog.close();
    activate(q);
    changed();
  };
  $('duplicate').onclick = () => {
    const q = clone(p);
    q.id = uid();
    q.revision = 0;
    q.profile.name = q.profile.name.slice(0, 26) + ' 副本';
    delete q.quote.history;
    delete q.quote.events;
    projects.unshift(q);
    dialog.close();
    activate(q);
    changed('副本已建立，未复制历史报价和意向');
  };
  $('erase').onclick = async () => {
    if (!confirm('仅删除当前本机项目「' + p.profile.name + '」及历史记录？操作无法撤销。')) return;
    const old = p;
    try {
      await saveQueue;
      if (versions.has(old.id)) await persist(db, old, versions.get(old.id), true);
      conflicts.delete(old.id);
      versions.delete(old.id);
      projects = projects.filter((q) => q !== old);
      dialog.close();
      if (projects.length) activate(projects[0]);
      else {
        projects = [makeProject(true)];
        activate(projects[0]);
        changed();
      }
    } catch (e) {
      showError(e);
    }
  };
}
$('manage').onclick = projectManager;
$('add').onclick = addProject;
function stats() {
  const rows = Object.values(p.rooms).flatMap((r) => Object.entries(r.items).filter(([, v]) => v > 0));
  return [
    ['空间', Object.keys(p.rooms).length],
    ['场景', p.scenes.length],
    ['设备种类', new Set(rows.map(([k]) => k)).size],
    ['设备与回路', rows.reduce((a, [, v]) => a + v, 0)],
  ];
}
// 档案与人工核对分开保存。更新档案时只撤销它上次新增的条目。
function updateProfileAnalysis(key) {
  const updated = analyzeInterview(p.text, p.profile);
  if (p.engine === '本地解析') {
    p.analysis = updated;
    delete p.profileDelta;
    return;
  }
  const review = p.analysis;
  if (key === 'members') {
    review.members = p.profile.members;
    return;
  }
  const previous = p.profileDelta || {},
    added = {};
  const focus = analyzeInterview('', { focus: p.profile.focus });
  for (const name of ['priorities', 'constraints', 'preferences']) {
    const retained = review[name].filter((item) => !previous[name]?.includes(item));
    added[name] = focus[name].filter((item) => !retained.includes(item));
    review[name] = [...retained, ...added[name]];
  }
  const quietByReview = review.quiet && !previous.quiet;
  added.quiet = focus.quiet && !quietByReview;
  review.quiet = quietByReview || added.quiet;
  p.profileDelta = added;
  review.conflicts = updated.conflicts;
  review.suggestions = updated.suggestions;
}
function onlyFromProfile(review) {
  const independent = analyzeInterview(p.text, { ...p.profile, focus: '' });
  const delta = { quiet: review.quiet && !independent.quiet };
  for (const key of ['priorities', 'constraints', 'preferences']) {
    delta[key] = review[key].filter((item) => !independent[key].includes(item));
  }
  return delta;
}
function profileView(api) {
  const a = p.profile;
  const hero =
    '<div class="hero"><div class="hero-copy"><div class="hero-top"><span>' +
    (p.demo ? '示范项目' : '家庭提案') +
    '</span><span>' +
    esc(p.style) +
    '　/　' +
    a.floors +
    ' 层</span></div><h1 id="familyName">' +
    esc(a.name) +
    '的家</h1><div id="location"></div></div><img id="floorHero" alt="一层软装示意"><div class="stats">' +
    stats()
      .map(([name, n]) => '<div><strong>' + n + '</strong>' + name + '</div>')
      .join('') +
    '</div></div>';
  const form = panel(
    '<div class="heading"><h2>家庭档案</h2><span class="local">' +
      icon('shield', 15) +
      ' 仅本机可见</span></div><div class="two">' +
      fields('客户称呼', 'name', a.name, 'maxlength="30" required') +
      fields('所在城市', 'city', a.city, 'maxlength="32" placeholder="选填"') +
      '</div>' +
      fields('小区与地址', 'address', a.address, 'maxlength="100" placeholder="选填，不在客户提案中显示"') +
      '<div class="two">' +
      fields(
        '房屋面积（㎡）',
        'area',
        a.area,
        'type="number" min="10" max="10000" step=".1" required ' + (p.demo ? 'readonly' : ''),
      ) +
      fields('房屋结构', 'house', a.house, 'maxlength="50"') +
      '<label class="input">楼层<select id="floors" ' +
      (p.demo ? 'disabled' : '') +
      '><option value="1">单层</option><option value="2">双层</option></select></label>' +
      fields(
        '预期预算（元）',
        'budget',
        a.budget,
        'type="number" min="0" max="99999999" step=".01" placeholder="尚未确定"',
      ) +
      '</div>' +
      fields(
        '常住成员与生活习惯',
        'members',
        a.members,
        'maxlength="180" placeholder="例如 夫妻、幼儿，周末有老人留宿"',
      ) +
      fields(
        '关注点与优先需求',
        'focus',
        a.focus,
        'maxlength="240" placeholder="例如 晚归、起夜，不要放音乐"',
      ) +
      '<div class="foot"><p>' +
      (p.demo ? '正式接待请新建项目' : '可随时回来补充') +
      '</p>' +
      next(1, '开始访谈') +
      '</div>',
    'family',
  );
  root.innerHTML =
    '<div class="homegrid"><div>' +
    hero +
    '<div class="foot"><div class="actions">' +
    btn('quick', '进入客户演示', 'dark', 'play') +
    btn('outline', '查看户型', '', 'layers') +
    '</div><p>软装效果示意</p></div><div class="strip">' +
    p.scenes
      .slice(0, 4)
      .map(
        (s, i) =>
          '<button data-show="' +
          i +
          '" style="background-image:linear-gradient(transparent 10%,#000b),url(' +
          PACK.thumbs[s.theme] +
          ')">' +
          icon(s.icon, 20) +
          esc(label(s)) +
          '</button>',
      )
      .join('') +
    '</div></div>' +
    form +
    '</div>';
  const locate = () => {
    $('location').textContent = [a.city, a.house, a.area + ' ㎡'].filter(Boolean).join('　·　');
  };
  locate();
  $('floors').value = a.floors;
  if (spacesReady(p)) {
    $('floorHero').src = p.art?.[0] || (p.demo ? qqFloors[1] : PACK.thumbs[0]);
    renderSpace(p)
      .then((images) => {
        if (api.alive()) $('floorHero').src = p.art?.[0] || images[0];
      })
      .catch(showError);
  } else $('floorHero').alt = '请完成户型标定';
  $('floors').onchange = (e) => {
    const value = +e.target.value;
    if (value === 1 && !confirm('改为单层将移除二层标定和设备，是否继续？')) {
      e.target.value = a.floors;
      return;
    }
    updateFloors(p, baseRooms, value);
    p.art = [];
    undo = [];
    a.house = value === 2 ? '双层住宅' : '平层住宅';
    changed();
    go(0);
  };
  for (const input of root.querySelectorAll('.input input')) {
    const commit = () => {
      if (!input.checkValidity() || (input.id === 'name' && !input.value.trim())) {
        input.setAttribute('aria-invalid', 'true');
        return;
      }
      input.removeAttribute('aria-invalid');
      a[input.id] = input.id === 'area' ? Number(input.value) : input.value.trim();
      if (input.id === 'focus' || input.id === 'members') updateProfileAnalysis(input.id);
      $('familyName').textContent = a.name + '的家';
      locate();
      changed();
    };
    if (['focus', 'members'].includes(input.id)) input.onchange = commit;
    else input.oninput = commit;
    input.onblur = () => {
      if (input.hasAttribute('aria-invalid')) {
        input.value = a[input.id];
        input.removeAttribute('aria-invalid');
        toast('输入无效，保留上次有效值');
      }
    };
  }
  $('outline').onclick = () => go(2);
  $('quick').onclick = () => {
    sceneOnShow = 0;
    go(4, true);
  };
  root.querySelectorAll('[data-show]').forEach(
    (b) =>
      (b.onclick = () => {
        sceneOnShow = +b.dataset.show;
        go(4, true);
      }),
  );
}
function redact(text) {
  let value = text;
  for (const raw of [p.profile.address, p.profile.name, p.profile.city].filter((x) => x && x.length > 1))
    value = value.replaceAll(raw, '〔已隐去〕');
  return value.replace(
    /[\w.+-]+@[\w.-]+|\d{7,}|[^ ，。\n]{2,18}(?:小区|单元|弄|号楼|幢|栋|路\d+号)/g,
    '〔已隐去〕',
  );
}
async function model(route, data, button, receive) {
  if (!PACK.online) return toast('单文件使用本地生成。请启动已配置的本机服务后使用模型。');
  const id = ++request,
    source = p,
    rev = p.revision,
    v = epoch;
  button.disabled = true;
  const old = button.textContent;
  button.textContent = '模型生成中…';
  try {
    const res = await fetch('/api/' + route, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(route === 'render' ? 160000 : 40000),
    });
    const result = await res.json();
    if (id !== request || source !== p || rev !== p.revision || v !== epoch)
      return toast('资料已更新，忽略旧模型结果');
    if (!res.ok) throw Error(result.error);
    await receive(result, () => id === request && source === p && rev === p.revision && v === epoch);
  } catch (e) {
    if (id === request) showError(e);
  } finally {
    button.disabled = false;
    button.textContent = old;
  }
}
function modelText(route, value, fn) {
  if (!PACK.online) return toast('文件版只在本地分析，连接模型请启动本机服务');
  modal(
    '发送前复核',
    areaField(
      '仅发送下方内容，仍有个人信息请先移除',
      'outgoing',
      redact(value),
      'rows="7" maxlength="6000"',
    ) +
      '<p>将发送到门店配置的文字模型，可能发生服务费用。</p>' +
      btn('send', '确认发送', 'dark'),
  );
  $('send').onclick = () =>
    model(route, { text: $('outgoing').value }, $('send'), (r) => {
      dialog.close();
      fn(r);
    });
}
function interview() {
  const insight = p.analysis;
  const fieldsMap = {
    priorities: '生活场景与动线',
    preferences: '氛围和音乐偏好',
    constraints: '明确限制与避让',
  };
  root.innerHTML =
    line(
      '从一天的生活聊起',
      '记录客户原话，核对每一条推断。未提及的偏好可以暂时留空。',
      next(2, '核对户型与风格'),
    ) +
    '<div class="split">' +
    panel(
      '<h2>深度访谈</h2>' +
        areaField(
          '对话记录',
          'transcript',
          p.text,
          'rows="8" maxlength="5000" placeholder="例如 我们夫妻两人经常加班，晚上从玄关到客厅，孩子睡着了，别放音乐。"',
        ) +
        '<div class="actions">' +
        btn('analyze', '本地分析', 'dark', 'spark') +
        btn('model', '用模型复核', '', 'layers') +
        '</div><p id="engine">' +
        esc(p.engine) +
        ' · 本地分类与设备规则无须联网</p><hr><h3>原话依据</h3><div class="quotes">' +
        (insight.evidence
          .slice(0, 12)
          .map((t) => '<p>“' + esc(t) + '”</p>')
          .join('') || '<p>等待访谈记录</p>') +
        '</div>',
    ) +
    panel(
      '<h2>需求核对</h2>' +
        fields('家庭成员', 'people', insight.members, 'maxlength="220"') +
        Object.entries(fieldsMap)
          .map(([k, t]) =>
            areaField(t + ' · 每行一项', k, insight[k].join('\n'), 'rows="3" maxlength="5500"'),
          )
          .join('') +
        check('quiet', '各场景默认禁乐，忽略选曲和锁定', insight.quiet) +
        '<div id="advice">' +
        [...insight.conflicts, ...insight.suggestions].map((v) => '<p>' + esc(v) + '</p>').join('') +
        '</div>',
    ) +
    '</div>';
  $('transcript').oninput = () => {
    p.text = $('transcript').value;
    p.pendingAnalysis = true;
    changed();
    $('engine').textContent = '原话已改，离开时自动按本地方式重新提取';
  };
  function analyze() {
    p.analysis = analyzeInterview(p.text, p.profile);
    delete p.profileDelta;
    p.pendingAnalysis = false;
    p.engine = '本地解析';
    changed();
    go(1);
  }
  $('analyze').onclick = analyze;
  $('model').onclick = () =>
    modelText('analyze', p.text, (r) => {
      const local = analyzeInterview(p.text, p.profile);
      r.quiet ||= local.quiet;
      r.constraints = [...new Set([...local.constraints, ...r.constraints])];
      modal(
        '模型建议 · 采纳前请核对',
        '<div class="review">' +
          [
            ['家庭成员', [r.members]],
            ...Object.entries(fieldsMap).map(([k, t]) => [t, r[k]]),
            ['待核对', r.conflicts],
          ]
            .map(([t, list]) => '<h3>' + t + '</h3><p>' + esc(list.join('、') || '暂无') + '</p>')
            .join('') +
          '</div>' +
          btn('acceptAi', '采用并继续编辑', 'dark'),
      );
      $('acceptAi').onclick = () => {
        p.analysis = r;
        delete p.profileDelta;
        p.engine = '模型建议 · 已采纳';
        p.pendingAnalysis = false;
        changed();
        dialog.close();
        go(1);
      };
    });
  for (const key of [...Object.keys(fieldsMap), 'people', 'quiet'])
    $(key).oninput = () => {
      if (p.pendingAnalysis) {
        toast('请先点击本地分析，更新原话依据');
        go(1);
        return;
      }
      if (p.engine === '本地解析') p.profileDelta = onlyFromProfile(insight);
      if (key === 'quiet') insight.quiet = $(key).checked;
      else if (key === 'people') insight.members = $(key).value;
      else insight[key] = $(key).value.split('\n').map(clean).filter(Boolean);
      if (p.profileDelta) delete p.profileDelta[key];
      p.engine = '人工核对';
      changed();
    };
}
function spaceView(api) {
  root.innerHTML =
    line('让空间贴近客户的家', '先校准房间，再选择风格和参考。设备跟随空间移动。', next(3, '编排生活场景')) +
    '<div id="space"></div><div id="art"></div>';
  const draw = () => {
    $('art').innerHTML = panel(
      '<div class="heading"><div><h2>模型软装效果图</h2><p>可选。未接入外部模型时，直接使用本地软装合成。</p></div><div class="actions">' +
        Array.from({ length: p.profile.floors }, (_, i) =>
          btn('render' + i, '生成 ' + (i + 1) + 'F', '', 'spark'),
        ).join('') +
        '</div></div>' +
        (p.art || [])
          .map((pic, i) =>
            pic
              ? '<div class="artwork"><img src="' +
                pic +
                '" alt="已采纳的软装预览">' +
                btn('revert' + i, '恢复 ' + (i + 1) + 'F 本地合成') +
                '</div>'
              : '',
          )
          .join(''),
    );
    for (let i = 0; i < p.profile.floors; i++) {
      if ($('revert' + i))
        $('revert' + i).onclick = () => {
          p.art[i] = null;
          changed();
          draw();
        };
      $('render' + i).onclick = () => {
        if (!spacesReady(p)) return toast('请先核对房间标定');
        if (!PACK.online) return toast('文件版使用本地合成。模型生成需通过已配置的本机服务打开工作台。');
        const references = getReferences(p, i + 1);
        const layout = Object.entries(p.rooms)
          .filter(([, r]) => r.floor === i + 1)
          .map(([id, r]) => [
            baseRooms[r.type || id].name,
            ...(r.box || [r.anchor[0] / 1536, r.anchor[1] / 1024]).map((n) => n.toFixed(3)),
          ]);
        modal(
          '核对将发往模型的资料',
          '<p>发送以下轮廓、色卡、房间类型、位置和所选风格。服务商可能收费。不会发送户型原图、访谈或客户档案。</p><div class="refs">' +
            references.map((s) => '<img src="' + s + '" alt="模型输入">').join('') +
            '</div><p>' +
            esc(layout.map((x) => x[0]).join('、')) +
            ' · ' +
            esc(p.style) +
            '</p>' +
            btn('renderSend', '确认生成', 'dark'),
        );
        $('renderSend').onclick = () =>
          model(
            'render',
            { style: p.style, references, layout: JSON.stringify(layout) },
            $('renderSend'),
            async (r, alive) => {
              const sample = new Image();
              sample.src = r.image;
              await sample.decode();
              if (!alive()) return;
              const canvas = document.createElement('canvas');
              canvas.width = 1536;
              canvas.height = 1024;
              canvas.getContext('2d').drawImage(sample, 0, 0, 1536, 1024);
              const img = canvas.toDataURL('image/webp', 0.94);
              const paths = Object.values(p.rooms)
                .filter((t) => t.floor === i + 1)
                .map((t) => '<polygon points="' + esc(t.outline) + '"/>')
                .join('');
              modal(
                '对照边界，确认房间位置',
                '<div class="compare"><img alt="生成预览" src="' +
                  img +
                  '"><svg viewBox="0 0 1536 1024" stroke="gold" stroke-width="4" fill="none">' +
                  paths +
                  '</svg></div><p>若家具、窗户或空间与金色边界偏移，请关闭此图并使用本地合成。</p>' +
                  btn('adopt', '位置匹配，采用此图', 'dark'),
              );
              $('adopt').onclick = () => {
                (p.art ??= [])[i] = img;
                dialog.close();
                changed();
                draw();
              };
            },
          );
      };
    }
  };
  draw();
  let wasDemo = p.demo;
  mountSpace($('space'), p, {
    ...api,
    changed: (msg) => {
      if (wasDemo && !p.demo) {
        p.quote = { history: p.quote.history || [], events: p.quote.events || [] };
        toast('已切换自定义，价格待核实');
      }
      wasDemo = p.demo;
      p.art = [];
      undo = [];
      changed(msg);
      draw();
    },
  });
}
function revise(scene) {
  snapshotEdit();
  p.custom = [scene, ...p.custom.filter((x) => x.key !== scene.key)];
  activeScene = 0;
  sceneOnShow = 0;
  personalize(p);
  changed('场景已保存，可继续局部调整');
}
function sceneView(notes, api) {
  if (!spacesReady(p)) {
    root.innerHTML = panel(
      '<h2>还缺房间位置</h2><p>请为每一层标出有效且互不重叠的房间。</p>' + next(2, '返回户型标定'),
    );
    return;
  }
  const scene = p.scenes[activeScene] || p.scenes[0];
  activeScene = Math.max(0, p.scenes.indexOf(scene));
  const options = Object.keys(p.rooms);
  if (!p.rooms[activeRoom]) activeRoom = scene?.steps[0]?.room || options[0];
  const a = p.analysis;
  root.innerHTML =
    line(
      '场景与设备',
      '核对动线与设备，再让客户亲手试一试。',
      btn('undo', '撤销修改', '', 'back') + next(4, '生成客户演示'),
    ) +
    panel(
      '<div class="summaryline">' +
        tags([
          p.style,
          Object.keys(p.rooms).length + ' 个空间',
          p.scenes.length + ' 个场景',
          ...a.priorities.slice(0, 6),
          ...a.preferences.slice(0, 3),
        ]) +
        '</div>' +
        '<p>本次限制　' +
        esc([a.quiet ? '禁乐' : '', ...a.constraints].filter(Boolean).join('、') || '暂无明确限制') +
        '</p>' +
        (notes.length ? '<p class="alert">' + esc(notes.join(' ')) + '</p>' : '') +
        '<form class="make" id="compose"><input id="sentence" required maxlength="240" placeholder="例如 先把餐厅吊灯调到四成，再把客厅空调设成二十五度，别放音乐"><button class="btn dark">添加场景</button>' +
        btn('propose', '模型改写') +
        '</form><p id="parseStatus" role="status"></p>',
    ) +
    '<div class="split scenegrid">' +
    panel(
      '<div class="actions"><h2>逐步微调</h2>' +
        (scene ? btn('editVoice', '场景配音', '', 'volume') + btn('editMusic', '配乐', '', 'music') : '') +
        '</div><div class="tabs">' +
        p.scenes
          .map(
            (s, i) =>
              '<button class="btn ' +
              (s === scene ? 'dark' : '') +
              '" data-scene-select="' +
              i +
              '">' +
              esc(s.name) +
              '</button>',
          )
          .join('') +
        '</div><div id="editor"></div>',
    ) +
    panel(
      '<h2>逐房核量</h2><p>设备数量设为 0 可移除该设备。数量变更同步到报价。</p><select id="roomPick" aria-label="选择房间">' +
        options
          .map(
            (id) =>
              '<option value="' +
              esc(id) +
              '">' +
              p.rooms[id].floor +
              'F · ' +
              esc(p.rooms[id].name) +
              '</option>',
          )
          .join('') +
        '</select><div id="devices"></div>',
    ) +
    '</div><div id="narration"></div><div id="soundscape"></div>';
  $('undo').disabled = !undo.length;
  $('undo').onclick = () => {
    const { removed = [], ...previous } = undo.pop();
    Object.assign(p, previous);
    for (const [name, key, value] of removed) (p[name] ??= {})[key] = value;
    changed('已恢复上一步');
    go(3);
  };
  $('compose').onsubmit = (e) => {
    e.preventDefault();
    const { scene, warnings } = compileIntent($('sentence').value, p.rooms, p.analysis, { style: p.style });
    if (!scene) {
      $('parseStatus').textContent = warnings.join(' ');
      return;
    }
    const save = () => {
      revise({ ...scene, key: uid(), custom: true, theme: themeOf(scene) });
      go(3);
      $('parseStatus').textContent = warnings.join(' ');
    };
    if (warnings.length && !confirm(warnings.join('\n') + '\n是否保留可用的步骤？')) return;
    save();
  };
  $('propose').onclick = () => {
    const capabilities = Object.values(p.rooms).map((r) =>
      [
        r.name,
        ...Object.keys(r.items)
          .filter((k) => r.items[k] > 0)
          .map((k) => gear[k][0]),
      ].join(' '),
    );
    modelText('intent', '需求 ' + $('sentence').value + '\n能力清单\n' + capabilities.join('\n'), (r) => {
      $('sentence').value = r.command;
      $('parseStatus').textContent = '模型建议，请核对后点击添加场景。家庭限制继续有效。';
    });
  };
  root.querySelectorAll('[data-scene-select]').forEach(
    (b) =>
      (b.onclick = () => {
        activeScene = +b.dataset.sceneSelect;
        sceneOnShow = activeScene;
        go(3);
      }),
  );
  if (scene) {
    const meta = {
      b: ['灯光 %', 0, 100],
      k: ['色温 K', 2200, 6500],
      cur: ['开度 %', 0, 100],
      t: ['温度 ℃', 16, 30],
    };
    $('editor').innerHTML =
      '<p>' +
      esc(scene.intro) +
      '</p>' +
      scene.steps
        .map(
          (s, i) =>
            '<form class="step" data-edit="' +
            i +
            '"><h3>' +
            String(i + 1).padStart(2, '0') +
            '　' +
            esc(p.rooms[s.room].name) +
            '</h3><p>' +
            esc(s.brief) +
            '</p><div class="actions">' +
            Object.entries(meta)
              .filter(([k]) => s.fx[k] != null)
              .map(([k, [l, min, max]]) =>
                fields(
                  l,
                  k + i,
                  s.fx[k],
                  'type="number" name="' + k + '" required min="' + min + '" max="' + max + '" step=".1"',
                ),
              )
              .join('') +
            (Object.keys(meta).some((k) => s.fx[k] != null) ? '<button class="btn">应用</button>' : '') +
            '</div></form>',
        )
        .join('') +
      (scene.custom ? btn('removeScene', '移除此修订', 'red') : '');
    root.querySelectorAll('form.step').forEach(
      (f) =>
        (f.onsubmit = (e) => {
          e.preventDefault();
          try {
            const fx = Object.fromEntries([...new FormData(f)].map(([k, v]) => [k, Number(v)]));
            revise(modifyStep(scene, +f.dataset.edit, fx));
            go(3);
          } catch (e) {
            showError(e);
          }
        }),
    );
    if ($('removeScene'))
      $('removeScene').onclick = () => {
        snapshotEdit(scene.key);
        p.custom = p.custom.filter((s) => s.key !== scene.key);
        changed('已移除，可撤销');
        activeScene = sceneOnShow = 0;
        go(3);
      };
  } else $('editor').textContent = '当前没有符合条件的动作，请在右侧调整设备或修订限制。';
  $('roomPick').value = activeRoom;
  $('roomPick').onchange = () => {
    activeRoom = $('roomPick').value;
    equipment();
  };
  function equipment() {
    const values = p.rooms[activeRoom].items;
    $('devices').innerHTML =
      '<form id="quantities"><div class="quantities">' +
      systems
        .map(
          (title, n) =>
            '<h3>' +
            title +
            '</h3>' +
            Object.entries(gear)
              .filter(([, v]) => v[2] === n)
              .map(
                ([k, v]) =>
                  '<label>' +
                  v[0] +
                  '<input type="number" min="0" max="999" step="1" required name="' +
                  k +
                  '" value="' +
                  (values[k] || 0) +
                  '">' +
                  v[1] +
                  '</label>',
              )
              .join(''),
        )
        .join('') +
      '</div><button class="btn dark">更新本房设备</button></form>';
    $('quantities').onsubmit = (e) => {
      e.preventDefault();
      snapshotEdit();
      const items = Object.fromEntries(
        [...new FormData(e.target)].filter(([, v]) => +v).map(([k, v]) => [k, +v]),
      );
      p.rooms[activeRoom].items = items;
      changed('用量与动作已重算');
      go(3);
    };
  }
  equipment();
  if (scene) {
    $('editVoice').onclick = () => $('narration').scrollIntoView({ block: 'start' });
    $('editMusic').onclick = () => $('soundscape').scrollIntoView({ block: 'start' });
    releaseNarration = mountNarration($('narration'), p, scene, api);
  }
  audioPanel(scene);
}
function stopPreview() {
  if (previewAudio) {
    previewAudio.pause();
    URL.revokeObjectURL(previewAudio.src);
    previewAudio = null;
  }
}
function audioPanel(scene) {
  const node = $('soundscape');
  if (!node) return;
  const recent = [];
  for (const s of p.scenes) {
    if (s === scene) break;
    const id = p.locks[s.key] || recommend(library, s, p.analysis.preferences, recent)[0]?.id;
    if (id) recent.push(id);
  }
  const picks = recommend(library, scene, p.analysis.preferences, recent);
  const locked = scene && p.locks[scene.key];
  const silent = !scene || !scene.steps.some((s, i) => musicAt(scene, i) >= 0);
  const current = library.find((x) => x.id === locked);
  const options = [current, ...picks.filter((x) => x.id !== locked)].filter(Boolean).slice(0, 3);
  node.innerHTML = panel(
    '<div class="heading"><h2>场景配乐 · ' +
      esc(scene?.name || '待选') +
      '</h2>' +
      check('musicOn', '演示开启配乐', p.music) +
      '</div>' +
      '<p>未选曲库时用原创器乐。文件只用于本机演示，不进入客户文件或公开仓库。音箱开始播放才入乐，旁白响起时自动减小配乐。</p>' +
      '<div class="actions">' +
      btn('chooseMusic', '选择音乐目录', '', 'music') +
      btn('stop', '停止试听') +
      btn('unlock', '解除锁定') +
      '<input type="file" id="library" webkitdirectory multiple hidden><small id="musicState">' +
      (library.length ? '已索引 ' + library.length + ' 首' : '本机未选择目录') +
      '</small></div>' +
      '<p id="trackState">' +
      (silent
        ? '本场没有播放音乐的动作，选曲锁定不会覆盖静音。'
        : locked
          ? current
            ? '已锁定 · ' + esc(current.name)
            : '请重新选择对应目录，当前使用原创配乐。'
          : picks.length
            ? '按标签推荐，首选曲将随本场试演。'
            : '暂无匹配曲目，使用原创配乐。') +
      '</p>' +
      (!silent
        ? options
            .map(
              (s, i) =>
                '<div class="track"><span>' +
                esc(s.name) +
                '<small>' +
                esc(s.reason || '已锁定') +
                '</small></span>' +
                btn('hear' + i, '试听') +
                btn('lock' + i, '锁定') +
                '</div>',
            )
            .join('')
        : ''),
  );
  $('musicOn').onchange = () => {
    p.music = $('musicOn').checked;
    changed();
  };
  $('stop').onclick = stopPreview;
  $('unlock').disabled = !locked;
  $('unlock').onclick = () => {
    delete p.locks[scene.key];
    changed('恢复自动选曲');
    audioPanel(scene);
  };
  $('chooseMusic').onclick = () => {
    if (
      confirm(
        '请仅选用已获授权可用于本次门店演示的音乐。目录中的音频将在本机只读扫描，切换项目或关闭时释放。',
      )
    )
      $('library').click();
  };
  $('library').onchange = async (e) => {
    const files = Array.from(e.target.files),
      id = epoch;
    if (!files.length) return;
    $('chooseMusic').disabled = true;
    try {
      const { lib, duplicate, excluded, bad } = await indexMusic(files, (n) => {
        if (epoch === id) $('musicState').textContent = '正在读取 ' + n + ' / ' + files.length;
      });
      if (epoch !== id) return;
      library = lib;
      audioPanel(scene);
      $('musicState').textContent =
        '可选 ' + lib.length + ' 首 · 重复 ' + duplicate + ' · 排除 ' + excluded + ' · 读取失败 ' + bad;
    } catch (e) {
      showError(e);
    } finally {
      if (epoch === id) $('chooseMusic').disabled = false;
    }
  };
  if (!silent)
    options.forEach((item, i) => {
      $('hear' + i).onclick = async () => {
        stopPreview();
        $('voicePreview')?.pause();
        const a = (previewAudio = new Audio(URL.createObjectURL(item.file)));
        a.volume = 0.3;
        try {
          await a.play();
          setTimeout(() => {
            if (previewAudio === a) stopPreview();
          }, 15000);
        } catch (e) {
          if (previewAudio === a) {
            stopPreview();
            toast('音频不可播放，请换一首');
          }
        }
      };
      $('lock' + i).onclick = () => {
        p.locks[scene.key] = item.id;
        changed('锁定已保存');
        audioPanel(scene);
      };
    });
}
function sendSongs(extra) {
  const frame = $('theater');
  if (!frame || !library.length) return;
  const entries = [],
    recent = [];
  for (const s of [...p.scenes, ...(extra ? [extra] : [])]) {
    const key = s.key || 'live';
    if (!s.steps.some((_, i) => musicAt(s, i) >= 0)) continue;
    const track = p.locks[key]
      ? library.find((x) => x.id === p.locks[key])
      : recommend(library, s, p.analysis.preferences, recent)[0];
    if (!track) continue;
    entries.push([key, track.file]);
    recent.push(track.id);
  }
  frame.contentWindow.postMessage({ kind: 'songs', files: entries }, '*');
}
window.addEventListener('message', (e) => {
  const frame = $('theater');
  if (!frame || e.source !== frame.contentWindow || !e.data) return;
  const { kind, scene, index } = e.data;
  if (kind === 'focus' && Number.isInteger(index) && p.scenes[index]) activeScene = index;
  if (!scene || !['draft', 'keep'].includes(kind) || !isPlayable(scene, p, publicLimits(p.rooms, p.analysis)))
    return;
  if (kind === 'draft') sendSongs(scene);
  if (kind === 'keep') {
    revise({ ...scene, key: uid(), custom: true, theme: themeOf(scene) });
    frame.contentWindow.postMessage({ kind: 'kept' }, '*');
  }
});
async function present(api, auto) {
  const trigger = sceneOnShow;
  sceneOnShow = 0;
  root.innerHTML =
    '<div class="stagebar">' +
    btn('return', '工作台', '', 'back') +
    '<span>客户演示</span><div class="right">' +
    btn('deliver', '导出客户 HTML', '', 'export') +
    next(5, '初稿报价') +
    '</div></div><div class="waiting">正在合成软装、标定热区和设备动作…</div>';
  $('return').onclick = () => go(3);
  $('deliver').disabled = true;
  try {
    if (!spacesReady(p)) throw Error('请先补齐各层空间标定。');
    const imgs = (await renderSpace(p)).map((v, i) => p.art?.[i] || v);
    if (!api.alive()) return;
    const frame = document.createElement('iframe');
    frame.id = 'theater';
    frame.title = '全屋联动体验';
    frame.allow = 'fullscreen; autoplay';
    frame.sandbox = 'allow-scripts allow-downloads allow-modals allow-forms';
    frame.onload = () => {
      if (!api.alive()) return;
      sendSongs();
      if (auto || trigger) frame.contentWindow.postMessage({ kind: 'scene', index: trigger }, '*');
    };
    frame.srcdoc = customerPage(p, imgs, true);
    root.querySelector('.waiting').replaceWith(frame);
    $('deliver').disabled = false;
    $('deliver').onclick = () => {
      frame.contentWindow.postMessage({ kind: 'pause' }, '*');
      const custom = p.scenes.filter((s) => customNarration(s, p) || voiceTrack(s, p).privateVoice);
      const extras = PACK.localExpress.filter(Boolean).length;
      const customLabel = [
        custom.length && custom.length + ' 个场景的定制配音',
        extras && extras + ' 条门店试演配音',
      ]
        .filter(Boolean)
        .join('、');
      modal(
        '导出前核对',
        '<p>将打包 ' +
          p.scenes.length +
          ' 个场景和 ' +
          Object.keys(p.rooms).length +
          ' 个空间。请核对房间名称、图片与旁白使用许可。未保存的临时试演不进入文件。</p><p>不含档案、访谈、原始户型、风格原图、门店价目和本机曲库。客户可离线试演新场景。</p>' +
          check('allowVoice', '附带匹配的内置旁白，取消后仅保留字幕和配乐功能', true) +
          (customLabel
            ? check('allowCustom', '我有外发许可，允许带上' + customLabel + '和讲稿') +
              '<p>未授权的场景使用内置讲解或动作字幕。请先检查录音、标签和讲稿中的个人信息。</p>'
            : '') +
          '<p id="voiceSummary" role="status"></p>' +
          '<div class="actions">' +
          btn('savePage', '下载单文件', 'dark') +
          '</div>',
      );
      function summary() {
        const includeVoice = $('allowVoice').checked;
        if ($('allowCustom')) {
          $('allowCustom').disabled = !includeVoice;
          if (!includeVoice) $('allowCustom').checked = false;
        }
        const count = includeVoice
          ? p.scenes.filter((s) => voiceTrack(s, p, !!$('allowCustom')?.checked).src).length
          : 0;
        $('voiceSummary').textContent =
          '本次导出 · ' +
          count +
          ' 场有旁白，' +
          (p.scenes.length - count) +
          ' 场仅字幕' +
          (includeVoice ? '，另含 3 条按动作匹配的试演讲解。' : '。');
      }
      $('allowVoice').onchange = summary;
      if ($('allowCustom')) $('allowCustom').onchange = summary;
      summary();
      $('savePage').onclick = () => {
        try {
          const html = customerPage(p, imgs, false, $('allowVoice').checked, !!$('allowCustom')?.checked);
          download(new Blob([html], { type: 'text/html;charset=utf-8' }), '千千智能家-生活提案.html');
          dialog.close();
          toast('已生成离线客户提案');
        } catch (e) {
          showError(e);
        }
      };
    };
  } catch (e) {
    if (!api.alive()) return;
    root.querySelector('.waiting').innerHTML =
      esc(e.message) + ' ' + next(2, '检查空间') + next(3, '调整场景');
  }
}
function go(n, auto = false) {
  if (!p) return;
  if (n === 4) {
    if (section === 3 && p.scenes[activeScene]) {
      sceneOnShow = activeScene;
      auto = true;
    }
    clearTimeout(timer);
    $('toast').textContent = '';
  }
  releaseNarration?.();
  releaseNarration = null;
  if (p.pendingAnalysis) {
    p.analysis = analyzeInterview(p.text, p.profile);
    delete p.profileDelta;
    p.pendingAnalysis = false;
    p.engine = '本地解析';
    changed();
  }
  stopPreview();
  request++;
  const id = ++epoch;
  section = n;
  const api = { gear, systems, baseRooms, toast, changed, alive: () => epoch === id };
  const notes = personalize(p);
  document.body.classList.toggle('presenting', n === 4);
  $('nav').innerHTML = steps
    .map(
      (s, i) =>
        '<button class="link" data-go="' +
        i +
        '" aria-pressed="' +
        (i === n) +
        '">' +
        icon(icons[i], 17) +
        s +
        '</button>',
    )
    .join('');
  root.innerHTML = '';
  window.scrollTo(0, 0);
  refresh();
  try {
    if (n === 0) profileView(api);
    if (n === 1) interview();
    if (n === 2) spaceView(api);
    if (n === 3) sceneView(notes, api);
    if (n === 4) present(api, auto);
    if (n === 5) {
      root.innerHTML =
        line(
          '初稿报价与跟进',
          p.demo
            ? '示例价只供体验，正式接待请新建项目。'
            : '先核用量，再核价。保存版本后可预约工勘或记录拟付意向。',
          next(4, '返回客户演示'),
        ) + '<div id="quote"></div>';
      mountQuote($('quote'), p, api);
    }
  } catch (e) {
    console.error(e);
    root.innerHTML = panel('<h2>页面未能载入</h2><p>' + esc(e.message) + '</p>' + next(0, '返回项目'));
  }
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-go]');
  if (b) go(+b.dataset.go);
});
dialog.addEventListener('close', () => {
  if (!dialog.open) request++;
});
async function init() {
  try {
    db = await openDB();
    projects = await records(db);
    for (const q of projects) versions.set(q.id, q.revision);
  } catch (e) {
    db = null;
    issue('项目库不可用，请下载备份。' + e.message);
  }
  const fresh = !projects.length;
  if (fresh) projects.push(makeProject(true));
  activate(projects[0]);
  if (fresh) changed();
}
init().catch((e) => {
  root.textContent = '无法初始化工作台。' + e.message;
  console.error(e);
});
