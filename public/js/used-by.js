/* A small card over a "Used by N computers" button: the computers, each with its user and how it reaches the printer
   (through a print server, at an address, by cable); a click on one opens it. It opens when the pointer rests on the
   button, when the button gets the focus from the keyboard, and on a click or tap (which keeps it open); it closes
   when the pointer leaves the button and the card, on Escape, and on a click elsewhere. One card at a time. */
import { tico } from './01-core.js';
import { html, rawHtml } from './html.js';

/** @typedef {{ pc: any, how?: string }} UsedByItem */
/** @typedef {{ title: string, sub?: string, items: UsedByItem[], foot?: { label: string, run: () => void } }} UsedByCard */

/** @type {HTMLElement|null} */ let card = null;
/** @type {HTMLElement|null} */ let owner = null;
let pinned = false, showT = 0, hideT = 0;
/* How the computer reaches the printer, in a few words, from the printer entry Lansweeper found on it. */
export const howText = p => !p ? '' : p.kind === 'share' ? `\\\\${p.host}\\${p.share}` : p.kind === 'ip' ? `Port ${p.ip}` : p.kind === 'usb' ? `By cable${p.port ? ` (${p.port})` : ''}` : p.port && /^wsd/i.test(p.port) ? 'On the network (WSD)' : p.port ? `Port ${p.port}` : 'On the network';

export function closeUsedBy(refocus = false){
  clearTimeout(showT); clearTimeout(hideT);
  const was = owner;
  if (card) card.remove();
  card = null; owner = null; pinned = false;
  if (was) was.setAttribute('aria-expanded', 'false');
  if (refocus && was && was.isConnected) was.focus();
}
function open(btn, data, pin){
  if (owner === btn && card){ if (pin) pinned = true; return; }
  closeUsedBy();
  owner = btn; pinned = !!pin;
  card = document.createElement('div');
  card.className = 'usedby-pop'; card.id = 'usedByPop';
  card.setAttribute('role', 'dialog'); card.setAttribute('aria-label', data.title);
  const n = data.items.length;
  card.innerHTML = String(html`<div class="ub-hdr">${data.title}${data.sub ? html`<div class="ub-sub">${data.sub}</div>` : ''}</div>
    ${n ? html`<ul class="ub-list">${data.items.map(({ pc, how }) => html`<li><button type="button" class="ub-row" data-open="${pc.id}" title="${`Open ${pc.name}`}">${rawHtml(tico(pc.type, 'tico sm'))}<span class="ub-name mono">${pc.name}</span><span class="ub-user">${pc.user || ''}</span>${how ? html`<span class="ub-how${/^(\\\\|Port )/.test(how) ? ' mono' : ''}">${how}</span>` : ''}</button></li>`)}</ul>` : html`<p class="ub-none">No computer prints to it, as far as Lansweeper knows.</p>`}
    ${data.foot ? html`<div class="ub-foot"><button type="button" class="link" data-ubfoot="1">${data.foot.label}</button></div>` : ''}`);
  document.body.append(card);
  btn.setAttribute('aria-expanded', 'true');
  if (!btn.id) btn.id = 'ub' + Math.random().toString(36).slice(2);
  /* Under the button, or above it when there is no room below; never past the window (a long list scrolls). */
  const r = btn.getBoundingClientRect(), room = window.innerHeight - 8;
  card.style.maxHeight = `${Math.max(160, Math.min(420, room - 16))}px`;
  const h = card.offsetHeight, below = r.bottom + 4, above = r.top - 4 - h;
  const top = below + h <= room ? below : above >= 8 ? above : Math.max(8, room - h);
  card.style.top = `${top + window.scrollY}px`;
  card.style.left = `${Math.max(8, Math.min(window.innerWidth - card.offsetWidth - 8, r.left)) + window.scrollX}px`;
  card.addEventListener('mouseenter', () => clearTimeout(hideT));
  card.addEventListener('mouseleave', () => { if (!pinned) later(); });
  const f = card.querySelector('[data-ubfoot]');
  if (f && data.foot) f.addEventListener('click', () => { const run = data.foot.run; closeUsedBy(); run(); });
  /* A computer opened from the card: the card goes with the view it was over. */
  card.querySelectorAll('[data-open]').forEach(b => b.addEventListener('click', () => setTimeout(() => closeUsedBy(), 0)));
}
const later = () => { clearTimeout(hideT); hideT = window.setTimeout(() => closeUsedBy(), 220); };

/* Wires the buttons [data-usedby] under root: dataOf(button) gives the card's content, or null for none. */
export function bindUsedBy(root, dataOf){
  if (!root) return;
  root.querySelectorAll('[data-usedby]').forEach(el => {
    const b = /** @type {HTMLElement} */ (el);
    b.setAttribute('aria-haspopup', 'dialog'); b.setAttribute('aria-expanded', 'false');
    const get = () => dataOf(b);
    b.addEventListener('mouseenter', e => {
      if (/** @type {PointerEvent} */ (e).pointerType === 'touch') return;
      clearTimeout(hideT); clearTimeout(showT);
      if (owner === b) return;
      showT = window.setTimeout(() => { const d = get(); if (d) open(b, d, false); }, 300);
    });
    b.addEventListener('mouseleave', () => { clearTimeout(showT); if (owner === b && !pinned) later(); });
    b.addEventListener('focus', () => { if (b.matches(':focus-visible')) { const d = get(); if (d) open(b, d, false); } });
    b.addEventListener('blur', () => { setTimeout(() => { if (owner === b && !pinned && !(card && card.contains(document.activeElement))) closeUsedBy(); }, 0); });
    b.addEventListener('click', e => {
      e.preventDefault(); e.stopPropagation();
      if (owner === b && pinned) { closeUsedBy(); return; }
      const d = get(); if (d) open(b, d, true);
    });
    b.addEventListener('keydown', e => {
      /* Down arrow goes into the card, to its first computer. */
      if (e.key === 'ArrowDown' && owner === b && card) { const first = /** @type {HTMLElement|null} */ (card.querySelector('button')); if (first) { e.preventDefault(); pinned = true; first.focus(); } }
    });
  });
}
if (typeof document !== 'undefined'){
  document.addEventListener('keydown', e => {
    if (!card) return;
    if (e.key === 'Escape'){ e.preventDefault(); e.stopPropagation(); closeUsedBy(true); return; }
    const t = /** @type {HTMLElement} */ (e.target);
    if (card.contains(t) && ['ArrowDown', 'ArrowUp'].includes(e.key)){
      const items = [.../** @type {NodeListOf<HTMLElement>} */ (card.querySelectorAll('button'))], i = items.indexOf(t);
      e.preventDefault();
      if (e.key === 'ArrowUp' && i <= 0) { if (owner) owner.focus(); return; }
      items[Math.min(items.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1))].focus();
    }
  }, true);
  document.addEventListener('click', e => { if (card && !card.contains(/** @type {Node} */ (e.target)) && !(owner && owner.contains(/** @type {Node} */ (e.target)))) closeUsedBy(); }, true);
  /* The view scrolled or drawn again: the card would float away from its button. */
  document.addEventListener('scroll', e => { if (card && !card.contains(/** @type {Node} */ (e.target))) closeUsedBy(); }, true);
  window.addEventListener('resize', () => closeUsedBy());
}
