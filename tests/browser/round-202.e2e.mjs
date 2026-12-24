/* Browser test of round 202, a password typed by hand on the entry sheet: printed once, never sent to the server or
   kept; the kept sheet says so; the field shows only with its choice and stays clear of its neighbours. */
import { chromium } from 'playwright';
import { createApp } from '../../server/app.js';
import { openDb } from '../../server/db.js';
import { bootstrap } from '../../server/index.js';
import { loadState, saveState } from '../../server/state.js';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import assert from 'node:assert/strict';
import { until } from './until.mjs';

const TYPED = 'Winter-Sonne-2026!';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ni-r202-'));
const db = openDb(path.join(dir, 'inventory.db'));
bootstrap(db, { NI_ADMIN_PASSWORD: 'adminpass123' }, () => {});
const s0 = loadState(db);
saveState(db, { ...s0, users: [...s0.users, { id: 'u-anna', login: 'amuster', name: 'Anna Muster', role: 'none', groups: [], source: 'ldap', active: true }],
  objs: [{ id: 'o1', code: 'INV-0001', type: 'notebook', name: 'NB-001', serial: 'SN-1', status: 'active', loc: '', uid: 'u-anna' }], rels: [], history: {} });
const server = await new Promise(r => { const x = createApp({ db }).listen(0, '127.0.0.1', () => r(x)); });
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, args: ['--no-sandbox'] });
const errors = [], sent = [];
try {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('ni-started', '1'); localStorage.setItem('ni-list-view', '1'); localStorage.setItem('ni-tbl-filters', '1'); localStorage.setItem('ni-name-desc', '0'); } catch { /* none */ }
    window.print = () => { window.__printed = (document.getElementById('printHost') || {}).innerHTML || ''; }; });
  const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
  p.on('request', r => { if (r.url().includes('/api/')) sent.push(r.url() + ' ' + (r.postData() || '')); });
  await p.goto(base); await p.waitForSelector('#lgUser'); await p.fill('#lgUser', 'admin'); await p.fill('#lgPw', 'adminpass123'); await p.click('#lgOk'); await p.waitForSelector('#cards .lrow');
  await p.evaluate(async () => { const s = await import('/js/04-settings.js'); (await import('/js/08-sheets.js')).sheetModal(s.USERS.find(u => u.id === 'u-anna')); });
  await p.waitForSelector('#sheetPwOn');

  // 1. the choice shows with the password ticked; the field only with "Type one"
  assert.equal(await p.isVisible('#sheetPwHow'), true);
  assert.equal(await p.isVisible('#sheetPwOwn'), false);
  await p.uncheck('#sheetPwOn'); assert.equal(await p.isVisible('#sheetPwHow'), false, 'no choice without a password');
  await p.check('#sheetPwOn'); await p.check('#sheetPwOwnOn');
  assert.equal(await p.isVisible('#sheetPwOwn'), true);
  assert.equal(await p.evaluate(() => document.activeElement.id), 'sheetPwOwn', 'the field is ready to type in');
  //    clear of the note above, the label at its left and the dialog's border
  const g = await p.evaluate(() => { const f = document.getElementById('sheetPwOwn').getBoundingClientRect(), lb = document.getElementById('sheetPwOwnOn').closest('label').getBoundingClientRect(), box = document.getElementById('sheetPwOwn').closest('.panelbox').getBoundingClientRect();
    return { below: f.top - lb.bottom, right: box.right - f.right, left: f.left - box.left }; });
  for (const [k, v] of Object.entries(g)) assert.ok(v >= 2, `${k} is ${v}px`);

  // 2. nothing typed: asked for it, nothing made
  await p.click('#sheetMake');
  assert.match(await p.textContent('#sheetErr'), /Type the password/);
  // 3. typed: printed with it; it never went to the server
  await p.fill('#sheetPwOwn', TYPED);
  //    the language of the sheet, chosen beside the button; English the first time
  assert.equal(await p.inputValue('#sheetLang'), 'en');
  await p.selectOption('#sheetLang', 'de');
  await p.press('#sheetPwOwn', 'Enter');   /* Enter makes the sheet, as the button does */
  await until(p, () => !!window.__printed);
  const printed = await p.evaluate(() => window.__printed);
  assert.ok(printed.includes(TYPED), 'the typed password is on the printed sheet');
  assert.ok(printed.includes('NB-001'));
  for (const t of ['Eintrittsblatt', 'Erstes Passwort Ihres Windows-Kontos', 'möglicherweise', 'Ausgegebene Geräte', 'Notebook', 'Datum, Unterschrift Anna Muster']) assert.ok(printed.includes(t), 'not on the German sheet: ' + t);
  assert.equal(await p.inputValue('#sheetLang'), 'de', 'the choice is kept for the next sheet');
  /* No header or footer of the browser (the page has no margin for them); the time printed, top left, in its place. */
  assert.match(printed, /@page\{margin:0\}/); assert.match(printed, /<div class="stamp">\d\d\.\d\d\.\d{4}, \d\d:\d\d<\/div>/);
  assert.ok(!sent.some(x => x.includes(TYPED)), 'the password went to the server');
  assert.match(await p.textContent('#toast'), /not stored/);
  //    the dialog drawn again: no password panel, the field empty, the kept sheet says it was printed once
  assert.equal(await p.locator('#sheetPw').count(), 0);
  assert.equal(await p.inputValue('#sheetPwOwn'), '');
  assert.match(await p.textContent('#mdl'), /Printed once, not kept/);
  //    printed again: without it, and saying why
  await p.evaluate(() => { window.__printed = ''; });
  await p.click('[data-sprint]');
  await until(p, () => !!window.__printed);
  const again = await p.evaluate(() => window.__printed);
  assert.ok(!again.includes(TYPED)); assert.match(again, /stand nur auf dem ersten Ausdruck/, 'printed again in its own language');
  //    the actions of a kept sheet are one height, also on a touch screen (where buttons grow for fingers)
  const hs = async pg => pg.evaluate(() => ['[data-sprint]', '.sheet-acts a.btnlink'].map(q => Math.round(document.querySelector(q).getBoundingClientRect().height)));
  { const [a, b] = await hs(p); assert.equal(a, b, 'Print and Download PDF differ'); }
  // 4. nowhere on the server: not in the database file, the log or the kept sheet
  const files = fs.readdirSync(dir).map(f => fs.readFileSync(path.join(dir, f)));
  assert.ok(!files.some(b => b.includes(Buffer.from(TYPED))), 'the password is in a server file');
  // 5. a password sent to the server anyway is refused, not kept
  const r = await p.evaluate(async () => (await fetch('api/sheets', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userId: 'u-anna', deviceIds: [], login: 'amuster', password: 'Secret-123' }) })).status);
  assert.equal(r, 400);

  //    on a touch screen
  { const tctx = await browser.newContext({ viewport: { width: 900, height: 900 }, hasTouch: true, isMobile: true });
    await tctx.addInitScript(() => { try { localStorage.setItem('ni-started', '1'); localStorage.setItem('ni-list-view', '1'); localStorage.setItem('ni-tbl-filters', '1'); localStorage.setItem('ni-name-desc', '0'); } catch { /* none */ } });
    const t = await tctx.newPage(); await t.goto(base); await t.waitForSelector('#lgUser'); await t.fill('#lgUser', 'admin'); await t.fill('#lgPw', 'adminpass123'); await t.tap('#lgOk'); await t.waitForSelector('#cards .lrow, #cards .card');
    assert.ok(await t.evaluate(() => matchMedia('(pointer:coarse) and (any-hover:none)').matches), 'touch screen emulated');
    await t.evaluate(async () => { const s = await import('/js/04-settings.js'); (await import('/js/08-sheets.js')).sheetModal(s.USERS.find(u => u.id === 'u-anna')); });
    await t.waitForSelector('[data-sprint]');
    const [a, b] = await hs(t); assert.equal(a, b, 'touch: Print and Download PDF differ'); assert.ok(a >= 40);
    await tctx.close(); }
  assert.deepEqual(errors, []);
  console.log('round 202: all checks passed');
} finally { await browser.close(); server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
