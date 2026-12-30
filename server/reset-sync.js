/* Reset from sync, for one device: everything set by hand on it gives way to what the syncs report, as if the device
   had just been synced for the first time. Its fields take the values the sources last reported (each source as the
   field's order and mode let it), its type and Kind what the type rules make of it, and no field stays fixed to a
   source or kept as typed. A field no source reports keeps its value: a sync would not touch it either. */
import { ORDER_FIELDS, SYNC_FIELD_LABEL, syncedValues } from '../public/js/sync-map.js';
import { KNOWN_TYPES, normalizeVirtual } from './state.js';
import { osType, roleOf, typeFor, stamp } from './feed.js';
import { graphType } from './graph.js';
import { adType } from './ldap-sync.js';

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
  const type = syncType(s, next);
  if (type && type !== o.type) out.push({ k: 'type', label: 'Type', from: o.type, to: type, src: o.feed ? 'ls' : o.graph && o.graph.added ? 'graph' : 'ad' });
  /* The Kind the rules give (from Lansweeper's record) or a host that runs it: a device just synced has no other. */
  const T = type || o.type;
  const kind = !['server', 'pc'].includes(T) ? '' : kindOf(s, { ...next, type: T });
  if (kind !== (o.kind || '')) out.push({ k: 'kind', label: 'Kind', from: o.kind || '', to: kind, src: 'rules' });
  return out;
}

/* The type the syncs give it: Lansweeper's record through the type rules, or for a device added from Graph its platform,
   model and name (a laptop by Intune's chassis is not kept on the device). '' when no source gives one. */
export function syncType(s, o) {
  if (o.type === 'rack') return '';
  let t = '';
  if (o.feed && o.feed.sys === 'Lansweeper') t = typeFor(s, o.feed.assetType, o.model, roleOf(o.feed.role, o.os), o.name, o.feed.chassis);
  else if (o.graph && o.graph.added) t = graphType(s, { platform: /windows/i.test(o.os || '') ? 'Windows' : '', os: o.os, model: o.model, name: o.name, chassis: '' });
  /* One added from Active Directory: its name and operating system, as when it was added. */
  else if (o.inAd || o.ad) t = adType(s, { name: o.name, os: o.os });
  /* What its operating system says, as a sync does (feed.js typesByOs): a PC with Windows Server is a server, Other
     with Windows a PC. */
  if (t === 'pc' || t === 'other') t = osType(o, t, s) || t;
  /* Without Lansweeper, no rule matching says nothing: the type stays. */
  if (!o.feed && t === 'other') t = '';
  /* The rules' "virtual" is a server or PC whose Kind says so (Windows' workstation role, or a PC already, is a PC). */
  if (t === 'vm') t = (o.feed && o.feed.role === 'workstation') || o.type === 'pc' ? 'pc' : 'server';
  /* Intune's laptop chassis made it a notebook (graph.js notebooksFromGraph); it is not kept, so a notebook stays one. */
  if (o.graph && !(o.feed && o.feed.chassis) && o.type === 'notebook' && t === 'pc') t = 'notebook';
  return t && (KNOWN_TYPES.includes(t) || (s.types || {})[t]) ? t : '';
}
/* The Kind the type rules give a synced server or PC (virtual machine, hypervisor host, physical), as after a sync. */
function kindOf(s, o) {
  /* One a host runs (Lansweeper's host scan, or linked so) is a virtual machine. */
  if (hosted(s, o.id)) return 'vm';
  const x = { ...o, kind: undefined, kindHand: undefined };
  normalizeVirtual({ ...s, objs: [x], history: {} }, { rules: true });
  return x.kind || '';
}

const hosted = (s, id) => (s.rels || []).some(r => r && r.kind === 'hosted' && r.from === id);
const KIND_WORD = { vm: 'virtual machine', host: 'hypervisor host', physical: 'physical' };
/* For the history: labels, not ids; and no word "Kind", which is how a sync finds who set it last. */
const said = (s, x) => x.k === 'type' ? `type ${(s.types || {})[x.to] && s.types[x.to].label || x.to}` : x.k === 'kind' ? (x.to ? KIND_WORD[x.to] || x.to : 'no machine kind') : `${x.label}: ${x.to || '(empty)'}`;

/* Applies the plan to o (in s), with a line in its history. Returns how many changed. */
export function resetFromSync(s, o, who, at = stamp(new Date())) {
  const plan = resetPlan(s, o);
  for (const x of plan) {
    if (x.k === 'type') { o.type = x.to; continue; }
    if (x.k === 'kind') { if (x.to) o.kind = x.to; else delete o.kind; continue; }
    if (!x.unmark) { o[x.k] = x.to; (o.src ??= {})[x.k] = x.src; }
  }
  delete o.pick; delete o.kindHand; delete o.handAt;
  if (o.src) for (const [k, v] of Object.entries(o.src)) if (v === 'hand') delete o.src[k];
  const list = plan.filter(x => !x.unmark).map(x => said(s, x));
  const h = ((s.history ??= {})[o.id] ??= []);
  h.unshift({ t: at, msg: `Reset from sync by ${who}${list.length ? ': ' + list.join(', ') : ': no value changed, nothing kept by hand any more'}` });
  /* A virtual machine by the type rules is noted as theirs, so a later sync may take it off when they change. */
  if (o.kind === 'vm' && o.feed && !hosted(s, o.id)) h.unshift({ t: at, msg: 'Kind set to Virtual machine (the type rules call it virtual, at a reset from sync)' });
  return plan.length;
}
