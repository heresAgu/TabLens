import {bankSampleCandidates, bankVoicePlan, chooseBankSample, steelBodyGain, validateBank} from './instrument-bank.js';
import {decodeBankSample} from './sample-decode.js';
import {dynamicVolume} from './core.js';
import {scheduleVibrato} from './vibrato.js';

export function chooseSample(samples, midi, string) {
  const sameString = samples.filter(sample => sample.string === string);
  const candidates = sameString.length ? sameString : samples;
  if (!candidates.length) throw new Error('没有可用的吉他采样');
  return candidates.reduce((best, sample) => Math.abs(sample.midi - midi) < Math.abs(best.midi - midi) ? sample : best);
}

const frequency = midi => 440 * 2 ** ((midi - 69) / 12);
function bodyRms(buffer, start, end) {
  const first = Math.max(0, Math.round(start * buffer.sampleRate));
  const last = Math.min(buffer.length, Math.round(end * buffer.sampleRate));
  if (last <= first) return 0;
  let power = 0, count = 0;
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const data = buffer.getChannelData(channel);
    for (let i = first; i < last; i += 8) { power += data[i] * data[i]; count++; }
  }
  return Math.sqrt(power / Math.max(1, count));
}

export function createGuitarInstrument(status = () => {}, options = {}) {
  let samples, manifestPromise, softManifestPromise;
  let softSamples = [];
  const buffers = new Map();
  const key = (midi, string, velocity = 70, take = 0) => options.layered
    ? chooseBankSample(samples, midi, string, velocity, take) : chooseSample(samples, midi, string);
  const softKey = (midi, string) => {
    const sameString = softSamples.filter(sample => sample.string === string);
    return sameString.length ? chooseSample(sameString, midi, string) : null;
  };
  const instrument = (context, midi, when, duration, volume, string,
    {offset = 0, transitions = [], vibratos = [], attack: strokeAttack = 0.004,
      strumDirection = null, velocity = 70, take = 0, release = 0.025, bodyBoost = false,
      destination = context.destination} = {}) => {
    const voices = [], end = when + Math.max(0.025, duration);
    const baseVolume = Math.max(volume, ...transitions.map(item => item.volume ?? volume), 0.001);
    const output = options.layered ? context.createGain() : null;
    if (output) {
      const gain = options.outputGain ?? 1;
      output.gain.setValueAtTime(gain * (bodyBoost ? steelBodyGain(offset) : 1), when);
      if (bodyBoost) for (const time of [.07, .16, .3, .7]) {
        if (time > offset) output.gain.linearRampToValueAtTime(gain * steelBodyGain(time), when + time - offset);
      }
      output.connect(destination);
    }
    const chainGain = context.createGain();
    chainGain.connect(output ?? destination);
    let endedVoices = 0;
    const makeVoice = (pitch, start, finish, loudness, sampleOffset = 0,
      attack = 0.004, {soft = false, tailFactor = 1, samplePitch = pitch} = {}) => {
      const sample = soft ? softKey(samplePitch, string) ?? key(samplePitch, string, velocity, take)
        : key(samplePitch, string, velocity, take);
      const buffer = buffers.get(sample.url);
      if (!buffer) throw new Error('吉他音源尚未准备好');
      const source = context.createBufferSource(), gain = context.createGain();
      source.buffer = buffer;
      const rate = frequency(pitch) / sample.frequency;
      source.playbackRate.setValueAtTime(rate, start);
      scheduleVibrato(source.detune,vibratos,{when:start,offset:offset+start-when,duration:finish-start});
      source.connect(gain); gain.connect(chainGain);
      const level = loudness * 2;
      gain.gain.setValueAtTime(0, start);
      if (tailFactor < 1) {
        // The picked attack remains clear while its body continues to the next
        // same-string onset. Resume at the corresponding point of this envelope.
        const body = elapsed => elapsed <= 0.11 ? 1 : elapsed >= 0.24 ? tailFactor :
          1 - (1 - tailFactor) * (elapsed - 0.11) / 0.13;
        const releaseStart = Math.max(start + attack, finish - release);
        gain.gain.linearRampToValueAtTime(level * body(sampleOffset), start + attack);
        const hold = start + 0.11 - sampleOffset;
        if (hold > start + attack && hold < releaseStart) gain.gain.setValueAtTime(level, hold);
        const drop = start + 0.24 - sampleOffset;
        if (drop > start + attack && drop < releaseStart)
          gain.gain.linearRampToValueAtTime(level * tailFactor, drop);
        gain.gain.setValueAtTime(level * body(sampleOffset + releaseStart - start), releaseStart);
      } else {
        const resumedRelease = options.layered ? Math.min(1, duration / release) : 1;
        gain.gain.linearRampToValueAtTime(level * resumedRelease, start + attack);
        gain.gain.setValueAtTime(level * resumedRelease, Math.max(start + attack, finish - release));
      }
      gain.gain.linearRampToValueAtTime(0, finish);
      source.start(start, Math.min(Math.max(0, buffer.duration - 0.01), sampleOffset * rate));
      source.stop(finish + 0.01);
      source.onended = () => {
        source.disconnect(); gain.disconnect();
        if (++endedVoices === voices.length) {chainGain.disconnect(); output?.disconnect();}
      };
      const voice = {source, gain, sample, buffer, start, rate, level, sampleOffset};
      voices.push(voice);
      return voice;
    };
    const fade = (voice, at, seconds = 0.04) => {
      voice.gain.gain.cancelScheduledValues(at);
      voice.gain.gain.setValueAtTime(voice.level, at);
      voice.gain.gain.linearRampToValueAtTime(0, at + seconds);
      try { voice.source.stop(at + seconds + 0.01); } catch {}
    };
    let currentMidi = midi, sampleMidi = midi, currentVolume = volume, lastAt = 0;
    for (const transition of transitions) {
      if (transition.at <= offset) {
        currentMidi = transition.midi;
        currentVolume = transition.volume ?? currentVolume;
        // Bends keep the vibrating note's recording and sample position. Their
        // target pitches need not have separate recordings loaded at all.
        if (transition.type !== 'bend') { sampleMidi = transition.midi; lastAt = transition.at; }
      } else break;
    }
    const rampStart = t => t.type === 'bend' ? t.begin : t.at - t.gap * t.ratio;
    const volumeStart = t => t.graceSlide ? t.at - t.gap * 0.35 : rampStart(t);
    const pendingRamp = transitions.find(t => ['slide', 'bend'].includes(t.type) &&
      t.at > offset && rampStart(t) < offset);
    if (pendingRamp) {
      const progress = (offset - rampStart(pendingRamp)) / (pendingRamp.at - rampStart(pendingRamp));
      currentMidi += (pendingRamp.midi - currentMidi) * progress;
      const volumeProgress = Math.max(0, Math.min(1,
        (offset - volumeStart(pendingRamp)) / (pendingRamp.at - volumeStart(pendingRamp))));
      currentVolume += ((pendingRamp.volume ?? currentVolume) - currentVolume) * volumeProgress;
    }
    chainGain.gain.setValueAtTime(currentVolume / baseVolume, when);
    const graceSlide = !!transitions[0]?.graceSlide;
    const sampleOffset = offset > 0 && transitions.length ?
      0.055 + Math.max(0, offset - lastAt) : graceSlide ? 0.055 : offset;
    const quiet = !options.layered && strumDirection === 'up' ? softKey(currentMidi, string) : null;
    const useSoftUp = strumDirection === 'up' && !transitions.length &&
      !!quiet && buffers.has(quiet.url);
    // A resumed ramp may be between frets: change playback rate using the
    // prepared source note, rather than looking up that temporary pitch.
    let active = useSoftUp ? [
      makeVoice(currentMidi, when, end, baseVolume * 0.84, sampleOffset,
        strokeAttack, {soft: true}),
      makeVoice(currentMidi, when, end, baseVolume * 0.45, sampleOffset,
        strokeAttack, {tailFactor: 0.70})
    ] : [makeVoice(currentMidi, when, end, baseVolume, sampleOffset,
      graceSlide ? 0.018 : strokeAttack, {samplePitch: sampleMidi})];
    const addBodyLayer = (transition, index, arrival, targetRatio) => {
      const main = active[0];
      const first = bodyRms(main.buffer, 0.08 * main.rate, 0.18 * main.rate);
      const playedFor = Math.max(0, arrival - main.start);
      const remaining = bodyRms(main.buffer,
        (main.sampleOffset + playedFor + 0.08) * main.rate,
        (main.sampleOffset + playedFor + 0.18) * main.rate);
      if (first <= 0 || remaining / first >= targetRatio) return;
      const sample = key(transition.midi, string, velocity, take), buffer = buffers.get(sample.url);
      const targetRate = frequency(transition.midi) / sample.frequency;
      const unit = bodyRms(buffer, (0.055 + 0.08) * targetRate,
        (0.055 + 0.18) * targetRate);
      const desired = first * targetRatio;
      const layerGain = Math.min(0.65,
        Math.sqrt(Math.max(0, desired ** 2 - remaining ** 2)) / Math.max(unit, 0.0001));
      if (layerGain <= 0.005) return;
      const next = transitions[index + 1];
      const layerEnd = next ? Math.min(end, when + next.at - offset + 0.025) : end;
      if (layerEnd <= arrival + 0.03) return;
      active.push(makeVoice(transition.midi, arrival, layerEnd,
        baseVolume * layerGain, 0.055, 0.028));
    };
    for (const [index, transition] of transitions.entries()) {
      if (transition.at <= offset) continue;
      const arrival = when + transition.at - offset;
      const targetVolume = transition.volume ?? currentVolume;
      if (transition.type === 'slide' || transition.type === 'bend') {
        const begin = Math.max(when, when + rampStart(transition) - offset);
        const gainBegin = Math.max(when, when + volumeStart(transition) - offset);
        chainGain.gain.setValueAtTime(currentVolume / baseVolume, gainBegin);
        chainGain.gain.linearRampToValueAtTime(targetVolume / baseVolume, arrival);
        for (const voice of active) {
          const fromRate = frequency(currentMidi) / voice.sample.frequency;
          const toRate = frequency(transition.midi) / voice.sample.frequency;
          voice.source.playbackRate.setValueAtTime(fromRate, begin);
          voice.source.playbackRate.exponentialRampToValueAtTime(toRate, arrival);
        }
        // A slide normally keeps the same string vibrating. Only add a soft
        // attack-skipped target body when that vibration has become too faint.
        if (transition.type === 'slide' && !transition.graceSlide)
          addBodyLayer(transition, index, arrival, 0.65);
      } else {
        chainGain.gain.setValueAtTime(currentVolume / baseVolume, arrival);
        chainGain.gain.linearRampToValueAtTime(targetVolume / baseVolume, arrival + 0.02);
        for (const voice of active) voice.source.playbackRate.setValueAtTime(
          frequency(transition.midi) / voice.sample.frequency, arrival);
        if (transition.type === 'pull' && transition.gap >= 0.5) {
          for (const voice of active) fade(voice, arrival);
          active = [makeVoice(transition.midi, arrival, end, baseVolume * 0.5, 0.055, 0.028)];
        } else if (transition.type === 'hammer' && transition.gap >= 0.5) {
          addBodyLayer(transition, index, arrival, 0.32);
        } else if (transition.type === 'pull') {
          for (const voice of active) {
            voice.gain.gain.setValueAtTime(voice.level, arrival);
            voice.gain.gain.linearRampToValueAtTime(voice.level * 1.5, arrival + 0.02);
          }
        }
      }
      currentMidi = transition.midi;
      currentVolume = targetVolume;
    }
    return () => {
      chainGain.gain.cancelScheduledValues(context.currentTime);
      chainGain.gain.setTargetAtTime(0, context.currentTime, 0.005);
      for (const voice of voices) {
        voice.gain.gain.cancelScheduledValues(context.currentTime);
        voice.gain.gain.setTargetAtTime(0, context.currentTime, 0.005);
        try { voice.source.stop(context.currentTime + 0.025); } catch {}
      }
    };
  };
  if (options.layered) instrument.shapePlan = (plan, data, settings) => bankVoicePlan(plan, data, settings, options);
  instrument.naturalDuration = (midi, string, velocity = 70) => {
    // Silent transport previews can precede prepare(), or arrive while another
    // note's buffer is decoding. Use voicePlan's default allowance until the
    // recording is available. play() prepares and rebuilds the actual plan.
    if (!samples?.length) return 3;
    const sample = key(midi, string, velocity), buffer = buffers.get(sample.url);
    if (!buffer) return 3;
    return buffer.duration / (frequency(midi) / sample.frequency);
  };
  instrument.prepare = async (context, events) => {
    status('正在加载所需吉他音符…');
    try {
      manifestPromise ??= fetch(options.manifestUrl ?? '/audio/guitar/manifest.json').then(async response => {
        if (!response.ok) throw new Error('未找到转换后的吉他音源，可切换基础合成音色');
        const manifest = await response.json();
        return (options.layered ? validateBank(manifest, options.id) : manifest).samples;
      }).catch(error => { manifestPromise = null; throw error; });
      samples = await manifestPromise;
      if (!options.layered && events.some(event => event.strum?.direction === 'up' && event.midi.length > 1)) {
        softManifestPromise ??= fetch('/audio/guitar/soft/manifest.json').then(async response => {
          const items = response.ok ? (await response.json()).samples : [];
          return Array.isArray(items) ? items : [];
        }).catch(() => []);
        softSamples = await softManifestPromise;
      }
      const needed = new Map(), quietNeeded = new Map();
      for (const event of events) for (const [index, midi] of event.midi.entries()) {
        const velocities = options.layered && (event.techniques?.[index] || event.graces?.[index])
          ? [40, 70, 100] : [dynamicVolume(event.dynamics?.[index])];
        // Equally close pitches can each have take 0. Playback rotates through
        // every matching recording, not only max(manifest.take) + 1 of them.
        for (const velocity of velocities) {
          const candidates = options.layered
            ? bankSampleCandidates(samples, midi, event.strings?.[index], velocity)
            : [key(midi, event.strings?.[index], velocity)];
          for (const sample of candidates) needed.set(sample.url, sample);
        }
        if (event.strum?.direction === 'up' && event.midi.length > 1) {
          const quiet = softKey(midi, event.strings?.[index]);
          if (quiet) quietNeeded.set(quiet.url, quiet);
        }
      }
      const pending = [...needed.keys()].filter(url => !buffers.has(url));
      const load = async url => {
        const response = await fetch(url);
        if (!response.ok) throw new Error('吉他采样文件无法读取');
        const bytes = await response.arrayBuffer();
        if (options.layered) {
          const sample = needed.get(url), expected = frequency(sample.sourceMidi ?? sample.midi);
          const decoded = await decodeBankSample(context, bytes, expected);
          buffers.set(url, decoded.buffer);
          for (const item of samples) if (item.url === url) item.frequency = decoded.frequency;
        } else buffers.set(url, await context.decodeAudioData(bytes));
      };
      const concurrency = options.layered ? 6 : Math.max(1, pending.length);
      for (let start = 0; start < pending.length; start += concurrency)
        await Promise.all(pending.slice(start, start + concurrency).map(load));
      await Promise.all([...quietNeeded.keys()].filter(url => !buffers.has(url)).map(async url => {
        try {
          const response = await fetch(url);
          if (response.ok) buffers.set(url,
            await context.decodeAudioData(await response.arrayBuffer()));
        } catch { /* A missing quiet take falls back to the regular sample. */ }
      }));
      status(options.name ? options.name + '已就绪' : '本地吉他采样已就绪');
    } catch (error) { status('音源加载失败，可切换基础合成'); throw error; }
  };
  return instrument;
}
