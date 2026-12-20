/* Synthetic fixtures, no network or browser session. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require.resolve('../extension/worker.js'),'utf8');
const location = new URL('https://www.douyin.com/search/test?type=video');
const node = fields => ({getClientRects:()=>[1], closest:()=>null, querySelectorAll:()=>[],querySelector:()=>null, ...fields});
const anchors = ['/video/12?x=1','/search/test?modal_id=34','/user/a?modal_id=56',
  'https://example.org/video/98','/search/test?modal_id=invalid'].map(path=>{
    const url = new URL(path,location);
    return node({href:url.href,origin:url.origin,innerText:'标题'});
  });
const items = [1,2].map(()=>node({querySelectorAll:s=>s.includes('.distinguish')?[node({innerText:' 原评论 '})]:[]}));
const document = {body:{innerText:''},querySelectorAll:s=>s==='a[href]'?anchors:s.startsWith('[data-e2e="comment-item"]')?items:[]};
const inspect = vm.runInNewContext(source.slice(source.indexOf('function inspect('),source.indexOf('async function guard('))+';inspect',
  {URL,location,document,getComputedStyle:()=>({visibility:'visible'})});
const links = inspect('search').links;
assert.equal(links.length,3);
assert.equal(links[1][0],location.origin+'/video/34');
const result = inspect('read');
assert.equal(result.rows.length,2);
assert.equal(result.rows[0][1],' 原评论 ');
document.body.innerText='安全验证';
assert.equal(inspect('search').block,true);
console.log('PASS DOM');
const listeners = {};
const sandbox = {chrome:{
  tabs:{onActivated:{addListener:f=>listeners.select=f}},
  action:{onClicked:{addListener:()=>{}}},
  alarms:{onAlarm:{addListener:()=>{}}},
  storage:{local:{get:async()=>({enabled:false})}}
},AbortController};
vm.createContext(sandbox);
vm.runInContext(source,sandbox);
vm.runInContext('busy=true; tab=12; aborter=new AbortController()',sandbox);
listeners.select({tabId:13});
assert.equal(vm.runInContext('aborter.signal.aborted',sandbox),false);
listeners.select({tabId:12});
listeners.select({tabId:13});
assert.equal(vm.runInContext('selected && aborter.signal.aborted',sandbox),true);
assert.doesNotMatch(source,/\.click\(|tabs\.remove\(|active:\s*true,\s*url/);
console.log('PASS selection guard');
document.body.innerText='';
const author = node({innerText:'甲'});
items.splice(0,items.length,...['甲\n多行\n原文\n3天前 · 上海\n回复','甲\n作者\n普通评论\n2025-10-23\n分享','甲\n正文\n10\n回复'].map(innerText=>node({
  innerText,querySelectorAll:s=>s.startsWith('a[href')?[node({innerText:''}),author]:[]
})));
assert.deepEqual(Array.from(inspect('read').rows,r=>Array.from(r).slice(0,2)),[['甲','多行\n原文'],['甲','普通评论'],['甲','正文']]);
console.log('PASS rendered text');
const limit=vm.runInContext('dayLimit',sandbox);
for(const x of [0,-1,366,1.5,'7'])assert.throws(()=>limit(x));
const week=vm.runInContext('withinDays',sandbox);
const now=new Date(2026,11,21,12);
for(const value of ['昨天','6天前','1小时前','2026-12-15','12月21日'])assert(week(value,now));
for(const value of ['7天前','8天前','','上周','12-14','12-22','2026-02-30'])assert(!week(value,now));
console.log('PASS recent videos');
vm.runInContext("state={}",sandbox);
vm.runInContext("recent([['old','t','7天前'],['unknown','t',''],['a','t','昨天'],['b','t','2天前']],1)",sandbox).then(x=>{assert.equal(x.length,1);assert.equal(x[0][0],'a')});
vm.runInContext("recent([['https://example.org/10','t','昨天'],['https://example.org/11','t','昨天']],1,['10'])",sandbox).then(x=>assert.equal(x[0][0],'https://example.org/11'));
const box={scrollTop:0,scrollHeight:1600,clientHeight:400};
document.scrollingElement=box;
document.hasFocus=()=>false;
assert.equal(inspect('deep').progress,'滚动中');
assert(box.scrollTop>0);
console.log('PASS document scroll');

assert(!week('昨天',now,1));
assert(week('8天前',now,9));
assert(week('11个月前',now,365));
assert(!week('1年前',now,365));
assert(!week('30天前',now,30));

items.splice(0,items.length,...['正文','...'].map(body=>node({
  innerText:'甲\n'+body+'\n昨天 · 示例\n回复',
  querySelectorAll:s=>s.startsWith('a[href')?[author]:s.includes('comment-content')?[node({innerText:'...'})]:[]
})));
assert.deepEqual(Array.from(inspect('read').rows,r=>r[1]),['正文','...']);
assert(vm.runInContext("placeholder('…')&&!placeholder('...有需求')",sandbox));
console.log('PASS placeholders');

const matches=vm.runInContext('related',sandbox);
assert(matches('工业数字 孪生平台','数字孪生'));
assert(!matches('实时通话 GPT','数字孪生 GPT'));
assert(!matches('@数字孪生\n摄影','数字孪生'));
assert(!matches('','数字孪生'));
assert(matches('Three.JS 建模','three.js'));
assert(vm.runInContext("placeholder('甲\\n作者\\n...','甲\\n作者')",sandbox));
box.scrollTop=1200;
const retry=inspect('deep',true);
assert.equal(retry.progress,'回滚复查');
assert.equal(retry.extent,1600);
assert(box.scrollTop<1200);
console.log('PASS topic and scroll recheck');

(async()=>{
  const check=vm.runInContext('recent',sandbox);
  const group=[['/1','测试','昨天'],['/2','测试','8天前'],['/3','测试',''],['/4','偏题','昨天'],['/5','测试','3天前']];
  const selected=await check(group,1,['1'],7,'测试');
  assert.equal(selected[0][0],'/5');
  const report=vm.runInContext('state',sandbox);
  assert.deepEqual([report.skipped,report.unknown,report.outside,report.excluded],[1,1,1,1]);
  console.log('PASS search reasons');
})();

const oldQuery=document.querySelectorAll;
const tile=(id,innerText)=>node({id:'waterfall_item_'+id,innerText});
document.querySelectorAll=s=>s.startsWith('#waterFallScrollContainer')?
  [tile('91','00:32\n测试\n昨天'),tile('abc','00:20\n测试\n昨天'),tile('92','图文\n昨天'),tile('12','00:12\n重复\n今天')]:oldQuery(s);
const waterfall=inspect('search');
assert.equal(waterfall.tiles,4);
assert.equal(waterfall.links.length,4);
assert.equal(waterfall.links[3][0],location.origin+'/video/91');
assert.equal(waterfall.links[3][2],'昨天');
const alt=node({innerText:'甲\n原文\n昨天',querySelectorAll:s=>s.startsWith('a[href')?[author]:s.includes('comment-content')?[node({innerText:'原文'})]:[]});
document.querySelectorAll=s=>s.startsWith('li[class')?[alt]:[];
assert.equal(inspect('read').rows[0][1],'原文');
console.log('PASS waterfall and alternate comments');

const validText=vm.runInContext('readable',sandbox);
for(const text of ['...', '甲\n作者\n...', '…', '👍', '@乙', '回复','[捂脸]','   ']){
  assert(!validText(['甲',text,'昨天'],7,now));
}
for(const time of ['7天前','', '上周'])assert(!validText(['甲','能做吗',time],7,now));
assert(validText(['甲','...\n能做吗','6天前'],7,now));
assert(validText(['乙','@甲 预算多少','今天'],7,now));
console.log('PASS effective video criteria');
