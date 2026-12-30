/* What changed in a device's software between two syncs of one source (Lansweeper's push, Intune's detected apps): the
   packages installed and removed, by name, and how many were updated. Each package keeps the day it was first seen
   (since); an update keeps that day. The first list a source sends for a device is where it starts (swBase): nothing is
   noted then, and its packages are dated that day ("there at the first scan"). When the other source takes over, its
   list starts afresh with one line: the two name packages their own way, so a comparison would only be noise. */

/** Local day as YYYY-MM-DD. */
export const dayOf = (now = new Date()) => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
const SRC_LABEL = { Lansweeper: 'Lansweeper', Intune: 'Intune' };
const key = p => String((p && p.name) || '').trim().toLowerCase();
const ver = p => String((p && p.version) || '').trim();
/* Names in a line: the first few, then how many more. */
const names = (list, max = 5) => list.slice(0, max).join(', ') + (list.length > max ? ` and ${list.length - max} more` : '');
const shown = p => p.version ? `${p.name} ${p.version}` : p.name;

/* The changes from prev to next (both [{name, version}]): installed and removed packages, and updated ones (a name whose
   version changed). A name present more than once (two versions side by side) is compared by its versions. */
export function diffSoftware(prev, next) {
  const group = list => { const m = new Map(); for (const p of list || []) { const k = key(p); if (!k) continue; (m.get(k) || m.set(k, []).get(k)).push(p); } return m; };
  const a = group(prev), b = group(next);
  const added = [], removed = [], updated = [];
  for (const [k, now] of b) {
    const was = a.get(k);
    if (!was) { added.push(...now); continue; }
    const wasV = new Set(was.map(ver)), nowV = new Set(now.map(ver));
    const gone = was.filter(p => !nowV.has(ver(p))), come = now.filter(p => !wasV.has(ver(p)));
    /* As many updated as versions went and came; what is left over was installed or removed beside them. */
    const pairs = Math.min(gone.length, come.length);
    for (let i = 0; i < pairs; i++) updated.push({ name: come[i].name, from: ver(gone[i]), to: ver(come[i]) });
    added.push(...come.slice(pairs)); removed.push(...gone.slice(pairs));
  }
  for (const [k, was] of a) if (!b.has(k)) removed.push(...was);
  return { added, removed, updated };
}

/* The history line for a diff, or '' when nothing changed. As the syncs' other lines: the source first. */
export function changeLine(src, d) {
  const parts = [];
  if (d.added.length) parts.push(`installed ${names(d.added.map(shown))}`);
  if (d.removed.length) parts.push(`removed ${names(d.removed.map(shown))}`);
  if (d.updated.length) parts.push(d.updated.length === 1 ? `updated ${d.updated[0].name} ${d.updated[0].from || '?'} → ${d.updated[0].to || '?'}` : `updated ${names(d.updated.map(u => u.name))}`);
  return parts.length ? `${SRC_LABEL[src] || src}: software ${parts.join(' · ')}` : '';
}
/* A software line of a sync, as changeLine writes it (and the first wording, "Software (Lansweeper): …"). */
export const isSoftwareLine = msg => /^(?:(?:Lansweeper|Intune): software |Software \((?:Lansweeper|Intune)\): |Software now from )/.test(String(msg || ''));
/* Software lines kept per device: the newest; older ones go first, so they never push out the rest of its history. */
export const SOFTWARE_LINES_KEEP = 50;

/* Puts a source's new packages (fresh: [{name, version}]) on device o as its software of that source, keeping software
   of other sources the caller keeps (kept), dating each package and noting the change in the history. Returns whether
   the device changed. at: the history's time stamp; now: the day packages are dated. */
export function putSoftware(s, o, src, fresh, kept, at, now = new Date()) {
  const day = dayOf(now);
  const prev = (o.software || []).filter(p => p && p.src === src);
  /* A source that sends no packages for a device that has some is a scan that did not get them: nothing changes, so
     one failed scan neither notes everything removed and installed again nor loses the days. */
  if (!fresh.length && prev.length) return false;
  let base = o.swBase && o.swBase.src === src ? o.swBase : null;
  const switched = !base && o.swBase && o.swBase.src && o.swBase.src !== src && (o.software || []).some(p => p && p.src === o.swBase.src);
  /* Software of this source from before days were kept: it starts today, and today's changes are noted. */
  const upgraded = !base && !switched && prev.length > 0;
  const startDay = base ? base.at : day;
  const lines = [];   /* [msg, sw?] */
  let added = new Set();
  if (base || upgraded) {
    const d = diffSoftware(prev, fresh);
    /* A package removed by hand since the last sync that the source still reports was never gone: no "installed". */
    const byHand = handRemoved(s, o);
    d.added = d.added.filter(p => !byHand.has(key(p)));
    added = new Set(d.added);
    const line = changeLine(src, d);
    if (line) lines.push([line, swOf(d)]);
  } else if (switched && fresh.length) {
    lines.push([`Software now from ${SRC_LABEL[src] || src} (${fresh.length} ${fresh.length === 1 ? 'package' : 'packages'}), no longer from ${SRC_LABEL[o.swBase.src] || o.swBase.src}`]);
  }
  /* The day each name was first seen: the earliest of its packages before, so an update keeps it. */
  const since = new Map();
  if (base) for (const p of prev) { const k = key(p), d = p.since || base.at; if (!since.has(k) || d < since.get(k)) since.set(k, d); }
  /* Only a package that came after the first list carries its day: the rest are dated by swBase, kept once per device
     (thousands of devices with a hundred packages each stay small). */
  const pkgs = fresh.map(p => {
    const d = added.has(p) ? day : base ? (since.get(key(p)) || day) : startDay;
    return d !== startDay || added.has(p) ? { name: p.name, version: p.version, src, since: d } : { name: p.name, version: p.version, src };
  });
  const next = [...kept, ...pkgs];
  const newBase = fresh.length && !base ? { src, at: day } : null;
  if (JSON.stringify(next) === JSON.stringify(o.software || []) && !newBase) return false;
  if (newBase) o.swBase = newBase;
  if (lines.length) {
    const h = ((s.history ??= {})[o.id] ??= []);
    for (const [msg, sw] of lines) h.unshift(sw ? { t: at, msg, sw } : { t: at, msg });
    let n = 0;
    for (let i = 0; i < h.length; i++) if (isSoftwareLine(h[i] && h[i].msg) && ++n > SOFTWARE_LINES_KEEP) h.splice(i--, 1);
  }
  if (next.length) o.software = next; else delete o.software;
  return true;
}
/* The packages of a diff, whole, kept with its history line for Software → Recent changes (the line itself names only
   the first few): [name, version] installed and removed, [name, from, to] updated; at most SW_KEEP of each. */
export const SW_KEEP = 100;
const cut = (v, n) => String(v || '').slice(0, n);
export const swOf = d => ({
  a: d.added.slice(0, SW_KEEP).map(p => [cut(p.name, 200), cut(p.version, 100)]),
  r: d.removed.slice(0, SW_KEEP).map(p => [cut(p.name, 200), cut(p.version, 100)]),
  u: d.updated.slice(0, SW_KEEP).map(u => [cut(u.name, 200), cut(u.from, 100), cut(u.to, 100)]),
});
/* The names removed by hand on the device page since the source's last software line. */
function handRemoved(s, o) {
  const out = new Set();
  for (const h of (s.history || {})[o.id] || []) {
    const msg = (h && h.msg) || '';
    if (isSoftwareLine(msg)) break;
    const m = /^Software removed: (.+)$/.exec(msg); if (m) out.add(m[1].trim().toLowerCase());
  }
  return out;
}
