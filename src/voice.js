// 未采用的讲稿和试听音频只在本页内存中保留，不随项目或客户文件导出。
const mountNarration = (() => {
  const drafts = new WeakMap();
  const presets = {
    回家: '温柔', 观影: '沉浸', 用餐: '亲切', 欢迎: '明朗', 节日: '欢快', 睡眠: '轻柔',
    起床: '清新', 离家: '安心', 生日: '喜悦', 会客: '从容', 晚归: '低语',
  };
  const voices = {
    'zh-CN-XiaoxiaoNeural': '晓晓 · 女声',
    'zh-CN-XiaoyiNeural': '晓伊 · 女声',
    'zh-CN-YunxiNeural': '云希 · 男声',
    other: '其他音色 ID',
  };
  // 欢迎模式的两步试演使用会客版录音。
  function presetFor(scene) {
    if (scene.name === '欢迎' && scene.steps.length === 2) return '会客';
    return resolveNarrationPreset(scene.name);
  }
  const prefix = 'data:audio/mpeg;base64,';
  const limit = 2 * 1024 * 1024;
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const options = (obj) => Object.entries(obj)
    .map(([value, name]) => '<option value="' + esc(value) + '">' + esc(name) + '</option>').join('');

  function scriptError(lines, count) {
    if (!Array.isArray(lines) || lines.length !== count || count < 3 || count > 10)
      return '本场需要 ' + count + ' 段讲稿，含开场、过渡和每一步。';
    const i = lines.findIndex((v) => typeof v !== 'string' || !v.trim() || v.length > 180);
    if (i >= 0) return '请将第 ' + (i + 1) + ' 段讲稿写在 1 至 180 字内。';
    if (lines.some((v) => /[\p{Cc}\p{Cs}]/u.test(v))) return '每段请写在一行内，换行处改用标点。';
    return lines.join('').length > 600 ? '整场讲稿请控制在 600 字内。' : '';
  }

  function timingError(times, count, duration) {
    if (!Number.isFinite(duration) || duration <= 0 || duration > 180)
      return '录音时长应大于 0 秒且不超过 180 秒。';
    if (!Array.isArray(times) || times.length !== count || times[0] !== 0)
      return '请从 0 秒开始，为每段讲稿标注起始时间。';
    const i = times.findIndex((t, j) => !Number.isFinite(t) || t >= duration || (j && t <= times[j - 1]));
    return i < 0 ? '' : '第 ' + (i + 1) + ' 段应晚于前一段，且早于录音结束。';
  }

  async function measure(bytes) {
    if (!bytes.length || bytes.length > limit) throw Error('请导入非空且不超过 2 MB 的 MP3。');
    const tagged = bytes[0] === 73 && bytes[1] === 68 && bytes[2] === 51;
    if (!tagged && !(bytes[0] === 255 && (bytes[1] & 0xe6) === 0xe2))
      throw Error('请选择 MP3 录音，其他格式请先转换。');
    let decoded;
    try {
      decoded = await new OfflineAudioContext(1, 1, 24000).decodeAudioData(bytes.buffer);
    } catch {
      throw Error('无法解码这段录音，请检查 MP3 文件是否完整。');
    }
    if (!decoded.duration || decoded.duration > 180) throw Error('录音应在 180 秒以内。');
    return decoded.duration;
  }

  async function checkTrack(data, count, expected) {
    const { lines, times, duration, src } = data || {};
    const error = scriptError(lines, count) || timingError(times, count, duration);
    if (error) throw Error(error);
    if (expected && !same(lines, expected)) throw Error('返回的讲稿与发送内容不符，请重新生成。');
    if (typeof src !== 'string' || !src.startsWith(prefix) || src.length > prefix.length + Math.ceil(limit / 3) * 4)
      throw Error('需要包含完整 MP3 的音轨 JSON，音频大小限制为 2 MB。');
    const base64 = src.slice(prefix.length);
    if (base64.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64))
      throw Error('音轨编码损坏，请重新导出。');
    const audio = atob(base64);
    const bytes = new Uint8Array(audio.length);
    for (let i = 0; i < audio.length; i++) bytes[i] = audio.charCodeAt(i);
    const actual = await measure(bytes);
    if (Math.abs(duration - actual) > 0.15 || times.at(-1) >= actual)
      throw Error('音轨时长与解码结果不符，请重新核对时标。');
    return { src, lines, times, duration };
  }

  async function importRecording(file, lines) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    let audio = '';
    for (let i = 0; i < bytes.length; i += 16384)
      audio += String.fromCharCode(...bytes.subarray(i, i + 16384));
    const duration = await measure(bytes);
    const lengths = lines.map((text) => Math.max(1, text.length));
    const total = lengths.reduce((sum, n) => sum + n, 0);
    let position = 0;
    const times = lengths.map((n) => {
      const start = +(position * duration / total).toFixed(3);
      position += n;
      return start;
    });
    return { src: prefix + btoa(audio), lines, times, duration };
  }

  return function mountNarration(node, project, scene, { alive, changed, toast }) {
    const id = scene.key;
    const signature = narrationSignature(scene, project);
    const count = scene.steps.length + 2;
    const names = ['开场', '过渡', ...scene.steps.map((s, i) => i + 1 + ' · ' + project.rooms[s.room].name)];
    const cache = drafts.get(project) || new Map();
    drafts.set(project, cache);
    let pending = null, closed = false;
    const valid = () => !closed && alive() && signature === narrationSignature(scene, project);
    const el = (id) => node.querySelector('#' + id);
    const all = (selector) => [...node.querySelectorAll(selector)];

    function draw() {
      const saved = customNarration(scene, project);
      const obsolete = !saved && project.voiceOverrides?.[id];
      const current = voiceTrack(scene, project);
      const label = saved ? '已用定制配音' : current.privateVoice ? '门店旁白' : current.src ? '内置原声' : '同步字幕';
      const preset = presetFor(scene);
      const defaults = project.voiceSettings?.[id] || { voice: 'zh-CN-XiaoxiaoNeural', preset, rate: 0, pitch: 0 };
      const previous = cache.get(id);
      if (previous && previous.signature !== signature) cache.delete(id);
      const draft = cache.get(id);
      const selection = draft?.settings || defaults;
      let take = draft?.take;
      const presetNames = Object.fromEntries(Object.entries(presets).map(([scene, mood]) => [scene, scene + ' · ' + mood]));

      node.innerHTML = `<section class="pane narration" aria-labelledby="narrationTitle">
        <div class="heading">
          <div class="actions"><h2 id="narrationTitle">场景配音 · ${esc(scene.name)}</h2><span class="tag" id="voiceState">${label}</span></div>
          <div class="actions">${btn('voiceDiscard', '放弃草稿')}${btn('voiceReset', '恢复默认', '', 'replay')}</div>
        </div>
        <p class="alert" id="voiceStale" ${obsolete || (previous && !draft) ? '' : 'hidden'}>场景已变更。原来的配音或草稿已停用，请按新步骤重新核对。</p>
        <fieldset class="voice-grid" id="voiceFields">
          <div>
            <div class="voice-line"><h3>逐段讲稿</h3><small id="voiceCount"></small></div>
            <p>每段最多 180 字。点击段名试听，再点暂停。起始时间按秒填写。</p>
            <div class="voice-lines">${names.map((name, i) => `
              <div class="voice-row">
                <button type="button" class="voice-cue" data-jump="${i}" aria-label="试听 · ${esc(name)}">${icon('play', 14)}${esc(name)}</button>
                <label class="input"><textarea aria-label="${esc(name)}讲稿" data-line="${i}" rows="2" maxlength="180" required></textarea></label>
                <label class="input voice-time"><input aria-label="${esc(name)}起始秒" type="number" min="0" step="any" data-time="${i}" required></label>
              </div>`).join('')}</div>
            <p id="voiceValidation" role="alert"></p>
          </div>
          <div class="voice-tools">
            <div class="voice-monitor">
              <div class="voice-line"><h3 id="voiceTitle"></h3><small id="voiceLength"></small></div>
              <audio controls preload="metadata" id="voicePreview" aria-label="试听场景配音"></audio>
              <p id="voiceHint"></p>
              <div class="actions">${btn('voiceAdopt', '采用这版配音', 'dark', 'check')}${btn('voiceSave', '导出音轨', '', 'export')}</div>
            </div>
            <h3>合成新配音</h3>
            <div class="two">
              <label class="input">音色<select id="voiceName">${options(voices)}</select></label>
              <label class="input">情感预设<select id="voiceMood">${options(presetNames)}</select></label>
            </div>
            <label class="input" id="voiceCustom">音色 ID<input id="voiceId" maxlength="80" placeholder="zh-CN-XiaoxiaoNeural" autocomplete="off"></label>
            <div class="two">${[['Rate', '语速'], ['Pitch', '音高']].map(([id, name]) => `
              <label class="input"><span>${name}微调 <output id="voice${id}Value"></output></span>
              <input type="range" id="voice${id}" aria-label="${name}微调" min="-8" max="8" step="1"></label>`).join('')}</div>
            <div class="actions">${PACK.online ? btn('voiceGenerate', '生成试听', 'dark', 'spark') : ''}${btn('voiceScript', '导出讲稿', '', 'export')}</div>
            <p id="voiceRoute">${PACK.online ? '确认后仅将讲稿与音色参数发给 Microsoft Edge 在线语音服务。' : '离线版可直接试听已有配音。新配音可导出讲稿，交由门店合成后导入音轨，或自行录制 MP3。'}</p>
            <h3>导入已有配音</h3>
            <p>一场一份已获授权的录音，限 180 秒、2 MB。请先移除音频中的私人信息。</p>
            <div class="actions">${btn('voiceImport', '导入 MP3 或音轨 JSON')}
              <input type="file" id="voiceFile" accept=".mp3,.json,audio/mpeg,application/json" hidden>
            </div>
          </div>
        </fieldset>
        <div class="voice-line" role="status"><p id="voiceMessage"></p>${btn('voiceCancel', '取消生成')}</div>
      </section>`;
      const texts = all('[data-line]'), clocks = all('[data-time]'), cues = all('[data-jump]');
      const player = el('voicePreview');
      const controls = el('voiceFields');
      el('voiceName').value = Object.hasOwn(voices, selection.voice) ? selection.voice : 'other';
      el('voiceId').value = el('voiceName').value === 'other' ? selection.voice : '';
      el('voiceMood').value = selection.preset;
      el('voiceRate').value = selection.rate;
      el('voicePitch').value = selection.pitch;
      el('voiceCancel').hidden = true;
      el('voiceReset').hidden = !saved && !obsolete;
      texts.forEach((input, i) => input.value = draft?.lines[i] ?? current.lines[i]);
      const readLines = () => texts.map((item) => item.value.trim());
      const readTimes = () => clocks.map((item) => item.valueAsNumber);
      const settings = () => ({
        voice: el('voiceName').value === 'other' ? el('voiceId').value.trim() : el('voiceName').value,
        preset: el('voiceMood').value,
        rate: +el('voiceRate').value,
        pitch: +el('voicePitch').value,
      });
      const track = () => take?.track || current;
      const message = (text, error = false) => {
        el('voiceMessage').textContent = text;
        el('voiceMessage').classList.toggle('alert', error);
      };
      function loadAudio() {
        const t = track();
        player.pause();
        if (t.src) player.src = t.src;
        player.hidden = !t.src;
        el('voiceLength').textContent = t.src ? t.duration.toFixed(2) + ' 秒' : '';
        clocks.forEach((item, i) => {
          item.value = t.src ? t.times[i] : '';
          item.parentElement.hidden = !t.src;
          item.disabled = !i || (!take && !saved);
        });
        el('voiceTitle').textContent = take ? take.title + ' · 待采用' : '当前演示 · ' + label;
      }
      loadAudio();
      if (draft) clocks.forEach((item, i) => item.value = draft.times[i]);

      function update() {
        const t = track(), lines = readLines(), times = readTimes(), style = settings();
        const error = scriptError(lines, count);
        const badTime = t.src && timingError(times, count, t.duration);
        const badVoice = style.voice.length > 80 || !/^[a-z]{2,3}-[A-Z]{2}-(?:[A-Za-z0-9]+-)?[A-Za-z0-9]+Neural$/.test(style.voice);
        const styleChanged = !same(style, take?.settings || defaults);
        const mismatch = take?.recording ? false : !same(lines, t.lines) || (take?.settings && styleChanged);
        const timingChanged = t.src && !same(times, current.times);
        const dirty = take || timingChanged || !same(lines, current.lines) || !same(style, defaults);
        el('voiceHint').classList.toggle('attention', Boolean(mismatch || styleChanged || take || timingChanged));
        if (dirty)
          cache.set(id, { signature, take, lines: texts.map((i) => i.value), times: clocks.map((i) => i.value), settings: style });
        else cache.delete(id);

        el('voiceDiscard').hidden = !dirty;
        el('voiceCustom').hidden = el('voiceName').value !== 'other';
        el('voiceId').setAttribute('aria-invalid', badVoice);
        el('voiceCount').textContent = count + ' 段　' + lines.join('').length + ' / 600 字';
        el('voiceRateValue').textContent = (style.rate > 0 ? '+' : '') + style.rate + '%';
        el('voicePitchValue').textContent = (style.pitch > 0 ? '+' : '') + style.pitch + ' Hz';
        texts.forEach((item, i) => item.setAttribute('aria-invalid', !lines[i] || lines[i].length > 180 || /[\p{Cc}\p{Cs}]/u.test(lines[i])));
        cues.forEach((item, i) => {
          item.disabled = !t.src || !!badTime;
          clocks[i].setAttribute('aria-invalid', !!badTime &&
            (!Number.isFinite(times[i]) || times[i] >= t.duration || (i && times[i] <= times[i - 1])));
        });
        el('voiceValidation').textContent = error || badTime || (badVoice ? '请填写完整音色 ID，例如 zh-CN-XiaoxiaoNeural。' : '');
        el('voiceScript').disabled = !!error || badVoice;
        if (PACK.online) el('voiceGenerate').disabled = el('voiceScript').disabled;
        el('voiceAdopt').disabled = !t.src || !!(badTime || error || mismatch) || (!take && !timingChanged);
        el('voiceSave').disabled = !t.src || !!(badTime || error || mismatch);
        el('voiceHint').textContent = mismatch
          ? '试听仍是上一版。请按当前讲稿和参数重新合成，或导入对应录音。'
          : take?.recording
            ? '已按字数估算时间。请逐段试听，按录音校准字幕和起始秒数。'
            : take || timingChanged
              ? '请核对语音和步骤。采用后才会替换本场演示配音。'
              : styleChanged
                ? '音色或参数已改，重新合成后才会生效。'
                : t.src
                  ? '可直接离线播放。修改讲稿后，需重新配音。'
                  : '本场暂无录音，演示时会随步骤显示字幕。';
      }
      update();
      controls.oninput = (e) => {
        if (e.target === el('voiceFile')) return;
        message('');
        update();
      };

      function highlight() {
        const selected = readTimes().findLastIndex((t) => t <= player.currentTime);
        cues.forEach((item, i) => {
          const playing = i === selected && !player.paused;
          if (playing === item.parentElement.classList.contains('is-playing')) return;
          item.parentElement.classList.toggle('is-playing', playing);
          item.setAttribute('aria-label', (playing ? '暂停' : '试听') + ' · ' + names[i]);
          item.innerHTML = icon(playing ? 'pause' : 'play', 14) + esc(names[i]);
        });
      }
      player.onplay = () => {
        stopPreview();
        highlight();
      };
      player.ontimeupdate = player.onpause = highlight;
      player.onerror = () => {
        if (valid() && player.isConnected) message('试听失败，请检查 MP3 是否可播放。', true);
      };
      cues.forEach((cue, i) => cue.onclick = async () => {
        if (cue.parentElement.classList.contains('is-playing')) return player.pause();
        try {
          player.currentTime = clocks[i].valueAsNumber;
          await player.play();
        } catch (e) {
          if (valid() && player.isConnected && e.name !== 'AbortError') message('无法跳转，请点击播放器重试。', true);
        }
      });

      const payload = () => ({ lines: readLines(), ...settings() });
      const result = () => ({ src: track().src, lines: readLines(), times: readTimes(), duration: track().duration });
      function save(data, name) {
        try {
          download(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), name + '.json');
          message('已发起下载。请妥善保管包含定制内容的文件。');
        } catch {
          message('下载失败，请检查浏览器的下载权限后重试。', true);
        }
      }
      el('voiceScript').onclick = () => save(payload(), '讲稿');
      el('voiceSave').onclick = () => save(result(), '音轨');
      function refreshPanel() {
        player.pause();
        cache.delete(id);
        draw();
      }
      el('voiceDiscard').onclick = () => {
        if (confirm('放弃本场尚未采用的修改？已用于演示的配音会保留。')) refreshPanel();
      };
      el('voiceReset').onclick = () => {
        if (!valid() || !confirm('移除本场定制配音和草稿，恢复匹配的内置原声或同步字幕？')) return;
        delete project.voiceOverrides[id];
        if (project.voiceSettings) delete project.voiceSettings[id];
        refreshPanel();
        changed('本场已恢复默认讲解');
      };
      el('voiceAdopt').onclick = () => {
        if (!valid()) return toast('场景已更改，请重新核对配音。');
        update();
        if (pending || el('voiceAdopt').disabled) return;
        (project.voiceOverrides ??= {})[id] = { signature, track: result() };
        if (take?.settings) (project.voiceSettings ??= {})[id] = take.settings;
        else if (take && project.voiceSettings) delete project.voiceSettings[id];
        refreshPanel();
        changed('已采用本场配音，客户演示可离线播放');
      };

      async function prepare(title, load, generating = false) {
        if (pending || !valid()) return;
        player.pause();
        const controller = pending = new AbortController();
        const { signal } = controller;
        const timer = setTimeout(() => controller.abort(Error('配音处理超时，请重试。')), 195000);
        controls.disabled = el('voiceReset').disabled = el('voiceDiscard').disabled = true;
        el('voiceCancel').hidden = !generating;
        message(generating ? '正在逐段合成，最长约 3 分钟。离开本页会取消生成。' : '正在本机校验录音…');
        try {
          const candidate = await load(signal);
          signal.throwIfAborted();
          if (!valid()) return;
          take = { title, ...candidate };
          texts.forEach((input, i) => input.value = take.track.lines[i]);
          loadAudio();
          update();
          message('试听已就绪。请核对讲稿和时间，再点击「采用这版配音」。');
          player.scrollIntoView({ block: 'nearest' });
        } catch (error) {
          if (valid()) {
            const reason = signal.aborted ? signal.reason : error;
            message(reason.message || '配音处理失败，请重试。', true);
          }
        } finally {
          clearTimeout(timer);
          pending = null;
          el('voiceCancel').hidden = true;
          controls.disabled = el('voiceReset').disabled = el('voiceDiscard').disabled = false;
        }
      }
      el('voiceCancel').onclick = () => pending?.abort(Error('已取消生成。'));
      el('voiceImport').onclick = () => el('voiceFile').click();
      el('voiceFile').onchange = (event) => {
        const file = event.target.files[0];
        event.target.value = '';
        if (!file) return;
        prepare('导入录音', async () => {
          if (/\.mp3$/i.test(file.name)) {
            if (file.size > limit) throw Error('MP3 不能超过 2 MB。');
            return { recording: true, track: await importRecording(file, readLines()) };
          }
          if (!/\.json$/i.test(file.name)) throw Error('请选择 MP3 或音轨 JSON 文件。');
          if (file.size > 3 * 1024 * 1024) throw Error('音轨 JSON 不能超过 3 MB。');
          let raw;
          try {
            raw = JSON.parse(await file.text());
          } catch {
            throw Error('无法读取音轨 JSON 文件，请检查文件格式。');
          }
          const track = await checkTrack(raw, count);
          if (valid() && !same(track.lines, readLines()) &&
              !confirm('录音与当前讲稿不同。将用文件中的讲稿替换本场草稿，是否继续？'))
            throw Error('已保留当前讲稿。');
          return { track };
        });
      };

      if (PACK.online) el('voiceGenerate').onclick = () => {
        const data = payload();
        const review = [
          '确认将以下讲稿与音色参数发送至 Microsoft Edge 在线语音服务？请先移除姓名、住址等私人信息。',
          data.voice + ' · ' + data.preset + ' · 语速微调 ' + data.rate + '% · 音高微调 ' + data.pitch + ' Hz',
          ...data.lines.map((s, i) => i + 1 + '. ' + s),
        ];
        if (!confirm(review.join('\n\n'))) return;
        prepare('新合成', async (signal) => {
          let response, body;
          try {
            response = await fetch('/api/narrate', {
              method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(data), signal, redirect: 'error',
            });
            body = await response.json();
          } catch {
            throw Error('本机配音服务连接失败，请检查服务或导入已有录音。');
          }
          if (!response.ok) throw Error(body?.error || '生成未完成，请稍后重试。');
          return { settings: settings(), track: await checkTrack(body, count, data.lines) };
        }, true);
      };
    }

    draw();
    function warn(event) {
      if (cache.size || pending) {
        event.preventDefault();
        event.returnValue = true;
      }
    }
    window.addEventListener('beforeunload', warn);
    return () => {
      closed = true;
      window.removeEventListener('beforeunload', warn);
      el('voicePreview')?.pause();
      pending?.abort();
      if (cache.has(id)) toast('配音草稿仅在本次打开期间保留。返回原场景即可继续。');
      else if (pending) toast('已中止本场配音处理。');
    };
  };
})();
