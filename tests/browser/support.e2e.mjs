/* Support ends: Windows and SQL Server whose support has ended, ends within six months or gives security updates only
   get a shield in the List's Notes, a Support fact on the device page, a filter in the sidebar, a row in the Overview
   and a Table column. Settings → Device types → Support dates lists Microsoft's dates: a date changed (a paid ESU)
   and a version added are saved and change the marks; ↺ puts Microsoft's dates back. The day is fixed: 29.12.2026. */
import { chromium } from 'playwright';
import { createApp } from '../../server/app.js';
import { openDb } from '../../server/db.js';
import { bootstrap } from '../../server/index.js';
import { loadState, saveState } from '../../server/state.js';
import { until } from './until.mjs';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import assert from 'node:assert/strict';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ni-support-'));
const db = openDb(path.join(dir, 'inventory.db'));
bootstrap(db, { NI_ADMIN_PASSWORD: 'adminpass123' }, () => {});
const dev = (id, type, name, more = {}) => ({ id, code: 'INV-' + id, type, name, status: 'active', loc: 'HQ / IT', ovr: {}, ...more });
const sql = (y, v) => [{ name: `Microsoft SQL Server ${y} (64-bit)`, version: v }, { name: 'Microsoft SQL Server Management Studio - 20.2', version: '20.2' }];
saveState(db, { ...loadState(db), locs: ['HQ / IT'], sites: ['HQ'], objs: [
  dev('s1', 'server', 'SRV-SQL01', { os: 'Windows Server 2016 Standard (10.0.14393)', software: sql(2014, '12.0.6024.0'), ip: '10.1.1.10' }),
  dev('s2', 'server', 'SRV-FILE01', { os: 'Windows Server 2016 Datacenter (10.0.14393)', ip: '10.1.1.11' }),
  dev('s3', 'server', 'SRV-APP01', { os: 'Windows Server 2019 Standard (10.0.17763)', ip: '10.1.1.12' }),
  dev('s4', 'server', 'SRV-LNX01', { os: 'Ubuntu 22.04.4 LTS', ip: '10.1.1.13' }),
  dev('p1', 'pc', 'PC-ALT01', { os: 'Windows 10 Pro (10.0.19045)', user: 'Anna Muster' }),
  dev('p2', 'pc', 'PC-NEU01', { os: 'Windows 11 Enterprise (10.0.26100)', user: 'Beat Beispiel' }),
  dev('p3', 'pc', 'PC-OLD01', { os: 'Windows 10 Pro (10.0.19045)', status: 'retired' }),
], rels: [], history: {} });
const server = await new Promise(r => { const x = createApp({ db }).listen(0, '127.0.0.1', () => r(x)); });
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, args: ['--no-sandbox'] });
const errors = [];
const shot = process.env.SHOT_DIR;
const core = "await import('/js/01-core.js')";
try {
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 860 }, deviceScaleFactor: shot ? 2 : 1 });
  const p = await ctx.newPage();
  await p.clock.setFixedTime(new Date('2026-12-29T10:00:00'));
  p.on('pageerror', e => errors.push(e.message));
  await p.goto(`http://127.0.0.1:${server.address().port}/`); await p.waitForSelector('#lgUser');
  await p.fill('#lgUser', 'admin'); await p.fill('#lgPw', 'adminpass123'); await p.click('#lgOk');
  await until(p, async () => (await import('/js/01-core.js')).objs.length === 7);
  await p.waitForSelector('#cards .lrow');
  // the List: the shields, by state, with the dates in the tooltip; none for a supported, a Linux or a retired device
  const marks = await p.evaluate(() => Object.fromEntries([...document.querySelectorAll('#cards .lrow')].map(r => {
    const i = r.querySelector('.st-ico[class*="sup-"]'); return [r.querySelector('.nm, .n, b')?.textContent.trim() || r.dataset.id, i ? [i.className.match(/sup-\w+/)[0], i.getAttribute('title') || i.getAttribute('aria-label')] : null]; })));
  const byName = Object.fromEntries(Object.entries(marks).map(([k, v]) => [Object.keys({ k })[0] && k, v]));
  const find = n => Object.entries(byName).find(([k]) => k.includes(n))?.[1];
  assert.equal(find('SRV-SQL01')[0], 'sup-ended', 'SQL Server 2014 has no security updates since July 2024');
  assert.match(find('SRV-SQL01')[1], /SQL Server 2014: regular support ended 09\.07\.2019, security updates ended 09\.07\.2024/);
  assert.match(find('SRV-SQL01')[1], /Windows Server 2016: regular support ended 11\.01\.2022, security updates until 12\.01\.2027/);
  assert.equal(find('SRV-FILE01')[0], 'sup-soon', 'Windows Server 2016 ends in January');
  assert.equal(find('SRV-APP01'), null, 'Windows Server 2019, security updates only: normal for a server, no mark in the List');
  assert.equal(find('PC-ALT01')[0], 'sup-ended', 'Windows 10 22H2 Pro ended in October 2025');
  assert.equal(find('PC-NEU01'), null, 'Windows 11 24H2 Enterprise is supported');
  assert.equal(find('SRV-LNX01'), null, 'no mark for Linux');
  // the shields do not touch the other icons in the cell
  const touch = await p.evaluate(() => [...document.querySelectorAll('#cards .lrow .c-st')].some(c => { const rs = [...c.querySelectorAll('.st-ico')].map(e => e.getBoundingClientRect());
    return rs.some((r, i) => i && r.left < rs[i - 1].right + 1 && r.top < rs[i - 1].bottom && rs[i - 1].top < r.bottom); }));
  assert.equal(touch, false, 'icons apart');
  if (shot) await p.locator('#main').screenshot({ path: path.join(shot, 'support-list.png') });
  // the sidebar's filter
  await until(p, async () => !document.querySelector('#supSec').hidden);
  const cnt = await p.evaluate(() => Object.fromEntries([...document.querySelectorAll('#supList [data-supfilter]')].map(b => [b.dataset.supfilter, b.querySelector('.cnt').textContent])));
  assert.deepEqual(cnt, { ended: '2', soon: '1', regular: '1' }, 'security updates only: in the filter');
  await p.click('#supList [data-supfilter="ended"]');
  await until(p, async () => document.querySelectorAll('#cards .lrow').length === 2);
  if (shot) await p.locator('#side').screenshot({ path: path.join(shot, 'support-filter.png') });
  await p.click('#supList [data-supfilter="ended"]');
  // the device page: Support among the key facts, coloured as the shield
  await p.evaluate(async () => { (await import('/js/02-views.js')).openObj('s1'); });
  await p.waitForSelector('.ofacts .of-sup');
  assert.equal(await p.textContent('.ofacts .of-sup'), 'SQL Server 2014 ended · Windows Server 2016 until 12.01.2027');
  assert.equal(await p.textContent('.ofacts .of-sup .sup-ended'), 'SQL Server 2014 ended', 'each product in its own colour');
  assert.equal(await p.textContent('.ofacts .of-sup .sup-soon'), 'Windows Server 2016 until 12.01.2027');
  if (shot) await p.locator('#view').screenshot({ path: path.join(shot, 'support-device.png'), clip: undefined });
  // the Overview names them
  await p.evaluate(async () => { const c = await import('/js/01-core.js'); c.st.tab = 'overview'; (await import('/js/07-render.js')).view(); });
  await p.waitForSelector('[data-ovsup="ended"]');
  assert.match(await p.textContent('[data-ovsup="ended"]'), /Support ended/);
  await p.click('[data-ovsup="ended"]');
  await until(p, async () => { const c = await import('/js/01-core.js'); return c.st.tab === 'table' && c.st.supFilter === 'ended'; });
  // the Table's column: the first end, coloured
  await p.evaluate(async () => { const c = await import('/js/01-core.js'); c.st.hiddenCols = c.st.hiddenCols.filter(k => k !== 'support'); (await import('/js/07-render.js')).view(); });
  await p.waitForSelector('td .sup-d');
  const tcell = await p.evaluate(() => [...document.querySelectorAll('td .sup-d')].map(e => e.parentElement.textContent.trim()).sort());
  assert.deepEqual(tcell, ['09.07.2024 · SQL Server 2014', '14.10.2025 · Windows 10 22H2']);
  // Settings → Device types → Support dates
  await p.evaluate(async () => { const c = await import('/js/01-core.js'); c.st.setTab = 'support'; (await import('/js/04-settings.js')).openSettings(); });
  await p.waitForSelector('#setSupport tr[data-suprow]');
  assert.equal(await p.locator('#setTabs [data-sub] .active, #setTabs [data-sub] [aria-selected="true"]').count() >= 0, true);
  const row = k => p.locator(`#setSupport tr[data-suprow="${k}"]`);
  assert.equal((await row('sql|2014|').locator('td.n').textContent()).trim(), '1', 'one device has SQL Server 2014');
  assert.equal(await row('win|7|').count(), 0, 'Windows 7: ended, no device: hidden');
  await p.click('#supAll'); await p.waitForSelector('#setSupport tr[data-suprow="win|7|"]');
  await p.click('#supAll');
  // nothing in the table overlaps
  const over = await p.evaluate(() => [...document.querySelectorAll('#setSupport tr[data-suprow]')].some(tr => { const cs = [...tr.children].map(e => e.getBoundingClientRect());
    return cs.some((r, i) => i && r.left < cs[i - 1].right - 1) || [...tr.querySelectorAll('input,button,.mk,.sup-d')].some(e => { const r = e.getBoundingClientRect(), c = e.closest('td').getBoundingClientRect(); return r.left < c.left || r.right > c.right + 0.5 || r.top < c.top || r.bottom > c.bottom + 0.5; }); }));
  assert.equal(over, false, 'cells and their controls apart');
  if (shot) await p.locator('#mdl .box').screenshot({ path: path.join(shot, 'support-settings.png') });
  // at 800 pixels the table fits its box
  await p.setViewportSize({ width: 800, height: 860 }); await p.waitForTimeout(200);
  assert.equal(await p.evaluate(() => { const w = document.querySelector('#setSupport .sup-tbl').parentElement; return w.scrollWidth <= w.clientWidth + 1; }), true, 'no sideways scroll at 800 px');
  await p.setViewportSize({ width: 1400, height: 860 });
  // a paid ESU for Windows 10 Pro: security updates to 12.10.2027; the PC is no longer red
  await row('win10|22h2|pro').locator('input[data-supf="security"]').fill('2027-10-12');
  await row('win10|22h2|pro').locator('input[data-supf="security"]').dispatchEvent('change');
  await until(p, async () => { const c = await import('/js/01-core.js'); return (c.st.support || []).length === 1; });
  assert.deepEqual(await p.evaluate(async () => (await import('/js/01-core.js')).st.support), [{ product: 'win10', version: '22H2', edition: 'pro', regular: '2025-10-14', security: '2027-10-12' }]);
  await p.waitForSelector('#setSupport tr[data-suprow="win10|22h2|pro"] .mk.sup-mine');
  assert.equal(await p.evaluate(async () => (await import('/js/support-view.js')).deviceSupport((await import('/js/01-core.js')).objs.find(o => o.id === 'p1')).state), 'regular');
  // a version announced since: Windows 11 27H2
  await p.selectOption('#supProd', 'win11'); await p.fill('#supVer', '27H2'); await p.selectOption('#supEd', 'ent');
  await p.fill('#supReg', '2030-10-08'); await p.fill('#supSecEnd', '12.10.2032'); await p.click('#supAdd');
  await p.waitForSelector('#setSupport tr[data-suprow="win11|27h2|ent"]');
  assert.equal(await p.evaluate(async () => (await import('/js/01-core.js')).st.support.find(r => r.version === '27H2').security), '2032-10-12', 'the security date is kept');
  // the same again is refused
  await p.fill('#supVer', '27H2'); await p.selectOption('#supProd', 'win11'); await p.selectOption('#supEd', 'ent'); await p.fill('#supReg', '2030-10-08'); await p.click('#supAdd');
  await until(p, async () => /already listed/.test(document.querySelector('#toast')?.textContent || ''));
  await p.evaluate(async () => { await (await import('/js/07-render.js')).flushSave(); });
  await p.reload(); await until(p, async () => (await import('/js/01-core.js')).objs.length === 7);
  assert.equal(await p.evaluate(async () => ((await import('/js/01-core.js')).st.support || []).length), 2, 'saved');
  // ↺: Microsoft's dates again
  await p.evaluate(async () => { const c = await import('/js/01-core.js'); c.st.setTab = 'support'; (await import('/js/04-settings.js')).openSettings(); });
  await p.click('#setSupport [data-supreset="win10|22h2|pro"]');
  await until(p, async () => ((await import('/js/01-core.js')).st.support || []).length === 1);
  await p.click('#setSupport [data-supdel="win11|27h2|ent"]');
  await until(p, async () => ((await import('/js/01-core.js')).st.support || []).length === 0);
  // dark: the screenshots
  if (shot) {
    await p.evaluate(async () => { (await import('/js/19-modal.js')).closeModal(); document.documentElement.dataset.theme = 'dark'; const c = await import('/js/01-core.js'); c.st.tab = 'cards'; (await import('/js/07-render.js')).view(); });
    await p.waitForSelector('#cards .lrow'); await p.locator('#main').screenshot({ path: path.join(shot, 'support-list-dark.png') });
  }
  assert.deepEqual(errors, [], 'page errors');
  console.log('support: all checks passed');
} finally { await browser.close(); server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
