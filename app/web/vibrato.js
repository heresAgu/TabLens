// Standard keeps the curve and settings used in the accepted solo C experiment.
export const VIBRATO_PRESETS = Object.freeze({
  light: Object.freeze({depth:14,rate:4.7,delay:.28}),
  standard: Object.freeze({depth:28,rate:5,delay:.28}),
  wide: Object.freeze({depth:45,rate:5,delay:.28})
});
export function vibratoPreset(settings) {
  if(!settings)return '';
  return Object.keys(VIBRATO_PRESETS).find(key=>
    ['depth','rate','delay'].every(field=>settings[field]===VIBRATO_PRESETS[key][field]))??'custom';
}
export const vibratoLabel = settings => ({light:'轻揉',standard:'标准',wide:'宽揉',custom:'自定义'}[vibratoPreset(settings)]??'未设置');

// Offset and total retain the original envelope and phase after pause/resume
// and on attack-skipped body layers of the same vibrating string.
export function vibratoCurve({depth,rate},duration,offset=0,total=duration) {
  const size=Math.max(2,Math.ceil(duration*240)+1),values=new Float32Array(size);
  for(let i=0;i<size;i++) {
    const time=offset+i*duration/(size-1);
    const fadeIn=Math.min(1,time/.2),fadeOut=Math.min(1,(total-time)/.07);
    const envelope=(.5-.5*Math.cos(Math.PI*fadeIn))*Math.max(0,fadeOut);
    values[i]=depth*envelope*Math.sin(2*Math.PI*rate*time);
  }
  return values;
}

export function scheduleVibrato(param,windows,{when,offset=0,duration}) {
  for(const window of windows??[]) {
    const begin=Math.max(offset,window.begin),end=Math.min(offset+duration,window.end);
    if(end-begin<.001)continue;
    const curve=vibratoCurve(window,end-begin,begin-window.begin,window.end-window.begin);
    param.setValueCurveAtTime(curve,when+begin-offset,end-begin);
  }
}
