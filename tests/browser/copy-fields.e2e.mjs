/* The copy button on a device page's fields (text, list, address with its list, date) and on each program and version
   in its Software: right of the field on its own place, before the source mark, in the middle; also while the pointer
   rests beside the field; nothing for an empty field; a click copies. */
import { chromium } from 'playwright';
import { createApp } from '../../server/app.js';
import { openDb } from '../../server/db.js';
import { bootstrap } from '../../server/index.js';
import { loadState, saveState } from '../../server/state.js';
import { until } from './until.mjs';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import assert from 'node:assert/strict';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ni-dom-'));
const db = openDb(path.join(dir, 'inventory.db'));
bootstrap(db, { NI_ADMIN_PASSWORD: 'adminpass123' }, () => {});
saveState(db, { ...loadState(db), objs: [{ id: 's', code: 'INV-s', type: 'server', name: 'SRV-1', status: 'active', loc: '', ovr: {}, serial: 'ABC123', ip: '10.1.1.5', warranty: '2028-03-31', os: 'Windows Server 2019', software: [{ name: 'Microsoft SQL Server 2019 (64-bit)', version: '15.0.2000.5' }] }], rels: [], history: {} });
const server = await new Promise(r => { const x = createApp({ db }).listen(0, '127.0.0.1', () => r(x)); });
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, args: ['--no-sandbox'] });
const errors = [];
try {
  const p = await (await browser.newContext({ viewport: { width: 1300, height: 900 } })).newPage();
  p.on('pageerror', e => errors.push(e.message));
  await p.goto(`http://127.0.0.1:${server.address().port}/`); await p.waitForSelector('#lgUser');
  await p.fill('#lgUser', 'admin'); await p.fill('#lgPw', 'adminpass123'); await p.click('#lgOk');
  await until(p, async () => (await import('/js/01-core.js')).objs.length === 1);
  await p.evaluate(async () => (await import('/js/02-views.js')).openObj('s'));
  await p.waitForSelector('#f_s_serial'); await p.waitForSelector('.sw-go');
  /* Rests on el, then the button: its label, and where it sits (inside the field, clear of its arrow or calendar). */
  const hov = async sel => {
    await p.mouse.move(5, 5); await p.waitForTimeout(80);
    const el = p.locator(sel).first(); await el.scrollIntoViewIfNeeded(); await el.hover({ position: { x: 20, y: 8 } });
    await until(p, () => { const b = document.querySelector('.cv-btn'); return !!b && !b.hidden; });
    return p.evaluate(s => { const b = document.querySelector('.cv-btn'), f = document.querySelector(s), r = b.getBoundingClientRect(), fr = f.getBoundingClientRect();
      const row = f.closest('.ctlrow'), slot = row && row.querySelector(':scope > .fcopy-slot'), src = row && row.querySelector(':scope > .fsrc, :scope > .fsrc-slot');
      const sr = slot ? slot.getBoundingClientRect() : null, nx = src ? src.getBoundingClientRect() : null;
      return { label: b.getAttribute('aria-label'), inside: !!sr && r.left >= fr.right + 1 && Math.abs((r.left + r.right) / 2 - (sr.left + sr.right) / 2) <= 1,
        clear: !nx || r.right <= nx.left, mid: Math.abs((r.top + r.bottom) / 2 - (fr.top + fr.bottom) / 2) <= 1 }; }, sel);
  };
  for (const [sel, label] of [['#f_s_serial', 'Copy serial number: ABC123'], ['select[data-k="type"]', 'Copy type: Server'], ['[data-k="ip"]', 'Copy ip address: 10.1.1.5'], ['[data-k="warranty"]', 'Copy warranty ends: 31.03.2028']]) {
    const h = await hov(sel);
    assert.equal(h.label, label); assert.ok(h.inside, sel + ': right of the field, on its place'); assert.ok(h.clear, sel + ': before the source mark'); assert.ok(h.mid, sel + ': in the middle');
  }
  // resting beside the field (on the row's free place) shows it too
  await p.mouse.move(5, 5); await p.waitForTimeout(80);
  { const s = await p.locator('.ctlrow:has(#f_s_serial) > .fcopy-slot').boundingBox(); await p.mouse.move(s.x + s.width / 2, s.y + s.height / 2);
    await until(p, () => { const b = document.querySelector('.cv-btn'); return !!b && !b.hidden && /serial number/.test(b.getAttribute('aria-label')); }); }
  // an empty field, or a list with nothing chosen: no button
  await p.mouse.move(5, 5); await p.locator('[data-k="purpose"]').first().hover(); await p.waitForTimeout(500);
  assert.equal(await p.evaluate(() => { const b = document.querySelector('.cv-btn'); return !b || b.hidden; }), true, 'nothing to copy in an empty field');
  // Software: the program and its version, each alone
  assert.equal((await hov('.sw-go')).label, 'Copy program: Microsoft SQL Server 2019 (64-bit)');
  assert.equal((await hov('tr:has(.sw-go) td.mono')).label, 'Copy version: 15.0.2000.5');
  // a click copies it, and does not open the program's list
  await p.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await p.click('.cv-btn');
  assert.equal(await p.evaluate(() => navigator.clipboard.readText()), '15.0.2000.5');
  assert.equal(await p.evaluate(async () => (await import('/js/01-core.js')).st.tab), 's', 'still on the device page');
  assert.deepEqual(errors, [], 'page errors');
  console.log('copy fields: all checks passed');
} finally { await browser.close(); server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
