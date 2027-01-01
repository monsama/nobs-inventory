/* Cards: the device cards, their lines and chips, and the Cards view (split out of 02-views.js, which re-exports it). */
import { openPorts } from './views-ports.js';
import { respText } from './11-contacts.js';
import { linkKind } from './links.js';
import { twinWhy, HISTORY, stampTime, fold, registeredOnly, dirLocOf, vmsOn, GONE_FILTERS, goneFrom, typeText, REVIEW, addedTime, listCountShown, closeMoreOnPick, evEl, twinsOf, scopePool, REVIEW_SRC, REVIEW_STALE_DAYS, twinOf, lastSeenOf, GRAPH_STALE_DAYS, DIR_TYPES, joinBadges, SYNC, scanOld, relIndex, rels, FIELD_LAYOUT, warrantyState, dayText, agoText, COMPLIANCE, isAttached, markHtml, TYPE_FIELDS, hasPorts, $, LOCS, STATUS, TYPES, byId, esc, filtered, objs, relsOf, st, syncChip, tico, used, noMatchHtml , notHiddenRetired, retiredLeftOut , listTotal } from './01-core.js';
import { SERVER, render, view, viewSig } from './07-render.js';
import { ensureHistory } from './server-load.js';
import { newObjModal } from './05-new-object.js';
import { USERS, isAdmin, personCard, showDevicesOf } from './04-settings.js';
import { mergeTarget, resolveModal, reviewDo, reviewStale, waitReason } from './15-review.js';
import { openObj, emptyHtml, hiddenHits, bindHiddenHits, resetFilters, retiredHintHtml, retiredSwitchHtml } from './02-views.js';
import { pickBar, bindScopeActs, pickedInPool, bindPickBar } from './views-bulk.js';
import { bindSaveView, saveViewBtn } from './views-saved.js';
import { bindPrintMenu, printMenuHtml } from './print-view.js';
import { html, rawHtml } from './html.js';
import { deviceSupport, supportTip, SUPPORT_WORD } from './support-view.js';
import { quickEditBtn } from './quick-edit.js';
import { isServerPc, printerDevice, printerIndex, printerUse, queueRows } from './printers.js';
import { bindUsedBy, howText } from './used-by.js';
import { printerNoticeHtml, bindPrinterNotice } from './printer-queues.js';
/* ---------- cards ---------- */
/* Network and attached relations are counted apart: a PC with a monitor is not a PC with more network links. */
export function relSummary(rs){
  const net = rs.filter(x => !isAttached(x.r.kind)).length, att = rs.length - net;
  return [net ? net + (net === 1 ? ' relation' : ' relations') : '', att ? att + ' attached' : ''].filter(Boolean).join(' · ');
}
/* What a card line can show: its label, and the value for a device ('' when the device has none). */
const mono = v => v ? String(html`<span class="mono">${String(v)}</span>`) : '';
export const CARD_FIELDS = {
  ip: ['IP', o => mono(o.ip)],
  mac: ['MAC', o => mono(o.mac)],
  /* A device attached to another (a monitor to its PC) with no user or location of its own shows the host's, marked so. */
  user: ['User', (o, idx) => o.user ? esc(o.user) : viaHost(o, idx, h => h.user)],
  loc: ['Location', (o, idx) => o.loc ? esc(o.loc.replace(' / ', ' · ')) : viaHost(o, idx, h => h.loc && h.loc.replace(' / ', ' · '))],
  warranty: ['Warranty', o => { const w = warrantyState(o); return w ? String(html`<span class="wty ${w}">${w === 'ended' ? 'ended ' : 'ends '}${dayText(o.warranty)}</span>`) : ''; }],
  serial: ['Serial', o => mono(o.serial)],
  os: ['OS', o => esc(o.os || '')],
  fw: ['Firmware', o => esc(o.fw || '')],
  ports: ['Ports', (o, idx) => o.type === 'switch' ? `${o.ports || 0}${o.sfp ? ` + ${o.sfp} SFP` : ''} · ${used(o, idx)} used` : (o.type === 'patch' || hasPorts(o)) && o.ports ? `${o.ports} · ${used(o, idx)} used` : ''],
  ext: ['Extension', o => mono(o.ext)],
  kind: ['Kind', o => o.type === 'server' ? (o.kind === 'vm' ? 'Virtual machine' : o.kind === 'host' ? 'Hypervisor host' : o.kind === 'physical' ? 'Physical' : '') : ''],
  cap: ['Capacity', o => esc([o.cap, o.proto].filter(Boolean).join(' · '))],
  ssid: ['Wi-Fi', o => esc(o.ssid || '')],
  domain: ['Domain', o => esc(o.domain || '')],
  units: ['Height', o => o.units ? o.units + ' U' : ''],
  purpose: ['Description', o => esc(o.purpose || '')],
  model: ['Model', o => esc(o.model || '')],
  resp: ['Responsible', o => esc(respText(o))],
  /* On a card (a button) a link cannot be clicked: the line names the links, the device page opens them. */
  urls: ['Links', o => esc((o.urls || []).map(l => l.label || linkKind(l.url)).join(' · '))],
};
/* The device o is attached to (attached to: a monitor to its PC), when it is one; the host a virtual machine runs on. */
const hostOf = (o, idx) => { const x = relsOf(o, idx).find(y => y.out && isAttached(y.r.kind)); return x && x.other; };
const runsOn = (o, idx) => { const x = relsOf(o, idx).find(y => y.out && y.r.kind === 'hosted'); return x && x.other; };
const viaHost = (o, idx, f) => { const h = hostOf(o, idx), v = h && f(h); return v ? String(html`${v} <span class="via" title="From ${h.name}, the device it is attached to">via ${h.name}</span>`) : ''; };
/* The list's Detail column: the one column whose content depends on the type, so the other columns mean the same on
   every row (Name, User, Location, IP, Last seen). The OS on computers and phones, the model on the rest. Settings ->
   Device types can change it per type (FIELD_LAYOUT[type].detail). */
export const DETAIL_DEFAULTS = {
  pc: 'os', notebook: 'os', server: 'os', vm: 'os', android: 'os', ios: 'os', mobile: 'os',
  storage: 'cap', rack: 'units',
};
export const detailOf = type => { const d = (FIELD_LAYOUT[type] || {}).detail; return typeof d === 'string' && d ? d : DETAIL_DEFAULTS[type] || 'model'; };
/* A field's label and value: a built-in one (CARD_FIELDS), or a field the type has (custom.<key>). '' when the device has none. */
export function cardLine(o, key, idx){
  if (key.startsWith('custom.')){
    const f = (TYPE_FIELDS[o.type] || []).find(x => x.key === key.slice(7)), v = (o.custom || {})[key.slice(7)];
    return [f ? f.label : key.slice(7), v != null && v !== '' ? esc(String(v)) : ''];
  }
  const c = CARD_FIELDS[key];
  return c ? [c[0], c[1](o, idx)] : ['', ''];
}
/* Whether the list shows AD, Entra and Intune (joinBadges) as a column of its own: off unless this person turns it on
   (it is on every computer's page anyway, under Directory). Kept in this browser. */
export const joinCardsAvailable = () => SYNC.graph || objs.some(o => o.inAd);
let cardJoin = false;
try { cardJoin = localStorage.getItem('ni-card-join') === '1'; } catch { /* Browser storage can be blocked (a private window): then the choice is simply not kept. */ }
export const showJoin = () => cardJoin && joinCardsAvailable();
/* Intune's word on the device only when something is wrong (not compliant, grace period, conflict). */
/* As an icon in the row (a shield: crossed for not compliant or an error, a clock for the grace period, ! for a
   conflict), the words in its tooltip, read out, and on paper. */
const COMPL_ICON = { noncompliant: '<path d="M9.5 9.5l5 5M14.5 9.5l-5 5"/>', error: '<path d="M9.5 9.5l5 5M14.5 9.5l-5 5"/>',
  inGracePeriod: '<path d="M12 8.5V12l2.2 1.6"/>', conflict: '<path d="M12 8v4.5M12 15.6v.01"/>' };
const SHIELD = '<path d="M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6l7-3z"/>';
const graphProblem = o => {
  if (!SYNC.graph || !o.graph || o.graph.gone) return '';
  const c = COMPLIANCE[o.graph.compliance], k = o.graph.compliance;
  /* Only a finding: "unknown" (no compliance policy applies, as for a server Defender put in Intune) and Config Manager
     say nothing is wrong; the device page still shows them. */
  if (!c || c[0] === 'ok' || !c[0]) return '';
  if (!COMPL_ICON[k]) return String(html`<span class="chip ${c[0]}" title="Intune: ${c[1]}">${c[1]}</span>`);
  return String(html`<span class="chip ${c[0]} chip-ico compl-ico" role="img" aria-label="Intune: ${c[1]}" title="Intune: ${c[1]}">${rawHtml(`<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${SHIELD}${COMPL_ICON[k]}</svg>`)}<span class="st-txt" aria-hidden="true">${c[1]}</span></span>`);
};
/* Last seen, as a few words: today, yesterday, 12 days ago, or the date; amber after 30 days, "Never" for a device a
   source knows but none has a date for. The title says when exactly and which source. */
const seenCell = o => {
  const s = lastSeenOf(o);
  if (s){
    const when = agoText(s.day);
    const hint = scanOld(o) && s.src === 'Lansweeper' ? `Lansweeper last scanned it on ${dayText(s.day)}. Check by hand that it is still there and in use.` : `Last seen ${s.at} by ${s.src}`;
    return html`<span class="seen lsst${s.days > GRAPH_STALE_DAYS ? ' warn' : ''}" title="${hint}">${when}</span>`;
  }
  if (o.review || o.feed || o.inAd || o.graph) return html`<span class="seen lsst warn" title="${scanOld(o) ? 'Lansweeper has tried to scan it but never has. Check by hand that it is there.' : 'No source has a date it was last seen.'}">Never</span>`;
  return html`<span class="seen lsst"></span>`;
};
/* At most two chips on a row, then +N with the rest in its title: what needs a look first (amber), then the rest. */
const MAX_CHIPS = 2;
const chipsCell = list => {
  const shown = list.slice(0, MAX_CHIPS), rest = list.slice(MAX_CHIPS);
  const text = h => String(h).replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").trim();
  return rawHtml(shown.join('') + (rest.length ? String(html`<span class="chip more" title="${rest.map(text).join(' · ')}">+${rest.length}</span>`) : ''));
};
/* Who has it: the user; else, on a device attached to another (a monitor), the host's user; else the responsible
   (a server, a switch: shared devices have one), in grey. */
const userCell = (o, idx) => {
  if (o.user) return html`<span class="c-user">${o.user}</span>`;
  const h = hostOf(o, idx);
  if (h && h.user) return html`<span class="c-user" title="From ${h.name}, the device it is attached to">${h.user}</span>`;
  /* A personal device, only registered in Entra: its owner as Intune names them, in grey. */
  if (registeredOnly(o) && o.graph && !o.graph.gone && (o.graph.ownerName || o.graph.owner)) return html`<span class="c-user resp" title="Owner as Intune names them: a personal device, only registered in Entra">${o.graph.ownerName || o.graph.owner}</span>`;
  const r = respText(o);
  return html`<span class="c-user resp" title="${r ? 'Responsible' : ''}">${r}</span>`;
};
/* The one site every device shown is at (set while the List is drawn): the rows then say the room only. */
let oneSite = '';
const shortLoc = l => oneSite && l.startsWith(oneSite + ' / ') ? l.slice(oneSite.length + 3) : l;
/* Where it is: its location; else its host's (a monitor on a PC, marked in the chips); a virtual machine "on" its host. */
/* Under the room, what AD (or the user's office) says, when it is not this room: a place that is no room here yet, or
   another room. Nothing when they agree. */
const dirLine = o => { const d = dirLocOf(o); if (!d || d.state === 'same') return null;
  const who = `${d.src === 'AD' ? 'AD location' : d.src === 'Print queue' ? 'Location of its print queue on the print server' : 'Office of the user'} “${d.text}”`;
  const tip = d.state === 'new' ? (d.auto ? `${who} is no room here yet: the next AD sync makes it a room (Settings → Locations)` : `${who} is no room here yet: add it, or map it to a room, in Settings → Locations`)
    : d.state === 'fill' ? `${who} is the room ${d.room}; this device has no room yet` : `${who} is the room ${d.room}, not ${o.loc}`;
  return html`<span class="c-lsrc ls-${d.state}" title="${tip}" data-godirloc="${d.text}" role="button" tabindex="0">${d.src === 'Print queue' ? 'Queue location' : d.src}: ${d.text}</span>`; };
const locCell = (o, idx) => {
  const dl = dirLine(o);
  /* The room line: its own room, else its host's, else the host a virtual machine runs on. */
  const h = !o.loc && hostOf(o, idx), r = !o.loc && !(h && h.loc) && runsOn(o, idx);
  const first = o.loc ? html`<span class="c-ll" title="${o.loc}" data-goloc="${o.loc}" role="button" tabindex="0">${shortLoc(o.loc)}</span>` : h && h.loc ? html`<span class="c-ll" title="${h.loc}, from ${h.name}">${shortLoc(h.loc)}</span>` : r ? html`<span class="c-ll sub${r.status === 'retired' ? ' warn' : ''}" title="${r.status === 'retired' ? `${r.name}, the host it runs on, is retired` : `Runs on ${r.name}`}">on ${r.name}${r.status === 'retired' ? ' (retired)' : ''}</span>` : '';
  if (dl) return first ? html`<span class="c-loc has-src">${first}${dl}</span>` : html`<span class="c-loc">${dl}</span>`;
  if (o.loc) return html`<span class="c-loc" title="${o.loc}"><span class="c-go" data-goloc="${o.loc}" role="button" tabindex="0">${shortLoc(o.loc)}</span></span>`;
  if (h && h.loc) return html`<span class="c-loc" title="${h.loc}, from ${h.name}">${shortLoc(h.loc)}</span>`;
  return r ? html`<span class="c-loc sub">on ${r.name}</span>` : html`<span class="c-loc"></span>`;
};
/* The state of a row as two small icons in fixed places, so they line up down the list and are never cut: the status
   when it is not In use (In stock, Retired), then an ended warranty. The words are in the tooltip and read out. */
const ST_ICON = {
  stock: '<path d="M21 8l-9-5-9 5 9 5 9-5z"/><path d="M3 8v8l9 5 9-5V8"/><path d="M12 13v8"/>',
  retired: '<rect x="3" y="4" width="18" height="5" rx="1"/><path d="M5 9v10a1 1 0 001 1h12a1 1 0 001-1V9"/><path d="M10 13h4"/>',
  wty: '<path d="M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6l7-3z"/><path d="M5 5l14 14"/>',
  gone: '<path d="M7 18h10a4 4 0 00.6-7.96A6 6 0 006.2 9.1 4.5 4.5 0 007 18z"/><path d="M4 4l16 16"/>',
  vm: '<rect x="7" y="7" width="13" height="11" rx="1.5"/><path d="M4 15V5.5A1.5 1.5 0 015.5 4H16"/>',
  host: '<rect x="3" y="14" width="18" height="6" rx="1.5"/><rect x="6" y="5" width="12" height="6" rx="1.2"/><path d="M12 11v3M7 17h.01"/>',
  /* Physical: the hardware itself, a chip. */
  phys: '<rect x="7" y="7" width="10" height="10" rx="1.5"/><path d="M10 7V4M14 7V4M10 20v-3M14 20v-3M7 10H4M7 14H4M20 10h-3M20 14h-3"/>',
  hand: '<path d="M4 20h4L19 9a2.8 2.8 0 00-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/>',
  sup: '<path d="M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6l7-3z"/><path d="M12 8v4l2.5 1.5"/>',
};
/* The word is kept beside the icon for paper (the printed list shows it, the screen does not). */
const stIcon = (k, cls, label, word) => html`<span class="st-ico ${cls}" role="img" aria-label="${label}" title="${label}">${rawHtml(`<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ST_ICON[k]}</svg>`)}<span class="st-txt" aria-hidden="true">${word}</span></span>`;
/* Why a device is a virtual machine, for its icon's tip: the reason its history gives (a host runs it, its model or
   Lansweeper type, by hand), with the model and Lansweeper type it has now. */
export function virtualWhy(o){
  const e = (HISTORY[o.id] || []).find(x => x && /Kind (?:set to|changed to|:.*→\s*)\s*Virtual machine/i.test(String(x.msg || '')));
  const why = e ? (/\(([^)]+)\)\s*$/.exec(String(e.msg)) || [])[1] || (/^(?:Lansweeper|Intune|AD)\b/.test(String(e.msg)) ? '' : 'set by hand') : '';
  const seen = [o.model && `model ${o.model}`, o.feed && o.feed.assetType && `Lansweeper type ${o.feed.assetType}`].filter(Boolean).join(', ');
  return ['Virtual machine', why, seen].filter(Boolean).join(' · ');
}
function stateIcons(o){
  const s = STATUS[o.status];
  const hasSt = o.status !== 'active' && !!s, hasW = warrantyState(o) === 'ended';
  /* Gone from every source it was in (one at least; never for a retired device, nor one only ever entered by hand). */
  const gone = GONE_FILTERS.all[1](o) ? goneFrom(o) : [];
  /* A virtual machine (a server or PC whose Kind says so) and a hypervisor host; edited by hand since the last sync (its
     card says what changed). */
  const virt = o.kind === 'vm' && (o.type === 'server' || o.type === 'pc'), host = o.kind === 'host' && o.type === 'server', phys = o.kind === 'physical' && o.type === 'server';
  const hand = !!o.handAt && Date.parse(o.handAt) > SYNC.time;
  /* Microsoft's support of its Windows and SQL Server (support.js): ended, or ending within half a year. Security updates
     only (most servers for years) is no mark here: the filter, the Table and the device page say it. */
  const sp = o.status !== 'retired' ? deviceSupport(o) : null, spOn = !!sp && ['ended', 'soon'].includes(sp.state);
  /* Nothing to say: no cell at all, so the row stays as short as it can (on a phone the chips take a line of their own). */
  if (!hasSt && !hasW && !gone.length && !virt && !host && !phys && !hand && !spOn) return '';
  const su = spOn ? stIcon('sup', 'sup-' + sp.state, supportTip(sp), SUPPORT_WORD[sp.state]) : '';
  const v = virt ? stIcon('vm', 'virt', virtualWhy(o), 'Virtual') : host ? stIcon('host', 'virt', 'Hypervisor host', 'Hypervisor host') : phys ? stIcon('phys', 'virt', 'Physical server', 'Physical') : '';
  const e = hand ? html`<span class="st-ico edited" role="button" tabindex="0" data-usedby="${o.id}" data-edited="1" aria-label="Edited by hand since the last sync: what changed" title="Edited by hand since the last sync: what changed">${rawHtml(`<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ST_ICON.hand}</svg>`)}<span class="st-txt" aria-hidden="true">Edited</span></span>` : '';
  /* Side by side from the left of the column, without gaps: every row's icons start in the same place. */
  const st = hasSt ? stIcon(o.status === 'retired' ? 'retired' : 'stock', o.status, s.label, s.label) : '';
  const w = hasW ? stIcon('wty', 'wty-ended', `Warranty ended on ${dayText(o.warranty)}`, 'Warranty ended') : '';
  const g = gone.length ? stIcon('gone', 'gone', `No longer in any source: ${gone.map(x => `${x.name} (${x.when})`).join(', ')}`, 'Gone from every source') : '';
  return html`<span class="c-st">${v}${st}${su}${w}${g}${e}</span>`;
}
/* A print queue: a page in a tray, as the chip of a printer's queues and in their card. */
const QUEUE_ICON = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 9V4h10v5"/><rect x="4" y="9" width="16" height="8" rx="1.5"/><path d="M8 14h8v6H8z"/></svg>';
/* How a queue was matched to its printer, as the card says it. */
const QFOUND = { address: 'Matched by IP address', server: 'Matched through the print server', host: 'Matched by host name', cable: 'Attached by cable', link: 'Linked by hand', share: 'Matched by the shared name', name: 'Matched by name', model: 'Matched by driver (model)' };
/* The printers' use while the List is drawn (printers.js printerUse): computers, queues, old addresses; and each
   printer's print queues (printers.js queueRows), the same the chip counts and its card lists. */
let prnUse = null, prnQueues = null;
/* Each printer's queue rows, by its id, sorted by name. */
function queuesByPrinter(ix){
  const by = new Map();
  for (const r of queueRows(objs, rels, st.adPrintQueues, ix)) if (r.d) { if (!by.has(r.d.id)) by.set(r.d.id, []); by.get(r.d.id).push(r); }
  for (const l of by.values()) l.sort((a, b) => a.name.localeCompare(b.name));
  return by;
}
/* Print queues with just these queues (a printer's, or one), from a card. The list's search is put aside there and comes
   back on the way back to it, with its filters. */
const toQueues = (label, keys) => () => { st.qBack ??= { q: st.q }; st.q = ''; st.scope = null; st.qShow = ''; st.qWhere = ''; st.qOnly = { label, keys }; st.tab = 'queues'; render(); };
/* The card of a printer's print queues: each with its server, where the print server says it is, its comment, what
   found the printer and how many computers print to it; a queue opens in Print queues, and so do all of them. */
function queuesCard(d, ix){
  const list = (prnQueues && prnQueues.get(d.id)) || queuesByPrinter(ix).get(d.id) || [];
  const n = list.length, one = new Set(list.map(r => r.by)).size === 1 ? QFOUND[list[0] && list[0].by] || '' : '';
  return { title: `${d.name}: ${n} print ${n === 1 ? 'queue' : 'queues'}`, sub: n > 1 && one ? `All ${one.charAt(0).toLowerCase() + one.slice(1)}${list[0].by === 'address' && d.ip ? ` ${d.ip}` : ''}` : '',
    items: list.map(r => { const where = r.server ? `on ${r.server}` : r.users.length === 1 ? `on ${r.users[0].pc.name}` : '';
      return { name: r.name, icon: QUEUE_ICON, user: where, label: `${r.name}${where ? ' ' + where : ''} - show in Print queues`,
        lines: [r.p.location && { text: `Location: ${r.p.location}`, cls: 'ub-loc' }, r.p.comment && { text: r.p.comment, cls: 'ub-cmt' },
          { text: [n > 1 && one ? '' : QFOUND[r.by], r.users.length ? `${r.users.length} ${r.users.length === 1 ? 'computer prints' : 'computers print'} to it` : 'No computer seen using it'].filter(Boolean).join(' · '), cls: 'ub-meta' }].filter(Boolean), run: toQueues(r.name, [r.key]) }; }),
    none: 'No print queue stands for this printer now.',
    foot: { label: 'Show them in Print queues', run: toQueues(`Queues of ${d.name}`, list.map(r => r.key)) } };
}
/* The chips of an inventory row, in order of what needs a look. */
function rowChips(o, idx){
  const out = [];
  /* A printer: its print queues (a card lists them, with server, location and comment; Print queues from there), how
     many computers use it (a card lists them; the Table from there); computers that still print to an old address of
     it, in warning colours. */
  const pu = o.type === 'printer' && prnUse && prnUse.get(o.id);
  const qs = o.type === 'printer' && prnQueues ? prnQueues.get(o.id) || [] : [];
  if (qs.length) out.push(String(html`<button type="button" class="chip chip-go chip-q" data-usedby="${o.id}" data-ubq="1" aria-label="${`${qs.length} ${qs.length === 1 ? 'queue' : 'queues'}: show the print ${qs.length === 1 ? 'queue' : 'queues'} in Print queues`}">${qs.length} ${qs.length === 1 ? 'queue' : 'queues'}</button>`));
  if (pu && pu.users.length) out.push(String(html`<button type="button" class="chip chip-go" data-prnusers="${o.id}" data-usedby="${o.id}" aria-label="${`Used by ${pu.users.length} ${pu.users.length === 1 ? 'computer' : 'computers'}`}">${pu.users.length} ${pu.users.length === 1 ? 'computer' : 'computers'}</button>`));
  if (pu && pu.stale.length) out.push(String(html`<span class="chip warn" title="${pu.stale.map(x => `${x.pc.name} prints to ${x.port}`).join(', ') + `: the printer is now at ${pu.stale[0].now}`}">Old address on ${pu.stale.length}</span>`));
  if (o.excluded || o.detached) out.push(syncChip(o));
  if (twinOf(o)) out.push(String(twinChip(o))); else if (twinsOf(o).length) out.push(String(twinsChip(o)));
  const gp = graphProblem(o); if (gp) out.push(gp);
  const h = hostOf(o, idx); if (h && ((!o.user && h.user) || (!o.loc && h.loc))) out.push(String(html`<span class="chip via" title="User and location come from ${h.name}, the device it is attached to">via ${h.name}</span>`));
  /* The ports in use, a link to the device's Ports tab. */
  if ((['switch', 'patch', 'router', 'firewall'].includes(o.type) || hasPorts(o)) && (+o.ports || +o.sfp)){ const pt = cardLine(o, 'ports', idx)[1]; if (pt) out.push(String(html`<button type="button" class="chip chip-go" data-goports="${o.id}" title="${`The ports of ${o.name}: ${pt}`}">${used(o)}/${o.type === 'patch' ? (+o.ports || 24) : (+o.ports || 0) + (+o.sfp || 0)} ports →</button>`)); }
  return out;
}
/* The headings of the list: each sorts by its column, a second click turns the order. [key, label, sort key]. */
/* [sort key, label, the class of the column's cells]: a heading and its cells share the class, so a column left out on a
   narrow screen goes with its heading. */
const HEADS = [['name', 'Name', 'c-name'], ['user', 'User', 'c-user'], ['loc', 'Location', 'c-loc'], ['ip', 'IP', 'c-ip'], ['detail', 'Detail', 'c-det'], ['', 'Notes', 'c-chips'], ['seen', 'Last seen', 'seen']];
const PEND_HEADS = [['name', 'Name', 'c-name'], ['user', 'User', 'c-user'], ['loc', 'Location', 'c-loc'], ['ip', 'IP', 'c-ip'], ['src', 'Found by', 'c-src'], ['', 'Why it waits', 'c-chips'], ['seen', 'Last seen', 'seen'], ['', '', 'rv-acts']];
export function listHead(pend = false, join = showJoin()){
  const cell = ([k, l, c]) => k ? html`<span class="${c}"><button type="button" class="lh-sort${cardSort.k === k ? ' on' : ''}" data-csort="${k}" title="Sort by ${l.toLowerCase()}" aria-label="${`Sort by ${l.toLowerCase()}` + (cardSort.k === k ? (cardSort.dir === 1 ? ', now ascending' : ', now descending') : '')}">${l}${cardSort.k === k ? rawHtml(sortIcon(cardSort.dir)) : ''}</button></span>` : html`<span class="${c}">${l}</span>`;
  const picking = !!(st.bulk && st.bulk.size);
  return html`<div class="lhead"><span><button type="button" class="cardtick all${picking ? ' some' : ''}" data-pickall="1" aria-pressed="${picking ? 'mixed' : 'false'}" title="${picking ? 'Clear the selection' : 'Select every device shown'}" aria-label="${picking ? 'Clear the selection' : 'Select every device shown'}"></button></span><span></span>${(pend ? PEND_HEADS : join ? [...HEADS.slice(0, 5), ['', 'Directory', 'c-dir'], ...HEADS.slice(5)] : HEADS).map(cell)}</div>`;
}
/* One device as a row of the list, as HTML text: tick, type, name with its inventory number, user, location, IP, the
   type's detail, chips and last seen. A device waiting in Pending devices shows which source found it, why it waits
   and the actions instead of the detail. idx: the relation index (relIndex). */
/* The type's detail of a row as HTML text (a virtual machine and a host's VMs said too): the List's Detail column and
   the Table's. */
export function detailHtml(o, idx){
  const [, dv0] = cardLine(o, detailOf(o.type), idx);
  const virt = o.kind === 'vm' && (o.type === 'server' || o.type === 'pc') && detailOf(o.type) !== 'kind', dv1 = dv0;
  const nvm = !virt && o.type === 'server' ? vmsOn(o).length : 0;
  return nvm ? (dv1 ? dv1 + ' · ' : '') + `${nvm} VM${nvm === 1 ? '' : 's'}` : dv1 || '';
}
/* The Table's Notes column: the List's state icons and chips (a printer's queues and computers, duplicates, ports, …). */
export const notesHtml = (o, idx) => String(stateIcons(o)) + rowChips(o, idx).join(' ');
/* Before rows with chips are drawn outside the List (the Table): a printer's queues and the computers using it. */
export function prepPrinterChips(list){
  const ix = list.some(o => o.type === 'printer') ? printerIndex(objs, rels, st.adPrintQueues) : null;
  prnUse = ix ? printerUse(objs, rels, st.adPrintQueues, ix) : null; prnQueues = ix ? queuesByPrinter(ix) : null;
}
export function cardHtml(o, idx, join = showJoin()){
  const picked = !!(st.bulk && st.bulk.has(o.id)), stale = !!o.review && reviewStale(o);
  const [dl, dv0] = cardLine(o, detailOf(o.type), idx);
  /* A virtual server says so first: Server is one type, its Kind tells virtual from physical (0.9.160). */
  const virt = o.kind === 'vm' && (o.type === 'server' || o.type === 'pc') && detailOf(o.type) !== 'kind', dv1 = dv0;
  /* A host says how many virtual machines run on it. */
  const nvm = !virt && o.type === 'server' ? vmsOn(o).length : 0, dv = nvm ? (dv1 ? dv1 + ' · ' : '') + `${nvm} VM${nvm === 1 ? '' : 's'}` : dv1;
  const tip = [o.purpose, o.serial && 'Serial number ' + o.serial, o.model && o.model].filter(Boolean).join(' · ');
  /* Every row has two lines: the name, and under it, quieter, the description; a device without one shows its serial
   number there instead (in the code font). The rows are all as tall; a name with nothing under it sits in the middle. */
  const purpose = String(o.purpose || '').trim(), alt = !purpose && o.serial ? `Serial number ${o.serial}` : '';
  const desc = purpose || alt;
  const name = html`<span class="c-name has-desc${desc ? '' : ' nodesc'}"><span class="c-nl"><button type="button" class="nm card-open" data-open="${o.id}" title="${tip || 'Open ' + o.name}">${o.name}</button>${rawHtml(markHtml(o, false))}${o.code && !o.review ? html`<small class="code">${o.code}</small>` : ''}</span>${desc ? html`<span class="c-desc${alt ? ' alt' : ''}" title="${desc}">${purpose || html`<span class="mono">${o.serial}</span>`}</span>` : ''}</span>`;
  const head = html`<button type="button" class="cardtick" title="Select (Shift + click selects a range)" aria-pressed="${String(picked)}" aria-label="${`Select ${o.name}`}"></button><span class="c-ico${isAdmin() && !o.review ? ' drag-type' : ''}" title="${isAdmin() && !o.review ? `${typeText(o)} · drag onto a type on the left to change it` : typeText(o)}" ${isAdmin() && !o.review ? html`draggable="true" data-dragid="${o.id}"` : ''}>${rawHtml(tico(o.type))}</span>${name}${userCell(o, idx)}${locCell(o, idx)}<span class="c-ip mono">${o.ip || ''}</span>`;
  if (o.review){
    const why = !o.review.ignored && waitReason(o).text;
    const chips = [stale ? String(html`<span class="chip warn rv-old" title="No source has seen it for ${REVIEW_STALE_DAYS} days or more: likely gone">Old</span>`) : '',
      twinOf(o) ? String(twinChip(o)) : mergeTarget(o) ? String(html`<span class="chip warn rv-twin"${isAdmin() ? html` data-resolve="${o.id}" role="button"` : ''} title="A device of this name or serial number is in the inventory: accepting this one adds a second.${isAdmin() ? ' Click to resolve.' : ''}">Already in inventory: ${mergeTarget(o).name}</span>`) : ''].filter(Boolean);
    const acts = o.review.ignored || !isAdmin() ? '' : mergeTarget(o)
      ? html`<button type="button" class="rv-act yes" data-rvc="merge" data-rvid="${o.id}" title="Fold it into ${mergeTarget(o).name}; it is kept as ignored">Merge</button><button type="button" class="rv-act" data-rvc="accept" data-rvid="${o.id}" title="Take it into the inventory as a device of its own">Accept</button>`
      : html`<button type="button" class="rv-act yes" data-rvc="accept" data-rvid="${o.id}" title="Take it into the inventory">✓ Accept</button>`;
    return String(html`<article class="card lrow${picked ? ' picked' : ''}${stale ? ' stale' : ''}" data-open="${o.id}" aria-label="${`${o.name}: pending`}">${head}<span class="c-src rv-from" title="${alsoIn(o).length ? 'Also in ' + alsoIn(o).join(', ') : ''}">${REVIEW_SRC[o.review.src] || o.review.src}${alsoIn(o).length ? html`<span class="rv-also"> +${alsoIn(o).length}</span>` : ''}</span><span class="c-chips rv-chips">${why ? html`<span class="rv-why" title="${why}">${why}</span>` : ''}${chipsCell(chips)}</span>${seenCell(o)}<span class="rv-acts">${acts}${o.review.ignored || !isAdmin() ? '' : html`<button type="button" class="rv-act no" data-rvc="ignore" data-rvid="${o.id}" title="Keep it out of the inventory and every sync">✕ Ignore</button>`}</span></article>`);
  }
  return String(html`<article class="card lrow${picked ? ' picked' : ''}${o.status === 'retired' && st.status !== 'retired' ? ' is-retired' : ''}" data-open="${o.id}" aria-label="${o.status === 'retired' ? `${o.name}, retired` : o.name}">${head}<span class="c-det" title="${dv ? (virt ? (dv0 ? 'Virtual machine · ' + dl : 'Kind') : nvm ? `${dv0 ? dl + ' · ' : ''}${nvm} virtual machine${nvm === 1 ? ' runs' : 's run'} on it` : dl) : ''}">${dv ? rawHtml(dv) : ''}</span>${join ? html`<span class="c-dir">${DIR_TYPES.includes(o.type) ? rawHtml(joinBadges(o)) : ''}</span>` : ''}<span class="c-chips">${stateIcons(o)}${chipsCell(rowChips(o, idx))}</span>${seenCell(o)}${rawHtml(quickEditBtn(o))}</article>`);
}
/* On a device waiting in Pending devices: the other sources that know it. */
export const alsoIn = o => [o.review.src !== 'lansweeper' && o.feed && 'Lansweeper', o.review.src !== 'ad' && o.inAd && 'AD', o.review.src !== 'graph' && o.graph && 'Entra', o.defender && 'Defender'].filter(Boolean);
/* On the row of a probable second record: which device it most likely is; a click opens Resolve (15-review.js). */
/* On the row of the device itself: its probable second records, so it is seen from both sides. */
const twinsChip = o => { const l = twinsOf(o); return html`<span class="chip rv-twin"${isAdmin() ? html` data-resolve="${l.map(x => x.id).join(',')}" role="button"` : ''} title="Most likely a second record of this device, e.g. from a docking station: ${l.map(x => x.name).join(', ')}.${isAdmin() ? ' Click to resolve.' : ''}">${l.length === 1 ? html`Also as ${l[0].name}` : `${l.length} possible duplicates`}</span>`; };
const twinChip = o => html`<span class="chip rv-twin"${isAdmin() ? html` data-resolve="${o.id}" role="button"` : ''} title="Probably a second record of ${twinOf(o).name}: ${twinWhy(o)}.${isAdmin() ? ' Click to resolve it.' : ''}">Probably ${twinOf(o).name}</span>`;
/* Sort by, for the cards: [label, value of a card, direction it starts in]. Default keeps the list's own order (the
   inventory as kept; pending devices the most recently seen first). Cards without a value go last, either way. Kept per
   browser, like the other view choices here. */
/* The relations, indexed once for a sort (the Location key looks up the device each one hangs on). */
let sortIdx = null;
const CARD_SORTS = {
  '': ['Default', null, 1],
  name: ['Name', o => o.name, 1],
  added: ['Date added', o => addedTime(o) || null, -1],
  seen: ['Last seen', o => { const s = lastSeenOf(o); return s ? s.day : null; }, -1],
  type: ['Type', o => typeText(o), 1],
  /* What the column shows: its room, else the room of the device it hangs on, else where AD, the print queue or the
     user's office says it is (a suggestion, not a room yet). */
  loc: ['Location', o => o.loc || (hostOf(o, sortIdx || (sortIdx = relIndex())) || {}).loc || (dirLocOf(o) || {}).text || null, 1],
  user: ['User', o => o.user || null, 1],
  warranty: ['Warranty end', o => /^\d{4}-\d{2}-\d{2}$/.test(o.warranty || '') ? o.warranty : null, 1],
  code: ['Inventory code', o => o.code || null, 1],
  /* An address sorts by its numbers: 10.0.0.9 before 10.0.0.10. */
  ip: ['IP', o => /^\d{1,3}(\.\d{1,3}){3}$/.test(o.ip || '') ? o.ip.split('.').reduce((n, x) => n * 256 + +x, 0) : null, 1],
  detail: ['Detail', o => String(cardLine(o, detailOf(o.type))[1] || '').replace(/<[^>]*>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&') || null, 1],
  src: ['Found by', o => o.review ? REVIEW_SRC[o.review.src] || o.review.src : null, 1],
};
/* A heading sorts by its column; the same heading again turns the order, a third time back to the list's own order. */
export function sortBy(k){
  if (!(k in CARD_SORTS)) return;
  cardSort = cardSort.k !== k ? { k, dir: CARD_SORTS[k][2] } : cardSort.dir === CARD_SORTS[k][2] ? { k, dir: -cardSort.dir } : { k: '', dir: 1 };
  keepSort();
}
let cardSort = { k: '', dir: 1 };
/* Only a sort a heading shows: one kept from before the list (date added, warranty end...) would order it unseen. */
const HEAD_SORTS = ['name', 'user', 'loc', 'ip', 'detail', 'seen', 'src'];
try { const v = JSON.parse(localStorage.getItem('ni-card-sort') || 'null'); if (v && HEAD_SORTS.includes(v.k) && (v.dir === 1 || v.dir === -1)) cardSort = v; } catch { /* not kept */ }
const keepSort = () => { try { localStorage.setItem('ni-card-sort', JSON.stringify(cardSort)); } catch { /* not kept */ } };
const byText = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
export function sortCards(list){
  const f = CARD_SORTS[cardSort.k] && CARD_SORTS[cardSort.k][1];
  if (!f) return list;
  sortIdx = null;
  const vals = new Map(list.map(o => [o, f(o)])), d = cardSort.dir;
  sortIdx = null;
  return [...list].sort((a, b) => {
    const x = vals.get(a), y = vals.get(b);
    if (x == null || x === '') return y == null || y === '' ? 0 : 1;
    if (y == null || y === '') return -1;
    return d * (typeof x === 'number' && typeof y === 'number' ? x - y : byText.compare(String(x), String(y))) || byText.compare(a.name || '', b.name || '');
  });
}
const sortIcon = dir => dir === 1 ? '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6"/></svg>' : '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M6 13l6 6 6-6"/></svg>';
/* How many cards or table rows are drawn before "Show all". */
export const SHOW_FIRST = 500;
/* Draws the List toolbar (count, Group by, Save view, Print, the pick bar) and the list: a heading row that sorts, then
   the rows, in one run or in groups that fold. The first SHOW_FIRST are drawn, the rest after Show all. An empty list says why. */
/* Edited: what was changed by hand since the last sync, from the device's history (read first when its page was never
   opened): each change with when and who; its whole history from the foot. A promise, as the lines may be read first. */
async function editedCard(id){
  const o = byId(id); if (!o) return null;
  await ensureHistory(id);
  const since = SYNC.time || 0;
  /* A sync's lines say their source first ("Lansweeper: software installed Notepad++ by Don Ho"): not a person's. */
  const lines = (HISTORY[id] || []).filter(h => / by [^ ].*$/.test(h.msg) && !/^(?:Lansweeper|Intune|Entra & Intune|Active Directory|Microsoft Graph|Software \()/.test(h.msg) && (stampTime(h.t) || 0) >= since - 60000).slice(0, 12);
  const items = lines.map(h => { const m = /^(.*) by ([^]+)$/.exec(h.msg); return { name: h.t, user: m ? m[2] : '', lines: [{ text: m ? m[1] : h.msg }], label: `${h.t}: ${h.msg}` }; });
  return { title: `${o.name}: edited by hand`, sub: since ? 'Since the last sync' : 'Changes made by hand', items, none: 'The changes are in its history.',
    foot: { label: 'Open its history', run: () => { st.objTab = 'history'; st.objTabFor = id; openObj(id); } } };
}
/* Used by N on a printer, and N queues: a card with its computers (each opens), how each prints to it and its print
   queues; from there, all of them in the Table. In the List and the Table alike. */
export function bindPrinterCards(root){
  bindUsedBy(root, b => {
    if (/** @type {HTMLElement} */ (b).dataset.edited) return editedCard(/** @type {HTMLElement} */ (b).dataset.usedby);
    const d = objs.find(x => x.id === /** @type {HTMLElement} */ (b).dataset.usedby), ix = d && printerIndex(objs, rels, st.adPrintQueues);
    if (d && /** @type {HTMLElement} */ (b).dataset.ubq) return queuesCard(d, ix);
    const u = d && printerUse(objs, rels, st.adPrintQueues, ix).get(d.id);
    if (!u) return null;
    const n = u.users.length;
    return { title: `${d.name}: used by ${n} ${n === 1 ? 'computer' : 'computers'}`, sub: u.queues.length > 3 ? `Prints through ${u.queues.length} print queues` : u.queues.length ? `Print ${u.queues.length === 1 ? 'queue' : 'queues'}: ${u.queues.map(q => q.name).join(', ')}` : '',
      items: u.users.map(pc => { const p = (pc.lsPrinters || []).find(x => printerDevice(x, pc, objs, rels, ix) === d);
        return { pc, how: p && p.kind !== 'share' && isServerPc(pc) ? `Print server (queue ${p.name})` : howText(p) }; }),
      foot: { label: 'Show them in the Table', run: () => { resetFilters(); st.ids = { label: `Computers using ${d.name}`, ids: u.users.map(pc => pc.id) }; st.scope = null; st.tab = 'table'; render(); } } };
  }, { clickRuns: true });
}
export function renderCardsBody(){
  let list = sortCards(filtered());
  const pool = scopePool().filter(notHiddenRetired);
  const count = listCountShown(list.length, listTotal());
  /* A separator only after something: a toolbar with no count and no view switch starts with Group by itself. */
  $('#toolbar').innerHTML = html`${count ? html`<span class="muted">${count}</span><span class="tbsep"></span>` : ''}
    <span class="tb-grp"><label class="muted" for="grp">Group by</label><select id="grp"><option value="none">Nothing</option><option value="type">Type</option><option value="loc">Location</option><option value="user">User</option></select></span>
    <span class="tb-grp ph-only"><label class="muted" for="cardSortM">Sort by</label><select id="cardSortM">${[['', 'Default'], ...(st.scope ? PEND_HEADS : HEADS).filter(h => h[0]).flatMap(([k, l]) => [[k + ':1', l + (k === 'seen' ? ', oldest first' : ', A to Z')], [k + ':-1', l + (k === 'seen' ? ', newest first' : ', Z to A')]])].map(([v, l]) => html`<option value="${v}" ${(cardSort.k ? cardSort.k + ':' + cardSort.dir : '') === v ? 'selected' : ''}>${l}</option>`)}</select></span>
    ${list.length ? html`<button type="button" class="ph-only" data-pickall="1">${st.bulk && st.bulk.size ? 'Clear selection' : 'Select all'}</button>` : ''}
    ${st.cardsGroup !== 'none' ? html`<button id="grpAll">Collapse all</button><button id="grpNone">Expand all</button>` : ''}
    ${joinCardsAvailable() && !st.scope ? html`<span class="tbsep"></span><label class="pchk" title="A column that shows whether computers and phones are in Active Directory, Microsoft Entra ID (Azure AD) and Intune"><input type="checkbox" id="cardJoin" ${cardJoin ? 'checked' : ''}> <span>Directory<span class="ph-hide"> status</span></span></label>` : ''}
    ${rawHtml(retiredSwitchHtml())}
    ${list.length || saveViewBtn() ? html`<span class="tbsep"></span>${rawHtml(printMenuHtml(saveViewBtn()))}` : ''}<div class="grow"></div>${rawHtml(pickBar(list))}`;
  bindScopeActs(list); bindSaveView(); bindPrintMenu(); closeMoreOnPick();
  const cj = $('#cardJoin');
  if (cj) cj.onchange = () => { cardJoin = cj.checked; try { localStorage.setItem('ni-card-join', cardJoin ? '1' : '0'); } catch { /* not kept */ } renderCards(); };
  $('#grp').value = st.cardsGroup;
  $('#grp').onchange = e => { st.cardsGroup = e.target.value; view(); };
  /* On a phone the headings are not shown: the same sorts as a list, each way round. */
  const sm = $('#cardSortM'); if (sm) sm.onchange = () => { const [k, d] = sm.value.split(':'); cardSort = k && k in CARD_SORTS ? { k, dir: d === '-1' ? -1 : 1 } : { k: '', dir: 1 }; keepSort(); renderCards(); const again = $('#cardSortM'); if (again) again.focus(); };
  if (!list.length){
    $('#view').innerHTML = pool.length || retiredLeftOut().length
      ? (retiredHintHtml(true) ? retiredHintHtml(true) + hiddenHits() : '') || hiddenHits() || (st.q.trim() ? html`<div class="empty">${rawHtml(noMatchHtml())} <button class="primary" id="newFromSearch">Create “${st.q.trim()}” as a new device</button></div>` : html`<div class="empty">${rawHtml(noMatchHtml())}</div>`)
      : st.scope === 'review' && REVIEW.some(o => !o.review.ignored) ? html`<div class="empty">None of the devices waiting match these filters. <button type="button" class="primary" data-ck-all>Show all waiting</button></div>`
      : st.scope ? html`<div class="empty empty-inbox"><b>${st.scope === 'ignored' ? 'No ignored devices' : 'No pending devices'}</b><span class="muted">${st.scope === 'ignored' ? 'Devices you ignore stay here, out of the inventory and every sync.' : 'New devices go straight into the inventory. Only those that need a decision wait here.'}</span></div>`
      : (SERVER.on && !st.meId ? html`<div class="empty">Sign in to see the inventory.</div>` : emptyHtml());
    const ca = $('[data-ck-all]'); if (ca) ca.onclick = () => { st.rvWhy = st.rvSrc = ''; st.type = st.srvKind = null; view(); };
    const bk = $('[data-fx-go]'); if (bk) bk.onclick = () => { st.scope = null; st.rvSrc = ''; st.rvKnown = false; st.rvOld = false; st.bulk = new Set(); view(); };
    const nfs = $('#newFromSearch'); if (nfs) nfs.onclick = () => newObjModal({name: st.q.trim()});
    bindHiddenHits();
    return;
  }
  const pend = !!st.scope, join = !pend && showJoin(), idx = relIndex(), card = o => cardHtml(o, idx, join);
  { const ix = !pend && list.some(o => o.type === 'printer') ? printerIndex(objs, rels, st.adPrintQueues) : null;
    prnUse = ix ? printerUse(objs, rels, st.adPrintQueues, ix) : null; prnQueues = ix ? queuesByPrinter(ix) : null; }
  /* Printers shown: the print queues and printers the computers use that are no printer here yet, above the list. */
  const notice = !pend && st.type === 'printer' ? printerNoticeHtml() : '';
  /* Thousands of rows take long to draw: the first ones are drawn, the rest on request. A search or a filter narrows it. */
  const cut = st.cardsAll !== viewSig() && list.length > SHOW_FIRST + 100;
  const more = cut ? html`<div class="more-rows"><span class="muted">Showing the first ${SHOW_FIRST} of ${list.length}. Search or filter to narrow them down.</span><button id="cardsAll">Show all ${list.length}</button></div>` : '';
  if (cut) list = list.slice(0, SHOW_FIRST);
  const sites = new Set(list.map(o => String(o.loc || '').split(' / ')[0]).filter(Boolean));
  oneSite = !pend && sites.size === 1 && list.every(o => !o.loc || o.loc.includes(' / ')) ? [...sites][0] : '';
  let rows;
  if (st.cardsGroup === 'none') rows = list.map(o => card(o)).join('');
  else {
    const key = st.cardsGroup === 'type' ? o => (TYPES[o.type] || { label: o.type }).label : st.cardsGroup === 'user' ? o => o.user || 'No user' : o => o.loc || 'No location';
    /* The group of devices without a user or location comes last. */
    const none = g => g === 'No user' || g === 'No location';
    const groups = [...new Set(list.map(key))].sort((a, b) => none(a) ? 1 : none(b) ? -1 : a.localeCompare(b));
    st.groupsClosed ??= {};
    rows = groups.map(g => {
      const closed = !!st.groupsClosed[st.cardsGroup + ':' + g], items = list.filter(o => key(o) === g);
      return String(html`<div class="lgrp grphdr${closed ? ' collapsed' : ''}" role="button" tabindex="0" aria-expanded="${String(!closed)}" data-grp="${g}">${g} <span class="muted">${items.length}</span></div>`) + (closed ? '' : items.map(o => card(o)).join(''));
    }).join('');
  }
  $('#view').innerHTML = html`${rawHtml(String(notice))}${pend ? '' : rawHtml(retiredHintHtml(false))}<div id="cards" class="lst${pend ? ' pend' : ''}${join ? ' join' : ''}${isAdmin() && !pend ? ' qe' : ''}${st.bulk && st.bulk.size ? ' picking' : ''}" aria-label="${pend ? 'Pending devices' : 'Devices'}">${listHead(pend, join)}${rawHtml(rows)}</div>${more}`;
  /* One site: its name goes in the Location heading, once. */
  const lh = $('#cards .lhead .c-loc .lh-sort');
  if (lh && oneSite && lh.firstChild && lh.firstChild.nodeType === 3){
    lh.firstChild.textContent = `Room in ${oneSite}`;
    /* The name read out starts with what is shown, then what the button does. */
    lh.setAttribute('aria-label', `Room in ${oneSite}: ${lh.getAttribute('aria-label') || 'sort by location'}`);
  }
  oneSite = ''; prnUse = null;   /* prnQueues stays for the cards over the chips */
  if (notice) bindPrinterNotice();
  /* Used by N on a printer: a card with its computers (each opens), how each prints to it and its print queues; from
     there, all of them in the Table. */
  bindPrinterCards($('#view'));
  if (!pend) fitColumns();
  const b = $('#cardsAll'); if (b) b.onclick = () => { st.cardsAll = viewSig(); renderCards(); };
  $('#view').querySelectorAll('[data-csort]').forEach(h => h.addEventListener('click', e => { e.stopPropagation(); sortBy(h.dataset.csort); renderCards(); const again = $(`#view [data-csort="${h.dataset.csort}"]`); if (again) again.focus({ preventScroll: true }); }));
  $('#view').querySelectorAll('.grphdr').forEach(h => {
    const toggle = () => { const k = st.cardsGroup + ':' + h.dataset.grp; st.groupsClosed[k] = !st.groupsClosed[k]; renderCards(); const again = $(`#view .grphdr[data-grp="${CSS.escape(h.dataset.grp)}"]`); if (again) again.focus({ preventScroll: true }); };
    h.addEventListener('click', toggle);
    h.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle(); } });
  });
  const setAll = closed => { $('#view').querySelectorAll('.grphdr').forEach(h => st.groupsClosed[st.cardsGroup + ':' + h.dataset.grp] = closed); renderCards(); };
  const ca = $('#grpAll'), ea = $('#grpNone');
  if (ca) ca.onclick = () => setAll(true);
  if (ea) ea.onclick = () => setAll(false);
}

/* A column with nothing in any row drawn (no IP anywhere, no one seen…) takes no room, not even its gap: the others get it. */
const FIT_COLS = { user: 'c-user', loc: 'c-loc', ip: 'c-ip', det: 'c-det', dir: 'c-dir', chips: 'c-chips', seen: 'seen' };
function fitColumns(){
  const box = /** @type {HTMLElement|null} */ ($('#cards')); if (!box) return;
  const rows = [...box.querySelectorAll(':scope .lrow')]; if (!rows.length) return;
  for (const [k, cls] of Object.entries(FIT_COLS)){
    const empty = rows.every(r => { const c = r.querySelector(':scope > .' + cls); return !c || (!c.textContent.trim() && !c.querySelector('svg, img, button, .chip')); });
    box.classList.toggle('no-' + k, empty);
    /* An empty value takes the column out of the grid (no width, no gap); its cells are not drawn (CSS no-…). */
    if (empty) box.style.setProperty('--w-' + k, ' '); else box.style.removeProperty('--w-' + k);
  }
}
export function renderCards(){ st.bulk = pickedInPool(); renderCardsBody(); addSearchHits(); bindPickBar(); }
/* Accept, Merge and Ignore on a card in Pending devices act on it straight away, without opening it. */
const rvAct = e => {
  const c = e.target.closest && e.target.closest('#view [data-rvc]'); if (!c) return false;
  e.preventDefault(); e.stopImmediatePropagation();
  const o = byId(c.dataset.rvid); if (o) reviewDo(c.dataset.rvc, [o]);
  return true;
};
document.addEventListener('click', rvAct, true);
/* They are buttons: Enter and Space click them like any other. */
/* The "Probably …" chip on a card opens Resolve instead of the card. */
document.addEventListener('click', e => {
  const c = evEl(e).closest && evEl(e).closest('#view [data-resolve]'); if (!c) return;
  e.preventDefault(); e.stopImmediatePropagation();
  resolveModal(c.dataset.resolve.split(',').map(byId).filter(Boolean));
}, true);
/* A room or an AD location in the list shows every device there instead of opening the card (Enter does the same). */
const goLoc = e => {
  const c = evEl(e).closest && evEl(e).closest('#view [data-goloc], #view [data-godirloc]'); if (!c) return;
  if (e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ') return;
  e.preventDefault(); e.stopImmediatePropagation();
  if ('goloc' in c.dataset){ st.loc = c.dataset.goloc; st.dirLoc = null; } else { st.dirLoc = c.dataset.godirloc; st.loc = null; }
  view(); window.scrollTo(0, 0);
};
document.addEventListener('click', goLoc, true);
document.addEventListener('keydown', goLoc, true);
/* The ports chip of a switch opens its Ports tab instead of the card. */
document.addEventListener('click', e => {
  const c = evEl(e).closest && evEl(e).closest('#view [data-goports]'); if (!c) return;
  e.preventDefault(); e.stopImmediatePropagation();
  openPorts(c.dataset.goports);
}, true);
/* Up and down arrows move between the rows of the list (to each row's name, which Enter opens). */
document.addEventListener('keydown', e => {
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  /* Not when the key went into a card over a chip (used-by.js takes Down there). */
  if (e.defaultPrevented) return;
  const row = evEl(e).closest && evEl(e).closest('#view .lrow'); if (!row || e.altKey || e.ctrlKey || e.metaKey) return;
  const rows = [...$('#view').querySelectorAll('.lrow')], i = rows.indexOf(row), next = rows[i + (e.key === 'ArrowDown' ? 1 : -1)];
  if (!next) return;
  e.preventDefault();
  const b = next.querySelector('.card-open'); if (b) { b.focus(); next.scrollIntoView({ block: 'nearest' }); }
});
/* When the search matches a person or a place, those come first as buttons. */
export function addSearchHits(){
  const q = st.q.trim().toLowerCase(); if (!q) return;
  /* Accents left out or written out find them too ("muller" Müller, "zurich" Zürich), as the search at the top. */
  const fq = fold(q), hit = v => !!v && (String(v).toLowerCase().includes(q) || fold(v).includes(fq));
  const people = USERS.filter(u => [u.name, u.login, u.dept].some(hit));
  const locs = LOCS.filter(hit);
  if (!people.length && !locs.length) return;
  /* Counted in one pass over the devices: a search that matches many people must not go through them once per person. */
  const count = new Map();
  for (const o of objs) if (o.user) count.set(o.user, (count.get(o.user) || 0) + 1);
  $('#view').insertAdjacentHTML('afterbegin', html`<div class="hits">${people.map(u => html`<button class="chip info" data-person="${u.name}" ${count.get(u.name) ? html`data-usedby="${u.id}"` : ''}>${u.name} · ${count.get(u.name) || 0} ${count.get(u.name) === 1 ? 'device' : 'devices'}</button>`)}${locs.map(l => html`<button class="chip ls" data-loc="${l}">${l}</button>`)}</div>`);
  $('#view').querySelectorAll('[data-person]:not([data-usedby])').forEach(b => b.onclick = () => showDevicesOf(b.dataset.person));
  bindUsedBy($('#view .hits'), b => personCard(USERS.find(u => u.id === /** @type {HTMLElement} */ (b).dataset.usedby)), { clickRuns: true });
  $('#view').querySelectorAll('[data-loc]').forEach(b => b.onclick = () => { st.loc = b.dataset.loc; st.q = ''; view(); });
}

