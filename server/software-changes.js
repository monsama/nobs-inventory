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

/* The history line for a diff, or '' when nothing changed. */
export function changeLine(src, d) {
  const parts = [];
  if (d.added.length) parts.push(`installed ${names(d.added.map(shown))}`);
  if (d.removed.length) parts.push(`removed ${names(d.removed.map(shown))}`);
  if (d.updated.length) parts.push(d.updated.length === 1 ? `updated ${d.updated[0].name} ${d.updated[0].from || '?'} → ${d.updated[0].to || '?'}` : `${d.updated.length} updated`);
  return parts.length ? `Software (${SRC_LABEL[src] || src}): ${parts.join(' · ')}` : '';
}

/* Puts a source's new packages (fresh: [{name, version}]) on device o as its software of that source, keeping software
   of other sources the caller keeps (kept), dating each package and noting the change in the history. Returns whether
   the software changed. at: the history's time stamp; now: the day packages are dated. */
export function putSoftware(s, o, src, fresh, kept, at, now = new Date()) {
  const day = dayOf(now);
  const prev = (o.software || []).filter(p => p && p.src === src);
  const base = o.swBase && o.swBase.src === src ? o.swBase : null;
  /* The day each name was first seen: the earliest of its packages before, so an update keeps it. */
  const since = new Map();
  for (const p of prev) { const k = key(p), d = p.since || (base && base.at) || ''; if (d && (!since.has(k) || d < since.get(k))) since.set(k, d); }
  /* Only a package that came after the first list carries its day: the rest are dated by swBase, kept once per device
     (thousands of devices with a hundred packages each stay small). */
  const startDay = base ? base.at : day;
  const pkgs = fresh.map(p => { const d = base ? (since.get(key(p)) || day) : day; return d && d !== startDay ? { name: p.name, version: p.version, src, since: d } : { name: p.name, version: p.version, src }; });
  const next = [...kept, ...pkgs];
  if (JSON.stringify(next) === JSON.stringify(o.software || [])) return false;
  const h = ((s.history ??= {})[o.id] ??= []);
  if (!base) {
    /* Where the list starts. A switch from the other source says so, once; a first list (or software from before
       dates were kept) says nothing. */
    const had = o.swBase && o.swBase.src && o.swBase.src !== src && (o.software || []).some(p => p && p.src === o.swBase.src);
    if (had && fresh.length) h.unshift({ t: at, msg: `Software now from ${SRC_LABEL[src] || src} (${fresh.length} ${fresh.length === 1 ? 'package' : 'packages'}), no longer from ${SRC_LABEL[o.swBase.src] || o.swBase.src}` });
    if (fresh.length) o.swBase = { src, at: day };
  } else {
    const line = changeLine(src, diffSoftware(prev, fresh));
    if (line) h.unshift({ t: at, msg: line });
  }
  if (next.length) o.software = next; else delete o.software;
  return true;
}
