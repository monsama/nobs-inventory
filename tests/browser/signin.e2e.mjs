/* Before sign-in the page shows no inventory and the sign-in dialog cannot be dismissed. */
import { chromium } from 'playwright';
import { createApp } from '../../server/app.js';
import { openDb } from '../../server/db.js';
import { bootstrap } from '../../server/index.js';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import assert from 'node:assert/strict';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ni-signin-'));
const db = openDb(path.join(dir, 'inventory.db'));
bootstrap(db, { NI_ADMIN_PASSWORD: 'adminpass123' }, () => {});
const app = createApp({ db });
const server = await new Promise(r => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, args: ['--no-sandbox'] });
const context = await browser.newContext({ viewport: { width: 1400, height: 900 } });
await context.addInitScript(() => localStorage.setItem('ni-started', '1'));
const page = await context.newPage();
const errors = []; page.on('pageerror', e => errors.push(e.message));
try {
  /* While the server has not said who is signed in, nothing of the page shows (no flash of it before the sign-in). */
  let release; const held = new Promise(r => { release = r; });
  await page.route('**/api/me', async route => { await held; await route.continue(); });
  await page.goto(base + '/', { waitUntil: 'domcontentloaded' }); await page.waitForSelector('#side', { state: 'attached' });
  assert.equal(await page.evaluate(() => ['#side', '#tabsbar', 'header, .topbar, #top'].map(s => document.querySelector(s)).filter(Boolean).every(el => getComputedStyle(el).visibility === 'hidden')), true, 'the page shows before the sign-in');
  release();
  await page.waitForSelector('#lgUser');
  assert.equal(await page.locator('.card').count(), 0, 'no devices are shown before sign-in');
  await page.mouse.click(5, 450); await page.keyboard.press('Escape'); await page.waitForTimeout(150);
  assert.ok(await page.locator('#lgUser').isVisible(), 'the sign-in dialog cannot be closed by clicking outside or Escape');
  // signed in, a first load that fails: a message with Try again, not an empty page
  await page.route('**/api/state*', route => route.fulfill({ status: 500, body: '{}' }));
  await page.fill('#lgUser', 'admin'); await page.fill('#lgPw', 'adminpass123'); await page.click('#lgOk');
  await page.waitForSelector('#unTry');
  assert.match(await page.textContent('#mdl'), /The inventory could not be loaded/);
  await page.unroute('**/api/state*');
  assert.equal(errors.length, 0, errors.join('; '));
  console.log('browser sign-in gate: all checks passed');
} finally {
  await browser.close(); await new Promise(r => server.close(r)); db.close();
}
