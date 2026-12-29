/* Settings → Device types → Support dates: when Microsoft ends the regular support and the security updates of each
   Windows and SQL Server version. Microsoft's dates are built in (support.js); a date changed here (a paid ESU: the
   security date moves to the end of the year paid for) and a version added (one announced since) are kept in the
   setting support, which wins over the built-in row of the same product, version and edition. */
import { queueServerSave, render } from './07-render.js';
import { isAdmin } from './04-settings.js';
import { html, rawHtml } from './html.js';
import { $, esc, st, objs, toast } from './01-core.js';
import { dateFieldHtml, dateValue } from './datefield.js';
import { SUPPORT_BUILTIN, SUPPORT_EDITIONS, SUPPORT_PRODUCTS, supportKey, supportProblem, supportState } from './support.js';
import { deviceSupport, supportTable } from './support-view.js';

const ORDER = Object.keys(SUPPORT_PRODUCTS);
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const STATE = { ended: ['Ended', 'sup-ended'], soon: ['Ends soon', 'sup-soon'], regular: ['Security only', 'sup-regular'], ok: ['Supported', 'sup-ok'] };
let showAll = false;

/* The saved rows without one: a built-in row changed back to Microsoft's dates leaves the setting. */
function save(list, said){
  const p = supportProblem(list);
  if (p){ toast(p); redraw(); return; }
  st.support = list;
  queueServerSave(); if (said) toast(said); redraw(true);
}
/* Drawn again after the event: a field left (blur, change) is not taken away while the browser still handles it. */
const redraw = (all = false) => setTimeout(() => { renderSetSupport(); if (all) render(); }, 0);
const builtinOf = k => SUPPORT_BUILTIN.find(r => supportKey(r) === k);
const plain = r => ({ product: r.product, version: String(r.version).trim(), edition: r.edition || '', regular: r.regular, security: r.security || '' });

export function renderSetSupport(){
  const root = $('#setSupport');
  if (!root) return;
  const admin = isAdmin(), today = Date.now();
  /* How many devices each row stands for, the retired left out. */
  const used = new Map();
  for (const o of objs) if (o.status !== 'retired') for (const i of deviceSupport(o).items) if (i.row) { const k = supportKey(i.row); used.set(k, (used.get(k) || 0) + 1); }
  const all = supportTable().map(r => ({ ...r, key: supportKey(r), n: used.get(supportKey(r)) || 0, state: supportState(r, today) }));
  /* By default the rows that matter: still supported, used by a device, or saved here. */
  const shown = all.filter(r => showAll || r.n || !r.builtin || r.changed || r.state !== 'ended')
    .sort((a, b) => ORDER.indexOf(a.product) - ORDER.indexOf(b.product) || String(b.regular || '').localeCompare(String(a.regular || '')) || String(a.edition || '').localeCompare(String(b.edition || '')));
  const hidden = all.length - shown.length;
  /* The app's own date field (31.12.2026, whatever the browser's language); a client Windows has one date only. */
  const dateIn = (r, f) => rawHtml(dateFieldHtml(`class="sup-date" data-supkey="${esc(r.key)}" data-supf="${f}" aria-label="${f === 'regular' ? 'Regular support ends' : 'Security updates end'}: ${esc(SUPPORT_PRODUCTS[r.product] + ' ' + r.version)}"`, r[f] || '', { disabled: !admin }));
  let last = '';
  root.innerHTML = html`<div class="panelbox"><div class="hdr">Support dates <span class="cnt">${shown.length === all.length ? all.length : `${shown.length} of ${all.length}`}</span></div>
    <p class="note">When Microsoft ends the regular support and the security updates of Windows and SQL Server. The devices' versions come from Lansweeper, AD and Intune (the system) and the software list (SQL Server); the list marks those whose support has ended or ends within six months. Microsoft's dates are built in. Bought Extended Security Updates? Set the security date to the end of the last year paid for. A new version: add it below.</p>
    <div style="overflow-x:auto"><table class="grid mini sup-tbl"><thead><tr><th>Version</th><th>Edition</th><th title="Regular support ends">Regular ends</th><th title="Security updates end">Security ends</th><th>State</th><th class="n">Devices</th><th></th></tr></thead><tbody>
    ${shown.map(r => { const head = r.product !== last ? (last = r.product, html`<tr class="sup-grp"><th colspan="7">${SUPPORT_PRODUCTS[r.product]}</th></tr>`) : '';
      const [sw, sc] = STATE[r.state] || ['', ''];
      return html`${head}<tr class="${r.state === 'ended' ? 'sup-old' : ''}" data-suprow="${r.key}"><td><b>${r.version}</b>${r.builtin ? '' : html` <span class="mk sup-mine" title="Added here">Added</span>`}${r.changed ? html` <span class="mk sup-mine" title="Microsoft: ${r.was.regular}${r.was.security ? ' / ' + r.was.security : ''}">Changed</span>` : ''}</td>
        <td class="sup-ed">${r.edition ? SUPPORT_EDITIONS[r.edition] : ''}</td><td>${dateIn(r, 'regular')}</td><td>${dateIn(r, 'security')}</td>
        <td><span class="sup-d ${sc}">${sw}</span></td><td class="n">${r.n || ''}</td>
        <td class="rm-cell">${admin && r.changed ? html`<button class="icon" data-supreset="${r.key}" title="Back to Microsoft's dates" aria-label="Back to Microsoft's dates">↺</button>` : admin && !r.builtin ? html`<button class="icon" data-supdel="${r.key}" title="Delete" aria-label="Delete ${SUPPORT_PRODUCTS[r.product]} ${r.version}">×</button>` : ''}</td></tr>`; })}
    </tbody></table></div>
    ${hidden > 0 || showAll ? html`<p class="note sup-more"><button class="link" id="supAll">${showAll ? 'Hide the ended versions no device uses' : `Show ${hidden} ended version${hidden === 1 ? '' : 's'} no device uses`}</button></p>` : ''}
    ${admin ? html`<div class="lpanel-add sup-add"><select id="supProd" aria-label="Product">${ORDER.map(k => html`<option value="${k}">${SUPPORT_PRODUCTS[k]}</option>`)}</select>
      <input id="supVer" maxlength="40" placeholder="e.g. 26H2 or 2028" aria-label="Version">
      <select id="supEd" aria-label="Edition">${Object.entries(SUPPORT_EDITIONS).map(([k, l]) => html`<option value="${k}">${l}</option>`)}</select>
      <label class="sup-dl">Regular ${rawHtml(dateFieldHtml('id="supReg" aria-label="Regular support ends"', ''))}</label>
      <label class="sup-dl">Security ${rawHtml(dateFieldHtml('id="supSecEnd" aria-label="Security updates end (optional)"', ''))}</label>
      <button id="supAdd">Add</button></div>` : ''}</div>`;
  const a = $('#supAll'); if (a) a.onclick = () => { showAll = !showAll; renderSetSupport(); };
  if (!admin) return;
  const mine = () => (Array.isArray(st.support) ? st.support : []).map(plain);
  /* A date changed: the row is saved here, or leaves the setting when it is Microsoft's again. */
  root.querySelectorAll('input[data-supkey]').forEach(i => i.onchange = () => {
    const el = /** @type {HTMLInputElement} */ (i), k = el.dataset.supkey, f = el.dataset.supf;
    const row = all.find(r => r.key === k); if (!row) return;
    const v = dateValue(el);
    if (f === 'regular' && !DAY.test(v)){ toast('The regular support needs a date.'); redraw(); return; }
    const next = { ...plain(row), [f]: v };
    if (next.security && next.security < next.regular){ toast('Security updates end on or after the regular support.'); redraw(); return; }
    const b = builtinOf(k), list = mine().filter(r => supportKey(r) !== k);
    if (!b || b.regular !== next.regular || (b.security || '') !== next.security) list.push(next);
    save(list, '');
  });
  root.querySelectorAll('[data-supreset]').forEach(b => b.onclick = () => save(mine().filter(r => supportKey(r) !== b.dataset.supreset), "Microsoft's dates again"));
  root.querySelectorAll('[data-supdel]').forEach(b => b.onclick = () => save(mine().filter(r => supportKey(r) !== b.dataset.supdel), 'Deleted'));
  const add = () => {
    const r = { product: /** @type {HTMLSelectElement} */ ($('#supProd')).value, version: /** @type {HTMLInputElement} */ ($('#supVer')).value.trim(),
      edition: /** @type {HTMLSelectElement} */ ($('#supEd')).value, regular: dateValue($('#supReg')), security: dateValue($('#supSecEnd')) };
    if (!r.version){ toast('Write the version.'); return; }
    if (!DAY.test(r.regular)){ toast('Give the day its regular support ends.'); return; }
    if (r.security && r.security < r.regular){ toast('Security updates end on or after the regular support.'); return; }
    if (all.some(x => x.key === supportKey(r))){ toast(`${SUPPORT_PRODUCTS[r.product]} ${r.version} is already listed: change its dates in the table.`); return; }
    save([...mine(), r], `Added ${SUPPORT_PRODUCTS[r.product]} ${r.version}`);
  };
  $('#supAdd').onclick = add;
  $('#supVer').onkeydown = e => { if (e.key === 'Enter'){ e.preventDefault(); add(); } };
}
