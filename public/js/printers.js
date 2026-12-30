/* The printers set up on a computer, as Lansweeper scans them: which are real printers (by USB, on the network, shared
   by a print server) and which are not (Print to PDF, XPS, OneNote, Fax, a printer redirected by Remote Desktop).
   Shared by the server (which keeps only the real ones) and the page (which matches them to printer devices). No
   browser code here. */

/* Printers that only make files or send elsewhere, by name or by port. */
const VIRTUAL_NAME = /print to pdf|microsoft xps|xps document|onenote|\bfax\b|send to|adobe pdf|pdfcreator|cutepdf|pdf24|bullzip|foxit (reader )?pdf|nitro pdf|snagit|webex document|redirected\b/i;
const VIRTUAL_PORT = /^(portprompt:|nul:?|file:|xpsport:|shrfax:|ts\d+|tsclient|ne\d+:|pdf|onenote|.*\.pdf$|.*\.xps$)/i;
const IPV4 = /(?:^|[^\d])((?:25[0-5]|2[0-4]\d|1?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3})(?![\d])/;

/* What a printer on a computer is: { kind, ip, host, share } or null when it is no real printer.
   kind: 'usb' (by cable on this computer), 'ip' (on the network, by its address), 'share' (through a print server,
   \\server\name), 'net' (on the network by a name or WSD, no address known). */
export function printerKind(name, port){
  const n = String(name || '').trim(), p = String(port || '').trim();
  if (!n || VIRTUAL_NAME.test(n) || VIRTUAL_PORT.test(p)) return null;
  const unc = /^\\\\([^\\\s]+)\\(.+)$/.exec(n) || /^\\\\([^\\\s]+)\\(.+)$/.exec(p);
  if (unc) return { kind: 'share', host: unc[1].toLowerCase(), share: unc[2] };
  if (/^(usb|dot4)/i.test(p)) return { kind: 'usb' };
  const ip = IPV4.exec(p);
  if (ip) return { kind: 'ip', ip: ip[1] };
  if (/^(lpt|com)\d+:?$/i.test(p)) return { kind: 'usb' };   /* a printer by cable on an old port: local all the same */
  if (/^wsd/i.test(p)) return { kind: 'net' };
  /* A standard TCP/IP port named by its host (printer-2og.corp.example, or a name with the address left out). */
  if (p) return { kind: 'net', host: p.replace(/_\d+$/, '').toLowerCase() };
  return null;
}

/* The real printers of a list as Lansweeper sends them ({ name, port, driver, location, comment, shareName }), each with its kind,
   at most 50, no two the same. */
/* A text a push sends: a string or a number, trimmed and cut; anything else (an object, a list) is none. */
const txt = v => typeof v === 'string' || typeof v === 'number' ? String(v).trim().slice(0, 200) : '';
export function realPrinters(list){
  const out = [], seen = new Set();
  for (const x of Array.isArray(list) ? list : []) {
    if (!x || typeof x !== 'object') continue;
    const name = txt(x.name), port = txt(x.port);
    const k = printerKind(name, port);
    if (!k) continue;
    const key = (name + '|' + port).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const driver = txt(x.driver), location = txt(x.location), comment = txt(x.comment), shareName = txt(x.shareName);
    out.push({ name, port, ...k, ...(driver ? { driver } : {}), ...(location ? { location } : {}), ...(comment ? { comment } : {}), ...(shareName && k.kind !== 'share' ? { shareName } : {}) });
    if (out.length >= 50) break;
  }
  return out;
}

/* A name as compared: lower case, without what Windows adds ("(WSD)", "(Copy 1)", "(redirected 2)") and without
   separators, so "Floor 2 Colour" is "floor2colour" wherever it is written. */
export const printerKey = s => String(s || '').trim().replace(/\s*\((wsd|copy \d+|redirected[^)]*|\d+)\)\s*$/i, '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const low = s => String(s || '').trim().toLowerCase();
const shortOf = s => low(s).split('.')[0];

/* The key a print queue is linked to its printer by: the print server and the queue's name as compared
   ("printsrv\mfpspedition"), so the queue on the server, the same queue shared to the computers (\\printsrv\MFP
   Spedition) and its entry in AD are one, and a queue of the same name on another server is another. The server is the
   share's host, the server AD names (p.server), or the computer the printer is set up on (pc). A link kept before
   0.9.210 is the name alone, and still links any queue of that name that nothing else finds. */
export const queueKey = (p, pc = null) => {
  const name = printerKey(p && (p.kind === 'share' ? p.share : p.name));
  if (!name) return '';
  const srv = shortOf(p.kind === 'share' ? p.host : (p.server || (pc && pc.name)));
  return srv ? `${srv}\\${name}` : name;
};
/* A queue by its server and exact name, as Windows has it ("printsrv\\kyocera floor 3 (copy 1)"): which queue on a
   print server it is, for the list of queues and for a share's port. (queueKey compares names loosely, for links.) */
export const exactQueueKey = (p, pc = null) => {
  const name = low(p && (p.kind === 'share' ? p.share : p.name));
  if (!name) return '';
  const srv = shortOf(p.kind === 'share' ? p.host : (p.server || (pc && pc.name)));
  return `${srv}\\${name}`;
};
/* The print server's queue a share (or a queue on the server) is: by its exact name, else by its name as compared
   when that is one queue only. null when none. ix: printerIndex. */
export const serverQueueOf = (p, pc, ix) => ix.srvExact.get(exactQueueKey(p, pc)) || ix.srvLoose.get(queueKey(p, pc)) || null;
const nameOfKey = k => String(k).includes('\\') ? String(k).slice(String(k).indexOf('\\') + 1) : String(k);
/* Whether a link kept on a printer (o.queues) is this queue's. */
export const linksQueue = (keys, k) => !!k && Array.isArray(keys) && (keys.includes(k) || keys.some(x => !String(x).includes('\\') && x === nameOfKey(k)));

/* The AD queue of printer o: the one the AD sync put on it (o.adQueue), else one linked to it by hand since, from the
   queues AD has (s.adPrintQueues), so its location shows before the next sync. */
export function adQueueOf(o, adQueues = []){
  if (o && o.adQueue) return o.adQueue;
  const keys = o && Array.isArray(o.queues) ? o.queues : [];
  const q = keys.length ? (Array.isArray(adQueues) ? adQueues : []).find(x => x && x.location && linksQueue(keys, queueKey({ name: x.name, server: x.server }))) : null;
  return q ? { name: q.name, ...(q.server ? { server: q.server } : {}), location: q.location } : null;
}

/* What a whole list of printers is matched against, built once: the printers (by address, name, host name, model and
   the queues linked to them), the other devices by name (a print server a share goes through) and what is attached
   to each computer. Built for each call of printerMatch otherwise, which for a list of thousands is slow. */
export function printerIndex(objs, rels, adQueues = []){
  const ix = { live: [], byIp: new Map(), byName: new Map(), byHost: new Map(), byModel: new Map(), links: new Map(), legacy: new Map(), hosts: new Map(), attached: new Map(), srvExact: new Map(), srvLoose: new Map() };
  const add = (m, k, o) => { if (!k) return; const l = m.get(k); if (l) { if (!l.includes(o)) l.push(o); } else m.set(k, [o]); };
  for (const o of objs) {
    /* Pending and merged-in records are not in the inventory (the page has them apart): only its devices count. */
    if (!o || o.status === 'retired' || o.review) continue;
    if (o.type !== 'printer') { if (o.name) { if (!ix.hosts.has(low(o.name))) ix.hosts.set(low(o.name), o); if (!ix.hosts.has(shortOf(o.name))) ix.hosts.set(shortOf(o.name), o); } continue; }
    ix.live.push(o);
    for (const ip of [o.ip, ...(o.nics || []).map(n => n && n.ip)]) if (ip && !ix.byIp.has(ip)) ix.byIp.set(ip, o);
    add(ix.byName, printerKey(o.name), o);
    if (o.name) { if (!ix.byHost.has(low(o.name))) ix.byHost.set(low(o.name), o); if (!ix.byHost.has(shortOf(o.name))) ix.byHost.set(shortOf(o.name), o); }
    if (o.model) add(ix.byModel, low(o.model), o);
    for (const k of Array.isArray(o.queues) ? o.queues : []) add(String(k).includes('\\') ? ix.links : ix.legacy, String(k), o);
  }
  for (const r of rels || []) if (r && r.kind === 'attached') { const s = ix.attached.get(r.to) || new Set(); s.add(r.from); ix.attached.set(r.to, s); }
  /* The print servers' queues by server and name, with the port they print to: a computer's share of one
     (\\server\name) is the printer at that port. From Lansweeper's scan of the server, else from AD. */
  /* By the exact name first ("Kyocera Floor 3 (Copy 1)" is another queue than "Kyocera Floor 3"); by the name as
     compared (printerKey) only where that names one port, so a share written a little differently is found too. */
  const portOf = p => p.kind === 'ip' ? p.ip : low(p.host);
  /* Under its name, and under the name it is shared by when that is another (\\\\server\\share is how the computers
     connect to it): AD's printShareName, Lansweeper's ShareName. The share names first: \\\\server\\F2 is the queue
     shared as F2, also where another queue is named F2 (Windows finds a share by its share name). */
  const all = [];
  for (const o of objs) if (o && o.status !== 'retired' && isServerPc(o) && Array.isArray(o.lsPrinters)) for (const p of o.lsPrinters) if (p && p.kind !== 'share' && p.kind !== 'usb') all.push([p, o]);
  for (const q of Array.isArray(adQueues) ? adQueues : []) { const p = adQueueEntry(q); if (p) all.push([p, null]); }
  const entries = all.filter(([p]) => p.kind === 'ip' || (p.kind === 'net' && p.host)).map(([p, pc]) => ({ p, pc, exact: exactQueueKey(p, pc) })).filter(e => e.exact);
  const put = (ex, lo, e) => {
    if (!ex) return;
    if (!ix.srvExact.has(ex)) ix.srvExact.set(ex, e);
    if (!ix.srvLoose.has(lo)) ix.srvLoose.set(lo, e);
    else { const had = ix.srvLoose.get(lo); if (had && had.exact !== e.exact && portOf(had.p) !== portOf(e.p)) ix.srvLoose.set(lo, null); }
  };
  for (const e of entries) {
    const srv = e.p.server || (e.pc && e.pc.name) || '', share = String(e.p.shareName || '').trim();
    if (share && srv) { const sp = { kind: 'share', host: srv, share }; put(exactQueueKey(sp), queueKey(sp), e); }
  }
  for (const e of entries) put(e.exact, queueKey(e.p, e.pc), e);
  return ix;
}

/* How a printer on a computer stands for a printer device of the inventory: { d, by, stale, via }.
   d: the printer device, or null. by: what found it ('address', 'host', 'cable', 'server' (a share, by the port of its
   queue on the print server), 'link', 'share', 'name', 'model').
   stale: { port, now } when the computer's port names an address the printer no longer has (it was found by its name).
   via: the print server a shared printer goes through, when it is a device of the inventory.
   What the port says for sure (its address, its host name, the cable) comes first; then a queue linked to a printer by
   hand (Devices, kept on the printer as o.queues); then the guesses (the name, the driver as the model).
   ix: printerIndex(objs, rels), built once for a list. */
export function printerMatch(p, pc, objs, rels, ix = printerIndex(objs, rels)){
  const one = list => list && list.length === 1 ? list[0] : null;
  const out = (d, by, more = {}) => ({ d: d || null, by: d ? by : '', stale: null, via: null, ...more, ...(d ? {} : { d: null }) });
  const via = p.kind === 'share' && p.host ? ix.hosts.get(low(p.host)) || ix.hosts.get(shortOf(p.host)) || null : null;
  /* For sure, by the port. */
  if (p.kind === 'ip') { const d = ix.byIp.get(p.ip); if (d) return out(d, 'address'); }
  if (p.kind === 'net' && p.host) { const d = ix.byHost.get(low(p.host)) || ix.byHost.get(shortOf(p.host)); if (d) return out(d, 'host'); }
  if (p.kind === 'usb' && pc) {
    const att = ix.attached.get(pc.id);
    const d = att ? ix.live.find(o => att.has(o.id) && (low(o.name) === low(p.name) || low(o.model) === low(p.driver) || low(o.model) === low(p.name))) : null;
    return out(d, 'cable');
  }
  /* A share of a print server's queue: the printer at the port of that queue on the server, for sure as well. */
  if (p.kind === 'share') {
    const e = serverQueueOf(p, pc, ix), sq = e && e.p;
    const d = sq ? (sq.kind === 'ip' ? ix.byIp.get(sq.ip) : ix.byHost.get(low(sq.host)) || ix.byHost.get(shortOf(sq.host))) : null;
    if (d) return out(d, 'server', { via });
  }
  /* Linked by hand: by its server and name, or by its name alone (a link kept before 0.9.210). */
  const k = queueKey(p, pc), linked = k ? one(ix.links.get(k)) || one(ix.legacy.get(nameOfKey(k))) : null;
  if (linked) return out(linked, 'link', { via });
  /* By its name (or the share's), only when one printer has it; then by its driver as the model, only when one has it. */
  const byName = (...names) => { for (const n of names.map(printerKey).filter(Boolean)) { const d = one(ix.byName.get(n)); if (d) return d; } return null; };
  if (p.kind === 'ip') {
    /* Not at that address: the printer may have moved. Found by its name, the port is stale. */
    const n = byName(p.name);
    return n ? out(n, 'name', { stale: n.ip && n.ip !== p.ip ? { port: p.ip, now: n.ip } : null }) : out(null, '');
  }
  if (p.kind === 'share') return out(byName(p.share, p.name), 'share', { via });
  if (p.kind === 'net') {
    /* A WSD port names no host: the printer by its name, else by its driver as the model. */
    const n = byName(p.name); if (n) return out(n, 'name');
    return out(p.driver ? one(ix.byModel.get(low(p.driver))) : null, 'model');
  }
  return out(null, '');
}
/* The printer device a printer on a computer stands for, or null (printerMatch without the details). */
export const printerDevice = (p, pc, objs, rels, ix) => printerMatch(p, pc, objs, rels, ix).d;

/* Whether a computer is a server: the queues on it are a print server's (as feed.js queueLocations and the AD sync
   take them), not a workstation's own. */
export const isServerPc = pc => !!pc && (pc.type === 'server' || /server/i.test(String(pc.os || '')));
/* Every print queue, one row each, for Devices → Print queues: { key, name, p, server, serverPc, d, by, via, users, src }.
   A print server's queue is one row, by its server and name (queueKey): as the server has it (its port), as the
   computers connect to it (\\server\name, each a user of it) and as AD lists it. A queue set up on a computer alone is
   one row of that computer; one at a printer's address on several computers is one row, by the address; a printer by
   cable is the computer's own. d and by: the printer device it stands for and what found it (printerMatch). src: where
   it was seen ('ls', the computers' printers as Lansweeper scans them; 'ad', the queues AD lists). */
export function queueRows(objs, rels, adQueues = [], ix = printerIndex(objs, rels, adQueues)){
  const rows = new Map();
  const row = (key, p, m, src) => {
    let r = rows.get(key);
    if (!r) rows.set(key, r = { key, name: p.kind === 'share' ? p.share : p.name, p: { ...p }, server: '', serverPc: null, d: null, by: '', via: null, users: [], src: new Set(), pc: null, members: [], port: '' });
    for (const f of ['location', 'comment', 'driver']) if (!r.p[f] && p[f]) r.p[f] = p[f];
    if (!r.d && m.d) { r.d = m.d; r.by = m.by; }
    if (!r.via && m.via) r.via = m.via;
    r.src.add(src);
    return r;
  };
  for (const pc of objs) {
    if (!pc || pc.status === 'retired' || !Array.isArray(pc.lsPrinters)) continue;
    const srv = isServerPc(pc);
    for (const p of pc.lsPrinters) {
      if (!p) continue;
      const m = printerMatch(p, pc, objs, rels, ix);
      const own = srv && p.kind !== 'share' && p.kind !== 'usb';
      const sq = p.kind === 'share' ? serverQueueOf(p, pc, ix) : null;
      const key = p.kind === 'usb' ? 'u:' + pc.id + ':' + printerKey(p.name) : own ? 'q:' + exactQueueKey(p, pc) : p.kind === 'share' ? 'q:' + (sq ? sq.exact : exactQueueKey(p, pc)) : p.kind === 'ip' ? 'ip:' + p.ip : 'q:' + exactQueueKey(p, pc);
      const r = row(key, p, m, 'ls');
      /* Each entry of the row, so a link by hand is kept for all of them (a queue several computers reach). */
      r.members.push({ p, pc });
      if (own) {
        /* The server's own entry says the most: its port (the printer's address), its name as set up there. */
        r.server = pc.name; r.serverPc = pc; r.pc = pc;
        r.p = { ...r.p, ...p, ...(r.p.location && !p.location ? { location: r.p.location } : {}), ...(r.p.comment && !p.comment ? { comment: r.p.comment } : {}) };
        r.name = p.name;
        continue;
      }
      if (p.kind === 'share' && !r.server) r.server = m.via ? m.via.name : String(p.host || '').split('.')[0].toUpperCase();
      if (!r.pc) r.pc = pc;
      if (!r.users.some(u => u.pc === pc)) r.users.push({ pc, p });
    }
  }
  for (const q of Array.isArray(adQueues) ? adQueues : []) {
    const p = adQueueEntry(q);
    if (!p) continue;
    const m = printerMatch(p, null, objs, rels, ix);
    const r = row('q:' + exactQueueKey(p), p, m, 'ad');
    r.members.push({ p, pc: null });
    if (!r.serverPc && q.server) { r.serverPc = ix.hosts.get(shortOf(q.server)) || null; r.server = r.serverPc ? r.serverPc.name : q.server; }
    /* AD names the port as the server has it: shown for a share, which has none (the share stays what links it). */
    if (r.p.kind === 'share' && !r.port && p.port) r.port = p.port;
    /* The queue's own name, not the one it is shared by. */
    if (r.p.kind === 'share') r.name = p.name;
  }
  return [...rows.values()];
}

/* The link keys of a queue row: one for each way it is seen (on the server, shared to each computer, in AD, or at one
   address on several computers), so it is linked for every computer that prints to it. */
export const rowKeys = r => [...new Set((r.members && r.members.length ? r.members : [{ p: r.p, pc: r.pc }]).filter(m => m.p.kind !== 'usb').map(m => queueKey(m.p, m.pc)).filter(Boolean))];
/* A queue AD has, as a printer on a computer is: { name, port, kind…, server }, or null for a virtual one (PDF, XPS). */
export function adQueueEntry(q){
  const kind = q && printerKind(q.name, q.port);
  return kind ? { name: q.name, port: q.port, ...kind, ...(q.driver ? { driver: q.driver } : {}), ...(q.location ? { location: q.location } : {}), ...(q.comment ? { comment: q.comment } : {}), ...(q.share ? { shareName: q.share } : {}), server: q.server || '' } : null;
}

/* For each printer device: the computers that use it, its print queues ({ name, key }: on the print server, or shared
   to the computers), and the computers whose port names an old address of it. One pass, for a whole list. */
export function printerUse(objs, rels, adQueues = [], ix = printerIndex(objs, rels, adQueues)){
  const out = new Map();
  const of = d => { if (!out.has(d.id)) out.set(d.id, { users: [], queues: [], stale: [] }); return out.get(d.id); };
  /* A queue once, by its key; keys: every key it is known by (a share's own, and its queue's on the server). */
  const addQueue = (u, name, key, comment = '', alt = '') => {
    if (!name || !key) return;
    const had = u.queues.find(x => x.key === key);
    if (!had) u.queues.push({ name, key, keys: [...new Set([key, alt].filter(Boolean))], ...(comment ? { comment } : {}) });
    else { if (comment && !had.comment) had.comment = comment; if (alt && !had.keys.includes(alt)) had.keys.push(alt); }
  };
  for (const pc of objs) {
    if (pc.status === 'retired' || !Array.isArray(pc.lsPrinters)) continue;
    for (const p of pc.lsPrinters) {
      const m = printerMatch(p, pc, objs, rels, ix);
      if (!m.d) continue;
      const u = of(m.d);
      if (!u.users.includes(pc)) u.users.push(pc);
      /* A share of a print server's queue is that queue: counted once, by its name on the server. */
      const sq = p.kind === 'share' ? serverQueueOf(p, pc, ix) : null;
      if (sq) addQueue(u, sq.p.name, queueKey(sq.p, sq.pc), p.comment || sq.p.comment, queueKey(p, pc));
      else if (p.kind !== 'usb') addQueue(u, p.kind === 'share' ? p.share : p.name, queueKey(p, pc), p.comment);
      if (m.stale) u.stale.push({ pc, ...m.stale });
    }
  }
  for (const q of Array.isArray(adQueues) ? adQueues : []) {
    const p = adQueueEntry(q);
    if (!p) continue;
    const m = printerMatch(p, null, objs, rels, ix);
    if (m.d) addQueue(of(m.d), q.name, queueKey(p), p.comment);
  }
  return out;
}

/* Every printer the computers use, once each: the printer device it stands for, or the printer itself where none was
   found (by its address, share, host or name), with the computers that use it and how. Printers of the inventory that
   no computer uses are listed too (users: []) once any computer has sent its printers. adQueues: the print queues
   published in AD (s.adPrintQueues), listed too, so one Lansweeper does not see can be linked to its printer. */
export function printerRows(objs, rels, adQueues = [], ix = printerIndex(objs, rels, adQueues)){
  const rows = new Map();
  for (const pc of objs) {
    if (pc.status === 'retired' || !Array.isArray(pc.lsPrinters) || !pc.lsPrinters.length) continue;
    for (const p of pc.lsPrinters) {
      const m = printerMatch(p, pc, objs, rels, ix);
      const key = m.d ? 'd:' + m.d.id : p.kind === 'ip' ? 'ip:' + p.ip : p.kind === 'usb' ? 'u:' + pc.id + ':' + printerKey(p.name) : 'q:' + queueKey(p, pc);
      if (!rows.has(key)) rows.set(key, { key, d: m.d, by: m.by, p, pc, via: m.via, users: [], kinds: new Set(), stale: [] });
      const r = rows.get(key);
      if (!r.p.location && p.location) r.p = { ...r.p, location: p.location };
      /* A computer that reaches it two ways (by WSD and through the print server) counts once. */
      if (!r.users.some(u => u.pc === pc)) r.users.push({ pc, p });
      r.kinds.add(p.kind);
      if (m.stale) r.stale.push({ pc, ...m.stale });
      if (!r.via && m.via) r.via = m.via;
    }
  }
  /* The queues in AD: on the row of their printer (its location where the row has none), else a row of their own, once
     each by their server and name, used by no computer Lansweeper knows of. */
  for (const q of Array.isArray(adQueues) ? adQueues : []) {
    const p = adQueueEntry(q);
    if (!p) continue;
    const server = q.server ? ix.hosts.get(shortOf(q.server)) || null : null;
    const m = printerMatch(p, null, objs, rels, ix);
    if (m.d) {
      const r = rows.get('d:' + m.d.id);
      if (r) { if (!r.p) r.p = p; else if (!r.p.location && p.location) r.p = { ...r.p, location: p.location }; }
      else rows.set('d:' + m.d.id, { key: 'd:' + m.d.id, d: m.d, by: m.by, p, pc: null, via: server, users: [], kinds: new Set([p.kind]), stale: [] });
      continue;
    }
    const key = 'q:' + queueKey(p);
    const r = rows.get(key);
    if (r) { if (!r.p.location && p.location) r.p = { ...r.p, location: p.location }; continue; }
    rows.set(key, { key, d: null, by: '', p, pc: null, via: server, users: [], kinds: new Set([p.kind]), stale: [] });
  }
  /* The printers of the inventory, also before Lansweeper has told which computers use them. */
  for (const d of ix.live) if (!rows.has('d:' + d.id)) rows.set('d:' + d.id, { key: 'd:' + d.id, d, by: '', p: null, pc: null, via: null, users: [], kinds: new Set(), stale: [] });
  return [...rows.values()];
}
