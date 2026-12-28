/* Devices dragged onto another type: a row's type icon (List, Table) is the handle; dropped on a type of the filters on
   the left, the device takes that type, and with it every device ticked when the one dragged is among them. Each must
   fit the new type as on its page (typeChangeProblem); those that do not stay as they are and are named. One Undo. */
import { TYPES, byId, evEl, restoreSnapshot, snapshot, st, toast, toastUndo } from './01-core.js';
import { setType, typeChangeProblem } from './03-object-modals.js';
import { isAdmin, who } from './04-settings.js';
import { queueServerSave, render } from './07-render.js';

const MIME = 'application/x-ni-devices';
let dragging = null;
/* The devices that go: the ticked ones when the one dragged is ticked, else that one. */
const idsFor = id => st.bulk && st.bulk.has(id) && st.bulk.size > 1 ? [...st.bulk] : [id];
/* The type a drop on el gives, or '' (All devices, Only registered, a Kind under Server are no type of their own). */
const typeOf = el => { const b = el && el.closest && el.closest('#typeList [data-type]'); const t = b && b.dataset.type; return t && TYPES[t] ? t : ''; };

document.addEventListener('dragstart', e => {
  const h = evEl(e).closest && evEl(e).closest('[data-dragid]');
  if (!h || !isAdmin() || !e.dataTransfer) return;
  dragging = idsFor(/** @type {HTMLElement} */ (h).dataset.dragid);
  e.dataTransfer.setData(MIME, JSON.stringify(dragging));
  e.dataTransfer.setData('text/plain', dragging.map(id => (byId(id) || {}).name).filter(Boolean).join(', '));
  e.dataTransfer.effectAllowed = 'move';
  /* What is carried, said on the image that follows the pointer. */
  const tag = document.createElement('div'); tag.className = 'drag-tag'; tag.textContent = dragging.length === 1 ? (byId(dragging[0]) || {}).name || '1 device' : `${dragging.length} devices`;
  document.body.append(tag); e.dataTransfer.setDragImage(tag, 10, 10); setTimeout(() => tag.remove(), 0);
  document.body.classList.add('dragging-devices');
});
document.addEventListener('dragend', () => { dragging = null; document.body.classList.remove('dragging-devices'); document.querySelectorAll('#typeList .drop-on').forEach(x => x.classList.remove('drop-on')); });
document.addEventListener('dragover', e => {
  if (!dragging) return;
  const t = typeOf(evEl(e)), b = evEl(e).closest && evEl(e).closest('#typeList [data-type]');
  document.querySelectorAll('#typeList .drop-on').forEach(x => { if (x !== b) x.classList.remove('drop-on'); });
  if (!t) return;
  e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
  if (b) b.classList.add('drop-on');
});
document.addEventListener('drop', e => {
  if (!dragging) return;
  const t = typeOf(evEl(e)); if (!t) return;
  e.preventDefault();
  const ids = dragging; dragging = null; document.body.classList.remove('dragging-devices');
  document.querySelectorAll('#typeList .drop-on').forEach(x => x.classList.remove('drop-on'));
  changeTypes(ids, t);
  /* The ticks of the devices moved go with the drop: they are done (and mostly gone from the list shown). One that could
     not take the type keeps its tick. */
  if (st.bulk) { const before = st.bulk.size; for (const id of ids) if ((byId(id) || {}).type === t) st.bulk.delete(id); if (st.bulk.size !== before) render(); }
  /* Text the drag selected on its way stays unselected. */
  window.getSelection()?.removeAllRanges();
});

/* Gives the devices ids the type t; returns how many changed. */
export function changeTypes(ids, t){
  const list = ids.map(byId).filter(o => o && o.type !== t && !o.review), label = TYPES[t].label;
  if (!list.length){ toast(ids.length === 1 ? `It is a ${label} already.` : `They are ${label} already.`); return 0; }
  const why = new Map(list.map(o => [o, typeChangeProblem(o, t)]));
  const go = list.filter(o => !why.get(o)), kept = list.filter(o => why.get(o));
  if (!go.length){ toast(kept.length === 1 ? why.get(kept[0]) : `None of them can become a ${label}: ${why.get(kept[0])}`, 'err'); return 0; }
  const snap = snapshot(go);
  for (const o of go) setType(o, t);
  queueServerSave(); render();
  const said = `${go.length === 1 ? go[0].name + ' is' : go.length + ' devices are'} ${/^[aeiou]/i.test(label) ? 'an' : 'a'} ${label} now`
    + (kept.length ? `; ${kept.length === 1 ? kept[0].name + ' stays as it is' : kept.length + ' stay as they are'} (${why.get(kept[0]).replace(/\.$/, '')})` : '');
  toastUndo(said, () => { restoreSnapshot(snap, `Type change undone by ${who()}`); queueServerSave(); render(); });
  return go.length;
}
