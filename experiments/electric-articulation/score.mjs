// Original diagnostic phrases. These are not a transcription of a released song.
export function makeSections() {
  let serial=0;
  const event=(pairs,duration='1/8',extra={})=>({id:`gate-event-${++serial}`,
    kind:pairs.length?'notes':'rest',duration,
    notes:pairs.map(([string,fret])=>({id:`gate-note-${++serial}`,string,fret})),...extra});
  const section=(id,title,description,bars)=>({id,title,description,score:{schema:'tablens.score',version:1,
    id:'gate-'+id,title,tempo:96,timeSignature:[4,4],tuningMidi:[64,59,55,50,45,40],
    capo:0,sources:[],measures:bars.map((events,i)=>({id:`gate-${id}-bar-${i}`,number:i+1,events}))}});
  const crossing=section('crossing','换弦短句','听旋律换弦时，旧音是否仍叠在下面。',[
    [[3,9],[2,8],[1,7],[2,10],[3,11],[2,8],[1,7],[2,10]].map(pair=>event([pair])),
    [event([[3,9]],'1/2'),event([],'1/2')]
  ]);
  const same=section('same-string','同弦接替','前八个音应顺次接替；比较后面的休止是否安静。',[
    [5,7,8,10,8,7,5,3].map(fret=>event([[2,fret]])),
    [event([[2,5]],'1/4'),event([],'1/4'),event([[2,8]],'1/2')]
  ]);
  const held=event([[2,10]],'1/1');
  held.notes[0].bend={semitones:2,reachRatio:.3,release:false};
  const rests=section('rests-long','休止与长音','短音后留白；中间的推弦长音应完整保持四拍，不是把所有音都缩短。',[
    [event([[2,8]],'1/4'),event([],'1/4'),event([[1,7]]),event([]),event([[3,9]],'1/4')],
    [held],
    [event([],'1/4'),event([[1,12]],'1/2'),event([],'1/4')]
  ]);
  const a=event([[3,9]]),b=event([[3,11]]),c=event([[3,9]],'1/4');
  b.notes[0].technique={type:'hammer',fromNoteId:a.notes[0].id};
  c.notes[0].technique={type:'pull',fromNoteId:b.notes[0].id};
  const from=event([[2,8]],'1/4'),to=event([[2,10]],'1/4');
  to.notes[0].technique={type:'slide',fromNoteId:from.notes[0].id,ratio:.2};
  const techniques=section('techniques','技巧与双音','击勾弦、滑弦保持衔接；同一位置的双音仍一起发声。',[
    [a,b,c,event([[2,8],[1,7]],'1/4'),event([],'1/4')],
    [from,to,event([[1,12]],'1/2')]
  ]);
  return [crossing,same,rests,techniques];
}

export const VARIANTS=Object.freeze({natural:{letter:'A',title:'自然延音'},timed:{letter:'B',title:'按时值止音'}});

// An explicit final-position exception, not a change to intermediate rests.
export const ENDING_VARIANTS=Object.freeze({
  natural:{letter:'A',title:'自然延音',sustain:'natural'},
  timed:{letter:'B',title:'按时值止音',sustain:'timed'},
  release:{letter:'C',title:'中间止音，末音延续',sustain:'timed',releaseLast:true}
});
