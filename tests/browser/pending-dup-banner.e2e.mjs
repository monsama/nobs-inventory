/* A waiting record that is a second record of a device: one banner (not a Pending and a duplicate banner), with Open,
   Other ways and Merge; Merge folds it in. */
import { chromium } from 'playwright';
import { createApp } from '../../server/app.js';
import { openDb } from '../../server/db.js';
import { bootstrap } from '../../server/index.js';
import { loadState, saveState } from '../../server/state.js';
import { until, storedBy } from './until.mjs';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import assert from 'node:assert/strict';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ni-dup-'));
const db = openDb(path.join(dir, 'inventory.db'));
bootstrap(db, { NI_ADMIN_PASSWORD: 'adminpass123' }, () => {});
const day = new Date().toLocaleDateString('de-CH', { day: '2-digit', month: '2-digit', year: 'numeric' });
saveState(db, { ...loadState(db), feedOn: true, objs: [
  { id: 'a', code: 'INV-2281', type: 'server', kind: 'virtual', name: 'ACMEDC03', serial: 'VMware-42 1a 2b', ip: '10.1.103.34', mac: '00:50:56:aa:bb:cc', status: 'active', feed: { sys: 'Lansweeper', ref: '2281' } },
  { id: 'b', code: 'INV-2280', type: 'server', kind: 'virtual', name: 'ACMEDC03', serial: '', ip: '10.1.103.34', mac: '00:50:56:aa:bb:cc', status: 'active', feed: { sys: 'Lansweeper', ref: '2280', assetType: 'Virtual Machine' }, review: { src: 'lansweeper', at: day + ' 08:00', vm: 'a' } },
  { id: 'c', code: 'INV-0031', type: 'pc', name: 'PC-30', serial: 'Q30', status: 'active', feed: null },
  { id: 'd', code: 'INV-0032', type: 'pc', name: 'PC-30', serial: 'Q30', status: 'active', feed: null, review: { src: 'ad', at: day + ' 08:00' } },
], rels: [], history: {} });
const server = await new Promise(r => { const x = createApp({ db }).listen(0, '127.0.0.1', () => r(x)); });
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, args: ['--no-sandbox'] });
const errors = [];
try {
  for (const [w, h, , tag] of [[1400, 700, 2, 'wide'], [390, 800, 2, 'phone']]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
    await ctx.addInitScript(() => { try { localStorage.setItem('ni-started', '1'); } catch { /* none */ } });
    const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
    await p.goto(`http://127.0.0.1:${server.address().port}/`); await p.waitForSelector('#lgUser');
    await p.fill('#lgUser', 'admin'); await p.fill('#lgPw', 'adminpass123'); await p.click('#lgOk');
    await until(p, async () => (await import('/js/01-core.js')).objs.length > 0);
    for (const id of ['b', 'd']) {
      await p.evaluate(async i => (await import('/js/02-views.js')).openObj(i), id);
      await p.waitForSelector('.rv-banner');
      const n = await p.locator('.rv-banner').count();
      assert.equal(n, 1, 'one banner');
    }
    if (tag === 'wide') {
      await p.evaluate(async () => (await import('/js/02-views.js')).openObj('b'));
      await p.click('[data-rvpage=open]'); await until(p, async () => (await import('/js/01-core.js')).st.tab === 'a');
      await p.evaluate(async () => (await import('/js/02-views.js')).openObj('b'));
      await p.click('[data-rvpage=resolve]'); await p.waitForSelector('[name=dupWay]'); await p.keyboard.press('Escape');
      await p.click('[data-rvpage=merge]');
      await storedBy(() => loadState(db), st => st.objs.find(o => o.id === 'b').review.merged === 'a', 8000);
    }
    await ctx.close();
  }
  assert.deepEqual(errors, []);
  console.log('pending duplicate banner: all checks passed');
} finally { await browser.close(); server.close(); }
