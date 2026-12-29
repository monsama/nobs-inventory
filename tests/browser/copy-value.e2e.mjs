/* A copy button on the value under the pointer: List (name, IP, user), Table (IP cell), a device's page (name, IP fact).
   It copies the value alone, opens no row, sits after the value inside its column and leaves when the pointer goes. */
import { chromium } from 'playwright';
import { createApp } from '../../server/app.js';
import { openDb } from '../../server/db.js';
import { bootstrap } from '../../server/index.js';
import { loadState, saveState } from '../../server/state.js';
import { until } from './until.mjs';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import assert from 'node:assert/strict';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ni-copyval-'));
const db = openDb(path.join(dir, 'inventory.db'));
bootstrap(db, { NI_ADMIN_PASSWORD: 'adminpass123' }, () => {});
const dev = (id, name, more = {}) => ({ id, code: 'INV-' + id, type: 'pc', name, status: 'active', loc: '', ovr: {}, ...more });
saveState(db, { ...loadState(db), objs: [dev('a', 'ZH-PC-0142', { ip: '10.10.20.57', user: 'Anna Muster', serial: 'CZC1234' }), dev('b', 'ZH-NB-0007', { ip: '10.10.20.8' })], rels: [], history: {} });
const server = await new Promise(r => { const x = createApp({ db }).listen(0, '127.0.0.1', () => r(x)); });
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, args: ['--no-sandbox'] });
const errors = [];
const shot = process.env.SHOT_DIR;
try {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 800 } });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: `http://127.0.0.1:${server.address().port}` });
  const p = await ctx.newPage();
  p.on('pageerror', e => errors.push(e.message));
  await p.goto(`http://127.0.0.1:${server.address().port}/`); await p.waitForSelector('#lgUser');
  await p.fill('#lgUser', 'admin'); await p.fill('#lgPw', 'adminpass123'); await p.click('#lgOk');
  await until(p, async () => (await import('/js/01-core.js')).objs.length === 2);
  await p.evaluate(async () => { (await import('/js/01-core.js')).st.tab = 'cards'; (await import('/js/07-render.js')).render(); });
  const row = p.locator('#cards .lrow', { hasText: 'ZH-PC-0142' });
  const btn = p.locator('.cv-btn');
  const clip = () => p.evaluate(() => navigator.clipboard.readText());
  /* inside the column: the button's box stays within the value's column, on the line's middle */
  const within = async sel => { const b = await btn.boundingBox(), c = await row.locator(sel).boundingBox(); assert.ok(b.x >= c.x - 1 && b.x + b.width <= c.x + c.width + 1, `${sel}: in its column`); assert.ok(Math.abs((b.y + b.height / 2) - (c.y + c.height / 2)) <= c.height / 2, `${sel}: on its line`); };
  // List: the IP
  await row.locator('.c-ip').hover();
  await btn.waitFor({ state: 'visible' });
  await within('.c-ip');
  if (shot) await p.screenshot({ path: path.join(shot, 'copy-list-ip.png'), clip: { x: 0, y: (await row.boundingBox()).y - 40, width: 1400, height: 120 } });
  await btn.click();
  assert.equal(await clip(), '10.10.20.57');
  assert.match(await p.textContent('#toast'), /IP copied: 10\.10\.20\.57/);
  assert.equal(await p.locator('#toolbar .obj-title').count(), 0, 'no device page opened');
  // the name: the name alone, not its code
  await row.locator('.nm').hover(); await btn.waitFor({ state: 'visible' });
  await btn.click();
  assert.equal(await clip(), 'ZH-PC-0142');
  // the user
  await row.locator('.c-user').hover(); await btn.click();
  assert.equal(await clip(), 'Anna Muster');
  // the pointer goes: so does the button
  await p.mouse.move(5, 5);
  await btn.waitFor({ state: 'hidden' });
  // Table: an IP cell
  await p.evaluate(async () => { (await import('/js/01-core.js')).st.tab = 'table'; (await import('/js/07-render.js')).render(); });
  const cell = p.locator('#view table.grid tbody tr', { hasText: 'ZH-NB-0007' }).locator('td', { hasText: '10.10.20.8' });
  await cell.hover(); await btn.waitFor({ state: 'visible' });
  const cb = await cell.boundingBox(), bb = await btn.boundingBox();
  assert.ok(bb.x + bb.width <= cb.x + cb.width + 1, 'in its cell');
  await btn.click();
  assert.equal(await clip(), '10.10.20.8');
  // a device's page: the name in the header and the IP among the key facts
  await p.evaluate(async () => (await import('/js/02-views.js')).openObj('a'));
  await p.waitForSelector('#toolbar .obj-title');
  await p.hover('#toolbar .obj-title'); await btn.waitFor({ state: 'visible' }); await btn.click();
  assert.equal(await clip(), 'ZH-PC-0142');
  const ipFact = p.locator('.ofacts .of', { hasText: 'IP' }).locator(':scope > :not(small)');
  await ipFact.hover(); await btn.waitFor({ state: 'visible' });
  { const b = await btn.boundingBox(), next = await p.locator('.ofacts .of', { hasText: 'Last seen' }).boundingBox();
    assert.ok(b.x + b.width + 4 <= next.x, 'clear of the next fact'); }
  if (shot) await p.screenshot({ path: path.join(shot, 'copy-page-ip.png'), clip: { x: 0, y: 0, width: 1000, height: 200 } });
  await btn.click();
  assert.equal(await clip(), '10.10.20.57');
  // the Last seen fact is no value to copy
  await p.locator('.ofacts .of', { hasText: 'Last seen' }).hover();
  await btn.waitFor({ state: 'hidden' });
  assert.deepEqual(errors, [], 'page errors');
  console.log('copy value: all checks passed');
} finally { await browser.close(); server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
