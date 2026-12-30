import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resetPlan, resetFromSync, syncedDevice } from '../server/reset-sync.js';

const d = '2026-12-28';
const base = () => ({ policy: { os: true, ip: true, model: true }, history: {}, rels: [], types: {} });
const dev = x => ({ id: 'a', code: 'INV-1', type: 'pc', kind: 'vm', kindHand: true, name: 'ACMENB-ljEFsMk9', status: 'active', ovr: {},
  feed: { sys: 'Lansweeper', ref: 'r', assetType: 'Windows', role: 'workstation' },
  os: 'Windows 10 Pro (typed)', ip: '10.0.0.9', model: 'Typed model', purpose: 'kept: no source', pick: { os: 'hand', ip: 'ad' }, src: { os: 'hand', ip: 'hand', model: 'hand', purpose: 'hand' },
  vals: { os: { ls: ['Windows 11 Business (10.0.26200)', d], graph: ['Windows 11 (10.0.26200.10251)', d] }, ip: { ls: ['172.21.103.49', d] }, model: { ls: ['Dell Inc. Latitude 7440', d] } }, ...x });

test('reset from sync: the sources\' values, the type and Kind the rules give, nothing kept by hand; a field no source reports keeps its value', () => {
  const s = base(), o = dev();
  s.objs = [o];
  const plan = resetPlan(s, o);
  const by = Object.fromEntries(plan.map(x => [x.k, x]));
  assert.equal(by.os.to, 'Windows 11 Business (10.0.26200)', 'the name with the edition, the same build');
  assert.equal(by.ip.to, '172.21.103.49');
  assert.equal(by.model.to, 'Dell Inc. Latitude 7440');
  assert.equal(by.type.to, 'notebook', 'its name and model make it a notebook');
  assert.equal(by.purpose.unmark, true, 'no source: only the mark goes');
  assert.equal(o.os, 'Windows 10 Pro (typed)', 'the plan changes nothing');
  const n = resetFromSync(s, o, 'Anna', 't');
  assert.ok(n >= 5);
  assert.deepEqual([o.type, o.os, o.ip, o.purpose, o.pick, o.kindHand], ['notebook', 'Windows 11 Business (10.0.26200)', '172.21.103.49', 'kept: no source', undefined, undefined]);
  assert.equal(o.kind, undefined, 'a notebook has no Kind');
  assert.deepEqual(o.src, { os: 'ls', ip: 'ls', model: 'ls' });
  assert.match(s.history.a[0].msg, /^Reset from sync by Anna: /);
  assert.deepEqual(resetPlan(s, o), [], 'a second reset changes nothing');
});

test('reset from sync: a virtual model stays a virtual machine, one a host runs too; a device in no source has none', () => {
  const s = base();
  const v = dev({ id: 'v', name: 'APP-07', kind: '', vals: { model: { ls: ['Microsoft Corporation Virtual Machine', d] } }, pick: undefined, src: {}, model: 'x' });
  const g = dev({ id: 'g', name: 'SRV-APP', type: 'server', kind: 'physical', kindHand: true, feed: { sys: 'Lansweeper', ref: 'g', assetType: 'Windows', role: 'server' }, vals: {}, pick: undefined, src: {}, model: '' });
  s.objs = [v, g]; s.rels = [{ from: 'g', to: 'h', kind: 'hosted' }];
  resetFromSync(s, v, 'Anna', 't'); resetFromSync(s, g, 'Anna', 't');
  assert.deepEqual([v.type, v.kind, g.type, g.kind], ['pc', 'vm', 'server', 'vm']);
  assert.equal(syncedDevice({ id: 'x', feed: null }), false);
  assert.equal(syncedDevice({ id: 'x', feed: null, graph: { id: 'g' } }), true);
});

test('reset from sync: a notebook from Intune stays one; a Kind no source gives goes; the history is dated as elsewhere and lets the rules change type and Kind later', async () => {
  const { typeSetByHand } = await import('../server/feed.js');
  const s = base();
  const g = { id: 'g', type: 'notebook', name: 'ACMENB-ljEFsMk9', status: 'active', feed: null, graph: { id: 'x', added: true }, os: 'Windows 11', model: 'HP EliteBook X', vals: {}, src: {} };
  const a = { id: 'a', type: 'server', kind: 'host', kindHand: true, name: 'SRV-01', status: 'active', feed: null, inAd: true, vals: {}, src: {} };
  const l = dev({ id: 'l', name: 'APP-07', type: 'other', kind: '', vals: { model: { ls: ['Microsoft Corporation Virtual Machine', d] } }, pick: undefined, src: {}, model: 'x' });
  s.objs = [g, a, l];
  s.history.l = [{ t: '01.12.2026 10:00', msg: 'Type changed from pc to other by Anna' }];
  assert.ok(typeSetByHand(s, l));
  assert.deepEqual(resetPlan(s, g).filter(x => x.k === 'type'), []);
  assert.deepEqual(resetPlan(s, a).map(x => x.k), ['kind'], 'no rule for its name: the type stays');
  resetFromSync(s, a, 'Anna'); resetFromSync(s, l, 'Anna');
  assert.deepEqual([a.type, a.kind, a.kindHand], ['server', undefined, undefined]);
  assert.equal(typeSetByHand(s, l), false, 'the reset gives the type back to the rules');
  assert.equal(l.kind, 'vm');
  assert.match(s.history.l[0].msg, /^Kind set to Virtual machine \(the type rules/);
  assert.match(s.history.l[1].msg, /^Reset from sync by Anna: .*virtual machine/);
  assert.doesNotMatch(s.history.l[1].msg, /\bKind\b/);
  assert.match(s.history.l[1].t, /^\d\d\.\d\d\.\d{4} \d\d:\d\d$/);
});

test('reset from sync: a notebook known only to Active Directory, left as a virtual PC, becomes a notebook by its name', () => {
  const s = base();
  const o = { id: 'n', code: 'INV-9', type: 'pc', kind: 'vm', name: 'ACMENB-NNpy4Omo', status: 'active', feed: null, inAd: true, os: 'Windows 11 Enterprise', domain: 'corp.example',
    src: { domain: 'hand', os: 'ad' }, vals: { domain: { ad: ['corp.example', d] }, os: { ad: ['Windows 11 Enterprise', d] } } };
  s.objs = [o];
  const plan = resetPlan(s, o);
  assert.deepEqual(plan.map(x => [x.k, x.to, x.src]), [['domain', 'corp.example', 'ad'], ['type', 'notebook', 'ad'], ['kind', '', 'rules']]);
  resetFromSync(s, o, 'Anna');
  assert.deepEqual([o.type, o.kind, o.src.domain], ['notebook', undefined, 'ad']);
});
