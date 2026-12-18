/* Retired devices: left out of the List and the Table, their counts and exports by default, with a switch (kept in this
   browser) that shows them, dimmed and marked; a search that finds only retired ones says so and shows them on a click;
   one that finds others too says how many retired ones it leaves out; Status → Retired lists just them. */
import { chromium } from 'playwright';
import { createApp } from '../../server/app.js';
import { openDb } from '../../server/db.js';
import { bootstrap } from '../../server/index.js';
import { loadState, saveState } from '../../server/state.js';
import { until } from './until.mjs';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import assert from 'node:assert/strict';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ni-ret-'));
const db = openDb(path.join(dir, 'inventory.db'));
bootstrap(db, { NI_ADMIN_PASSWORD: 'adminpass123' }, () => {});
const dev = (id, name, more = {}) => ({ id, code: 'INV-' + id, type: 'pc', name, status: 'active', loc: 'HQ / IT', ovr: {}, feed: null, ...more });
const s0 = loadState(db);
saveState(db, { ...s0, locs: ['HQ / IT'], rels: [], history: { r1: [{ t: '01.10.2026 09:00', msg: 'Retired by Admin: broken screen' }] }, objs: [
  dev('a', 'PC-ALPHA'), dev('b', 'PC-BETA'), dev('c', 'NB-GAMMA', { type: 'notebook' }),
  dev('r1', 'PC-OLD-1', { status: 'retired', serial: 'SN-OLD-1' }), dev('r2', 'PC-OLD-2', { status: 'retired' }) ] });
const server = await new Promise(r => { const x = createApp({ db }).listen(0, '127.0.0.1', () => r(x)); });
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, args: ['--no-sandbox'] });
const errors = [];
try {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('ni-started', '1'); } catch { /* none */ } });
  const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
  await p.goto(`http://127.0.0.1:${server.address().port}/`); await p.waitForSelector('#lgUser');
  await p.fill('#lgUser', 'admin'); await p.fill('#lgPw', 'adminpass123'); await p.click('#lgOk');
  await p.waitForSelector('#cards .lrow');
  const names = () => p.$$eval('#cards .lrow', l => l.map(r => r.dataset.open));
  const st = () => p.evaluate(async () => { const c = await import('/js/01-core.js'); return { show: c.st.showRetired, kept: localStorage.getItem('ni-show-retired') }; });

  // 1. by default: the devices in use only; the switch says how many retired ones it leaves out; the counts are of those in use
  assert.deepEqual((await names()).sort(), ['a', 'b', 'c']);
  assert.equal(await p.isChecked('#showRetired'), false);
  assert.match(await p.textContent('#toolbar .tb-retired'), /Show retired \(2\)/);
  assert.match(await p.textContent('#stObjs'), /^3 devices · 2 retired$/);
  assert.match(await p.textContent('#statList [data-status="retired"]'), /Retired\s*2/, 'Status still says how many are retired');
  assert.match(await p.textContent('#statList [data-status="active"]'), /In use\s*3/);
  // 2. shown: dimmed and marked, read out as retired; kept in this browser
  await p.check('#showRetired');
  await until(p, () => document.querySelectorAll('#cards .lrow').length === 5);
  assert.deepEqual(await st(), { show: true, kept: '1' });
  assert.equal(await p.getAttribute('#cards .lrow[data-open="r1"]', 'aria-label'), 'PC-OLD-1, retired');
  assert.equal(await p.locator('#cards .lrow.is-retired').count(), 2);
  assert.ok(Number(await p.$eval('#cards .lrow[data-open="r1"] .c-name', e => getComputedStyle(e).opacity)) < 0.8, 'dimmed');
  await p.uncheck('#showRetired');
  await until(p, () => document.querySelectorAll('#cards .lrow').length === 3);
  // 3. a search that finds only a retired device: said, and shown on a click
  await p.fill('#search', 'SN-OLD-1'); await p.locator('#search').press('Escape');
  await p.waitForSelector('#view [data-show-retired]');
  assert.match(await p.textContent('#view .empty'), /Nothing in use matches “SN-OLD-1”, but 1 retired device does\./);
  await p.click('#view [data-show-retired]');
  await until(p, () => document.querySelectorAll('#cards .lrow').length === 1);
  assert.deepEqual(await names(), ['r1']);
  assert.equal(await p.isChecked('#showRetired'), true);
  //    a search that finds devices in use and retired ones: the retired ones it leaves out are counted under the list
  await p.uncheck('#showRetired');
  await p.fill('#search', 'PC-'); await p.locator('#search').press('Escape');
  await until(p, () => document.querySelectorAll('#cards .lrow').length === 2);
  assert.match(await p.textContent('#view .ret-hint'), /2 retired devices also match “PC-”\. Show them/);
  await p.fill('#search', ''); await p.locator('#search').press('Escape');
  // 4. Status → Retired: just them, no switch
  await p.click('#statList [data-status="retired"]');
  await until(p, () => document.querySelectorAll('#cards .lrow').length === 2);
  assert.equal(await p.locator('#showRetired').count(), 0);
  await p.click('#statList [data-status="retired"]');
  // 5. the Table: the same switch and count; a retired row dimmed when shown
  await p.evaluate(async () => { (await import('/js/02-views.js')).resetFilters(); const c = await import('/js/01-core.js'); c.st.tab = 'table'; (await import('/js/07-render.js')).render(); });
  await p.waitForSelector('table.grid tbody tr');
  assert.equal(await p.locator('table.grid tbody tr[data-open]').count(), 3);
  assert.match(await p.textContent('#toolbar .tb-retired'), /Show retired \(2\)/);
  await p.check('#showRetired');
  await until(p, () => document.querySelectorAll('table.grid tbody tr[data-open]').length === 5);
  assert.equal(await p.locator('table.grid tbody tr.is-retired').count(), 2);
  //    the CSV of the rows shown follows the switch
  await p.uncheck('#showRetired');
  await until(p, () => document.querySelectorAll('table.grid tbody tr[data-open]').length === 3);
  const csv = await p.evaluate(async () => { const c = await import('/js/01-core.js'); return c.filtered().map(o => o.name).sort().join(','); });
  assert.equal(csv, 'NB-GAMMA,PC-ALPHA,PC-BETA', 'what the exports take');
  // 6. the Overview's "not retired" still works, also with retired devices shown
  await p.evaluate(async () => { const c = await import('/js/01-core.js'); c.st.showRetired = true; c.st.live = true; c.st.tab = 'cards'; (await import('/js/07-render.js')).render(); });
  await until(p, () => document.querySelectorAll('#cards .lrow').length === 3);
  assert.deepEqual(errors, [], 'page errors');
  console.log('retired devices: all checks passed');
} finally { await browser.close(); await new Promise(r => server.close(r)); db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
