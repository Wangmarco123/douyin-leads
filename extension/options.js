const form=document.querySelector('form');
const statusLine=form.querySelector('output');
const inputs=[...form.querySelectorAll('input')];
function fill(values){
  for(const el of inputs)el.value=values[el.id]??7;
}
for(const el of inputs){
  for(const n of [1,7,30,90,180,365]){
    const btn=document.createElement('button');
    btn.type='button';
    btn.textContent=n===365?'1 年':n+' 天';
    btn.onclick=()=>{el.value=n;statusLine.value='修改后请保存';};
    el.nextElementSibling.append(btn);
  }
}
form.oninput=()=>statusLine.value='修改后请保存';
form.querySelector('#reset').onclick=()=>{fill({});statusLine.value='恢复后请保存';};
form.onsubmit=async event=>{
  event.preventDefault();
  if(!form.reportValidity())return;
  try{
    await chrome.storage.local.set(Object.fromEntries(inputs.map(el=>[el.id,el.valueAsNumber])));
    statusLine.value='已保存，下次任务生效';
  }catch{statusLine.value='保存失败，请重试';}
};
chrome.storage.local.get(['videoDays','commentDays']).then(values=>{
  fill(values);
  form.querySelector('[type=submit]').disabled=false;
}).catch(()=>statusLine.value='读取失败，请重新打开选项');
