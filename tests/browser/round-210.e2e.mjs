/* Browser test of round 210: Intune's compliance in a row as a shield icon (its words in the tooltip, read out and on
   paper); and Edited goes from a row once every field set by hand is back to automatic. */
import { chromium } from 'playwright';
import { createApp } from '../../server/app.js';
import { openDb } from '../../server/db.js';
import { bootstrap } from '../../server/index.js';
import { loadState, saveState } from '../../server/state.js';
import { until } from './until.mjs';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import assert from 'node:assert/strict';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ni-r210-'));
const db = openDb(path.join(dir, 'inventory.db'));
bootstrap(db, { NI_ADMIN_PASSWORD: 'adminpass123' }, () => {});
const g = c => ({ id: 'g-' + c, intuneId: 'i-' + c, join: 'Entra joined', managed: 'Intune', compliance: c, seen: '2026-12-01' });
const s0 = loadState(db);
saveState(db, { ...s0, locs: ['Bern / IT'], history: {}, objs: [
  { id: 'a', code: 'INV-1', type: 'notebook', name: 'NB-BAD', status: 'active', loc: 'Bern / IT', graph: g('noncompliant') },
  { id: 'b', code: 'INV-2', type: 'notebook', name: 'NB-GRACE', status: 'active', loc: 'Bern / IT', graph: g('inGracePeriod') },
  { id: 'c', code: 'INV-3', type: 'notebook', name: 'NB-OK', status: 'active', loc: 'Bern / IT', graph: g('compliant'),
    purpose: 'Typed', src: { purpose: 'hand' }, pick: { purpose: 'hand' }, vals: { purpose: { ad: ['From AD', '2026-12-01'] } }, inAd: true } ], rels: [] });
const server = await new Promise(r => { const x = createApp({ db }).listen(0, '127.0.0.1', () => r(x)); });
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, args: ['--no-sandbox'] });
const errors = [];
try {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, colorScheme: 'dark' });
  await ctx.addInitScript(() => { try { localStorage.setItem('ni-started', '1'); localStorage.setItem('ni-list-view', '1'); localStorage.setItem('ni-tbl-filters', '1'); localStorage.setItem('ni-name-desc', '0'); } catch { /* none */ } });
  const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
  await p.goto(base); await p.waitForSelector('#lgUser'); await p.fill('#lgUser', 'admin'); await p.fill('#lgPw', 'adminpass123'); await p.click('#lgOk'); await p.waitForSelector('#cards .lrow');
  await p.evaluate(async () => { const c = await import('/js/01-core.js'); c.SYNC.graph = true; (await import('/js/07-render.js')).render(); });
  const row = id => p.locator(`#cards .lrow[data-open="${id}"]`);

  // 1. compliance as an icon: no cut-off word, the words in the tooltip and for a screen reader
  await p.waitForSelector('#cards .compl-ico');
  const bad = row('a').locator('.compl-ico');
  assert.equal(await bad.getAttribute('aria-label'), 'Intune: Not compliant');
  assert.equal(await bad.getAttribute('title'), 'Intune: Not compliant');
  assert.ok(await bad.locator('svg').count());
  assert.equal(await bad.locator('.st-txt').isVisible(), false, 'no word on screen');
  const box = await bad.boundingBox(); assert.ok(box.width <= 26, `an icon, ${box.width}px wide`);
  assert.equal(await row('b').locator('.compl-ico').getAttribute('aria-label'), 'Intune: In grace period');
  assert.equal(await row('c').locator('.compl-ico').count(), 0, 'compliant: nothing');
  if (process.env.NI_SHOTS) await p.locator('#cards').screenshot({ path: path.join(process.env.NI_SHOTS, 'compliance-icons.png') });

  // 2. Edited: shown after an edit by hand; gone once the field is back to automatic
  await p.evaluate(async () => { const c = await import('/js/01-core.js'); c.objs.find(o => o.id === 'c').handAt = new Date(Date.now() + 1000).toISOString(); (await import('/js/07-render.js')).render(); });
  await until(p, () => !!document.querySelector('#cards .lrow[data-open="c"] .mk-hand'));
  await p.evaluate(async () => { const c = await import('/js/01-core.js'), o = c.objs.find(x => x.id === 'c'); (await import('/js/srcpick.js')).applyPick(o, 'purpose', ''); (await import('/js/07-render.js')).render(); });
  await until(p, () => !document.querySelector('#cards .lrow[data-open="c"] .mk-hand'));
  assert.equal(await p.evaluate(async () => (await import('/js/01-core.js')).objs.find(x => x.id === 'c').purpose), 'From AD', 'back to AD\'s value');

  assert.deepEqual(errors, []);
  console.log('round 210: all checks passed');
} finally { await browser.close(); server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
