import {mkdir, writeFile} from 'node:fs/promises';
import {dirname, resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

const tuning = [64, 59, 55, 50, 45, 40];

export function makeSections() {
  let serial = 0;
  const note = (string, fret) => ({id: `trial-note-${++serial}`, string, fret});
  const event = (pairs, duration = '1/8', extra = {}) => ({
    id: `trial-event-${++serial}`, kind: pairs.length ? 'notes' : 'rest',
    duration, notes: pairs.map(pair => note(...pair)), ...extra
  });
  const section = (id, title, groups, extra = {}) => ({id, title,
    score: {schema: 'tablens.score', version: 1, title, tempo: 96,
      timeSignature: [4, 4], tuningMidi: tuning, capo: 0, sustain: 'natural', sources: [],
      measures: groups.map((events, index) => ({id: `${id}-bar-${index}`, number: index + 1, events})),
      ...extra}
  });
  const singles = section('single', '单音与延音', [[
    ...[[6,0],[5,0],[4,0],[3,0],[2,0],[1,0],[4,2],[1,12],[1,17]]
      .map((pair, index) => event([pair], index < 2 ? '1/1' : '1/4', {sustain: 'timed'}))
  ]]);
  const arpeggio = section('arpeggio', '分解和弦', [
    [[[5,3],[1,0]],[[3,0]],[[2,1]],[[3,0]],[[4,2]],[[3,0]],[[2,1]],[[1,0]]].map(pairs => event(pairs)),
    [[[6,3],[1,3]],[[3,0]],[[2,0]],[[3,0]],[[4,0]],[[3,0]],[[2,0]],[[1,3]]].map(pairs => event(pairs))
  ]);
  const chords = {C: [[5,3],[4,2],[3,0],[2,1],[1,0]], G: [[6,3],[5,2],[4,0],[3,0],[2,0],[1,3]]};
  const directions = ['down','down','up','up','down','up'];
  const durations = ['1/4','1/8','1/8','1/8','1/8','1/4'];
  const strum = section('strum', '连续上下扫弦', ['C','C','G','G'].map(chord =>
    directions.map((direction, index) => event(
      chords[chord].filter(([string]) => direction === 'down' || string <= 3),
      durations[index], {strum: {direction, spreadBeats: 0.08, speedMode: 'auto', autoDynamics: true}}))));
  const h1 = event([[3,9]], '1/4'), h2 = event([[3,11]], '1/4'), p = event([[3,9]], '1/4');
  h2.notes[0].technique = {type: 'hammer', fromNoteId: h1.notes[0].id};
  p.notes[0].technique = {type: 'pull', fromNoteId: h2.notes[0].id};
  const s1 = event([[3,9]], '1/4'), s2 = event([[3,11]], '1/2');
  s2.notes[0].technique = {type: 'slide', fromNoteId: s1.notes[0].id, ratio: 0.2};
  const bend = event([[2,5]], '1/2');
  bend.notes[0].bend = {semitones: 2, reachRatio: 0.35, release: true};
  const techniques = section('techniques', '击勾弦、滑弦与推弦', [[h1,h2,p,event([], '1/4')],
    [s1,s2,event([], '1/4')],[bend,event([], '1/2')]]);
  const dynamics = section('dynamics', '同音重复与轻中重力度', [[
    ...['soft','normal','strong','soft','normal','strong'].map(dynamics =>
      event([[2,3]], '1/4', {dynamics, sustain: 'timed'}))
  ]]);
  return [singles, arpeggio, strum, techniques, dynamics];
}

export function targets(sections = makeSections()) {
  const pairs = new Map();
  for (const {score} of sections) for (const bar of score.measures) for (const e of bar.events)
    for (const n of e.notes) {
      const midi = tuning[n.string - 1] + n.fret;
      pairs.set(`${n.string}:${midi}`, {string: n.string, midi});
    }
  return [...pairs.values()].sort((a,b) => a.string - b.string || a.midi - b.midi);
}

if (process.argv.includes('--write') && resolve(process.argv[1] ?? '') === fileURLToPath(import.meta.url)) {
  const out = resolve(dirname(fileURLToPath(import.meta.url)), '../.runtime/guitar-banks');
  await mkdir(out, {recursive: true});
  const sections = makeSections();
  await writeFile(resolve(out, 'requests.json'), JSON.stringify({sections, targets: targets(sections)}, null, 2));
  console.log(`Prepared ${sections.length} sections, ${targets(sections).length} string/pitch pairs.`);
}
