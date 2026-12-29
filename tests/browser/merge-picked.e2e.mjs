/* Merge… on picked devices: a firewall found once per network (at each .1) becomes one device. The one with the most
   data is offered to keep (not one named by its address); the others' addresses become its interfaces, a search for
   one finds it, they wait under Pending devices → Ignored as merged, Undo gives them back, and it holds after a reload. */
import { chromium } from 'playwright';
import { createApp } from '../../server/app.js';
import { openDb } from '../../server/db.js';
import { bootstrap } from '../../server/index.js';
import { loadState, saveState } from '../../server/state.js';
import { until } from './until.mjs';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import assert from 'node:assert/strict';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ni-mergepick-'));
const db = openDb(path.join(dir, 'inventory.db'));
bootstrap(db, { NI_ADMIN_PASSWORD: 'adminpass123' }, () => {});
const dev = (id, name, more = {}) => ({ id, code: 'INV-' + id, type: 'firewall', name, status: 'active', loc: '', ovr: {}, ...more });
saveState(db, { ...loadState(db), objs: [
  dev('a', '10.1.20.1', { ip: '10.1.20.1', mac: '00:11:22:33:44:20', feed: { sys: 'Lansweeper', ref: 'r20' } }),
  dev('b', 'FW-01', { ip: '10.1.1.1', serial: 'FGT60F0001', model: 'FortiGate 60F', feed: { sys: 'Lansweeper', ref: 'r1' } }),
  dev('c', '10.1.30.1', { ip: '10.1.30.1', feed: { sys: 'Lansweeper', ref: 'r30' } }),
  { id: 'p', code: 'INV-p', type: 'pc', name: 'PC-01', status: 'active', loc: '', ovr: {} },
], rels: [], history: {} });
const server = await new Promise(r => { const x = createApp({ db }).listen(0, '127.0.0.1', () => r(x)); });
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, args: ['--no-sandbox'] });
const errors = [];
const shot = process.env.SHOT_DIR;
try {
  const p = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
  p.on('pageerror', e => errors.push(e.message));
  await p.goto(`http://127.0.0.1:${server.address().port}/`); await p.waitForSelector('#lgUser');
  await p.fill('#lgUser', 'admin'); await p.fill('#lgPw', 'adminpass123'); await p.click('#lgOk');
  await until(p, async () => (await import('/js/01-core.js')).objs.length === 4);
  await p.waitForSelector('#cards .lrow');
  // one picked: no Merge…; three: Merge…
  await p.evaluate(async () => { const c = await import('/js/01-core.js'); c.st.bulk = new Set(['a']); (await import('/js/07-render.js')).render(); });
  await p.waitForSelector('#toolbar .pickrow');
  assert.equal(await p.locator('#cdMerge').count(), 0, 'no Merge… for one device');
  await p.evaluate(async () => { const c = await import('/js/01-core.js'); c.st.bulk = new Set(['a', 'b', 'c']); (await import('/js/07-render.js')).render(); });
  await p.click('#cdMerge');
  await p.waitForSelector('#mgOk');
  assert.equal(await p.locator('input[name="mgKeep"]:checked').getAttribute('value'), 'b', 'the named one with the most data is offered');
  assert.equal(await p.textContent('#mgOk'), 'Merge into FW-01');
  if (shot) await p.locator('#mdl .box').screenshot({ path: path.join(shot, 'merge.png') });
  // nothing in the dialog touches or overlaps another
  const bad = await p.evaluate(() => { const rs = [...document.querySelectorAll('#mdl .mg-row')].map(e => e.getBoundingClientRect()); return rs.some((r, i) => i && r.top < rs[i - 1].bottom); });
  assert.equal(bad, false, 'rows do not overlap');
  await p.click('#mgOk');
  await until(p, async () => (await import('/js/01-core.js')).objs.length === 2);
  const fw = await p.evaluate(async () => { const c = await import('/js/01-core.js'); const o = c.objs.find(x => x.id === 'b'); return { nics: o.nics, merged: c.REVIEW.filter(x => x.review && x.review.merged === 'b' && x.review.part).map(x => x.id).sort(), picked: c.st.bulk.size }; });
  assert.deepEqual(fw.nics.map(n => [n.name, n.ip]).sort(), [['Interface 10.1.20.1', '10.1.20.1'], ['Interface 10.1.30.1', '10.1.30.1']]);
  assert.equal(fw.nics.find(n => n.ip === '10.1.20.1').mac, '00:11:22:33:44:20', 'the interface keeps its MAC address');
  assert.deepEqual(fw.merged, ['a', 'c'], 'kept as merged parts');
  assert.equal(fw.picked, 0, 'the selection is cleared');
  // a search for an interface's address finds the firewall
  const hit = await p.evaluate(async () => { const c = await import('/js/01-core.js'); return c.matchesQ(c.objs.find(x => x.id === 'b'), '10.1.30.1'); });
  assert.equal(hit, true);
  // Undo gives the three back
  await p.click('#toast button');
  await until(p, async () => (await import('/js/01-core.js')).objs.length === 4);
  assert.equal(await p.evaluate(async () => !(await import('/js/01-core.js')).objs.find(x => x.id === 'b').nics), true, 'no interfaces after Undo');
  // merged again, from the Table's actions this time, and it holds after a reload
  await p.evaluate(async () => { const c = await import('/js/01-core.js'); c.st.tab = 'table'; c.st.bulk = new Set(['a', 'b', 'c']); (await import('/js/07-render.js')).view(); });
  await p.waitForSelector('#bkAct');
  assert.equal(await p.locator('#bkAct option[value="merge"]').count(), 1, 'Merge into one… in the Table\'s actions');
  await p.selectOption('#bkAct', 'merge');
  await p.waitForSelector('#mgOk'); await p.click('#mgOk');
  await until(p, async () => (await import('/js/01-core.js')).objs.length === 2);
  await p.evaluate(async () => { await (await import('/js/07-render.js')).flushSave(); });
  await p.reload(); await until(p, async () => (await import('/js/01-core.js')).objs.length === 2);
  assert.equal(await p.evaluate(async () => (await import('/js/01-core.js')).objs.find(x => x.id === 'b').nics.length), 2, 'saved');
  assert.deepEqual(errors, [], 'page errors');
  console.log('merge picked: all checks passed');
} finally { await browser.close(); server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
