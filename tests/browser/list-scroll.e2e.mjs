/* Picking a row in the List after scrolling down: the list is drawn again and stays where it was (the focus goes back to
   the tick without scrolling to it by the estimated height of rows not drawn yet). */
import { chromium } from 'playwright';
import { createApp } from '../../server/app.js';
import { openDb } from '../../server/db.js';
import { bootstrap } from '../../server/index.js';
import { loadState, saveState } from '../../server/state.js';
import { mergeRecords } from '../../server/feed.js';
import { seedBasics } from '../helpers.js';
import { until } from './until.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ni-scr-'));
const db = openDb(path.join(dir, 'inventory.db'));
bootstrap(db, { NI_ADMIN_PASSWORD: 'adminpass123' }, () => {});
seedBasics(db);
const s = loadState(db);
mergeRecords(s, Array.from({ length: 120 }, (_, i) => ({ name: 'PC-' + String(i).padStart(3,'0'), serial: 'S' + i, ip: '10.9.0.' + (i + 1), assetType: 'Windows', model: 'HP', ref: String(900 + i) })), new Date());
saveState(db, s);
const server = await new Promise(r => { const x = createApp({ db }).listen(0, '127.0.0.1', () => r(x)); });
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, args: ['--no-sandbox'] });
try {
  const lctx = await browser.newContext({ viewport: { width: 1500, height: 900 } });
  await lctx.addInitScript(() => { try { localStorage.setItem('ni-tbl-filters', '1'); localStorage.setItem('ni-name-desc', '0'); } catch { /* none */ } });   /* the List, not the Table, on a wide screen */
  const p = await lctx.newPage();
  await p.goto(`http://127.0.0.1:${server.address().port}/`); await p.waitForSelector('#lgUser');
  await p.fill('#lgUser', 'admin'); await p.fill('#lgPw', 'adminpass123'); await p.click('#lgOk');
  await until(p, async () => (await import('/js/01-core.js')).objs.length > 0);
  await p.evaluate(async () => { (await import('/js/01-core.js')).st.tab = 'cards'; (await import('/js/07-render.js')).view(); }); await p.waitForSelector('#cards .card');
  const at = () => p.evaluate(() => ({ y: document.querySelector('#view').scrollTop, row: Math.round(document.querySelectorAll('#cards .card')[35].getBoundingClientRect().top) }));
  await p.mouse.move(700, 500);
  await p.mouse.wheel(0, 1500);
  await until(p, () => document.querySelector('#view').scrollTop >= 1400);
  const before = await at();
  // the tick of a row on the screen: the list is drawn again with the row picked, and stays where it was
  await p.locator('#cards .card').nth(35).locator('.cardtick').click();
  await until(p, async () => (await import('/js/01-core.js')).st.bulk.size === 1);
  let after = await at();
  assert.ok(Math.abs(after.y - before.y) <= 3 && Math.abs(after.row - before.row) <= 3, `the list stays where it was scrolled to: ${JSON.stringify([before, after])}`);
  assert.equal(await p.evaluate(() => document.activeElement && document.activeElement.classList.contains('cardtick')), true, 'the focus is back on the tick');
  // a second pick (a plain click while picking), and taking it back: still in place
  await p.locator('#cards .card').nth(34).click();   /* the row above: fully on the screen (no scrolling to it) */
  await until(p, async () => (await import('/js/01-core.js')).st.bulk.size === 2);
  await p.locator('#cards .card').nth(35).locator('.cardtick').click();
  await until(p, async () => (await import('/js/01-core.js')).st.bulk.size === 1);
  after = await at();
  assert.ok(Math.abs(after.y - before.y) <= 3, `still in place: ${JSON.stringify([before, after])}`);
  console.log('list-scroll: ok');
} finally { await browser.close(); server.close(); }
