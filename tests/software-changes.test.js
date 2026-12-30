/* Software history: what a sync of one source changed in a device's software goes in its history (installed and removed
   by name, updates counted), each package keeps the day it was first seen, the first list starts it quietly, and a
   switch to the other source is one line. Lansweeper's push and Intune's apps both. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { diffSoftware, changeLine, putSoftware } from '../server/software-changes.js';
import { mergeRecords, recordsFromJson } from '../server/feed.js';
import { applyApps } from '../server/graph.js';

const d1 = new Date(2026, 10, 2, 10, 0), d2 = new Date(2026, 11, 30, 10, 0);

test('diff: installed, removed and updated; two versions of a name side by side', () => {
  const d = diffSoftware(
    [{ name: '7-Zip', version: '23' }, { name: 'Java 8', version: '401' }, { name: 'VC++', version: '2013' }, { name: 'VC++', version: '2015' }],
    [{ name: '7-Zip', version: '24' }, { name: 'Zoom', version: '6.2' }, { name: 'VC++', version: '2013' }, { name: 'VC++', version: '2015' }, { name: 'VC++', version: '2022' }]);
  assert.deepEqual(d.added.map(p => p.name + ' ' + p.version), ['Zoom 6.2', 'VC++ 2022']);
  assert.deepEqual(d.removed.map(p => p.name), ['Java 8']);
  assert.deepEqual(d.updated, [{ name: '7-Zip', from: '23', to: '24' }]);
  assert.equal(changeLine('Lansweeper', d), 'Lansweeper: software installed Zoom 6.2, VC++ 2022 · removed Java 8 401 · updated 7-Zip 23 → 24');
  const many = changeLine('Intune', { added: Array.from({ length: 8 }, (_, i) => ({ name: 'App' + i, version: '' })), removed: [], updated: [{ name: 'A' }, { name: 'B' }, { name: 'C' }] });
  assert.equal(many, 'Intune: software installed App0, App1, App2, App3, App4 and 3 more · updated A, B, C');
});

test('Lansweeper: the first list starts quietly; then changes are noted and new packages dated; an update keeps its day', () => {
  const o = { id: 'a', code: 'INV-1', type: 'notebook', name: 'ACMENB29', serial: 'S1', status: 'active', loc: '', ovr: {}, feed: { sys: 'Lansweeper', ref: '1' }, software: [{ name: 'Notes app', version: '1' }] };
  const s = { objs: [o], rels: [], users: [], policy: { software: true }, feedOn: true, locs: [], seq: 100, codeN: 0, types: {}, history: {} };
  const rec = sw => recordsFromJson([{ name: 'ACMENB29', ref: '1', serial: 'S1', assetType: 'Windows', software: sw }]);
  mergeRecords(s, rec([{ name: '7-Zip', version: '23' }, { name: 'Chrome', version: '158' }]), d1, []);
  assert.deepEqual(o.swBase, { src: 'Lansweeper', at: '2026-11-02' });
  assert.ok(!(s.history.a || []).some(h => /software/i.test(h.msg)), 'nothing noted for the first list');
  assert.ok(o.software.every(p => !p.since), 'what was there is dated by swBase');
  mergeRecords(s, rec([{ name: '7-Zip', version: '24' }, { name: 'Zoom', version: '6.2' }]), d2, []);
  assert.match(s.history.a[0].msg, /^Lansweeper: software installed Zoom 6\.2 · removed Chrome 158 · updated 7-Zip 23 → 24$/);
  assert.deepEqual(o.software.map(p => [p.name, p.since || '']), [['Notes app', ''], ['7-Zip', ''], ['Zoom', '2026-12-30']], 'hand-typed kept; an update keeps its day');
  const lines = s.history.a.length;
  mergeRecords(s, rec([{ name: '7-Zip', version: '24' }, { name: 'Zoom', version: '6.2' }]), d2, []);
  assert.equal(s.history.a.length, lines, 'an unchanged push notes nothing');
});

test('Intune: the same, and Lansweeper taking over is one line', () => {
  const o = { id: 'b', code: 'INV-2', type: 'notebook', name: 'ACMENB30', status: 'active', loc: '', ovr: {}, feed: null, graph: { intuneId: 'i1' } };
  const s = { objs: [o], rels: [], users: [], policy: { software: true }, feedOn: true, locs: [], seq: 100, codeN: 0, types: {}, history: {} };
  const apps = list => new Map([['i1', { apps: list.map(([displayName, version]) => ({ displayName, version })) }]]);
  applyApps(s, apps([['Zoom', '6.1'], ['Teams', '2']]), d1);
  assert.deepEqual(o.swBase, { src: 'Intune', at: '2026-11-02' });
  applyApps(s, apps([['Zoom', '6.2'], ['AnyDesk', '9']]), d2);
  assert.equal(s.history.b[0].msg, 'Intune: software installed AnyDesk 9 · removed Teams 2 · updated Zoom 6.1 → 6.2');
  o.feed = { sys: 'Lansweeper', ref: '2' }; o.serial = 'S2';
  mergeRecords(s, recordsFromJson([{ name: 'ACMENB30', ref: '2', serial: 'S2', assetType: 'Windows', software: [{ name: 'Zoom Workplace', version: '6.2.1' }] }]), d2, []);
  assert.equal(s.history.b[0].msg, 'Software now from Lansweeper (1 package), no longer from Intune');
  assert.deepEqual(o.swBase, { src: 'Lansweeper', at: '2026-12-30' });
  assert.deepEqual(o.software.map(p => p.src), ['Lansweeper']);
});

test('putSoftware leaves a device without packages without a start', () => {
  const o = { id: 'c' }, s = { history: {} };
  assert.equal(putSoftware(s, o, 'Intune', [], [], 't', d1), false);
  assert.equal(o.swBase, undefined);
});

test('after the upgrade: software from before gets its start at once and its first change is noted; an empty scan changes nothing; a package removed by hand is not installed again; software lines are held to 50', async () => {
  const { SOFTWARE_LINES_KEEP } = await import('../server/software-changes.js');
  const o = { id: 'u', software: [{ name: 'A', version: '1', src: 'Lansweeper' }, { name: 'B', version: '1', src: 'Lansweeper' }] }, s = { history: {} };
  assert.equal(putSoftware(s, o, 'Lansweeper', [{ name: 'A', version: '1' }, { name: 'B', version: '1' }], [], 't', d1), true, 'the start is saved even unchanged');
  assert.deepEqual(o.swBase, { src: 'Lansweeper', at: '2026-11-02' });
  assert.equal(s.history.u, undefined, 'no empty history');
  const o2 = { id: 'v', software: [{ name: 'A', version: '1', src: 'Lansweeper' }] }, s2 = { history: {} };
  putSoftware(s2, o2, 'Lansweeper', [{ name: 'A', version: '1' }, { name: 'C', version: '2' }], [], 't', d1);
  assert.equal(s2.history.v[0].msg, 'Lansweeper: software installed C 2');
  assert.equal(o2.software.find(p => p.name === 'C').since, '2026-11-02');
  assert.equal(putSoftware(s2, o2, 'Lansweeper', [], [], 't', d2), false, 'an empty scan');
  assert.equal(o2.software.length, 2);
  o2.software = o2.software.filter(p => p.name !== 'C'); s2.history.v.unshift({ t: 'x', msg: 'Software removed: C' });
  putSoftware(s2, o2, 'Lansweeper', [{ name: 'A', version: '1' }, { name: 'C', version: '2' }], [], 't', d2);
  assert.equal(s2.history.v[0].msg, 'Software removed: C', 'the source still has it: no line');
  for (let i = 0; i < 60; i++) putSoftware(s2, o2, 'Lansweeper', [{ name: 'A', version: String(i + 2) }, { name: 'C', version: '2' }], [], 't', d2);
  s2.history.v.push({ t: 'old', msg: 'Accepted into the inventory' });
  putSoftware(s2, o2, 'Lansweeper', [{ name: 'A', version: '99' }, { name: 'C', version: '2' }], [], 't', d2);
  assert.equal(s2.history.v.filter(h => /software/.test(h.msg)).length, SOFTWARE_LINES_KEEP);
  assert.ok(s2.history.v.some(h => h.msg === 'Accepted into the inventory'), 'the rest stays');
});

test('a history entry keeps a software list only in its shape', async () => {
  const { checkState } = await import('../server/state.js');
  const s = { objs: [{ id: 'a', code: 'INV-a', type: 'pc', name: 'A', status: 'active', loc: '', ovr: {} }], rels: [], users: [], locs: [], types: {}, history: {} };
  const ok = sw => { s.history = { a: [{ t: '01.11.2026 10:00', msg: 'Lansweeper: software installed B 1', sw }] }; try { checkState(s, { size: false }); return true; } catch (e) { if (/history/.test(e.message)) return false; throw e; } };
  assert.equal(ok({ a: [['B', '1']], r: [], u: [['C', '1', '2']] }), true);
  assert.equal(ok({ a: [['B']] }), false, 'a pair');
  assert.equal(ok({ a: [['B', 1]] }), false, 'strings');
  assert.equal(ok({ x: [] }), false, 'only a, r, u');
  assert.equal(ok({ a: Array.from({ length: 101 }, (_, i) => ['P' + i, '1']) }), false, 'at most 100');
  assert.equal(ok({ a: [['x'.repeat(201), '1']] }), false, 'a short name');
});
