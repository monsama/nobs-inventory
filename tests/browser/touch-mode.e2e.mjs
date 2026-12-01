/* Touch or mouse, by how the page is used (js/touch-mode.js): a PC with a mouse keeps the compact controls even when its
   browser says it has a touch screen; a finger makes them larger, a mouse compact again; the last way is kept. */
import { chromium } from 'playwright';
import { createApp } from '../../server/app.js';
import { openDb } from '../../server/db.js';
import { bootstrap } from '../../server/index.js';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import assert from 'node:assert/strict';
import { until } from './until.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ni-touch-'));
const db = openDb(path.join(dir, 'inventory.db'));
bootstrap(db, { NI_ADMIN_PASSWORD: 'adminpass123' }, () => {});
const server = await new Promise(r => { const x = createApp({ db }).listen(0, '127.0.0.1', () => r(x)); });
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, args: ['--no-sandbox'] });
const errors = [];
const touch = p => p.evaluate(() => document.documentElement.classList.contains('touch'));
const btnH = p => p.evaluate(() => Math.round(document.getElementById('lgOk').getBoundingClientRect().height));
try {
  // 1. a PC with a mouse: compact
  { const ctx = await browser.newContext({ viewport: { width: 1300, height: 800 } }); const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
    await p.goto(base); await p.waitForSelector('#lgOk');
    assert.equal(await touch(p), false); assert.ok(await btnH(p) < 36, 'compact with a mouse');
    await ctx.close(); }

  // 2. a browser that says "touch screen": larger at first (a phone, a tablet) …
  const ctx = await browser.newContext({ viewport: { width: 1300, height: 800 }, hasTouch: true, isMobile: true });
  /* A machine that also reports a fine pointer (a CI runner, a PC with a touch monitor and a mouse) starts the same way:
     a mouse is told by its use, not by what is plugged in. */
  await ctx.addInitScript(() => { const mm = window.matchMedia.bind(window); window.matchMedia = q => /any-pointer:\s*fine/.test(q) ? { ...mm(q), matches: true, media: q } : mm(q); });
  const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
  await p.goto(base); await p.waitForSelector('#lgOk');
  assert.equal(await touch(p), true, 'a touch-only device starts with the larger controls');
  assert.ok(await btnH(p) >= 40);
  //    … until a mouse is used (a Windows PC whose browser says touch): compact at once, and still after a reload
  await p.mouse.move(200, 200); await p.mouse.move(220, 210);
  assert.equal(await touch(p), false, 'a mouse makes it compact');
  assert.ok(await btnH(p) < 36);
  await p.reload(); await p.waitForSelector('#lgOk');
  assert.equal(await touch(p), false, 'the mouse is remembered');
  //    a finger: larger again, once the tap is done (what it tapped does not move from under it)
  await p.tap('#lgUser');
  assert.equal(await touch(p), false, 'not while the tap is under way');
  await until(p, () => document.documentElement.classList.contains('touch'));
  assert.ok(await btnH(p) >= 40);
  await ctx.close();

  assert.deepEqual(errors, []);
  console.log('touch mode: all checks passed');
} finally { await browser.close(); server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
