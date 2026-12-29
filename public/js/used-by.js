/* A small card over a count of devices ("Used by 3 computers", "12 devices", "Responsible for 4 devices"): the devices,
   each with its user and a detail (how it prints, the version installed, where it is); a click on one opens it. It
   opens when the pointer rests on the button, when the button gets the focus from the keyboard (Down arrow goes into
   it), and on a tap. A click does what the card's foot says (clickRuns: where the button always led); without that, a
   click keeps the card open. It closes when the pointer leaves the button and the card, on Escape, on a click
   elsewhere, when the page is drawn again, and when Tab leaves it. One card at a time, in the top layer (a popover), so
   it is over a dialog (Settings) as well; it sits beside its button, so the buttons of the rows below stay free. */
import { tico } from './01-core.js';
import { html, rawHtml } from './html.js';

/** @typedef {{ o?: any, pc?: any, how?: string, lines?: { text: string, cls?: string }[], user?: string, name?: string, label?: string, icon?: string, run?: () => void }} UsedByItem */
/* icon: an svg of the app's own (it goes in as it is), never data. label: what a click on the entry does, read out and in its tooltip. */
/* An item is a device (o, or pc: opens it), or an entry of another kind (name, icon: an svg, run: what a click on it does). */
/** @typedef {{ title: string, sub?: string, items: UsedByItem[], none?: string, more?: number, foot?: { label: string, run: () => void } }} UsedByCard */

/** @type {HTMLElement|null} */ let card = null;
/** @type {HTMLElement|null} */ let owner = null;
let pinned = false, showT = 0, hideT = 0, refocusing = false, openedAt = 0, watchT = 0;
/* The most devices a card lists; the rest are counted under them (the foot shows them all). */
export const CARD_MAX = 40;
/* How the computer reaches the printer, in a few words, from the printer entry Lansweeper found on it. */
export const howText = p => !p ? '' : p.kind === 'share' ? `\\\\${p.host}\\${p.share}` : p.kind === 'ip' ? `Port ${p.ip}` : p.kind === 'usb' ? `By cable${p.port ? ` (${p.port})` : ''}` : p.port && /^wsd/i.test(p.port) ? 'On the network (WSD)' : p.port ? `Port ${p.port}` : 'On the network';

export function closeUsedBy(refocus = false){
  clearTimeout(showT); clearTimeout(hideT); clearInterval(watchT);
  const was = owner;
  if (card){ try { card.hidePopover(); } catch { /* not shown */ } card.remove(); }
  card = null; owner = null; pinned = false;
  if (was){ was.setAttribute('aria-expanded', 'false'); was.removeAttribute('aria-controls'); }
  /* Back on its button, which does not open the card again. */
  if (refocus && was && was.isConnected){ refocusing = true; try { was.focus(); } finally { refocusing = false; } }
}
/* Where the card goes: beside the button (right, else left) where it fits, so the rows under it stay free; on a narrow
   screen under or over it, on the side with more room. Kept inside the window, and inside the dialog it is in. */
function place(btn){
  const r = btn.getBoundingClientRect(), dlg = btn.closest('dialog');
  const box = dlg ? dlg.getBoundingClientRect() : { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight };
  const L = Math.max(8, box.left + 8), T = Math.max(8, box.top + 8), R = Math.min(window.innerWidth - 8, box.right - 8), B = Math.min(window.innerHeight - 8, box.bottom - 8);
  const w = card.offsetWidth, gap = 8;
  let left, top, maxH;
  if (r.right + gap + w <= R || r.left - gap - w >= L) {
    left = r.right + gap + w <= R ? r.right + gap : r.left - gap - w;
    maxH = Math.min(420, B - T);
    card.style.maxHeight = `${maxH}px`;
    top = Math.min(Math.max(T, r.top - 8), B - card.offsetHeight);
  } else {
    const below = B - r.bottom - 4, above = r.top - 4 - T, down = below >= above;
    maxH = Math.max(120, Math.min(420, down ? below : above));
    card.style.maxHeight = `${maxH}px`;
    top = down ? r.bottom + 4 : r.top - 4 - card.offsetHeight;
    left = Math.max(L, Math.min(R - w, r.left));
  }
  card.style.top = `${Math.max(T, top)}px`;
  card.style.left = `${Math.max(L, left)}px`;
}
function open(btn, data, pin){
  if (owner === btn && card){ if (pin) pinned = true; return; }
  closeUsedBy();
  if (!btn.isConnected) return;
  owner = btn; pinned = !!pin; openedAt = Date.now();
  card = document.createElement('div');
  card.className = 'usedby-pop'; card.id = 'usedByPop';
  card.setAttribute('role', 'dialog'); card.setAttribute('aria-label', data.title);
  card.setAttribute('popover', 'manual');
  const items = data.items.slice(0, CARD_MAX), more = data.items.length - items.length + (data.more || 0);
  card.innerHTML = String(html`<div class="ub-hdr">${data.title}${data.sub ? html`<div class="ub-sub">${data.sub}</div>` : ''}</div>
    ${items.length ? html`<ul class="ub-list">${items.map((it, i) => { const o = it.o || it.pc, user = 'user' in it ? it.user : (o && o.user) || '';
      const how = it.lines && it.lines.length ? html`<span class="ub-how ub-lines">${it.lines.map(l => html`<span class="${l.cls || ''}">${l.text}</span>`)}</span>` : it.how ? html`<span class="ub-how${/^(\\\\|Port )/.test(it.how) ? ' mono' : ''}">${it.how}</span>` : '';
      return o ? html`<li><button type="button" class="ub-row" data-open="${o.id}" title="${`Open ${o.name}`}">${rawHtml(tico(o.type, 'tico sm'))}<span class="ub-name mono">${o.name}</span><span class="ub-user">${user || ''}</span>${how}</button></li>`
        : html`<li><button type="button" class="ub-row" data-ubi="${i}" ${it.label ? html`title="${it.label}" aria-label="${it.label}"` : ''}${it.run ? '' : ' disabled'}><span class="tico sm ub-ico" aria-hidden="true">${rawHtml(it.icon || '')}</span><span class="ub-name mono">${it.name || ''}</span><span class="ub-user">${user || ''}</span>${how}</button></li>`; })}</ul>
      ${more > 0 ? html`<p class="ub-more">and ${more} more</p>` : ''}` : html`<p class="ub-none">${data.none || 'No devices.'}</p>`}
    ${data.foot ? html`<div class="ub-foot"><button type="button" class="link" data-ubfoot="1">${data.foot.label}</button></div>` : ''}`);
  /* Inside a dialog it was opened from: outside it, a modal dialog leaves nothing to click. */
  (btn.closest('dialog') || document.body).append(card);
  try { card.showPopover(); } catch { /* without the top layer: over the page all the same */ }
  btn.setAttribute('aria-expanded', 'true'); btn.setAttribute('aria-controls', 'usedByPop');
  place(btn);
  /* Its button drawn away (a list drawn again by a search, a sync, a change elsewhere): the card goes too. */
  watchT = window.setInterval(() => { if (owner && !owner.isConnected) closeUsedBy(); }, 400);
  card.addEventListener('mouseenter', () => clearTimeout(hideT));
  card.addEventListener('mouseleave', () => { if (!pinned) later(); });
  const f = card.querySelector('[data-ubfoot]');
  if (f && data.foot) f.addEventListener('click', () => { const run = data.foot.run; closeUsedBy(); run(); });
  /* A device opened from the card: a dialog it was over (Settings) closes first, the card goes with the view. */
  const inDialog = !!btn.closest('dialog');
  card.querySelectorAll('[data-ubi]').forEach(b => b.addEventListener('click', () => { const it = items[+(/** @type {HTMLElement} */ (b).dataset.ubi)]; closeUsedBy(); if (it && it.run) it.run(); }));
  card.querySelectorAll('[data-open]').forEach(b => b.addEventListener('click', () => {
    if (inDialog) document.dispatchEvent(new CustomEvent('ni:closemodal'));
    setTimeout(() => closeUsedBy(), 0);
  }));
}
const later = () => { clearTimeout(hideT); hideT = window.setTimeout(() => closeUsedBy(), 220); };
/* The element the focus goes to after (or before) el in the page, for Tab out of the card. */
function nextFocusable(el, back){
  const all = [.../** @type {NodeListOf<HTMLElement>} */ (document.querySelectorAll('a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])'))]
    .filter(x => !x.closest('#usedByPop') && !x.hasAttribute('disabled') && x.tabIndex >= 0 && x.offsetParent !== null);
  const i = all.indexOf(el);
  return i < 0 ? null : all[i + (back ? -1 : 1)] || null;
}

/* Wires the buttons [data-usedby] under root: dataOf(button) gives the card's content, or null for none.
   clickRuns: a mouse click (or Enter) does what the card's foot does (where the button led before); a tap shows the card. */
export function bindUsedBy(root, dataOf, { clickRuns = false } = {}){
  if (!root) return;
  root.querySelectorAll('[data-usedby]').forEach(el => {
    const b = /** @type {HTMLElement} */ (el);
    if (b.dataset.ubBound) return;
    b.dataset.ubBound = '1';
    /* Enter goes where the button always went; the card is a list to look at, reached with the Down arrow. */
    if (!clickRuns) b.setAttribute('aria-haspopup', 'dialog');
    b.setAttribute('aria-expanded', 'false'); b.setAttribute('aria-keyshortcuts', 'ArrowDown');
    const get = () => dataOf(b);
    /* The card's data, or a promise of it (lines read from the server first): opened once it is there. */
    const withData = (d, f) => { if (d && typeof d.then === 'function') d.then(x => { if (x && b.isConnected) f(x); }); else if (d) f(d); };
    let touch = false;
    b.addEventListener('pointerdown', e => { touch = e.pointerType === 'touch'; });
    /* A mouse on a laptop with a touch screen: after a tap, the mouse shows the card again on resting. */
    b.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') touch = false; });
    b.addEventListener('mouseenter', () => {
      clearTimeout(hideT); clearTimeout(showT);
      if (owner === b) return;
      showT = window.setTimeout(() => { if (touch) return; withData(get(), d => { if (b.matches(':hover') || b === document.activeElement) open(b, d, false); }); }, 300);
    });
    b.addEventListener('mouseleave', () => { clearTimeout(showT); if (owner === b && !pinned) later(); });
    b.addEventListener('focus', () => { if (!refocusing && b.matches(':focus-visible')) withData(get(), d => open(b, d, false)); });
    b.addEventListener('blur', () => { setTimeout(() => { if (owner === b && !pinned && !(card && card.contains(document.activeElement))) closeUsedBy(); }, 0); });
    b.addEventListener('click', e => {
      e.preventDefault(); e.stopPropagation();
      const d = get();
      /* A mouse click (or Enter) goes where the button always went; a tap shows the card first. */
      if (clickRuns && !touch && d && typeof d.then !== 'function' && d.foot) { closeUsedBy(); d.foot.run(); return; }
      if (owner === b && pinned) { closeUsedBy(); return; }
      withData(d, x => open(b, x, true));
    });
    b.addEventListener('keydown', e => {
      /* A mark that is not a button (role="button", as Edited in the list) answers Enter and Space as a button does. */
      if ((e.key === 'Enter' || e.key === ' ') && b.tagName !== 'BUTTON' && b.getAttribute('role') === 'button') { e.preventDefault(); e.stopPropagation(); b.click(); return; }
      /* Down arrow goes into the card, to its first device (opened first when it is not). */
      if (e.key !== 'ArrowDown') return;
      e.preventDefault();
      const into = () => { const first = card && /** @type {HTMLElement|null} */ (card.querySelector('button:not([disabled])')); if (first) { pinned = true; first.focus(); } };
      if (owner !== b || !card) withData(get(), d => { open(b, d, true); into(); }); else into();
    });
  });
}
if (typeof document !== 'undefined'){
  document.addEventListener('keydown', e => {
    if (!card) return;
    if (owner && !owner.isConnected) { closeUsedBy(); return; }
    if (e.key === 'Escape'){ e.preventDefault(); e.stopPropagation(); closeUsedBy(true); return; }
    const t = /** @type {HTMLElement} */ (e.target);
    if (!card.contains(t)) return;
    /* Tab leaves the card to where it would have gone from its button: the card is not where the page goes on. */
    if (e.key === 'Tab'){ e.preventDefault(); const from = owner, to = from && nextFocusable(from, e.shiftKey); closeUsedBy(); (e.shiftKey ? from : to || from)?.focus(); return; }
    if (['ArrowDown', 'ArrowUp'].includes(e.key)){
      const items = [.../** @type {NodeListOf<HTMLElement>} */ (card.querySelectorAll('button:not([disabled])'))], i = items.indexOf(t);
      e.preventDefault();
      if (e.key === 'ArrowUp' && i <= 0) { if (owner) { refocusing = true; try { owner.focus(); } finally { refocusing = false; } } return; }
      items[Math.min(items.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1))].focus();
    }
  }, true);
  document.addEventListener('click', e => { if (card && !card.contains(/** @type {Node} */ (e.target)) && !(owner && owner.contains(/** @type {Node} */ (e.target)))) closeUsedBy(); }, true);
  /* The view scrolled (not by the focus that opened it, a moment ago) or drawn again: the card would float away from its
     button, or stay over a button that is gone. */
  document.addEventListener('scroll', e => { if (card && !card.contains(/** @type {Node} */ (e.target)) && Date.now() - openedAt > 150) closeUsedBy(); }, true);
  document.addEventListener('ni:redraw', () => { if (card) closeUsedBy(); });
  window.addEventListener('resize', () => closeUsedBy());
}
