// Browser implementation of the desktop score/tone-library HTTP contracts.
// Originals live in IndexedDB with the score, never in localStorage. Metadata
// has its own store so opening a library does not decode every embedded image.
export const LOCAL_API_DATABASE_NAME = 'tablens-v4-library';
const SCORE_DIRECTORY = '浏览器本地乐谱库';
const TONE_DIRECTORY = '浏览器本地音色库';
const MAX_BODY_BYTES = 60_000_000;
const encoder = new TextEncoder();
let databasePromise;

class ApiError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const invalid = message => { throw new ApiError(400, message); };
const conflict = message => { throw new ApiError(409, message); };
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const length = value => Array.from(value).length;
const clone = value => JSON.parse(JSON.stringify(value));
const json = (value, status = 200) => new Response(JSON.stringify(value), {
  status, headers: {'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store'}
});
async function digest(value) {
  const bytes = await crypto.subtle.digest('SHA-256', encoder.encode(value));
  return Array.from(new Uint8Array(bytes), item => item.toString(16).padStart(2, '0')).join('');
}

function database() {
  if (databasePromise) return databasePromise;
  databasePromise = new Promise((resolve, reject) => {
    let settled = false;
    const request = indexedDB.open(LOCAL_API_DATABASE_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      db.createObjectStore('scores', {keyPath: 'id'});
      db.createObjectStore('scoreRecords', {keyPath: 'id'}).createIndex('filenameKey', 'filenameKey', {unique: true});
      db.createObjectStore('tones', {keyPath: 'id'});
      db.createObjectStore('trash', {keyPath: 'id'});
    };
    request.onsuccess = () => {
      const db = request.result;
      if (settled) { db.close(); return; }
      settled = true;
      db.onversionchange = () => { db.close(); databasePromise = undefined; };
      resolve(db);
    };
    request.onerror = () => { settled = true; databasePromise = undefined; reject(request.error); };
    request.onblocked = () => {
      settled = true; databasePromise = undefined;
      reject(new ApiError(503, '浏览器乐谱库升级被其他标签页阻止，请关闭其他 TabLens 标签页后重试'));
    };
  });
  return databasePromise;
}

// The callback issues IDB requests synchronously, including from success
// handlers. Hashing/validation must finish before entering this transaction:
// awaiting crypto or other work inside it can silently close an IDB transaction.
async function transaction(names, mode, run, signal) {
  const db = await database();
  if (signal?.aborted) throw signal.reason || new DOMException('请求已取消', 'AbortError');
  return new Promise((resolve, reject) => {
    const tx = db.transaction(names, mode);
    let result, failure;
    const fail = error => {
      failure = error;
      try { tx.abort(); } catch { /* Completion/abort event already queued. */ }
    };
    const read = (request, callback) => {
      request.onsuccess = () => { try { callback(request.result); } catch (error) { fail(error); } };
      return request;
    };
    const abort = () => fail(signal.reason || new DOMException('请求已取消', 'AbortError'));
    signal?.addEventListener('abort', abort, {once: true});
    const clean = () => signal?.removeEventListener('abort', abort);
    tx.oncomplete = () => { clean(); resolve(result); };
    tx.onabort = () => { clean(); reject(failure || tx.error || new Error('浏览器存储事务已取消')); };
    try { run(tx, value => { result = value; }, read); } catch (error) { fail(error); }
  });
}

function validateScore(score) {
  if (!object(score) || score.schema !== 'tablens.score' || score.version !== 1) invalid('不是TabLens乐谱');
  if (typeof score.id !== 'string' || length(score.id) < 1 || length(score.id) > 120) invalid('乐谱编号无效');
  if (typeof score.title !== 'string' || length(score.title) > 120) invalid('乐谱名称无效');
  if (!Array.isArray(score.sources) || !Array.isArray(score.measures)) invalid('乐谱数据不完整');
  const seen = new Set();
  for (const measure of score.measures) {
    if (!object(measure) || !Array.isArray(measure.events)) invalid('小节数据无效');
    for (const event of measure.events) {
      if (!object(event) || !Array.isArray(event.notes)) invalid('演奏位置无效');
      if (typeof event.id !== 'string' || !event.id || seen.has(event.id)) invalid('演奏位置编号无效或重复');
      seen.add(event.id);
      if (event.duration != null && (typeof event.duration !== 'string' || !/^[1-9]\d*(?:\/[1-9]\d*)?$/.test(event.duration))) invalid('音符时值无效');
      const strings = new Set();
      for (const note of event.notes) {
        if (!object(note)) invalid('音符数据无效');
        if (typeof note.id !== 'string' || !note.id || seen.has(note.id)) invalid('音符编号无效或重复');
        seen.add(note.id);
        if (!Number.isInteger(note.string) || note.string < 1 || note.string > 6 || strings.has(note.string)) invalid('弦号重复或无效');
        strings.add(note.string);
        if (note.fret != null && (!Number.isInteger(note.fret) || note.fret < 0 || note.fret > 36)) invalid('品位无效');
      }
    }
  }
  return score;
}

function filename(title, records) {
  let stem = Array.from(title.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').replace(/^[ .]+|[ .]+$/g, '')).slice(0, 80).join('') || '未命名乐谱';
  if (/^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/.test(stem.split('.')[0].toUpperCase())) stem = `乐谱-${stem}`;
  const used = new Set(records.map(record => record.filenameKey));
  let name = `${stem}.tablens.json`, index = 2;
  while (used.has(name.toLowerCase())) name = `${stem} (${index++}).tablens.json`;
  return name;
}
const publicRecord = ({filenameKey, ...record}) => record;

async function scoreList(signal) {
  return transaction(['scoreRecords'], 'readonly', (tx, done, read) => {
    read(tx.objectStore('scoreRecords').getAll(), records => done({directory: SCORE_DIRECTORY,
      records: records.map(publicRecord).sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt) || a.id.localeCompare(b.id))}));
  }, signal);
}
async function scoreRead(identifier, signal) {
  if (!/^[a-f0-9]{24}$/.test(identifier)) invalid('乐谱编号无效');
  return transaction(['scores'], 'readonly', (tx, done, read) => {
    read(tx.objectStore('scores').get(identifier), item => {
      if (!item) throw new ApiError(404, '乐谱不存在或无法读取');
      done({record: item.record, score: item.score});
    });
  }, signal);
}
async function scoreSave(value, signal) {
  const score = clone(validateScore(value.score));
  delete score.libraryRecord;
  const [hash, revision] = await Promise.all([digest(score.id), digest(JSON.stringify(score, null, 2))]);
  const identifier = hash.slice(0, 24);
  if (value.recordId != null && value.recordId !== identifier) invalid('保存目标与当前乐谱不一致，请另存为');
  return transaction(['scores', 'scoreRecords'], 'readwrite', (tx, done, read) => {
    const scores = tx.objectStore('scores'), records = tx.objectStore('scoreRecords');
    read(scores.get(identifier), old => {
      if (old && value.revision !== old.record.revision) conflict('文件已在其他窗口修改，或尚未从乐谱库打开；请重新打开或另存为，避免覆盖');
      if (!old && value.recordId) conflict('原乐谱文件已移动或删除，请另存为');
      const save = name => {
        const record = {id: identifier, title: score.title, filename: name, revision, modifiedAt: new Date().toISOString(),
          measures: score.measures.length, notes: score.measures.reduce((n, measure) => n + measure.events.reduce((count, event) => count + event.notes.length, 0), 0)};
        scores.put({id: identifier, record, score, previous: old ? {record: old.record, score: old.score} : null});
        records.put({...record, filenameKey: name.toLowerCase()});
        done({directory: SCORE_DIRECTORY, record});
      };
      if (old) save(old.record.filename);
      else read(records.getAll(), all => save(filename(score.title, all)));
    });
  }, signal);
}
async function scoreDelete(value, signal) {
  if (typeof value.recordId !== 'string' || !/^[a-f0-9]{24}$/.test(value.recordId)) invalid('乐谱编号无效');
  if (typeof value.revision !== 'string' || !/^[a-f0-9]{64}$/.test(value.revision)) invalid('乐谱版本无效，请重新打开乐谱库');
  return transaction(['scores', 'scoreRecords', 'trash'], 'readwrite', (tx, done, read) => {
    const scores = tx.objectStore('scores');
    read(scores.get(value.recordId), old => {
      if (!old) invalid('乐谱已删除或无法读取，请刷新乐谱库');
      if (old.record.revision !== value.revision) conflict('乐谱已在其他窗口修改，请刷新乐谱库后再删除');
      const id = crypto.randomUUID();
      tx.objectStore('trash').add({id, kind: 'score', deletedAt: new Date().toISOString(), item: old});
      scores.delete(value.recordId);
      tx.objectStore('scoreRecords').delete(value.recordId);
      done({scoreId: old.score.id, title: old.score.title, trash: `浏览器本地回收站/${id}`});
    });
  }, signal);
}

function validateToneId(id) {
  if (typeof id !== 'string' || !/^saved:[A-Za-z0-9-]{1,100}$/.test(id)) invalid('只能修改自定义音色');
}
function validateSettings(value) {
  if (!object(value)) invalid('音色参数不完整');
  const number = (item, low, high) => typeof item === 'number' && Number.isFinite(item) && item >= low && item <= high;
  if (!['clean', 'overdrive', 'rock', 'lead-soft', 'lead-modern'].includes(value.style) || !['drive', 'brightness'].every(key => number(value[key], 0, 100))) invalid('音箱类型或失真参数无效');
  const studio = value.engine === 'studio-v1';
  if ('engine' in value && (!studio || value.style.startsWith('lead-'))) invalid('调音引擎与音箱类型不匹配');
  if ('source' in value && !['electric-direct', 'electric-tele', 'electric-tele-bridge', 'electric-lespaul-neck', 'electric-lespaul-bridge'].includes(value.source)) invalid('未知电吉他音源');
  if ('cabinet' in value && !['british', 'modern', 'none'].includes(value.cabinet)) invalid('未知箱体');
  if ('ampEnabled' in value && typeof value.ampEnabled !== 'boolean') invalid('音箱开关无效');
  if (!studio && (value.ampEnabled === false || value.cabinet === 'none')) invalid('此开关需要调音台引擎');
  if ('level' in value && !number(value.level, 0, 100)) invalid('输出音量须为0–100');
  if ('tone' in value && (!object(value.tone) || !['bass', 'middle', 'treble', 'presence'].every(key => number(value.tone[key], 0, 100)))) invalid('均衡参数无效');
  const effects = {space: {amount: [0, 100]}, delay: {timeMs: [80, 800], feedback: [0, 60], mix: [0, 30]},
    reverb: {mix: [0, 30]}, chorus: {mix: [0, 30], rateHz: [.2, 2.5], depth: [0, 100]}};
  for (const [key, ranges] of Object.entries(effects)) {
    if (!(key in value)) continue;
    const block = value[key];
    if (!object(block) || typeof block.enabled !== 'boolean' || !Object.entries(ranges).every(([name, [low, high]]) => number(block[name], low, high))) invalid(`效果参数无效：${key}`);
    if (key === 'chorus' && block.enabled && !studio) invalid('合唱需要调音台引擎');
  }
  const allowed = new Set(['engine', 'style', 'source', 'drive', 'brightness', 'ampEnabled', 'cabinet', 'tone', 'level', 'space', 'delay', 'reverb', 'chorus']);
  if (Object.keys(value).some(key => !allowed.has(key))) invalid('音色含有未知字段');
  if (encoder.encode(JSON.stringify(value)).length > 16_000) invalid('音色参数过大');
  return clone(value);
}
function validateTone(preset) {
  if (!object(preset)) invalid('音色文件格式无效');
  validateToneId(preset.id);
  if (typeof preset.name !== 'string' || length(preset.name.trim()) < 1 || length(preset.name.trim()) > 24 || /[\x00-\x1f]/.test(preset.name)) invalid('音色名称须为1–24字');
  return {schema: 'tablens.tone', version: 1, id: preset.id, name: preset.name.trim(), settings: validateSettings(preset.settings)};
}
async function prepareTone(preset) {
  const normalized = {...validateTone(preset), updatedAt: new Date().toISOString()};
  return {...normalized, revision: await digest(JSON.stringify(normalized, null, 2))};
}
const sortTones = items => items.map(item => item.preset).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id));
async function toneList(signal) {
  return transaction(['tones'], 'readonly', (tx, done, read) => {
    read(tx.objectStore('tones').getAll(), items => done({directory: TONE_DIRECTORY, presets: sortTones(items)}));
  }, signal);
}
async function toneSave(value, signal) {
  const preset = await prepareTone(value.preset);
  return transaction(['tones'], 'readwrite', (tx, done, read) => {
    const tones = tx.objectStore('tones');
    read(tones.get(preset.id), old => {
      if (old && old.preset.revision !== value.revision) conflict('音色已在其他窗口修改，请刷新音色库后重新操作');
      if (!old && value.revision != null) conflict('原音色已被删除，请另存为新音色');
      tones.put({id: preset.id, preset, previous: old ? old.preset : null});
      done({preset});
    });
  }, signal);
}
async function toneDelete(value, signal) {
  validateToneId(value.id);
  return transaction(['tones', 'trash'], 'readwrite', (tx, done, read) => {
    const tones = tx.objectStore('tones');
    read(tones.get(value.id), old => {
      if (!old) conflict('音色已被删除，请刷新音色库');
      if (old.preset.revision !== value.revision) conflict('音色已在其他窗口修改，请刷新音色库后重新操作');
      tx.objectStore('trash').add({id: crypto.randomUUID(), kind: 'tone', deletedAt: new Date().toISOString(), item: old});
      tones.delete(value.id);
      done({id: value.id});
    });
  }, signal);
}
async function toneMigrate(value, signal) {
  if (!Array.isArray(value.presets) || value.presets.length > 200) invalid('迁移音色数量无效');
  // Validate every item before writing any of them. A single transaction also
  // prevents an interrupted migration from leaving half of its new presets.
  const prepared = await Promise.all(value.presets.map(prepareTone));
  return transaction(['tones'], 'readwrite', (tx, done, read) => {
    const tones = tx.objectStore('tones');
    read(tones.getAll(), items => {
      const known = new Map(items.map(item => [item.id, item]));
      for (const preset of prepared) {
        if (known.has(preset.id)) continue;
        const item = {id: preset.id, preset, previous: null};
        known.set(item.id, item); tones.add(item);
      }
      done({directory: TONE_DIRECTORY, presets: sortTones([...known.values()])});
    });
  }, signal);
}

async function readBody(request) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type') || '')) throw new ApiError(415, '请使用JSON格式');
  const raw = await request.text();
  if (encoder.encode(raw).length > MAX_BODY_BYTES) throw new ApiError(413, '文件过大，请拆分乐谱后重试');
  let value;
  try { value = JSON.parse(raw); } catch { invalid('JSON格式无效'); }
  if (!object(value)) invalid('JSON数据须为对象');
  return value;
}

export async function localApiFetch(input, options) {
  try {
    const request = input instanceof Request ? new Request(input, options) : new Request(new URL(input, globalThis.location?.href || 'http://localhost/'), options);
    if (request.signal.aborted) throw request.signal.reason || new DOMException('请求已取消', 'AbortError');
    const url = new URL(request.url), path = url.pathname.replace(/\/+$/, '');
    if (url.origin !== globalThis.location?.origin) throw new ApiError(400, '浏览器本地接口只处理本站请求');
    const signal = request.signal;
    const posts = {'/api/library/save': scoreSave, '/api/library/delete': scoreDelete,
      '/api/tones/save': toneSave, '/api/tones/delete': toneDelete, '/api/tones/migrate': toneMigrate};
    if (posts[path]) {
      if (request.method !== 'POST') throw new ApiError(405, '此操作需要POST请求');
      return json(await posts[path](await readBody(request), signal));
    }
    if (request.method === 'GET') {
      if (path === '/api/samples') return json([]);
      if (path === '/api/library') return json(await scoreList(signal));
      if (path.startsWith('/api/library/')) return json(await scoreRead(decodeURIComponent(path.slice('/api/library/'.length)), signal));
      if (path === '/api/tones') return json(await toneList(signal));
    }
    if (['/api/library', '/api/tones', '/api/samples'].includes(path)) throw new ApiError(405, '不支持此请求方法');
    throw new ApiError(path.startsWith('/api/') ? 501 : 404, '网页版暂不提供此接口，请使用Agent生成的JSON文件导入');
  } catch (error) {
    if (error?.name === 'AbortError') throw error;
    const status = error.status || (error.name === 'QuotaExceededError' ? 507 : 500);
    const message = error.status ? error.message : error.name === 'QuotaExceededError'
      ? '浏览器存储空间不足，保存未完成；请导出乐谱备份并清理空间后重试'
      : '浏览器本地保存或读取失败，请检查是否允许此网站存储数据；未完成的保存不会覆盖原版本';
    return json({error: message}, status);
  }
}
