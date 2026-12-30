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
  assert.equal(changeLine('Lansweeper', d), 'Software (Lansweeper): installed Zoom 6.2, VC++ 2022 · removed Java 8 401 · updated 7-Zip 23 → 24');
  const many = changeLine('Intune', { added: Array.from({ length: 8 }, (_, i) => ({ name: 'App' + i, version: '' })), removed: [], updated: [{}, {}, {}] });
  assert.equal(many, 'Software (Intune): installed App0, App1, App2, App3, App4 and 3 more · 3 updated');
});

test('Lansweeper: the first list starts quietly; then changes are noted and new packages dated; an update keeps its day', () => {
  const o = { id: 'a', code: 'INV-1', type: 'notebook', name: 'ACMENB29', serial: 'S1', status: 'active', loc: '', ovr: {}, feed: { sys: 'Lansweeper', ref: '1' }, software: [{ name: 'Notes app', version: '1' }] };
  const s = { objs: [o], rels: [], users: [], policy: { software: true }, feedOn: true, locs: [], seq: 100, codeN: 0, types: {}, history: {} };
  const rec = sw => recordsFromJson([{ name: 'ACMENB29', ref: '1', serial: 'S1', assetType: 'Windows', software: sw }]);
  mergeRecords(s, rec([{ name: '7-Zip', version: '23' }, { name: 'Chrome', version: '158' }]), d1, []);
  assert.deepEqual(o.swBase, { src: 'Lansweeper', at: '2026-11-02' });
  assert.ok(!(s.history.a || []).some(h => /^Software/.test(h.msg)), 'nothing noted for the first list');
  assert.ok(o.software.every(p => !p.since), 'what was there is dated by swBase');
  mergeRecords(s, rec([{ name: '7-Zip', version: '24' }, { name: 'Zoom', version: '6.2' }]), d2, []);
  assert.match(s.history.a[0].msg, /^Software \(Lansweeper\): installed Zoom 6\.2 · removed Chrome 158 · updated 7-Zip 23 → 24$/);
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
  assert.equal(s.history.b[0].msg, 'Software (Intune): installed AnyDesk 9 · removed Teams 2 · updated Zoom 6.1 → 6.2');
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
