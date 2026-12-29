/* Many open devices: the tabs scroll sideways (mouse wheel) without a scroll bar and stay in line with the caption and
   Close all. The type Time clock is there. */
import { chromium } from 'playwright';
import { createApp } from '../../server/app.js';
import { openDb } from '../../server/db.js';
import { bootstrap } from '../../server/index.js';
import { loadState, saveState } from '../../server/state.js';
import { until } from './until.mjs';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import assert from 'node:assert/strict';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ni-tabs-'));
const db = openDb(path.join(dir, 'inventory.db'));
bootstrap(db, { NI_ADMIN_PASSWORD: 'adminpass123' }, () => {});
const dev = (id, name, more = {}) => ({ id, code: 'INV-' + id, type: 'pc', name, status: 'active', loc: '', ovr: {}, ...more });
saveState(db, { ...loadState(db), objs: [...Array.from({ length: 14 }, (_, i) => dev('d' + i, 'A long device name number ' + i)), dev('z', 'ZE-EG-01', { type: 'timeclock' })], rels: [], history: {} });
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
  await until(p, async () => (await import('/js/01-core.js')).objs.length === 15);
  await p.evaluate(async () => { const v = await import('/js/02-views.js'); for (let i = 0; i < 14; i++) v.openObj('d' + i); });
  await p.waitForSelector('#objbar .objtab');
  const mid = async sel => { const b = await p.locator(sel).first().boundingBox(); return b.y + b.height / 2; };
  const cap = await mid('#objbar .tabs-cap'), tab = await mid('#objbar .objtab'), close = await mid('#closeAllTabs');
  assert.ok(Math.abs(tab - cap) <= 1 && Math.abs(close - cap) <= 1, 'in line: ' + [cap, tab, close].join(', '));
  const strip = p.locator('#objbar .objtabs');
  assert.equal(await strip.evaluate(e => e.offsetHeight - e.clientHeight), 0, 'no scroll bar');
  const sl = () => strip.evaluate(e => e.scrollLeft);
  await strip.evaluate(e => { e.scrollLeft = 0; });
  await strip.hover(); await p.mouse.wheel(0, 300);
  await until(p, () => document.querySelector('#objbar .objtabs').scrollLeft > 0);
  assert.ok(await strip.evaluate(e => e.classList.contains('more-l')), 'a fade on the left');
  { const c = await p.locator('#objbar .tabs-cap').boundingBox(), s = await strip.boundingBox();
    assert.ok(s.x >= c.x + c.width + 8, 'the tabs keep clear of the caption'); }
  // a tab reached with the keyboard is clear of the fade (its × too)
  await strip.evaluate(e => { e.scrollLeft = 0; });
  for (let i = 0; i < 6; i++) await p.locator('#objbar .objtab').nth(i).focus();
  { const s = await strip.boundingBox(), f = await p.locator('#objbar .objtab').nth(5).boundingBox();
    assert.ok(f.x + f.width <= s.x + s.width - 28, 'the focused tab is clear of the right fade'); }
  if (shot) await p.screenshot({ path: path.join(shot, 'tabs.png'), clip: { x: 0, y: 70, width: 1400, height: 60 } });
  // Time clock: a type of its own
  await p.evaluate(async () => (await import('/js/02-views.js')).openObj('z'));
  await p.waitForSelector('#toolbar .obj-title');
  assert.match(await p.textContent('#toolbar'), /Time clock/);
  // What the colours mean: the device types wrap in their rows without overlapping, and each row holds its types
  await p.evaluate(async () => (await import('/js/07-render.js')).coloursModal());
  await p.waitForSelector('#mdl .tk');
  // as narrow as a dialog made smaller by hand: the types take two lines in their rows
  await p.evaluate(() => { const b = document.querySelector('#mdl .box'); b.style.width = '600px'; b.style.maxWidth = '600px'; document.body.classList.add('dense'); });
  // compact rows too (a cell there is 28px tall: the types once ran over the next row)
  const bad = await p.evaluate(() => {
    const out = [], tks = [...document.querySelectorAll('#mdl .tk')].map(e => e.getBoundingClientRect());
    for (let i = 0; i < tks.length; i++) for (let j = i + 1; j < tks.length; j++) { const a = tks[i], b = tks[j]; if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) out.push('overlap ' + i + '/' + j); }
    for (const tr of document.querySelectorAll('#mdl table.colours:not(.keys) tr')) { const r = tr.getBoundingClientRect(); for (const e of tr.querySelectorAll('.tk')) { const b = e.getBoundingClientRect(); if (b.top < r.top - 1 || b.bottom > r.bottom + 1) out.push('outside its row: ' + e.textContent); } }
    return out;
  });
  assert.deepEqual(bad, [], 'device types in the colours dialog');
  if (shot) await p.locator('#mdl .box').screenshot({ path: path.join(shot, 'colours.png') });
  assert.deepEqual(errors, [], 'page errors');
  console.log('device tabs: all checks passed');
} finally { await browser.close(); server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
