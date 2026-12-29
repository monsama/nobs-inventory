import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeRecords, recordsFromJson } from '../server/feed.js';

/* Which device a Lansweeper record goes to, and what the sync may change there. */
const base = (objs, rels = []) => ({ objs, rels, users: [], policy: { ip: true, links: true }, feedOn: true, intake: 'direct',
  locs: [], seq: 100, codeN: 10, rseq: 0, types: {}, history: {} });
const dev = (id, name, more = {}) => ({ id, code: 'INV-' + id, type: 'pc', name, status: 'active', loc: '', ovr: {}, feed: { sys: 'Lansweeper', ref: 'x' + id }, ...more });
const now = new Date(2026, 10, 8, 10, 0);
const push = (s, recs) => mergeRecords(s, recordsFromJson(recs), now, []);
const ip = (s, id) => s.objs.find(o => o.id === id).ip;

test('a retired device is never changed by the sync', () => {
  const s = base([dev('r', 'OLD-PC', { status: 'retired', serial: 'S1', ip: '10.0.0.1', type: 'other' })]);
  push(s, [{ name: 'OLD-PC', serial: 'S1', ip: '10.0.0.9', assetType: 'Windows' }]);
  const o = s.objs.find(x => x.id === 'r');
  assert.deepEqual([o.ip, o.type], ['10.0.0.1', 'other']);
  assert.equal(s.objs.length, 1, 'nothing new is made for it either');
});

test('a retired device does not block the one in use with its name; two in use with one serial are told apart by name', () => {
  let s = base([dev('r', 'PRN-1', { status: 'retired', feed: null }), dev('a', 'PRN-1', { feed: null })]);
  push(s, [{ name: 'PRN-1', ip: '10.0.0.5' }]);
  assert.equal(ip(s, 'a'), '10.0.0.5', 'the active namesake is not updated');
  s = base([dev('a', 'PC-A', { serial: 'S', feed: null }), dev('b', 'PC-B', { serial: 'S', feed: null })]);
  push(s, [{ name: 'PC-B', serial: 'S', ip: '10.0.0.7' }]);
  assert.deepEqual([ip(s, 'a'), ip(s, 'b')], [undefined, '10.0.0.7']);
});

test('Lansweeper\'s asset id finds a renamed device, or one with a new serial number', () => {
  const s = base([dev('a', 'PC-OLD', { feed: { sys: 'Lansweeper', ref: '77' } }), dev('b', 'PC-2', { serial: 'OLD', feed: { sys: 'Lansweeper', ref: '78' } })]);
  push(s, [{ name: 'PC-NEW', ref: '77', ip: '10.0.0.3' }, { name: 'PC-2', serial: 'NEWBOARD', ref: '78', ip: '10.0.0.4' }]);
  assert.equal(s.objs.length, 2, 'a second device was made');
  assert.deepEqual([ip(s, 'a'), ip(s, 'b')], ['10.0.0.3', '10.0.0.4']);
});

test('a record merged into a device as the same device updates that device, not nothing', () => {
  const rec = dev('m', 'PC-1', { serial: 'Y', excluded: true, review: { src: 'lansweeper', merged: 't', ignored: 'x' }, feed: { sys: 'Lansweeper', ref: 'r9' } });
  const s = base([dev('t', 'PC-1', { serial: 'X', feed: { sys: 'Lansweeper', ref: 'r1' } }), rec]);
  push(s, [{ name: 'PC-1', serial: 'Y', ref: 'r9', ip: '10.0.0.8' }]);
  assert.equal(ip(s, 't'), '10.0.0.8');
});

test('a device and a record merged into it, both still in Lansweeper: the one scanned last updates it, with no flip-flop', () => {
  const rec = dev('m', 'PC-NEW', { serial: 'Y', excluded: true, review: { src: 'lansweeper', merged: 't', ignored: 'x' }, feed: { sys: 'Lansweeper', ref: 'r9' } });
  const s = base([dev('t', 'PC-OLD', { serial: 'X', feed: { sys: 'Lansweeper', ref: 'r1' } }), rec]);
  const recs = (oldDay, newDay) => [{ name: 'PC-OLD', serial: 'X', ref: 'r1', ip: '10.0.0.1', scanned: oldDay }, { name: 'PC-NEW', serial: 'Y', ref: 'r9', ip: '10.0.0.2', scanned: newDay }];
  for (let i = 0; i < 3; i++) push(s, recs('2026-10-01', '2026-11-07'));
  assert.equal(ip(s, 't'), '10.0.0.2');
  assert.ok(!(s.history.t || []).some(h => /10\.0\.0\.1/.test(h.msg)), 'never set to the older record\'s address');
  push(s, recs('2026-11-08', '2026-11-07'));
  assert.equal(ip(s, 't'), '10.0.0.1', 'the own record scanned later wins');
});

test('links from Lansweeper follow the relation rule: one host, never a retired one', () => {
  const pcA = dev('a', 'PC-A', { feed: { sys: 'Lansweeper', ref: '1' } }), pcB = dev('b', 'PC-B', { feed: { sys: 'Lansweeper', ref: '2' } });
  const mon = dev('m', 'MON', { type: 'monitor', feed: { sys: 'Lansweeper', ref: '3' } });
  const old = dev('o', 'PC-OLD', { status: 'retired', feed: { sys: 'Lansweeper', ref: '4' } });
  /* attached to A by hand; Lansweeper says B: the hand-made link stays, no second host */
  let s = base([pcA, pcB, { ...mon }], [{ id: 'h', from: 'm', to: 'a', kind: 'attached', port: null, vlan: null }]);
  push(s, [{ name: 'MON', ref: '3', links: [{ kind: 'attached', ref: '2' }] }]);
  assert.deepEqual(s.rels.filter(r => r.from === 'm').map(r => r.to), ['a']);
  /* one Lansweeper made moves with Lansweeper */
  s = base([pcA, pcB, { ...mon }], [{ id: 'l', from: 'm', to: 'a', kind: 'attached', port: null, vlan: null, src: 'Lansweeper' }]);
  push(s, [{ name: 'MON', ref: '3', links: [{ kind: 'attached', ref: '2' }] }]);
  assert.deepEqual(s.rels.filter(r => r.from === 'm').map(r => r.to), ['b']);
  /* never onto a retired computer */
  s = base([old, { ...mon }]);
  push(s, [{ name: 'MON', ref: '3', links: [{ kind: 'attached', ref: '4' }] }]);
  assert.equal(s.rels.length, 0);
});

test('a field sent as an object or list is left empty', () => {
  const [r] = recordsFromJson([{ name: { a: 1 }, serial: ['x'], ip: '10.0.0.1' }]);
  assert.deepEqual([r.name, r.serial, r.ip], ['', '', '10.0.0.1']);
});

test('a gateway outside the network of the device\'s address is left out, and one stored that way is cleared', () => {
  const s = base([dev('a', 'PC-A', { ip: '172.21.103.40', gateway: '192.168.179.1', src: { gateway: 'ls' } })]);
  s.subnets = [{ name: 'Office', cidr: '172.21.103.0/24', gateway: '172.21.103.2', dns: [], ranges: [], types: [] }];
  s.policy.gateway = true;
  push(s, [{ name: 'PC-A', ref: 'xa', ip: '172.21.103.40', gateway: '192.168.179.1' }]);
  assert.equal(s.objs[0].gateway, undefined, 'the device takes its subnet\'s gateway');
  /* by its own mask, without a listed subnet; one inside the network is kept */
  const t = base([dev('b', 'PC-B', {})]); t.policy.gateway = true;
  push(t, [{ name: 'PC-B', ref: 'xb', ip: '10.1.2.3', mask: '255.255.255.0', gateway: '10.9.9.1' }]);
  assert.equal(t.objs[0].gateway, undefined);
  push(t, [{ name: 'PC-B', ref: 'xb', ip: '10.1.2.3', mask: '255.255.255.0', gateway: '10.1.2.1' }]);
  assert.equal(t.objs[0].gateway, '10.1.2.1');
});

test('a record named only by an IP address never goes to a retired device by its name; the same asset stays retired', () => {
  const s = base([dev('r', '10.0.0.57', { status: 'retired', type: 'other', feed: { sys: 'Lansweeper', ref: '57' } })]);
  /* the same Lansweeper asset (its asset id): kept retired, nothing new */
  push(s, [{ ref: '57', name: '10.0.0.57', ip: '10.0.0.57' }]);
  assert.equal(s.objs.length, 1);
  /* another asset that got the address later: it comes in, the retired one stays as it was */
  push(s, [{ ref: '99', name: '10.0.0.57', ip: '10.0.0.57' }]);
  assert.equal(s.objs.length, 2, 'the new device at the address is added');
  assert.equal(s.objs.find(o => o.id === 'r').status, 'retired');
});

test('devices of one kind with one name and no serial number stay apart: each Lansweeper asset is its own', () => {
  const s = base([]);
  const recs = ['192', '115', '150'].map(n => ({ ref: 'a' + n, name: 'Instant On - Hewlett Packard Enterprise', ip: '172.21.106.' + n, assetType: 'Access point' }));
  push(s, recs);
  assert.equal(s.objs.length, 3, 'three assets, three devices');
  assert.deepEqual(s.objs.map(o => o.ip).sort(), ['172.21.106.115', '172.21.106.150', '172.21.106.192']);
  push(s, recs);
  assert.equal(s.objs.length, 3, 'the next push finds each by its asset id');
  /* one made by hand, not linked yet: still found by its name (it is no other asset) */
  const t = base([dev('h', 'PRN-HALL', { feed: null })]);
  push(t, [{ ref: 'p1', name: 'PRN-HALL', ip: '10.0.0.9' }]);
  assert.equal(t.objs.length, 1); assert.equal(t.objs[0].ip, '10.0.0.9');
  /* a device whose asset id Lansweeper no longer sends (re-scanned under a new id, the API's ids before the push):
     matched by its name as before, no second device */
  const u = base([dev('sw', 'SW-CORE', { feed: { sys: 'Lansweeper', ref: 'api-7' } })]);
  push(u, [{ ref: '4711', name: 'SW-CORE', ip: '10.0.0.2' }]);
  assert.equal(u.objs.length, 1); assert.equal(u.objs[0].ip, '10.0.0.2');
  /* a push in parts: an asset an earlier part brought is no match for a name in a later one */
  const v = base([]), parts = new Set();
  mergeRecords(v, recordsFromJson([recs[0]]), now, [], { pushedRefs: parts }); parts.add('a192');
  mergeRecords(v, recordsFromJson([recs[1]]), now, [], { pushedRefs: parts });
  assert.equal(v.objs.length, 2);
});

test("Lansweeper's locations (assets of the type Location, such as Default location) are no device", () => {
  const s = base([]);
  push(s, [{ ref: '1', name: 'Default location', assetType: 'Location' }, { ref: '2', name: 'PC-1', serial: 'S1', assetType: 'Windows' }]);
  assert.deepEqual(s.objs.map(o => o.name), ['PC-1']);
});

test('a part merged into a device by hand (a firewall interface) never updates it; its interface follows a new address', () => {
  const part = dev('i2', '10.1.30.1', { ip: '10.1.30.1', excluded: true, review: { src: 'lansweeper', merged: 'fw', part: '1', ignored: 'x' }, feed: { sys: 'Lansweeper', ref: 'r30' } });
  const fw = dev('fw', 'FW-01', { type: 'firewall', ip: '10.1.1.1', feed: { sys: 'Lansweeper', ref: 'r1' }, nics: [{ name: 'Interface 10.1.30.1', ip: '10.1.30.1', merged: '10.1.30.1' }] });
  const s = base([fw, part]);
  push(s, [{ name: 'FW-01', ref: 'r1', ip: '10.1.1.1', scanned: '2026-11-01' }, { name: '10.1.30.1', ref: 'r30', ip: '10.1.30.1', scanned: '2026-11-07' }]);
  assert.equal(ip(s, 'fw'), '10.1.1.1', 'the device keeps its own address, though the part was scanned later');
  assert.equal(s.objs.length, 2);
  assert.ok(s.objs.find(o => o.id === 'i2').excluded, 'the part stays merged');
  push(s, [{ name: '10.1.30.1', ref: 'r30', ip: '10.1.31.1' }]);
  assert.equal(ip(s, 'fw'), '10.1.1.1');
  assert.deepEqual(s.objs.find(o => o.id === 'fw').nics.map(n => n.ip), ['10.1.31.1'], 'its interface has the new address');
  assert.equal(s.objs.find(o => o.id === 'fw').nics[0].merged, '10.1.30.1', 'still the part\'s, so Unmerge takes it away');
});
