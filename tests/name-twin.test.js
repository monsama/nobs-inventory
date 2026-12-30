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
