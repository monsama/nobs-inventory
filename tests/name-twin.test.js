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
  t.objs.push({ id: 'o1', code: 'INV-2280', type: 'server', name: 'ACMEDC03', serial: '', status: 'active', ovr: {}, mac: hyp.mac, feed: { sys: 'Lansweeper', ref: '2280', assetType: 'Virtual Machine' } },
    { id: 'o2', code: 'INV-2281', type: 'server', name: 'ACMEDC03', serial: own.serial, status: 'active', ovr: {}, mac: own.mac, feed: { sys: 'Lansweeper', ref: '2281', assetType: 'Virtual machine' } });
  t.seq = 102; t.codeN = 2281;
  const two = t.objs[1];
  assert.equal(t.objs.filter(o => !o.review).length, 2);
  mergeRecords(t, recordsFromJson([hyp, own]), new Date('2026-12-31T10:00:00Z'));
  const h = t.objs.find(o => o.feed.ref === '2280');
  assert.equal(h.review && h.review.vm, two.id, 'waits in Pending as the record of the other');
  assert.ok(t.history[h.id].some(x => /hypervisor's record of ACMEDC03/.test(x.msg)), 'said why');
  assert.ok(!two.review, 'the machine\'s own stays');
  checkState(t);
});

test('duplicates: the order and the parts of a push, guest type names, a new mainboard, DNS and short names, placeholder serials', async () => {
  const { mergeRecords, recordsFromJson } = await import('../server/feed.js');
  const { checkState } = await import('../server/state.js');
  const base = (objs = []) => ({ objs, rels: [], users: [], types: {}, history: {}, locs: [], policy: {}, seq: 100, codeN: 0, intake: { lansweeper: 'direct' } });
  const active = s => s.objs.filter(o => o.status !== 'retired' && !o.review).map(o => `${o.name}/${o.serial || '-'}`);
  const day1 = new Date('2026-12-30T10:00:00Z'), day2 = new Date('2026-12-31T10:00:00Z');
  const nb = { name: 'ACMENB29', ref: '10', serial: '5CG4507255', assetType: 'Windows', role: 'workstation', model: 'HP EliteBook 840', mac: 'aa:bb:cc:dd:ee:01' };
  const dock = { name: 'ACMENB29', ref: '11', assetType: 'Windows', model: 'Winstars Technology Ltd', mac: '80:3F:5D:08:09:11' };
  // the dock's record listed first in one push: one device, the dock waits
  let s = base(); mergeRecords(s, recordsFromJson([dock, nb]), day1);
  assert.deepEqual(active(s), ['ACMENB29/5CG4507255']); checkState(s);
  // the dock's record in an earlier part of the push, or on an earlier day: the device it made is the notebook
  s = base(); const refs = new Set(['11']); mergeRecords(s, recordsFromJson([dock]), day1, [], { pushedRefs: new Set() });
  mergeRecords(s, recordsFromJson([nb]), day1, [], { pushedRefs: refs });
  assert.deepEqual(active(s), ['ACMENB29/5CG4507255'], 'taken over across the parts of a push');
  assert.equal(s.objs[0].feed.ref, '10', 'the notebook\'s asset');
  assert.ok(s.history[s.objs[0].id].some(h => /asset 11, without a serial number, that it was made of is its second record/.test(h.msg)));
  mergeRecords(s, recordsFromJson([nb, dock]), day2);
  assert.deepEqual(active(s), ['ACMENB29/5CG4507255'], 'and the dock\'s record waits from then on'); checkState(s);
  // the hypervisor's record in an earlier part of the push, and other type names for it
  const own = { name: 'SRV01', ref: '200', serial: 'VMware-42 1a 2b', assetType: 'Virtual machine', model: 'VMware, Inc. VMware Virtual Platform', role: 'server', os: 'Windows Server 2022', mac: '00:50:56:aa:bb:cc' };
  const vc = { name: 'SRV01', ref: '201', assetType: 'Virtual Machine', mac: '00:50:56:aa:bb:cc' };
  s = base(); mergeRecords(s, recordsFromJson([vc]), day1, [], { pushedRefs: new Set() });
  mergeRecords(s, recordsFromJson([own]), day1, [], { pushedRefs: new Set(['201']) });
  assert.deepEqual(active(s), ['SRV01/VMware-42 1a 2b']);
  for (const t of ['VMware Guest', 'Hyper-V Guest']) {
    s = base(); mergeRecords(s, recordsFromJson([{ ...vc, assetType: t }, own]), day1);
    assert.deepEqual(active(s), ['SRV01/VMware-42 1a 2b'], t);
  }
  // another serial number under the name of one device here: it waits, a person decides
  s = base(); mergeRecords(s, recordsFromJson([nb]), day1);
  mergeRecords(s, recordsFromJson([{ ...nb, ref: '12', serial: '5CG9999999' }]), day2);
  assert.deepEqual(active(s), ['ACMENB29/5CG4507255']);
  assert.ok(s.objs.find(o => o.serial === '5CG9999999').review, 'the new serial number waits'); checkState(s);
  // the DNS name first and the short name with a serial number the next day, and the other way round
  s = base(); mergeRecords(s, recordsFromJson([{ name: 'srv02.corp.example', ref: '300', mac: '00:11:22:33:44:55' }]), day1);
  mergeRecords(s, recordsFromJson([{ name: 'SRV02', ref: '301', serial: 'CZ1234', mac: '00:11:22:33:44:55' }]), day2);
  assert.deepEqual(active(s), ['srv02.corp.example/CZ1234']);
  s = base(); mergeRecords(s, recordsFromJson([{ name: 'SRV03', ref: '310' }]), day1);
  mergeRecords(s, recordsFromJson([{ name: 'srv03.corp.example', ref: '311', serial: 'CZ5' }]), day2);
  assert.deepEqual(active(s), ['SRV03/CZ5']); checkState(s);
  // a placeholder serial number counts as none
  s = base(); mergeRecords(s, recordsFromJson([{ name: 'PC7', ref: '400', serial: 'To be filled by O.E.M.' }, { name: 'PC7', ref: '401', serial: 'ABC' }]), day1);
  assert.deepEqual(active(s), ['PC7/ABC']);
  // the serial number fills a device another source added by its name; not one another device has
  s = base([{ id: 'o1', code: 'INV-0001', type: 'pc', name: 'PC-7', serial: '', status: 'active', inAd: true }]);
  mergeRecords(s, recordsFromJson([{ name: 'PC-7', ref: '500', serial: 'SN777' }]), day1);
  assert.equal(s.objs[0].serial, 'SN777');
  assert.ok(s.history.o1.some(h => /Serial number filled in: SN777/.test(h.msg))); checkState(s);
  // eighteen access points of one name without a serial number, and one with: still nineteen
  s = base(); mergeRecords(s, recordsFromJson([...Array.from({ length: 18 }, (_, i) => ({ name: 'Instant On', ref: String(600 + i), mac: `00:00:00:00:00:${String(i).padStart(2, '0')}` })), { name: 'Instant On', ref: '700', serial: 'AP1', mac: '00:00:00:00:01:00' }]), day1);
  assert.equal(active(s).length, 19);
});

test('duplicates: Graph finds a device named by its DNS name; settle keeps a short name beside its DNS name waiting', async () => {
  const { applyGraph } = await import('../server/graph.js');
  const { settleWaiting } = await import('../server/settle.js');
  const s = { objs: [{ id: 'o1', code: 'INV-0001', type: 'pc', name: 'mac-07.corp.local', serial: '', status: 'active', feed: { sys: 'Lansweeper', ref: '1' } }], rels: [], users: [], types: {}, history: {}, locs: [], policy: {}, seq: 100, codeN: 1, intake: { graph: 'direct' } };
  applyGraph(s, [{ name: 'MAC-07', serial: 'C02XYZ', graphId: 'g1', aadId: '11111111-1111-1111-1111-111111111111', os: 'macOS' }], new Date('2026-12-31T10:00:00Z'));
  assert.equal(s.objs.filter(o => !o.review && o.status !== 'retired').length, 1, 'one device');
  assert.equal(s.objs[0].serial, 'C02XYZ');
  const t = { objs: [{ id: 'o1', code: 'INV-0001', type: 'server', name: 'srv-lx1.corp.local', serial: 'VMW1', status: 'active' },
    { id: 'o2', code: '', type: 'server', name: 'SRV-LX1', serial: '', status: 'active', inAd: true, review: { src: 'ad', at: '30.12.2026 10:00' } }], rels: [], users: [], types: {}, history: {}, locs: [], policy: {}, intake: { ad: 'direct' } };
  assert.equal(settleWaiting(t, '31.12.2026 10:00', new Date('2026-12-31T10:00:00Z')), 0, 'not added beside its DNS name');
});

test('duplicates, second round: a taken-over asset stays the second record; other domains, spaces and hand values are kept apart', async () => {
  const { mergeRecords, recordsFromJson } = await import('../server/feed.js');
  const { applyGraph } = await import('../server/graph.js');
  const { settleWaiting } = await import('../server/settle.js');
  const { checkState } = await import('../server/state.js');
  const base = (objs = []) => ({ objs, rels: [], users: [], types: {}, history: {}, locs: [], policy: { model: true, mac: true, ip: true }, seq: 100, codeN: 0, intake: { lansweeper: 'direct' } });
  const dock = { name: 'NB07', ref: '10', model: 'Realtek USB NIC', mac: '00:e0:4c:00:00:01', ip: '10.0.0.7' };
  const nb = { name: 'NB07', ref: '11', serial: '5CG123', assetType: 'Windows', role: 'workstation', model: 'HP EliteBook 840', mac: 'aa:bb:cc:00:00:02', ip: '10.0.0.8' };
  // taken over in the second part of a push; the next day's first part brings the dock's asset alone: it waits, no flip
  const s = base();
  for (const d of ['2026-12-29', '2026-12-30', '2026-12-31']) {
    const at = new Date(d + 'T10:00:00Z'), refs = new Set();
    mergeRecords(s, recordsFromJson([dock]), at, [], { pushedRefs: refs }); refs.add('10');
    mergeRecords(s, recordsFromJson([nb]), at, [], { pushedRefs: refs });
  }
  const dev = s.objs.find(o => !o.review);
  assert.equal(dev.model, 'HP EliteBook 840'); assert.equal(dev.feed.ref, '11');
  assert.ok(s.objs.find(o => o.feed.ref === '10').review, 'the dock\'s asset waits');
  assert.equal(s.history[dev.id].filter(h => /Model changed/.test(h.msg)).length, 1, 'changed once, not back and forth'); checkState(s);
  // a short name beside a DNS name of another machine's MAC address, and two domains: two devices
  const t = base([{ id: 'o1', code: 'INV-0001', type: 'pc', name: 'pc01.lab.example', serial: '', status: 'active', mac: '00:00:00:00:00:01', loc: '', feed: { sys: 'Lansweeper', ref: '300' } }]);
  mergeRecords(t, recordsFromJson([{ name: 'pc01.lab.example', ref: '300', mac: '00:00:00:00:00:01' }, { name: 'PC01', ref: '301', serial: 'CZC9999', assetType: 'Windows', role: 'workstation', mac: '00:00:00:00:00:02' }]), new Date('2026-12-31T10:00:00Z'));
  assert.equal(t.objs.find(o => o.id === 'o1').serial, '', 'the lab machine keeps its own');
  // a serial number a person emptied, or keeps empty, is not filled in or taken over
  const u = base([{ id: 'o1', code: 'INV-0001', type: 'pc', name: 'PC02', serial: '', status: 'active', pick: { serial: 'hand' }, feed: { sys: 'Lansweeper', ref: '20' } }]);
  mergeRecords(u, recordsFromJson([{ name: 'PC02', ref: '20', serial: 'ABC123' }, { name: 'PC02', ref: '21', serial: 'SER2' }]), new Date('2026-12-31T10:00:00Z'));
  assert.equal(u.objs[0].serial, '', 'kept empty');
  // Graph: a name with spaces is not cut at its dot
  const g = { objs: [{ id: 'o1', code: 'INV-0001', type: 'phone', name: 'iPhone von J. Schmidt', serial: '', status: 'active' }], rels: [], users: [], types: {}, history: {}, locs: [], policy: {}, seq: 100, codeN: 1, intake: { graph: 'review' } };
  applyGraph(g, [{ name: 'iPhone von J. Muster', serial: 'F2LXAAA', graphId: 'g1', os: 'iOS' }], new Date('2026-12-31T10:00:00Z'));
  assert.equal(g.objs[0].serial, '', 'not Schmidt\'s');
  // settle: different serial numbers under a short and a DNS name are two machines, as the card says; "not a duplicate" is added
  const w = { objs: [{ id: 'o1', code: 'INV-0001', type: 'server', name: 'SRV-LX1', serial: 'S1', status: 'active' },
    { id: 'o2', code: '', type: 'server', name: 'srv-lx1.lab.local', serial: 'S2', status: 'active', review: { src: 'lansweeper', at: '31.12.2026 09:00' } },
    { id: 'o3', code: '', type: 'server', name: 'SRV-LX1', serial: '', status: 'active', notTwin: true, review: { src: 'lansweeper', at: '31.12.2026 09:00' } }], rels: [], users: [], types: {}, history: {}, locs: [], policy: {}, codeN: 1, seq: 100, intake: { lansweeper: 'direct' } };
  assert.equal(settleWaiting(w, '31.12.2026 10:00', new Date('2026-12-31T10:00:00Z')), 2);
});
