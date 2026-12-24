/* The card of devices over a count (used-by.js), in the four places beside the printers: a package's count in Software
   (with the version on each, one other than most have first), a licence's "N used", a contact's "Responsible for N
   devices" and a person's devices (Settings → Users, and the people a search finds above the list). It opens on
   resting the pointer, a click still does what it did (the row opens, the Table or the list shows them), and a device
   in a card opens; from Settings, the dialog closes first. */
import { chromium } from 'playwright';
import { createApp } from '../../server/app.js';
import { openDb } from '../../server/db.js';
import { bootstrap } from '../../server/index.js';
import { loadState, saveState } from '../../server/state.js';
import { until, openSetTab } from './until.mjs';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import assert from 'node:assert/strict';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ni-cards-'));
const db = openDb(path.join(dir, 'inventory.db'));
bootstrap(db, { NI_ADMIN_PASSWORD: 'adminpass123' }, () => {});
const s0 = loadState(db);
const dev = (id, name, more = {}) => ({ id, code: 'INV-' + id, type: 'pc', name, status: 'active', loc: '', ovr: {}, feed: null, added: '2026-01-01T08:00:00.000Z', ...more });
saveState(db, { ...s0, locs: ['HQ / Floor 2'],
  users: [...s0.users, { id: 'u1', name: 'Anna Muster', login: 'amuster', dept: 'Logistik', role: 'none', active: true, source: 'manual', groups: [] }],
  objs: [
    dev('a', 'PC-ANNA', { user: 'Anna Muster', uid: 'u1', model: 'Latitude 5440', loc: 'HQ / Floor 2', respIn: 'k1', software: [{ name: 'Office Suite', version: '16.0' }, { name: '7-Zip', version: '24.08' }] }),
    dev('b', 'PC-BEN', { respIn: 'k1', software: [{ name: 'Office Suite', version: '16.0' }, { name: '7-Zip', version: '19.00' }] }),
    dev('c', 'PC-CARA', { software: [{ name: '7-Zip', version: '24.08' }] }),
    dev('m', 'MON-ANNA', { type: 'monitor', user: 'Anna Muster', uid: 'u1' }),
  ],
  licences: [{ id: 'l1', name: 'Office Suite', seats: 1, per: 'year' }],
  contacts: [{ id: 'k1', kind: 'internal', name: 'Jörg Intern' }],
  rels: [], history: {} });
const server = await new Promise(r => { const x = createApp({ db }).listen(0, '127.0.0.1', () => r(x)); });
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, args: ['--no-sandbox'] });
const errors = [];
const shots = process.env.NI_SHOTS;
try {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('ni-started', '1'); localStorage.setItem('ni-list-view', '1'); localStorage.setItem('ni-tbl-filters', '1'); localStorage.setItem('ni-name-desc', '0'); } catch { /* none */ } });
  const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
  await p.goto(`http://127.0.0.1:${server.address().port}/`); await p.waitForSelector('#lgUser');
  await p.fill('#lgUser', 'admin'); await p.fill('#lgPw', 'adminpass123'); await p.click('#lgOk');
  await until(p, async () => (await import('/js/01-core.js')).objs.length > 0);
  const go = tab => p.evaluate(async t => { const c = await import('/js/01-core.js'); c.st.tab = t; (await import('/js/07-render.js')).render(); }, tab);
  const card = () => p.textContent('#usedByPop');
  const names = () => p.$$eval('#usedByPop .ub-name', l => l.map(x => x.textContent));
  const away = async () => { await p.mouse.move(2, 400); await until(p, () => !document.getElementById('usedByPop')); };
  const tab = () => p.evaluate(async () => (await import('/js/01-core.js')).st.tab);

  // 1. Software: the count of 7-Zip, the device with another version first
  await go('sw'); await p.waitForSelector('#swBody [data-usedby="7-Zip"]');
  await p.hover('#swBody [data-usedby="7-Zip"]'); await p.waitForSelector('#usedByPop');
  assert.match(await card(), /7-Zip: on 3 devices.*Most have 24\.08/s);
  assert.deepEqual(await names(), ['PC-BEN', 'PC-ANNA', 'PC-CARA'], 'the other version first');
  assert.match(await card(), /Version 19\.00 \(most have 24\.08\)/);
  if (shots) await p.screenshot({ path: path.join(shots, 'card-software.png') });
  await away();
  //    a click opens the row, as a click on the row does
  await p.click('#swBody [data-usedby="7-Zip"]');
  await p.waitForSelector('#swBody tr.sw-detail[data-swd="7-Zip"]');

  // 2. Licences: Office Suite, 2 used of 1 seat; the devices it counts with the package; from there, in the Table
  await p.hover('.panelbox.lic [data-usedby="l1"]'); await p.waitForSelector('#usedByPop');
  assert.match(await card(), /Office Suite: 2 of 1 seat used, 1 over/);
  assert.deepEqual(await names(), ['PC-ANNA', 'PC-BEN']);
  assert.match(await card(), /Office Suite 16\.0/);
  await p.click('#usedByPop [data-ubfoot]');
  await until(p, async () => (await import('/js/01-core.js')).st.tab === 'table');
  assert.match(await p.textContent('#fbar'), /Devices counted by the licence Office Suite/);

  // 3. Contacts: Responsible for 2 devices; a device in the card opens; a click shows them in the Table
  await go('contacts'); await p.waitForSelector('[data-cndevs="k1"]');
  await p.hover('[data-cndevs="k1"]'); await p.waitForSelector('#usedByPop');
  assert.match(await card(), /Jörg Intern: responsible for 2 devices/);
  assert.deepEqual(await names(), ['PC-ANNA', 'PC-BEN']);
  assert.match(await card(), /PC-ANNA.*PC · HQ · Floor 2/s);
  await p.click('#usedByPop [data-open="b"]');
  await until(p, async () => (await import('/js/01-core.js')).st.tab === 'b');
  await until(p, () => !document.getElementById('usedByPop'));
  await go('contacts'); await p.waitForSelector('[data-cndevs="k1"]');
  await p.click('[data-cndevs="k1"]');
  await until(p, async () => (await import('/js/01-core.js')).st.tab === 'table');
  assert.equal(await p.evaluate(async () => (await import('/js/01-core.js')).st.resp), 'k1');

  // 4. People: Settings → Users, the count of Anna's devices; the card is over the dialog, and a device opened from it
  //    closes Settings first
  await p.click('#setBtn'); await openSetTab(p, 'users');
  /* people without access are listed under a tab of their own */
  await p.waitForSelector('#setUsers [data-ukind="all"]'); await p.click('#setUsers [data-ukind="all"]');
  const cnt = p.locator('#setUsers [aria-label="Devices of Anna Muster: 2"]');
  await cnt.waitFor(); await cnt.hover(); await p.waitForSelector('#usedByPop');
  assert.match(await card(), /Anna Muster: 2 devices.*Logistik · amuster/s);
  assert.deepEqual(await names(), ['MON-ANNA', 'PC-ANNA']);
  assert.match(await card(), /PC · Latitude 5440 · HQ · Floor 2/);
  assert.equal(await p.evaluate(() => { const r = document.getElementById('usedByPop').getBoundingClientRect(); const el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!el && !!el.closest('#usedByPop'); }), true, 'the card is over the Settings dialog, not under it');
  if (shots) await p.screenshot({ path: path.join(shots, 'card-person.png') });
  await p.click('#usedByPop [data-open="a"]');
  await until(p, async () => (await import('/js/01-core.js')).st.tab === 'a' && !document.querySelector('#mdl[open]'));
  //    the people a search finds, above the list: the same card; a click shows the person's devices
  await go('cards'); await p.waitForSelector('#cards');
  await p.fill('#search', 'Anna Mus');
  await p.waitForSelector('.hits [data-usedby="u1"]');
  await p.locator('#search').press('Escape');   /* the search's own hits close, its filter stays */
  await p.hover('.hits [data-usedby="u1"]'); await p.waitForSelector('#usedByPop');
  assert.match(await card(), /Anna Muster: 2 devices/);
  await p.keyboard.press('Escape');
  await until(p, () => !document.getElementById('usedByPop'));
  await p.click('.hits [data-usedby="u1"]');
  await until(p, async () => { const c = await import('/js/01-core.js'); return c.st.person === 'u1' || /Anna Muster/.test(document.getElementById('fbar').textContent); });
  assert.ok(['cards', 'table'].includes(await tab()));
  // the keyboard: the focus on a count shows its card, Down goes into it, Tab leaves it for what follows its button
  await go('contacts'); await p.waitForSelector('[data-cndevs="k1"]');
  await p.keyboard.press('Shift');   /* the last input is the keyboard: the focus that follows shows its ring */
  await p.evaluate(() => document.querySelector('[data-cndevs="k1"]').focus());
  await p.waitForSelector('#usedByPop');
  assert.equal(await p.getAttribute('[data-cndevs="k1"]', 'aria-controls'), 'usedByPop');
  await p.keyboard.press('ArrowDown');
  assert.equal(await p.evaluate(() => !!document.activeElement.closest('#usedByPop')), true, 'Down goes into the card');
  const after = await p.evaluate(() => { const all = [...document.querySelectorAll('a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter(x => !x.closest('#usedByPop') && !x.disabled && x.tabIndex >= 0 && x.offsetParent); return all[all.indexOf(document.querySelector('[data-cndevs="k1"]')) + 1].outerHTML.slice(0, 80); });
  await p.keyboard.press('Tab');
  await until(p, () => !document.getElementById('usedByPop'));
  assert.equal(await p.evaluate(() => document.activeElement.outerHTML.slice(0, 80)), after, 'Tab goes on from the button, not to the end of the page');
  // a card whose view is drawn again goes with it
  await p.hover('[data-cndevs="k1"]'); await p.waitForSelector('#usedByPop');
  await p.evaluate(async () => (await import('/js/07-render.js')).view());
  await until(p, () => !document.getElementById('usedByPop'));
  // a tap (touch screen) on a person's count in Settings shows the card; Settings stays open, nothing else happens
  const tctx = await browser.newContext({ viewport: { width: 1000, height: 800 }, hasTouch: true });
  await tctx.addInitScript(() => { try { localStorage.setItem('ni-started', '1'); localStorage.setItem('ni-list-view', '1'); localStorage.setItem('ni-tbl-filters', '1'); localStorage.setItem('ni-name-desc', '0'); } catch { /* none */ } });
  const t = await tctx.newPage(); t.on('pageerror', e => errors.push(e.message));
  await t.goto(`http://127.0.0.1:${server.address().port}/`); await t.waitForSelector('#lgUser');
  await t.fill('#lgUser', 'admin'); await t.fill('#lgPw', 'adminpass123'); await t.click('#lgOk');
  await until(t, async () => (await import('/js/01-core.js')).objs.length > 0);
  await t.click('#setBtn'); await openSetTab(t, 'users');
  await t.waitForSelector('#setUsers [data-ukind="all"]'); await t.click('#setUsers [data-ukind="all"]');
  await t.tap('#setUsers [aria-label="Devices of Anna Muster: 2"]');
  await t.waitForSelector('#usedByPop');
  assert.equal(await t.locator('#mdl[open] #setUsers').count(), 1, 'Settings stays open');
  assert.match(await t.textContent('#usedByPop'), /Anna Muster: 2 devices/);
  await t.tap('#usedByPop [data-ubfoot]');
  await until(t, async () => !document.querySelector('#mdl[open]') && ['cards', 'table'].includes((await import('/js/01-core.js')).st.tab));
  await tctx.close();
  assert.deepEqual(errors, [], 'page errors');
  console.log('device cards: all checks passed');
} finally { await browser.close(); await new Promise(r => server.close(r)); db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
