/* Browser test of how the filters read: each section's counts say what its choices would show with every other filter
   (and the search, and the column filters) as it is, a choice that would show nothing is dimmed; every filter in force is
   a chip in one bar, with one Clear all; a section with a filter is marked; a double-click on a type starts afresh. */
import { chromium } from 'playwright';
import { createApp } from '../../server/app.js';
import { openDb } from '../../server/db.js';
import { bootstrap } from '../../server/index.js';
import { loadState, saveState } from '../../server/state.js';
import { until } from './until.mjs';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import assert from 'node:assert/strict';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ni-facets-'));
const db = openDb(path.join(dir, 'inventory.db'));
bootstrap(db, { NI_ADMIN_PASSWORD: 'adminpass123' }, () => {});
const dev = (id, type, name, status, more = {}) => ({ id, code: 'INV-' + id, type, name, status, loc: 'Bern / EG', ovr: {}, feed: null, added: '2025-01-01T08:00:00.000Z', ...more });
saveState(db, { ...loadState(db), locs: ['Bern / EG', 'Bern / OG'], sites: ['Bern'],
  objs: [
    dev('p1', 'pc', 'PC-01', 'active'), dev('p2', 'pc', 'PC-02', 'active', { loc: 'Bern / OG' }), dev('p3', 'pc', 'PC-03', 'stock'),
    dev('n1', 'notebook', 'NB-01', 'active'), dev('n2', 'notebook', 'NB-02', 'stock'), dev('n3', 'notebook', 'NB-03', 'stock', { warranty: '2020-01-01' }),
    dev('r1', 'pc', 'PC-OLD', 'retired'),
  ], rels: [], history: {} });

const server = await new Promise(r => { const x = createApp({ db }).listen(0, '127.0.0.1', () => r(x)); });
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, args: ['--no-sandbox'] });
const errors = [];
try {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('ni-started', '1'); localStorage.setItem('ni-list-view', '1'); localStorage.setItem('ni-tbl-filters', '1'); localStorage.setItem('ni-name-desc', '0'); } catch { /* none */ } });
  const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
  await p.goto(`http://127.0.0.1:${server.address().port}/`); await p.waitForSelector('#lgUser');
  await p.fill('#lgUser', 'admin'); await p.fill('#lgPw', 'adminpass123'); await p.click('#lgOk');
  await until(p, async () => (await import('/js/01-core.js')).objs.length > 0);
  await p.evaluate(async () => { (await import('/js/01-core.js')).st.tab = 'cards'; (await import('/js/07-render.js')).render(); });
  await p.waitForSelector('#typeList [data-type="pc"]');
  const count = sel => p.$eval(sel, b => b.querySelector('.cnt').textContent.trim());
  const dim = sel => p.$eval(sel, b => b.classList.contains('zero'));
  const chips = () => p.$$eval('#fbar .fchip', l => l.map(c => c.textContent.replace(/×/g, '').replace(/\s+/g, ' ').trim()));

  // nothing picked: the counts are the inventory's (retired devices left out, Status says how many there are)
  assert.equal(await count('#typeList [data-type="pc"]'), '3');
  assert.equal(await count('#statList [data-status="stock"]'), '3');
  assert.equal(await count('#statList [data-status="retired"]'), '1');
  // PC picked: Status counts the PCs, Locations too; a type's own section still counts every type
  await p.click('#typeList [data-type="pc"]');
  await until(p, () => document.querySelector('#statList [data-status="stock"] .cnt').textContent.trim() === '1');
  assert.equal(await count('#statList [data-status="active"]'), '2');
  assert.equal(await count('#statList [data-status="retired"]'), '1');
  assert.equal(await count('#locList [data-loc="Bern / OG"]'), '1');
  assert.equal(await count('#typeList [data-type="notebook"]'), '3');
  // In stock picked too: the types count what is in stock; Warranty ended has none among the PCs in stock: dimmed
  await p.click('#statList [data-status="stock"]');
  await until(p, () => document.querySelector('#typeList [data-type="notebook"] .cnt').textContent.trim() === '2');
  assert.equal(await count('#typeList [data-type="pc"]'), '1');
  assert.equal(await count('#wtyList [data-warranty="ended"]'), '0');
  assert.equal(await dim('#wtyList [data-warranty="ended"]'), true, 'a choice that shows nothing is dimmed');
  assert.equal(await dim('#typeList [data-type="pc"]'), false);
  // the search narrows the counts too
  await p.evaluate(async () => { (await import('/js/01-core.js')).st.q = 'NB-03'; (await import('/js/07-render.js')).render(); });
  await until(p, () => document.querySelector('#typeList [data-type="notebook"] .cnt').textContent.trim() === '1');
  assert.equal(await count('#typeList [data-type="pc"]'), '0');
  assert.deepEqual(await chips(), ['Type: PC', 'Status: In stock', 'Search: “NB-03”']);
  assert.equal(await p.locator('#fbar #clearF').count(), 1, 'one Clear all, in the bar');
  assert.equal(await p.locator('#side #clearF').count(), 0, 'no second one on the left');
  // a section with a filter is marked
  assert.equal(await p.$eval('#side .sidesec[data-sec="types"]', s => s.classList.contains('has-sel')), true);
  assert.equal(await p.$eval('#side .sidesec[data-sec="locs"]', s => s.classList.contains('has-sel')), false);
  // Warranty is a section of its own; the sources' filters are under Sources & data quality
  assert.equal(await p.locator('.sidesec[data-sec="wty"] #wtyList').count(), 1);
  assert.match(await p.textContent('#moreFilters > summary'), /Sources & quality/);
  // Clear all: everything off
  await p.click('#fbar #clearF');
  await until(p, async () => { const c = (await import('/js/01-core.js')).st; return !c.type && !c.status && !c.q; });
  assert.equal(await p.isHidden('#fbar') || (await chips()).length === 0, true);
  // retired shown: a chip says so, × takes it off
  await p.evaluate(async () => { const c = await import('/js/01-core.js'); c.st.showRetired = true; (await import('/js/07-render.js')).render(); });
  await until(p, () => !!document.querySelector('#fbar .fchip[data-fx="showRetired"]'));
  assert.equal(await count('#typeList [data-type="pc"]'), '4', 'retired PCs counted while shown');
  await p.click('#fbar .fchip[data-fx="showRetired"]');
  await until(p, async () => !(await import('/js/01-core.js')).st.showRetired);
  // the Table's column filters: a chip each, named by the column; counted on the left
  await p.evaluate(async () => { const c = await import('/js/01-core.js'); c.st.tab = 'table'; (await import('/js/07-render.js')).render(); });
  await p.waitForSelector('table.grid thead');
  await p.evaluate(async () => { const t = await import('/js/06-topbar.js'); const tv = t.TBL['view:table:0']; const cols = [...document.querySelectorAll('table.grid thead tr:first-child th')].map(th => th.textContent.trim());
    const ci = cols.findIndex(x => /^Name/.test(x)); tv.filters = { [ci]: 'NB' }; t.saveTBL(); (await import('/js/07-render.js')).render(); });
  await until(p, () => /Column Name: “NB”/.test(document.querySelector('#fbar').textContent));
  await until(p, () => document.querySelector('#typeList [data-type="pc"] .cnt').textContent.trim() === '0');
  assert.equal(await count('#typeList [data-type="notebook"]'), '3');
  await p.click('#fbar .fchip[data-fx^="col:"]');
  await until(p, () => !/Column Name/.test(document.querySelector('#fbar').textContent));
  await until(p, () => document.querySelector('#typeList [data-type="pc"] .cnt').textContent.trim() === '3');
  // a double-click on a type: only that type, every other filter off
  await p.evaluate(async () => { const c = await import('/js/01-core.js'); c.st.tab = 'cards'; c.st.status = 'stock'; c.st.loc = 'Bern / EG'; (await import('/js/07-render.js')).render(); });
  await p.dblclick('#typeList [data-type="notebook"]');
  await until(p, async () => { const c = (await import('/js/01-core.js')).st; return c.type === 'notebook' && !c.status && !c.loc; });
  assert.deepEqual(await chips(), ['Type: Notebook']);
  assert.deepEqual(errors, [], 'page errors');
  console.log('filter facets: all checks passed');
} finally { await browser.close(); server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
