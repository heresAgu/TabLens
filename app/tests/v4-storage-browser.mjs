// Uses generated scores and an isolated browser profile; no personal library.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

const base = (process.env.TABLENS_TEST_URL || 'http://127.0.0.1:8765').replace(/\/$/, '');
const browser = await chromium.launch({headless: true, executablePath: process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe'});
const context = await browser.newContext();
const errors = [], apiNetwork = [];
await context.route('**/v4-storage-probe.html', route => route.fulfill({contentType: 'text/html', body: '<!doctype html><html data-web-edition="v4" data-interface="next" data-edition="studio"><title>V4 storage test</title></html>'}));
await context.route('**/desktop-storage-probe.html', route => route.fulfill({contentType: 'text/html', body: '<!doctype html><html><title>Desktop API test</title></html>'}));
await context.route('**/api/**', route => {
  apiNetwork.push(route.request().url());
  return route.fulfill({contentType: 'application/json', body: '[{"id":"desktop-server"}]'});
});
const page=await context.newPage();
page.on('pageerror', error => errors.push(error.stack));
const tab = await context.newPage();
tab.on('pageerror', error => errors.push(error.stack));
const initialize = async target => {
  await target.goto(base + '/v4-storage-probe.html');
  await target.evaluate(async () => {
    const api = await import('/v4/local-api.js');
    window.localApi = api.localApiFetch;
    window.libraryDB = api.LOCAL_API_DATABASE_NAME;
  });
};
const call = (target, path, value, extra = {}) => target.evaluate(async ({path, value, extra}) => {
  const response = await window.localApi(path, value === undefined ? extra : {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(value), ...extra
  });
  return {status: response.status, ok: response.ok, body: await response.json(), contentType: response.headers.get('Content-Type')};
}, {path, value, extra});
const get = (path, target = page) => call(target, path);
const post = (path, value, target = page) => call(target, path, value);
const score = (id = 'v4-fixture', title = '同名练习') => ({
  schema: 'tablens.score', version: 1, id, title, tempo: 96, instrument: 'synth',
  sources: [{id: 'source', width: 1, height: 1, name: 'generated.png',
    dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg=='}],
  measures: [{id: 'm1', number: 1, source: {pageId: 'source', box: [0, 0, 1, 1]}, events: [
    {id: 'e1', duration: '1/4', kind: 'notes', notes: [{id: 'n1', string: 2, fret: 7, vibrato: {depth: 20}}]}
  ]}]
});
const tone = (id = 'saved:test', name = '歌曲音色') => ({id, name, settings: {
  engine: 'studio-v1', style: 'clean', source: 'electric-tele', drive: 32, brightness: 50,
  ampEnabled: true, cabinet: 'british', level: 100, tone: {bass: 48, middle: 50, treble: 52, presence: 45},
  chorus: {enabled: false, mix: 16, rateHz: .8, depth: 45},
  delay: {enabled: false, timeMs: 310, feedback: 24, mix: 12}, reverb: {enabled: true, mix: 5}
}});
const stored = (store, key) => page.evaluate(({store, key}) => new Promise((resolve, reject) => {
  const open = indexedDB.open(window.libraryDB);
  open.onerror = () => reject(open.error);
  open.onsuccess = () => {
    const db = open.result, tx = db.transaction(store), request = key === undefined ? tx.objectStore(store).getAll() : tx.objectStore(store).get(key);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    tx.oncomplete = () => db.close();
  };
}), {store, key});

try {
  await Promise.all([initialize(page), initialize(tab)]);
  assert.deepEqual((await get('/api/samples')).body, []);
  assert.deepEqual((await get('/api/library')).body.records, []);
  assert.deepEqual((await get('/api/tones')).body.presets, []);
  const original = score(); original.libraryRecord = {privateMetadata: 'must not save'};
  const first = await post('/api/library/save', {score: original});
  assert.equal(first.status, 200); assert.match(first.contentType, /application\/json/);
  let record = first.body.record;
  assert.equal(record.id, createHash('sha256').update(original.id).digest('hex').slice(0, 24));
  assert.match(record.revision, /^[a-f0-9]{64}$/);
  assert.equal(record.filename, '同名练习.tablens.json');
  assert.equal(record.measures, 1); assert.equal(record.notes, 1);
  const read = await get(`/api/library/${record.id}`);
  const cleanScore = {...original}; delete cleanScore.libraryRecord;
  assert.deepEqual(read.body.score, cleanScore, 'original data URL and musical fields survive intact');
  assert.deepEqual(read.body.record, record);
  assert.equal((await get('/api/library')).body.records[0].filenameKey, undefined, 'internal filename index never leaks');
  assert.equal((await post('/api/library/save', {score: original})).status, 409, 'existing score needs revision');
  assert.equal((await post('/api/library/save', {score: original, recordId: 'f'.repeat(24)})).status, 400);

  // Two genuine connections in the same browser profile race on one revision.
  const competing = await Promise.all([
    post('/api/library/save', {score: {...original, title: '第一标签页'}, recordId: record.id, revision: record.revision}),
    post('/api/library/save', {score: {...original, title: '第二标签页'}, recordId: record.id, revision: record.revision}, tab)
  ]);
  assert.deepEqual(competing.map(result => result.status).sort(), [200, 409]);
  const winner = competing.find(result => result.ok).body.record;
  assert.equal(winner.filename, record.filename, 'renaming keeps the saved filename');
  assert.equal((await stored('scores', record.id)).previous.record.revision, record.revision);
  assert.equal((await post('/api/library/delete', {recordId: record.id, revision: record.revision})).status, 409);
  record = winner;

  const names = await Promise.all([
    post('/api/library/save', {score: score('filename-a')}),
    post('/api/library/save', {score: score('filename-b')}, tab)
  ]);
  assert.deepEqual(names.map(result => result.status), [200, 200]);
  assert.equal(new Set(names.map(result => result.body.record.filename)).size, 2, 'concurrent same titles receive different filenames');
  assert.ok(names.some(result => result.body.record.filename === '同名练习 (2).tablens.json'));
  assert.ok(names.some(result => result.body.record.filename === '同名练习 (3).tablens.json'));
  const creationRace = await Promise.all([
    post('/api/library/save', {score: score('new-race', '新建竞争')}),
    post('/api/library/save', {score: score('new-race', '新建竞争')}, tab)
  ]);
  assert.deepEqual(creationRace.map(result => result.status).sort(), [200, 409]);

  // Simulate storage failure inside a write transaction: no metadata success or
  // new revision can be committed while a large score write has failed.
  await page.evaluate(() => {
    window.originalIDBPut = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      // The score write has already been queued. Failing the metadata write
      // must roll the entire transaction back, including that first write.
      if (this.name === 'scoreRecords') throw new DOMException('Test full disk', 'QuotaExceededError');
      return window.originalIDBPut.apply(this, args);
    };
  });
  const failed = await post('/api/library/save', {score: {...original, title: '不应保存'}, recordId: record.id, revision: record.revision});
  assert.equal(failed.status, 507); assert.match(failed.body.error, /保存未完成/);
  await page.evaluate(() => { IDBObjectStore.prototype.put = window.originalIDBPut; delete window.originalIDBPut; });
  assert.equal((await get(`/api/library/${record.id}`)).body.record.revision, record.revision);
  assert.equal((await get('/api/library')).body.records.find(item => item.id === record.id).revision, record.revision);
  const finalSave = await post('/api/library/save', {score: {...original, title: '第三次保存'}, recordId: record.id, revision: record.revision});
  const savedItem = await stored('scores', record.id);
  assert.equal(savedItem.previous.record.revision, record.revision);
  assert.equal(savedItem.previous.previous, undefined, 'keep one previous version, never a growing backup chain');
  record = finalSave.body.record;
  await page.reload(); await page.evaluate(async () => {
    const module = await import('/v4/local-api.js'); window.localApi = module.localApiFetch; window.libraryDB = module.LOCAL_API_DATABASE_NAME;
  });
  assert.equal((await get(`/api/library/${record.id}`)).body.record.title, '第三次保存', 'saved library survives reload');
  const deleted = await post('/api/library/delete', {recordId: record.id, revision: record.revision});
  assert.equal(deleted.status, 200); assert.equal(deleted.body.scoreId, original.id);
  assert.equal((await get(`/api/library/${record.id}`)).status, 404);
  assert.ok((await stored('trash')).some(item => item.kind === 'score' && item.item.score.id === original.id && item.item.previous));
  assert.equal((await post('/api/library/save', {score: original, recordId: record.id, revision: record.revision})).status, 409, 'deleted saved target cannot be recreated accidentally');

  // Backend-equivalent tone validation, immutable factory IDs and migrations.
  assert.equal((await post('/api/tones/save', {preset: tone('builtin:clean')})).status, 400);
  assert.equal((await post('/api/tones/save', {preset: {...tone(), name: 'x'.repeat(25)}})).status, 400);
  const invalidTone = tone(); invalidTone.settings.delay.mix = 31;
  assert.equal((await post('/api/tones/save', {preset: invalidTone})).status, 400);
  const unknown = tone(); unknown.settings.apiKey = 'test';
  assert.equal((await post('/api/tones/save', {preset: unknown})).status, 400);
  let preset = (await post('/api/tones/save', {preset: tone()})).body.preset;
  assert.match(preset.revision, /^[a-f0-9]{64}$/);
  const toneRace = await Promise.all([
    post('/api/tones/save', {preset: {...preset, name: '音色甲'}, revision: preset.revision}),
    post('/api/tones/save', {preset: {...preset, name: '音色乙'}, revision: preset.revision}, tab)
  ]);
  assert.deepEqual(toneRace.map(result => result.status).sort(), [200, 409]);
  const toneWinner = toneRace.find(result => result.ok).body.preset;
  assert.equal((await post('/api/tones/delete', {id: preset.id, revision: preset.revision})).status, 409);
  const migration = await post('/api/tones/migrate', {presets: [tone(), tone('saved:migrated', '迁移音色'), tone('saved:migrated', '重复项')]});
  assert.equal(migration.status, 200);
  assert.equal(migration.body.presets.find(item => item.id === preset.id).revision, toneWinner.revision, 'migration never overwrites a newer saved preset');
  assert.equal(migration.body.presets.find(item => item.id === 'saved:migrated').name, '迁移音色');
  const beforeInvalid = (await get('/api/tones')).body.presets;
  assert.equal((await post('/api/tones/migrate', {presets: [tone('saved:not-partial'), tone('builtin:wrong')]})).status, 400);
  assert.deepEqual((await get('/api/tones')).body.presets, beforeInvalid, 'invalid migration is all-or-nothing');
  assert.equal((await post('/api/tones/delete', {id: preset.id, revision: toneWinner.revision})).status, 200);
  assert.ok((await stored('trash')).some(item => item.kind === 'tone' && item.item.preset.id === preset.id));
  assert.equal((await post('/api/tones/save', {preset: tone(), revision: toneWinner.revision})).status, 409);

  const malformedScore = score('invalid-score'); malformedScore.measures[0].events[0].notes[0].string = 7;
  assert.equal((await post('/api/library/save', {score: malformedScore})).status, 400);
  assert.equal((await call(page, '/api/library/save', undefined, {method: 'POST', body: '{}'})).status, 415);
  assert.equal((await get('/api/recognition')).status, 501);
  assert.equal(await page.evaluate(async () => {
    const response = await window.localApi(new Request(new URL('/api/samples', location.href)));
    return response.status;
  }), 200);
  assert.equal(await page.evaluate(async () => {
    const abort = new AbortController(); abort.abort();
    try { await window.localApi('/api/samples', {signal: abort.signal}); return 'not aborted'; }
    catch (error) { return error.name; }
  }), 'AbortError');
  assert.deepEqual(apiNetwork, [], 'browser API never sends an HTTP request');

  const platform = await page.evaluate(async () => {
    const {platformFetch} = await import('/platform-api.js');
    return await (await platformFetch('/api/samples')).json();
  });
  assert.deepEqual(platform, []);
  assert.deepEqual(apiNetwork, []);
  const desktop = await context.newPage();
  await desktop.goto(base + '/desktop-storage-probe.html');
  assert.deepEqual(await desktop.evaluate(async () => {
    const {platformFetch} = await import('/platform-api.js');
    return await (await platformFetch('/api/samples')).json();
  }), [{id: 'desktop-server'}], 'non-V4 editions still call the existing server');
  assert.equal(apiNetwork.length, 1);
  assert.deepEqual(errors, []);
  console.log('PASS: V4 browser library persistence, original image round-trip, optimistic cross-tab revisions, atomic failures, filename collisions, one backup/trash, strict tones/migrations and desktop API isolation.');
} finally { await browser.close(); }
