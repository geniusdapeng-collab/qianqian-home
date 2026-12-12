// 只在用户选定的文件集合中读字节。索引和文件句柄只在本次会话内存中存在。
const sets = [
  ['庆祝', /生日|节庆|庆祝|喜庆|节日|欢快|欢庆|birthday|happy|party/i],
  ['爵士', /爵士|酒吧|咖啡|用餐|jazz|bossa|swing/i],
  ['清晨', /清晨|起床|明亮|清新|早晨|morning|nature/i],
  ['钢琴', /钢琴|piano|琴声|琴曲|抒情/i],
  ['舒缓', /温暖|柔和|柔美|轻柔|浪漫|温馨|舒缓|回家|安静|宁静|peace|soft|warm|calm/i],
  ['迎宾', /欢迎|来客|迎宾|欢乐|会客|欢快|轻快|活泼|明快|happy|lounge/i],
  ['弦乐', /弦乐|提琴|吉他|guitar|violin|古典/i],
];
const tags = (str) => sets.filter(([, r]) => r.test(str)).map(([s]) => s);
export function musicAt(scene, step) {
  if (!scene || scene.silent || step < 0) return -1;
  let start = -1;
  for (let i = 0; i <= step; i++) {
    const s = scene.steps[i];
    if (s.fx.music === 0) start = -1;
    else if (s.fx.music && start < 0 && s.actions.speaker) start = i;
  }
  return start;
}
export function recommend(library, scene, preferences = [], recent = []) {
  if (!scene || !scene.steps.some((_, i) => musicAt(scene, i) >= 0)) return [];
  const focus = tags([scene.name, scene.mood].join(' ')),
    liked = tags(preferences.join(' '));
  return library
    .flatMap((item) => {
      const matches = focus.filter((k) => item.tags.includes(k)),
        taste = liked.filter((k) => item.tags.includes(k));
      if (item.avoid || (!matches.length && !taste.length)) return [];
      if (/惊悚|压抑|恐怖|战斗|紧张|悲伤|悲壮|电锯|警报|激烈|摇滚|重金属|trailer|horror/i.test(item.name))
        return [];
      const duration = scene.steps.length * 4;
      if (item.seconds && item.seconds < duration) return [];
      const score =
        matches.length * 8 +
        taste.length * 5 +
        (item.seconds >= duration + 6 ? 1 : 0) -
        (recent.includes(item.id) ? 3 : 0);
      return [{ ...item, score, reason: [...new Set([...matches, ...taste])].join(' · ') + ' / 文件标签' }];
    })
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name, 'zh'))
    .slice(0, 3);
}
function duration(file) {
  return new Promise((resolve) => {
    const audio = new Audio(),
      url = URL.createObjectURL(file);
    const done = (seconds) => {
      clearTimeout(timer);
      audio.onerror = audio.onloadedmetadata = null;
      audio.removeAttribute('src');
      audio.load();
      URL.revokeObjectURL(url);
      resolve(Number.isFinite(seconds) ? seconds : 0);
    };
    const timer = setTimeout(() => done(0), 5000);
    audio.preload = 'metadata';
    audio.onerror = () => done(0);
    audio.onloadedmetadata = () => done(audio.duration);
    audio.src = url;
  });
}
export async function indexMusic(files, status = () => {}) {
  const lib = [],
    byHash = new Set();
  let duplicate = 0,
    excluded = 0,
    bad = 0,
    done = 0;
  for (const file of files) {
    const title = file.webkitRelativePath || file.name;
    try {
      if (
        !/\.(mp3|wav|m4a|ogg)$/i.test(title) ||
        /音效|提示音|特效|sfx|sound effects/i.test(title) ||
        file.size < 1024 ||
        file.size > 80 * 1024 ** 2
      ) {
        excluded++;
        continue;
      }
      const data = await file.arrayBuffer();
      const head = String.fromCharCode(...new Uint8Array(data, 0, 12));
      if (!/^(ID3|RIFF|OggS|....ftyp|\xff[\xe0-\xff])/s.test(head)) {
        bad++;
        continue;
      }
      const id = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)), (x) =>
        x.toString(16).padStart(2, '0'),
      ).join('');
      if (byHash.has(id)) {
        duplicate++;
        continue;
      }
      byHash.add(id);
      const seconds = await duration(file);
      if (!seconds) {
        bad++;
        continue;
      }
      if (seconds < 8) {
        excluded++;
        continue;
      }
      lib.push({
        file,
        id,
        avoid: /悲伤|恐怖|警报|震撼|紧张|重金属/.test(title),
        seconds,
        name: file.name.replace(/\.[^.]+$/, ''),
        tags: tags(title),
      });
    } catch (error) {
      console.warn('音乐文件不可读', error.name);
      bad++;
    } finally {
      if (++done % 20 === 0) status(done);
    }
  }
  return { lib, excluded, duplicate, bad };
}
