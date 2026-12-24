/* Browser test of round 198: a switch's relations say "Plugged in here"; a rack is no case for Data quality; Software
   has Views like Contracts; the count of a VLAN in Settings lists its devices. */
import { chromium } from 'playwright';
import { createApp } from '../../server/app.js';
import { openDb } from '../../server/db.js';
import { bootstrap } from '../../server/index.js';
import { loadState, saveState } from '../../server/state.js';
import { until } from './until.mjs';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import assert from 'node:assert/strict';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ni-r198-'));
const db = openDb(path.join(dir, 'inventory.db'));
bootstrap(db, { NI_ADMIN_PASSWORD: 'adminpass123' }, () => {});
const d = (id, type, name, more) => ({ id, code: 'INV-' + id, type, name, status: 'active', loc: 'Zürich / IT', ovr: {}, serial: 'S-' + id, model: 'M', ...more });
const s0 = loadState(db);
saveState(db, { ...s0, locs: ['Zürich / IT'], history: {}, vlans: [{ vid: 20, name: 'Office' }],
  objs: [d('rk', 'rack', 'RACK-A', { units: 42, serial: '', model: '' }), d('core', 'switch', 'SW-CORE', { ports: 24 }), d('pc', 'pc', 'PC-1', { software: [{ name: 'Office' }] })],
  rels: [{ id: 'r1', from: 'pc', to: 'core', kind: 'connected', port: 3, vlan: 20 }] });
const server = await new Promise(r => { const x = createApp({ db }).listen(0, '127.0.0.1', () => r(x)); });
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, args: ['--no-sandbox'] });
const errors = [];
try {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('ni-started', '1'); localStorage.setItem('ni-list-view', '1'); localStorage.setItem('ni-tbl-filters', '1'); localStorage.setItem('ni-name-desc', '0'); } catch { /* none */ } });
  const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
  await p.goto(base); await p.waitForSelector('#lgUser'); await p.fill('#lgUser', 'admin'); await p.fill('#lgPw', 'adminpass123'); await p.click('#lgOk'); await p.waitForSelector('#cards .lrow');

  // 1. the switch's relations: "Plugged in here"
  await p.evaluate(async () => { const c = await import('/js/01-core.js'); c.st.objTab = 'relations'; c.st.objTabFor = 'core'; (await import('/js/02-views.js')).openObj('core'); });
  await p.waitForSelector('[data-pane="relations"] .relrow');
  assert.match(await p.textContent('[data-pane="relations"] .relrow .k'), /plugged in here/i);

  // 2. a rack is no case for Data quality
  assert.equal(await p.evaluate(async () => { const c = await import('/js/01-core.js'); return c.qualityGap(c.byId('rk')) || Object.values(c.QUALITY).some(q => q[2](c.byId('rk'))); }), false);

  // 3. Software has Views
  await p.evaluate(async () => { const c = await import('/js/01-core.js'); c.st.tab = 'sw'; (await import('/js/07-render.js')).view(); });
  await p.waitForSelector('#toolbar .menu > .menu-btn');
  assert.match(await p.textContent('#toolbar .menu > .menu-btn'), /Views/);

  // 4. Settings → VLANs: the count lists the devices on the VLAN
  await p.evaluate(async () => (await import('/js/04-settings.js')).openSettings());
  await p.evaluate(() => { const b = [...document.querySelectorAll('#setTabs .tab')].find(x => /Network/.test(x.textContent)); b && b.click(); });
  await p.evaluate(() => { const b = [...document.querySelectorAll('#setTabs .tab')].find(x => /VLAN/.test(x.textContent)); b && b.click(); });
  await p.waitForSelector('[data-vused="20"]'); await p.click('[data-vused="20"]');
  await until(p, async () => { const c = await import('/js/01-core.js'); return c.st.tab === 'table' && !!c.st.ids && c.st.ids.ids.join() === 'pc'; });

  assert.deepEqual(errors, []);
  console.log('round 198: all checks passed');
} finally { await browser.close(); server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
