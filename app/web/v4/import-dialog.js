// V4 runs without a Python recognition server. Agent JSON remains the shared
// import format; an image may also be attached to a blank measure for editing.
export function webImportDialog(_acceptCandidate,addBlankPage){
  const dialog=document.createElement('dialog');dialog.id='web-import-dialog';
  dialog.setAttribute('aria-labelledby','web-import-title');
  dialog.innerHTML=`<div class="web-dialog-heading"><h2 id="web-import-title">导入乐谱</h2><button type="button" data-close aria-label="关闭">×</button></div>
    <div class="web-dialog-body"><section><h3>从 Agent 导入</h3><p>把谱图和读谱模板交给 Agent，再打开它生成的 JSON。JSON 中的原图会一起导入。</p>
    <div class="web-import-actions"><a href="/AGENT_IMPORT_TEMPLATE.md" download="AGENT_IMPORT_TEMPLATE.md">下载读谱模板 ↓</a><button type="button" id="web-open-json" class="primary">打开 JSON</button></div></section>
    <section><h3>对照图片手动录入</h3><p>选择 PNG、JPG 或 WebP，建立带原图的空小节。已有乐谱可在“小节”页关联原图。</p>
    <label for="web-image-input">选择谱图</label><input type="file" id="web-image-input" accept="image/png,image/jpeg,image/webp"><p id="web-import-status" role="status"></p></section>
    <p class="web-import-footnote">图片处理在浏览器内完成。在线版暂不提供站内 API 识谱或 PDF 转图。</p></div>`;
  document.body.append(dialog);
  const status=dialog.querySelector('#web-import-status'),input=dialog.querySelector('#web-image-input');
  dialog.querySelector('[data-close]').addEventListener('click',()=>dialog.close());
  dialog.querySelector('#web-open-json').addEventListener('click',()=>{dialog.close();document.querySelector('#open-file').click();});
  input.addEventListener('change',async()=>{
    const file=input.files[0];if(!file)return;
    input.disabled=true;status.textContent='正在读取图片…';
    try{
      if(!['image/png','image/jpeg','image/webp'].includes(file.type))throw Error('请选择 PNG、JPG 或 WebP 图片');
      if(file.size>20_000_000)throw Error('图片超过 20 MB，请先缩小图片');
      const dataUrl=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=()=>reject(Error('图片无法读取'));r.readAsDataURL(file);});
      const image=new Image();image.src=dataUrl;await image.decode();
      await addBlankPage({name:file.name,dataUrl,width:image.naturalWidth,height:image.naturalHeight});
      dialog.close();
    }catch(error){status.textContent=error.message;}
    finally{input.disabled=false;input.value='';}
  });
  return ()=>{status.textContent='';dialog.showModal();};
}
