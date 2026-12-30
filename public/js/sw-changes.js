/* Software → Recent changes: what the syncs (Lansweeper, Intune) installed, removed and updated on the devices in the last
   days, newest first, from the devices' history (server: GET /api/software/changes). "Who got AnyDesk this week",
   "where did the endpoint agent go". Updates are left out until asked for: browsers and agents update every week. */
import { $, st, TYPES, toast } from './01-core.js';
import { SW, render } from './07-render.js';
import { html } from './html.js';
import { bindViewSearch, markHtml, matchWords, qWords, viewSearchHtml } from './view-search.js';

const PERIODS = [[7, 'Last 7 days'], [30, 'Last 30 days'], [90, 'Last 90 days'], [365, 'Last 12 months']];
const KINDS = [['installed', 'Installed'], ['removed', 'Removed'], ['updated', 'Updated']];
/** What was read last, and for which period and kinds. @type {{ key: string, rows: any[], more: boolean, at: number, failed?: boolean } | null} */
let DATA = null;
/** The read under way, so a render while it runs (a live update, a search) waits for it instead of starting another. @type {string} */
let pending = '';

/* The switch between the packages and their changes, at the left of the Software toolbar. */
export const swModeHtml = () => html`<span class="vswitch" role="group" aria-label="Software">${[['pkgs', 'Packages'], ['changes', 'Recent changes']].map(([k, l]) => html`<button type="button" class="${(st.swMode || 'pkgs') === k ? 'on' : ''}" aria-pressed="${String((st.swMode || 'pkgs') === k)}" data-swmode="${k}">${l}</button>`)}</span>`;
export function bindSwMode(){
  $('#toolbar').querySelectorAll('[data-swmode]').forEach(b => b.onclick = () => { const m = /** @type {HTMLElement} */ (b).dataset.swmode; if (m === (st.swMode || 'pkgs')) return; st.swMode = m; render(false); });
}

const keyOf = () => `${st.swDays}|${[...st.swKinds].sort().join(',')}`;
async function load(key){
  if (pending === key) return;
  pending = key;
  const [days, kinds] = key.split('|');
  let next;
  try {
    const r = await fetch(`api/software/changes?days=${days}&kinds=${encodeURIComponent(kinds)}`, { credentials: 'same-origin' });
    const j = r.ok ? await r.json() : null;
    next = j ? { key, rows: Array.isArray(j.rows) ? j.rows : [], more: !!j.more, at: Date.now() } : { key, rows: [], more: false, at: Date.now(), failed: true };
  } catch { next = { key, rows: [], more: false, at: Date.now(), failed: true }; }
  if (pending !== key) return;
  pending = ''; DATA = next;
  if (st.tab !== 'sw' || st.swMode !== 'changes' || !$('#swcDays')) return;
  /* Only the list is drawn again: the search field keeps its focus and what is being typed. */
  if (keyOf() === key) drawList(true);
}

export function renderSwChanges(){
  st.swDays ??= 30; st.swKinds ??= ['installed', 'removed'];
  const days = st.swDays;
  $('#toolbar').innerHTML = html`${swModeHtml()}<span class="muted" id="swcCount"></span>${viewSearchHtml('Package or device', 'Search the changes by package, version or device')}
    <select id="swcDays" aria-label="Period">${PERIODS.map(([d, l]) => html`<option value="${d}" ${d === days ? 'selected' : ''}>${l}</option>`)}</select>
    <span class="vswitch swc-kinds" role="group" aria-label="Changes shown">${KINDS.map(([k, l]) => { const on = st.swKinds.includes(k), last = on && st.swKinds.length === 1; return html`<button type="button" class="${on ? 'on' : ''}" aria-pressed="${String(on)}" ${last ? html`aria-disabled="true" title="One kind stays on"` : html`title="${on ? `Hide ${l.toLowerCase()} packages` : `Show ${l.toLowerCase()} packages`}"`} data-swkind="${k}">${l}</button>`; })}</span><div class="grow"></div>`;
  bindSwMode();
  $('#swcDays').onchange = e => { st.swDays = +(/** @type {HTMLSelectElement} */ (e.target)).value; renderSwChanges(); };
  $('#toolbar').querySelectorAll('[data-swkind]').forEach(b => b.onclick = () => {
    const k = /** @type {HTMLElement} */ (b).dataset.swkind, on = st.swKinds.includes(k);
    /* One kind stays on: a list of nothing helps no one. */
    if (on && st.swKinds.length === 1) return;
    st.swKinds = on ? st.swKinds.filter(x => x !== k) : [...st.swKinds, k]; renderSwChanges();
  });
  drawList();
  bindViewSearch(() => drawList(true));
}

/* The list, from what was read; read again when the period or kinds changed, after a failed read, or after a minute (a
   sync may have run), showing what it has meanwhile. justRead: drawn from a read just done or a search (no new read). */
function drawList(justRead = false){
  const view = $('#view'), key = keyOf();
  const have = DATA && DATA.key === key ? DATA : null;
  if (!justRead && (!have || have.failed || Date.now() - have.at > 60000)) load(key);
  if (!have) { view.innerHTML = html`<div class="sw-page"><div class="empty">Reading the changes…</div></div>`; $('#swcCount').textContent = ''; return; }
  if (!$('#swcBody')) {
    view.innerHTML = html`<div class="sw-page"><div class="gridwrap swc-wrap" style="height:auto"><table class="grid swc" data-tb="own"><thead><tr>
      <th class="swc-t">When</th><th>Device</th><th class="swc-k">Change</th><th>Package</th><th>Version</th><th class="swc-src">Source</th></tr></thead><tbody id="swcBody"></tbody></table></div>
      <p class="note swc-foot">Dates are when Lansweeper or Intune first saw a package or no longer saw it, not when it was installed. Each device keeps its last 50 software changes; changes made by hand are in its history.</p></div>`;
    $('#swcBody').addEventListener('click', jump);
  }
  const words = qWords((st.q || '').trim());
  const rows = have.rows.filter(r => st.swKinds.includes(r.kind) && (!words.length || matchWords([r.name, r.ver, r.from, r.dev, r.code], words)));
  const devs = new Set(rows.map(r => r.id)).size;
  $('#swcCount').textContent = rows.length ? `${rows.length} ${rows.length === 1 ? 'change' : 'changes'} on ${devs} ${devs === 1 ? 'device' : 'devices'}${have.more ? ' (the newest 5000)' : ''}` : '';
  const day = t => String(t || '').slice(0, 10);
  const per = st.swDays === 365 ? '12 months' : `${st.swDays} days`;
  $('#swcBody').innerHTML = rows.length ? String(html`${rows.slice(0, 2000).map(r => html`<tr class="swc-${r.kind}${r.retired ? ' is-retired' : ''}">
    <td class="swc-t" title="${r.t}">${day(r.t)}</td>
    <td><a class="link" data-open="${r.id}">${markHtml(r.dev, words)}</a>${TYPES[r.type] ? html` <span class="muted swc-type">${TYPES[r.type].label}</span>` : ''}${r.retired ? html` <span class="chip warn">retired</span>` : ''}</td>
    <td class="swc-k"><span class="chip ${r.kind === 'installed' ? 'ok' : r.kind === 'removed' ? 'bad' : ''}">${(KINDS.find(([k]) => k === r.kind) || ['', r.kind])[1]}</span></td>
    <td><button type="button" class="link sw-go" data-swpkg="${r.name}" title="Show every device ${r.name} is on now">${markHtml(r.name, words)}</button></td>
    <td class="swc-v">${r.kind === 'updated' ? `${r.from || '?'} → ${r.ver || '?'}` : r.ver}</td>
    <td class="swc-src muted">${r.src}</td></tr>`)}${rows.length > 2000 ? html`<tr><td colspan="6" class="muted" style="padding:10px 14px">${rows.length - 2000} more: narrow the search or the period.</td></tr>` : ''}`)
    : String(html`<tr><td colspan="6" class="muted" style="padding:14px">${have.failed ? 'Could not read the changes. Open the view again to retry.' : have.rows.length ? 'No change matches.' : `No software changes in the last ${per}. The list starts with the first Lansweeper or Intune sync after this update.`}</td></tr>`);
}

/* A package opens it in Packages, the search cleared (it may name an old version or a device it has left). */
function jump(e){
  const b = /** @type {HTMLElement|null} */ (/** @type {HTMLElement} */ (e.target).closest('[data-swpkg]')); if (!b) return;
  const name = b.dataset.swpkg;
  const low = name.trim().toLowerCase();
  if (SW.pkgs && !SW.pkgs.some(p => p && String(p.name).trim().toLowerCase() === low)) { toast(`${name} is on no device now.`); return; }
  st.swMode = 'pkgs'; st.q = ''; st.swOpen = [...new Set([...(st.swOpen || []), name])]; st.swFocus = name; render(false);
}
