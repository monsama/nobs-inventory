/* Software → Recent changes: what the syncs (Lansweeper, Intune) installed, removed and updated on the devices in the last
   days, newest first, from the devices' history (server: GET /api/software/changes). "Who got AnyDesk this week",
   "where did the endpoint agent go". Updates are left out until asked for: browsers and agents update every week. */
import { $, st, TYPES } from './01-core.js';
import { render } from './07-render.js';
import { html } from './html.js';
import { bindViewSearch, markHtml, matchWords, qWords, viewSearchHtml } from './view-search.js';

const PERIODS = [[7, '7 days'], [30, '30 days'], [90, '90 days'], [365, 'A year']];
const KINDS = [['installed', 'Installed'], ['removed', 'Removed'], ['updated', 'Updated']];
/** @type {{ days: number, rows: any[], more: boolean, at: number } | null} */
let DATA = null, loading = 0;

/* The switch between the packages and their changes, at the left of the Software toolbar. */
export const swModeHtml = () => html`<span class="vswitch" role="group" aria-label="Software">${[['pkgs', 'Packages'], ['changes', 'Recent changes']].map(([k, l]) => html`<button type="button" class="${(st.swMode || 'pkgs') === k ? 'on' : ''}" aria-pressed="${String((st.swMode || 'pkgs') === k)}" data-swmode="${k}">${l}</button>`)}</span>`;
export function bindSwMode(){
  $('#toolbar').querySelectorAll('[data-swmode]').forEach(b => b.onclick = () => { const m = /** @type {HTMLElement} */ (b).dataset.swmode; if (m === (st.swMode || 'pkgs')) return; st.swMode = m; render(false); });
}

async function load(days){
  const ticket = ++loading;
  try {
    const r = await fetch(`api/software/changes?days=${days}`, { credentials: 'same-origin' });
    const j = r.ok ? await r.json() : null;
    if (ticket !== loading) return;
    DATA = j ? { days, rows: Array.isArray(j.rows) ? j.rows : [], more: !!j.more, at: Date.now() } : { days, rows: [], more: false, at: Date.now() };
  } catch { if (ticket === loading) DATA = { days, rows: [], more: false, at: Date.now() }; }
  if (st.tab === 'sw' && st.swMode === 'changes') renderSwChanges();
}

export function renderSwChanges(){
  st.swDays ??= 30; st.swKinds ??= ['installed', 'removed'];
  const days = st.swDays;
  /* Read again when the period changed, or after a minute (a sync may have run). */
  const fresh = DATA && DATA.days === days && Date.now() - DATA.at < 60000;
  $('#toolbar').innerHTML = html`${swModeHtml()}<span class="muted" id="swcCount"></span>${viewSearchHtml('Package, version or device', 'Search the changes')}
    <label class="swc-per">In the last <select id="swcDays" aria-label="Period">${PERIODS.map(([d, l]) => html`<option value="${d}" ${d === days ? 'selected' : ''}>${l}</option>`)}</select></label>
    <span class="vswitch swc-kinds" role="group" aria-label="Changes shown">${KINDS.map(([k, l]) => html`<button type="button" class="${st.swKinds.includes(k) ? 'on' : ''}" aria-pressed="${String(st.swKinds.includes(k))}" data-swkind="${k}">${l}</button>`)}</span><div class="grow"></div>`;
  bindSwMode();
  $('#swcDays').onchange = e => { st.swDays = +(/** @type {HTMLSelectElement} */ (e.target)).value; renderSwChanges(); };
  $('#toolbar').querySelectorAll('[data-swkind]').forEach(b => b.onclick = () => {
    const k = /** @type {HTMLElement} */ (b).dataset.swkind, on = st.swKinds.includes(k);
    /* One kind stays on: a list of nothing helps no one. */
    if (on && st.swKinds.length === 1) return;
    st.swKinds = on ? st.swKinds.filter(x => x !== k) : [...st.swKinds, k]; renderSwChanges();
  });
  if (!fresh) {
    $('#view').innerHTML = html`<div class="sw-page"><div class="empty">Reading the changes…</div></div>`;
    load(days); return;
  }
  $('#view').innerHTML = html`<div class="sw-page"><div class="gridwrap swc-wrap" style="height:auto"><table class="grid swc" data-tb="own"><thead><tr>
    <th class="swc-t">When</th><th>Device</th><th class="swc-k">Change</th><th>Package</th><th>Version</th><th class="swc-src">Source</th></tr></thead><tbody id="swcBody"></tbody></table></div>
    <p class="note swc-foot">When Lansweeper or Intune first saw a package or no longer saw it, not the moment of the install. Changes made by hand are in each device's history.</p></div>`;
  const body = () => {
    const words = qWords((st.q || '').trim());
    const rows = DATA.rows.filter(r => st.swKinds.includes(r.kind) && (!words.length || matchWords([r.name, r.ver, r.from, r.dev, r.code], words)));
    const devs = new Set(rows.map(r => r.id)).size;
    $('#swcCount').textContent = rows.length ? `${rows.length} ${rows.length === 1 ? 'change' : 'changes'} on ${devs} ${devs === 1 ? 'device' : 'devices'}${DATA.more ? ' (the newest 5000)' : ''}` : '';
    const day = t => String(t || '').slice(0, 10);
    $('#swcBody').innerHTML = rows.length ? String(html`${rows.slice(0, 2000).map(r => html`<tr class="swc-${r.kind}${r.retired ? ' is-retired' : ''}">
      <td class="swc-t" title="${r.t}">${day(r.t)}</td>
      <td><a class="link" data-open="${r.id}">${markHtml(r.dev, words)}</a>${TYPES[r.type] ? html` <span class="muted">${TYPES[r.type].label}</span>` : ''}</td>
      <td class="swc-k"><span class="chip ${r.kind === 'installed' ? 'ok' : r.kind === 'removed' ? 'bad' : ''}">${KINDS.find(([k]) => k === r.kind)[1]}</span></td>
      <td><button type="button" class="link sw-go" data-swpkg="${r.name}" title="Show every device ${r.name} is on now">${markHtml(r.name, words)}</button></td>
      <td class="swc-v">${r.kind === 'updated' ? `${r.from || '?'} → ${r.ver || '?'}` : r.ver}</td>
      <td class="swc-src muted">${r.src}</td></tr>`)}${rows.length > 2000 ? html`<tr><td colspan="6" class="muted" style="padding:10px 14px">${rows.length - 2000} more: narrow the search or the period.</td></tr>` : ''}`)
      : String(html`<tr><td colspan="6" class="muted" style="padding:14px">${DATA.rows.length ? 'No change matches.' : `No software changes in the last ${days === 365 ? 'year' : `${days} days`}.`}</td></tr>`);
  };
  body();
  bindViewSearch(body);
  $('#swcBody').addEventListener('click', e => {
    const b = /** @type {HTMLElement|null} */ (/** @type {HTMLElement} */ (e.target).closest('[data-swpkg]')); if (!b) return;
    const name = b.dataset.swpkg;
    st.swMode = 'pkgs'; st.swOpen = [...new Set([...(st.swOpen || []), name])]; st.swFocus = name; render(false);
  });
}
