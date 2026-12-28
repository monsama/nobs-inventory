/* Edited on a device's page: the fields changed by hand since the last sync are marked at their label (a dot, and what
   changed, by whom and when, on hover), from the device's history lines that name their field (h.f). The rest of what
   was done by hand (a link, a photo) is in its history. */
import { HISTORY, SYNC, stampTime } from './01-core.js';

/** The fields of o changed by hand since the last sync, each with its newest history line. @returns {Map<string, any>} */
export function editedFields(o){
  const out = new Map();
  if (!o || !o.handAt || !(Date.parse(o.handAt) > SYNC.time)) return out;
  const since = (SYNC.time || 0) - 60000;
  for (const h of HISTORY[o.id] || []) {
    if (!h || !h.f || !/ by [^ ]/.test(h.msg || '') || out.has(h.f)) continue;
    if ((stampTime(h.t) || 0) < since) continue;
    out.set(h.f, h);
  }
  return out;
}
/** Marks them on the page drawn for o (again: the marks of an earlier draw go first). @param {any} o */
export function markEditedFields(o){
  const view = document.getElementById('view'); if (!view || !o) return;
  view.querySelectorAll('label.lbl-edited').forEach(l => { l.classList.remove('lbl-edited'); l.removeAttribute('title'); });
  for (const [k, h] of editedFields(o)) {
    const l = /** @type {HTMLElement|null} */ (view.querySelector(`label[for="f_${CSS.escape(o.id)}_${CSS.escape(k)}"]`));
    if (!l) continue;
    l.classList.add('lbl-edited');
    l.title = `Edited by hand since the last sync: ${String(h.msg).replace(/ · kept from the syncs$/, '')} (${h.t})`;
  }
}
