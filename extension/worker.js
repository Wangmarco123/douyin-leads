'use strict';

// 抖音商机助手后台版 2.6.0：只做后台读取，判定交给 DSH/Codex AI 智能体。
const WORKER_VERSION = '2.6.0';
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
function inspect(mode,recheck=false) {
  if (!document.body) return { waiting:true };
  const visible = e => e?.getClientRects().length && getComputedStyle(e).visibility !== 'hidden';
  const find = (s, r = document) => [...r.querySelectorAll(s)].filter(visible);
  if (/验证码|完成验证|安全验证|访问过于频繁|请先登录|登录后查看|登录后搜索/.test(document.body.innerText) || find('iframe[src*="captcha"],[data-e2e="login-modal"]').length) return { block: true };
  let extent=0;
  function advance(nodes,search) {
    const containers=new Map();
    for(const node of nodes) {
      for(let box=node.parentElement;box && box!==document.body;box=box.parentElement){
        if(box.clientHeight<60 || box.scrollHeight<=box.clientHeight+1)continue;
        if(box!==document.scrollingElement && !/auto|scroll/.test(getComputedStyle(box).overflowY))continue;
        containers.set(box,(containers.get(box)||0)+1);
      }
    }
    const root=document.scrollingElement;
    if(root && root.scrollHeight>root.clientHeight+1 && !containers.has(root))containers.set(root,0);
    const ranked=[...containers].sort(([a,x],[b,y])=>y-x);
    extent=ranked[0]?.[0].scrollHeight||0;
    for(const [box,count] of ranked){
      if(!search && count===1 && nodes.length>1 && box!==root)continue;
      const top=box.scrollTop;
      if(top+box.clientHeight>=box.scrollHeight-2)continue;
      box.scrollTop+=Math.max(1,Math.floor(box.clientHeight*.85));
      if(box.scrollTop>top)return '滚动中';
    }
    // Reapproach the bottom once after delayed loading stalls.
    if(recheck){
      const box=ranked.find(([b])=>b.scrollTop>2)?.[0];
      if(box){
        box.scrollTop=Math.max(0,box.scrollTop-Math.floor(box.clientHeight*.6));
        return '回滚复查';
      }
    }
    return ranked.length?'底部无新增':'没有可滚动区域';
  }
  if (mode === 'search' || mode==='more') {
    const links = [], cards=[];
    const anchors = find('a[href]');
    const tiles=find('#waterFallScrollContainer [id^="waterfall_item_"],#search-content-area [id^="waterfall_item_"]');
    const known=new Set();
    function append(a,card,id) {
      const label=find('time,[data-e2e*="publish-time"],[data-e2e="video-time"]',card)[0]?.innerText;
      const stamp=[label,...(card.innerText||'').split(/\n|[·•・]/).reverse()].filter(Boolean)
        .map(x=>x.trim().replace(/^发布(?:于|时间)?[：:\s]*/, ''))
        .find(x=>/^(刚刚|今天|昨天|前天|\d+\s*(?:秒|分钟|小时|天|周|个月|月|年)前|(?:\d{4}[-/.年])?\d{1,2}[-/.月]\d{1,2}日?)(\s+\d{1,2}:\d{2})?$/.test(x))||'';
      cards.push(a);
      known.add(id);
      links.push([location.origin+'/video/'+id,find('[data-e2e="video-desc"],[data-e2e="video-title"]',card)[0]?.innerText?.trim() || a.innerText.trim() || a.title || a.querySelector('img')?.alt || '',stamp]);
    }
    for (const a of anchors) {
      const u = new URL(a.href, location.href);
      if (u.origin !== location.origin) continue;
      const id = u.pathname.match(/^\/video\/(\d+)\/?$/)?.[1] ||
        (/^\/(?:search\/|user\/|$)/.test(u.pathname) && u.searchParams.get('modal_id'));
      if (!id || !/^\d+$/.test(id)) continue;
      let card=a;
      for(let n=0;n<6 && card.parentElement && card.parentElement!==document.body;n++){
        const parent=card.parentElement;
        if(parent.querySelectorAll('a[href*="/video/"],a[href*="modal_id="]').length>1)break;
        card=parent;
        if(card.matches('li,[data-e2e*="search-card"]'))break;
      }
      append(a,card,id);
    }
    for(const tile of tiles){
      const id=tile.id.match(/^waterfall_item_(\d{1,25})$/)?.[1];
      if(!id || known.has(id))continue;
      if(find('a[href*="/note/"],a[href*="live.douyin.com"],a[href*="/video/"],a[href*="modal_id="]',tile).length)continue;
      const duration=/(?:^|\s)(?:\d{1,2}:)?\d{1,3}:[0-5]\d(?:\s|$)/;
      if(!find('video,[data-e2e="video-duration"]',tile).length && !duration.test(tile.innerText))continue;
      append(tile,tile,id);
    }
    cards.push(...find('#search-content-area ul[data-e2e="scroll-list"] > li,#waterFallScrollContainer > div'));
    const progress=mode==='more'?advance(cards,true):'初始页';
    return {progress, extent, tiles:tiles.length, links, anchors: anchors.length, cards: find('[data-e2e*="search-card"],[data-e2e="search-result"] li').length };
  }
  const title = (find('[data-e2e="video-desc"],[data-e2e="video-title"]')[0] || find('h1')[0])?.innerText.trim();
  const items = find('[data-e2e="comment-item"],[data-e2e="comment-list-item"]');
  if(!items.length){
    for(const item of find('li[class*="comment-"],[data-e2e$="-comment-item"]')){
      if(find('a[href*="/user/"]',item).length===1 && find('[data-e2e="comment-content"],.comment-text',item).length===1)items.push(item);
    }
  }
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
    if (!text.trim() || /^[.·…\s]+$/.test(text)) {
      const [who,body] = extractLines(el,name);
      name=who;
      const part=parts.length===1 ? parts[0].innerText : '';
      if (part.trim() && !/^[.·…\s]+$/.test(part)) text=part;
      else if (body.trim()) text=body;
    }
    const time = (el.innerText||'').split(/\r?\n/).map(x=>x.trim()).find(x=>/^(?:刚刚|今天|昨天|前天|\d+\s*(?:秒|分钟|小时|天|周|个月|月|年)前|(?:\d{4}[-/.年])?\d{1,2}[-/.月]\d{1,2}日?)(?:\s+\d{1,2}:\d{2})?(?:\s*[·•・].*)?$/.test(x)) || '';
    if (text.trim()) rows.push([name,text,time.split(/[·•・]/)[0].trim(),user?.pathname?.match(/^\/user\/([\w-]+)/)?.[1]||'']);
  }
  const progress=mode==='deep' && items.length?advance(items,false):'无可读项';
  return { title, rows, progress, extent, items:items.length, button:!!button,
    empty: !items.length && /暂无评论|还没有评论|快来抢首评/.test(document.body.innerText) };
}

function related(title,keyword){
  const clean=x=>String(x||'').normalize('NFKC').toLowerCase().replace(/\s+/gu,'');
  const value=clean(String(title||'').split('\n').filter(line=>!line.trim().startsWith('@')).join(' '));
  const terms=String(keyword||'').trim().split(/\s+/u);
  return terms.every(term=>clean(term) && value.includes(clean(term)));
}

function placeholder(value,nick='') {
  const lines=value.split('\n').map(x=>x.trim()).filter(Boolean);
  if(nick && lines[0]===nick.split('\n')[0])lines.shift();
  if(lines[0]==='作者')lines.shift();
  return /^[.·…\s]+$/.test(lines.join(''));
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
        (target.pathname.startsWith('/search/') && (target.searchParams.has('type') ? actual.searchParams.get('type')!=='video' : ![null,'general'].includes(actual.searchParams.get('type')))))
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
    if(search && !new URL(url).searchParams.has('type') && !r.links.length && i>=12 && r.anchors>0)return [];
    const count = search ? r.links.length : r.rows.length;
    detail = search ? '可见链接 '+r.anchors+'，卡片 '+r.cards+'，视频链接 '+count :
      '评论入口 '+Number(r.button)+'，评论项 '+r.items+'，可读 '+count;
    stable = last === count ? stable+1 : 0;
    last = count;
    if(!search && count && stable<6 && r.rows.some(row=>placeholder(row[1],row[0])))continue;
    if (count && stable>=2 && (search || count>=r.items || stable>=6)) {
      if (!search && r.items>count) state.partial = true;
      return search ? r.links : r;
    }
    if (!search && r.empty && !count && i>=5) return r;
    if (!search && r.title && !count && stable>=12 && (r.items||r.button)){
      state.partial=true;
      return {...r,empty:true,unreadable:true};
    }
  }
  throw Error(phase+'超时（'+detail+'），已停止');
}

function dayLimit(value){
  if(!Number.isInteger(value)||value<1||value>365)throw Error('天数必须为1至365的整数');
  return value;
}
function withinDays(stamp,now=new Date(),days=7){
  if(/^(刚刚|今天)/.test(stamp))return true;
  if(/^昨天/.test(stamp))return days>1;
  if(/^前天/.test(stamp))return days>2;
  const rel=stamp.match(/^(\d+)\s*(秒|分钟|小时|天|周|个月|月|年)前$/);
  if(rel)return Number(rel[1])*({'秒':1,'分钟':60,'小时':3600,'天':86400,'周':604800,'个月':2592000,'月':2592000,'年':31536000})[rel[2]]<days*86400;
  const m=stamp.match(/^(?:(\d{4})[-/.年])?(\d{1,2})[-/.月](\d{1,2})日?(?:\s+(\d{1,2}):(\d{2}))?$/);
  if(!m)return false;
  let d=new Date(Number(m[1]||now.getFullYear()),m[2]-1,+m[3],+(m[4]||0),+(m[5]||0));
  if(!m[1] && d>now)d.setFullYear(d.getFullYear()-1);
  return d.getDate()===+m[3] && d.getMonth()===m[2]-1 && d<=now && now-d<days*86400000;
}

async function recent(first,limit,skip=[],days=7,keyword=""){
  const all=new Map(), accepted=new Map();
  let batch=first,idle=0,moved=false,rechecked=false;
  const offTopic=new Set();
  let height=0;
  state.searchEnd='轮次上限';
  for(let i=0;i<=90;i++){
    const before=all.size;
    for(const [url,title,stamp] of batch){
      if(!all.has(url)||stamp)all.set(url,stamp);
      if(skip.includes(url.split("/").pop()) || !withinDays(stamp,new Date(),days))continue;
      if(keyword && !related(title,keyword)){
        if(!accepted.has(url))offTopic.add(url);
        continue;
      }
      offTopic.delete(url);
      accepted.set(url,[url,title,stamp]);
    }
    state.excluded=offTopic.size;
    state.searchRounds=i;
    state.examined=all.size;
    const fresh=[...all].filter(([url])=>!skip.includes(url.split('/').pop())).map(([,date])=>date);
    state.skipped=all.size-fresh.length;
    state.unknown=fresh.filter(v=>!v).length;
    state.outside=fresh.filter(v=>v&&!withinDays(v,new Date(),days)).length;
    if(i%5===0 && typeof port!=='undefined' && port)send();
    if(accepted.size>=limit){state.searchEnd='已满足数量';break;}
    if(i===90)break;
    idle=!moved && before===all.size?idle+1:0;
    if(idle>=8)break;
    const recheck=idle===3 && !rechecked;
    if(recheck)rechecked=true;
    if(!await guard())throw Error('标签不可用，已停止');
    const [{result:r}]=await chrome.scripting.executeScript({target:{tabId:tab},func:inspect,args:['more',recheck]});
    if(r.block)throw Error('需要登录或验证，已停止');
    moved=['滚动中','回滚复查'].includes(r.progress)||r.extent>height;
    height=r.extent;
    state.tileCount=Math.max(state.tileCount||0,r.tiles||0);
    state.searchExtent=height;
    state.searchEnd=moved?'轮次上限':r.progress;
    batch=r.links||[];
    await sleep(1200);
  }
  return [...accepted.values()].slice(0,limit);
}

async function deepen(first) {
  if(first.empty) return {...first,reason:first.unreadable?'未读到正文':'暂无评论'};
  const rows=[], maxima=new Map();
  function collect(batch) {
    const counts=new Map();
    for(const row of batch) {
      const k=JSON.stringify([row[3]||row[0],row[1]]);
      const count=(counts.get(k)||0)+1;
      counts.set(k,count);
      if(count>(maxima.get(k)||0)){rows.push(row);maxima.set(k,count);}
    }
  }
  collect(first.rows);
  let reason='轮次上限',idle=0,rechecked=false,height=0;
  for(let i=0;i<120;i++){
    if(!await guard()) throw Error('标签不可用，已停止');
    const recheck=idle===3 && !rechecked;
    if(recheck)rechecked=true;
    const [{result:r}]=await chrome.scripting.executeScript({target:{tabId:tab},func:inspect,args:['deep',recheck]});
    aborter.signal.throwIfAborted();
    if(r.block) throw Error('需要登录或验证，已停止');
    if(r.waiting) throw Error('页面跳转，已停止');
    const before=rows.length;
    collect(r.rows);
    if(r.items>r.rows.length) state.partial=true;
    idle=(['滚动中','回滚复查'].includes(r.progress)||rows.length>before||r.extent>height)?0:idle+1;
    height=r.extent;
    if(idle>=6){reason=r.progress;break;}
    if(rows.length+state.read>=MAX_ROWS){reason='条数上限';break;}
    await sleep(1100);
  }
  return {...first,rows,reason};
}

function readable([nick,raw,stamp],days,now=new Date()){
  if(!withinDays(stamp||'',now,days))return false;
  const lines=raw.split('\n').map(x=>x.trim()).filter(Boolean);
  if(lines[0]===nick.split('\n')[0])lines.shift();
  const text=lines.filter(x=>!/^(作者|作者赞过|置顶|回复|分享|举报|点赞|展开\d+条回复|收起)$/.test(x))
    .join(' ').replace(/(^|\s)@\S+/gu,' ').replace(/\[(?:赞|捂脸|微笑|比心|鼓掌|笑哭|玫瑰|呲牙|强|爱心)\]/gu,'');
  return /[\p{L}\p{N}]/u.test(text);
}

async function run(q) {
  selected = false;
  busy = true;
  aborter = new AbortController();
  state = { ...workerInfo(), id: q.id, rows: [], read: 0, status: '搜索中', done: false };
  let n = 0, truncated = false, outBytes = 0;
  const encoder = new TextEncoder();

  try {
    const prefs=await chrome.storage.local.get({videoDays:7,commentDays:7,targetCount:10});
    state.videoDays=dayLimit(q.videoDays??prefs.videoDays);
    state.commentDays=dayLimit(q.commentDays??prefs.commentDays);
    const goal=q.num??prefs.targetCount;
    if(!Number.isInteger(goal)||goal<1||goal>30)throw Error('有效视频数量无效');
    Object.assign(state,{target:goal,accepted:[],discarded:[],checked:[],validCounts:[]});
    badge('跑');
    send();
    expected = 'about:blank';
    const [anchor] = await chrome.tabs.query({active:true,currentWindow:true,windowType:'normal'});
    if (!anchor || anchor.incognito) throw Error('无可用普通窗口，已停止');
    if(q.afterSelection){
      const active=await chrome.tabs.query({active:true,windowType:'normal'});
      if(active.some(t=>[t.url,t.pendingUrl].some(u=>u?.startsWith('https://www.douyin.com/'))))
        throw Error('任务标签保护：仍有抖音标签被选中，未新建标签');
    }
    aborter.signal.throwIfAborted();
    const created = await chrome.tabs.create({windowId:anchor.windowId, active:false, url:expected});
    tab = created.id;
    if (created.active) { selected = true; aborter.abort(); }
    await guard();
    await chrome.tabs.update(tab, { muted: true });
    const base='https://www.douyin.com/search/'+encodeURIComponent(q.kw);
    const skip=[...(q.skip||[])];
    state.sources=[];
    outer: for(const suffix of ['?type=video','']){
      if(state.accepted.length>=goal)break;
      const source=suffix?'视频':'综合';
      state.status='搜索中 · '+source;
      send();
      state.tileCount=0;
      const cards=await page(base+suffix,true);
      const batch=await recent(cards,60-state.checked.length,skip,state.videoDays,q.kw);
      skip.push(...batch.map(([url])=>url.split('/').pop()));
      state.sources.push({source,tiles:state.tileCount,total:state.examined,skipped:state.skipped,unknown:state.unknown,
        outside:state.outside,offTopic:state.excluded,matched:batch.length,end:state.searchEnd});
      send();
      for (const [url, , published] of batch) {
        if(state.accepted.length>=goal || state.checked.length>=60)break outer;
        if(!withinDays(published,new Date(),state.videoDays))continue;
        state.status='有效 '+state.accepted.length+'/'+goal+' · 正在检查第 '+(state.checked.length+1)+' 个视频';
        send();
        const first=await page(url,false);
        state.checked.push([url,published]);
        if(!related(first.title,q.kw)){
          state.discarded.push([url,'详情标题不符或缺失']);
          state.rejected=(state.rejected||0)+1;
          continue;
        }
        const v=await deepen(first), title=v.title;
        n++;
        let valid=0;
        const unresolved=v.rows.filter(row=>placeholder(row[1],row[0])).length;
        if(unresolved){
          state.partial=true;
          state.placeholders=(state.placeholders||0)+unresolved;
        }
        if (!title && v.rows.length) state.missingTitle = true;
        state.videos = state.checked.length;
        state.perVideo ??= [];
        state.perVideo.push(0);
        state.coverage ??= [];
        state.coverage.push(v.reason);
        state.published ??= [];
        state.published.push(published);
        for (const [name, c, stamp, uid] of v.rows) {
          if (!await guard()) throw Error('标签不可用，已停止');
          const row = [url, title, name, c, stamp, uid];
          const bytes = encoder.encode(JSON.stringify(row)).length + 1;
          if (state.rows.length >= MAX_ROWS || outBytes + bytes > MAX_BYTES) {
            truncated = true;
            break outer;
          }
          if(readable([name,c,stamp],state.commentDays))valid++;
          state.rows.push(row);
          outBytes += bytes;
          state.read++;
          state.perVideo[n-1]++;
          if (state.read % 100 === 0) send();
        }
        state.validCounts.push(valid);
        if(valid)state.accepted.push([url,title.slice(0,240)]);
        else state.discarded.push([url,v.rows.length?'无时限内可读正文':v.reason]);
        send();
      }
    }
    await guard();
    state.videos=state.checked.length;
    state.searchEnd=state.accepted.length>=goal?'已满足数量':truncated?'回传上限':state.checked.length>=60?'检查上限':'候选不足';
    state.truncated = truncated;
    state.status = '完成 ' + state.accepted.length + '/' + goal + ' 个有效视频 · ' + state.read + ' 条已读评论' + (truncated ? ' · 达到回传上限，仅返回已收集部分' : '') + ' · 待 AI 智能体判定';
  } catch (e) {
    if(selected){
      state.selection='已检测到选中';
      try{
        const current=await chrome.tabs.get(tab);
        const win=await chrome.windows.get(current.windowId);
        state.selection=[current.active?'仍选中':'已切走',win.focused?'窗口聚焦':'窗口未聚焦',win.state].join(' / ');
      }catch{state.selection='无法复核窗口状态';}
    }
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
