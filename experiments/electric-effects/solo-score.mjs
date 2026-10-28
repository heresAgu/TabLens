// Original diagnostic music, not a transcription of the reference recording.
export function soloSections(){
  let serial=0;
  const e=(pairs,duration='1/8',extra={})=>({id:`solo-e-${++serial}`,kind:pairs.length?'notes':'rest',duration,
    notes:pairs.map(([string,fret])=>({id:`solo-n-${++serial}`,string,fret})),...extra});
  const section=(id,title,bars,vibrato=[])=>({id,title,vibrato,score:{schema:'tablens.score',version:1,
    id:`solo-${id}`,title,tempo:96,timeSignature:[4,4],tuningMidi:[64,59,55,50,45,40],capo:0,sources:[],
    sustain:'timed',endingSustain:'natural',measures:bars.map((events,i)=>({id:`solo-${id}-${i}`,number:i+1,events}))}});
  const from=e([[3,9]]),hammer=e([[3,11]]),pull=e([[3,9]],'1/4');
  hammer.notes[0].technique={type:'hammer',fromNoteId:from.notes[0].id};
  pull.notes[0].technique={type:'pull',fromNoteId:hammer.notes[0].id};
  const slideFrom=e([[2,8]],'1/4'),slideTo=e([[2,10]],'1/4'),long=e([[1,10]],'1/2');
  slideTo.notes[0].technique={type:'slide',fromNoteId:slideFrom.notes[0].id,ratio:.2};
  const bend=e([[2,10]],'1/2');bend.notes[0].bend={semitones:2,reachRatio:.35,release:false};
  const ending=e([[2,12]],'1/2');
  const phrase=section('phrase','完整短句 · 先听这一段',[
    [from,hammer,pull,e([[2,8]]),e([[1,7]]),e([],'1/4')],
    [slideFrom,slideTo,long],
    [bend,e([[2,8]],'1/4'),e([[3,9]],'1/4')],
    [e([[1,7]]),e([[1,10]]),e([[1,12]],'1/4'),ending]
  ],[
    {noteId:long.notes[0].id,delay:.24,depth:24,rate:5.1},
    {noteId:bend.notes[0].id,delay:.60,depth:28,rate:5.3},
    {noteId:ending.notes[0].id,delay:.28,depth:28,rate:5.0}
  ]);
  const held=e([[2,10]],'1/1');
  const sustain=section('held','单颗长音 · 比较揉弦与衰减',[[held]],
    [{noteId:held.notes[0].id,delay:.28,depth:28,rate:5.0}]);
  const rests=section('rests','短音与休止 · 检查是否拖尾',[
    [e([[3,9]],'1/8',{sustain:'timed'}),e([],'1/8'),e([[2,8]],'1/4',{sustain:'timed'}),
      e([],'1/4'),e([[1,7]],'1/4',{sustain:'timed'})],
    [e([[2,10]],'1/4',{sustain:'timed'}),e([],'3/4')]
  ]);
  return [phrase,sustain,rests];
}

export const SOLO_VERSIONS=[
  {id:'A',title:'现有轻过载',description:'现有轻过载 55／明亮度 50，作为对照。',lead:false,vibrato:false,space:false},
  {id:'B',title:'独奏中频与动态',description:'A 的基础上，加入温和压缩与中频塑形；失真和箱体保持一致。',lead:true,vibrato:false,space:false},
  {id:'C',title:'再加手动揉弦',description:'在 B 上，仅给指定长音、推弦后的持音加入逐渐展开的揉弦。',lead:true,vibrato:true,space:false},
  {id:'D',title:'再加少量空间',description:'在 C 上，加入低音量回声和短混响，保留完整的直接声音。',lead:true,vibrato:true,space:true}
];
