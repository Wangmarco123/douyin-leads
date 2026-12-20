/* Synthetic fixtures, no network or browser session. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require.resolve('../extension/worker.js'),'utf8');
const location = new URL('https://www.douyin.com/search/test?type=video');
const node = fields => ({getClientRects:()=>[1], closest:()=>null, querySelector:()=>null, ...fields});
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
