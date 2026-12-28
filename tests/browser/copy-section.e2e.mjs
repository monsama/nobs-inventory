/* Browser test of the copy button on a device's sections: Software as tab-separated rows, Properties as Label: value. */
import { chromium } from 'playwright';
import { createApp } from '../../server/app.js';
import { openDb } from '../../server/db.js';
import { bootstrap } from '../../server/index.js';
import { loadState, saveState } from '../../server/state.js';
import { until } from './until.mjs';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import assert from 'node:assert/strict';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ni-copy-'));
const db = openDb(path.join(dir, 'inventory.db'));
bootstrap(db, { NI_ADMIN_PASSWORD: 'adminpass123' }, () => {});
const s0 = loadState(db);
const dev = (id, name, more = {}) => ({ id, code: 'INV-' + id, type: 'pc', name, status: 'active', loc: '', ovr: {}, feed: null, added: '2026-01-01T08:00:00.000Z', ...more });
saveState(db, { ...s0, locs: ['Zürich / Büro 1'],
  objs: [
    dev('a', 'PC-ANNA', { user: 'Anna Müller', loc: 'Zürich / Büro 1', software: [{ name: 'Mozilla Firefox', version: '128.0' }, { name: '7-Zip', version: '24.08' }], respIn: 'k2' }),
    dev('b', 'PC-BEN', { user: 'Ben Example', software: [{ name: '7-Zip', version: '23.01' }] }),
  ],
  contracts: [
    { id: 'c1', name: 'Support Firewall', kind: 'support', supplier: 'Netz AG', ref: 'SR-4711', cost: 900, per: 'year', devices: [] },
    { id: 'c2', name: 'Lease Notebooks', kind: 'lease', supplier: 'Leasing GmbH', cost: 50, per: 'month', devices: ['a'] },
  ],
  contacts: [
    { id: 'k1', kind: 'external', name: 'Petra Netz', company: 'Netz AG', role: 'Account manager', phone: '+41 31 000 00 00' },
    { id: 'k2', kind: 'internal', name: 'Jörg Intern', role: 'Workplace' },
  ],
  rels: [], history: {} });

const server = await new Promise(r => { const x = createApp({ db }).listen(0, '127.0.0.1', () => r(x)); });
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, args: ['--no-sandbox'] });
const errors = [];
try {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('ni-started', '1'); } catch { /* none */ } });
  const base = `http://127.0.0.1:${server.address().port}`;
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
  const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
  await p.goto(base + '/'); await p.waitForSelector('#lgUser');
  await p.fill('#lgUser', 'admin'); await p.fill('#lgPw', 'adminpass123'); await p.click('#lgOk');
  await until(p, async () => (await import('/js/01-core.js')).objs.length > 0);
  await p.evaluate(async () => (await import('/js/02-views.js')).openObj('a'));
  const head = name => p.locator('#view .obj .panelbox', { has: p.locator(':scope > .hdr', { hasText: name }) }).first();
  await head('Software').locator('.sec-copy').waitFor();
  assert.equal(await head('Software').locator('.sec-copy').getAttribute('aria-label'), 'Copy Software');
  assert.equal(await head('Links').locator('.sec-copy').count(), 0, 'an empty section has nothing to copy');
  // Software: rows of tab-separated cells
  await head('Software').locator('.sec-copy').click();
  await until(p, () => /copied/.test(document.querySelector('#toast').textContent));
  const sw = await p.evaluate(() => navigator.clipboard.readText());
  assert.match(sw, /Mozilla Firefox\t/);
  assert.match(sw, /7-Zip\t/);
  // the section did not fold: the click was the button's
  assert.equal(await head('Software').evaluate(h => h.classList.contains('collapsed')), false);
  // Properties: Label: value
  await head('Properties').locator('.sec-copy').click();
  await until(p, async () => /Name: PC-ANNA/.test(await navigator.clipboard.readText()));
  const props = await p.evaluate(() => navigator.clipboard.readText());
  assert.match(props, /^Name: PC-ANNA$/m);
  assert.match(props, /^Status: In use$/m);
  assert.deepEqual(errors, [], 'page errors');
  console.log('copy sections: all checks passed');
} finally { await browser.close(); server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
