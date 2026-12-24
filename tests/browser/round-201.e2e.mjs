/* Browser test of round 201, export everything: Settings → System → Backups has the button, it downloads one Excel
   workbook, and the panel's parts neither overlap nor touch its border. */
import { chromium } from 'playwright';
import { createApp } from '../../server/app.js';
import { openDb } from '../../server/db.js';
import { bootstrap } from '../../server/index.js';
import { loadState, saveState } from '../../server/state.js';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import assert from 'node:assert/strict';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ni-r201-'));
const db = openDb(path.join(dir, 'inventory.db'));
bootstrap(db, { NI_ADMIN_PASSWORD: 'adminpass123' }, () => {});
const s0 = loadState(db);
saveState(db, { ...s0, locs: ['Zürich / IT'], history: {}, objs: [{ id: 'a', code: 'INV-a', type: 'pc', name: 'PC-1', status: 'active', loc: 'Zürich / IT', purchased: '2024-03-15' }], rels: [] });
const server = await new Promise(r => { const x = createApp({ db }).listen(0, '127.0.0.1', () => r(x)); });
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, args: ['--no-sandbox'] });
const errors = [];
try {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 }, acceptDownloads: true });
  await ctx.addInitScript(() => { try { localStorage.setItem('ni-started', '1'); localStorage.setItem('ni-list-view', '1'); localStorage.setItem('ni-tbl-filters', '1'); localStorage.setItem('ni-name-desc', '0'); } catch { /* none */ } });
  const p = await ctx.newPage(); p.on('pageerror', e => errors.push(e.message));
  await p.goto(base); await p.waitForSelector('#lgUser'); await p.fill('#lgUser', 'admin'); await p.fill('#lgPw', 'adminpass123'); await p.click('#lgOk'); await p.waitForSelector('#cards .lrow');
  await p.evaluate(async () => { const c = await import('/js/01-core.js'); c.st.setTab = 'backups'; (await import('/js/04-settings.js')).openSettings(); });
  await p.waitForSelector('#exportAll');

  // 1. the panel: the button inside its box, clear of the border and the note above
  const g = await p.evaluate(() => { const b = document.getElementById('exportAll'), box = b.closest('.panelbox'), note = box.querySelector('.note');
    const r = b.getBoundingClientRect(), x = box.getBoundingClientRect(), n = note.getBoundingClientRect();
    return { left: r.left - x.left, right: x.right - r.right, bottom: x.bottom - r.bottom, gap: r.top - n.bottom }; });
  for (const [k, v] of Object.entries(g)) assert.ok(v >= 4, `${k} is ${v}px`);

  // 2. the download: one workbook named for the day
  const [dl] = await Promise.all([p.waitForEvent('download'), p.click('#exportAll')]);
  assert.match(dl.suggestedFilename(), /^nobs-inventory-everything-\d{4}-\d{2}-\d{2}\.xlsx$/);
  const buf = fs.readFileSync(await dl.path());
  assert.equal(buf.subarray(0, 2).toString(), 'PK');
  assert.ok(buf.includes(Buffer.from('xl/workbook.xml')));

  assert.deepEqual(errors, []);
  console.log('round 201: all checks passed');
} finally { await browser.close(); server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
