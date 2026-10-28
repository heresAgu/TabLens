// Serve adapted copies of the existing sampler in memory; app/web is read-only.
import {createServer} from 'node:http';
import {readFile, writeFile, mkdir} from 'node:fs/promises';
import {dirname, extname, join, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {makeSections} from './score.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..'), web = join(root, 'app/web');
const out = join(root, 'experiments/.runtime/guitar-banks');
const sustainProfile = process.argv.find(value => value.startsWith('--sustain='))?.split('=')[1];
if (sustainProfile && !['original','join','body'].includes(sustainProfile)) throw Error('Unknown sustain profile');
const banks = JSON.parse(await readFile(join(out, 'banks.json'), 'utf8'));
const engineSource = await readFile(join(web, 'guitar.js'), 'utf8');
const decodeCall = 'await context.decodeAudioData(await response.arrayBuffer())';
const modernDecode = engineSource.includes('await context.decodeAudioData(bytes)');
if (!modernDecode && engineSource.split(decodeCall).length !== 3) throw Error('Sampler changed; review experiment adapter.');
const mime = {'.js':'text/javascript', '.mjs':'text/javascript', '.json':'application/json',
  '.wav':'audio/wav', '.flac':'audio/flac', '.ogg':'audio/ogg'};
const server = createServer(async (request, response) => {
  try {
    const pathname = decodeURIComponent(new URL(request.url, 'http://localhost').pathname);
    const send = (body, type) => {response.writeHead(200, {'Content-Type':type});response.end(body);};
    if (pathname === '/') return send('<meta charset="utf-8"><title>TabLens audio experiment</title>', 'text/html');
    if (pathname === '/empty.json') return send('{"samples":[]}', 'application/json');
    if (pathname === '/trial-decode.js') return send(await readFile(join(here, 'decode.mjs')), 'text/javascript');
    const engine = /^\/engine\/(steel|electric)\/(soft|normal|strong)\/(\d)\.js$/.exec(pathname);
    if (engine) {
      const [, bank, layer, take] = engine;
      if (!banks[bank]?.layers[layer]?.[Number(take)]) throw Error('Unknown bank layer');
      let adapted = engineSource.replace(/from '\.\/([^']+)'/g, "from '/$1'");
      if (modernDecode) adapted = adapted
        .replace('await context.decodeAudioData(bytes)',
          'await trialDecode(context, {url:response.url,arrayBuffer:async()=>bytes})')
        .replace('status(options.name ?',
          'for (const sample of samples) sample.frequency = trialFrequency(sample.url) ?? sample.frequency; status(options.name ?');
      const source = "import {trialDecode,trialFrequency} from '/trial-decode.js';\n" + adapted
        .replace('/audio/guitar/soft/manifest.json', '/empty.json')
        .replace('/audio/guitar/manifest.json', `/bank/${bank}/${layer}/${take}.json`)
        .replaceAll(decodeCall, 'await trialDecode(context, response)')
        .replace('strumDirection = null, destination = context.destination}',
          'strumDirection = null, release: trialRelease = 0.025, destination = context.destination}')
        .replaceAll('finish - 0.025', 'finish - trialRelease')
        .replace("status('本地吉他采样已就绪');",
          "for (const sample of samples) sample.frequency = trialFrequency(sample.url) ?? sample.frequency; status('本地吉他采样已就绪');");
      return send(source, 'text/javascript');
    }
    const manifest = /^\/bank\/(steel|electric)\/(soft|normal|strong)\/(\d)\.json$/.exec(pathname);
    if (manifest) return send(JSON.stringify(banks[manifest[1]].layers[manifest[2]][Number(manifest[3])]), 'application/json');
    const isTrial = pathname.startsWith('/trial/');
    const base = isTrial ? out : web;
    const path = resolve(base, '.' + (isTrial ? pathname.slice(6) : pathname));
    if (!path.startsWith(base + sep)) throw Error('Outside experiment root');
    send(await readFile(path), mime[extname(path)] ?? 'application/octet-stream');
  } catch (error) {
    if (!response.headersSent) response.writeHead(404);
    response.end(String(error.message));
  }
});

await mkdir(out, {recursive:true});
await new Promise((ok, fail) => server.once('error', fail).listen(0, '127.0.0.1', ok));
let browser;
try {
  browser = await chromium.launch({headless:true, executablePath:process.env.TABLENS_CHROME ||
    'C:/Program Files/Google/Chrome/Application/chrome.exe'});
  const page = await browser.newPage();
  page.on('pageerror', error => console.error('Browser:', error.message));
  await page.goto('http://127.0.0.1:' + server.address().port + '/');
  const sections = makeSections(), metrics = [];
  for (const bank of sustainProfile ? ['steel'] : ['current','steel','electric']) {
    await page.evaluate(async ({bank, banks, sections}) => {
      const {createGuitarInstrument} = await import('/guitar.js');
      const {timeline} = await import('/playback.js');
      const context = new OfflineAudioContext(2, 44100, 44100);
      const allEvents = sections.flatMap(section => timeline(section.score, 96).events);
      const engines = {};
      if (bank === 'current') {
        engines.normal = [createGuitarInstrument()];
      } else {
        for (const [layer, takes] of Object.entries(banks[bank].layers)) {
          engines[layer] = [];
          for (let take = 0; take < takes.length; take++) {
            const module = await import(`/engine/${bank}/${layer}/${take}.js`);
            engines[layer].push(module.createGuitarInstrument());
          }
        }
      }
      for (const instruments of Object.values(engines)) for (const instrument of instruments)
        await instrument.prepare(context, allEvents);
      window.trial = {bank, engines};
    }, {bank, banks, sections});
    for (const section of sustainProfile ? sections.filter(value => value.id === 'strum') : sections) {
      const result = await page.evaluate(async ({section, sustainProfile}) => {
        const {timeline, voicePlan} = await import('/playback.js');
        const {dynamicVolume} = await import('/core.js');
        const {bank, engines} = window.trial;
        const data = timeline(section.score, 96), rate = 44100, lead = 0.12;
        const tails = {single:0.5, arpeggio:2, strum:2, techniques:1, dynamics:0.5};
        const seconds = lead + data.total + tails[section.id];
        const context = new OfflineAudioContext(2, Math.ceil(seconds * rate), rate);
        const normal = engines.normal[0];
        const voices = voicePlan(data, {sustain:'natural'}, normal.naturalDuration);
        const dynamics = new Map(data.events.flatMap(event =>
          event.noteIds.map((id,index) => [id, dynamicVolume(event.dynamics[index])])));
        const eventForNote = new Map(data.events.flatMap((event,index) =>
          event.noteIds.map(id => [id, {event, previous:data.events[index - 1]}])));
        const nextByVoice = new Map(), latestByString = new Map();
        for (const voice of [...voices].sort((a,b) => b.start - a.start)) {
          nextByVoice.set(voice, latestByString.get(voice.string));
          latestByString.set(voice.string, voice);
        }
        const counts = new Map(), used = {}, joins = [], bodies = [];
        for (const voice of voices) {
          let layer = dynamics.get(voice.noteId) < 55 ? 'soft' :
            dynamics.get(voice.noteId) > 85 && engines.strong ? 'strong' : 'normal';
          if (!engines[layer]) layer = 'normal';
          const key = `${layer}:${voice.string}:${voice.midi}`;
          const count = counts.get(key) ?? 0;
          counts.set(key, count + 1);
          const take = count % engines[layer].length;
          const instrument = engines[layer][take];
          used[`${layer}:${take}`] = (used[`${layer}:${take}`] ?? 0) + 1;
          const {event, previous} = eventForNote.get(voice.noteId) ?? {};
          const quick = !!event?.strum && !voice.transitions.length &&
            (event.duration <= 30 / data.bpm + 1e-8 ||
              previous?.strum && previous.duration <= 30 / data.bpm + 1e-8);
          const next = nextByVoice.get(voice);
          const canJoin = sustainProfile && sustainProfile !== 'original' && quick && next &&
            next.midi === voice.midi && next.start - voice.start < 0.46 &&
            Math.abs(voice.end - next.start) < 1e-7;
          const end = canJoin ? Math.min(voice.end + 0.045,
            voice.start + instrument.naturalDuration(voice.midi, voice.string)) : voice.end;
          const release = canJoin ? end - voice.end : 0.025;
          if (canJoin) joins.push({noteId:voice.noteId,string:voice.string,midi:voice.midi,
            oldEnd:voice.end,newEnd:end,nextMidi:next.midi,nextStart:next.start});
          let destination = context.destination;
          if (sustainProfile === 'body' && quick && layer === 'soft') {
            const body = context.createGain(), at = voice.start + lead;
            body.gain.setValueAtTime(1, at);
            body.gain.setValueAtTime(1, at + 0.07);
            body.gain.linearRampToValueAtTime(1.3, at + 0.16);
            body.gain.linearRampToValueAtTime(1.55, at + 0.3);
            body.gain.linearRampToValueAtTime(1, at + 0.7);
            body.connect(destination); destination = body;
            bodies.push(voice.noteId);
          }
          instrument(context, voice.midi, voice.start + lead, end - voice.start,
            voice.volume, voice.string, {attack:voice.attack, transitions:voice.transitions,
              release,
              // The production upstroke blend was calibrated for the old nylon recordings.
              strumDirection:bank === 'current' ? voice.strumDirection : null,
              destination});
        }
        const rendered = await context.startRendering();
        const left = rendered.getChannelData(0), right = rendered.getChannelData(1);
        const interleaved = new Float32Array(left.length * 2);
        for (let index = 0; index < left.length; index++) {
          interleaved[index * 2] = left[index]; interleaved[index * 2 + 1] = right[index];
        }
        const bytes = new Uint8Array(interleaved.buffer), chunks = [];
        for (let index = 0; index < bytes.length; index += 16384)
          chunks.push(String.fromCharCode(...bytes.subarray(index, index + 16384)));
        return {base64:btoa(chunks.join('')), seconds, voices:voices.length,
          events:data.events.length, used, joins, bodies};
      }, {section, sustainProfile});
      const name = sustainProfile ? `steel-sustain-${sustainProfile}-${section.id}` : `${bank}-${section.id}`;
      await writeFile(join(out, `${name}.raw.f32`), Buffer.from(result.base64, 'base64'));
      const {base64, ...small} = result;
      metrics.push({bank, section:section.id, ...(sustainProfile ? {profile:sustainProfile} : {}), ...small});
      console.log(bank, section.id, `${result.seconds.toFixed(2)}s`, `${result.voices} voices`);
    }
  }
  const alignment = await page.evaluate(async () => (await import('/trial-decode.js')).alignedSamples);
  await writeFile(join(out, sustainProfile ? `sustain-${sustainProfile}-metrics.json` : 'render-metrics.json'),
    JSON.stringify({metrics, alignment}, null, 2));
} finally {
  await browser?.close();
  await new Promise(ok => server.close(ok));
}
