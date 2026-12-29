/* Browser test of Reset from sync on a device's page: its ⋯ menu has it for a synced device (not for one typed by hand),
   the dialog lists what changes and from where, and after it the device shows the sources' values, its type from the
   rules and nothing kept by hand. */
import { chromium } from 'playwright';
import { createApp } from '../../server/app.js';
import { openDb } from '../../server/db.js';
import { bootstrap } from '../../server/index.js';
import { loadState, saveState } from '../../server/state.js';
import { until } from './until.mjs';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import assert from 'node:assert/strict';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ni-rs-'));
const db = openDb(path.join(dir, 'inventory.db'));
bootstrap(db, { NI_ADMIN_PASSWORD: 'adminpass123' }, () => {});
const d = '2026-12-28';
saveState(db, { ...loadState(db), policy: { os: true, ip: true, model: true }, objs: [
  { id: 'a', code: 'INV-1', type: 'pc', kind: 'vm', kindHand: true, name: 'ACMENB-ljEFsMk9', status: 'active', loc: '', ovr: {}, feed: { sys: 'Lansweeper', ref: 'r', assetType: 'Windows', role: 'workstation' },
    os: 'Windows 10 Pro (typed)', ip: '10.0.0.9', pick: { os: 'hand' }, src: { os: 'hand', ip: 'hand' },
    vals: { os: { ls: ['Windows 11 Business (10.0.26200)', d] }, ip: { ls: ['172.21.103.49', d] } } },
  { id: 'b', code: 'INV-2', type: 'pc', name: 'BY-HAND', status: 'active', loc: '', ovr: {}, feed: null }], rels: [], history: {} });
const server = await new Promise(r => { const x = createApp({ db }).listen(0, '127.0.0.1', () => r(x)); });
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, args: ['--no-sandbox'] });
const errors = [];
try {
  const p = await (await browser.newContext({ viewport: { width: 1300, height: 900 } })).newPage();
  p.on('pageerror', e => errors.push(e.message));
  await p.goto(`http://127.0.0.1:${server.address().port}/`); await p.waitForSelector('#lgUser');
  await p.fill('#lgUser', 'admin'); await p.fill('#lgPw', 'adminpass123'); await p.click('#lgOk');
  await until(p, async () => (await import('/js/01-core.js')).objs.length === 2);
  const open = id => p.evaluate(async i => (await import('/js/02-views.js')).openObj(i), id);
  await open('b'); await p.waitForSelector('.form.props');
  assert.equal(await p.locator('#resetSyncBtn').count(), 0, 'nothing to reset a device typed by hand from');
  await open('a'); await p.waitForSelector('#resetSyncBtn', { state: 'attached' });
  await p.evaluate(() => /** @type {HTMLElement} */ (document.getElementById('resetSyncBtn')).click());
  await p.waitForSelector('.rs-tbl');
  const rows = await p.locator('.rs-tbl tbody tr').allTextContents();
  assert.ok(rows.some(r => /Operating system.*Windows 10 Pro \(typed\).*Windows 11 Business \(10\.0\.26200\).*Lansweeper/.test(r)), rows.join(' | '));
  assert.ok(rows.some(r => /IP address.*10\.0\.0\.9.*172\.21\.103\.49/.test(r)));
  assert.ok(rows.some(r => /Type.*PC.*Notebook/.test(r)), 'its name makes it a notebook');
  await p.click('#rsOk');
  await until(p, async () => (await import('/js/01-core.js')).byId('a').type === 'notebook');
  const o = loadState(db).objs.find(x => x.id === 'a');
  assert.deepEqual([o.type, o.kind, o.os, o.ip, o.pick, o.kindHand], ['notebook', undefined, 'Windows 11 Business (10.0.26200)', '172.21.103.49', undefined, undefined]);
  assert.match(loadState(db).history.a[0].msg, /^Reset from sync by /);
  assert.deepEqual(errors, [], 'page errors');
  console.log('reset from sync: all checks passed');
} finally { await browser.close(); server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
