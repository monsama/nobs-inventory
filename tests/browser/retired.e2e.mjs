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
  await ctx.addInitScript(() => { try { localStorage.setItem('ni-started', '1'); localStorage.setItem('ni-list-view', '1'); localStorage.setItem('ni-tbl-filters', '1'); localStorage.setItem('ni-name-desc', '0'); } catch { /* none */ } });
  const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
  await p.goto(`http://127.0.0.1:${server.address().port}/`); await p.waitForSelector('#lgUser');
  await p.fill('#lgUser', 'admin'); await p.fill('#lgPw', 'adminpass123'); await p.click('#lgOk');
  await p.waitForSelector('#cards .lrow');
  const names = () => p.$$eval('#cards .lrow', l => l.map(r => r.dataset.open));
  const st = () => p.evaluate(async () => { const c = await import('/js/01-core.js'); return { show: c.st.showRetired, kept: localStorage.getItem('ni-show-retired') }; });

  // 1. by default: the devices in use only; the switch says how many retired ones it leaves out; the counts are of those in use
  assert.deepEqual((await names()).sort(), ['a', 'b', 'c']);
  assert.equal(await p.isChecked('#showRetired'), false);
  assert.match(await p.innerText('#toolbar .tb-retired'), /Show retired \(2\)/);
  assert.match(await p.textContent('#stObjs'), /^3 devices, plus 2 retired$/);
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
  //    picked while shown, then left out: the pick goes with them (a bulk action never acts on hidden devices)
  await p.check('#showRetired');
  await until(p, () => document.querySelectorAll('#cards .lrow').length === 5);
  await p.evaluate(() => document.activeElement && document.activeElement.blur());   /* Ctrl+A is the field's own in a field */
  await p.keyboard.press('Control+a');
  await until(p, async () => (await import('/js/01-core.js')).st.bulk.size === 5);
  await p.uncheck('#showRetired');
  await until(p, async () => (await import('/js/01-core.js')).st.bulk.size === 3);
  await p.keyboard.press('Escape');
  // 3. a search that finds only a retired device: said, and shown for this search only on a click
  await p.fill('#search', 'SN-OLD-1'); await p.locator('#search').press('Escape');
  await p.waitForSelector('#view [data-show-retired]');
  assert.match(await p.textContent('#view .empty'), /No device in the list matches “SN-OLD-1”, but 1 retired one does\./);
  await p.click('#view [data-show-retired]');
  await until(p, () => document.querySelectorAll('#cards .lrow').length === 1);
  assert.deepEqual(await names(), ['r1']);
  assert.equal(await p.isChecked('#showRetired'), true, 'the switch says they are shown');
  assert.deepEqual(await st(), { show: false, kept: '0' }, 'for this search only, not kept');
  await p.fill('#search', ''); await p.locator('#search').press('Escape');
  await until(p, () => document.querySelectorAll('#cards .lrow').length === 3);
  //    a search that finds devices in use and retired ones: how many retired ones it leaves out, over the list
  await p.fill('#search', 'PC-'); await p.locator('#search').press('Escape');
  await until(p, () => document.querySelectorAll('#cards .lrow').length === 2);
  assert.match(await p.textContent('#view .ret-hint'), /Also 2 retired devices match “PC-”\. Show them/);
  assert.ok(await p.$eval('#view .ret-hint', h => !!(h.compareDocumentPosition(document.getElementById('cards')) & Node.DOCUMENT_POSITION_FOLLOWING)), 'over the list');
  await p.fill('#search', ''); await p.locator('#search').press('Escape');
  // 4. Status → Retired: just them, no switch, not dimmed (they are what was asked for)
  await p.click('#statList [data-status="retired"]');
  await until(p, () => document.querySelectorAll('#cards .lrow').length === 2);
  assert.equal(await p.locator('#showRetired').count(), 0);
  assert.equal(await p.locator('#cards .lrow.is-retired').count(), 0);
  await p.click('#statList [data-status="retired"]');
  // 5. the Table: the same switch and count; a retired row dimmed when shown
  await p.evaluate(async () => { (await import('/js/02-views.js')).resetFilters(); const c = await import('/js/01-core.js'); c.st.tab = 'table'; (await import('/js/07-render.js')).render(); });
  await p.waitForSelector('table.grid tbody tr');
  assert.equal(await p.locator('table.grid tbody tr[data-open]').count(), 3);
  assert.match(await p.innerText('#toolbar .tb-retired'), /Show retired \(2\)/);
  await p.check('#showRetired');
  await until(p, () => document.querySelectorAll('table.grid tbody tr[data-open]').length === 5);
  assert.equal(await p.locator('table.grid tbody tr.is-retired').count(), 2);
  assert.equal(await p.getAttribute('table.grid tbody tr[data-open="r1"] input[data-sel]', 'aria-label'), 'Select PC-OLD-1 (retired)');
  //    the CSV of the rows shown follows the switch
  await p.uncheck('#showRetired');
  await until(p, () => document.querySelectorAll('table.grid tbody tr[data-open]').length === 3);
  const csv = await p.evaluate(async () => { const c = await import('/js/01-core.js'); return c.filtered().map(o => o.name).sort().join(','); });
  assert.equal(csv, 'NB-GAMMA,PC-ALPHA,PC-BETA', 'what the exports take');
  //    a column filter that finds only retired devices: said, with a way to show them
  await p.fill('input[aria-label="Filter Name"]', 'OLD');
  await until(p, () => /No device in the list matches these column filters, but 2 retired ones do/.test(document.getElementById('view').textContent));
  assert.match(await p.innerText('#toolbar .tb-retired'), /\(2\)/, 'the switch counts with the column filters');
  await p.click('#view [data-show-retired]');
  await until(p, () => document.querySelectorAll('table.grid tbody tr[data-open]').length === 2);
  await p.fill('input[aria-label="Filter Name"]', '');
  await until(p, () => document.querySelectorAll('table.grid tbody tr[data-open]').length === 3);
  // 6. a person's devices (Settings → Users, Show devices): the switch decides, as everywhere
  await p.evaluate(async () => { const c = await import('/js/01-core.js'), s = await import('/js/04-settings.js'), u = s.USERS[0]; for (const id of ['a', 'r1']) Object.assign(c.byId(id), { uid: u.id, user: u.name }); s.showDevicesOf(u.id); });
  await until(p, () => document.querySelectorAll('table.grid tbody tr[data-open]').length === 1);
  await p.check('#showRetired');
  await until(p, () => document.querySelectorAll('table.grid tbody tr[data-open]').length === 2);
  await p.uncheck('#showRetired');
  // 7. the Overview's "not retired" still works, also with retired devices shown
  await p.evaluate(async () => { (await import('/js/02-views.js')).resetFilters(); const c = await import('/js/01-core.js'); c.st.showRetired = true; c.st.live = true; c.st.tab = 'cards'; (await import('/js/07-render.js')).render(); });
  await until(p, () => document.querySelectorAll('#cards .lrow').length === 3);
  assert.deepEqual(errors, [], 'page errors');
  console.log('retired devices: all checks passed');
} finally { await browser.close(); await new Promise(r => server.close(r)); db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
