/* Browser test of what Lansweeper brings beyond the device: the gateway is checked against the subnet, DHCP or static is
   shown, a warranty that ends soon or has ended is marked and can be filtered, and subnets the adapters report are offered. */
import { chromium } from 'playwright';
import { createApp } from '../../server/app.js';
import { openDb } from '../../server/db.js';
import { bootstrap } from '../../server/index.js';
import { loadState, saveState } from '../../server/state.js';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import assert from 'node:assert/strict';
import { openSetTab } from './until.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ni-lsfields-'));
const db = openDb(path.join(dir, 'inventory.db'));
bootstrap(db, { NI_ADMIN_PASSWORD: 'adminpass123' }, () => {});
const day = n => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const s0 = loadState(db);
saveState(db, { ...s0,
  locs: ['Bern / Lager'],
  subnets: [{ name: 'Office', vid: null, cidr: '10.10.20.0/24', gateway: '10.10.20.1', dns: ['10.10.1.5'], ranges: [], types: ['pc'] }],
  lsNets: [{ cidr: '172.21.108.0/24', devices: 3, gateway: '172.21.108.1', dns: ['172.21.1.5'], name: 'Bern Lager',
    types: [{ type: 'pc', count: 2 }, { type: 'printer', count: 1 }],
    seen: [{ use: 'DHCP', from: '172.21.108.100', to: '172.21.108.180', count: 2 }, { use: 'Static', from: '172.21.108.10', to: '172.21.108.10', count: 1 }] }],
  objs: [
    { id: 'o1', code: 'INV-0001', type: 'pc', name: 'PC-SOON', status: 'active', loc: 'Bern / Lager', ip: '10.10.20.5', gateway: '10.10.20.254', dhcp: 'dhcp', warranty: day(30), purchased: '2023-04-01', ovr: {}, feed: null },
    { id: 'o2', code: 'INV-0002', type: 'pc', name: 'PC-ENDED', status: 'active', loc: 'Bern / Lager', ip: '10.10.20.6', gateway: '10.10.20.1', dhcp: 'static', warranty: day(-10), ovr: {}, feed: null },
    { id: 'o3', code: 'INV-0003', type: 'pc', name: 'PC-FINE', status: 'active', loc: 'Bern / Lager', warranty: day(400), user: 'JDoe', ovr: {}, feed: { sys: 'Lansweeper', ref: '3' } },
  ], rels: [], history: {},
  users: [...s0.users, { id: 'ls-jdoe', login: 'jdoe', name: 'John Doe', dept: '', role: 'viewer', groups: [], source: 'lansweeper', active: true }] });

const server = await new Promise(r => { const x = createApp({ db }).listen(0, '127.0.0.1', () => r(x)); });
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: 1400, height: 1000 } });
await ctx.addInitScript(() => { try { localStorage.setItem('ni-started', '1'); localStorage.setItem('ni-tbl-filters', '1'); localStorage.setItem('ni-name-desc', '0'); localStorage.setItem('ni-more-filters', '1'); localStorage.setItem('ni-all-fields', '1'); } catch { /* none in previews */ } });
const page = await ctx.newPage();
const errors = []; page.on('pageerror', e => errors.push(e.message));
const shots = process.env.NI_SHOTS;
try {
  await page.goto(base + '/'); await page.waitForSelector('#lgUser');
  await page.fill('#lgUser', 'admin'); await page.fill('#lgPw', 'adminpass123'); await page.click('#lgOk');
  await page.waitForSelector('.card');

  // the sidebar counts and filters by warranty
  assert.match(await page.textContent('[data-warranty=soon]'), /1$/);
  assert.match(await page.textContent('[data-warranty=ended]'), /1$/);
  await page.click('[data-warranty=soon]');
  assert.deepEqual(await page.locator('.card .nm').allTextContents(), ['PC-SOON'], 'the filter shows the device whose warranty ends soon');
  assert.doesNotMatch(await page.textContent('.card'), /Warranty/, 'cards no longer show the warranty');
  if (shots) await page.locator('#side').screenshot({ path: path.join(shots, 'side-warranty.png') });
  await page.click('[data-warranty=soon]');

  // the device page: DHCP, a gateway that is not the subnet's, the warranty note
  await page.click('.card[data-open=o1]'); await page.waitForSelector('.obj .form');
  assert.equal(await page.inputValue('[data-k=dhcp]'), 'dhcp');
  assert.match(await page.textContent('.obj .form'), /Not the gateway of Office, which is 10\.10\.20\.1/);
  assert.match(await page.textContent('.obj .form'), /The warranty ends within 90 days/);
  assert.equal(await page.inputValue('[data-k=warranty]'), day(30).split('-').reverse().join('.'), 'shown as dd.mm.yyyy');
  assert.equal(await page.getAttribute('[data-k=warranty]', 'data-date'), day(30));
  if (shots) await page.locator('.obj .col .panelbox').first().screenshot({ path: path.join(shots, 'device-network.png') });

  // a date typed on the page is saved as a date
  await page.fill('[data-k=warranty]', '2030-01-31'); await page.locator('[data-k=warranty]').press('Tab');
  await page.waitForFunction(async () => (await import('/js/01-core.js')).byId('o1').warranty === '2030-01-31');

  // Settings: a subnet the adapters report is offered, and Use fills in the form
  await page.click('#setBtn'); await openSetTab(page, 'subnets'); await page.waitForSelector('.sn-suggest');
  assert.match(await page.textContent('.sn-suggest'), /172\.21\.108\.0\/24.*3 devices.*Bern Lager/s);
  await page.click('[data-snuse="0"]');
  // Use opens the editor filled in: name, gateway, the device types seen there, and a range per kind of address seen
  await page.waitForSelector('.sn-edit[data-sub="new"]');
  assert.equal(await page.inputValue('.sn-edit [data-sc]'), '172.21.108.0/24');
  assert.equal(await page.inputValue('.sn-edit [data-sn]'), 'Bern Lager');
  assert.equal(await page.inputValue('.sn-edit [data-sg]'), '172.21.108.1');
  assert.deepEqual(await page.locator('.sn-edit [data-sty]:checked').evaluateAll(cs => cs.map(c => c.value)), ['pc', 'printer']);
  assert.deepEqual(await page.locator('.sn-range').evaluateAll(rs => rs.map(r => [r.querySelector('[data-rf]').value, r.querySelector('[data-rt]').value, r.querySelector('[data-ru]').value])),
    [['172.21.108.100', '172.21.108.180', 'DHCP'], ['172.21.108.10', '172.21.108.10', 'Static']]);
  assert.match(await page.textContent('.sn-hint'), /3 devices of 2 types.*DHCP: 2, Static: 1.*check them against your DHCP server/s);
  if (shots) await page.locator('#setSubnets').screenshot({ path: path.join(shots, 'subnet-suggest.png') });
  await page.click('.sn-edit [data-ssave]'); await page.waitForSelector('[data-sedit="0"]');
  assert.equal(await page.locator('.sn-suggest').count(), 0, 'a subnet once added is no longer offered');
  if (shots) await page.locator('#setSubnets').screenshot({ path: path.join(shots, 'subnet-list.png') });

  // A device Lansweeper has not scanned for over three months is flagged to be checked by hand: on its card, its page,
  // in the sidebar and on the overview. One scanned recently is not.
  await page.keyboard.press('Escape');
  await page.evaluate(async () => {
    const core = await import('/js/01-core.js');
    const day = n => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
    core.byId('o1').feed = { sys: 'Lansweeper', ref: '1', scanned: day(400) }; core.byId('o2').feed = { sys: 'Lansweeper', ref: '2', scanned: day(5) };
    core.st.tab = 'cards'; (await import('/js/07-render.js')).render();
  });
  await page.waitForSelector('.card[data-open=o1]');
  // the row says when, in amber, like every row; the hint to check it by hand is on the date
  assert.match(await page.textContent('.card[data-open=o1] .seen'), /^\d\d\.\d\d\.\d{4}$/);
  assert.match(await page.getAttribute('.card[data-open=o1] .seen', 'class'), /warn/);
  assert.match(await page.getAttribute('.card[data-open=o1] .seen', 'title'), /Check by hand/);
  assert.doesNotMatch(await page.getAttribute('.card[data-open=o2] .seen', 'title'), /Check by hand/);
  assert.match(await page.textContent('#chkList'), /Check by hand\s*1/);
  await page.click('#chkList [data-scanold]');
  await page.waitForFunction(() => document.querySelectorAll('.card').length === 1);
  await page.click('#chkList [data-scanold]');
  await page.evaluate(async () => { const core = await import('/js/01-core.js'); core.st.tab = 'overview'; (await import('/js/07-render.js')).render(); });
  await page.waitForSelector('[data-ovmissing]');
  assert.match(await page.textContent('[data-ovmissing]'), /1\s*Where are they\?\s*1 not seen for 90 days/);
  await page.evaluate(async () => (await import('/js/02-views.js')).openObj('o1'));
  await page.click('[data-otabgo="sources"]');   // that part of the device page is a tab of its own
  await page.waitForSelector('.lsbox');
  assert.match(await page.textContent('.lsbox'), /Status\s*Check by hand.*Last scanned.*has not scanned it for over 3 months/s);
  // one Lansweeper tries to scan but never has (known only from AD) is flagged too, past a week's grace; the page says
  // which day is whose: Lansweeper's last attempt and first find, this app's receipt and when it was linked
  await page.evaluate(async () => {
    const c = await import('/js/01-core.js'), day = n => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
    c.byId('o1').feed = { sys: 'Lansweeper', ref: '1', seen: '25.10.2026 19:59', linked: '20.06.2026 08:00', tried: day(1), firstSeen: day(140) };
    (await import('/js/02-views.js')).openObj('o1');
  });
  await page.waitForSelector('.lsbox');
  const box = await page.textContent('.lsbox');
  assert.match(box, /Status\s*Never scanned\s*Last scanned\s*never.*tries to scan it but never has/s);
  assert.match(box, /Last scan attempt.*In Lansweeper since.*Received\s*25\.10\.2026 19:59.*Linked\s*20\.06\.2026 08:00/s);
  assert.equal(await page.evaluate(async () => { const c = await import('/js/01-core.js'); const o = c.byId('o1'); o.feed.firstSeen = new Date(Date.now() - 2 * 864e5).toISOString().slice(0, 10); return c.scanOld(o); }), false, 'one found only two days ago gets its grace');

  // disks as one bar per drive: how full it is and the space left; red from 90 % used
  await page.evaluate(async () => { const c = await import('/js/01-core.js'); c.byId('o1').disk = "C: 20/237 GB; D: 1'812/1'863 GB"; (await import('/js/02-views.js')).openObj('o1'); });
  await page.click('[data-otabgo="details"]');
  await page.waitForSelector('.disks .disk');
  assert.equal(await page.locator('.disks .disk').count(), 2);
  assert.match(await page.textContent('.disks'), /C:\s*20 GB free of 237 GB.*D:\s*1.812 GB free of 1.863 GB/s);
  assert.match(await page.getAttribute('.disks .disk >> nth=0', 'class'), /bad/, 'C: is 92 % used');
  assert.doesNotMatch(await page.getAttribute('.disks .disk >> nth=1', 'class'), /bad|warn/, 'D: has room');
  if (shots) await page.locator('.disks').screenshot({ path: path.join(shots, 'disks.png') });
  // with the sync paused the free space is out of date: only the size of each drive is shown
  await page.evaluate(async () => { const c = await import('/js/01-core.js'); c.st.feedOn = false; (await import('/js/02-views.js')).openObj('o1'); });
  await page.waitForSelector('.disks.sizes');
  assert.match(await page.textContent('.disks.sizes'), /C:\s*237 GB\s*D:\s*1.863 GB/);
  assert.equal(await page.locator('.disk-bar').count(), 0, 'no bars without a running sync');
  await page.evaluate(async () => { (await import('/js/01-core.js')).st.feedOn = true; });

  // antivirus: one chip per product; one is added from the list, one removed
  await page.evaluate(async () => { const c = await import('/js/01-core.js'); c.byId('o1').av = 'Windows Defender, scanning on, up to date; Cortex XDR, scanning on, up to date'; (await import('/js/02-views.js')).openObj('o1'); });
  await page.waitForSelector('.avpick .avitem');
  assert.equal(await page.locator('.avpick .avitem').count(), 2, 'both products from Lansweeper');
  const avAdd = '[data-combo="av"]';
  await page.fill(avAdd, 'Senti');
  await page.click('.avpick .combo-list li >> text=SentinelOne');
  await page.waitForFunction(async () => /SentinelOne$/.test((await import('/js/01-core.js')).byId('o1').av));
  assert.equal(await page.locator('.avpick .avitem').count(), 3);
  await page.click('.avpick [data-avx="1"]');
  await page.waitForFunction(async () => (await import('/js/01-core.js')).byId('o1').av === 'Windows Defender, scanning on, up to date; SentinelOne');
  await page.fill(avAdd, 'Windows Defender'); await page.press(avAdd, 'Escape'); await page.press(avAdd, 'Enter');
  assert.match(await page.textContent('#toast'), /Windows Defender is already listed/);
  if (shots) await page.locator('.avpick').screenshot({ path: path.join(shots, 'antivirus.png') });
  // with the sync paused, only the product names show: the scan state is out of date
  await page.evaluate(async () => { const c = await import('/js/01-core.js'); c.st.feedOn = false; (await import('/js/02-views.js')).openObj('o1'); });
  await page.waitForSelector('.avpick .avitem');
  assert.deepEqual(await page.$$eval('.avpick .avitem', is => is.map(i => i.querySelector('b').textContent.trim())), ['Windows Defender', 'SentinelOne']);
  // from Intune, the state shows while Graph has the device, the sync of Lansweeper paused or not; a reboot pending too
  await page.evaluate(async () => { const c = await import('/js/01-core.js'), o = c.byId('o1'); o._av = o.av; o.av = 'Windows Defender, scanning on, up to date, reboot pending'; o.src = { ...(o.src || {}), av: 'graph' }; o._g = o.graph; o.graph = { id: 'g1', seen: '2026-12-01' }; (await import('/js/02-views.js')).openObj('o1'); });
  await page.waitForSelector('.avpick .av-state');
  assert.deepEqual(await page.$$eval('.avpick .av-state .chip', cs => cs.map(c => c.textContent.trim())), ['Scanning on', 'Up to date', 'Reboot pending']);
  await page.evaluate(async () => { const c = await import('/js/01-core.js'), o = c.byId('o1'); o.av = o._av; delete o._av; delete o.src.av; o.graph = o._g; delete o._g; if (!o.graph) delete o.graph; c.st.feedOn = true; });

  // the other network adapters show under the MAC address, are found by the search, and count as an address in use
  await page.evaluate(async () => { const c = await import('/js/01-core.js'); c.byId('o2').nics = [{ name: 'Intel Wi-Fi 6 AX201', ip: '10.50.0.7', mac: 'aa:bb:cc:00:00:02', mask: '255.255.0.0', dhcp: 'dhcp' }]; c.byId('o2').nicName = 'Intel Ethernet I219-LM'; (await import('/js/02-views.js')).openObj('o2'); });
  await page.waitForSelector('.nic-card');
  // "Main adapter" with its name over the address fields, "Other adapters" with a card each, labelled by its kind
  assert.deepEqual(await page.$$eval('.nic-sec', e => e.map(x => x.textContent.trim().replace(/\s+/g, ' '))), ['Main adapterIntel Ethernet I219-LM', 'Other adapters']);
  assert.match(await page.textContent('.nic-card'), /Intel Wi-Fi 6 AX201\s*10\.50\.0\.7 \/ 255\.255\.0\.0\s*DHCP · aa:bb:cc:00:00:02/);
  const nicBox = await page.evaluate(() => {
    const card = document.querySelector('.nic-card'), lab = card.parentElement.previousElementSibling, ip = document.querySelector('#f_o2_ip').getBoundingClientRect(), c = card.getBoundingClientRect(), l = lab.getBoundingClientRect();
    const end = card.parentElement.nextElementSibling, next = null;
    return { label: lab.textContent.trim(), left: Math.round(c.left - ip.left), right: Math.round(document.querySelector('#f_o2_ip').closest('.ctlrow').firstElementChild.getBoundingClientRect().right - c.right), labelMid: Math.round((l.top + l.bottom) / 2 - (c.top + c.bottom) / 2), endBefore: end.getBoundingClientRect().top >= c.bottom, nextAfter: end.classList.contains('form-sec') || end.classList.contains('form-sep') || !!next };
  });
  assert.deepEqual(nicBox, { label: 'Wi-Fi', left: 0, right: 0, labelMid: 0, endBefore: true, nextAfter: true }, 'the card lines up with the fields, its label in the middle, the next group after the block');
  if (shots) await page.locator('.obj .panelbox').first().screenshot({ path: path.join(shots, 'other-adapters.png') });
  assert.deepEqual(await page.evaluate(async () => { const c = await import('/js/01-core.js'); c.st.q = '10.50.0.7'; const r = c.filtered().map(o => o.id); c.st.q = ''; return r; }), ['o2'], 'found by its other address');
  await page.evaluate(async () => (await import('/js/02-views.js')).openObj('o1'));
  await page.waitForSelector('#f_o1_ip');
  await page.fill('#f_o1_ip', '10.50.0.7'); await page.press('#f_o1_ip', 'Tab');
  // both are DHCP addresses, so it is a note under the address (it has moved), not a warning on saving
  await page.waitForFunction(() => /DHCP address, also recorded on another device: PC-ENDED/.test(document.querySelector('#f_o1_ip_note').textContent));
  await page.evaluate(async () => { const c = await import('/js/01-core.js'); c.byId('o1').ip = '10.10.20.5'; delete c.byId('o2').nics; delete c.byId('o2').nicName; });

  // AD groups from the directory: chips on the device; one opens the table filtered to that group, cleared from the sidebar
  await page.evaluate(async () => { const c = await import('/js/01-core.js'); c.byId('o1').adGroups = ['GPO-Kiosk', 'SW-Office365']; c.byId('o2').adGroups = ['SW-Office365']; (await import('/js/02-views.js')).openObj('o1'); });
  // they are on the Active Directory tab of the Sources panel
  await page.waitForSelector('#view .obj');
  await page.click('[data-otabgo="sources"]');
  if (await page.locator('[data-srctab=ad]').count()) await page.click('[data-srctab=ad]');
  await page.waitForSelector('[data-adg]');
  assert.deepEqual(await page.$$eval('[data-adg]', b => b.map(x => x.textContent)), ['GPO-Kiosk', 'SW-Office365']);
  await page.click('[data-adg="GPO-Kiosk"]');
  await page.waitForSelector('#adgList [data-adgroup]');
  assert.deepEqual(await page.evaluate(async () => (await import('/js/01-core.js')).filtered().map(o => o.id)), ['o1']);
  await page.click('#adgList [data-adgroup]');
  assert.equal(await page.isHidden('#adgList'), true);
  await page.evaluate(async () => { const c = await import('/js/01-core.js'); delete c.byId('o1').adGroups; delete c.byId('o2').adGroups; });

  // with no sync at all, what only a sync fills in is hidden: the last power event, the scan flag, the Lansweeper
  // column, and the Graph chip while Graph is not set up. The values are kept.
  const offView = async lsOn => page.evaluate(async on => { const c = await import('/js/01-core.js'); c.st.useLansweeper = on; c.byId('o1').boot = 'Shutdown 01.10.2026'; c.byId('o1').graph = { join: 'Entra joined', compliance: 'compliant' }; (await import('/js/02-views.js')).openObj('o1'); }, lsOn);
  await offView(true);
  await page.click('[data-otabgo="details"]');
  await page.waitForSelector('#f_o1_os');
  assert.equal(await page.locator('label[for=f_o1_boot]').count(), 1, 'shown with Lansweeper on');
  await offView(false);
  await page.waitForSelector('#f_o1_os');
  assert.equal(await page.locator('label[for=f_o1_boot]').count(), 0, 'hidden with Lansweeper off');
  assert.equal(await page.evaluate(async () => (await import('/js/01-core.js')).byId('o1').boot), 'Shutdown 01.10.2026', 'the value is kept');
  assert.equal(await page.evaluate(async () => { const c = await import('/js/01-core.js'); const o = c.byId('o1'); o.feed = { sys: 'Lansweeper', scanned: '2020-01-01' }; return c.scanOld(o); }), false, 'no scan flag');
  assert.equal(await page.evaluate(async () => (await import('/js/02-views.js')).tableCols().some(c => c.k === 'ls')), false, 'no Lansweeper column');
  assert.deepEqual(await page.evaluate(async () => { const c = await import('/js/01-core.js'); const a = c.graphChip(c.byId('o1')); c.SYNC.graph = true; const b = c.graphChip(c.byId('o1')); c.SYNC.graph = false; return [a, !!b]; }), ['', true], 'Graph chip only with Graph set up');
  // Lansweeper on but its sync paused: a linked device does not bring the power event back as an extra row
  await page.evaluate(async () => { const c = await import('/js/01-core.js'); c.st.useLansweeper = true; c.st.feedOn = false; c.byId('o1').feed = { sys: 'Lansweeper', ref: '1' }; (await import('/js/02-views.js')).openObj('o1'); });
  await page.waitForSelector('#f_o1_os');
  assert.equal(await page.locator('[data-k=boot]').count(), 0, 'no power event while the sync is paused');
  // a user picked by hand on a linked device is kept from the feed
  await page.evaluate(async () => { const c = await import('/js/01-core.js'); c.st.feedOn = true; c.byId('o1').pick = { user: 'ls' }; (await import('/js/02-views.js')).openObj('o1'); });
  await page.waitForSelector('#f_o1_user');
  const other = await page.$eval('#f_o1_user', s => [...s.options].map(o => o.value).find(v => v && v !== '__hotdesk' && v !== s.value));
  await page.selectOption('#f_o1_user', other);
  await page.waitForFunction(async () => (await import('/js/01-core.js')).byId('o1').pick?.user === 'hand');
  await page.evaluate(async () => { const c = await import('/js/01-core.js'); c.st.useLansweeper = true; c.byId('o1').feed = null; });

  assert.deepEqual(errors, [], 'no page errors');
  // a device whose user Lansweeper names by login belongs to that person and shows the full name; no second person is made
  const people = await page.evaluate(async () => {
    const m = await import('/js/04-settings.js'), c = await import('/js/01-core.js');
    return { names: m.USERS.map(u => u.name), uid: c.byId('o3').uid, user: c.byId('o3').user };
  });
  assert.deepEqual([people.uid, people.user], ['ls-jdoe', 'John Doe']);
  assert.ok(!people.names.some(n => n.toLowerCase() === 'jdoe'), 'no person is made from the login');

  console.log('lansweeper fields: all checks passed');
} finally { await browser.close(); server.close(); }
