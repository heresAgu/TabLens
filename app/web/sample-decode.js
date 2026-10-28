// Optional banks retain their real recorded tails. Align only leading silence
// and calibrate small, reliably measured pitch offsets before playback.
function pitchEstimate(buffer, expected) {
  const rate = buffer.sampleRate;
  const low = Math.max(1, Math.floor(rate / expected / 1.06));
  const high = Math.ceil(rate / expected / .94), estimates = [];
  for (const time of [.12, .4, .8]) {
    const start = Math.round(time * rate), length = Math.round(.24 * rate);
    if (start + length + high >= buffer.length) continue;
    const values = new Float64Array(length + high);
    for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
      const input = buffer.getChannelData(channel);
      for (let i = 0; i < values.length; i++) values[i] += input[start + i] / buffer.numberOfChannels;
    }
    const mean = values.reduce((sum,value) => sum + value, 0) / values.length;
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
    if (peak < .55 || index === 0 || index === correlations.length - 1) continue;
    const [a,b,c] = correlations.slice(index - 1, index + 2);
    const lag = low + index + .5 * (a - c) / (a - 2 * b + c);
    estimates.push(1200 * Math.log2(rate / lag / expected));
  }
  estimates.sort((a,b) => a - b);
  const cents = estimates.length ? estimates[Math.floor(estimates.length / 2)] : 0;
  const spread = estimates.length ? Math.max(...estimates) - Math.min(...estimates) : 0;
  return estimates.length >= 2 && spread < 18 && Math.abs(cents) < 70
    ? expected * 2 ** (cents / 1200) : expected;
}

export async function decodeBankSample(context, bytes, expectedFrequency) {
  const original = await context.decodeAudioData(bytes);
  const hop = Math.max(1, Math.round(original.sampleRate * .004));
  const blocks = Math.min(Math.ceil(original.length / hop), 125), power = [];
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
  const threshold = Math.max(.00003, Math.max(...power) * .04);
  const first = power.findIndex(value => value > threshold);
  const trim = Math.max(0, first * hop - Math.round(original.sampleRate * .004));
  if (first < 0 || trim > original.sampleRate * .3) throw Error('采样中未找到可靠的拨弦起音');
  const buffer = context.createBuffer(original.numberOfChannels, original.length - trim, original.sampleRate);
  for (let channel = 0; channel < original.numberOfChannels; channel++)
    buffer.copyToChannel(original.getChannelData(channel).subarray(trim), channel);
  return {buffer, frequency:pitchEstimate(buffer, expectedFrequency)};
}
