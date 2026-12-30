/* Software: a device's software panel, and the Software view of all packages (split out of 03-object-modals.js, which re-exports it). */
import { bindListViews, listViewsMenuHtml } from './views-saved.js';
import './srcpick.js';
import { bindLicences, licenceMark, licencesFor, licencesPanel } from './09-costs.js';
import { $, TYPES, byId, hist, now, st, tico, toast, noMatchHtml } from './01-core.js';
import { SW, ensureDeviceSoftware, ensurePackages, forgetPackages, knownSoftware, render } from './07-render.js';
import { isAdmin } from './04-settings.js';
import { html, rawHtml } from './html.js';
import { bindUsedBy } from './used-by.js';
import { bindViewSearch, markHtml, matchWords, qWords, viewSearchHtml } from './view-search.js';
import { bindSwMode, renderSwChanges, swModeHtml } from './sw-changes.js';




export const SW_TYPES = ['pc','notebook','server'];
/* Since when a package is on the device, as the syncs saw it: its own day when it came after the first list of its
   source, else that first list's day ("there at the first scan"). '' for one added by hand. */
const dayText = d => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(d || ''); return m ? `${m[3]}.${m[2]}.${m[1]}` : ''; };
export function sinceOf(o, p){
  if (p.since) return { text: dayText(p.since), first: false };
  const b = o.swBase && o.swBase.src === p.src ? o.swBase.at : '';
  return b ? { text: dayText(b), first: true } : { text: '', first: false };
}
/* A device's software is read when its page opens (server-load.js ensureDeviceSoftware), every device's when the
   Software tab opens: until then it is shown as loading and cannot be changed, so nothing is saved over it. */
export const swWaiting = o => !Object.prototype.hasOwnProperty.call(o, 'software');
export function softwarePanel(o){
  if (swWaiting(o)){ ensureDeviceSoftware(o.id); return String(html`<div class="panelbox"><div class="hdr">Software</div><p class="note lempty">Loading the software…</p></div>`); }
  const list = o.software || [], edit = isAdmin(), dated = list.some(p => sinceOf(o, p).text);
  /* Where it comes from: one source per device (Lansweeper, else Intune), and any added by hand. */
  const srcs = ['Lansweeper', 'Intune'].filter(x => list.some(p => p.src === x)), byHand = list.filter(p => !p.src).length;
  const from = [srcs.length ? 'from ' + srcs.join(' and ') : '', byHand ? (srcs.length ? `${byHand} added by hand` : 'added by hand') : ''].filter(Boolean).join(', ');
  return String(html`<div class="panelbox"><div class="hdr">Software <span class="cnt">${list.length ? `${list.length} installed${from ? ' · ' + from : ''}` : 'none'}</span></div>
    ${list.length ? html`<div style="overflow-x:auto"><table class="grid mini" style="min-width:0"><thead><tr><th>Name</th><th>Version</th>${dated ? html`<th title="When a sync first saw it. by: it was there already at the first scan">Since</th>` : ''}${edit ? html`<th class="rm-cell"></th>` : ''}</tr></thead><tbody>
    ${list.map((p, i) => html`<tr><td><button type="button" class="link sw-go" data-swgo="${p.name}" title="Show every device ${p.name} is installed on">${p.name}</button></td><td class="mono">${p.version || ''}</td>${dated ? (x => html`<td class="sw-since${x.first ? ' muted' : ''}"${x.text ? html` title="${x.first ? `There at the first scan of ${p.src}, ${x.text}` : `First seen by ${p.src} on ${x.text}`}"` : ''}>${x.first ? `by ${x.text}` : x.text}</td>`)(sinceOf(o, p)) : ''}${edit ? html`<td class="rm-cell"><button class="icon ghost" data-swdel="${i}" aria-label="Remove ${p.name}">×</button></td>` : ''}</tr>`)}
    </tbody></table></div>` : html`<p class="note lempty">${o.graph && o.graph.intuneId && !o.graph.gone ? 'No software recorded yet: Intune\'s installed apps come with the next sync (unless Settings → Entra & Intune leaves them off), and Lansweeper\'s replace them when it sends some; or add it below.' : 'No software recorded yet: Lansweeper sends it, or add it below.'}</p>`}
    <div class="addrel"><input id="swName" placeholder="Name, e.g. Web browser" style="flex:1;min-width:140px" aria-label="Software name"><input id="swVer" placeholder="Version" style="width:110px" aria-label="Version"><button id="swAdd">Add</button></div></div>`);
}
/* Wires the Software panel of a device page: × removes a package, Add adds one by name and version. Each gets a
   history line. */
export function bindSoftware(o){
  /* A package's name opens Software with that package unfolded: every device it is installed on, with its version. */
  $('#view').querySelectorAll('[data-swgo]').forEach(b => b.onclick = () => {
    const name = /** @type {HTMLElement} */ (b).dataset.swgo;
    st.swOpen = [...new Set([...(st.swOpen || []), name])]; st.swFocus = name; st.swMode = 'pkgs'; st.tab = 'sw'; render(false);
  });
  $('#view').querySelectorAll('[data-swdel]').forEach(b => b.onclick = () => {
    const p = o.software.splice(+b.dataset.swdel, 1)[0]; hist(o, now(), 'Software removed: ' + p.name); forgetPackages(); render();
    /* A package a sync sends is there again at its next sync while it is installed: said, so it is no surprise. */
    if (p.src === 'Lansweeper' || p.src === 'Intune') toast(`${p.name} removed. ${p.src} lists it again at its next sync while it is installed.`);
  });
  const add = $('#swAdd'); if (!add) return;
  add.onclick = () => {
    const name = $('#swName').value.trim();
    if (!name){ toast('Give the software a name.'); return; }
    o.software = [...(o.software || []), {name, version: $('#swVer').value.trim()}]; forgetPackages();
    hist(o, now(), 'Software added: ' + name); render();
  };
}
/* Every package across the PCs and servers. A package opens in place to list the devices it is installed on,
   with the version on each; a version other than the most common one is marked, as it is usually the one to update. */
/* From the server's index (api/software/packages), with the page's own copy of a device's software where it holds one
   (a change made here shows at once, before the server has it). */
const swPackages = () => {
  const by = new Map();
  for (const [id, list] of knownSoftware() || []){
    const d = byId(id); if (!d) continue;
    for (const p of list){ const name = String(p && p.name || '').trim(); if (!name) continue;
      let r = by.get(name); if (!r) by.set(name, r = { name, devices: [], ver: new Map() });
      if (!r.ver.has(id)) r.devices.push(d); r.ver.set(id, String(p.version || '').trim() || '-'); }
  }
  return [...by.values()].map(r => { const counts = {}; for (const v of r.ver.values()) counts[v] = (counts[v] || 0) + 1;
    return { ...r, versions: Object.entries(counts).sort((a, b) => b[1] - a[1] || b[0].localeCompare(a[0], undefined, {numeric: true})) }; });
};
const versionOf = (d, r) => r.ver.get(d.id) || '-';
const swChevron = rawHtml('<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>');
function swDetailHtml(r){
  const common = r.versions[0][0], mixed = r.versions.length > 1;
  const devs = [...r.devices].sort((x, y) => versionOf(y, r).localeCompare(versionOf(x, r), undefined, {numeric: true}) || x.name.localeCompare(y.name));
  return html`<tr class="sw-detail" data-swd="${r.name}"><td colspan="4"><div class="sw-devs">
    <table class="sw-sub"><thead><tr><th>Device</th><th class="sw-opt">Type</th><th>Location</th><th class="sw-opt">User</th><th>Version</th></tr></thead><tbody>
    ${devs.map(d => { const v = versionOf(d, r), odd = mixed && v !== common; return html`<tr>
      <td><span class="sw-dev">${rawHtml(tico(d.type, 'tico sm'))}<a class="link mono" data-open="${d.id}">${d.name}</a></span></td>
      <td class="sw-opt">${TYPES[d.type] ? TYPES[d.type].short : d.type}</td><td>${(d.loc || '').replace(' / ', ' · ')}</td><td class="sw-opt">${d.user || ''}</td>
      <td><span class="vchip${odd ? ' odd' : ''}" ${odd ? html`title="Most devices have ${common}"` : ''}>${v}</span></td></tr>`; })}
    </tbody></table></div></td></tr>`;
}
/* The Software tab: the Licences box, then every package with its versions and how many devices have it, sorted by
   name or count and filtered by the search. A row opens in place to list its devices. */
export function renderSoftware(){
  if (st.swMode === 'changes') return renderSwChanges();
  if (!SW.pkgs){
    $('#toolbar').innerHTML = html`${swModeHtml()}<span class="muted">Loading the software…</span>`; bindSwMode();
    $('#view').innerHTML = html`<div class="sw-page"><div class="empty">Loading the software…</div></div>`;
    ensurePackages(); return;
  }
  const all = swPackages();
  st.swOpen = (st.swOpen || []).filter(n => all.some(r => r.name === n));
  st.swSort ??= 'name';
  const devCount = new Set(all.flatMap(r => r.devices.map(d => d.id))).size;
  $('#toolbar').innerHTML = html`${swModeHtml()}<span class="muted" id="swCount"></span>${all.length ? viewSearchHtml('Package, version, device or user', 'Search the software') : ''}${all.length ? rawHtml(listViewsMenuHtml('sw')) : ''}<div class="grow"></div>
    <button id="swCollapse" ${st.swOpen.length ? '' : 'hidden'}>Collapse all</button><span class="muted hide-n">Add software on a device's page</span>`;
  bindSwMode();
  if (!all.length){ $('#view').innerHTML = html`<div class="sw-page">${rawHtml(licencesPanel())}<div class="empty">No software recorded yet. Add it on a device's page, or let Lansweeper or Intune send it.</div></div>`; bindLicences(); return; }
  /* data-tb: the generic column tools (filter row, drag, resize) stay off; this table has its own search and sort. */
  $('#view').innerHTML = html`<div class="sw-page">${rawHtml(licencesPanel())}<div class="gridwrap" style="height:auto"><table class="grid sw" data-tb="own"><thead><tr>
    <th class="sw-tgcol" aria-label="Open"></th><th data-swsort="name" class="sw-name" ${st.swSort === 'name' ? html`data-sort="asc"` : ''}>Package</th><th class="sw-ver">Versions</th><th data-swsort="devices" class="n sw-cnt" ${st.swSort === 'devices' ? html`data-sort="desc"` : ''}>Devices</th></tr></thead><tbody id="swBody"></tbody></table></div></div>`;
  bindLicences();
  const max = Math.max(...all.map(r => r.devices.length));
  const body = () => {
    const q = (st.q || '').trim(), words = qWords(q);
    /* Every word in the package (its name, versions, licences) or in one device that has it (name, inventory number,
       user, location): a search for a device or a person opens the packages it has, so the match is in sight. */
    const pkgText = r => [r.name, ...r.versions.map(([v]) => v), ...licencesFor(r.name).map(l => l.name)];
    const devText = d => [d.name, d.code, d.user, d.loc, d.serial];
    const hits = r => !words.length ? 'none' : matchWords(pkgText(r), words) ? 'package' : r.devices.some(d => matchWords([...pkgText(r), ...devText(d)], words)) ? 'device' : '';
    const rows = all.filter(r => hits(r)).sort(st.swSort === 'devices' ? (a, b) => b.devices.length - a.devices.length || a.name.localeCompare(b.name) : (a, b) => a.name.localeCompare(b.name));
    const n = (k, w) => `${k} ${w}${k === 1 ? '' : 's'}`;
    $('#swCount').textContent = q ? `${rows.length} of ${n(all.length, 'package')}` : `${n(all.length, 'package')} · ${n(devCount, 'device')}`;
    $('#swBody').innerHTML = rows.length ? html`${rows.map(r => {
      const open = st.swOpen.includes(r.name) || hits(r) === 'device';
      const shown = r.versions.slice(0, 4);
      return html`<tr class="sw-row${open ? ' open' : ''}" data-sw="${r.name}">
        <td class="sw-tgcol"><button class="sw-tg icon ghost" aria-expanded="${String(open)}" aria-label="${open ? 'Hide' : 'Show'} the devices with ${r.name}">${swChevron}</button></td>
        <td><b>${markHtml(r.name, words)}</b>${licencesFor(r.name).map(l => html` ${rawHtml(licenceMark(l))}`)}</td>
        <td class="sw-ver"><span class="vchips">${shown.map(([v, n]) => html`<span class="vchip">${v}${r.versions.length > 1 ? html`<i>${n}</i>` : ''}</span>`)}${r.versions.length > 4 ? html`<span class="muted">+${r.versions.length - 4} more</span>` : ''}</span></td>
        <td class="n"><span class="sw-bar"><span style="width:${Math.max(4, Math.round(r.devices.length / max * 100))}%"></span></span><button type="button" class="link sw-cntbtn" data-usedby="${r.name}" aria-label="${`${r.devices.length} ${r.devices.length === 1 ? 'device has' : 'devices have'} ${r.name}`}">${r.devices.length}</button></td></tr>${open ? swDetailHtml(r) : ''}`;
    })}` : html`<tr><td colspan="4" class="muted" style="padding:14px">${rawHtml(noMatchHtml())}</td></tr>`;
    $('#swCollapse').hidden = !st.swOpen.length;
    /* The count of a package: its devices in a card, with the version on each (one other than most have first); a
       click opens the row, as a click on the row does. */
    bindUsedBy($('#swBody'), b => {
      const r = all.find(x => x.name === /** @type {HTMLElement} */ (b).dataset.usedby); if (!r) return null;
      const common = r.versions[0][0], mixed = r.versions.length > 1, odd = d => mixed && versionOf(d, r) !== common;
      const devs = [...r.devices].sort((x, y) => Number(odd(y)) - Number(odd(x)) || x.name.localeCompare(y.name));
      const tr = /** @type {HTMLElement|null} */ (b.closest('tr.sw-row')), isOpen = !!tr && tr.classList.contains('open');
      return { title: `${r.name}: on ${r.devices.length} ${r.devices.length === 1 ? 'device' : 'devices'}`, sub: mixed ? `Most have ${common} - other versions listed first` : `All have ${common}`,
        items: devs.map(d => ({ o: d, how: `Version ${versionOf(d, r)}${odd(d) ? ` (most have ${common})` : ''}` })),
        foot: { label: isOpen ? 'Hide them in the list' : 'Show them in the list', run: () => { if (tr && tr.isConnected) toggle(tr); } } };
    }, { clickRuns: true });
    /* Opened from a device's package: that package in sight, marked a moment. */
    if (st.swFocus){
      const row = /** @type {HTMLElement|null} */ ($('#swBody').querySelector(`[data-sw="${CSS.escape(st.swFocus)}"]`)); delete st.swFocus;
      if (row){ row.scrollIntoView({ block: 'center' }); row.classList.add('flash'); setTimeout(() => row.classList.remove('flash'), 1600); }
    }
  };
  body();
  bindViewSearch(body); bindListViews();
  /* Opening and closing changes only that package's rows, so the list keeps its scroll position. */
  const toggle = tr => {
    const name = tr.dataset.sw, open = !tr.classList.contains('open');
    st.swOpen = open ? [...st.swOpen, name] : st.swOpen.filter(n => n !== name);
    tr.classList.toggle('open', open);
    const btn = tr.querySelector('.sw-tg'); btn.setAttribute('aria-expanded', open); btn.setAttribute('aria-label', `${open ? 'Hide' : 'Show'} the devices with ${name}`);
    const next = tr.nextElementSibling;
    if (next && next.classList.contains('sw-detail')) next.remove();
    if (open) tr.insertAdjacentHTML('afterend', swDetailHtml(all.find(r => r.name === name)));
    $('#swCollapse').hidden = !st.swOpen.length;
  };
  $('#swBody').addEventListener('click', e => {
    if (e.target.closest('[data-open]')) return;   /* a device link opens the device */
    const tr = e.target.closest('tr.sw-row'); if (tr) toggle(tr);
  });
  $('#swCollapse').onclick = () => { st.swOpen = []; body(); };
  $('#view').querySelectorAll('[data-swsort]').forEach(th => th.onclick = () => { st.swSort = th.dataset.swsort; renderSoftware(); });
}
/* A patch panel's ports, with the device on each one and the trunk into the switch. */
