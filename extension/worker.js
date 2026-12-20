'use strict';

// 抖音商机助手后台版 2.2.3：只做后台读取，判定交给 DSH/Codex AI 智能体。
const WORKER_VERSION = '2.2.3';
const WORKER_ENGINE = 'ai-agent';
const MAX_ROWS = 3000;
const MAX_BYTES = 2800000;
const workerInfo = () => ({ engine: WORKER_ENGINE, version: WORKER_VERSION });

let port, state, aborter, busy = false, timer, tab, expected;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const badge = text => chrome.action.setBadgeText({ text });

// A selected tab may be in an unfocused window. Stop even on transient selection.
let selected = false;
chrome.tabs.onActivated.addListener(({tabId}) => {
  if (busy && tabId === tab) {
    selected = true;
    aborter.abort();
  }
});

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
  if (!document.body) return { waiting:true };
  const visible = e => e?.getClientRects().length && getComputedStyle(e).visibility !== 'hidden';
  const find = (s, r = document) => [...r.querySelectorAll(s)].filter(visible);
  if (/验证码|完成验证|安全验证|访问过于频繁|请先登录|登录后查看|登录后搜索/.test(document.body.innerText) || find('iframe[src*="captcha"],[data-e2e="login-modal"]').length) return { block: true };
  if (mode === 'search') {
    const links = [];
    const anchors = find('a[href]');
    for (const a of anchors) {
      const u = new URL(a.href, location.href);
      if (u.origin !== location.origin) continue;
      const id = u.pathname.match(/^\/video\/(\d+)\/?$/)?.[1] ||
        (/^\/(?:search\/|user\/|$)/.test(u.pathname) && u.searchParams.get('modal_id'));
      if (id && /^\d+$/.test(id)) links.push([location.origin+'/video/'+id,
        a.innerText.trim() || a.title || a.querySelector('img')?.alt || '']);
    }
    return { links, anchors: anchors.length, cards: find('[data-e2e*="search-card"],[data-e2e="search-result"] li').length };
  }
  const title = find('[data-e2e="video-desc"],[data-e2e="video-title"],h1')[0]?.innerText.trim();
  const items = find('[data-e2e="comment-item"],[data-e2e="comment-list-item"]');
  const button = find('[data-e2e="video-comment-icon"],[data-e2e="video-comment-count"],button[aria-label="评论"],[role="button"][aria-label="评论"]')[0];
  const rows = [];
  // Use rendered lines only. Preserve the body even when dynamic CSS changes.
  function extractLines(el, nick) {
    const lines = (el.innerText || '').split(/\r?\n/);
    const first = lines.findIndex(x=>x.trim());
    if (first<0) return ['', ''];
    let start = first;
    const header = lines[first].trim();
    const time = /^(?:刚刚|今天|昨天|前天|\d+\s*(?:秒|分钟|小时|天|周|个月|年)前|(?:\d{4}[-/.年])?\d{1,2}[-/.月]\d{1,2}日?)(?:\s+\d{1,2}:\d{2})?(?:\s*[·•・]\s*.*)?$/;
    let end = lines.findIndex((x,i)=>i>first && time.test(x.trim()));
    if (end<0) end=lines.length;
    if (nick && (header===nick || header.startsWith(nick+' '))) start++;
    else if (nick && header.startsWith(nick)) lines[first]=lines[first].trimStart().slice(nick.length);
    if (!nick && end<lines.length && end-first>=2) {nick=header;start++;}
    if (start>first && /^(作者|置顶|作者置顶)$/.test(lines[start]?.trim())) start++;
    if (end===lines.length) {
      while (end>start+1 && /^(?:回复|分享|举报|展开\d+条回复|收起|点赞|赞|\d+(?:\.\d+)?万?)$/.test(lines[end-1].trim())) end--;
    }
    return [nick,lines.slice(start,end).join('\n')];
  }
  for (const el of items) {
    const user = find('a[href*="/user/"],[data-e2e="comment-user-name"]',el).find(e=>e.innerText?.trim());
    let name = user?.innerText.trim() || '';
    const content = find('[data-e2e="comment-content"],[data-e2e="comment-text"],[data-e2e="comment-item-content"],.comment-content,.comment-item-content,.comment-text',el)[0];
    const parts = find('.distinguish',el).filter(e=>!e.closest('a,button'));
    let text = content?.innerText || '';
    if (!text.trim()) {
      const [who,body] = extractLines(el,name);
      name=who;
      text=parts.length===1 && parts[0].innerText.trim() ? parts[0].innerText : body;
    }
    if (text.trim()) rows.push([name,text]);
  }
  return { title, rows, items:items.length, button:!!button,
    empty: !items.length && /暂无评论|还没有评论|快来抢首评/.test(document.body.innerText) };
}

async function guard() {
  aborter.signal.throwIfAborted();
  const t = await chrome.tabs.get(tab);
  if (t.active) { selected = true; aborter.abort(); }
  aborter.signal.throwIfAborted();
  if (expected !== 'about:blank') {
    const target = new URL(expected);
    const raw = t.pendingUrl || t.url;
    if (!raw || raw === 'about:blank') return null;
    const actual = new URL(raw);
    if (actual.origin !== target.origin || decodeURI(actual.pathname).replace(/\/$/,'') !== decodeURI(target.pathname) ||
        (target.pathname.startsWith('/search/') && actual.searchParams.get('type') !== 'video'))
      throw Error('页面跳转，已停止');
  }
  return t;
}

async function page(url, search) {
  if (!await guard()) throw Error('后台标签不可用，已停止');
  const phase = search ? '搜索页' : '视频页';
  state.phase = phase;
  expected = url;
  await chrome.tabs.update(tab, { url });
  let detail = '页面尚未就绪', stable = 0, last = -1;
  for (let i = 0; i < 50; i++) {
    await sleep(550);
    const t = await guard();
    if (!t || t.pendingUrl || !t.url || t.url==='about:blank') continue;
    if (t.status !== 'complete' && i<8) continue;
    const [{ result: r }] = await chrome.scripting.executeScript({ target: { tabId: tab }, func: inspect, args: [search ? 'search' : 'read'] });
    if (r.waiting) continue;
    if (r.block) throw Error('需要登录或验证，已停止');
    aborter.signal.throwIfAborted();
    const count = search ? r.links.length : r.rows.length;
    detail = search ? '可见链接 '+r.anchors+'，卡片 '+r.cards+'，视频链接 '+count :
      '评论入口 '+Number(r.button)+'，评论项 '+r.items+'，可读 '+count;
    stable = last === count ? stable+1 : 0;
    last = count;
    if (count && stable>=2 && (search || count>=r.items || stable>=6)) {
      if (!search && r.items>count) state.partial = true;
      return search ? r.links : r;
    }
    if (!search && r.empty && !count && i>=5) return r;
  }
  throw Error(phase+'超时（'+detail+'），已停止');
}

async function run(q) {
  selected = false;
  busy = true;
  aborter = new AbortController();
  state = { ...workerInfo(), id: q.id, rows: [], read: 0, status: '搜索中', done: false };
  let n = 0, truncated = false, outBytes = 0;
  const encoder = new TextEncoder();

  try {
    badge('跑');
    send();
    expected = 'about:blank';
    const [anchor] = await chrome.tabs.query({active:true,currentWindow:true,windowType:'normal'});
    if (!anchor || anchor.incognito) throw Error('无可用普通窗口，已停止');
    aborter.signal.throwIfAborted();
    const created = await chrome.tabs.create({windowId:anchor.windowId, active:false, url:expected});
    tab = created.id;
    if (created.active) { selected = true; aborter.abort(); }
    await guard();
    await chrome.tabs.update(tab, { muted: true });
    const links = new Map(await page('https://www.douyin.com/search/' + encodeURIComponent(q.kw) + '?type=video', true));
    outer: for (const [url, fallback] of [...links].slice(0, q.num)) {
      state.status = '正在读取第 ' + (++n) + ' 个视频';
      send();
      const v = await page(url, false), title = v.title || fallback;
      if (!title && v.rows.length) state.missingTitle = true;
      state.videos = n;
      state.perVideo ??= [];
      state.perVideo.push(v.rows.length);
      for (const [name, c] of v.rows) {
        if (!await guard()) throw Error('标签不可用，已停止');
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
    await guard();
    state.truncated = truncated;
    state.status = '完成 ' + n + ' 个视频 · ' + state.read + ' 条已读评论' + (truncated ? ' · 达到回传上限，仅返回已收集部分' : '') + ' · 待 AI 智能体判定';
  } catch (e) {
    state.status = selected ? (state.phase || '初始化')+' · 任务标签被选中，已停止并保留标签' : aborter.signal.aborted ? '已停止' :
      (state.phase || '初始化')+' · '+(/^(无可用普通窗口|搜索页超时|视频页超时|需要登录|页面跳转|任务标签|标签不可用|后台标签)/.test(e.message) ? e.message : '后台标签或脚本执行异常，已停止');
  } finally {
    // Never close a tab: selection can race a check followed by tabs.remove.
    tab = null;
    state.done = true;
    busy = false;
    send();
    badge(port ? '开' : '断');
  }
}
