/* The copy button on a device page's fields (text, list, address with its list, date) and on each program and version
   in its Software: in the field right after its text, clear of its arrow, in the middle; at the end of a full field;
   nothing for an empty field; a click copies. */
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
  /* Rests on el, then the button: its label, and where it sits (right after the text, clear of its arrow or calendar). */
  const hov = async sel => {
    await p.mouse.move(5, 5); await p.waitForTimeout(80);
    const el = p.locator(sel).first(); await el.scrollIntoViewIfNeeded(); await el.hover({ position: { x: 20, y: 8 } });
    await until(p, () => { const b = document.querySelector('.cv-btn'); return !!b && !b.hidden; });
    return p.evaluate(s => { const b = document.querySelector('.cv-btn'), f = document.querySelector(s), r = b.getBoundingClientRect(), fr = f.getBoundingClientRect();
      const cs = getComputedStyle(f), pr = parseFloat(cs.paddingRight) || 0, pl = parseFloat(cs.paddingLeft) || 0;
      const shown = f instanceof HTMLSelectElement ? f.selectedOptions[0].textContent : f.value;
      const ctx = document.createElement('canvas').getContext('2d'); ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      const textEnd = fr.left + pl + ctx.measureText(shown).width;
      return { label: b.getAttribute('aria-label'), inside: r.left >= fr.left && r.right <= fr.right && r.left >= textEnd && r.left - textEnd <= 12,
        clear: r.right <= fr.right - (pr > 12 ? pr : 4) + 0.5, mid: Math.abs((r.top + r.bottom) / 2 - (fr.top + fr.bottom) / 2) <= 1 }; }, sel);
  };
  for (const [sel, label] of [['#f_s_serial', 'Copy serial number: ABC123'], ['select[data-k="type"]', 'Copy type: Server'], ['[data-k="ip"]', 'Copy ip address: 10.1.1.5'], ['[data-k="warranty"]', 'Copy warranty ends: 31.03.2028']]) {
    const h = await hov(sel);
    assert.equal(h.label, label); assert.ok(h.inside, sel + ': in the field, right after its text'); assert.ok(h.clear, sel + ': clear of the arrow or calendar'); assert.ok(h.mid, sel + ': in the middle');
  }
  // a value longer than the field: the button stays at its end, clear of the edge
  await p.fill('#f_s_serial', 'X'.repeat(120)); await p.evaluate(() => { const f = document.getElementById('f_s_serial'); f.scrollLeft = 0; f.blur(); });
  { const h = await hov('#f_s_serial'); const fr = await p.locator('#f_s_serial').boundingBox(), r = await p.locator('.cv-btn').boundingBox();
    assert.ok(r.x + r.width <= fr.x + fr.width - 3 && r.x + r.width >= fr.x + fr.width - 10, 'at the end of a full field'); assert.ok(h.mid); }
  await p.fill('#f_s_serial', 'ABC123'); await p.evaluate(() => document.getElementById('f_s_serial').blur());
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
