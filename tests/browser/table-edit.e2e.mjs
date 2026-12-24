/* Browser test of editing a field in its cell of the Table (table-edit.js): a double-click (Enter or F2 on a cell, a long
   press on a touch screen) opens the field's control; Enter saves with history and Undo, Esc puts it back, Tab goes on;
   a wrong value is said and not saved; a sync's field says it is kept from then on; the user opens Hand out, Retired
   the Retire dialog; a single click still opens the device; a viewer edits nothing. */
import { chromium } from 'playwright';
import { createApp } from '../../server/app.js';
import { openDb } from '../../server/db.js';
import { bootstrap } from '../../server/index.js';
import { loadState, saveState } from '../../server/state.js';
import { setPassword } from '../../server/auth.js';
import { until, storedBy } from './until.mjs';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import assert from 'node:assert/strict';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ni-tedit-'));
const db = openDb(path.join(dir, 'inventory.db'));
bootstrap(db, { NI_ADMIN_PASSWORD: 'adminpass123' }, () => {});
const s0 = loadState(db);
saveState(db, { ...s0, locs: ['Bern / IT', 'Bern / Lager'], history: {},
  users: [...s0.users, { id: 'u-v', login: 'vera', name: 'Vera Viewer', role: 'viewer', source: 'manual', active: true, groups: [] }],
  objs: [
    { id: 'a', code: 'INV-1', type: 'pc', name: 'PC-A', status: 'active', loc: 'Bern / IT', model: 'OptiPlex 7000', serial: 'SN-A', ip: '10.0.0.10' },
    { id: 'b', code: 'INV-2', type: 'pc', name: 'PC-B', status: 'active', loc: 'Bern / IT', serial: 'SN-B', ip: '10.0.0.11' },
    { id: 'c', code: 'INV-3', type: 'monitor', name: 'MON-C', status: 'active', loc: 'Bern / IT' },
    { id: 'd', code: 'INV-4', type: 'pc', name: 'PC$`D$&', status: 'active', loc: 'Bern / IT', model: 'M-1' },
  ], rels: [] });
setPassword(db, 'u-v', 'verapass12345');
const server = await new Promise(r => { const x = createApp({ db }).listen(0, '127.0.0.1', () => r(x)); });
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, args: ['--no-sandbox'] });
const errors = [];
const open = async (user, pw, ctxOpts = {}) => {
  const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, ...ctxOpts });
  await ctx.addInitScript(() => { try { localStorage.setItem('ni-started', '1'); localStorage.setItem('ni-list-view', '1'); localStorage.setItem('ni-tbl-filters', '1'); localStorage.setItem('ni-name-desc', '0'); localStorage.setItem('ni-hidden-cols', '[]'); localStorage.setItem('ni-cols-v', '99'); } catch { /* none */ } });
  const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
  await p.goto(base); await p.waitForSelector('#lgUser'); await p.fill('#lgUser', user); await p.fill('#lgPw', pw);
  await (ctxOpts.hasTouch ? p.tap('#lgOk') : p.click('#lgOk'));
  await until(p, async () => (await import('/js/01-core.js')).objs.length > 0);
  await p.evaluate(async () => { const c = await import('/js/01-core.js'); c.st.tab = 'table'; (await import('/js/07-render.js')).render(); });
  await p.waitForSelector('table.grid tbody tr');
  return p;
};
const cell = (p, id, k) => p.locator(`table.grid tr[data-open="${id}"] td[data-ek="${k}"]`);
const obj = id => loadState(db).objs.find(o => o.id === id);
try {
  const p = await open('admin', 'adminpass123');
  // the cells a device's page has a field for are editable; a monitor has no IP
  assert.equal(await cell(p, 'a', 'ip').count(), 1);
  assert.equal(await cell(p, 'c', 'ip').count(), 0, 'no IP field on a monitor');
  assert.equal(await p.locator('table.grid td[data-ek="code"], table.grid td[data-ek="name"], table.grid td[data-ek="type"]').count(), 0);

  // 1. a double-click opens the field's control; Enter saves: history, Undo, the cell shows it
  await cell(p, 'a', 'model').dblclick();
  const inp = cell(p, 'a', 'model').locator('input');
  await inp.waitFor();
  assert.equal(await inp.inputValue(), 'OptiPlex 7000');
  await inp.fill('OptiPlex 7020');
  await inp.press('Enter');
  await storedBy(() => loadState(db), s => s.objs.find(o => o.id === 'a').model === 'OptiPlex 7020');
  assert.match(loadState(db).history.a[0].msg, /Model changed from OptiPlex 7000 to OptiPlex 7020 by .* \(Table\)/);
  await until(p, () => /OptiPlex 7020/.test(document.querySelector('table.grid tr[data-open="a"] td[data-ek="model"]').textContent));
  assert.equal(await p.evaluate(() => document.activeElement.dataset.ek), 'model', 'the focus back on the cell');
  await p.click('#toast button');   // Undo
  await storedBy(() => loadState(db), s => s.objs.find(o => o.id === 'a').model === 'OptiPlex 7000');

  //    a name with $` or $& in it: the control is whole, with the value in it
  await cell(p, 'd', 'model').dblclick();
  assert.equal(await cell(p, 'd', 'model').locator('input').inputValue(), 'M-1');
  assert.equal(await cell(p, 'd', 'model').locator('input').getAttribute('aria-label'), 'Model of PC$`D$&');
  await p.keyboard.press('Escape');
  // 2. Esc puts the value back; nothing saved
  await cell(p, 'a', 'serial').dblclick();
  await cell(p, 'a', 'serial').locator('input').fill('CHANGED');
  await cell(p, 'a', 'serial').locator('input').press('Escape');
  await until(p, () => !document.querySelector('td.te-on'));
  assert.equal(obj('a').serial, 'SN-A');

  // 3. wrong values: said under the cell, not saved, the editor stays
  await cell(p, 'a', 'ip').dblclick();
  await cell(p, 'a', 'ip').locator('input').fill('10.0.0.999');
  await cell(p, 'a', 'ip').locator('input').press('Enter');
  assert.match(await cell(p, 'a', 'ip').locator('.te-msg').textContent(), /not an IPv4 address/);
  await cell(p, 'a', 'ip').locator('input').fill('10.0.0.11');
  await cell(p, 'a', 'ip').locator('input').press('Enter');
  assert.match(await cell(p, 'a', 'ip').locator('.te-msg').textContent(), /PC-B/, 'the address of another device');
  { const g = await p.evaluate(() => { const m = document.querySelector('td.te-on .te-msg').getBoundingClientRect(), v = document.querySelector('#view').getBoundingClientRect(); return m.right <= v.right && m.width > 0; }); assert.ok(g, 'the message is in the window'); }
  await cell(p, 'a', 'ip').locator('input').press('Escape');
  assert.equal(obj('a').ip, '10.0.0.10');
  await cell(p, 'b', 'serial').dblclick();
  await cell(p, 'b', 'serial').locator('input').fill('sn-a');
  await cell(p, 'b', 'serial').locator('input').press('Enter');
  assert.match(await cell(p, 'b', 'serial').locator('.te-msg').textContent(), /PC-A has this serial number/);
  await cell(p, 'b', 'serial').locator('input').press('Escape');

  // 4. a day and a price, as the device page reads them; Tab saves and goes on to the next field of the row
  await cell(p, 'b', 'warranty').dblclick();
  await cell(p, 'b', 'warranty').locator('input[data-date]').fill('31.12.2030');
  await cell(p, 'b', 'warranty').locator('input[data-date]').press('Tab');
  await storedBy(() => loadState(db), s => s.objs.find(o => o.id === 'b').warranty === '2030-12-31');
  await until(p, () => !!document.querySelector('td.te-on'));
  const next = await p.evaluate(() => document.querySelector('td.te-on').dataset.ek);
  assert.notEqual(next, 'warranty', 'Tab went on to the next field');
  await p.keyboard.press('Escape');
  await cell(p, 'b', 'price').dblclick();
  await cell(p, 'b', 'price').locator('input').fill('abc');
  await cell(p, 'b', 'price').locator('input').press('Enter');
  assert.match(await cell(p, 'b', 'price').locator('.te-msg').textContent(), /price is a number/);
  await cell(p, 'b', 'price').locator('input').fill("1'290.50");
  await cell(p, 'b', 'price').locator('input').press('Enter');
  await storedBy(() => loadState(db), s => s.objs.find(o => o.id === 'b').price === 1290.5);

  // 5. lists: the status (Enter saves the one chosen), the location from the rooms
  await cell(p, 'c', 'status').dblclick();
  await cell(p, 'c', 'status').locator('select').selectOption('stock');
  await cell(p, 'c', 'status').locator('select').press('Enter');
  await storedBy(() => loadState(db), s => s.objs.find(o => o.id === 'c').status === 'stock');
  await cell(p, 'c', 'loc').dblclick();
  await cell(p, 'c', 'loc').locator('select').selectOption('Bern / Lager');
  await cell(p, 'c', 'loc').locator('select').press('Enter');
  await storedBy(() => loadState(db), s => s.objs.find(o => o.id === 'c').loc === 'Bern / Lager');
  //    Retired opens the Retire dialog; the user opens Hand out
  await cell(p, 'c', 'status').dblclick();
  await cell(p, 'c', 'status').locator('select').selectOption('retired');
  await cell(p, 'c', 'status').locator('select').press('Enter');
  await p.waitForSelector('#mdl .mh');
  assert.match(await p.textContent('#mdl .mh'), /Retire/);
  await p.keyboard.press('Escape'); await until(p, () => !document.querySelector('#mdl .mh'));
  assert.equal(obj('c').status, 'stock');
  await cell(p, 'a', 'user').dblclick();
  await p.waitForSelector('#hoQ');
  await p.keyboard.press('Escape'); await until(p, () => !document.querySelector('#hoQ'));

  // 6. the keys: Enter on a cell edits it, the arrows go from cell to cell
  assert.equal(await cell(p, 'a', 'invoice').getAttribute('title'), 'Double-click to edit', 'a cell says it can be edited');
  //    from a row's name (a stop of the Tab key) the arrow to the right goes into its cells, and back to the left
  await p.focus('table.grid tr[data-open="a"] a.rowopen');
  await p.keyboard.press('ArrowRight');
  assert.equal(await p.evaluate(() => document.activeElement.dataset.ek), await p.evaluate(() => document.querySelector('table.grid tr[data-open="a"] td[data-ek]').dataset.ek));
  await p.keyboard.press('ArrowLeft');
  assert.equal(await p.evaluate(() => document.activeElement.matches('a.rowopen')), true);
  await p.evaluate(() => document.querySelector('table.grid tr[data-open="a"] td[data-ek="model"]').focus());
  await p.keyboard.press('ArrowDown');
  assert.equal(await p.evaluate(() => [document.activeElement.closest('tr').dataset.open, document.activeElement.dataset.ek].join()), 'b,model');
  await p.keyboard.press('Enter');
  await cell(p, 'b', 'model').locator('input').waitFor();
  await p.keyboard.press('Escape');

  //    Tab from the location goes on to the status, past the user (Hand out is a dialog)
  await cell(p, 'a', 'loc').dblclick();
  await cell(p, 'a', 'loc').locator('select').press('Tab');
  await until(p, () => document.querySelector('td.te-on') && document.querySelector('td.te-on').dataset.ek === 'status');
  assert.equal(await p.locator('#hoQ').count(), 0);
  await p.keyboard.press('Escape'); await until(p, () => !document.querySelector('td.te-on'));
  //    the model's suggestions open while typing: Enter with none chosen saves what is typed
  await cell(p, 'b', 'model').dblclick();
  await cell(p, 'b', 'model').locator('input').fill('');
  await cell(p, 'b', 'model').locator('input').type('Opti');
  await cell(p, 'b', 'model').locator('input').press('Enter');
  await storedBy(() => loadState(db), st => st.objs.find(o => o.id === 'b').model === 'Opti');
  await until(p, () => !document.querySelector('td.te-on'));
  //    the Table drawn again from elsewhere while a cell is edited: the edit is dropped (not saved half typed), and the
  //    next one works
  await cell(p, 'b', 'invoice').dblclick();
  await cell(p, 'b', 'invoice').locator('input').fill('HALF');
  await p.evaluate(async () => (await import('/js/07-render.js')).render());
  await p.waitForTimeout(300);
  assert.notEqual(obj('b').invoice, 'HALF');
  await cell(p, 'b', 'invoice').dblclick();
  await cell(p, 'b', 'invoice').locator('input').waitFor();
  await p.keyboard.press('Escape'); await until(p, () => !document.querySelector('td.te-on'));
  //    a rack moved: Undo puts the devices in it back too
  const rk = await p.evaluate(async () => { const c = await import('/js/01-core.js'); c.objs.push({ id: 'rk', code: 'INV-9', type: 'rack', name: 'RACK-1', status: 'active', loc: 'Bern / IT', units: 42 }); const o = c.objs.find(x => x.id === 'b'); o.rack = 'rk'; o.u = 10; (await import('/js/07-render.js')).render(); return true; });
  assert.ok(rk);
  await cell(p, 'rk', 'loc').dblclick();
  await cell(p, 'rk', 'loc').locator('select').selectOption('Bern / Lager');
  await cell(p, 'rk', 'loc').locator('select').press('Enter');
  await until(p, async () => (await import('/js/01-core.js')).objs.find(x => x.id === 'b').loc === 'Bern / Lager');
  await p.click('#toast button');
  await until(p, async () => { const c = await import('/js/01-core.js'); return c.objs.find(x => x.id === 'rk').loc === 'Bern / IT' && c.objs.find(x => x.id === 'b').loc === 'Bern / IT'; });
  //    leaving an edit for a device's page: the page is shown, not the Table drawn over it
  await cell(p, 'a', 'serial').dblclick();
  await p.click('table.grid tr[data-open="c"] a.rowopen');
  await until(p, async () => (await import('/js/01-core.js')).st.tab === 'c');
  await p.waitForTimeout(400);
  assert.equal(await p.locator('#view table.grid').count(), 0, 'the Table was drawn over the device');
  await p.evaluate(async () => { const c = await import('/js/01-core.js'); c.st.tab = 'table'; (await import('/js/07-render.js')).render(); });
  await p.waitForSelector('table.grid tbody tr');

  // 7. a single click on a cell still opens the device (a moment later)
  await cell(p, 'b', 'invoice').click();
  await until(p, async () => (await import('/js/01-core.js')).st.tab === 'b');
  await p.evaluate(async () => { const c = await import('/js/01-core.js'); c.st.tab = 'table'; (await import('/js/07-render.js')).render(); });
  await p.waitForSelector('table.grid tbody tr');

  // 8. a field a sync fills says so before: a value set here is kept from it (a device Intune added: its serial number)
  await p.evaluate(async () => { const c = await import('/js/01-core.js'); const o = c.objs.find(x => x.id === 'b'); o.graph = { id: 'g-b', added: true, seen: '2026-12-01' }; (await import('/js/07-render.js')).render(); });
  await cell(p, 'b', 'serial').dblclick();
  assert.match(await cell(p, 'b', 'serial').locator('.te-note').textContent(), /fills this: a value set here is kept from it/);
  await p.keyboard.press('Escape');
  await until(p, () => !document.querySelector('td.te-on'));
  if (process.env.NI_SHOTS) { await cell(p, 'b', 'warranty').dblclick(); await p.locator('table.grid').screenshot({ path: path.join(process.env.NI_SHOTS, 'table-edit.png') }); await p.keyboard.press('Escape'); }

  // 9. a viewer edits nothing: no cell is editable, a double-click opens nothing to edit
  const v = await open('vera', 'verapass12345');
  assert.equal(await v.locator('table.grid td[data-ek]').count(), 0);

  // 10. a touch screen: a long press edits the cell
  const t = await open('admin', 'adminpass123', { hasTouch: true, isMobile: true, viewport: { width: 1200, height: 800 } });
  await t.evaluate(() => { const td = document.querySelector('table.grid tr[data-open="b"] td[data-ek="invoice"]'); const r = td.getBoundingClientRect();
    td.dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch', bubbles: true, clientX: r.left + 5, clientY: r.top + 5 })); });
  await t.waitForSelector('table.grid tr[data-open="b"] td.te-on input', { timeout: 3000 });
  //    the tap after a long press is not lost: Esc, then a tap on a cell opens the device
  await t.keyboard.press('Escape'); await until(t, () => !document.querySelector('td.te-on'));
  await t.tap('table.grid tr[data-open="a"] td[data-ek="invoice"]');
  await until(t, async () => (await import('/js/01-core.js')).st.tab === 'a');

  assert.deepEqual(errors, []);
  console.log('table edit: all checks passed');
} finally { await browser.close(); server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
