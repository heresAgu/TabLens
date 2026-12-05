import '../studio/entry.js';

const $=selector=>document.querySelector(selector);
$('#layout-mode').setAttribute('aria-label','在线工作模式');
$('#save-file').dataset.tip='保存到当前浏览器 · Ctrl+S';
$('#export-file').dataset.tip='下载含原图的 JSON 备份';
$('#import-image').textContent='Agent / 谱图';
$('#retry-measure').hidden=true;
$('#sample-section').hidden=true;
for(const button of document.querySelectorAll('button[aria-label*="导入"][aria-label*="PDF"]')){
  button.setAttribute('aria-label','导入 Agent JSON 或谱图');button.dataset.tip='导入 Agent JSON 或谱图';
}
for(const link of document.querySelectorAll('a[href="/api/agent-template"]'))link.href='/AGENT_IMPORT_TEMPLATE.md';
const footer=$('.next-library-footer');if(footer)footer.dataset.tip='刷新当前浏览器的乐谱库';
const policy=document.createElement('button');policy.type='button';policy.className='small web-storage-info';
policy.textContent='浏览器本地保存';policy.dataset.tip='乐谱与个人音色保存在此浏览器；清理站点数据会删除它们，请用“导出”备份';
policy.addEventListener('click',async()=>{
  const dialog=document.createElement('dialog');dialog.className='web-storage-dialog';
  dialog.innerHTML='<form method="dialog"><h2>数据保存在当前浏览器</h2><p>乐谱、原图、暂存与个人音色保存在此网站的浏览器存储中，不会上传到服务器。</p><p>不同浏览器或设备不自动同步。清理站点数据或使用无痕窗口可能丢失本地内容，请定期导出 JSON 备份。</p><p data-persistence></p><button class="primary">知道了</button></form>';
  const text=dialog.querySelector('[data-persistence]');
  document.body.append(dialog);dialog.addEventListener('close',()=>dialog.remove(),{once:true});dialog.showModal();
  try{
    const granted=await navigator.storage?.persist?.();
    text.textContent=granted?'已申请持久存储，仍建议保留导出备份。':'浏览器可能在存储空间不足时清理本站数据，请保留导出备份。';
  }catch{text.textContent='请保留导出备份。';}
});
footer?.prepend(policy);
