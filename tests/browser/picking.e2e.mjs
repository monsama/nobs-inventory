/* Picking several cards: Ctrl+click or a card's corner picks one, Shift+click a range. In Cards the pick is the Table's
   selection and opens as tabs; in Pending devices (Cards and Table showing the waiting devices) it is accepted or ignored at
   once, with one Undo. */
import { chromium } from 'playwright';
import { createApp } from '../../server/app.js';
import { openDb } from '../../server/db.js';
import { bootstrap } from '../../server/index.js';
import { loadState, saveState } from '../../server/state.js';
import { mergeRecords } from '../../server/feed.js';
import { seedBasics } from '../helpers.js';
import { until } from './until.mjs';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import assert from 'node:assert/strict';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ni-pick-'));
const db = openDb(path.join(dir, 'inventory.db'));
bootstrap(db, { NI_ADMIN_PASSWORD: 'adminpass123' }, () => {});
seedBasics(db);
const s = loadState(db);
s.intake = { lansweeper: 'review' };   /* set to wait: the six new PCs wait in Pending devices */
mergeRecords(s, Array.from({ length: 6 }, (_, i) => ({ name: 'NEW-PC-' + i, serial: 'NS' + i, ip: '10.9.0.' + (i + 1), assetType: 'Windows', model: 'HP', ref: String(900 + i) })), new Date());
saveState(db, s);
const server = await new Promise(r => { const x = createApp({ db }).listen(0, '127.0.0.1', () => r(x)); });
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, args: ['--no-sandbox'] });
const errors = [];
try {
  const lctx = await browser.newContext({ viewport: { width: 1500, height: 900 } });
  await lctx.addInitScript(() => { try { localStorage.setItem('ni-list-view', '1'); localStorage.setItem('ni-tbl-filters', '1'); localStorage.setItem('ni-name-desc', '0'); } catch { /* none */ } });   /* the List, not the Table, on a wide screen */
  const p = await lctx.newPage();
  p.on('pageerror', e => errors.push(e.message));
  await p.goto(`http://127.0.0.1:${server.address().port}/`); await p.waitForSelector('#lgUser');
  await p.fill('#lgUser', 'admin'); await p.fill('#lgPw', 'adminpass123'); await p.click('#lgOk');
  await until(p, async () => (await import('/js/01-core.js')).objs.length > 0);
  const core = fn => p.evaluate(fn);

  // Cards: Ctrl+click one, Shift+click to the fourth: four picked, shared with the Table
  await p.evaluate(async t => { (await import('/js/01-core.js')).st.tab = t; (await import('/js/07-render.js')).view(); }, 'cards'); await p.waitForSelector('#cards .card');
  const cards = p.locator('#cards .card');
  const names = await cards.evaluateAll(cs => cs.slice(0, 4).map(c => c.dataset.open));
  await cards.nth(0).click({ modifiers: ['Control'] });
  assert.equal(await p.locator('#tabsbar [data-tab]').count() > 0, true);
  assert.equal(await core(async () => (await import('/js/01-core.js')).st.tab), 'cards', 'a Ctrl+click does not open the card');
  await cards.nth(3).click({ modifiers: ['Shift'] });
  await until(p, async () => (await import('/js/01-core.js')).st.bulk.size === 4);
  assert.match(await p.textContent('#toolbar'), /4 selected/);
  assert.equal(await p.locator('#cards .card.picked').count(), 4);
  // while cards are picked, a plain click picks another one (and takes it back), it does not open it
  await cards.nth(5).click();
  await until(p, async () => (await import('/js/01-core.js')).st.bulk.size === 5);
  assert.equal(await core(async () => (await import('/js/01-core.js')).st.tab), 'cards', 'a plain click while picking does not open the card');
  await cards.nth(5).click();
  await until(p, async () => (await import('/js/01-core.js')).st.bulk.size === 4);
  // Open them all as tabs
  await p.click('#cdOpen');
  await until(p, async () => (await import('/js/01-core.js')).st.open.length === 4);
  assert.deepEqual(await core(async () => (await import('/js/01-core.js')).st.open), names);
  // the same pick in the Table, which can open them too
  await p.evaluate(async t => { (await import('/js/01-core.js')).st.tab = t; (await import('/js/07-render.js')).view(); }, 'table'); await p.waitForSelector('#bkAct');
  assert.match(await p.textContent('#toolbar'), /4 selected/);
  // Ctrl+A picks every card shown, Escape takes the pick back
  await p.evaluate(async t => { (await import('/js/01-core.js')).st.tab = t; (await import('/js/07-render.js')).view(); }, 'cards');
  await p.keyboard.press('Control+a');
  await until(p, async () => { const c = await import('/js/01-core.js'); return c.st.bulk.size === c.filtered().length && c.st.bulk.size > 4; });
  await p.keyboard.press('Escape');
  await until(p, async () => (await import('/js/01-core.js')).st.bulk.size === 0);
  await p.evaluate(async t => { (await import('/js/01-core.js')).st.tab = t; (await import('/js/07-render.js')).view(); }, 'table'); await p.waitForSelector('table.grid');
  await p.keyboard.press('Control+a');
  await until(p, async () => (await import('/js/01-core.js')).st.bulk.size === document.querySelectorAll('table.grid [data-sel]').length);
  await p.keyboard.press('Escape');
  // a plain click still opens a card
  await p.evaluate(async t => { (await import('/js/01-core.js')).st.tab = t; (await import('/js/07-render.js')).view(); }, 'cards');
  await cards.nth(1).click();
  await until(p, async () => (await import('/js/01-core.js')).st.tab !== 'cards');

  // Pending devices: the corner picks one, Shift+click the range; Accept takes those three in, Undo puts them back
  await p.click('#tabsbar [data-tab=review]'); await p.waitForSelector('#tabsbar .tab-review[aria-pressed="true"]');
  assert.match(await p.textContent('#toolbar'), /6 of 6 pending/);
  const rv = p.locator('#cards .card');
  assert.equal(await rv.count(), 6);
  await rv.nth(0).locator('.cardtick').click();
  await rv.nth(2).click({ modifiers: ['Shift'] });
  await p.waitForSelector('#rvAccept');
  assert.match(await p.textContent('#toolbar'), /3 selected/);
  await p.click('#rvAccept');
  await until(p, async () => { const c = await import('/js/01-core.js'); return c.REVIEW.length === 3 && c.objs.filter(o => /^NEW-PC/.test(o.name)).length === 3; });
  await p.click('#toast .t-undo');
  await until(p, async () => (await import('/js/01-core.js')).REVIEW.length === 6);
  // the Table shows them too, searchable, with Accept and Ignore for the ticked rows
  await p.evaluate(async t => { (await import('/js/01-core.js')).st.tab = t; (await import('/js/07-render.js')).view(); }, 'table'); await p.waitForSelector('table.grid');
  assert.equal(await p.locator('table.grid tbody tr').count(), 6);
  assert.ok((await p.locator('table.grid thead th').allTextContents()).some(t => /Found by/.test(t)), 'Pending devices has a Found by column');
  assert.match(await p.textContent('table.grid tbody tr:first-child'), /Lansweeper/);
  assert.equal(await p.locator('#rvAcceptAll').count(), 1, 'Accept all in the Table too');
  await p.fill('#search', 'NEW-PC-4'); await p.press('#search', 'Escape'); await until(p, () => document.querySelectorAll('table.grid tbody tr').length === 1);
  await p.locator('table.grid tbody tr input[data-sel]').check();
  await p.waitForSelector('#rvIgnore');
  await p.click('#rvIgnore');
  await until(p, async () => (await import('/js/01-core.js')).REVIEW.filter(o => o.review.ignored).length === 1);
  await p.fill('#search', '');
  // the overview counts the waiting ones and leads to them
  await p.click('#tabsbar [data-tab=overview]');
  await p.waitForSelector('[data-ovrv]');
  assert.match(await p.textContent('[data-ovrv]'), /5[\s\S]*Pending/);
  await p.click('[data-ovrv]');
  await until(p, async () => { const c = await import('/js/01-core.js'); return c.st.scope === 'review' && c.st.tab === 'cards'; });
  await p.evaluate(async t => { (await import('/js/01-core.js')).st.tab = t; (await import('/js/07-render.js')).view(); }, 'table'); await p.waitForSelector('table.grid');
  // back to the inventory, where the waiting and the ignored ones are not
  await p.click('#tabsbar .tab-review');
  await until(p, async () => (await import('/js/01-core.js')).st.scope === null);
  assert.equal(await p.locator('table.grid tbody tr:has-text("NEW-PC")').count(), 0);

  assert.deepEqual(errors, [], 'no page errors');
  console.log('picking cards: all checks passed');
} finally { await browser.close(); server.close(); }
