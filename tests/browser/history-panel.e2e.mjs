/* A device's History tab: All changes opens and shows its lines. */
import { chromium } from 'playwright';
import { createApp } from '../../server/app.js';
import { openDb } from '../../server/db.js';
import { bootstrap } from '../../server/index.js';
import { loadState, saveState } from '../../server/state.js';
import { until } from './until.mjs';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import assert from 'node:assert/strict';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ni-histp-'));
const db = openDb(path.join(dir, 'inventory.db'));
bootstrap(db, { NI_ADMIN_PASSWORD: 'adminpass123' }, () => {});
const srv = (id, name, kind) => ({ id, code: 'INV-' + id, type: 'server', name, status: 'active', loc: '', ovr: {}, ...(kind ? { kind } : {}) });
saveState(db, { ...loadState(db), objs: [srv('h1', 'ESX-01', 'host'), srv('v1', 'APP-01', 'vm'), srv('p1', 'BACKUP-01', 'physical'), srv('n1', 'OLD-01')],
  rels: [{ id: 'r1', kind: 'hosted', from: 'v1', to: 'h1' }], history: {} });
const server = await new Promise(r => { const x = createApp({ db }).listen(0, '127.0.0.1', () => r(x)); });
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, args: ['--no-sandbox'] });
const errors = [];
try {
  const p = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
  p.on('pageerror', e => errors.push(e.message));
  await p.goto(`http://127.0.0.1:${server.address().port}/`); await p.waitForSelector('#lgUser');
  await p.fill('#lgUser', 'admin'); await p.fill('#lgPw', 'adminpass123'); await p.click('#lgOk');
  await until(p, async () => (await import('/js/01-core.js')).objs.length === 4);
  await p.evaluate(async () => { (await import('/js/01-core.js')).st.tab = 'cards'; (await import('/js/07-render.js')).render(); });
  await p.evaluate(async () => { const c = await import('/js/01-core.js'); c.HISTORY.h1 = Array.from({length: 9}, (_, i) => ({ t: '2026-12-0' + (i+1) + ' 10:00', msg: 'Line ' + i })); (await import('/js/02-views.js')).openObj('h1'); });
  await p.waitForSelector('[data-otabgo="history"]'); await p.click('[data-otabgo="history"]');
  await p.waitForTimeout(300);
  await p.click('#histPanel > summary'); await p.waitForTimeout(300);
  // All changes opens with its lines (it folds by itself; the panel folding of the page left it open and empty)
  assert.equal(await p.locator('#histPanel li').count(), 9);
  assert.ok((await p.locator('#histPanel ul').boundingBox()).height > 100, 'the lines show');
  await p.click('#histPanel > summary');
  assert.equal(await p.evaluate(() => /** @type {HTMLDetailsElement} */ (document.getElementById('histPanel')).open), false, 'and folds again');
  assert.deepEqual(errors, [], 'page errors');
  console.log('all changes panel: all checks passed');
} finally { await browser.close(); server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
