/* Sync now for Lansweeper by its push script: once the script checks in, the Sync menu has a Sync button for it. A click
   asks for a push, the menu says it is waiting, and the push the script brings at its next check-in ends it. Before the
   first check-in, Lansweeper shows "by push" as before. */
import { chromium } from 'playwright';
import { createApp } from '../../server/app.js';
import { openDb } from '../../server/db.js';
import { bootstrap } from '../../server/index.js';
import { loadState, saveState } from '../../server/state.js';
import { until } from './until.mjs';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import assert from 'node:assert/strict';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ni-syncreq-'));
const db = openDb(path.join(dir, 'inventory.db'));
bootstrap(db, { NI_ADMIN_PASSWORD: 'adminpass123' }, () => {});
saveState(db, { ...loadState(db), lsSource: 'push', objs: [], rels: [], history: {} });
const TOKEN = 'sync-request-token-1';
const server = await new Promise(r => { const x = createApp({ db, feedToken: TOKEN }).listen(0, '127.0.0.1', () => r(x)); });
const base = `http://127.0.0.1:${server.address().port}`;
const fromScript = (p, body) => fetch(base + p, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + TOKEN }, body: JSON.stringify(body) }).then(r => r.json());
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, args: ['--no-sandbox'] });
const errors = [];
try {
  const p = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
  p.on('pageerror', e => errors.push(e.message));
  await p.goto(base + '/'); await p.waitForSelector('#lgUser');
  await p.fill('#lgUser', 'admin'); await p.fill('#lgPw', 'adminpass123'); await p.click('#lgOk');
  await p.waitForSelector('#syncBtn');
  // before the script checks in: by push, no button
  await p.click('#syncBtn'); await p.waitForSelector('#syncMenu');
  assert.match(await p.textContent('#syncMenu'), /Lansweeper.*by push/s);
  assert.equal(await p.locator('#syncMenu [data-sync="lansweeper"]').count(), 0);
  await p.keyboard.press('Escape');
  // the script checks in: the page learns it and offers Sync
  assert.deepEqual(await fromScript('/api/feed/check-in', { every: 2 }), { push: false });
  await p.evaluate(async () => { await (await import('/js/07-render.js')).reloadFromServer(); (await import('/js/07-render.js')).render(); });
  await p.click('#syncBtn'); await p.waitForSelector('#syncMenu [data-sync="lansweeper"]');
  assert.match(await p.textContent('#syncMenu'), /On request: the Lansweeper server checks in every 2 minutes, last at \d\d:\d\d/);
  // Sync: asked, waiting
  await p.click('#syncMenu [data-sync="lansweeper"]');
  await until(p, () => /Requested at \d\d:\d\d: the Lansweeper server picks it up within 2 minutes/.test(document.querySelector('#syncMenu').textContent));
  assert.match(await p.textContent('#syncMenu [data-sync="lansweeper"]'), /Waiting…/);
  // the script's next check-in takes it and pushes
  assert.deepEqual(await fromScript('/api/feed/check-in', { every: 2 }), { push: true });
  await until(p, () => /Pushing since/.test(document.querySelector('#syncMenu').textContent));
  await fromScript('/api/feed/push', { records: [{ name: 'PC-NOW', serial: 'N1', assetType: 'Windows' }] });
  await until(p, () => /^Lansweeper: /.test(document.querySelector('#toast').textContent) && !document.querySelector('#toast').classList.contains('err'));
  await until(p, () => /On request/.test(document.querySelector('#syncMenu').textContent));
  assert.equal(await p.locator('#syncMenu [data-sync="lansweeper"]').textContent(), 'Sync');
  assert.deepEqual(errors, [], 'page errors');
  console.log('sync on request: all checks passed');
} finally { await browser.close(); server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
