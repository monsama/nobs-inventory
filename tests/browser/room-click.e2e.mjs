/* A room or an AD location in the list shows every device there (a filter chip), by click or Enter, instead of opening the card. */
import { chromium } from 'playwright';
import { createApp } from '../../server/app.js';
import { openDb } from '../../server/db.js';
import { bootstrap } from '../../server/index.js';
import { loadState, saveState } from '../../server/state.js';
import { until } from './until.mjs';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import assert from 'node:assert/strict';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ni-room-'));
const db = openDb(path.join(dir, 'inventory.db'));
bootstrap(db, { NI_ADMIN_PASSWORD: 'adminpass123' }, () => {});
const d = (id, n, name, extra) => ({ id, code: 'INV-' + String(n).padStart(4, '0'), type: 'pc', name, status: 'active', feed: null, ...extra });
saveState(db, { ...loadState(db), locs: ['HQ', 'HQ / Werkstatt', 'HQ / IT'], objs: [
  d('a', 1, 'PC-1', { loc: 'HQ / Werkstatt' }), d('b', 2, 'PC-2', { loc: 'HQ / Werkstatt' }), d('c', 3, 'PC-3', { loc: 'HQ / IT' }),
  d('e', 4, 'NB-1', { inAd: true, ad: { location: 'Aussendienst' } }), d('f', 5, 'NB-2', { inAd: true, ad: { location: 'Aussendienst' } }), d('g', 6, 'NB-3', { inAd: true, ad: { location: 'Home Office' } }),
], rels: [], history: {} });
const server = await new Promise(r => { const x = createApp({ db }).listen(0, '127.0.0.1', () => r(x)); });
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, args: ['--no-sandbox'] });
const errors = [];
try {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 700 }, deviceScaleFactor: 1 });
  await ctx.addInitScript(() => { try { localStorage.setItem('ni-started', '1'); } catch { /* none */ } });
  const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
  await p.goto(`http://127.0.0.1:${server.address().port}/`); await p.waitForSelector('#lgUser');
  await p.fill('#lgUser', 'admin'); await p.fill('#lgPw', 'adminpass123'); await p.click('#lgOk');
  await until(p, async () => (await import('/js/01-core.js')).objs.length > 0);
  await p.evaluate(async () => { const c = await import('/js/01-core.js'); c.st.tab = 'cards'; (await import('/js/07-render.js')).view(); });
  await p.waitForSelector('.lrow');
  assert.equal(await p.locator('[data-godirloc]').count(), 3); assert.equal(await p.locator('[data-goloc]').count(), 3);
  await p.locator('[data-goloc="HQ / Werkstatt"]').first().click();
  await until(p, async () => (await import('/js/01-core.js')).st.loc === 'HQ / Werkstatt');
  assert.equal(await p.locator('.lrow').count(), 2, 'the two devices of the room');
  assert.equal(await p.locator('.fchip[data-fx=loc]').count(), 1);
  assert.ok(!(await p.evaluate(async () => (await import('/js/01-core.js')).st.tab)).startsWith('o'), 'no device opened');
  await p.click('.fchip[data-fx=loc]');
  await p.waitForSelector('[data-godirloc="Aussendienst"]');
  await p.locator('[data-godirloc="Aussendienst"]').first().focus(); await p.keyboard.press('Enter');
  await until(p, async () => (await import('/js/01-core.js')).st.dirLoc === 'Aussendienst');
  assert.equal(await p.locator('.lrow').count(), 2, 'the two devices with that AD location');
  assert.deepEqual(errors, []);
  console.log('room click: all checks passed');
} finally { await browser.close(); server.close(); }
