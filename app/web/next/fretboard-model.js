import {strumOffsets} from '../playback.js';
// Equal temperament: the 12th fret halves string length, the 24th leaves 1/4.
// Normalize the visible nut-to-24th-fret span; never use equal-width cells.
export const fretPosition=fret=>(1-Math.pow(2,-fret/12))/.75;
export function fingerPosition(fret){
  if(fret<=0)return 0;
  const low=Math.floor(fret),mix=fret-low;
  const center=n=>(fretPosition(n-1)+fretPosition(n))/2;
  return low===0?center(1)*fret:center(low)+(center(low+1)-center(low))*mix;
}
const clamp=(x,lo,hi)=>Math.max(lo,Math.min(hi,x));
// Read the audio engine's actual voice plan. Slides start before the destination
// beat; bends change pitch without changing the fretting position.
export function voicePose(voice,time,openMidi){
  const offset=time-voice.start;
  let fret=voice.midi-openMidi,bend=0,gesture='',gestureAge=Infinity,fromFret=fret,toFret=fret;
  for(const transition of voice.transitions??[]){
    const begin=transition.type==='bend'?transition.begin:
      transition.type==='slide'?transition.at-transition.gap*transition.ratio:transition.at;
    if(offset<begin)break;
    const amount=transition.at>begin?clamp((offset-begin)/(transition.at-begin),0,1):1;
    if(transition.type==='bend'){
      bend+=(transition.midi-openMidi-fret-bend)*amount;gesture='bend';gestureAge=offset-begin;
    }else{
      fromFret=fret;toFret=transition.midi-openMidi;fret+=(toFret-fret)*amount;bend*=1-amount;
      gesture=transition.type;gestureAge=offset-transition.at;
    }
    if(offset<transition.at)break;
  }
  let vibrato=0;
  for(const window of voice.vibratos??[]){
    if(offset<window.begin||offset>window.end)continue;
    const elapsed=offset-window.begin,length=window.end-window.begin;
    const fadeIn=Math.min(1,elapsed/.2),fadeOut=Math.max(0,Math.min(1,(length-elapsed)/.07));
    vibrato=window.depth/100*(.5-.5*Math.cos(Math.PI*fadeIn))*fadeOut*Math.sin(2*Math.PI*window.rate*elapsed);
    if(gesture!=='bend')gesture='vibrato';
  }
  return {fret,bend,vibrato,gesture,gestureAge,fromFret,toFret};
}
const guidesByPlan=new WeakMap();
function guideIndex(plan,score){
  if(guidesByPlan.has(plan))return guidesByPlan.get(plan);
  const voices=new Map(plan.map(voice=>[voice.noteId,voice]));
  const notes=new Map(score.measures.flatMap(m=>m.events).flatMap(e=>e.notes).map(n=>[n.id,n]));
  const resolved=new Map(),visiting=new Set();
  const resolve=id=>{
    if(voices.has(id))return voices.get(id);
    if(resolved.has(id)||visiting.has(id))return resolved.get(id);
    visiting.add(id);
    const note=notes.get(id),grace=note?.graceBefore;
    const previous=grace&&grace.articulation!=='pick'?grace.id:note?.tieFromNoteId??note?.technique?.fromNoteId;
    const voice=previous?resolve(previous):null;
    visiting.delete(id);resolved.set(id,voice);return voice;
  };
  const result={notes,resolve};guidesByPlan.set(plan,result);return result;
}

// A brief contact cue settles once, then stays still. It uses musical time so
// pause/resume cannot replay the hit or continue a wall-clock pulse.
export function contactFeedback(age,cue='pick',duration=1){
  const window=Math.min(.13,Math.max(.045,duration*.55));
  if(!Number.isFinite(age)||age<0||age>=window||cue==='hold')return {scale:1,hit:0};
  const t=age/window,hit=(1-t)**2,strength={slide:.06,hammer:.12,pull:.12,grace:.08}[cue]??.16;
  return {scale:1+strength*hit*Math.cos(t*2*Math.PI),hit};
}

export function fretboardFrame(score,detail,selection){
  if(!score)return [];
  const tuning=score.tuningMidi??[64,59,55,50,45,40],capo=score.capo??0;
  const view=detail?.view,playing=['playing','paused'].includes(view?.state);
  if(playing&&Array.isArray(detail.plan)){
    const time=Number.isFinite(detail.animationTime)?detail.animationTime:view.time;
    const event=view.event??(view.tail?detail.timeline?.events.findLast(e=>e.midi.length):null);
    if(!event)return [];
    const index=guideIndex(detail.plan,score),offsets=strumOffsets(event,detail.timeline?.bpm??score.tempo??80);
    const wanted=view.graceNoteId?(event.graces??[]).filter(g=>g?.id===view.graceNoteId).map(g=>({id:g.id,at:event.start-g.lead,cue:'grace',duration:g.lead})):
      (event.noteIds??[]).map((id,i)=>{
        const note=index.notes.get(id),grace=note?.graceBefore;
        return {id,at:event.start+(offsets.get(event.strings[i])??0),duration:event.duration,
          cue:view.tail||note?.tieFromNoteId?'hold':grace&&grace.articulation!=='pick'?grace.articulation:note?.technique?.type??'pick'};
      });
    // Display instructions for this position. Other strings may keep sounding
    // in the audio engine without remaining as competing bright targets here.
    return wanted.flatMap(target=>{
      const voice=index.resolve(target.id);
      if(!voice||time<target.at||time<voice.start||(view.tail&&time>=voice.end)||
        !(voice.volume>0||voice.transitions?.some(t=>t.volume>0)))return [];
      const pose=voicePose(voice,time,tuning[voice.string-1]+capo);
      return [{key:voice.noteId+':'+voice.start,string:voice.string,...pose,opacity:1,open:Math.abs(pose.fret)<.001,
        cue:target.cue,attackAge:time-target.at,duration:target.duration,onsetKey:target.id+':'+target.at+':'+(view.cycle??0)}];
    });
  }
  const event=score.measures.flatMap(m=>m.events).find(e=>e.id===selection?.eventId);
  return (event?.notes??[]).filter(n=>Number.isInteger(n.fret)).map(note=>({
    key:note.id,string:note.string,fret:note.fret,open:note.fret===0,bend:0,vibrato:0,
    gesture:'',gestureAge:Infinity,fromFret:note.fret,toFret:note.fret,opacity:1,
    cue:'hold',attackAge:Infinity,duration:1,onsetKey:'selected:'+note.id
  }));
}

const routesByTimeline=new WeakMap();
function routeSchedule(score,data){
  if(routesByTimeline.has(data))return routesByTimeline.get(data);
  const notes=new Map(score.measures.flatMap(m=>m.events).flatMap(e=>e.notes).map(n=>[n.id,n]));
  const schedule=[];
  for(const event of data.events){
    const offsets=strumOffsets(event,data.bpm);
    const targets=(event.noteIds??[]).flatMap((id,i)=>{
      const note=notes.get(id);if(!Number.isInteger(note?.fret))return [];
      const grace=note.graceBefore;
      const kind=note.tieFromNoteId?'hold':grace&&grace.articulation!=='pick'?grace.articulation:note.technique?.type??'move';
      const fromId=note.tieFromNoteId??(grace&&grace.articulation!=='pick'?grace.id:note.technique?.fromNoteId);
      return [{id,string:note.string,fret:note.fret,at:event.start+(offsets.get(event.strings[i])??0),kind,fromId}];
    });
    schedule.push({id:event.id,time:event.start,notes:targets});
    for(const grace of event.graces??[])if(grace)schedule.push({id:'grace:'+grace.id,time:event.start-grace.lead,
      notes:[{id:grace.id,string:grace.string,fret:grace.fret,at:event.start-grace.lead,kind:'move'}]});
  }
  schedule.sort((a,b)=>a.time-b.time);routesByTimeline.set(data,schedule);return schedule;
}
// Trace only positions that have actually been reached. A partial slide ends
// exactly at the sounding fret; the unplayed destination is never disclosed.
export function fretboardTrail(score,detail,frame=[]){
  const view=detail?.view,data=detail?.timeline;
  if(!score||!data||!['playing','paused'].includes(view?.state))return [];
  const time=Number.isFinite(detail.animationTime)?detail.animationTime:view.time;
  const schedule=routeSchedule(score,data);
  const span=clamp(60/data.bpm*2.25,.65,1.8);
  const groups=view.cycle>1?[...schedule.map(g=>({...g,time:g.time-data.total,
    notes:g.notes.map(n=>({...n,at:n.at-data.total}))})),...schedule]:schedule;
  const edges=[];let previous=null;
  for(const group of groups){
    if(group.time>time+.001)break;
    if(group.notes.length!==1){previous=null;continue;}
    const target=group.notes[0];
    if(target.at>time+.001){previous=null;continue;}
    const age=time-target.at;
    if(previous&&age<=span&&(previous.string!==target.string||previous.fret!==target.fret)){
      const linked=target.fromId===previous.id&&target.string===previous.string;
      edges.push({from:previous,to:target,kind:linked?target.kind:'move',at:target.at,
        opacity:.92*Math.pow(Math.max(0,1-age/span),.6),inProgress:false});
    }
    previous=target;
  }
  for(const note of frame)if(note.gesture==='slide'&&note.gestureAge<0&&Math.abs(note.fret-note.fromFret)>.01){
    edges.push({from:{id:note.key+':from',string:note.string,fret:note.fromFret},
      to:{id:note.key+':now',string:note.string,fret:note.fret},kind:'slide',at:time,opacity:.98,inProgress:true});
  }
  return edges.slice(-3);
}

// A short, unlabelled afterimage is separate from the held contact. Read past
// poses from the audio clock, so pausing freezes it and seeking is deterministic.
// A picked hop lands on its beat; only its faint echo travels after that beat.
export function fretboardEchoes(score,detail,frame=[]){
  if(!score||!['playing','paused'].includes(detail?.view?.state)||!Array.isArray(detail.plan))return [];
  const time=Number.isFinite(detail.animationTime)?detail.animationTime:detail.view.time;
  if(!Number.isFinite(time))return [];
  const tuning=score.tuningMidi??[64,59,55,50,45,40],capo=score.capo??0,echoes=[];
  const since=detail.echoSince??-Infinity;
  for(const note of frame){
    const voice=detail.plan.find(v=>v.noteId+':'+v.start===note.key);
    if(!voice)continue;
    for(const [i,lag]of [.022,.045,.072,.105].entries()){
      const past=time-lag;
      if(past<voice.start||past<since)continue;
      const pose=voicePose(voice,past,tuning[voice.string-1]+capo);
      // Tiny vibrato is readable on the main dot. Duplicating it just flickers.
      const movedFret=Math.abs(pose.fret-note.fret)>=.025;
      if(movedFret&&note.gesture!=='slide'&&note.cue!=='slide')continue;
      if(!movedFret&&Math.abs(pose.bend-note.bend)<.08)continue;
      echoes.push({key:note.key,string:note.string,fret:pose.fret,bend:pose.bend,vibrato:0,
        kind:movedFret?'slide':'bend',
        at:past,opacity:.32*(1-i*.21),scale:.82-i*.12});
    }
  }
  if(frame.length!==1||frame[0].cue==='hold'||detail.view.tail)return echoes;
  const note=frame[0],window=Math.min(.11,Math.max(.035,note.duration*.32));
  const edge=fretboardTrail(score,detail,frame).findLast(e=>e.kind!=='slide'&&note.onsetKey.startsWith(e.to.id+':'));
  if(!edge||edge.from.at<since)return echoes;
  const age=time-edge.at;
  if(age<0||age>=window)return echoes;
  for(const [i,delay]of [0,.2,.4].entries()){
    const t=clamp(age/window-delay,0,1),p=1-(1-t)**3;
    const from=edge.from,to=edge.to;
    echoes.push({key:note.onsetKey,string:from.string+(to.string-from.string)*(p*p*(3-2*p)),
      fret:from.fret+(to.fret-from.fret)*p,bend:0,vibrato:0,
      // Picked changes lift slightly off the string; a true slide stays on it.
      lift:from.string===to.string?-.32*Math.sin(Math.PI*p):0,kind:edge.kind,
      at:time,opacity:.34*(1-age/window)*(1-i*.22),scale:.8-i*.15});
  }
  return echoes;
}
