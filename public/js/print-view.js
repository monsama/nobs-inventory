/* Print the list on screen: the devices the filters leave, as cards or as a table, in a page of its own made for paper
   (light, no buttons), with what was filtered and when. The browser's print dialog also saves it as a PDF. */
import { $, MORE_DOTS, filtered, menuHtml, relIndex, st, toast } from './01-core.js';
import { cardHtml, listHead, sortCards } from './views-cards.js';
import { tablePrintData } from './views-table.js';
import { dateText } from './dates.js';
import { html, rawHtml } from './html.js';

/* The download arrow of the export items in the ⋯ menus. */
export const EXPORT_ICON = '<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12M7 10l5 5 5-5M4 20h16"/></svg>';
/* The two ways to print the devices shown, as buttons of a ⋯ menu. */
export const printItems = () => String(html`<button type="button" data-print="cards">Print as a list<span class="muted">, the devices shown</span></button>
  <button type="button" data-print="table">Print as a table<span class="muted">, the columns of the Table</span></button>`);
/* The List's one menu (⋯): Save view… (admins) first, then export and print. */
export const printMenuHtml = (before = '') => menuHtml(MORE_DOTS, String(html`${before ? html`${rawHtml(before)}<hr class="msep">` : ''}<button type="button" data-goexport>${rawHtml(EXPORT_ICON)}Excel or CSV<span class="muted">, from the Table's columns</span></button><hr class="msep">${rawHtml(printItems())}`), { id: 'printMenu', cls: 'tb-more', btn: moreBtnAttrs([before && 'save view', 'export', 'print']) });
/* The ⋯ button's name: what its menu holds here (a viewer has no Save view, Pending devices no import). */
export const moreBtnAttrs = parts => { const t = parts.filter(Boolean).join(', '); return `aria-label="More: ${t}" title="${t.charAt(0).toUpperCase() + t.slice(1)}"`; };
export function bindPrintMenu(){
  document.querySelectorAll('#printMenu [data-print], #csvMenu [data-print]').forEach(b => b.addEventListener('click', () => {
    const box = /** @type {HTMLElement|null} */ (b.closest('.menubox')); if (box) try { box.hidePopover(); } catch { /* not open */ }
    printView(/** @type {HTMLElement} */ (b).dataset.print);
  }));
  /* Excel or CSV from the List: the Table has the columns, so it opens there with its ⋯ menu open. */
  const go = document.querySelector('#printMenu [data-goexport]');
  if (go) go.addEventListener('click', async () => {
    const box = /** @type {HTMLElement|null} */ (go.closest('.menubox')); if (box) try { box.hidePopover(); } catch { /* not open */ }
    st.tab = 'table'; (await import('./07-render.js')).render();
    const m = /** @type {HTMLElement|null} */ ($('#csvMenu .menubox')); if (m) try { m.showPopover(); /** @type {HTMLElement|null} */ (m.querySelector('button'))?.focus(); } catch { /* none */ }
  });
}

/* What narrows the list, as the bar above it says it ("Type: PC · Entra / Intune: Not in Intune"). */
const filterText = () => [...document.querySelectorAll('#fbar .fchip')].map(c => c.textContent.replace(/×\s*$/, '').replace(/\s+/g, ' ').trim()).filter(Boolean).join(' · ');

export function printView(kind){
  const w = window.open('', '_blank');
  if (!w){ toast('The browser blocked the print window. Allow pop-ups for this page and try again.'); return; }
  const what = st.scope === 'review' ? 'Pending devices' : st.scope ? 'Ignored devices' : 'Devices';
  const filters = filterText();
  let body, n;
  if (kind === 'table'){
    const t = tablePrintData(); n = t.rows.length;
    /* On paper: a column empty in every row is left out, and the code and name of a device are never broken over lines. */
    const keep = t.head.map((_, i) => !t.rows.length || t.rows.some(r => String(r[i] ?? '').trim() !== '')), nw = t.head.map(h => /^(Code|Name)$/.test(String(h)));
    const cls = i => nw[i] ? 'pv-nw' : '';
    body = html`<table class="pv-table"><thead><tr>${t.head.map((h, i) => keep[i] ? html`<th class="${cls(i)}">${h}</th>` : '')}</tr></thead><tbody>${t.rows.map(r => html`<tr>${r.map((v, i) => keep[i] ? html`<td class="${cls(i)}">${v}</td>` : '')}</tr>`)}</tbody></table>`;
  } else {
    const list = sortCards(filtered()), idx = relIndex(); n = list.length;
    /* The rows as on screen, the name as text (no buttons on paper). */
    body = html`<div id="cards" class="lst pv-list${st.scope ? ' pend' : ''}">${rawHtml(String(listHead(!!st.scope, false)))}${list.map(o => rawHtml(cardHtml(o, idx, false).replace(/<button type="button" class="nm card-open"[^>]*>([\s\S]*?)<\/button>/, '<span class="nm">$1</span>')))}</div>`;
  }
  const css = new URL('css/app.css', location.href).href;
  w.document.open();
  w.document.write(String(html`<!doctype html><html lang="en" data-theme="light"><head><meta charset="utf-8"><title>${what}${filters ? ' · ' + filters : ''}</title><link rel="stylesheet" href="${css}">
    <style>
      body{background:#fff;color:#111;padding:14px;height:auto;overflow:visible;display:block}
      .pv-table .pv-nw{white-space:nowrap}
      .pv-head{margin:0 0 10px}.pv-head h2{margin:0 0 2px;font-size:18px}.pv-head p{margin:0;color:#555;font-size:12px}
      *{-webkit-print-color-adjust:exact;print-color-adjust:exact}
      /* The list made for paper: small type, no ticks or buttons, the heading on every page. */
      .pv-list{margin:0!important;border:1px solid #bbb!important;overflow:visible!important}
      .pv-list .lhead{position:static!important;background:#f0f0f0!important;color:#333!important}
      /* No tick on paper (it is a button, hidden below): the icon is the first column. */
      .pv-list .lrow,.pv-list .lhead{gap:8px!important;padding:3px 6px!important;font-size:9.5px!important;min-height:22px!important;grid-template-columns:14px minmax(0,1.6fr) minmax(0,1fr) minmax(0,1.2fr) 70px minmax(0,1fr) minmax(0,1.2fr) 52px!important;grid-template-areas:none!important}
      .pv-list.pend .lrow,.pv-list.pend .lhead{grid-template-columns:14px minmax(0,1.2fr) minmax(0,1fr) minmax(0,1.2fr) 80px 70px minmax(0,1.4fr) 62px!important}
      .pv-list .lrow>*{grid-area:auto!important}
      .pv-list .lhead>span:first-child{display:none!important}
      /* Paper is narrow: the list's own narrow layout would leave out IP and Detail; here every column shows, and text
         wraps instead of being cut. */
      .pv-list .c-ip,.pv-list .c-det,.pv-list .lhead>.c-ip,.pv-list .lhead>.c-det{display:block!important}
      .pv-list .c-name.has-desc,.pv-list .c-loc.has-src{grid-template-rows:auto!important;padding:0!important}
      .pv-list .c-nl,.pv-list .nm,.pv-list .c-desc,.pv-list .c-ll,.pv-list .c-lsrc,.pv-list .c-loc,.pv-list .c-det,.pv-list .c-user{white-space:normal!important;overflow:visible!important;text-overflow:clip!important;height:auto!important;overflow-wrap:anywhere}
      .pv-list .c-chips{overflow:visible!important;flex-wrap:wrap!important;min-width:0}
      .pv-list .chip,.pv-list .st-ico{white-space:normal!important;max-width:100%}
      .pv-list,.pv-list .lrow,.pv-list .lhead{width:auto!important;min-width:0!important;max-width:100%!important;box-sizing:border-box}
      .pv-list .c-st{display:flex!important;flex:0 1 auto!important;flex-wrap:wrap;min-width:0}
      /* The name as plain lines: the name, then its description or serial; the same size as the rest. */
      .pv-list .c-name,.pv-list .c-name.has-desc,.pv-list .c-nl{display:block!important;height:auto!important}
      .pv-list .nm{font-size:10.5px!important;font-weight:700}
      .pv-list .c-nl .code{margin-left:4px}
      .pv-list .c-desc{display:block!important;font-size:9px!important;line-height:12px!important}
      .pv-list .c-lsrc{font-size:9px!important;line-height:12px!important}
      .pv-list .c-st{flex-wrap:wrap;gap:2px 4px}
      .pv-list .lrow{break-inside:avoid;border-top:1px solid #ddd!important}
      .pv-list .lrow>span{white-space:normal!important;overflow-wrap:anywhere}
      .pv-list .chip{font-size:8.5px;padding:0 4px;line-height:14px;height:auto}
      .pv-list button,.pv-list .cardtick,.pv-list .rv-acts{display:none!important}
      .pv-list .lh-sort{display:inline!important}
      .pv-table{border-collapse:collapse;width:100%;font-size:10.5px}
      .pv-table th,.pv-table td{border:1px solid #ccc;padding:3px 5px;text-align:left;vertical-align:top}
      .pv-table th{background:#f0f0f0}.pv-table thead{display:table-header-group}.pv-table tr{break-inside:avoid}
      @media print{body{padding:0}@page{margin:8mm${kind === 'table' ? ';size:landscape' : ''}}
}
    </style></head>
    <body><div class="pv-head"><h2>${what}</h2><p>${n} ${n === 1 ? 'device' : 'devices'}${filters ? ' · ' + filters : ''} · printed ${dateText(new Date().toISOString().slice(0, 10))}, ${new Date().toTimeString().slice(0, 5)}</p></div>${body}</body></html>`));
  w.document.close();
  setTimeout(() => { try { w.focus(); w.print(); } catch { /* the window was closed */ } }, 400);
}
