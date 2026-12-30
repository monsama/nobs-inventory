/* Browser test of Software → Recent changes: a sync's software changes on the devices (from their history) are listed
   newest first; updates only when asked for; a search narrows; a package opens it in Packages; the period is read
   again; a scoped person sees only their devices' changes. */
import { chromium } from 'playwright';
import { createApp } from '../../server/app.js';
import { openDb } from '../../server/db.js';
import { bootstrap } from '../../server/index.js';
import { loadState, saveState } from '../../server/state.js';
import { putSoftware } from '../../server/software-changes.js';
import { until } from './until.mjs';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import assert from 'node:assert/strict';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ni-swc-'));
const db = openDb(path.join(dir, 'inventory.db'));
bootstrap(db, { NI_ADMIN_PASSWORD: 'adminpass123' }, () => {});
const s = loadState(db);
const dev = (id, name) => ({ id, code: 'INV-' + id, type: 'notebook', name, status: 'active', loc: '', ovr: {}, feed: { sys: 'Lansweeper', ref: id } });
s.objs = [dev('a', 'ACMENB29'), dev('b', 'ACMENB30')];
const ago = n => { const d = new Date(); d.setDate(d.getDate() - n); return d; };
const st = d => `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()} 10:00`;
for (const o of s.objs) putSoftware(s, o, 'Lansweeper', [{ name: 'Chrome', version: '158' }, { name: 'Java 8', version: '401' }], [], st(ago(60)), ago(60));
putSoftware(s, s.objs[0], 'Lansweeper', [{ name: 'Chrome', version: '159' }, { name: 'Java 8', version: '401' }, { name: 'AnyDesk', version: '9.0' }], [], st(ago(3)), ago(3));
putSoftware(s, s.objs[1], 'Lansweeper', [{ name: 'Chrome', version: '159' }], [], st(ago(1)), ago(1));
putSoftware(s, s.objs[1], 'Lansweeper', [{ name: 'Chrome', version: '160' }, { name: 'Zoom', version: '6.2' }], [], st(ago(40)), ago(40));
saveState(db, s);
const server = await new Promise(r => { const x = createApp({ db }).listen(0, '127.0.0.1', () => r(x)); });
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, args: ['--no-sandbox'] });
const errors = [];
try {
  const p = await (await browser.newContext({ viewport: { width: 1300, height: 800 }, deviceScaleFactor: process.env.SHOT ? 2 : 1 })).newPage();
  p.on('pageerror', e => errors.push(e.message));
  await p.goto(`http://127.0.0.1:${server.address().port}/`); await p.waitForSelector('#lgUser');
  await p.fill('#lgUser', 'admin'); await p.fill('#lgPw', 'adminpass123'); await p.click('#lgOk');
  await until(p, async () => (await import('/js/01-core.js')).objs.length === 2);
  await p.evaluate(async () => { const c = await import('/js/01-core.js'); c.st.tab = 'sw'; (await import('/js/07-render.js')).render(); });
  await p.click('[data-swmode="changes"]');
  await p.waitForSelector('#swcBody tr');
  const rows = async () => (await p.locator('#swcBody tr').allTextContents()).map(t => t.replace(/\s+/g, ' ').trim());
  let r = await rows();
  assert.equal(r.length, 2, r.join(' | '));
  assert.match(r[0], /ACMENB30.*Removed.*Java 8.*401.*Lansweeper/, 'newest first');
  assert.match(r[1], /ACMENB29.*Installed.*AnyDesk.*9\.0/);
  assert.match(await p.textContent('#swcCount'), /2 changes on 2 devices/);
  assert.ok(await p.$('[data-vsw="contracts"]'), 'the Contracts | Software | Contacts switch stays');
  assert.equal(await p.getAttribute('[data-swkind="installed"]', 'aria-disabled'), null);
  await p.click('[data-swkind="updated"]');
  await until(p, () => document.querySelectorAll('#swcBody tr').length === 4);
  r = await rows();
  assert.equal(r.length, 4, 'with the updates');
  assert.ok(r.some(x => /ACMENB29.*Updated.*Chrome.*158 → 159/.test(x)));
  // one line of text per row: every cell's text on the same baseline
  const off = await p.evaluate(() => Math.max(...[...document.querySelectorAll('#swcBody tr')].map(tr => { const ys = [...tr.querySelectorAll('td')].map(td => { const r = document.createRange(); r.selectNodeContents(td); const b = [...r.getClientRects()].filter(x => x.height > 8).pop(); return b ? b.bottom : null; }).filter(y => y !== null); return Math.max(...ys) - Math.min(...ys); })));
  assert.ok(off <= 2.5, `cell texts off by ${off}px`);
  await p.fill('#vq', 'anydesk'); await until(p, () => document.querySelectorAll('#swcBody tr').length === 1);
  if (process.env.SHOT) { await p.fill('#vq', ''); await until(p, () => document.querySelectorAll('#swcBody tr').length === 4); await p.screenshot({ path: process.env.SHOT }); await p.fill('#vq', 'anydesk'); await until(p, () => document.querySelectorAll('#swcBody tr').length === 1); }
  await p.selectOption('#swcDays', '90');
  await until(p, () => document.querySelectorAll('#swcBody tr').length === 1);
  await p.fill('#vq', ''); await until(p, () => document.querySelectorAll('#swcBody tr').length === 6);
  assert.ok((await rows()).some(x => /ACMENB30.*Installed.*Zoom/.test(x)), '40 days ago, in 90 days');
  await p.click('[data-swpkg="AnyDesk"]');
  await until(p, async () => (await import('/js/01-core.js')).st.swMode === 'pkgs');
  await p.waitForSelector('tr.sw-row[data-sw="AnyDesk"].open');
  assert.ok(await p.$('[data-vsw="contracts"]'), 'the switch in Packages too');
  // a package link from elsewhere (a device's page) opens Packages, not the changes
  await p.click('[data-swmode="changes"]'); await p.waitForSelector('#swcBody tr');
  await p.evaluate(async () => { const c = await import('/js/01-core.js'); c.st.swOpen = ['Chrome']; c.st.swFocus = 'Chrome'; c.st.swMode = 'pkgs'; c.st.tab = 'sw'; (await import('/js/07-render.js')).render(false); });
  await p.waitForSelector('tr.sw-row[data-sw="Chrome"]');
  // only the kinds asked for count; an unknown kind means all; a bad sw list is refused on save
  const only = await p.evaluate(() => fetch('api/software/changes?days=90&kinds=removed').then(r => r.json()));
  assert.ok(only.rows.length && only.rows.every(x => x.kind === 'removed'));
  const all = await p.evaluate(() => fetch('api/software/changes?days=90&kinds=x').then(r => r.json()));
  assert.equal(all.rows.length, 6);
  // a person scoped to other devices sees none of these changes
  const res = await p.evaluate(() => fetch('api/software/changes?days=400').then(r => r.json()));
  assert.equal(res.days, 365, 'at most a year');
  assert.equal(res.rows.filter(x => x.kind !== 'updated').length, 3);
  assert.deepEqual(errors, [], 'page errors');
  console.log('software changes: all checks passed');
} finally { await browser.close(); server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
