/* Browser test of round 199: ticking a row of the Table leaves it scrolled where it was; devices dragged by their type
   icon onto a type on the left take that type (the ticked ones together), one that cannot (a host with its VMs) stays
   and is named, and one Undo takes it all back. */
import { chromium } from 'playwright';
import { createApp } from '../../server/app.js';
import { openDb } from '../../server/db.js';
import { bootstrap } from '../../server/index.js';
import { loadState, saveState } from '../../server/state.js';
import { until, storedBy } from './until.mjs';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import assert from 'node:assert/strict';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ni-r199-'));
const db = openDb(path.join(dir, 'inventory.db'));
bootstrap(db, { NI_ADMIN_PASSWORD: 'adminpass123' }, () => {});
const d = (id, type, name, more) => ({ id, code: 'INV-' + id, type, name, status: 'active', loc: 'Zürich / IT', ovr: {}, serial: 'S-' + id, model: 'M', ...more });
const s0 = loadState(db), objs = [d('nb', 'notebook', 'NB-1'), d('host', 'server', 'SRV-HOST'), d('vm', 'server', 'VM-1', { kind: 'vm' })];
for (let i = 0; i < 70; i++) objs.push(d('pc' + i, 'pc', 'PC-' + String(i).padStart(3, '0')));
saveState(db, { ...s0, locs: ['Zürich / IT'], history: {}, objs, rels: [{ id: 'h1', from: 'vm', to: 'host', kind: 'hosted' }] });
const stored = check => storedBy(() => loadState(db), check);
const server = await new Promise(r => { const x = createApp({ db }).listen(0, '127.0.0.1', () => r(x)); });
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, args: ['--no-sandbox'] });
const errors = [];
const go = (p, t, x = {}) => p.evaluate(async ([t, x]) => { const c = await import('/js/01-core.js'); Object.assign(c.st, x); if (x.bulk) c.st.bulk = new Set(x.bulk); c.st.tab = t; (await import('/js/07-render.js')).view(); }, [t, x]);
const typeOf = (p, id) => p.evaluate(async id => (await import('/js/01-core.js')).byId(id).type, id);
try {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 800 } });
  await ctx.addInitScript(() => { try { localStorage.setItem('ni-started', '1'); localStorage.setItem('ni-tbl-filters', '1'); localStorage.setItem('ni-name-desc', '0'); } catch { /* none */ } });
  const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
  await p.goto(base); await p.waitForSelector('#lgUser'); await p.fill('#lgUser', 'admin'); await p.fill('#lgPw', 'adminpass123'); await p.click('#lgOk'); await p.waitForSelector('#cards .lrow');

  // 1. the Table: a tick leaves it where it was scrolled to
  await go(p, 'table'); await p.waitForSelector('#view tbody tr');
  await p.evaluate(() => { document.querySelector('#view .gridwrap').scrollTop = 900; });
  const row = p.locator('#view tbody tr').nth(45); await row.locator('input[type=checkbox]').click();
  await until(p, async () => (await import('/js/01-core.js')).st.bulk.size === 1);
  assert.ok(await p.evaluate(() => document.querySelector('#view .gridwrap').scrollTop) > 800, 'not back at the top');

  // 2. one device dragged by its icon onto Notebook
  await go(p, 'cards', { bulk: [] }); await p.waitForSelector('[data-dragid="pc0"]');
  await p.locator('[data-dragid="pc0"]').dragTo(p.locator('#typeList [data-type="notebook"]'));
  await stored(s => s.objs.find(o => o.id === 'pc0').type === 'notebook');
  assert.match(await p.textContent('#toast'), /PC-000 is a Notebook now/);
  await p.click('#toast .t-undo'); await stored(s => s.objs.find(o => o.id === 'pc0').type === 'pc');

  // 3. the ticked devices go together; the host with its VM stays and is named
  await go(p, 'cards', { bulk: ['pc1', 'pc2', 'host'] }); await p.waitForSelector('[data-dragid="pc1"]');
  await p.locator('[data-dragid="pc1"]').dragTo(p.locator('#typeList [data-type="notebook"]'));
  await stored(s => ['pc1', 'pc2'].every(id => s.objs.find(o => o.id === id).type === 'notebook'));
  assert.equal(await typeOf(p, 'host'), 'server');
  assert.match(await p.textContent('#toast'), /2 devices are a Notebook now; SRV-HOST stays as it is/);
  //    the ones moved are no longer ticked; the one that stays keeps its tick
  assert.deepEqual(await p.evaluate(async () => [...(await import('/js/01-core.js')).st.bulk]), ['host']);
  //    a line in the history
  assert.ok(await p.evaluate(async () => ((await import('/js/01-core.js')).HISTORY.pc1 || []).some(h => /Type changed from PC to Notebook/.test(h.msg))));
  await p.click('#toast .t-undo'); await stored(s => ['pc1', 'pc2'].every(id => s.objs.find(o => o.id === id).type === 'pc'));

  // 4. from the Table too
  await go(p, 'table', { bulk: [] }); await p.waitForSelector('#view [data-dragid="nb"]');
  await p.locator('#view [data-dragid="nb"]').dragTo(p.locator('#typeList [data-type="pc"]'));
  await stored(s => s.objs.find(o => o.id === 'nb').type === 'pc');

  assert.deepEqual(errors, []);
  console.log('round 199: all checks passed');
} finally { await browser.close(); server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
