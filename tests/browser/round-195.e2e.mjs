/* Browser test of round 195, the ways to a switch's ports: Network → Ports starts with every switch as a card by site
   and room; its search finds a port ("core 9") and the device on a port; inside, All switches leads back and ‹ › go to
   the one before and after; Ports is a tab of the switch's own page; the List's port chip opens it; a plugged-in
   device names its switch and port, one click to that port. */
import { chromium } from 'playwright';
import { createApp } from '../../server/app.js';
import { openDb } from '../../server/db.js';
import { bootstrap } from '../../server/index.js';
import { loadState, saveState } from '../../server/state.js';
import { until } from './until.mjs';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import assert from 'node:assert/strict';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ni-r195-'));
const db = openDb(path.join(dir, 'inventory.db'));
bootstrap(db, { NI_ADMIN_PASSWORD: 'adminpass123' }, () => {});
const d = (id, type, name, more) => ({ id, code: 'INV-' + id, type, name, status: 'active', loc: 'Zürich / IT', ovr: {}, serial: 'S-' + id, model: 'M', ...more });
const s0 = loadState(db);
saveState(db, { ...s0, locs: ['Zürich / IT', 'Zürich / OG 2'], history: {},
  objs: [d('core', 'switch', 'SW-CORE', { ports: 24, sfp: 4 }), d('flr', 'switch', 'SW-FLOOR', { ports: 8, loc: 'Zürich / OG 2' }), d('srv', 'server', 'SRV-NOPORTS'),
    d('pc', 'pc', 'PC-ANNA', { user: 'Anna Muster' }), d('pc2', 'pc', 'PC-LOOSE')],
  rels: [{ id: 'r1', from: 'pc', to: 'core', kind: 'connected', port: 9 }, { id: 'u1', from: 'flr', to: 'core', kind: 'connected', port: 24 }] });
const server = await new Promise(r => { const x = createApp({ db }).listen(0, '127.0.0.1', () => r(x)); });
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, args: ['--no-sandbox'] });
const errors = [];
const st = (p, k) => p.evaluate(async k => (await import('/js/01-core.js')).st[k], k);
try {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('ni-started', '1'); } catch { /* none */ } });
  const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
  await p.goto(base); await p.waitForSelector('#lgUser'); await p.fill('#lgUser', 'admin'); await p.fill('#lgPw', 'adminpass123'); await p.click('#lgOk'); await p.waitForSelector('#cards .lrow');

  // 1. Network → Ports: every switch as a card, by site and room; a server without ports is not one
  await p.click('#tabsbar [data-tab=net]'); await p.waitForSelector('#view .sw-card');
  assert.deepEqual(await p.$$eval('#view .sw-site', h => h.map(x => x.textContent)), ['Zürich / IT', 'Zürich / OG 2']);
  assert.deepEqual(await p.$$eval('#view [data-swgo]', b => b.map(x => x.dataset.swgo)), ['core', 'flr']);
  assert.match(await p.textContent('#view [data-swgo="core"]'), /2 of 28 in use/);
  assert.match(await p.textContent('#view [data-swgo="flr"]'), /uplink to SW-CORE · 24/);

  // 2. the search: a port, and the device on a port by its user
  await p.fill('#swFind', 'core 9'); await p.waitForSelector('#view .sw-hit');
  assert.match(await p.textContent('#view .sw-hit'), /SW-CORE · 9.*PC-ANNA/);
  await p.fill('#swFind', 'anna'); await p.waitForSelector('#view .sw-hit');
  assert.equal(await p.$$eval('#view .sw-hit', h => h.length), 1);
  await p.click('#view .sw-hit');
  await p.waitForSelector('#portsDevice'); assert.equal(await p.inputValue('#portsDevice'), 'core'); assert.equal(await st(p, 'portNo'), 9);

  // 3. inside: the next switch, then back to all of them
  await p.click('#portsNext'); await until(p, () => document.querySelector('#portsDevice').value === 'flr');
  await p.click('#portsPrev'); await until(p, () => document.querySelector('#portsDevice').value === 'core');
  await p.click('#portsAll'); await p.waitForSelector('#view .sw-card');

  // 4./5. the List's port chip opens the switch's own page on its Ports tab
  await p.evaluate(async () => { const c = await import('/js/01-core.js'); c.st.swQ = ''; c.st.tab = 'cards'; (await import('/js/07-render.js')).view(); });
  await p.waitForSelector('[data-goports="core"]'); await p.click('[data-goports="core"]');
  await p.waitForSelector('#objPorts .port');
  assert.equal(await p.getAttribute('[data-otabgo="ports"]', 'aria-selected'), 'true');
  //    a port picked there stays picked while the page is drawn again
  await p.click('#objPorts .port[data-port="3"]'); await p.waitForSelector('#objPorts .port.sel[data-port="3"]');

  // 6. a plugged-in device names its switch and port; one click to that port
  await p.evaluate(async () => (await import('/js/02-views.js')).openObj('pc')); await p.waitForSelector('[data-netport]');
  assert.equal((await p.textContent('[data-netport]')).trim(), 'SW-CORE · 9');
  await p.click('[data-netport]'); await p.waitForSelector('#objPorts .port.sel[data-port="9"]');
  assert.equal(await st(p, 'open') .then(o => o.includes('core')), true);
  //    a device on no port has no Network fact
  await p.evaluate(async () => (await import('/js/02-views.js')).openObj('pc2')); await p.waitForSelector('.ofacts');
  assert.equal(await p.$('[data-netport]'), null);

  assert.deepEqual(errors, []);
  console.log('round 195: all checks passed');
} finally { await browser.close(); server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
