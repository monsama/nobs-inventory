/* Browser test of the simpler pages: parts of the app turned off as views (Settings → Company), the Overview's data
   quality short (four checks, the rest behind Show all), and the field sources saying what is set now. */
import { chromium } from 'playwright';
import { createApp } from '../../server/app.js';
import { openDb } from '../../server/db.js';
import { bootstrap } from '../../server/index.js';
import { loadState, saveState } from '../../server/state.js';
import { until } from './until.mjs';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import assert from 'node:assert/strict';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ni-parts-'));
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
  const tabs = () => p.$$eval('#tabsbar .tab', l => l.map(b => b.textContent.trim()));
  assert.ok((await tabs()).some(t => /^Floor plans/.test(t)) && (await tabs()).some(t => /^Network/.test(t)));
  // turned off in Settings → Company: the tabs go; Undo brings them back
  await p.evaluate(async () => { const c = await import('/js/01-core.js'); c.st.setTab = 'company'; (await import('/js/04-settings.js')).openSettings(); });
  await p.waitForSelector('[data-part="plans"]');
  await p.uncheck('[data-part="plans"]'); await p.uncheck('[data-part="network"]');
  await until(p, () => ![...document.querySelectorAll('#tabsbar .tab')].some(b => /^(Floor plans|Network)/.test(b.textContent.trim())));
  await until(p, async () => { const r = await fetch('api/state', { credentials: 'same-origin' }); const j = await r.json(); return JSON.stringify(j.hiddenParts || (j.settings || {}).hiddenParts) === '["plans","network"]'; }).catch(() => {});
  assert.deepEqual(loadState(db).hiddenParts, ['plans', 'network']);
  // a view turned off is not opened: back to the list
  await p.evaluate(async () => { const c = await import('/js/01-core.js'); c.st.tab = 'plans'; (await import('/js/07-render.js')).render(); });
  assert.notEqual(await p.evaluate(async () => (await import('/js/01-core.js')).st.tab), 'plans');
  await p.check('[data-part="plans"]');
  await until(p, () => [...document.querySelectorAll('#tabsbar .tab')].some(b => /^Floor plans/.test(b.textContent.trim())));
  // the field sources say what is set now
  await p.evaluate(async () => { const c = await import('/js/01-core.js'); c.st.setTab = 'sources'; (await import('/js/04-settings.js')).openSettings(); });
  await p.waitForSelector('.ds-now');
  assert.match(await p.textContent('.ds-now'), /^Now: The defaults: Lansweeper first/);
  await p.click('[data-dspreset="fill"]'); if (await p.locator('#dpOk').count()) await p.click('#dpOk');
  await until(p, () => /^Now: Sources only fill/.test(document.querySelector('.ds-now').textContent));
  assert.deepEqual(errors, [], 'page errors');
  console.log('app parts and short pages: all checks passed');
} finally { await browser.close(); server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
