// Playback suggestions, not recovered notation or phrase annotations. The
// neighbourhood is taken from the full score so excerpts keep the same hints.
const median = values => {
  const sorted = values.toSorted((a,b)=>a-b), middle = Math.floor(sorted.length/2);
  return sorted.length ? (sorted[middle] + sorted[Math.ceil(sorted.length/2)-1])/2 : null;
};

export function melodyArticulations(events, bpm = 80) {
  const beat = 60 / bpm, hints = new Map();
  let distance = null;
  for (let index=events.length-1; index>=0; index--) {
    const event=events[index], duration=event.duration;
    const gap=duration!=null&&distance!=null ? duration+distance : null;
    if(event.sounding) {
      const neighbours=events.slice(Math.max(0,index-4),index+5)
        .filter(other=>other!==event&&other.sounding&&!other.strum&&other.duration>0)
        .map(other=>other.duration);
      const typical=median(neighbours);
      const longer=typical!=null&&duration>=Math.max(.22,beat*.55)&&duration>=typical*1.6;
      const long=duration>=.55||duration>=Math.max(.38,beat*.95);
      const pause=gap!=null&&duration>=.12&&gap-duration>.04&&gap>=Math.max(.45,beat);
      const kind=event.strum?'strum':long||longer||pause?'held':'flow';
      hints.set(event.id,{kind,nextOnsetGap:gap,
        reason:event.strum?'保留扫弦的弦间余音':pause?'后面有停顿':longer?'时值比周围音更长':long?'较长时值':'较短的连续音',
        release:kind==='held'?Math.min(.14,.08+Math.max(0,duration??0)*.05):.025});
    }
    distance=event.sounding?0:gap;
  }
  return hints;
}

export const articulationLabel = hint => hint?.kind==='held'?'落点延音':hint?.kind==='strum'?'扫弦延音':'及时收音';
