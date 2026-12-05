// Manual browsing takes priority over playback. Only explicit follow resumes it.
export function setupScoreFollow(container){
  const button=document.createElement('button');button.id='next-score-follow';button.type='button';button.className='small';
  button.dataset.tip='手动滚动会暂停自动跟随；点击恢复到当前演奏位置';
  container.closest('.score-panel').querySelector('.history-actions').prepend(button);
  let scoreId=null,pointerDown=false,lastDetail=null;
  function setSuspended(value){
    container.dataset.followSuspended=String(value);
    button.textContent=value?'恢复跟随':'跟随';button.setAttribute('aria-pressed',String(!value));
  }
  const suspend=()=>setSuspended(true);
  container.addEventListener('wheel',e=>{if(!e.ctrlKey&&!e.metaKey)suspend();},{passive:true});
  container.addEventListener('touchmove',suspend,{passive:true});
  container.addEventListener('keydown',e=>{if(['PageUp','PageDown','Home','End'].includes(e.key)&&!e.target.closest('input,textarea,select'))suspend();});
  container.addEventListener('pointerdown',e=>{
    pointerDown=true;const box=container.getBoundingClientRect();
    if(e.clientX>=box.left+container.clientWidth||e.clientY>=box.top+container.clientHeight)suspend();
  });
  window.addEventListener('pointerup',()=>{pointerDown=false;});
  window.addEventListener('pointercancel',()=>{pointerDown=false;});
  container.addEventListener('scroll',()=>{if(pointerDown)suspend();},{capture:true,passive:true});
  button.addEventListener('click',async()=>{
    setSuspended(false);
    if(lastDetail?.view.event){
      const {updatePlayhead}=await import('../tab.js');
      const view=lastDetail.view;
      updatePlayhead(container,view.event.id,view.progress,true,view.graceNoteId,view.soundingStrings);
    }
  });
  document.addEventListener('tablens:score-view',e=>{
    if(scoreId!==e.detail.score.id){scoreId=e.detail.score.id;setSuspended(false);}
  });
  document.addEventListener('tablens:playback-view',e=>{lastDetail=e.detail;});
  setSuspended(false);
}
