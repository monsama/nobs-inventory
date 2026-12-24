/* The objects table: the Rack column is hidden until it is wanted, the Columns menu shows and hides columns, and the choice is kept. */
import { chromium } from 'playwright';
import { createApp } from '../../server/app.js';
import { openDb } from '../../server/db.js';
import { bootstrap } from '../../server/index.js';
import { seedBasics } from '../helpers.js';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import assert from 'node:assert/strict';
import { until } from './until.mjs';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ni-cols-'));
const db = openDb(path.join(dir, 'inventory.db'));
bootstrap(db, { NI_ADMIN_PASSWORD: 'adminpass123' }, () => {});
seedBasics(db);
const server = await new Promise(r => { const s = createApp({ db }).listen(0, '127.0.0.1', () => r(s)); });
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, args: ['--no-sandbox'] });
/* The List stays the devices view here, and the Table keeps the columns it had at first before 0.9.228: this test checks those. */
{ const nc = browser.newContext.bind(browser); browser.newContext = async (o) => { const c = await nc(o); await c.addInitScript(() => { try { localStorage.setItem('ni-list-view', '1'); localStorage.setItem('ni-tbl-filters', '1'); localStorage.setItem('ni-name-desc', '0'); if (!localStorage.getItem('ni-hidden-cols')) { localStorage.setItem('ni-hidden-cols', '["detail","chips","kind","host","vms","dir","dloc","rack","price","supplier","invoice","resp","urls","purchased","due","replPrice","maint","secureBoot"]'); localStorage.setItem('ni-cols-v', '11'); } } catch { /* none */ } }); return c; }; }
const errors = [];
try {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
  await p.goto(base + '/'); await p.waitForSelector('#lgUser');
  await p.fill('#lgUser', 'admin'); await p.fill('#lgPw', 'adminpass123'); await p.click('#lgOk');
  await until(p, async () => { const __mods = await Promise.all([import('/js/01-core.js')]); return (__mods[0].objs.length > 0); });
  await p.evaluate(async () => { const __mods = await Promise.all([import('/js/01-core.js'), import('/js/07-render.js')]); localStorage.removeItem('ni-hidden-cols'); __mods[0].st.hiddenCols = null; __mods[0].st.tab = 'table'; __mods[1].render(); });
  const heads = () => p.$$eval('#view thead th', ths => ths.map(t => t.textContent.trim()));
  let h = await heads();
  assert.ok(!h.includes('Rack'), 'Rack is shown by default: ' + h.join(','));
  await p.click('#colMenu > .menu-btn');
  // a column set in one click: Network shows the IP and MAC, not the model
  await p.click('[data-colpreset=network]');
  h = await heads();
  assert.ok(h.includes('IP') && h.includes('MAC') && !h.includes('Model'), 'the Network set: ' + h.join(','));
  assert.equal(await p.getAttribute('[data-colpreset=network]', 'aria-pressed'), 'true');
  assert.equal(await p.evaluate(() => !!document.querySelector('#colMenu .menubox:popover-open')), false, 'a set picked closes the menu');
  await p.click('#colMenu > .menu-btn');
  await p.click('[data-colpreset=basic]');
  h = await heads();
  assert.ok(h.includes('Model') && h.includes('Serial') && !h.includes('MAC'), 'the Basic set: ' + h.join(','));
  // each column on its own, under Choose columns (back to the defaults first)
  await p.evaluate(async () => { const v = await import('/js/02-views.js'); v.setHiddenCols(v.DEFAULT_HIDDEN_COLS); v.renderTable(); document.querySelector('#colMenu .menubox').showPopover(); });
  await p.click('#colPick > summary');
  await p.check('[data-col="rack"]');
  assert.equal(await p.evaluate(() => !!document.querySelector('#colMenu .menubox:popover-open')), true, 'the menu closed after a change');
  h = await heads();
  assert.ok(h.includes('Rack'), 'Rack did not appear: ' + h.join(','));
  await p.uncheck('[data-col="model"]');
  assert.ok(!(await heads()).includes('Model'), 'Model did not hide');
  await p.keyboard.press('Escape');
  assert.equal(await p.evaluate(() => !!document.querySelector('#colMenu .menubox:popover-open')), false, 'Esc closes the menu');
  assert.deepEqual(await p.evaluate(() => JSON.parse(localStorage.getItem('ni-hidden-cols'))), ['code', 'model', 'status', 'mac', 'serial', 'warranty', 'purpose', 'conn', 'gone', 'ls', 'kind', 'host', 'vms', 'dir', 'dloc', 'price', 'supplier', 'invoice', 'resp', 'urls', 'purchased', 'due', 'replPrice', 'maint', 'secureBoot'], 'the choice was not remembered (at first the Table shows the List\'s columns; Kind, Runs on, VMs, Directory, AD location, the cost, Responsible, Links, replacement, maintenance and Secure Boot columns are hidden until picked)');
  await p.reload(); await p.waitForSelector('#lgUser, #tabsbar');
  if (await p.isVisible('#lgUser')) { await p.fill('#lgUser', 'admin'); await p.fill('#lgPw', 'adminpass123'); await p.click('#lgOk'); }
  await until(p, async () => { const __mods = await Promise.all([import('/js/01-core.js')]); return (__mods[0].objs.length > 0); });
  await p.evaluate(async () => { const __mods = await Promise.all([import('/js/01-core.js'), import('/js/07-render.js')]); __mods[0].st.tab = 'table'; __mods[1].render(); });
  assert.ok(!(await heads()).includes('Model'), 'the choice was lost after a reload');
  assert.deepEqual(errors, [], 'page errors');
  console.log('columns: all checks passed');
} finally { await browser.close(); await new Promise(r => server.close(r)); db.close(); fs.rmSync(dir,{recursive:true,force:true}); }
