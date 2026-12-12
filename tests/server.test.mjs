// 仅在回环地址启用两个临时端口，测试不读取本机服务密钥，也不向外部模型发送数据。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, request } from 'node:http';
import { once } from 'node:events';
import { serve } from '../server.mjs';

const page = '<!doctype html><title>本地测试工作台</title>';
// 本地画布绘制的 64 × 64 纯色色块，已在 Chrome 解码。
const jpeg =
  'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/4gHYSUNDX1BST0ZJTEUAAQEAAAHIAAAAAAQwAABtbnRyUkdCIFhZWiAH4AABAAEAAAAAAABhY3NwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAA9tYAAQAAAADTLQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAlkZXNjAAAA8AAAACRyWFlaAAABFAAAABRnWFlaAAABKAAAABRiWFlaAAABPAAAABR3dHB0AAABUAAAABRyVFJDAAABZAAAAChnVFJDAAABZAAAAChiVFJDAAABZAAAAChjcHJ0AAABjAAAADxtbHVjAAAAAAAAAAEAAAAMZW5VUwAAAAgAAAAcAHMAUgBHAEJYWVogAAAAAAAAb6IAADj1AAADkFhZWiAAAAAAAABimQAAt4UAABjaWFlaIAAAAAAAACSgAAAPhAAAts9YWVogAAAAAAAA9tYAAQAAAADTLXBhcmEAAAAAAAQAAAACZmYAAPKnAAANWQAAE9AAAApbAAAAAAAAAABtbHVjAAAAAAAAAAEAAAAMZW5VUwAAACAAAAAcAEcAbwBvAGcAbABlACAASQBuAGMALgAgADIAMAAxADb/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/2wBDAQMDAwQDBAgEBAgQCwkLEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBD/wAARCABAAEADASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAj/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFgEBAQEAAAAAAAAAAAAAAAAAAAUG/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAwDAQACEQMRAD8AtgBo0QAAAAAAAAAAAAAAAAAAAAAAAAAAAAAB/9k=';
const render = { style: '原木自然', references: [jpeg], layout: '1F 客厅 0.2 0.3' };
const text = { text: '晚归不要音乐，先点亮客厅的脚灯' };
const analysis = {
  members: '',
  priorities: ['晚归'],
  constraints: ['不要音乐'],
  preferences: [],
  conflicts: [],
  evidence: ['不要音乐'],
  suggestions: [],
  quiet: true,
};
const result = (value) => ({ choices: [{ message: { content: JSON.stringify(value) } }] });
const noLeaks = /本地保密样本|内部密钥样本|private-fixture|内部价单|客户住址|上游原文/;
const limit = 3500000;

async function listen(t, server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(async () => {
    const closed = once(server, 'close');
    server.close();
    server.closeAllConnections();
    await closed;
  });
  return 'http://127.0.0.1:' + server.address().port;
}

// 以网络边界为准校验 Host、Origin、原始消息、内容类型与 HTTP 状态。
function send(base, route, data, { method = 'POST', origin = base, host, type = 'application/json' } = {}) {
  const body = typeof data === 'string' ? data : JSON.stringify(data);
  const headers = { 'Content-Type': type };
  if (origin !== null) headers.Origin = origin;
  if (host) headers.Host = host;
  if (body != null) headers['Content-Length'] = Buffer.byteLength(body);
  const reqUrl = route.startsWith('/') ? route : '/api/' + route;
  return new Promise((resolve, reject) => {
    const req = request(base + reqUrl, { method, headers, signal: AbortSignal.timeout(6000) }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('error', reject);
      res.on('end', () =>
        resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString() }),
      );
    });
    req.on('error', reject);
    req.end(body);
  });
}

async function expectStatus(promise, status) {
  const response = await promise;
  assert.equal(response.status, status);
  assert.equal(response.headers['cache-control'], 'no-store');
  assert.equal(response.headers['x-frame-options'], 'DENY');
  assert.equal(response.headers['referrer-policy'], 'no-referrer');
  assert.equal(response.headers['x-content-type-options'], 'nosniff');
  assert.equal(response.headers['access-control-allow-origin'], undefined);
  assert.doesNotMatch(response.body, noLeaks);
  if (status >= 400) {
    assert.match(response.headers['content-type'], /^application\/json/);
    const obj = JSON.parse(response.body);
    assert.deepEqual(Object.keys(obj), ['error']);
    assert.ok(obj.error);
  }
  return response.body;
}

async function fixture(t, { env = {}, timeout = 0 } = {}) {
  const calls = [];
  const planned = [];
  const upstream = createServer(async (req, res) => {
    try {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const raw = Buffer.concat(chunks);
      calls.push({ url: req.url, method: req.method, headers: req.headers, raw });
      const next = planned.shift();
      if (!next) {
        res.writeHead(500);
        res.end('unexpected mock call');
        return;
      }
      if (next.wait) return; // 保留未完成连接，测试结束时由 listen() 回收。
      if (next.close) {
        res.destroy();
        return;
      }
      res.writeHead(next.status || 200, { 'Content-Type': 'application/json', ...next.headers });
      res.end(next.raw ?? JSON.stringify(next.json));
    } catch (err) {
      if (!res.destroyed) res.destroy(err);
    }
  });
  const local = await listen(t, upstream);
  const config = {
    QQ_TEXT_URL: local + '/text',
    QQ_TEXT_MODEL: 'text-fixture',
    QQ_TEXT_KEY: 'private-fixture-text',
    QQ_IMAGE_URL: local + '/image',
    QQ_IMAGE_MODEL: 'image-fixture',
    QQ_IMAGE_KEY: 'private-fixture-image',
    ...env,
  };
  let blocked = 0;
  const call = (target, options) => {
    if (new URL(target).origin !== local) {
      blocked++;
      throw new Error('测试禁止访问本地模拟服务之外的目标');
    }
    const signal = timeout ? AbortSignal.any([options.signal, AbortSignal.timeout(timeout)]) : options.signal;
    return fetch(target, { ...options, signal });
  };
  const base = await listen(t, serve(page, config, call));
  t.after(() => assert.equal(blocked, 0));
  return { calls, planned, local, base, post: (route, data, option) => send(base, route, data, option) };
}

test('工作台只接受当前回环端口的 Host 与同源请求，拒绝未知路径及错误方法', async (t) => {
  const { post, base, calls } = await fixture(t);
  const get = { method: 'GET', origin: null };
  assert.equal(await expectStatus(post('/', undefined, get), 200), page);
  assert.equal(await expectStatus(post('/favicon.ico', undefined, get), 204), '');
  await expectStatus(post('/', undefined, { ...get, host: 'other.invalid' }), 403);
  await expectStatus(post('intent', undefined, get), 404);
  await expectStatus(post('other', text), 404);
  for (const [route, input] of [
    ['analyze', text],
    ['intent', text],
    ['render', render],
  ]) {
    for (const origin of [null, 'null', 'https://other.invalid', base + '/other']) {
      await expectStatus(post(route, input, { origin }), 403);
    }
    await expectStatus(post(route, input, { host: 'localhost' }), 403);
  }
  assert.equal(calls.length, 0);
});

test('无配置时三路返回 503，可继续本地工作，禁止向未授权目标发出请求', async (t) => {
  const base = await listen(
    t,
    serve(page, {}, () => assert.fail('不应调用上游')),
  );
  for (const route of ['analyze', 'intent', 'render']) {
    const body = await expectStatus(send(base, route, route === 'render' ? render : text), 503);
    assert.match(body, /本地/);
  }
  const { post, calls } = await fixture(t, {
    env: { QQ_TEXT_URL: 'http://example.invalid/text', QQ_IMAGE_MODEL: '' },
  });
  await expectStatus(post('analyze', text), 503);
  await expectStatus(post('render', render), 503);
  assert.equal(calls.length, 0);
});

test('正文校验覆盖空白、错误类型、错误媒体、超长或过多参考图及字节上限', async (t) => {
  const { post, calls, planned } = await fixture(t);
  for (const value of [[], null, '{bad', {}, { text: 0 }, { text: '    ' }, { text: '字'.repeat(6001) }]) {
    await expectStatus(post('analyze', value), 400);
  }
  await expectStatus(post('intent', text, { type: 'text/plain' }), 400);
  for (const input of [
    {},
    { ...render, style: '长'.repeat(41) },
    { ...render, references: [] },
    { ...render, references: [jpeg, jpeg, jpeg] },
    { ...render, references: ['data:text/plain;base64,QQ=='] },
  ]) {
    await expectStatus(post('render', input), 400);
  }
  const envelope = { text: 'a'.repeat(6000), unused: '' };
  const length = limit - Buffer.byteLength(JSON.stringify(envelope));
  await expectStatus(post('intent', { ...envelope, unused: 'x'.repeat(length + 1) }), 413);
  assert.equal(calls.length, 0);
  planned.push({ json: result({ command: '开灯' }) });
  const body = await expectStatus(
    post('intent', { ...envelope, unused: 'x'.repeat(length) }, { type: 'application/json; charset=utf-8' }),
    200,
  );
  assert.deepEqual(JSON.parse(body), { command: '开灯' });
  assert.equal(calls.length, 1);
});

test('访谈仅转发选定文本，不转发档案或令牌，去除额外输出和杜撰证据', async (t) => {
  const { post, calls, planned } = await fixture(t);
  planned.push({
    json: result({ ...analysis, evidence: ['不要音乐', '从未说过的建议'], extra: '上游原文' }),
  });
  const body = await expectStatus(
    post('analyze', {
      ...text,
      address: '客户住址',
      note: '本地保密样本',
      cost: '内部价单',
      key: '内部密钥样本',
    }),
    200,
  );
  assert.deepEqual(JSON.parse(body), analysis);
  assert.equal(calls.length, 1);
  const [call] = calls;
  assert.equal(call.method, 'POST');
  assert.equal(call.url, '/text');
  assert.equal(call.headers.authorization, 'Bearer private-fixture-text');
  const sent = JSON.parse(call.raw);
  assert.deepEqual(Object.keys(sent).sort(), ['messages', 'model']);
  assert.equal(sent.model, 'text-fixture');
  assert.equal(sent.messages[0].role, 'system');
  assert.deepEqual(sent.messages[1], { role: 'user', content: text.text });
  assert.doesNotMatch(call.raw.toString(), noLeaks);
});

test('文字指令支持围栏 JSON、按路由选择模型与公共凭据，空白或超长指令返回 502', async (t) => {
  const { post, calls, planned } = await fixture(t, {
    env: { QQ_TEXT_KEY: '', QQ_KEY: 'private-fixture-common' },
  });
  const command = '客厅脚灯调到四成，不要音乐';
  const data = result({ command });
  data.choices[0].message.content = '\x60\x60\x60json\n' + data.choices[0].message.content + '\n\x60\x60\x60';
  planned.push({ json: data });
  assert.deepEqual(JSON.parse(await expectStatus(post('intent', text), 200)), { command });
  assert.match(JSON.parse(calls[0].raw).messages[0].content, /command/);
  assert.equal(calls[0].headers.authorization, 'Bearer private-fixture-common');
  for (const value of ['', '   ', 123, '命'.repeat(241)]) {
    planned.push({ json: result({ command: value }) });
    await expectStatus(post('intent', text), 502);
  }
});

test('效果图转发一至两张 JPG，核对 multipart 文件、布局、风格与输出白名单', async (t) => {
  const { post, calls, planned } = await fixture(t);
  for (const n of [1, 2]) {
    const image = jpeg.split(',')[1];
    planned.push({ json: { data: [{ b64_json: image, url: '上游原文' }] } });
    const info = { ...render, references: Array(n).fill(jpeg), rawText: '本地保密样本', address: '客户住址' };
    const response = await expectStatus(post('render', info), 200);
    assert.deepEqual(JSON.parse(response), { image: jpeg });
    const call = calls.at(-1);
    assert.equal(call.url, '/image');
    assert.equal(call.headers.authorization, 'Bearer private-fixture-image');
    assert.doesNotMatch(call.raw.toString(), noLeaks);
    const data = await new Response(call.raw, {
      headers: { 'Content-Type': call.headers['content-type'] },
    }).formData();
    assert.equal(data.get('model'), 'image-fixture');
    assert.ok(data.get('prompt').includes(render.style));
    assert.ok(data.get('prompt').includes(render.layout));
    const files = data.getAll(n === 1 ? 'image' : 'image[]');
    assert.equal(files.length, n);
    for (const file of files) {
      assert.equal(file.type, 'image/jpeg');
      assert.equal(Buffer.from(await file.arrayBuffer()).toString('base64'), image);
    }
  }
});

test('模型拒绝、重定向、断连、错误格式与超大返回不泄漏上游响应正文', async (t) => {
  const { post, calls, planned, local } = await fixture(t);
  const raw = '上游原文 包含内部密钥样本';
  const outputs = [
    { status: 401, raw },
    { status: 429, raw },
    { status: 500, raw },
    { status: 307, headers: { Location: local + '/wrong' }, raw },
    { close: true },
    { raw },
    { json: {} },
    { json: result({ ...analysis, quiet: '不是布尔' }) },
    { json: result({ ...analysis, priorities: Array(51).fill('需求') }) },
    { json: result({ ...analysis, suggestions: ['长'.repeat(401)] }) },
    { headers: { 'content-length': '24000001' }, raw },
  ];
  for (const output of outputs) {
    planned.push(output);
    await expectStatus(post('analyze', text), 502);
  }
  assert.equal(calls.length, outputs.length);
  for (const image of [null, '非图像', 'QQ==', 'data:image/svg+xml;base64,QQ==']) {
    planned.push({ json: { data: [{ b64_json: image }] } });
    await expectStatus(post('render', render), 502);
  }
});

test('并发三路上游等待超时均返回 504，重试可恢复，不写入客户内容日志', async (t) => {
  // 仅缩短注入的测试网络超时，仍通过临时 HTTP 服务触发真实 fetch 取消。
  const { post, planned, calls } = await fixture(t, { timeout: 180 });
  const logs = [];
  for (const key of ['log', 'warn', 'error', 'info'])
    t.mock.method(console, key, (...args) => logs.push(args.join(' ')));
  planned.push({ wait: true }, { wait: true }, { wait: true });
  await Promise.all(
    ['analyze', 'intent', 'render'].map((route) =>
      expectStatus(post(route, route === 'render' ? render : { text: '本地保密样本' }), 504),
    ),
  );
  assert.equal(calls.length, 3);
  planned.push({ json: result({ command: '重试成功' }) });
  const body = await expectStatus(post('intent', { text: '本地保密样本' }), 200);
  assert.equal(JSON.parse(body).command, '重试成功');
  assert.doesNotMatch(logs.join('\n'), noLeaks);
});

test('网关边界回归 · 地址格式错误、空白风格和截断输入在转发前拒绝', async (t) => {
  const { post, calls } = await fixture(t, { env: { QQ_TEXT_URL: 'bad url', QQ_IMAGE_URL: ':invalid' } });
  await expectStatus(post('analyze', text), 503);
  await expectStatus(post('intent', text), 503);
  await expectStatus(post('render', render), 503);
  await expectStatus(post('render', { ...render, style: '   ' }), 400);
  await expectStatus(post('render', { ...render, references: ['data:image/jpeg;base64,/9j/AA=='] }), 400);
  await expectStatus(post('render', { ...render, references: [jpeg, jpeg.slice(0, -8)] }), 400);
  assert.equal(calls.length, 0);
});

test('网关边界回归 · JPEG、PNG、WebP 完整图片接受，短头或尾部截断均返回 502', async (t) => {
  const { post, planned } = await fixture(t);
  const png =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEAAAABACAYAAACqaXHeAAAA0ElEQVR4AeyVsQ2EQBADEf139SV8E3QBuRPLIsKelz443QZ4PAvn73/dy//zGP8BYFyAAwMwYJwAKzAuAC9BVoAVGCfACowLsPcV0MJZASWydsaAtcY1LwYokbUzBqw1rnkxQImsnTFgrXHNiwFKZO2MAe2Nu3wY4Ai132NAe8MuHwY4Qu33GNDesMuHAY5Q+z0GtDfs8mGAI9R+jwFtDad5MCAl1jaPAW2NpnkwICXWNo8BbY2meTAgJdY2jwFtjaZ5MCAl1jaPAV9v9O3zPwAAAP//0UYzWwAAAAZJREFUAwB6xd/Bz0dUywAAAABJRU5ErkJggg==';
  const webp =
    'data:image/webp;base64,UklGRioCAABXRUJQVlA4WAoAAAAgAAAAPwAAPwAASUNDUMgBAAAAAAHIAAAAAAQwAABtbnRyUkdCIFhZWiAH4AABAAEAAAAAAABhY3NwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAA9tYAAQAAAADTLQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAlkZXNjAAAA8AAAACRyWFlaAAABFAAAABRnWFlaAAABKAAAABRiWFlaAAABPAAAABR3dHB0AAABUAAAABRyVFJDAAABZAAAAChnVFJDAAABZAAAAChiVFJDAAABZAAAAChjcHJ0AAABjAAAADxtbHVjAAAAAAAAAAEAAAAMZW5VUwAAAAgAAAAcAHMAUgBHAEJYWVogAAAAAAAAb6IAADj1AAADkFhZWiAAAAAAAABimQAAt4UAABjaWFlaIAAAAAAAACSgAAAPhAAAts9YWVogAAAAAAAA9tYAAQAAAADTLXBhcmEAAAAAAAQAAAACZmYAAPKnAAANWQAAE9AAAApbAAAAAAAAAABtbHVjAAAAAAAAAAEAAAAMZW5VUwAAACAAAAAcAEcAbwBvAGcAbABlACAASQBuAGMALgAgADIAMAAxADZWUDggPAAAAJADAJ0BKkAAQAA+bTaZSSQjIqEiCACADYlpAAAQaFV4hcYBcQAA/vWg//dJ+p/ov73LREvAtdQgAAAAAA==';
  for (const image of [jpeg, png, webp]) {
    const value = image.split(',')[1];
    planned.push({ json: { data: [{ b64_json: value }] } });
    assert.deepEqual(JSON.parse(await expectStatus(post('render', render), 200)), { image });
    for (const partial of [value.slice(0, 5), value.slice(0, -12)]) {
      planned.push({ json: { data: [{ b64_json: partial }] } });
      await expectStatus(post('render', render), 502);
    }
  }
});
