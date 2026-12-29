/* Browser test of Edited on a row: a card says what was changed by hand since the last sync, from the device's history
   (read when the card opens); its foot opens the device's history. */
import { chromium } from 'playwright';
import { createApp } from '../../server/app.js';
import { openDb } from '../../server/db.js';
import { bootstrap } from '../../server/index.js';
import { loadState, saveState } from '../../server/state.js';
import { until } from './until.mjs';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import assert from 'node:assert/strict';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ni-edited-'));
const db = openDb(path.join(dir, 'inventory.db'));
bootstrap(db, { NI_ADMIN_PASSWORD: 'adminpass123' }, () => {});
const dev = (id, type, name, status, more = {}) => ({ id, code: 'INV-' + id, type, name, status, loc: 'Bern / EG', ovr: {}, feed: null, added: '2025-01-01T08:00:00.000Z', ...more });
saveState(db, { ...loadState(db), locs: ['Bern / EG', 'Bern / OG'], sites: ['Bern'],
  objs: [
    dev('e1', 'pc', 'PC-EDIT', 'active', { handAt: new Date().toISOString(), ip: '10.0.0.2' }),
    dev('e2', 'pc', 'PC-PLAIN', 'active'),
  ], rels: [], history: { e1: [{ t: '24.12.2026 09:00', msg: 'IP address changed from 10.0.0.1 to 10.0.0.2 by Administrator', f: 'ip', from: '10.0.0.1', to: '10.0.0.2' }, { t: '24.12.2026 08:00', msg: 'Lansweeper: model filled in: X' }] } });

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
  await p.evaluate(async () => { (await import('/js/01-core.js')).st.tab = 'cards'; (await import('/js/07-render.js')).render(); });
  await p.waitForSelector('#cards .lrow[data-open="e1"] .st-ico.edited[data-edited]');
  assert.equal(await p.locator('#cards .lrow[data-open="e2"] .st-ico.edited').count(), 0);
  await p.hover('#cards .lrow[data-open="e1"] .st-ico.edited');
  await p.waitForSelector('#usedByPop');
  const card = await p.textContent('#usedByPop');
  assert.match(card, /PC-EDIT: edited by hand/);
  assert.match(card, /IP address changed from 10\.0\.0\.1 to 10\.0\.0\.2/);
  assert.match(card, /Administrator/);
  assert.doesNotMatch(card, /model filled in/, 'a sync\'s change is not one made by hand');
  // by keyboard: Escape closes the card, Enter on the pencil opens it again
  await p.focus('#cards .lrow[data-open="e1"] .st-ico.edited'); await p.keyboard.press('Escape');
  await until(p, () => !document.querySelector('#usedByPop'));
  await p.focus('#cards .lrow[data-open="e1"] .st-ico.edited'); await p.keyboard.press('Enter');
  await p.waitForSelector('#usedByPop');
  await p.click('#usedByPop [data-ubfoot]');
  await until(p, async () => { const c = (await import('/js/01-core.js')).st; return c.tab === 'e1' && c.objTab === 'history'; });
  // on its page: Edited in the header, and the field changed marked at its label, with what changed
  await p.waitForSelector('#toolbar .mk-hand[data-edited]');
  await until(p, () => !!document.querySelector('label[for="f_e1_ip"].lbl-edited'));
  assert.match(await p.getAttribute('label[for="f_e1_ip"]', 'title'), /IP address changed from 10\.0\.0\.1 to 10\.0\.0\.2 by Administrator/);
  assert.equal(await p.locator('label.lbl-edited').count(), 1, 'only the field edited');
  await p.hover('#toolbar .mk-hand'); await p.waitForSelector('#usedByPop');
  assert.match(await p.textContent('#usedByPop'), /PC-EDIT: edited by hand/);
  // a type changed by hand (a drop onto a type) is Edited too: the pencil in the list, the dot at the Type label
  await p.evaluate(async () => { (await import('/js/drag-type.js')).changeTypes(['e2'], 'notebook'); const c = (await import('/js/01-core.js')).st; c.tab = 'cards'; (await import('/js/07-render.js')).render(); });
  await p.waitForSelector('#cards .lrow[data-open="e2"] .st-ico.edited');
  await p.evaluate(async () => (await import('/js/02-views.js')).openObj('e2'));
  await until(p, () => !!document.querySelector('label[for="f_e2_type"].lbl-edited'));
  assert.match(await p.getAttribute('label[for="f_e2_type"]', 'title'), /Type changed from PC to Notebook by Administrator/);
  assert.deepEqual(errors, [], 'page errors');
  console.log('edited card: all checks passed');
} finally { await browser.close(); server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
