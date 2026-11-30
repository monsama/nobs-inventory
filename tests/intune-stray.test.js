/* A record Intune has not named yet ("user_Windows_date_time", no serial number): it never goes straight into the
   inventory, and once Intune names it, it is matched to the device it is, or becomes that device. A stray added before
   (this rule came later) is merged into the device it turns out to be. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyGraph, intakeFromGraph } from '../server/graph.js';
import { settleWaiting } from '../server/settle.js';
import { isIntuneTempName } from '../public/js/serials.js';

const NOW = new Date('2026-11-30T10:00:00Z'), TEMP = 'leuthardts_Windows_11/26/2026_11:22 AM';
const rec = over => ({ graphId: 'm9', intuneId: 'm9', aadId: 'a9', name: TEMP, serial: '', join: 'Entra joined', managed: 'Intune', intune: true, enrolled: '2026-11-26T10:22:00Z',
  lastSync: '2026-11-30T09:00:00Z', lastCheckIn: '2026-11-30T09:00:00Z', lastSignIn: '', compliance: 'compliant', encrypted: '', owner: 'leuthardts@example.org', ownerName: 'Leuthardt Sandro',
  os: '', platform: 'Windows', model: '', mac: '', ram: '', disk: '', ...over });
const laptop = () => ({ id: 'o1', code: 'INV-2237', type: 'notebook', name: 'ARGONB37', serial: 'MP2TRL49', model: 'LENOVO 22AR', status: 'active', loc: 'Bern / IT', uid: 'u1', user: 'Leuthardt Sandro' });
const state = (objs, extra = {}) => ({ objs, rels: [], history: {}, users: [], intake: { graph: 'direct' }, contracts: [], ...extra });

test('the placeholder name is told apart', () => {
  for (const n of [TEMP, 'anna_iPhone_3/4/2026_9:05 PM', 'x.y_AndroidEnterprise_12/31/2025_23:59', 'b_MacMDM_2026-11-26_11:22']) assert.ok(isIntuneTempName(n), n);
  for (const n of ['ARGONB37', 'PC_Windows_old', 'leuthardts_Windows', '']) assert.ok(!isIntuneTempName(n), n);
});

test('a record Intune has not named waits, even when new devices go straight in', () => {
  const s = state([laptop()]);
  applyGraph(s, [rec()], NOW);
  const got = intakeFromGraph(s, NOW);
  assert.deepEqual(got, { direct: 0, review: 1 });
  const p = s.objs.find(o => o.name === TEMP);
  assert.ok(p.review, 'pending'); assert.equal(p.graph.intuneId, 'm9'); assert.equal(p.graph.aadId, 'a9');
  assert.equal(settleWaiting(s, '2026-11-30 11:00', NOW), 0, 'not added by itself');
  assert.ok(s.objs.find(o => o.name === TEMP).review);
  // the next sync: Intune names it, the laptop the inventory has; the waiting one goes into it
  applyGraph(s, [rec({ name: 'ARGONB37', serial: 'MP2TRL49', model: 'LENOVO 22AR' })], NOW);
  assert.equal(s.objs.length, 1);
  assert.equal(s.objs[0].graph.intuneId, 'm9');
  assert.match(s.history.o1[0].msg, /merged in: Intune's record of this device/);
});

test('a waiting one that turns out to be a new machine takes its name and serial number', () => {
  const s = state([laptop()]);
  applyGraph(s, [rec()], NOW); intakeFromGraph(s, NOW);
  applyGraph(s, [rec({ name: 'ARGONB99', serial: 'NEW-1' })], NOW);
  const p = s.objs.find(o => o.id !== 'o1');
  assert.equal(p.name, 'ARGONB99'); assert.equal(p.serial, 'NEW-1'); assert.ok(p.review, 'still waits to be added');
  assert.match(s.history[p.id][0].msg + s.history[p.id][1].msg, /Name changed from .* to ARGONB99/);
});

test('a stray added before is merged into the device it is: relations, contract and typed fields go along', () => {
  const stray = { id: 'o2', code: 'INV-2238', type: 'other', name: TEMP, serial: '', status: 'active', loc: '', uid: 'u1', user: 'Leuthardt Sandro', notes: 'Dock on desk 4',
    graph: { id: 'm9', added: true, gone: '2026-11-28 08:00' }, added: '2026-11-26T11:30:00Z' };
  const s = state([laptop(), stray, { id: 'mon', code: 'INV-1', type: 'monitor', name: 'MON-1', status: 'active' }],
    { rels: [{ id: 'r1', from: 'mon', to: 'o2', kind: 'attached' }], contracts: [{ id: 'c1', name: 'Leasing', devices: ['o2'] }],
      history: { o2: [{ t: '2026-11-26 11:30', msg: 'Added from Microsoft Graph by the Microsoft Graph sync' }] } });
  const counts = applyGraph(s, [rec({ name: 'ARGONB37', serial: 'MP2TRL49' })], NOW);
  assert.equal(counts.strays, 1);
  assert.deepEqual(s.objs.map(o => o.id), ['o1', 'mon']);
  const t = s.objs[0];
  assert.equal(t.notes, 'Dock on desk 4'); assert.equal(t.loc, 'Bern / IT', 'its own location kept');
  assert.deepEqual(s.rels.map(r => [r.from, r.to]), [['mon', 'o1']]);
  assert.deepEqual(s.contracts[0].devices, ['o1']);
  assert.equal(s.history.o2, undefined);
  assert.ok(s.history.o1.some(h => /Added from Microsoft Graph/.test(h.msg)), 'its history went along');
});

test('a stray with another serial number is another machine', () => {
  const s = state([laptop(), { id: 'o2', code: 'INV-2238', type: 'pc', name: TEMP, serial: 'X1', status: 'active', graph: { id: 'm9', added: true } }]);
  applyGraph(s, [rec({ name: 'ARGONB37', serial: 'MP2TRL49' })], NOW);
  assert.equal(s.objs.length, 2);
});

test('a device Lansweeper took over is never treated as a stray', () => {
  const s = state([laptop(), { id: 'o2', code: 'INV-2238', type: 'pc', name: TEMP, serial: '', status: 'active', feed: { id: 'ls1' }, graph: { id: 'm9', added: true } }]);
  applyGraph(s, [rec({ name: 'ARGONB37', serial: 'MP2TRL49' })], NOW);
  assert.equal(s.objs.length, 2);
});

test('a placeholder that brings a serial number first still waits, and is named later', () => {
  const s = state([laptop()]);
  applyGraph(s, [rec()], NOW); intakeFromGraph(s, NOW);
  applyGraph(s, [rec({ serial: 'NEW-1' })], NOW);
  assert.equal(settleWaiting(s, '2026-11-30 11:00', NOW), 0, 'not added under the placeholder');
  applyGraph(s, [rec({ name: 'PC-9', serial: 'NEW-1' })], NOW);
  const p = s.objs.find(o => o.id !== 'o1');
  assert.deepEqual([p.name, p.serial], ['PC-9', 'NEW-1']);
  assert.equal(settleWaiting(s, '2026-11-30 11:00', NOW), 1, 'added once named');
});

test('a placeholder record that fits two devices stays on its stray, not marked gone', () => {
  const stray = { id: 'o2', code: 'INV-2238', type: 'other', name: TEMP, serial: '', status: 'active', graph: { id: 'm9', added: true } };
  const s = state([{ id: 'a', name: 'PC-1', status: 'active' }, { id: 'b', name: 'PC-1', status: 'active' }, stray]);
  applyGraph(s, [rec({ name: 'PC-1' })], NOW);
  const o2 = s.objs.find(o => o.id === 'o2');
  assert.ok(!o2.graph.gone); assert.equal(o2.name, TEMP, 'not renamed to a name two devices have');
});

test('two records of one stray in a sync: both go with the device it is merged into, in either order', () => {
  for (const order of [0, 1]) {
    const stray = { id: 'o2', code: 'INV-2238', type: 'other', name: TEMP, serial: '', status: 'active', graph: { id: 'm9', added: true, aadId: 'a9' } };
    const s = state([laptop(), stray]);
    const recs = [rec({ graphId: 'old', intuneId: 'old', lastCheckIn: '2026-11-20T09:00:00Z', lastSync: '2026-11-20T09:00:00Z' }), rec({ name: 'ARGONB37', serial: 'MP2TRL49' })];
    applyGraph(s, order ? recs.reverse() : recs, NOW);
    assert.deepEqual(s.objs.map(o => o.id), ['o1'], 'order ' + order);
    assert.deepEqual(Object.keys(s.history), ['o1'], 'no history left for the stray, order ' + order);
    assert.equal((s.graphUnmatched || []).length, 0, 'nothing offered again, order ' + order);
  }
});
