import {bendPoints,bendStates} from './bend.js';
export function previousTieNote(score,eventId,string){
  let previous=null;
  for(const m of score.measures)for(const e of m.events){
    if(e.id===eventId)return previous?.notes.find(n=>n.string===string)??null;
    previous=e;
  }
  return null;
}
export function tieError(score,event,note,states=null){
  if(note.tieFromNoteId===undefined)return null;
  if(typeof note.tieFromNoteId!=='string'||!note.tieFromNoteId)return '延音连接编号无效';
  const previous=previousTieNote(score,event.id,note.string);
  if(!previous||previous.id!==note.tieFromNoteId)return '延音线须连接紧邻前一个位置的同弦音，可跨小节';
  if(note.fret===null||previous.fret===null||note.fret!==previous.fret)return '延音线两端必须同弦同品；不同品位请用滑弦或击勾弦';
  if(note.technique||note.graceBefore)return '延音续接不能同时添加击勾滑或倚音';
  if(event.strum)return '延音续接不重新拨弦，不能同时设置扫弦';
  const incoming=(states??bendStates(score)).get(note.tieFromNoteId)?.end??0;
  if(note.bend&&Math.abs(bendPoints(note.bend)[0].semitones-incoming)>1e-8)
    return '续接推弦曲线的起点须与前音结束音高一致';
  return null;
}
export function validateTies(score){
  const states=bendStates(score);
  for(const m of score.measures)for(const e of m.events)for(const n of e.notes){
    const error=tieError(score,e,n,states);if(error)throw new Error(error);
  }
}
export function pruneTies(score){
  let removed=0;
  for(const m of score.measures)for(const e of m.events)for(const n of e.notes)
    if(n.tieFromNoteId!==undefined&&tieError(score,e,n)){delete n.tieFromNoteId;removed++;}
  return removed;
}
export function setNoteTie(score,eventId,noteId,enabled=true){
  const event=score.measures.flatMap(m=>m.events).find(e=>e.id===eventId),note=event?.notes.find(n=>n.id===noteId);
  if(!note)throw new Error('先选中要续接的音符');
  if(!enabled){delete note.tieFromNoteId;return;}
  const previous=previousTieNote(score,eventId,note.string);
  if(!previous)throw new Error('前一位置没有可续接的同弦音');
  const old=note.tieFromNoteId;note.tieFromNoteId=previous.id;
  const error=tieError(score,event,note);
  if(error){if(old===undefined)delete note.tieFromNoteId;else note.tieFromNoteId=old;throw new Error(error);}
}
