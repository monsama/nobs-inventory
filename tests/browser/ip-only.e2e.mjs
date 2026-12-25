/* Browser test of Sources & quality → Lansweeper → Named only by an IP address: devices only Lansweeper knows, named by
   an IP address with no serial number; the bar over them retires those not seen for 30 days in one go. */
import { chromium } from 'playwright';
import { createApp } from '../../server/app.js';
import { openDb } from '../../server/db.js';
import { bootstrap } from '../../server/index.js';
import { loadState, saveState } from '../../server/state.js';
import { until } from './until.mjs';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import assert from 'node:assert/strict';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ni-iponly-'));
const db = openDb(path.join(dir, 'inventory.db'));
bootstrap(db, { NI_ADMIN_PASSWORD: 'adminpass123' }, () => {});
const dev = (id, type, name, status, more = {}) => ({ id, code: 'INV-' + id, type, name, status, loc: 'Bern / EG', ovr: {}, feed: null, added: '2025-01-01T08:00:00.000Z', ...more });
saveState(db, { ...loadState(db), locs: ['Bern / EG', 'Bern / OG'], sites: ['Bern'],
  objs: [
    dev('i1', 'other', '10.1.2.3', 'active', { feed: { sys: 'Lansweeper', ref: '1', scanned: '2026-01-10' } }),
    dev('i2', 'other', '10.1.2.4', 'active', { feed: { sys: 'Lansweeper', ref: '2', scanned: new Date().toISOString().slice(0, 10) } }),
    dev('i3', 'other', '10.1.2.5', 'active', { feed: { sys: 'Lansweeper', ref: '3', scanned: '2026-01-10' }, serial: 'SN-1' }),
    dev('i4', 'pc', '10.1.2.6', 'active', { feed: { sys: 'Lansweeper', ref: '4', scanned: '2026-01-10' }, inAd: true }),
    dev('p1', 'pc', 'PC-01', 'active', { feed: { sys: 'Lansweeper', ref: '5', scanned: '2026-01-10' } }),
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
  await p.evaluate(async () => { const c = await import('/js/01-core.js'); c.st.tab = 'cards'; (await import('/js/07-render.js')).render(); });
  await p.evaluate(() => { document.querySelector('#moreFilters').open = true; });
  await p.waitForSelector('#chkList [data-iponly]');
  // two: only Lansweeper, named by an IP address, no serial (one with a serial and one in AD are not)
  assert.equal((await p.textContent('#chkList [data-iponly] .cnt')).trim(), '2');
  await p.click('#chkList [data-iponly]');
  await until(p, async () => { const c = await import('/js/01-core.js'); return c.filtered().map(o => o.id).sort().join() === 'i1,i2'; });
  assert.match(await p.textContent('#fbar'), /Named only by an IP address/);
  // the bar: the one not seen for 30 days, retired in one go, with the reason said
  await p.waitForSelector('[data-ipretire]');
  assert.match(await p.textContent('#fbar'), /1 device not seen for 30 days/);
  await p.click('[data-ipretire]');
  await p.waitForSelector('#grOk');
  assert.equal(await p.inputValue('#grWhy'), 'Named only by an IP address, not seen for 30 days');
  await p.click('#grOk');
  await until(p, async () => (await import('/js/01-core.js')).byId('i1').status === 'retired');
  assert.equal(await p.evaluate(async () => (await import('/js/01-core.js')).byId('i2').status), 'active', 'one seen lately stays');
  await until(p, () => !document.querySelector('[data-ipretire]'));
  // its chip takes the filter off; a saved view keeps it
  await p.click('#fbar .fchip[data-fx="ipOnly"]');
  await until(p, async () => !(await import('/js/01-core.js')).st.ipOnly);
  assert.deepEqual(errors, [], 'page errors');
  console.log('named only by an IP address: all checks passed');
} finally { await browser.close(); server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
