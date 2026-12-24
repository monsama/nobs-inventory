/* Browser test of round 200, software from Intune: a device page says where its software is from; a phone Intune
   manages shows its apps; Settings → Entra & Intune switches the reading of installed apps on and off. */
import { chromium } from 'playwright';
import { createApp } from '../../server/app.js';
import { openDb } from '../../server/db.js';
import { bootstrap } from '../../server/index.js';
import { loadState, saveState } from '../../server/state.js';
import { until } from './until.mjs';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import assert from 'node:assert/strict';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ni-r200-'));
const db = openDb(path.join(dir, 'inventory.db'));
bootstrap(db, { NI_ADMIN_PASSWORD: 'adminpass123' }, () => {});
const d = (id, type, name, more) => ({ id, code: 'INV-' + id, type, name, status: 'active', loc: 'Zürich / IT', ovr: {}, serial: 'S-' + id, model: 'M', ...more });
const s0 = loadState(db);
saveState(db, { ...s0, locs: ['Zürich / IT'], history: {}, objs: [
  d('mac', 'notebook', 'MAC-1', { graph: { intuneId: 'im1', seen: '2026-11-30' }, software: [{ name: 'Slack', version: '4', src: 'Intune' }, { name: 'Tool', version: '' }] }),
  d('ph', 'ios', 'IPHONE-1', { graph: { intuneId: 'im2', seen: '2026-11-30' }, software: [{ name: 'Outlook', version: '4.2', src: 'Intune' }] }),
  d('pc', 'pc', 'PC-1', { software: [{ name: 'Office', version: '16', src: 'Lansweeper' }] }), d('and', 'android', 'ANDROID-1', { graph: { intuneId: 'im3', seen: '2026-11-30' } })], rels: [] });
const server = await new Promise(r => { const x = createApp({ db }).listen(0, '127.0.0.1', () => r(x)); });
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, args: ['--no-sandbox'] });
const errors = [];
try {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('ni-started', '1'); localStorage.setItem('ni-list-view', '1'); localStorage.setItem('ni-tbl-filters', '1'); localStorage.setItem('ni-name-desc', '0'); } catch { /* none */ } });
  const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
  await p.goto(base); await p.waitForSelector('#lgUser'); await p.fill('#lgUser', 'admin'); await p.fill('#lgPw', 'adminpass123'); await p.click('#lgOk'); await p.waitForSelector('#cards .lrow');
  const softHdr = async id => { await p.evaluate(async id => (await import('/js/02-views.js')).openObj(id), id); await p.waitForSelector('.panelbox .hdr:has-text("Software") .cnt:not(:empty)'); return p.textContent('.panelbox .hdr:has-text("Software") .cnt'); };

  // 1. the device page says where the software is from
  assert.match(await softHdr('mac'), /2 installed · from Intune, 1 added by hand/);
  assert.match(await softHdr('pc'), /1 installed · from Lansweeper/);
  // 2. a phone Intune manages shows its apps
  assert.match(await softHdr('ph'), /1 installed · from Intune/);
  assert.ok(await p.locator('[data-swgo="Outlook"]').count());
  //    one without apps keeps its panel, with the Add field, once its software is read
  await p.evaluate(async () => (await import('/js/02-views.js')).openObj('and'));
  await until(p, () => !document.querySelector('.panelbox')?.textContent.includes('Loading the software') && !!document.getElementById('swAdd'));
  //    a package from a sync, removed by hand: said that it comes back
  await p.evaluate(async () => (await import('/js/02-views.js')).openObj('ph')); await p.waitForSelector('[data-swdel]');
  await p.click('[data-swdel]'); await until(p, () => /Intune lists it again at its next sync/.test(document.getElementById('toast').textContent));

  // 3. Settings → Entra & Intune: installed apps on and off
  await p.evaluate(async () => { const c = await import('/js/01-core.js'); c.st.setTab = 'entra'; (await import('/js/04-settings.js')).openSettings(); });
  await p.waitForSelector('#gApps');
  assert.equal(await p.inputValue('#gApps'), 'on', 'read by default');
  await p.selectOption('#gApps', 'off');
  await until(p, () => /installed apps are not read any more/.test(document.getElementById('toast').textContent));
  assert.equal(loadState(db).graph.apps, 'off');
  await p.selectOption('#gApps', 'on');
  await until(p, () => /installed apps are read at the next sync/.test(document.getElementById('toast').textContent));
  assert.equal(loadState(db).graph.apps, 'on');

  assert.deepEqual(errors, []);
  console.log('round 200: all checks passed');
} finally { await browser.close(); server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
