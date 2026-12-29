/* Reset from sync, for one device: everything set by hand on it gives way to what the syncs report, as if the device
   had just been synced for the first time. Its fields take the values the sources last reported (each source as the
   field's order and mode let it), its type and Kind what the type rules make of it, and no field stays fixed to a
   source or kept as typed. A field no source reports keeps its value: a sync would not touch it either. */
import { ORDER_FIELDS, SYNC_FIELD_LABEL, syncedValues } from '../public/js/sync-map.js';
import { KNOWN_TYPES, normalizeVirtual } from './state.js';
import { typeFor } from './feed.js';
import { graphType } from './graph.js';

/* Whether a device has a source to reset from: Lansweeper, Entra or Intune, or Active Directory. */
export const syncedDevice = o => !!(o && (o.feed || o.graph || o.inAd || o.ad));

/* What a reset would change on o: [{ k, label, from, to, src }], the fields and then type and Kind. Nothing is changed. */
export function resetPlan(s, o) {
  const clean = { ...o, pick: undefined, src: Object.fromEntries(Object.entries(o.src || {}).filter(([, v]) => v !== 'hand')) };
  const out = syncedValues(s, clean, ORDER_FIELDS).map(x => ({ ...x, label: SYNC_FIELD_LABEL[x.k] || x.k }));
  /* The fields kept as typed, or fixed to one source, that no source reports: they lose the mark, not the value. */
  const marked = Object.keys(o.pick || {}).concat(Object.entries(o.src || {}).filter(([, v]) => v === 'hand').map(([k]) => k));
  for (const k of new Set(marked)) if (!out.some(x => x.k === k)) out.push({ k, label: SYNC_FIELD_LABEL[k] || k, from: o[k] ?? '', to: o[k] ?? '', src: '', unmark: true });
  /* Type and Kind from the device as the reset leaves it (its new model, system). */
  const next = { ...o, ...Object.fromEntries(out.filter(x => !x.unmark).map(x => [x.k, x.to])) };
  const type = typeOf(s, next);
  if (type && type !== o.type) out.push({ k: 'type', label: 'Type', from: o.type, to: type, src: o.feed ? 'ls' : 'graph' });
  const T = type || o.type, kind = ['server', 'pc'].includes(T) ? kindOf(s, { ...next, type: T }) : '';
  if (kind !== (o.kind || '')) out.push({ k: 'kind', label: 'Kind', from: o.kind || '', to: kind, src: 'rules' });
  return out;
}

/* The type the syncs give it: Lansweeper's record through the type rules, or for a device added from Graph its platform,
   model and name (a laptop by Intune's chassis is not kept on the device). '' when no source gives one. */
function typeOf(s, o) {
  if (o.type === 'rack') return '';
  let t = '';
  if (o.feed && o.feed.sys === 'Lansweeper') t = typeFor(s, o.feed.assetType, o.model, o.feed.role, o.name, o.feed.chassis);
  else if (o.graph && o.graph.added) t = graphType(s, { platform: /windows/i.test(o.os || '') ? 'Windows' : '', os: o.os, model: o.model, name: o.name, chassis: '' });
  /* The rules' "virtual" is a server or PC whose Kind says so (Windows' workstation role, or a PC already, is a PC). */
  if (t === 'vm') t = (o.feed && o.feed.role === 'workstation') || o.type === 'pc' ? 'pc' : 'server';
  return t && (KNOWN_TYPES.includes(t) || (s.types || {})[t]) ? t : '';
}
/* The Kind the type rules give a synced server or PC (virtual machine, hypervisor host, physical), as after a sync. */
function kindOf(s, o) {
  /* One a host runs (Lansweeper's host scan, or linked so) is a virtual machine. */
  if ((s.rels || []).some(r => r && r.kind === 'hosted' && r.from === o.id)) return 'vm';
  const x = { ...o, kind: undefined, kindHand: undefined };
  normalizeVirtual({ ...s, objs: [x], history: {} }, { rules: true });
  return x.kind || '';
}

/* Applies the plan to o (in s), with a line in its history. Returns how many changed. */
export function resetFromSync(s, o, who, at) {
  const plan = resetPlan(s, o);
  for (const x of plan) {
    if (x.k === 'type') { o.type = x.to; continue; }
    if (x.k === 'kind') { if (x.to) o.kind = x.to; else delete o.kind; continue; }
    if (!x.unmark) { o[x.k] = x.to; (o.src ??= {})[x.k] = x.src; }
  }
  delete o.pick; delete o.kindHand; delete o.handAt;
  if (o.src) for (const [k, v] of Object.entries(o.src)) if (v === 'hand') delete o.src[k];
  const said = plan.filter(x => !x.unmark).map(x => `${x.label}: ${x.to || '(empty)'}`);
  ((s.history ??= {})[o.id] ??= []).unshift({ t: at, msg: `Reset from sync by ${who}${said.length ? ': ' + said.join(', ') : ': no value changed, nothing kept by hand any more'}` });
  return plan.length;
}
