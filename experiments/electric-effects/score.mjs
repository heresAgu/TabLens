import {makeSections as bankSections} from '../guitar-banks/score.mjs';
import {mkdir,writeFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

// Original phrases, shared unchanged by every amp preset.
export function makeSections() {
  let serial = 0;
  const note = (string, fret) => ({id:`fx-note-${++serial}`, string, fret});
  const event = (pairs, duration='1/8', extra={}) => ({id:`fx-event-${++serial}`,
    kind:pairs.length ? 'notes' : 'rest', notes:pairs.map(pair => note(...pair)), duration, ...extra});
  const section = (id, title, measures) => ({id, title, score:{schema:'tablens.score', version:1,
    title, tempo:96, timeSignature:[4,4], tuningMidi:[64,59,55,50,45,40], capo:0,
    sustain:'natural', sources:[], measures:measures.map((events,index) =>
      ({id:`fx-${id}-${index}`, number:index+1, events}))}});
  const a=event([[3,9]]), b=event([[3,11]]), c=event([[3,9]],'1/4');
  b.notes[0].technique={type:'hammer',fromNoteId:a.notes[0].id};
  c.notes[0].technique={type:'pull',fromNoteId:b.notes[0].id};
  const slideA=event([[2,8]],'1/4'), slideB=event([[2,10]],'1/2');
  slideB.notes[0].technique={type:'slide',fromNoteId:slideA.notes[0].id,ratio:.2};
  const bend=event([[2,10]],'1/2');
  bend.notes[0].bend={semitones:2,reachRatio:.35,release:true};
  const lead=section('lead','单音旋律、击勾弦与推弦',[
    [a,b,c,event([[2,8]],'1/4'),event([[1,7]],'1/4')],
    [event([[1,10]]),event([[1,12]]),event([[1,10]],'1/4'),event([[2,10]],'1/4'),event([], '1/4')],
    [slideA,slideB,event([], '1/4')],
    [bend,event([[2,8]],'1/4'),event([[3,9]],'1/4')]
  ]);
  const power={E:[[6,0],[5,2],[4,2]],G:[[6,3],[5,5],[4,5]],
    A:[[6,5],[5,7],[4,7]],B:[[6,7],[5,9],[4,9]]};
  const riff=section('riff','低音与三音强力和弦', ['E','G','A','B'].map(chord=>
    [event(power[chord],'1/4',{strum:{direction:'down',spreadBeats:.04},dynamics:'strong',sustain:'timed'}),
     ...Array.from({length:4},(_,i)=>event(i===2 ? [] : [power[chord][0]],'1/8',
       {dynamics:i%2 ? 'soft':'normal',sustain:'timed'})),
     event(power[chord],'1/4',{strum:{direction:'down',spreadBeats:.04},sustain:'timed'})]));
  const strum=bankSections().find(item=>item.id==='strum');
  strum.score.measures=[strum.score.measures[0],strum.score.measures[2]];
  const dynamics=section('dynamics','相同音高的轻、中、重拨弦', [
    ['soft','normal','strong','soft'].map(dynamics=>event([[2,3]],'1/4',{dynamics,sustain:'timed'})),
    ['normal','strong'].map(dynamics=>event([[2,3]],'1/2',{dynamics,sustain:'timed'}))
  ]);
  return [lead,riff,strum,dynamics];
}

if(process.argv.includes('--write') && resolve(process.argv[1]??'')===fileURLToPath(import.meta.url)) {
  const sections=makeSections();
  const midi=[...new Set(sections.flatMap(({score})=>score.measures.flatMap(bar=>
    bar.events.flatMap(event=>event.notes.map(note=>score.tuningMidi[note.string-1]+note.fret)))))]
    .sort((a,b)=>a-b);
  const out=resolve(dirname(fileURLToPath(import.meta.url)),'../.runtime/electric-effects');
  await mkdir(out,{recursive:true});
  await writeFile(resolve(out,'requests.json'),JSON.stringify({sections,midi},null,2));
  console.log(`Prepared ${sections.length} phrases, ${midi.length} pitches.`);
}
