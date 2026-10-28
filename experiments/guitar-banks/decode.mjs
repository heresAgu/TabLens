// Experimental onset alignment only. Keep production decoding and samples intact.
const cache = new Map();
const tuning = new Map();
export const alignedSamples = [];

export const trialFrequency = url => tuning.get(new URL(url, location.href).href);

function estimateFrequency(buffer, url) {
  const name = decodeURIComponent(new URL(url).pathname).split('/').at(-1);
  const match = /(?:^|_)([A-G])([s#]?)(-?\d)(?=_)/.exec(name);
  if (!match) throw Error('Missing source pitch: ' + name);
  const midi = (Number(match[3]) + 1) * 12 +
    {C:0,D:2,E:4,F:5,G:7,A:9,B:11}[match[1]] + (match[2] ? 1 : 0);
  const expected = 440 * 2 ** ((midi - 69) / 12), rate = buffer.sampleRate;
  const low = Math.floor(rate / expected / 1.06), high = Math.ceil(rate / expected / 0.94);
  const estimates = [];
  for (const time of [0.12, 0.4, 0.8]) {
    const start = Math.round(time * rate), length = Math.round(0.24 * rate);
    if (start + length + high >= buffer.length) continue;
    const values = new Float64Array(length + high);
    for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
      const input = buffer.getChannelData(channel);
      for (let i = 0; i < values.length; i++) values[i] += input[start + i] / buffer.numberOfChannels;
    }
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
    for (let i = 0; i < values.length; i++) values[i] -= mean;
    const correlations = [];
    for (let lag = low; lag <= high; lag++) {
      let dot = 0, first = 0, second = 0;
      for (let i = 0; i < length; i++) {
        dot += values[i] * values[i + lag];
        first += values[i] ** 2; second += values[i + lag] ** 2;
      }
      correlations.push(dot / Math.sqrt(Math.max(1e-20, first * second)));
    }
    const peak = Math.max(...correlations), index = correlations.indexOf(peak);
    if (peak < 0.55 || index === 0 || index === correlations.length - 1) continue;
    const [a,b,c] = correlations.slice(index - 1, index + 2);
    const lag = low + index + 0.5 * (a - c) / (a - 2 * b + c);
    estimates.push(1200 * Math.log2(rate / lag / expected));
  }
  estimates.sort((a,b) => a - b);
  const cents = estimates.length ? estimates[Math.floor(estimates.length / 2)] : 0;
  const spread = estimates.length ? Math.max(...estimates) - Math.min(...estimates) : 0;
  const reliable = estimates.length >= 2 && spread < 18 && Math.abs(cents) < 70;
  return {frequency:reliable ? expected * 2 ** (cents / 1200) : expected,
    tuningCents:reliable ? cents : 0, tuningReliable:reliable, tuningSpread:spread};
}

export async function trialDecode(context, response) {
  const url = response.url;
  if (!cache.has(url)) cache.set(url, (async () => {
    const original = await context.decodeAudioData(await response.arrayBuffer());
    const hop = Math.max(1, Math.round(original.sampleRate * 0.004));
    const blocks = Math.min(Math.ceil(original.length / hop), 125);
    const power = [];
    for (let block = 0; block < blocks; block++) {
      let sum = 0, count = 0;
      for (let channel = 0; channel < original.numberOfChannels; channel++) {
        const data = original.getChannelData(channel);
        for (let i = block * hop; i < Math.min(data.length, (block + 1) * hop); i++) {
          sum += data[i] ** 2; count++;
        }
      }
      power.push(Math.sqrt(sum / Math.max(1, count)));
    }
    const threshold = Math.max(0.00003, Math.max(...power) * 0.04);
    const first = power.findIndex(value => value > threshold);
    const trim = Math.max(0, first * hop - Math.round(original.sampleRate * 0.004));
    if (first < 0 || trim > original.sampleRate * 0.3) throw Error('Unexpected silent onset: ' + url);
    const buffer = context.createBuffer(original.numberOfChannels, original.length - trim, original.sampleRate);
    for (let channel = 0; channel < original.numberOfChannels; channel++)
      buffer.copyToChannel(original.getChannelData(channel).subarray(trim), channel);
    const pitch = estimateFrequency(buffer, url);
    tuning.set(url, pitch.frequency);
    alignedSamples.push({file: new URL(url).pathname, trimMs: trim / original.sampleRate * 1000,
      duration: buffer.duration, channels: buffer.numberOfChannels, ...pitch});
    return buffer;
  })());
  return cache.get(url);
}
