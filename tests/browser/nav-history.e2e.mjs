/* Back and forward: the browser's buttons (and a mouse's side buttons, which send the same) move between the views seen,
   the tab and the sidebar filters. Typing in a list's filter is one step, not one per letter. Back closes an open dialog
   first and keeps the view behind it. */
import { chromium } from 'playwright';
import { createApp } from '../../server/app.js';
import { openDb } from '../../server/db.js';
import { bootstrap } from '../../server/index.js';
import { loadState, saveState } from '../../server/state.js';
import { until } from './until.mjs';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import assert from 'node:assert/strict';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ni-nav-'));
const db = openDb(path.join(dir, 'inventory.db'));
bootstrap(db, { NI_ADMIN_PASSWORD: 'adminpass123' }, () => {});
saveState(db, { ...loadState(db), locs: ['HQ'], sites: ['HQ'],
  objs: [
    { id: 'a', code: 'INV-0001', type: 'pc', name: 'PC-1', status: 'active', loc: 'HQ', ovr: {}, feed: null },
    { id: 'b', code: 'INV-0002', type: 'printer', name: 'PRN-1', status: 'active', loc: 'HQ', ovr: {}, feed: null },
  ], rels: [], history: {} });
const server = await new Promise(r => { const x = createApp({ db }).listen(0, '127.0.0.1', () => r(x)); });
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, args: ['--no-sandbox'] });
/* The List stays the devices view here, as on a phone (on a wide screen the Table is): this test checks the List. */
{ const nc = browser.newContext.bind(browser); browser.newContext = async (o) => { const c = await nc(o); await c.addInitScript(() => { try { localStorage.setItem('ni-tbl-filters', '1'); localStorage.setItem('ni-name-desc', '0'); } catch { /* none */ } }); return c; }; }
const errors = [];
try {
  const p = await (await browser.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
  p.on('pageerror', e => errors.push(e.message));
  await p.goto(base + '/'); await p.waitForSelector('#lgUser');
  await p.fill('#lgUser', 'admin'); await p.fill('#lgPw', 'adminpass123'); await p.click('#lgOk');
  await until(p, async () => (await import('/js/01-core.js')).objs.length > 0);
  const st = () => p.evaluate(async () => { const { st } = await import('/js/01-core.js'); return { tab: st.tab, type: st.type, q: st.q, open: [...st.open] }; });
  /* A tab, or the Cards | Table switch of the Devices tab. */
  const tab = async t => {
    /* The Table has no tab of its own (0.9.231): it is opened for a job, as the app's links do. */
    if (t === 'table' && !(await p.locator('[data-vsw="table"]').count())) await p.evaluate(async () => { const c = await import('/js/01-core.js'); c.st.tab = 'table'; (await import('/js/07-render.js')).view(); });
    else if (['cards', 'table'].includes(t)){
      /* From another view: the Devices tab opens the one used last, so make that the one wanted (one step back, not two). */
      if (!(await p.locator(`[data-vsw="${t}"]`).count())){ await p.evaluate(async t => { const c = await import('/js/01-core.js'); (c.st.tabLast = c.st.tabLast || {}).devices = t; (await import('/js/02-views.js')).renderTabs(); }, t); await p.click('#tabsbar .tab:text-is("Devices")'); }
      if (await p.locator(`[data-vsw="${t}"]:not(.on)`).count()) await p.click(`[data-vsw="${t}"]`);
    } else await p.click(`#tabsbar [data-tab="${t}"]`);
    await until(p, async t => (await import('/js/01-core.js')).st.tab === t, t);
  };

  await tab('cards');
  await tab('table');
  await p.click('#typeList [data-type="printer"]'); await until(p, async () => (await import('/js/01-core.js')).st.type === 'printer');
  await p.evaluate(async () => (await import('/js/02-views.js')).openObj('a'));
  await until(p, async () => (await import('/js/01-core.js')).st.tab === 'a');

  await p.goBack(); await until(p, async () => (await import('/js/01-core.js')).st.tab === 'table');
  assert.equal((await st()).type, 'printer', 'back: the table with the printer filter');
  await p.goBack(); await until(p, async () => !(await import('/js/01-core.js')).st.type);
  assert.equal((await st()).tab, 'table', 'back: the table without the filter');
  await p.goBack(); await until(p, async () => (await import('/js/01-core.js')).st.tab === 'cards');
  await p.goForward(); await p.goForward(); await p.goForward();
  await until(p, async () => (await import('/js/01-core.js')).st.tab === 'a');
  assert.equal(await p.inputValue('#f_a_name'), 'PC-1', 'forward: the device page again');

  // a device's page closed since opens again when going back to it
  await tab('cards');
  await p.evaluate(async () => (await import('/js/02-views.js')).closeObjTab('a'));
  assert.ok(!(await st()).open.includes('a'));
  await p.goBack(); await until(p, async () => (await import('/js/01-core.js')).st.tab === 'a');
  assert.ok((await st()).open.includes('a'), 'the tab is back');

  // typing in a list's filter is one step
  await tab('cards');
  await p.fill('#search', 'P'); await p.press('#search', 'Escape'); await p.fill('#search', 'PR'); await p.press('#search', 'Escape'); await p.fill('#search', 'PRN'); await p.press('#search', 'Escape');
  await until(p, async () => (await import('/js/01-core.js')).st.q === 'PRN');
  await tab('table');
  await p.goBack(); await until(p, async () => (await import('/js/01-core.js')).st.tab === 'cards');
  assert.equal((await st()).q, 'PRN', 'back to the cards with the filter as it was typed');

  // back with a dialog open closes the dialog and stays on the view
  await p.evaluate(async () => (await import('/js/04-settings.js')).openSettings());
  await p.waitForSelector('#mdl');
  await p.goBack(); await until(p, () => !document.querySelector('#mdl'));
  assert.equal((await st()).tab, 'cards', 'the view behind the dialog stays');

  // back with a dialog open on a device's page: the address still names that device
  await tab('table');
  await p.evaluate(async () => (await import('/js/02-views.js')).openObj('b'));
  await until(p, async () => (await import('/js/01-core.js')).st.tab === 'b');
  await p.evaluate(async () => (await import('/js/04-settings.js')).openSettings());
  await p.waitForSelector('#mdl');
  await p.goBack(); await until(p, () => !document.querySelector('#mdl'));
  assert.equal((await st()).tab, 'b');
  assert.equal(new URL(p.url()).search, '?o=INV-0002', 'the address names the device still shown');

  // a dialog opened from Settings: back closes it and Settings comes back; back again closes Settings
  await p.evaluate(async () => { const c = await import('/js/01-core.js'); c.st.setTab = 'mail'; (await import('/js/04-settings.js')).openSettings(); });
  await p.waitForSelector('#dgPreview'); await p.click('#dgPreview');
  await p.waitForSelector('#mdl:not(:has(#setPane)) .mh');
  await p.goBack(); await p.waitForSelector('#mdl #setPane');
  assert.equal(await p.$$eval('#mdlGhost', g => g.length), 0);
  await p.goBack(); await until(p, () => !document.querySelector('#mdl'));
  assert.equal((await st()).tab, 'b', 'still the device page');

  // the Where are they? filter is a step too
  await tab('table');
  await p.evaluate(async () => { const c = await import('/js/01-core.js'); c.st.where = true; (await import('/js/07-render.js')).view(); });
  await tab('cards');
  await p.goBack(); await until(p, async () => (await import('/js/01-core.js')).st.tab === 'table');
  assert.equal(await p.evaluate(async () => (await import('/js/01-core.js')).st.where), true, 'back: the filter as it was');
  await p.goBack(); await until(p, async () => !(await import('/js/01-core.js')).st.where);
  await p.evaluate(async () => { const c = await import('/js/01-core.js'); c.st.where = false; (await import('/js/07-render.js')).view(); });

  // V goes to the next view in the switch: from the Table (opened for a job, so in the switch) back to the List; with
  // nothing else to switch to, it stays
  await tab('table');
  await p.evaluate(() => document.activeElement && document.activeElement.blur());
  await p.keyboard.press('v'); await until(p, async () => (await import('/js/01-core.js')).st.tab === 'cards');
  if (!(await p.locator('[data-vsw]').count())) { await p.keyboard.press('v'); await p.waitForTimeout(200); assert.equal(await p.evaluate(async () => (await import('/js/01-core.js')).st.tab), 'cards'); }
  // a grouped tab dragged moves with all its views (Devices opened last on Table: Cards goes along)
  const order = await p.evaluate(async () => { const c = await import('/js/01-core.js'), v = await import('/js/02-views.js');
    c.st.tabIds = ['mine', 'overview', 'review', 'cards', 'table', 'map', 'plans', 'net', 'prn', 'rack', 'sw', 'contracts', 'contacts'];
    /* a saved order from before IP addresses gets it beside Ports; Printers (gone from Network in 0.9.209) leaves it */
    v.reorderTabs('table', 'contracts'); return c.st.tabIds.join(','); });
  assert.match(order, /^mine,overview,review,map,plans,net,ips,rack,sw,contracts,contacts,cards,table(,|$)/);
  assert.deepEqual(errors, [], 'no page errors');
  console.log('back and forward: all checks passed');
} finally { await browser.close(); server.close(); }
