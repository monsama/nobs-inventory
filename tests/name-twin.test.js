/* A second Lansweeper asset of a notebook's exact name, with no serial number (found through a dock's or a USB network
   adapter, its model that adapter's maker), is never added straight away: it waits in Pending devices, or with "Merge
   second records" on becomes the notebook's dock. Devices of one name without serial numbers stay each their own. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeRecords, recordsFromJson } from '../server/feed.js';

const base = (objs, more = {}) => ({ objs, rels: [], users: [], policy: {}, feedOn: true, locs: [], seq: 100, codeN: 0, rseq: 0, types: {}, history: {}, ...more });
const nb = () => ({ id: 'nb', code: 'INV-1', type: 'notebook', name: 'ACMENB29', serial: '5CG4507255', status: 'active', loc: '', ovr: {}, feed: { sys: 'Lansweeper', ref: '10' } });
const push = [{ name: 'ACMENB29', ref: '10', serial: '5CG4507255', assetType: 'Windows', role: 'workstation', model: 'HP EliteBook 840' },
  { name: 'ACMENB29', ref: '11', assetType: 'Windows', model: 'Winstars Technology Ltd', mac: '80:3F:5D:08:09:11', ip: '172.21.103.106' }];
const now = new Date(2026, 11, 30, 10, 0);

test('a second asset of a notebook\'s name without a serial number waits in Pending devices', () => {
  const s = base([nb()]);
  mergeRecords(s, recordsFromJson(push), now, []);
  const added = s.objs.filter(o => o.id !== 'nb');
  assert.equal(added.length, 1);
  assert.ok(added[0].review, 'pending, not in the inventory');
});

test('with Merge second records on, it becomes the notebook\'s dock', () => {
  const s = base([nb()], { mergeTwins: true });
  mergeRecords(s, recordsFromJson(push), now, []);
  assert.deepEqual(s.objs.map(o => o.id), ['nb']);
  assert.equal(s.objs[0].accessories[0].seenAs, 'ACMENB29');
  assert.equal(s.objs[0].accessories[0].mac, '80:3f:5d:08:09:11');
});

test('access points of one name without serial numbers are still each added', () => {
  const ap = i => ({ name: 'Instant On', ref: String(20 + i), assetType: 'Wireless' });
  const s = base([]);
  mergeRecords(s, recordsFromJson([ap(0), ap(1), ap(2)]), now, []);
  assert.equal(s.objs.filter(o => !o.review).length, 3);
});

test('a model name, a name many share, or another MAC address on a printer is no second record; a printer is never made a dock', async () => {
  const { sameNameTwin } = await import('../public/js/name-twin.js');
  const prn = { type: 'printer', name: 'MFP14206544', serial: 'X1', mac: '00:11:22:33:44:55' };
  assert.equal(sameNameTwin({ name: 'MFP14206544' }, prn, 2), true);
  assert.equal(sameNameTwin({ name: 'MFP14206544', mac: '00-11-22-33-44-55' }, prn, 2), true, 'the same MAC');
  assert.equal(sameNameTwin({ name: 'MFP14206544', mac: '00:11:22:33:44:66' }, prn, 2), false, 'another MAC: another printer');
  assert.equal(sameNameTwin({ name: 'ACMENB29', mac: '80:3f:5d:08:09:11' }, { type: 'notebook', name: 'ACMENB29', mac: 'aa:bb:cc:dd:ee:ff' }, 2), true, 'a dock has its own MAC');
  assert.equal(sameNameTwin({ name: 'Instant On - Hewlett Packard Enterprise' }, { type: 'accesspoint', serial: 'S' }, 2), false, 'a model name');
  assert.equal(sameNameTwin({ name: 'AP-EG' }, { type: 'accesspoint', serial: 'S' }, 3), false, 'a name three share');
  // access points of one model name, one with a serial number: the others are each added
  const ap = (i, serial) => ({ name: 'Instant On', ref: String(30 + i), assetType: 'Wireless', ...(serial ? { serial } : {}) });
  const s = base([]);
  mergeRecords(s, recordsFromJson([ap(0, 'CN123'), ap(1), ap(2)]), now, []);
  assert.equal(s.objs.filter(o => !o.review).length, 3, 'none waits as a second record');
  // with Merge second records on, a printer's second record waits in Pending, it is never a dock
  const p0 = { id: 'p', code: 'INV-2', type: 'printer', name: 'MFP14206544', serial: 'X1', status: 'active', loc: '', ovr: {}, feed: { sys: 'Lansweeper', ref: '40' } };
  const s2 = base([p0], { mergeTwins: true });
  mergeRecords(s2, recordsFromJson([{ name: 'MFP14206544', ref: '40', serial: 'X1', assetType: 'Printer' }, { name: 'MFP14206544', ref: '41', assetType: 'Printer', ip: '172.21.108.27' }]), now, []);
  assert.equal(s2.objs[0].accessories, undefined, 'no dock on a printer');
  assert.ok(s2.objs.find(o => o.id !== 'p').review, 'it waits');
});

test('an ignored or merged record of the name, or a row repeated in the push, does not hide the next second record', () => {
  const p0 = () => ({ id: 'p', code: 'INV-2', type: 'printer', name: 'MFP7', serial: 'X7', status: 'active', loc: '', ovr: {}, feed: { sys: 'Lansweeper', ref: '40' } });
  const old = { id: 'o41', code: 'INV-3', type: 'printer', name: 'MFP7', status: 'active', loc: '', ovr: {}, excluded: true, feed: { sys: 'Lansweeper', ref: '41' }, review: { src: 'lansweeper', at: 'x', ignored: 'x', merged: 'p' } };
  const s = base([p0(), old]);
  mergeRecords(s, recordsFromJson([{ name: 'MFP7', ref: '40', serial: 'X7', assetType: 'Printer' }, { name: 'MFP7', ref: '41', assetType: 'Printer' }, { name: 'MFP7', ref: '42', assetType: 'Printer' }]), now, []);
  const n42 = s.objs.find(o => o.feed && o.feed.ref === '42');
  assert.ok(n42 && n42.review && !n42.review.ignored, 'it waits in Pending');
  const s2 = base([p0()]);
  const r = { name: 'MFP7', ref: '43', assetType: 'Printer' };
  mergeRecords(s2, recordsFromJson([{ name: 'MFP7', ref: '40', serial: 'X7', assetType: 'Printer' }, r, { ...r }]), now, []);
  assert.ok(s2.objs.find(o => o.feed && o.feed.ref === '43').review, 'a repeated row is one record');
});

test('a printer record made a "docking station" before loses that attachment and waits in Pending', () => {
  const p = { id: 'p', code: 'INV-2', type: 'printer', name: 'MFP8', serial: 'X8', status: 'active', loc: '', ovr: {}, feed: { sys: 'Lansweeper', ref: '50' }, accessories: [{ name: 'Docking station', kind: 'Dock', seenAs: 'MFP8', ref: '51' }] };
  const s = base([p], { mergeTwins: true });
  mergeRecords(s, recordsFromJson([{ name: 'MFP8', ref: '50', serial: 'X8', assetType: 'Printer' }, { name: 'MFP8', ref: '51', assetType: 'Printer' }]), now, []);
  assert.equal(p.accessories, undefined);
  assert.ok(s.objs.find(o => o.feed && o.feed.ref === '51').review);
  assert.match(s.history.p[0].msg + s.history.p.map(h => h.msg).join('|'), /no docking station of a printer/);
});

test('a virtual machine Lansweeper has twice: the hypervisor\'s record is no device; one made before waits in Pending', async () => {
  const { mergeRecords, recordsFromJson } = await import('../server/feed.js');
  const { checkState } = await import('../server/state.js');
  const own = { name: 'ACMEDC03', ref: '2281', serial: 'VMware-42 1a 2b', assetType: 'Virtual machine', model: 'VMware, Inc. VMware20,1', ip: '10.1.103.34', mac: '00:50:56:aa:bb:cc' };
  const hyp = { name: 'ACMEDC03', ref: '2280', assetType: 'Virtual Machine', model: 'VMware Virtual Machine', ip: '10.1.103.34', mac: '00:50:56:aa:bb:cc' };
  const lone = { name: 'ACMEAPP1', ref: '2290', assetType: 'Virtual Machine', model: 'VMware Virtual Machine', ip: '10.1.103.40' };
  // both new in one push, the hypervisor's first: one device
  const s = { objs: [], rels: [], history: {}, locs: [], policy: {}, intake: { lansweeper: 'direct' } };
  mergeRecords(s, recordsFromJson([hyp, own, lone]), new Date('2026-12-30T20:00:00Z'));
  assert.deepEqual(s.objs.filter(o => !o.review).map(o => o.feed.ref).sort(), ['2281', '2290'], 'the machine\'s own asset, and a VM only the hypervisor knows');
  // made before as two devices: the hypervisor's one waits in Pending, said as the other's record
  const t = { objs: [], rels: [], users: [], types: {}, history: {}, locs: [], policy: {}, intake: { lansweeper: 'direct' } };
  mergeRecords(t, recordsFromJson([hyp]), new Date('2026-12-30T20:00:00Z'));
  mergeRecords(t, recordsFromJson([{ ...own, name: 'acmedc03.corp.example' }]), new Date('2026-12-30T20:01:00Z'));
  const two = t.objs.find(o => o.feed.ref === '2281'); two.name = 'ACMEDC03';
  assert.equal(t.objs.filter(o => !o.review).length, 2);
  mergeRecords(t, recordsFromJson([hyp, own]), new Date('2026-12-31T10:00:00Z'));
  const h = t.objs.find(o => o.feed.ref === '2280');
  assert.equal(h.review && h.review.vm, two.id, 'waits in Pending as the record of the other');
  assert.match(t.history[h.id][0].msg, /hypervisor's record of ACMEDC03/);
  assert.ok(!two.review, 'the machine\'s own stays');
  checkState(t);
});
