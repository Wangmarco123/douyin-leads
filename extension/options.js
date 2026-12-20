const form=document.querySelector('form');
const statusLine=form.querySelector('output');
const inputs=[...form.querySelectorAll('input')];
function fill(values){
  for(const el of inputs)el.value=values[el.id]??(el.id==='targetCount'?10:7);
}
for(const el of inputs){
  const target=el.id==="targetCount";
  for(const n of target?[1,5,10,20,30]:[1,7,30,90,180,365]){
    const btn=document.createElement('button');
    btn.type='button';
    btn.textContent=target?n+' 个':n===365?'1 年':n+' 天';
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
chrome.storage.local.get(['videoDays','commentDays','targetCount']).then(values=>{
  fill(values);
  form.querySelector('[type=submit]').disabled=false;
}).catch(()=>statusLine.value='读取失败，请重新打开选项');
