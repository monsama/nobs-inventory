/* Browser test of the Table with the List's look: the Detail and Notes columns, the Like the List column set, and Group by
   with groups that fold away. */
import { chromium } from 'playwright';
import { createApp } from '../../server/app.js';
import { openDb } from '../../server/db.js';
import { bootstrap } from '../../server/index.js';
import { loadState, saveState } from '../../server/state.js';
import { until } from './until.mjs';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import assert from 'node:assert/strict';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ni-tlook-'));
const db = openDb(path.join(dir, 'inventory.db'));
bootstrap(db, { NI_ADMIN_PASSWORD: 'adminpass123' }, () => {});
const dev = (id, type, name, status, more = {}) => ({ id, code: 'INV-' + id, type, name, status, loc: 'Bern / EG', ovr: {}, feed: null, added: '2025-01-01T08:00:00.000Z', ...more });
saveState(db, { ...loadState(db), locs: ['Bern / EG', 'Bern / OG'], sites: ['Bern'],
  objs: [
    dev('p1', 'pc', 'PC-01', 'active', { os: 'Windows 11 Pro' }), dev('p2', 'pc', 'PC-02', 'active', { loc: 'Bern / OG' }), dev('p3', 'pc', 'PC-03', 'stock'),
    dev('n1', 'notebook', 'NB-01', 'active'), dev('n2', 'notebook', 'NB-02', 'stock'), dev('n3', 'notebook', 'NB-03', 'stock', { warranty: '2020-01-01' }),
    dev('r1', 'pc', 'PC-OLD', 'retired'),
  ], rels: [], history: {} });

const server = await new Promise(r => { const x = createApp({ db }).listen(0, '127.0.0.1', () => r(x)); });
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, args: ['--no-sandbox'] });
const errors = [];
try {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('ni-started', '1'); localStorage.setItem('ni-tbl-filters', '1'); localStorage.setItem('ni-name-desc', '0'); } catch { /* none */ } });
  const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
  await p.goto(`http://127.0.0.1:${server.address().port}/`); await p.waitForSelector('#lgUser');
  await p.fill('#lgUser', 'admin'); await p.fill('#lgPw', 'adminpass123'); await p.click('#lgOk');
  await until(p, async () => (await import('/js/01-core.js')).objs.length > 0);
  await p.evaluate(async () => { (await import('/js/01-core.js')).st.tab = 'cards'; (await import('/js/07-render.js')).render(); });
  await p.waitForSelector('#typeList [data-type="pc"]');
  await p.evaluate(async () => { (await import('/js/01-core.js')).st.tab = 'table'; (await import('/js/07-render.js')).render(); });
  await p.waitForSelector('table.grid');
  // the column set Like the List: type, user, location, IP, detail, notes, last seen
  await p.evaluate(() => document.querySelector('#colMenu .menubox').showPopover());
  await p.click('[data-colpreset="list"]');
  await until(p, () => !!document.querySelector('table.grid th[data-ck="chips"]'));
  const heads = await p.$$eval('table.grid thead tr:first-child th[data-ck]', l => l.map(th => th.dataset.ck));
  assert.deepEqual(heads, ['name', 'type', 'loc', 'user', 'ip', 'detail', 'chips', 'seen'].filter(k => heads.includes(k)));
  for (const k of ['detail', 'chips', 'type', 'loc']) assert.ok(heads.includes(k), k);
  assert.equal(heads.includes('code'), false, 'the code is not in the List set');
  const row = name => p.locator('table.grid tbody tr', { has: p.locator(`text=${name}`) });
  assert.match(await row('PC-01').locator('td.t-det').textContent(), /Windows 11 Pro/);
  assert.equal(await row('PC-03').locator('td.t-chips .st-ico.stock').count(), 1, 'In stock shows as its icon in Notes');
  assert.equal(await p.locator('td.t-chips .st-txt:visible').count(), 0, 'the icons, not their words');
  // Group by Type: a heading row per type; folded, its rows go and the heading stays
  await p.selectOption('#tgrp', 'type');
  await until(p, () => document.querySelectorAll('tr.tgrp').length === 2);
  assert.deepEqual(await p.$$eval('tr.tgrp .grphdr', l => l.map(b => b.textContent.replace(/\s+/g, ' ').trim())), ['Notebook 3', 'PC 3']);
  // Shift + click picks the rows between, in the order drawn: a folded group's rows are never picked
  await p.click('[data-tgrp="PC"]');
  await until(p, () => !document.querySelector('[data-sel="p1"]'));
  await p.click('[data-sel="n1"]'); await p.click('[data-sel="n3"]', { modifiers: ['Shift'] });
  assert.deepEqual(await p.evaluate(async () => [...(await import('/js/01-core.js')).st.bulk].sort()), ['n1', 'n2', 'n3'], 'only the rows shown between');
  await p.evaluate(async () => { const c = await import('/js/01-core.js'); c.st.bulk = new Set(); (await import('/js/07-render.js')).render(); });
  await p.click('[data-tgrp="PC"]'); await p.waitForSelector('[data-sel="p1"]');
  await p.click('[data-tgrp="PC"]');
  await until(p, () => !document.querySelector('[data-sel="p1"]'));
  assert.equal(await p.isVisible('[data-tgrp="PC"]'), true, 'a folded group keeps its heading');
  assert.equal(await p.getAttribute('[data-tgrp="PC"]', 'aria-expanded'), 'false');
  await p.click('[data-tgrp="PC"]');
  await p.waitForSelector('[data-sel="p1"]');
  await p.selectOption('#tgrp', 'none');
  await until(p, () => !document.querySelector('tr.tgrp'));
  // the filter row on request: Filter hides and shows it (kept on here by the tests' choice)
  assert.equal(await p.isVisible('table.grid tr.fr'), true);
  /* It sticks under the headings, never over them: its top is at least as low as their height. */
  const [headH, filterTop] = await p.evaluate(() => [document.querySelector('table.grid thead tr:first-child th').getBoundingClientRect().height, parseFloat(getComputedStyle(document.querySelector('table.grid tr.fr th')).top)]);
  assert.ok(filterTop >= headH - 0.5, `the filter row sticks at ${filterTop}px, under headings ${headH}px tall`);
  await p.click('#fltBtn');
  await until(p, () => !document.querySelector('table.grid tr.fr') || getComputedStyle(document.querySelector('table.grid tr.fr')).display === 'none');
  assert.equal(await p.getAttribute('#fltBtn', 'aria-pressed'), 'false');
  await p.click('#fltBtn');
  await until(p, () => getComputedStyle(document.querySelector('table.grid tr.fr')).display !== 'none');
  // the description in grey under the name, and kept out of the name's text (sort, filter, export)
  await p.evaluate(async () => { (await import('/js/01-core.js')).byId('p1').purpose = 'Reception desk'; (await import('/js/07-render.js')).render(); });
  await p.evaluate(() => document.querySelector('#colMenu .menubox').showPopover());
  await p.check('#colDesc');
  await until(p, () => !!document.querySelector('table.grid td.n .n-desc'));
  assert.match(await row('PC-01').locator('td.n .n-desc').textContent(), /Reception desk/);
  // rows with more room
  await p.evaluate(() => document.querySelector('#colMenu .menubox').showPopover());
  await p.click('[data-rows="comfy"]');
  await until(p, () => document.querySelector('table.grid').classList.contains('comfy'));
  await p.evaluate(() => document.querySelector('#colMenu .menubox').showPopover());
  await p.click('[data-rows="compact"]');
  await until(p, () => !document.querySelector('table.grid').classList.contains('comfy'));
  // Choose columns…: by topic, and a search narrows them
  await p.evaluate(() => { document.querySelector('#colMenu .menubox').showPopover(); document.querySelector('#colPick').open = true; });
  assert.ok((await p.$$eval('.colgrp-h', l => l.map(x => x.textContent))).includes('Network'));
  await p.fill('#colFind', 'mac');
  assert.deepEqual(await p.$$eval('.colpick-i:not([hidden])', l => l.map(x => x.textContent.trim())), ['MAC']);
  await p.keyboard.press('Escape');
  // a fresh browser: the List is the devices view, no Table tab; the Table opened (for a job) shows the List's
  // columns at first, the filter row on request and the description under the name
  {
    const c2 = await browser.newContext({ viewport: { width: 1400, height: 900 } });
    await c2.addInitScript(() => { try { localStorage.setItem('ni-started', '1'); } catch { /* none */ } });
    const q = await c2.newPage(); q.on('pageerror', e => errors.push(e.message));
    await q.goto(`http://127.0.0.1:${server.address().port}/`); await q.waitForSelector('#lgUser');
    await q.fill('#lgUser', 'admin'); await q.fill('#lgPw', 'adminpass123'); await q.click('#lgOk');
    await q.waitForSelector('#cards .lrow');
    assert.equal(await q.evaluate(async () => (await import('/js/01-core.js')).st.tab), 'cards');
    assert.equal(await q.locator('#toolbar [data-vsw="table"]').count(), 0, 'no Table tab in the switch');
    await q.evaluate(async () => { (await import('/js/01-core.js')).st.tab = 'table'; (await import('/js/07-render.js')).render(); });
    await q.waitForSelector('#toolbar [data-vsw="table"].on');   /* opened for a job: in the switch while open, to go back */
    await q.waitForSelector('table.grid th[data-ck]');
    assert.ok(await q.locator('table.grid th[data-ck="chips"]').count(), 'the Table shows the List\'s columns at first');
    assert.equal(await q.locator('table.grid th[data-ck="code"]').count(), 0);
    assert.equal(await q.isVisible('table.grid tr.fr'), false, 'the filter row waits for Filter');
    assert.equal(await q.evaluate(() => document.querySelector('table.grid').classList.contains('ndesc')), true, 'the description under the name at first');
    await c2.close();
  }
  assert.deepEqual(errors, [], 'page errors');
  console.log('table with the list look: all checks passed');
} finally { await browser.close(); server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
