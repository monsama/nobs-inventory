/* Browser test of alignment across the views, Settings and the dialogs, on a wide screen (light and dark), with touch
   and on a phone: tables of the same kind in one view have their columns at the same places (the Software tab's open
   packages), the one-line contents of a table row sit on one line, the items of a toolbar or list row are centred on
   one line, and what a button, chip, tab or icon holds is centred in it (vertically; an icon alone, across too), keeps off
   its edges, and framed neighbours keep a gap; a list's cells start where their heading does, a form's labels at one place;
   nothing runs into its neighbour or is cut off without an ellipsis. */
import { chromium } from 'playwright';
import { createApp } from '../../server/app.js';
import { openDb } from '../../server/db.js';
import { bootstrap } from '../../server/index.js';
import { loadState, saveState } from '../../server/state.js';
import { seedBasics } from '../helpers.js';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import assert from 'node:assert/strict';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ni-align-'));
const db = openDb(path.join(dir, 'inventory.db'));
bootstrap(db, { NI_ADMIN_PASSWORD: 'adminpass123' }, () => {});
seedBasics(db);
const s = loadState(db), room = s.objs[0].loc;
s.plans = [{ id: 'pl1', name: 'EG', site: room.split(' / ')[0], areas: [{ id: 'ar1', name: 'Office', room, x: 10, y: 10, w: 30, h: 30, rects: [{ x: 10, y: 10, w: 30, h: 30 }] }] }];
Object.assign(s.objs.find(o => o.id === 'o1'), { rack: 'R-SRV', u: 30, h: 1 });
Object.assign(s.objs.find(o => o.id === 'o2'), { user: 'Anna Beispiel-Langername', inAd: true, os: 'Windows 11 Enterprise 23H2 (10.0.22631)', software: [{ name: 'Mozilla Firefox (x64 de)', version: '128.0.3' }, { name: '7-Zip 24.08 (x64)', version: '24.08' }], ip: '10.10.1.25', warranty: '2026-12-01' });
Object.assign(s.objs.find(o => o.id === 'o3'), { adGone: '2026-11-10', software: [{ name: '7-Zip 24.08 (x64)', version: '24.08' }] });
s.rels = [{ id: 'l1', from: 'o2', to: 'o1', kind: 'connected', port: 3, vlan: null }];
s.contracts = [{ id: 'c1', name: 'Support Firewall and Switches long name', kind: 'support', supplier: 'Netzwerk Partner AG', ref: 'SR-4711', cost: 1900, per: 'year', end: '2027-06-30', renew: 12, notice: 3, devices: ['o1'] }];
s.contacts = [{ id: 'k1', kind: 'external', name: 'Petra Netz', company: 'Netzwerk Partner AG', role: 'Account manager', email: 'petra@example.com', phone: '+41 31 000 00 00' }, { id: 'k2', kind: 'internal', name: 'Jörg Intern', role: 'Workplace' }];
s.licences = [{ id: 'li1', name: '7-Zip', seats: 1 }];
/* Intune's compliance as a shield in a row; a printer used through a print server, and queues not linked (Print queues). */
Object.assign(s.objs.find(o => o.id === 'o2'), { graph: { id: 'g2', intuneId: 'i2', join: 'Entra joined', managed: 'Intune', compliance: 'noncompliant', seen: '2026-12-01' },
  lsPrinters: [{ name: '\\\\PRINTSRV\\Colour A3', port: '', kind: 'share', host: 'printsrv', share: 'Colour A3' }, { name: 'Label printer', port: 'USB001', kind: 'usb', driver: 'Label 4' }, { name: 'Plotter', port: 'WSD-1', kind: 'net' }] });
s.objs.push({ id: 'prn1', code: 'INV-90', type: 'printer', name: 'PRN-2OG', ip: '10.10.1.90', status: 'active', loc: room, ovr: {}, feed: null },
  { id: 'srv1', code: 'INV-91', type: 'server', name: 'PRINTSRV', os: 'Windows Server 2022 Standard', status: 'active', loc: room, ovr: {}, feed: null,
    lsPrinters: [{ name: 'Colour A3', port: 'IP_10.10.1.90', kind: 'ip', ip: '10.10.1.90', location: 'Printer corner', comment: 'Colour, A3' }] });
s.adPrintQueues = [{ name: 'Drucker Fuhr', server: 'PRINTSRV', port: 'Fuhr_Port', location: 'Packmittel' }];
/* One-line rows of every kind: a management board (no user, no room), a virtual notebook named by Autopilot with a user,
   one edited by hand, a hypervisor host with ended support. */
s.objs.push({ id: 'ilo1', code: 'INV-92', type: 'other', name: 'ILOCZ22120K8K', model: 'Hewlett-Packard iLO 5 in ProLiant DL380 Gen10', ip: '172.21.103.251', status: 'active', loc: '', ovr: {}, feed: { sys: 'Lansweeper', ref: 'i1' } },
  { id: 'nbv1', code: 'INV-93', type: 'pc', kind: 'vm', name: 'ACMENB-ljEFsMk9', os: 'Windows 11 (10.0.26200.10251)', ip: '172.21.103.49', user: 'Anna Beispiel', status: 'active', loc: room, ovr: {}, feed: { sys: 'Lansweeper', ref: 'i2' } },
  { id: 'nbv2', code: 'INV-94', type: 'pc', name: 'ACMENB-x7', os: 'Windows 11 Business (10.0.26200)', ip: '172.21.103.50', status: 'active', loc: room, ovr: {}, feed: { sys: 'Lansweeper', ref: 'i3' }, handAt: '2099-01-01T00:00:00Z' },
  { id: 'hv9', code: 'INV-95', type: 'server', kind: 'host', name: 'HV-09', os: 'Windows Server 2016 Standard (10.0.14393)', software: [{ name: 'Microsoft SQL Server 2014 (64-bit)', version: '12.0.6024.0' }], ip: '10.0.0.5', status: 'active', loc: room, ovr: {}, feed: { sys: 'Lansweeper', ref: 'i4' } });
saveState(db, s);

const server = await new Promise(r => { const x = createApp({ db }).listen(0, '127.0.0.1', () => r(x)); });
const browser = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM || undefined, args: ['--no-sandbox'] });
const report = [];
const CHECK = () => {
  const out = [];
  const vis = el => { const r = el.getBoundingClientRect(), cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && cs.opacity !== '0'; };
  const sig = el => el.id ? '#' + el.id : el.tagName.toLowerCase() + (el.className && typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/).slice(0, 2).join('.') : '');
  const path = el => { const a = []; let e = el; for (let i = 0; e && i < 3; i++, e = e.parentElement) a.unshift(sig(e)); return a.join('>'); };
  const root = document.querySelector('#mdl[open]') || document.body;
  const center = el => { const rg = document.createRange(); rg.selectNodeContents(el); const rs = [...rg.getClientRects()].filter(r => r.width > 0 && r.height > 0); if (!rs.length) return null; const top = Math.min(...rs.map(r => r.top)), bot = Math.max(...rs.map(r => r.bottom)); return bot - top > 28 ? null : (top + bot) / 2; };
  // A. tables of the same kind in one view: same header, columns at the same places
  const groups = {};
  for (const t of root.querySelectorAll('table')) { if (!vis(t)) continue; const ths = [...t.querySelectorAll(':scope > thead > tr > th')].filter(vis); if (ths.length < 2) continue; const k = ths.map(x => x.textContent.trim()).join('|'); (groups[k] ||= []).push(ths.map(x => Math.round(x.getBoundingClientRect().left - t.getBoundingClientRect().left))); }
  for (const [k, list] of Object.entries(groups)) if (list.length > 1 && new Set(list.map(x => x.join(','))).size > 1) out.push('tables "' + k.slice(0, 40) + '" differ: ' + [...new Set(list.map(x => x.join(',')))].slice(0, 3).join(' / '));
  // B. table rows: one-line cell contents centred on one line
  for (const tr of root.querySelectorAll('tbody tr')) {
    if (tr.closest('table.stack, table.contracts') && innerWidth <= 760) continue;   // stacked into cards on a phone, on purpose
    if (!vis(tr)) continue;
    const cs = [...tr.children].filter(vis).map(td => [td, center(td)]).filter(([, c]) => c !== null);
    if (cs.length < 2) continue;
    const ys = cs.map(x => x[1]), d = Math.max(...ys) - Math.min(...ys);
    if (d > 3) { const lo = cs.find(x => x[1] === Math.max(...ys))[0]; out.push(`row off by ${Math.round(d)}px: ${path(tr)} (lowest ${sig(lo)} "${lo.textContent.trim().slice(0, 20)}")`); }
  }
  // C. flex rows: items centred on one line
  for (const box of root.querySelectorAll('#toolbar, .lrow, .item, .hdr, .ds-gonerow, .addrel, .selbar, .fb-person, .qe-row, .cn-head, .ov-row, .sw-dev, .rowacts, .jbar, .ofacts > *, .relrow, .mf, .ct-person, .gr-pick label, .side-pinrow, .tabsbar, #tabsbar, .topbar, header, .pl-bar, .rk-item, .status, #status, .lic-table td')) {
    if (!vis(box)) continue; const bs = getComputedStyle(box); if (!/flex/.test(bs.display) || bs.flexDirection.startsWith('column') || bs.flexWrap === 'wrap') continue;
    const br = box.getBoundingClientRect();
    const kids = [...box.children].filter(vis).filter(k => getComputedStyle(k).position !== 'absolute').map(k => [k, k.getBoundingClientRect()]).filter(([, r]) => r.height < br.height * 0.95 && r.height < 44);
    if (kids.length < 2) continue;
    const ys = kids.map(([, r]) => (r.top + r.bottom) / 2), d = Math.max(...ys) - Math.min(...ys);
    if (d > 3) { const lo = kids[ys.indexOf(Math.max(...ys))][0], hi = kids[ys.indexOf(Math.min(...ys))][0]; out.push(`flex off by ${Math.round(d)}px: ${path(box)} (${sig(hi)} vs ${sig(lo)} "${lo.textContent.trim().slice(0, 16)}")`); }
    // H2. framed neighbours (buttons, chips) keep a gap, unless they are one group on purpose (a switch, a segmented control)
    if (!box.matches('.vswitch, .seg, .segmented, .btngroup, .tabsbar, #tabsbar, .ofacts > *')) for (let i = 1; i < kids.length; i++) {
      const [pa, a] = kids[i - 1], [pb, b2] = kids[i], fr = e => { const c = getComputedStyle(e); return parseFloat(c.borderLeftWidth) > 0 || !/rgba\(0, 0, 0, 0\)|transparent/.test(c.backgroundColor); };
      const gap = b2.left - a.right;
      if (gap >= -1 && gap < 2 && fr(pa) && fr(pb) && Math.min(a.bottom, b2.bottom) - Math.max(a.top, b2.top) > 4) out.push(`touching ${gap.toFixed(1)}px apart: ${path(box)} (${sig(pa)} and ${sig(pb)})`);
    }
    // E. the items of a row do not run into each other
    for (let i = 1; i < kids.length; i++) { const [pa, a] = kids[i - 1], [pb, b2] = kids[i]; const ov = Math.min(a.right, b2.right) - Math.max(a.left, b2.left); if (ov > 1 && Math.min(a.bottom, b2.bottom) - Math.max(a.top, b2.top) > 1) out.push(`overlap ${Math.round(ov)}px: ${path(box)} (${sig(pa)} and ${sig(pb)})`); }
  }
  // G. a list's columns: each cell of a column starts where its heading does, in every row
  for (const lst of innerWidth > 760 ? root.querySelectorAll('#cards.lst') : []) {   /* on a phone the rows are stacked, not columns */
    const rows = [...lst.querySelectorAll(':scope > .lhead, :scope > .lrow')].filter(vis);
    if (rows.length < 2) continue;
    /* every cell, also one hidden until hovered (a tick): it holds its column */
    const cols = rows.map(r => [...r.children].filter(c => getComputedStyle(c).display !== 'none' && getComputedStyle(c).position !== 'absolute').map(c => Math.round(c.getBoundingClientRect().left)));
    const n = Math.min(...cols.map(c => c.length));
    for (let i = 0; i < n; i++) { const xs = cols.map(c => c[i]); const d = Math.max(...xs) - Math.min(...xs); if (d > 1) { out.push(`list column ${i + 1} starts at ${Math.min(...xs)} to ${Math.max(...xs)}px: ${path(lst)}`); break; } }
  }
  for (const f of root.querySelectorAll('.form')) {
    if (!vis(f) || !/grid/.test(getComputedStyle(f).display)) continue;
    const labels = [...f.querySelectorAll(':scope > label:not(.pchk)')].filter(vis).map(l => Math.round(l.getBoundingClientRect().left));
    if (labels.length > 1 && Math.max(...labels) - Math.min(...labels) > 1 && innerWidth > 760) out.push(`form labels start at ${Math.min(...labels)} to ${Math.max(...labels)}px: ${path(f)}`);
  }
  // G2. a list row of one line: its texts (name, user, room, IP in its smaller monospace font, detail, Last seen) stand on
  // one baseline, as the eye reads them, not only their boxes centred
  for (const row of innerWidth > 760 ? root.querySelectorAll('#cards.lst > .lrow:has(.c-name.nodesc)') : []) {
    if (!vis(row)) continue;
    const bl = [];
    for (const c of row.children) {
      const w = document.createTreeWalker(c, NodeFilter.SHOW_TEXT); let n;
      while ((n = w.nextNode()) && (!n.textContent.trim() || !n.parentElement.getClientRects().length || n.parentElement.closest('.st-txt, .code, .mk, .chip, .jb, button:not(.nm)')));
      if (!n) continue;
      const m = document.createElement('span'); m.style.cssText = 'display:inline-block;width:0;height:0;vertical-align:baseline';
      n.parentElement.insertBefore(m, n); bl.push([sig(c), m.getBoundingClientRect().top]); m.remove();
    }
    if (bl.length < 2) continue;
    const ys = bl.map(x => x[1]), d = Math.max(...ys) - Math.min(...ys);
    if (d > 0.6) out.push(`list row texts on ${Math.round(d * 10) / 10}px different baselines: ${path(row)} (${bl.map(([k, y]) => k + ' ' + (y - Math.min(...ys)).toFixed(1)).join(', ')})`);
  }
  // F2. the chips of a list row are in sight: none is cut off, or hidden, by its column
  for (const cell of root.querySelectorAll('#cards .lrow > .c-chips, #cards .lrow > .c-dir')) {
    if (!vis(cell)) continue; const cr = cell.getBoundingClientRect();
    for (const ch of cell.querySelectorAll('.chip, .st-ico:not(:empty), .jb')) { const q = ch.getBoundingClientRect(); if (q.width && (q.right > cr.right + 0.5 || q.left < cr.left - 0.5)) { out.push(`chip cut off by its column: ${path(ch)} "${ch.textContent.trim().slice(0, 16)}" (${Math.round(q.right - cr.right)}px past)`); break; } }
    /* a count is read whole: "2 comp…" says nothing */
    for (const ch of cell.querySelectorAll('.chip-go, .chip-q')) if (ch.scrollWidth > ch.clientWidth + 1) out.push(`count squeezed: ${path(ch)} "${ch.textContent.trim()}"`);
  }
  // F. a button or chip shows all its text, or says it is cut off (an ellipsis)
  for (const el of root.querySelectorAll('button, .chip, .tab')) {
    if (!vis(el) || el.closest('#usedByPop')) continue;
    const cs = getComputedStyle(el); if (cs.textOverflow === 'ellipsis') continue;
    if (el.scrollWidth > el.clientWidth + 1 && cs.overflowX !== 'visible' && el.innerText.trim()) out.push(`text cut off: ${path(el)} "${el.innerText.trim().slice(0, 20)}"`);
  }
  // D. what a small box holds is centred in it: a button, chip, tab or icon (vertically; an icon alone, across too)
  for (const el of root.querySelectorAll('button, .chip, .tab, .tico, .cnt, .tab-cnt, [role=button], a.btn')) {
    if (!vis(el) || el.closest('#usedByPop .ub-row, .sp-pick, svg')) continue;
    const r = el.getBoundingClientRect(); if (r.height > 48 || r.height < 8) continue;
    const cs = getComputedStyle(el);
    if (cs.overflow !== 'visible' && el.scrollHeight > el.clientHeight + 1) continue;   /* cut off on purpose (an ellipsis) */
    /* What is drawn in it: its text and icons, not text kept for screen readers only (clipped), hidden, or a badge placed on it. */
    const hiddenIn = n => { for (let e = n.nodeType === 1 ? n : n.parentElement; e && e !== el.parentElement; e = e.parentElement) { const c = getComputedStyle(e); if (c.display === 'none' || c.visibility === 'hidden' || c.clip !== 'auto' || (e !== el && (c.position === 'absolute' || c.position === 'fixed'))) return true;   /* a badge on its corner is no content */ } return false; };
    const rs = [];
    const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, { acceptNode: n => n.nodeType === 3 ? (n.textContent.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP) : (['svg', 'img'].includes(n.tagName.toLowerCase()) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP) });
    for (let n = tw.nextNode(); n; n = tw.nextNode()) {
      if (n.nodeType === 1 && n.closest('svg') !== n) continue;
      if (hiddenIn(n)) continue;
      if (n.nodeType === 3) { const rg = document.createRange(); rg.selectNodeContents(n); rs.push(...rg.getClientRects()); } else rs.push(n.getBoundingClientRect());
    }
    for (let i = rs.length - 1; i >= 0; i--) if (!(rs[i].width > 0.5 && rs[i].height > 0.5 && rs[i].bottom > r.top && rs[i].top < r.bottom)) rs.splice(i, 1);
    if (!rs.length) continue;
    const top = Math.min(...rs.map(x => x.top)), bot = Math.max(...rs.map(x => x.bottom)), left = Math.min(...rs.map(x => x.left)), right = Math.max(...rs.map(x => x.right));
    if (bot - top > 30) continue;   /* two lines or more: not a one-line box */
    const pt = parseFloat(cs.paddingTop) + parseFloat(cs.borderTopWidth), pb = parseFloat(cs.paddingBottom) + parseFloat(cs.borderBottomWidth);
    const inner = r.height - pt - pb;
    const bl = parseFloat(cs.borderLeftWidth), br = parseFloat(cs.borderRightWidth), framed = bl > 0 || br > 0 || !/rgba\(0, 0, 0, 0\)|transparent/.test(cs.backgroundColor);
    /* H1. a framed box (a border or a background) keeps its text and icons off its edges, also when they fill it */
    if (framed && r.width < 400 && (left - (r.left + bl) < 2 || (r.right - br) - right < 2) && cs.textOverflow !== 'ellipsis') out.push(`touches its edge: ${path(el)} "${el.textContent.trim().slice(0, 16)}" (${Math.round(left - r.left - bl)}px / ${Math.round(r.right - br - right)}px)`);
    /* an icon as tall as a framed box, or taller: no room above and below it */
    const icons = [...el.querySelectorAll('svg')].filter(s => !hiddenIn(s)).map(s => s.getBoundingClientRect()).filter(x => x.height > 0);
    if (framed && icons.some(x => x.height >= inner - 1)) out.push(`icon fills its box: ${path(el)} (${Math.round(Math.max(...icons.map(x => x.height)))}px in ${Math.round(inner)}px)`);
    if (bot - top >= inner - 0.5) continue;   /* text as tall as its line: nothing to centre */
    const dy = (top + bot) / 2 - (r.top + pt + r.bottom - pb) / 2;
    if (Math.abs(dy) > 1.5) out.push(`not centred in its box by ${dy.toFixed(1)}px: ${path(el)} "${el.textContent.trim().slice(0, 16)}"`);
    if ((!el.innerText || !el.innerText.trim()) && r.width <= 64) {
      const pl = parseFloat(cs.paddingLeft) + parseFloat(cs.borderLeftWidth), pr = parseFloat(cs.paddingRight) + parseFloat(cs.borderRightWidth);
      const dx = (left + right) / 2 - (r.left + pl + r.right - pr) / 2;
      if (right - left < r.width - pl - pr - 0.5 && Math.abs(dx) > 1.5) out.push(`icon not centred across by ${dx.toFixed(1)}px: ${path(el)}`);
    }
  }
  return [...new Set(out)];
};
const views = [['overview'], ['cards'], ['table'], ['plans'], ['net', { portsDevice: 'o1', portNo: 3 }], ['ips'], ['queues', { qShow: '' }], ['cards', { type: 'printer' }], ['rack', { rackId: 'R-SRV' }], ['sw', { swOpen: ['7-Zip 24.08 (x64)', 'Mozilla Firefox (x64 de)'] }], ['contracts'], ['contacts'], ['o2'], ['o1']];
try {
  for (const [vp, tag, scheme] of [[{ width: 1440, height: 900 }, 'wide', 'light'], [{ width: 1440, height: 900 }, 'wide dark', 'dark'], [{ width: 1280, height: 800 }, 'touch', 'light'], [{ width: 1100, height: 800 }, 'narrow', 'light'], [{ width: 1180, height: 800 }, 'narrow side', 'light'], [{ width: 390, height: 844 }, 'phone', 'light'], [{ width: 1440, height: 900 }, 'hidpi', 'light']]) {
    /* hidpi: the List at twice the pixels, as on a 4K screen, where a font's metrics can put texts half a pixel apart. */
    const ctx = await browser.newContext({ viewport: vp, colorScheme: scheme, ...(tag === 'phone' ? { isMobile: true, hasTouch: true } : {}), ...(tag === 'hidpi' ? { deviceScaleFactor: 2 } : {}) });
    await ctx.addInitScript(t => { try { localStorage.setItem('ni-started', '1'); localStorage.setItem('ni-tbl-filters', '1'); localStorage.setItem('ni-name-desc', '0'); localStorage.setItem('ni-card-join', '1'); if (t === 'touch' || t === 'phone') localStorage.setItem('ni-touch', '1'); if (t === 'narrow side') localStorage.setItem('ni-side-pin', '1'); } catch { /* none */ } }, tag);
    const p = await ctx.newPage(); p.on('pageerror', e => report.push(`${tag} page error ${e.message}`));
    await p.goto(`http://127.0.0.1:${server.address().port}/`); await p.waitForSelector('#lgUser');
    await p.fill('#lgUser', 'admin'); await p.fill('#lgPw', 'adminpass123'); await p.click('#lgOk');
    await p.waitForSelector('#cards .lrow');
    for (const [tab, extra] of tag === 'hidpi' ? views.filter(([t, x]) => t === 'cards' && !x) : views) {
      await p.evaluate(async ([t, ex]) => { const c = await import('/js/01-core.js'); c.SYNC.graph = true; if (c.byId(t)) { (await import('/js/02-views.js')).openObj(t); return; } (await import('/js/02-views.js')).resetFilters(); c.st.tab = t; if (ex) Object.assign(c.st, ex); (await import('/js/07-render.js')).render(); }, [tab, extra || null]);
      await p.waitForTimeout(250);
      const bad = await p.evaluate(CHECK);
      if (bad.length) report.push(`${tag} ${tab}${extra && extra.type ? '/' + extra.type : ''}: ` + bad.join(' || '));
      /* The card over a count, where the view has one. */
      /* The cards over counts, where the view has them: each kind once (a printer's queues, the computers using it, ...). */
      for (const sel of tag === 'phone' ? [] : ['#view [data-usedby][data-ubq]', '#view [data-usedby]:not([data-ubq])']) {
        if (!await p.locator(sel).count()) continue;
        await p.locator(sel).first().hover(); await p.waitForTimeout(450);
        const cb = await p.evaluate(CHECK);
        if (cb.length) report.push(`${tag} ${tab} card ${sel.includes('ubq]') && !sel.includes('not') ? 'queues' : 'count'}: ` + cb.join(' || '));
        await p.keyboard.press('Escape'); await p.mouse.move(2, 2); await p.waitForTimeout(250);
      }
    }
    for (const st of ['locations', 'users', 'types', 'sources', 'feed', 'directory', 'entra', 'health', 'backups', 'log']) {
      await p.evaluate(async t => { const c = await import('/js/01-core.js'); c.st.setTab = t; (await import('/js/04-settings.js')).openSettings(); }, st);
      await p.waitForTimeout(300);
      const bad = await p.evaluate(CHECK);
      if (bad.length) report.push(`${tag} settings/${st}: ` + bad.join(' || '));
      await p.evaluate(async () => (await import('/js/19-modal.js')).closeModal());
    }
    /* The dialogs people use most. */
    const dialogs = [
      ['new device', async () => (await import('/js/05-new-object.js')).newObjModal({ type: 'pc' })],
      ['retire', async () => { const c = await import('/js/01-core.js'); (await import('/js/03-object-modals.js')).retireModal(c.byId('o2')); }],
      ['hand out', async () => (await import('/js/27-handout.js')).handOutModal(['o3'])],
      ['bulk edit', async () => (await import('/js/views-bulk-edit.js')).bulkEditModal(['o2', 'o3'])],
      ['contract', async () => { const c = await import('/js/01-core.js'); (await import('/js/09-costs.js')).contractModal(c.COSTS.contracts[0]); }],
      ['licence', async () => { const c = await import('/js/01-core.js'); (await import('/js/09-costs.js')).licenceModal(c.COSTS.licences[0]); }],
      ['contact', async () => { const c = await import('/js/01-core.js'); (await import('/js/11-contacts.js')).contactModal(c.CONTACTS.list[0]); }],
      ['retire several', async () => { const c = await import('/js/01-core.js'); (await import('/js/gone-retire.js')).retireGoneModal([c.byId('o2'), c.byId('o3')]); }],
    ];
    for (const [label, open] of dialogs) {
      await p.evaluate(async () => (await import('/js/19-modal.js')).closeModal());
      await p.evaluate(open);
      await p.waitForTimeout(250);
      const bad = await p.evaluate(CHECK);
      if (bad.length) report.push(`${tag} dialog ${label}: ` + bad.join(' || '));
    }
    await p.evaluate(async () => (await import('/js/19-modal.js')).closeModal());
    await ctx.close();
  }
  assert.deepEqual(report, [], 'alignment');
  console.log('alignment: all checks passed');
} finally { await browser.close(); server.close(); db.close(); fs.rmSync(dir, { recursive: true, force: true }); }
