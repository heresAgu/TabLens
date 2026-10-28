export const INSTRUMENT_IDS = ['guitar', 'steel', 'electric', 'synth'];
export const INSTRUMENTS = Object.freeze({
  guitar: {name:'本地吉他采样 · 原版', manifestUrl:'/audio/guitar/manifest.json'},
  steel: {name:'民谣吉他 · 钢弦', manifestUrl:'/audio/instruments/steel/manifest.json',
    layered:true, outputGain:3.16, steelSustain:true},
  electric: {name:'电吉他', manifestUrl:'/audio/instruments/electric/manifest.json',
    layered:true, outputGain:0.51},
  synth: {name:'基础合成拨弦'}
});

export function sampleLayer(velocity = 70) {
  return velocity < 55 ? 'soft' : velocity > 85 ? 'strong' : 'normal';
}

// Steel recordings preserve the played string. Electric recordings use the
// original SFZ key zones, which may not contain this pitch on every string.
export function bankSampleCandidates(samples, midi, string, velocity = 70) {
  const layer = sampleLayer(velocity);
  let candidates = samples.filter(sample => sample.layer === layer);
  if (!candidates.length) candidates = samples.filter(sample => sample.layer === 'normal');
  if (!candidates.length) candidates = samples;
  if (!candidates.length) throw Error('没有可用的吉他采样');
  const sameString = candidates.filter(sample => sample.string === string);
  if (sameString.length) candidates = sameString;
  const mapped = candidates.filter(sample => sample.keyLow !== undefined &&
    midi >= sample.keyLow && midi <= sample.keyHigh);
  if (mapped.length) candidates = mapped;
  const distance = Math.min(...candidates.map(sample => Math.abs(sample.midi - midi)));
  candidates = candidates.filter(sample => Math.abs(sample.midi - midi) === distance);
  const recordedString = candidates.filter(sample => sample.recordedString === string);
  if (recordedString.length) candidates = recordedString;
  return [...candidates].sort((a,b) => (a.take ?? 0) - (b.take ?? 0));
}

export function chooseBankSample(samples, midi, string, velocity = 70, take = 0) {
  const candidates = bankSampleCandidates(samples, midi, string, velocity);
  return candidates[Math.max(0, Math.floor(take)) % candidates.length];
}

export function validateBank(manifest, id) {
  if (manifest?.schema !== 'tablens.instrument.v1' || manifest.id !== id ||
      !Array.isArray(manifest.samples) || !manifest.samples.length) throw Error('音源清单无效');
  const path = new RegExp(`^/audio/instruments/${id}/[A-Za-z0-9_.-]+\\.(wav|flac)$`);
  for (const sample of manifest.samples) {
    if (!Number.isInteger(sample.midi) || sample.midi < 0 || sample.midi > 127 ||
        !Number.isFinite(sample.frequency) || sample.frequency <= 0 || !path.test(sample.url) ||
        !['soft','normal','strong'].includes(sample.layer) ||
        !Number.isInteger(sample.take) || sample.take < 0 || sample.take > 15 ||
        (sample.string !== undefined && (!Number.isInteger(sample.string) || sample.string < 1 || sample.string > 6)) ||
        (sample.keyLow !== undefined && (!Number.isInteger(sample.keyLow) || !Number.isInteger(sample.keyHigh) ||
          sample.keyLow < 0 || sample.keyLow > sample.midi || sample.keyHigh < sample.midi || sample.keyHigh > 127)))
      throw Error('音源采样映射无效');
  }
  return manifest;
}

export function bankVoicePlan(plan, data, options = {}, profile = {}) {
  const result = plan.map(voice => ({...voice}));
  const counts = new Map();
  for (const voice of result) {
    const key = `${voice.string}:${voice.midi}:${sampleLayer(voice.velocity)}`;
    voice.take = counts.get(key) ?? 0;
    counts.set(key, voice.take + 1);
  }
  if (!profile.steelSustain) return result;
  const owners = new Map(data.events.flatMap((event,index) =>
    (event.noteIds ?? []).map(id => [id, {event, previous:data.events[index - 1]}])));
  const next = new Map();
  for (const voice of [...result].sort((a,b) => b.start - a.start)) {
    const following = next.get(voice.string);
    const {event, previous} = owners.get(voice.noteId) ?? {};
    const quick = !!event?.strum && !voice.transitions?.length &&
      (event.duration <= 30 / data.bpm + 1e-8 ||
        previous?.strum && previous.duration <= 30 / data.bpm + 1e-8);
    voice.bodyBoost = quick && sampleLayer(voice.velocity) === 'soft';
    if (voice.natural && quick && following?.midi === voice.midi &&
        following.start - voice.start < 0.46 && Math.abs(voice.end - following.start) < 1e-7) {
      const span = Math.min(0.045, (following.start - voice.start) * 0.18);
      const end = options.loop ? Math.min(voice.end + span, data.total) : voice.end + span;
      if (end > voice.end) {voice.release = end - voice.end; voice.end = end;}
    }
    next.set(voice.string, voice);
  }
  return result;
}

export function steelBodyGain(elapsed) {
  if (elapsed <= .07 || elapsed >= .7) return 1;
  if (elapsed <= .16) return 1 + .3 * (elapsed - .07) / .09;
  if (elapsed <= .3) return 1.3 + .25 * (elapsed - .16) / .14;
  return 1.55 - .55 * (elapsed - .3) / .4;
}
