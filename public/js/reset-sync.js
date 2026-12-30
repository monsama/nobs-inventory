/* Reset from sync, on a device's page (its ⋯ menu): what the syncs would set, field by field, and then it is done. Every
   value set by hand gives way to the sources' values, the type and Kind to what the type rules make of the device, and no
   field stays kept as typed or fixed to one source. A field no source reports keeps its value (it loses only the mark). */
import { modal, closeModal } from './19-modal.js';
import { flushSave, reloadFromServer } from './07-render.js';
import { TYPES, toast } from './01-core.js';
import { SOURCE_LABEL } from './sync-map.js';
import { html } from './html.js';

const KIND = { vm: 'Virtual machine', host: 'Hypervisor host', physical: 'Physical', '': 'None' };
const shown = (k, v) => k === 'type' ? (TYPES[v] ? TYPES[v].label : v) : k === 'kind' ? (KIND[v] || v) : (v === '' || v == null ? '-' : String(v));
const from = src => src === 'rules' ? 'Type rules' : SOURCE_LABEL[src] || src || '';

/** @param {any} o */
export async function resetSyncModal(o){
  await flushSave();
  const ask = async apply => {
    const r = await fetch(`api/objs/${encodeURIComponent(o.id)}/reset-sync`, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ apply }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { toast(j.error || 'Could not reset this device.'); return null; }
    return j;
  };
  const j = await ask(false); if (!j) return;
  const list = /** @type {any[]} */ (j.changes || []), same = x => !x.unmark && x.k !== 'type' && x.k !== 'kind' && String(x.to ?? '') === String(x.from ?? '');
  /* A field whose value stays and only its source changes (set by hand to what the source says) is no change to show. */
  const set = list.filter(x => !x.unmark && !same(x)), kept = list.filter(x => x.unmark), held = list.filter(same);
  modal(html`<div class="mh">Reset ${o.name} from sync</div>
    <div class="mb">${list.length ? html`
      ${set.length ? html`<p class="note">These take the value the syncs report, as if the device had just been synced:</p>
      <div style="overflow:auto;max-height:46vh"><table class="grid mini rs-tbl"><thead><tr><th>Field</th><th>Now</th><th>Becomes</th><th>From</th></tr></thead><tbody>
        ${set.map(x => html`<tr><td>${x.label}</td><td class="muted">${shown(x.k, x.from)}</td><td><b>${shown(x.k, x.to)}</b></td><td class="muted">${from(x.src)}</td></tr>`)}
      </tbody></table></div>` : ''}
      ${!set.length ? html`<p class="note">No value changes.</p>` : ''}
      ${held.length ? html`<p class="note">${held.map(x => `${x.label} (${from(x.src)})`).join(', ')} ${held.length === 1 ? 'keeps its value, which' : 'keep their values, which'} the ${held.length === 1 && held.every(x => x.src === held[0].src) ? 'source reports' : 'sources report'} as well: from now on the syncs keep ${held.length === 1 ? 'it' : 'them'} up to date.</p>` : ''}
      ${kept.length ? html`<p class="note">No source reports ${kept.map(x => x.label).join(', ')}: ${kept.length === 1 ? 'it keeps its value' : 'they keep their values'}, and the next sync may fill ${kept.length === 1 ? 'it' : 'them'}.</p>` : ''}
      <p class="note">Values set by hand and sources picked for a field are cleared. A backup is made first, and the device's history lists what changed.</p>`
      : html`<p class="note">Nothing set by hand on this device: it already shows what the syncs report.</p>`}</div>
    <div class="mf"><button id="rsCancel">${list.length ? 'Cancel' : 'Close'}</button>${list.length ? html`<button id="rsOk" class="primary">Reset from sync</button>` : ''}</div>`, list.length ? 'wide' : '');
  /** @type {HTMLElement} */ (document.getElementById('rsCancel')).onclick = closeModal;
  const ok = document.getElementById('rsOk');
  if (ok) ok.onclick = async () => {
    const cancel = /** @type {HTMLButtonElement} */ (document.getElementById('rsCancel')), b = /** @type {HTMLButtonElement} */ (ok);
    b.disabled = cancel.disabled = true; b.textContent = 'Resetting…';
    const k = await ask(true); if (!k) { b.disabled = cancel.disabled = false; b.textContent = 'Reset from sync'; return; }
    closeModal(); await reloadFromServer();
    toast(set.length ? `${o.name}: ${set.length} ${set.length === 1 ? 'value' : 'values'} reset from sync (a backup is in Settings › Backups)` : `${o.name}: the syncs keep its values up to date again`);
  };
}
