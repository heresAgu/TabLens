// Pitch offsets are semitones; point times are fractions of this notated segment.
// Legacy three-field bends keep their exact timing when played or edited.
export const BEND_TYPES={bend:'上推',bendRelease:'推弦回落',prebend:'预推后拨弦',prebendRelease:'预推回落',step:'阶梯上推',repeat:'反复推回',hold:'保持推弦'};
export function bendPoints(bend,start=0){
  if(!bend)return [{at:0,semitones:start},{at:1,semitones:start}];
  if(bend.points)return bend.points.map(p=>({...p}));
  return [{at:0,semitones:0},{at:bend.reachRatio,semitones:bend.semitones},
    ...(bend.release?[{at:.65,semitones:bend.semitones},{at:.9,semitones:0}]:[]),
    {at:1,semitones:bend.release?0:bend.semitones}];
}
export function bendError(bend){
  if(!bend||typeof bend!=='object'||Array.isArray(bend))return '推弦设置必须是对象';
  if(bend.points!==undefined){
    if(Object.keys(bend).some(k=>k!=='points'))return '曲线推弦只填写 points';
    const p=bend.points;
    if(!Array.isArray(p)||p.length<2||p.length>40)return '推弦曲线需要2–40个控制点';
    if(p.some((v,i)=>!v||typeof v!=='object'||Object.keys(v).some(k=>!['at','semitones'].includes(k))||
      !Number.isFinite(v.at)||v.at<0||v.at>1||!Number.isFinite(v.semitones)||v.semitones<0||v.semitones>6||
      i>0&&v.at<=p[i-1].at))return '推弦点时间须递增，音高为0–6个半音';
    if(p[0].at!==0||p.at(-1).at!==1)return '推弦曲线必须从0开始，在1结束';
    return null;
  }
  if(!Number.isFinite(bend.semitones)||bend.semitones<=0||bend.semitones>6)return '推弦幅度须大于0且不超过6个半音';
  if(!Number.isFinite(bend.reachRatio)||bend.reachRatio<.1||bend.reachRatio>.6)return '推弦到达时间须为音符时值的10%–60%';
  if(typeof bend.release!=='boolean')return '推弦回落设置无效';
  return null;
}
export function bendPreset(type,amount=2,reach=.35,start=0){
  if(!Object.hasOwn(BEND_TYPES,type))throw new Error('推弦预设无效');
  const a=Math.max(start,amount),p=(at,semitones)=>({at,semitones});
  let points;
  if(type==='bend')points=[p(0,start),p(reach,a),p(1,a)];
  if(type==='bendRelease')points=[p(0,start),p(reach,a),p(.65,a),p(.9,0),p(1,0)];
  if(type==='prebend')points=[p(0,amount),p(1,amount)];
  if(type==='prebendRelease')points=[p(0,amount),p(.25,amount),p(.8,0),p(1,0)];
  if(type==='step')points=[p(0,start),p(.25,start+(a-start)/2),p(.5,start+(a-start)/2),p(.75,a),p(1,a)];
  if(type==='repeat')points=[p(0,start),p(.2,a),p(.4,start),p(.6,a),p(.8,start),p(1,start)];
  if(type==='hold')points=[p(0,start||amount),p(1,start||amount)];
  const value={points},error=bendError(value);if(error)throw new Error(error);return value;
}
export const bendAmount=bend=>bend?Math.max(...bendPoints(bend).map(p=>p.semitones)):0;
export function bendAmountLabel(value){
  return ({0:'原音',.5:'¼',1:'½',2:'full',3:'1½',4:'2',5:'2½',6:'3'})[value]??(Number((value/2).toFixed(2))+'音');
}
export function bendLabel(bend){
  if(!bend)return '未设置';
  const p=bendPoints(bend),a=bendAmount(bend),first=p[0].semitones,last=p.at(-1).semitones;
  const falls=p.some((v,i)=>i&&v.semitones<p[i-1].semitones);
  return (first>0?'预':'')+'↗'+bendAmountLabel(a)+(falls?'↘':'')+(first===last&&first===a?' 保持':'');
}
export function bendStates(score){
  const states=new Map();
  for(const m of score.measures)for(const e of m.events)for(const n of e.notes){
    const incoming=n.tieFromNoteId?(states.get(n.tieFromNoteId)?.end??0):0;
    const p=bendPoints(n.bend,incoming);
    states.set(n.id,{start:p[0].semitones,end:p.at(-1).semitones,incoming});
  }
  return states;
}
