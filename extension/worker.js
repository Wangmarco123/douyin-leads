'use strict';

// 抖音商机助手后台版 2.2.0：只做后台读取，判定交给 DSH/Codex AI 智能体。
const WORKER_VERSION = '2.2.0';
const WORKER_ENGINE = 'ai-agent';
const MAX_ROWS = 3000;
const MAX_BYTES = 2800000;
const workerInfo = () => ({ engine: WORKER_ENGINE, version: WORKER_VERSION });

let port, state, aborter, busy = false, timer, tab, expected;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const badge = text => chrome.action.setBadgeText({ text });

function send() {
  port?.postMessage({ ...workerInfo(), ...(state || {}) });
}

async function connect() {
  if (port || !(await chrome.storage.local.get('enabled')).enabled || port) return;
  port = chrome.runtime.connectNative('cn.local.dy_assistant_v2');
  port.onDisconnect.addListener(() => {
    void chrome.runtime.lastError;
    port = null;
    clearInterval(timer);
    aborter?.abort();
    badge('断');
  });
  port.onMessage.addListener(q => {
    if (!q || !q.id) return;
    if (q.stop) {
      if (busy) aborter.abort();
      else if (!state?.done || state.id !== q.id) {
        state = { ...workerInfo(), id: q.id, status: '已停止', done: true, rows: [], read: 0 };
        send();
      }
      return;
    }
    if (!busy && state?.id !== q.id) {
      if (q.started) {
        state = { ...workerInfo(), id: q.id, status: '连接中断，已停止', done: true };
        send();
      } else run(q);
    }
  });
  badge('开');
  send();
  timer = setInterval(() => port?.postMessage(workerInfo()), 500);
}

async function toggle() {
  const enabled = !(await chrome.storage.local.get('enabled')).enabled;
  await chrome.storage.local.set({ enabled });
  if (enabled) {
    chrome.alarms.create('check', { periodInMinutes: 1 });
    connect();
  } else {
    chrome.alarms.clear('check');
    aborter?.abort();
    clearInterval(timer);
    port?.disconnect();
    port = null;
    badge('关');
  }
}

chrome.action.onClicked.addListener(toggle);
chrome.alarms.onAlarm.addListener(connect);
connect();

// 此函数会被序列化后在抖音页面执行，不能引用外部变量。
function inspect(mode) {
  const visible = e => e?.getClientRects().length && getComputedStyle(e).visibility !== 'hidden';
  const find = (s, r = document) => [...r.querySelectorAll(s)].filter(visible);
  if (/验证码|完成验证|安全验证|访问过于频繁|请先登录|登录后查看|登录后搜索/.test(document.body.innerText) || find('iframe[src*="captcha"],[data-e2e="login-modal"]').length) return { block: true };
  if (mode === 'search') {
    const links = find('a[href*="/video/"]').filter(a => a.origin === location.origin && /^\/video\/\d+\/?$/.test(a.pathname));
    return { links: links.map(a => [a.origin + a.pathname.replace(/\/$/, ''), a.innerText.trim() || a.title || a.querySelector('img')?.alt || '']) };
  }
  const title = find('[data-e2e="video-desc"],[data-e2e="video-title"],h1')[0]?.innerText.trim();
  const items = find('[data-e2e="comment-item"],[data-e2e="comment-list-item"]');
  if (!items.length && mode === 'open') find('[data-e2e="video-comment-icon"],button[aria-label="评论"]')[0]?.click();
  const rows = items.map(el => [find('a[href*="/user/"],[data-e2e="comment-user-name"]', el)[0]?.innerText.trim() || '', find('[data-e2e="comment-content"],[data-e2e="comment-text"],.comment-content', el)[0]?.innerText || '']).filter(r => r[1].trim());
  return { title, rows, empty: /暂无评论|还没有评论|快来抢首评/.test(document.body.innerText) };
}

async function guard() {
  aborter.signal.throwIfAborted();
  const t = await chrome.tabs.get(tab);
  if (t.active || (expected !== 'about:blank' && (t.pendingUrl || t.url) !== expected)) throw Error('标签已切换或发生跳转，已停止');
  return t;
}

async function page(url, search) {
  await guard();
  expected = url;
  await chrome.tabs.update(tab, { url });
  let opened = false;
  for (let i = 0; i < 35; i++) {
    await sleep(550);
    const t = await guard();
    if (t.status !== 'complete' || t.url !== url) continue;
    const [{ result: r }] = await chrome.scripting.executeScript({ target: { tabId: tab }, func: inspect, args: [search ? 'search' : opened ? 'read' : 'open'] });
    if (r.block) throw Error('需要登录或验证，已停止');
    if (search && r.links.length) return r.links;
    if (!search && (r.rows.length || r.empty)) return r;
    opened = true;
  }
  throw Error('页面未加载或可见结构不匹配，已停止');
}

async function run(q) {
  busy = true;
  aborter = new AbortController();
  state = { ...workerInfo(), id: q.id, rows: [], read: 0, status: '搜索中', done: false };
  let n = 0, truncated = false, outBytes = 0;
  const encoder = new TextEncoder();

  try {
    badge('跑');
    send();
    expected = 'about:blank';
    tab = (await chrome.tabs.create({ active: false, url: expected })).id;
    await chrome.tabs.update(tab, { muted: true });
    const links = new Map(await page('https://www.douyin.com/search/' + encodeURIComponent(q.kw) + '?type=video', true));
    outer: for (const [url, fallback] of [...links].slice(0, q.num)) {
      state.status = '正在读取第 ' + (++n) + ' 个视频';
      send();
      const v = await page(url, false), title = v.title || fallback;
      if (!title && v.rows.length) state.missingTitle = true;
      for (const [name, c] of v.rows) {
        await guard();
        const row = [url, title, name, c];
        const bytes = encoder.encode(JSON.stringify(row)).length + 1;
        if (state.rows.length >= MAX_ROWS || outBytes + bytes > MAX_BYTES) {
          truncated = true;
          break outer;
        }
        state.rows.push(row);
        outBytes += bytes;
        state.read++;
        if (state.read % 100 === 0) send();
      }
    }
    state.truncated = truncated;
    state.status = '完成 ' + n + ' 个视频 · ' + state.read + ' 条已读评论' + (truncated ? ' · 达到回传上限，仅返回已收集部分' : '') + ' · 待 AI 智能体判定';
  } catch (e) {
    state.status = aborter.signal.aborted ? '已停止' : e.message;
  } finally {
    const t = tab && await chrome.tabs.get(tab).catch(() => null);
    if (t && !t.active && t.url === expected && !t.pendingUrl) await chrome.tabs.remove(tab).catch(() => {});
    tab = null;
    state.done = true;
    busy = false;
    send();
    badge(port ? '开' : '断');
  }
}
