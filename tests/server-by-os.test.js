/* A server Lansweeper adds without its role (a domain controller: Windows type, no OS, no role) is filed as a PC; once a
   source names its system Windows Server (AD fills it), it is a server. A type set by hand, or Windows' own
   "workstation", stays. A server's system in the push makes it one at once. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeRecords, recordsFromJson, typesByOs } from '../server/feed.js';
import { applyComputers } from '../server/ldap-sync.js';
import { syncType } from '../server/reset-sync.js';

const base = (objs = []) => ({ objs, rels: [], users: [], policy: {}, feedOn: true, locs: [], seq: 100, codeN: 0, rseq: 0, types: {}, history: {} });
const now = new Date(2026, 11, 30, 20, 50);

test('a domain controller Lansweeper sent without its role becomes a server when AD names its system', () => {
  const s = base();
  mergeRecords(s, recordsFromJson([{ name: 'ACMEDC03', ref: '7', assetType: 'Windows', ip: '172.21.103.34' }]), now, []);
  const o = s.objs[0];
  assert.equal(o.type, 'pc', 'nothing said it is a server');
  applyComputers(s, [{ name: 'ACMEDC03', dns: 'acmedc03.corp.example', os: 'Windows Server 2022 Standard', osVersion: '10.0 (20348)', groups: [] }], now);
  assert.match(String(o.os || ''), /Windows Server 2022/);
  assert.equal(typesByOs(s, '30.12.2026 20:53'), 1);
  assert.equal(o.type, 'server');
  assert.match(s.history[o.id][0].msg, /^Type changed from pc to server by the type rules/);
  assert.equal(syncType(s, o), 'server', 'Reset from sync agrees');
  // the next push leaves it a server
  mergeRecords(s, recordsFromJson([{ name: 'ACMEDC03', ref: '7', assetType: 'Windows', ip: '172.21.103.34' }]), now, []);
  assert.equal(o.type, 'server');
});

test('a server system in the push makes it a server at once; a type chosen by hand and Windows\' workstation stay', () => {
  const s = base();
  mergeRecords(s, recordsFromJson([{ name: 'ACMESRV1', ref: '8', assetType: 'Windows', os: 'Windows Server 2019 Datacenter' }]), now, []);
  assert.equal(s.objs[0].type, 'server');
  const hand = { id: 'h', code: 'INV-9', type: 'pc', name: 'LAB-1', os: 'Windows Server 2022 Standard', status: 'active', loc: '', ovr: {} };
  const ws = { id: 'w', code: 'INV-10', type: 'pc', name: 'VDI-1', os: 'Windows Server 2022 Standard', status: 'active', loc: '', ovr: {}, feed: { sys: 'Lansweeper', ref: '9', role: 'workstation' } };
  const s2 = base([hand, ws]); s2.history.h = [{ t: '29.12.2026 10:00', msg: 'Type changed from server to pc by Admin' }];
  assert.equal(typesByOs(s2, 't'), 0);
  assert.equal(hand.type, 'pc'); assert.equal(ws.type, 'pc');
});

test('Other with a Windows, iOS or Android system becomes a PC, server, iPhone or Android device; Reset from sync agrees', () => {
  const d = (id, os, x = {}) => ({ id, code: 'INV-' + id, type: 'other', name: id.toUpperCase(), os, status: 'active', loc: '', ovr: {}, feed: { sys: 'Lansweeper', ref: id, assetType: 'Unknown' }, ...x });
  const s = base([d('a', 'Windows 11 Pro (10.0.26100)'), d('b', 'Windows Server 2025 Standard'), d('c', 'iOS 18.2'), d('e', 'Android 15'), d('f', 'Linux 6.1'), d('g', 'Windows 11 Pro', { status: 'retired' })]);
  assert.equal(typesByOs(s, 't'), 4);
  assert.deepEqual(s.objs.map(o => o.type), ['pc', 'server', 'ios', 'android', 'other', 'other']);
  assert.equal(syncType(s, s.objs[0]), 'pc');
  assert.equal(syncType(s, s.objs[1]), 'server');
});

test('a PC Lansweeper scanned without a chassis, or AD added, becomes a notebook when Intune says laptop; one Lansweeper called a desktop stays', async () => {
  const { notebooksFromGraph } = await import('../server/graph.js');
  const pc = (id, x) => ({ id, code: 'INV-' + id, type: 'pc', name: id.toUpperCase(), status: 'active', loc: '', ovr: {}, graph: { id: 'g' + id }, ...x });
  const s = base([pc('a', { feed: { sys: 'Lansweeper', ref: '1', assetType: 'Windows' } }), pc('b', { inAd: true }), pc('c', { feed: { sys: 'Lansweeper', ref: '2', assetType: 'Windows', chassis: 'desktop' } })]);
  const recs = ['a', 'b', 'c'].map(id => ({ graphId: 'g' + id, platform: 'Windows', os: 'Windows 11 (10.0.26100)', model: '', name: id.toUpperCase(), chassis: 'laptop' }));
  assert.equal(notebooksFromGraph(s, recs, 't'), 2);
  assert.deepEqual(s.objs.map(o => o.type), ['notebook', 'notebook', 'pc']);
  assert.notEqual(syncType(s, s.objs[1]), 'pc', 'Reset keeps it a notebook');
  s.objs[1].os = 'Windows 11 Pro'; assert.equal(syncType(s, s.objs[1]), 'notebook', 'with a system, too');
});

test('short and long system names count; embedded Windows, a mapped type, pending records and a desk\'s dock stay', async () => {
  const { osType, serverOs } = await import('../server/feed.js');
  for (const os of ['Win 2019', 'Win 2012 R2', 'Windows 2016 Standard', 'Microsoft Windows Server 2019 Standard', 'Windows Server (10.0.20348)']) assert.ok(serverOs(os), os);
  for (const os of ['Windows 11 Pro', 'Windows 10 Enterprise for Virtual Desktops', 'Win 10 Pro']) assert.ok(!serverOs(os), os);
  const o = (os, x = {}) => ({ os, feed: { sys: 'Lansweeper', assetType: 'Unknown' }, ...x });
  assert.equal(osType(o('Microsoft Windows 10 Pro'), 'other'), 'pc');
  assert.equal(osType(o('Win 10 Pro'), 'other'), 'pc');
  assert.equal(osType(o('Windows 10 IoT Enterprise'), 'other'), '');
  assert.equal(osType(o('Windows CE 6.0'), 'other'), '');
  assert.equal(osType(o('Windows 11 Pro', { purpose: 'Docking station' }), 'other'), '');
  assert.equal(osType(o('Windows Server 2019', { feed: { sys: 'Lansweeper', assetType: 'Citrix host' } }), 'pc', { typeMap: { 'citrix host': 'pc' } }), '', 'the mapping decides');
  const pend = { id: 'p', code: 'INV-p', type: 'pc', name: 'P', os: 'Windows Server 2022', status: 'active', loc: '', ovr: {}, review: { src: 'lansweeper', at: 'x' } };
  const s = base([pend]);
  assert.equal(typesByOs(s, 't'), 0);
});

test('Apply to existing devices proposes what the syncs give: no flip-flop with the system or Intune', async () => {
  const { startServer, signIn } = await import('./helpers.js');
  const { loadState, saveState } = await import('../server/state.js');
  const srv = await startServer();
  try {
    const st0 = loadState(srv.db);
    st0.objs = [...st0.objs, { id: 'dc', code: 'INV-dc', type: 'server', name: 'ACMEDC03', model: 'OptiPlex 7090', os: 'Windows Server 2019', status: 'active', loc: '', ovr: {}, feed: { sys: 'Lansweeper', ref: '1', assetType: 'Windows' } },
      { id: 'nb', code: 'INV-nb', type: 'notebook', name: 'ACMENB31', status: 'active', loc: '', ovr: {}, feed: { sys: 'Lansweeper', ref: '2', assetType: 'Windows' }, graph: { id: 'g' } }];
    saveState(srv.db, st0);
    const a = await signIn(srv, 'admin', 'adminpass123');
    const ch = (await srv.call('POST', '/api/feed/retype', { cookie: a.cookie, body: {} })).json.changes || [];
    const ids = ch.map(x => x.id);
    assert.ok(!ids.includes('dc') && !ids.includes('nb'), JSON.stringify(ch));
  } finally { await srv.close(); }
});
