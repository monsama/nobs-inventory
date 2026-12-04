/* A small card over a count of devices ("Used by 3 computers", "12 devices", "Responsible for 4 devices"): the devices,
   each with its user and a detail (how it prints, the version installed, where it is); a click on one opens it. It
   opens when the pointer rests on the button, when the button gets the focus from the keyboard, and on a tap; a click
   keeps it open, or, where the button led somewhere before (clickRuns), still goes there, the card's foot saying so.
   It closes when the pointer leaves the button and the card, on Escape, and on a click elsewhere. One card at a time,
   shown in the top layer, so it is over a dialog (Settings) as well. */
import { tico } from './01-core.js';
import { html, rawHtml } from './html.js';

/** @typedef {{ o?: any, pc?: any, how?: string, user?: string }} UsedByItem */
/** @typedef {{ title: string, sub?: string, items: UsedByItem[], none?: string, more?: number, foot?: { label: string, run: () => void } }} UsedByCard */

/** @type {HTMLElement|null} */ let card = null;
/** @type {HTMLElement|null} */ let owner = null;
let pinned = false, showT = 0, hideT = 0, refocusing = false;
/* The most devices a card lists; the rest are counted under them (the foot shows them all). */
export const CARD_MAX = 40;
/* How the computer reaches the printer, in a few words, from the printer entry Lansweeper found on it. */
export const howText = p => !p ? '' : p.kind === 'share' ? `\\\\${p.host}\\${p.share}` : p.kind === 'ip' ? `Port ${p.ip}` : p.kind === 'usb' ? `By cable${p.port ? ` (${p.port})` : ''}` : p.port && /^wsd/i.test(p.port) ? 'On the network (WSD)' : p.port ? `Port ${p.port}` : 'On the network';

export function closeUsedBy(refocus = false){
  clearTimeout(showT); clearTimeout(hideT);
  const was = owner;
  if (card){ try { card.hidePopover(); } catch { /* not shown */ } card.remove(); }
  card = null; owner = null; pinned = false;
  if (was) was.setAttribute('aria-expanded', 'false');
  /* Back on its button, which does not open the card again. */
  if (refocus && was && was.isConnected){ refocusing = true; try { was.focus(); } finally { refocusing = false; } }
}
function open(btn, data, pin){
  if (owner === btn && card){ if (pin) pinned = true; return; }
  closeUsedBy();
  owner = btn; pinned = !!pin;
  card = document.createElement('div');
  card.className = 'usedby-pop'; card.id = 'usedByPop';
  card.setAttribute('role', 'dialog'); card.setAttribute('aria-label', data.title);
  card.setAttribute('popover', 'manual');
  const items = data.items.slice(0, CARD_MAX), more = data.items.length - items.length + (data.more || 0);
  card.innerHTML = String(html`<div class="ub-hdr">${data.title}${data.sub ? html`<div class="ub-sub">${data.sub}</div>` : ''}</div>
    ${items.length ? html`<ul class="ub-list">${items.map(it => { const o = it.o || it.pc, user = 'user' in it ? it.user : o.user || '';
      return html`<li><button type="button" class="ub-row" data-open="${o.id}" title="${`Open ${o.name}`}">${rawHtml(tico(o.type, 'tico sm'))}<span class="ub-name mono">${o.name}</span><span class="ub-user">${user || ''}</span>${it.how ? html`<span class="ub-how${/^(\\\\|Port )/.test(it.how) ? ' mono' : ''}">${it.how}</span>` : ''}</button></li>`; })}</ul>
      ${more > 0 ? html`<p class="ub-more">and ${more} more</p>` : ''}` : html`<p class="ub-none">${data.none || 'No devices.'}</p>`}
    ${data.foot ? html`<div class="ub-foot"><button type="button" class="link" data-ubfoot="1">${data.foot.label}</button></div>` : ''}`);
  /* Inside a dialog it was opened from: outside it, a modal dialog leaves nothing to click. */
  (btn.closest('dialog') || document.body).append(card);
  try { card.showPopover(); } catch { /* without the top layer: over the page all the same */ }
  btn.setAttribute('aria-expanded', 'true');
  /* Under the button, or above it when there is no room below; never past the window (a long list scrolls). */
  const r = btn.getBoundingClientRect(), room = window.innerHeight - 8;
  card.style.maxHeight = `${Math.max(160, Math.min(420, room - 16))}px`;
  const h = card.offsetHeight, below = r.bottom + 4, above = r.top - 4 - h;
  const top = below + h <= room ? below : above >= 8 ? above : Math.max(8, room - h);
  card.style.top = `${top}px`;
  card.style.left = `${Math.max(8, Math.min(window.innerWidth - card.offsetWidth - 8, r.left))}px`;
  card.addEventListener('mouseenter', () => clearTimeout(hideT));
  card.addEventListener('mouseleave', () => { if (!pinned) later(); });
  const f = card.querySelector('[data-ubfoot]');
  if (f && data.foot) f.addEventListener('click', () => { const run = data.foot.run; closeUsedBy(); run(); });
  /* A device opened from the card: a dialog it was over (Settings) closes first, the card goes with the view. */
  const inDialog = !!btn.closest('dialog');
  card.querySelectorAll('[data-open]').forEach(b => b.addEventListener('click', () => {
    if (inDialog) document.dispatchEvent(new CustomEvent('ni:closemodal'));
    setTimeout(() => closeUsedBy(), 0);
  }));
}
const later = () => { clearTimeout(hideT); hideT = window.setTimeout(() => closeUsedBy(), 220); };

/* Wires the buttons [data-usedby] under root: dataOf(button) gives the card's content, or null for none.
   clickRuns: a mouse click does what the card's foot does (where the button led before); a tap shows the card. */
export function bindUsedBy(root, dataOf, { clickRuns = false } = {}){
  if (!root) return;
  root.querySelectorAll('[data-usedby]').forEach(el => {
    const b = /** @type {HTMLElement} */ (el);
    if (b.dataset.ubBound) return;
    b.dataset.ubBound = '1';
    b.setAttribute('aria-haspopup', 'dialog'); b.setAttribute('aria-expanded', 'false');
    const get = () => dataOf(b);
    let touch = false;
    b.addEventListener('pointerdown', e => { touch = e.pointerType === 'touch'; });
    b.addEventListener('mouseenter', () => {
      clearTimeout(hideT); clearTimeout(showT);
      if (owner === b) return;
      showT = window.setTimeout(() => { if (touch) return; const d = get(); if (d) open(b, d, false); }, 300);
    });
    b.addEventListener('mouseleave', () => { clearTimeout(showT); if (owner === b && !pinned) later(); });
    b.addEventListener('focus', () => { if (!refocusing && b.matches(':focus-visible')) { const d = get(); if (d) open(b, d, false); } });
    b.addEventListener('blur', () => { setTimeout(() => { if (owner === b && !pinned && !(card && card.contains(document.activeElement))) closeUsedBy(); }, 0); });
    b.addEventListener('click', e => {
      e.preventDefault(); e.stopPropagation();
      const d = get();
      /* A mouse click (or Enter) goes where the button always went; a tap shows the card first. */
      if (clickRuns && !touch && d && d.foot) { closeUsedBy(); d.foot.run(); return; }
      if (owner === b && pinned) { closeUsedBy(); return; }
      if (d) open(b, d, true);
    });
    b.addEventListener('keydown', e => {
      /* Down arrow goes into the card, to its first device. */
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
