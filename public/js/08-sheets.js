/* Entry sheets: what a person gets on their first day. Their devices and the initial password of their Windows (AD)
   account, printed and signed. IT sets that password in AD with "User must change password at next logon"; the app
   never writes to AD. The server keeps each sheet encrypted, so it can be printed again; the password goes from the
   kept sheet once it is marked as changed, and at the latest after a set number of days. */
import { dateText } from './dates.js';
import { $$, $, COMPANY, objs, toast } from './01-core.js';
import { html, rawHtml } from './html.js';
import { closeModal, modal } from './19-modal.js';
import { flushSave } from './07-render.js';
import { SHEET_LANGS, sheetLang, sheetTexts } from './sheet-texts.js';

const call = async (method, url, body) => {
  const r = await fetch(url, { method, credentials: 'same-origin', headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'The server refused it (' + r.status + ').');
  return j;
};
/* A day as the rest of the app writes it, 25.10.2026, as on the PDF. */
const day = dateText;

/* The look of a printed sheet. Used for printing from the page and in the downloaded file, so both are the same. */
const SHEET_CSS = `.sheet{font:13px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#111;background:#fff;max-width:720px;margin:0 auto;padding:8px 4px}
.sheet .top{display:grid;grid-template-columns:1fr auto;align-items:end;gap:8px 12px;border-bottom:2px solid #111;padding-bottom:10px;margin-bottom:16px}
.sheet .top .logo{grid-column:1 / -1;line-height:0;margin-bottom:10px}
.sheet .top svg{width:34px;height:34px}
.sheet .top img{max-width:220px;max-height:56px;object-fit:contain}
.sheet .top .brand{font-size:13px;color:#444}
.sheet .top h1{font-size:22px;margin:0}
.sheet .top .meta{text-align:right;font-size:12px;color:#444}
.sheet h2{font-size:14px;margin:18px 0 6px;text-transform:uppercase;letter-spacing:.04em;color:#333}
.sheet dl{display:grid;grid-template-columns:170px 1fr;gap:4px 12px;margin:0}
.sheet dt{color:#555}.sheet dd{margin:0;font-weight:600}
.sheet table{width:100%;border-collapse:collapse;font-size:12px}
.sheet th,.sheet td{border:1px solid #999;padding:5px 7px;text-align:left;vertical-align:top}
.sheet th{background:#eee}
.sheet .pw{border:2px solid #111;border-radius:6px;padding:10px 14px;margin-top:4px}
.sheet .pw .val{font:600 22px/1.3 ui-monospace,"Cascadia Mono",Consolas,monospace;letter-spacing:.06em;margin:4px 0 6px}
.sheet .pw p{margin:0;font-size:12px}
.sheet .gone{color:#555;font-style:italic}
.sheet .note{white-space:pre-wrap;border-left:3px solid #999;padding-left:10px}
.sheet .sign{display:grid;grid-template-columns:1fr 1fr;gap:32px;margin-top:34px}
.sheet .sign div{border-top:1px solid #111;padding-top:4px;font-size:12px;color:#444}
.sheet .confirm{margin-top:18px}
.sheet .stamp{font-size:10px;color:#666;margin:0 0 10px}
@page{margin:0}
@media print{.sheet{max-width:none;margin:0;padding:12mm 16mm 14mm}}`;

let logo = '';
const loadLogo = async () => { if (!logo) logo = await fetch('logo.svg').then(r => r.ok ? r.text() : '').catch(() => ''); return logo; };

/* A person's entry sheet as HTML, for the dialog and for printing: their details, the first password (or why it is
   gone), the devices handed out and the lines to sign. logoSvg is used when the company has set no logo. */
export function sheetHtml(sh, logoSvg = '', { stamp = '' } = {}){
  const t = sheetTexts(sh.lang), [before, after] = t.asBefore;
  const devices = sh.devices.length ? html`<table><thead><tr>${t.cols.map(c => html`<th>${c}</th>`)}</tr></thead><tbody>${
    sh.devices.map(d => html`<tr><td>${d.code}</td><td>${d.type}</td><td>${d.name}</td><td>${d.model}</td><td>${d.serial}</td></tr>`)}</tbody></table>`
    : html`<p class="gone">${t.none}</p>`;
  const pw = sh.password
    ? html`<div class="pw"><p>${t.pwLabel}</p><div class="val">${sh.password}</div>
      <p>${t.pwNote}</p></div>`
    : sh.passwordOnce ? html`<p class="gone">${t.once}</p>`
    : sh.noPassword ? html`<p>${before}${sh.login && html` <b>${sh.login}</b>`}${after === '.' ? '.' : ' ' + after}</p>`
    : html`<p class="gone">${t.gone(String(sh.passwordDays || 14))}</p>`;
  return html`<div class="sheet" lang="${sheetLang(sh.lang)}">${stamp && html`<div class="stamp">${stamp}</div>`}
    <div class="top"><div class="logo">${COMPANY.logo ? html`<img src="${COMPANY.logo}" alt="">` : rawHtml(logoSvg)}</div><div><div class="brand">${COMPANY.name || 'NOBS Inventory'}</div><h1>${sh.noPassword ? t.handout : t.title}</h1></div><div class="meta">${t.issued(day(sh.issued))}<br>${t.by(sh.by)}</div></div>
    <h2>${t.person}</h2>
    <dl><dt>${t.name}</dt><dd>${sh.person.name}</dd><dt>${t.dept}</dt><dd>${sh.person.dept || '-'}</dd>${['title', 'office', 'manager', 'mail'].filter(f => sh.person[f]).map(f => html`<dt>${t.profile[f]}</dt><dd>${sh.person[f]}</dd>`)}<dt>${t.login}</dt><dd>${sh.login}</dd></dl>
    <h2>${t.signin}</h2>${pw}
    <h2>${t.devices}</h2>${devices}
    ${sh.note && html`<h2>${t.note}</h2><div class="note">${sh.note}</div>`}
    <p class="confirm">${t.confirm}</p>
    <div class="sign"><div>${t.signPerson(sh.person.name)}</div><div>${t.signIt}</div></div>
  </div>`;
}

/* When it is printed, as the rest of the app writes a day and time: 01.12.2026, 10:42. */
const printedAt = () => { const d = new Date(); return `${dateText(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`)}, ${d.toTimeString().slice(0, 5)}`; };
/* Printing from the page: the sheet is put in the page on its own, everything else is hidden while printing. The page
   has no margin, so the browser prints no header or footer of its own (the app's name, the address); the sheet keeps
   its margins itself and shows when it was printed, top left. */
async function printSheet(sh){
  const svg = await loadLogo();
  document.getElementById('printHost')?.remove();
  const host = Object.assign(document.createElement('div'), { id: 'printHost' });
  host.innerHTML = String(html`<style>${rawHtml(SHEET_CSS)}
    @media screen{#printHost{display:none}}
    @media print{body>:not(#printHost){display:none!important}body{background:#fff!important}}</style>${sheetHtml(sh, svg, { stamp: printedAt() })}`);
  document.body.appendChild(host);
  /* The company's logo is an image: printed before it is loaded (the first time, before the browser keeps it), the sheet
     would have none. Printed once it is there, or after 3 seconds at most. */
  await Promise.race([
    Promise.all([...host.querySelectorAll('img')].map(i => i.decode().catch(() => {}))),
    new Promise(r => setTimeout(r, 3000)),
  ]);
  const done = () => { host.remove(); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  window.print();
}
const stateText = (s, days) => s.password === 'kept'
  ? html`<span class="chip warn" title="The password is on the kept sheet until it is marked as changed">On the sheet until ${day(new Date(new Date(s.created).getTime() + days * 86400000).toISOString())}</span>`
  : s.password === 'none' ? html`<span class="chip">No password</span>`
  : s.password === 'once' ? html`<span class="chip" title="Typed by hand and printed once: never stored">Printed once, not kept</span>`
  : s.password === 'changed' ? html`<span class="chip ok">Changed</span>` : html`<span class="chip kept" title="Removed after ${days} days">Removed</span>`;

/* The language last chosen for a sheet, in this browser; English the first time. */
const lastLang = () => { try { return sheetLang(localStorage.getItem('ni-sheet-lang')); } catch { return 'en'; } };
/* The window in Settings → Users: a new sheet for the person, and the sheets kept for them. */
/* only: the sheet is made from one device, so only that one is ticked (the person may have others already). */
export async function sheetModal(u, fresh = null, { only = null } = {}){
  await flushSave();
  let list;
  try { list = await call('GET', 'api/sheets?user=' + encodeURIComponent(u.id)); }
  catch (e) { toast(e.message); return; }
  const days = list.passwordDays;
  const mine = objs.filter(o => String(o.uid) === String(u.id));
  const devs = mine.length ? mine.map(o => html`<label class="pchk"><input type="checkbox" data-sdev="${o.id}"${!only || String(o.id) === String(only) ? ' checked' : ''}> ${o.name} <span class="note">${[o.code, o.model, o.serial].filter(Boolean).join(' · ')}</span></label>`)
    : html`<p class="note">${u.name} has no devices in the inventory. Give them their devices first, or make a sheet without devices.</p>`;
  const kept = list.sheets.length ? html`<table class="grid mini" style="min-width:820px;table-layout:fixed"><colgroup><col style="width:17%"><col style="width:17%"><col style="width:25%"><col style="width:41%"></colgroup><thead><tr><th>Issued</th><th>By</th><th>Password</th><th></th></tr></thead><tbody>${
    list.sheets.map(s => html`<tr><td>${day(s.created)}</td><td>${s.by}</td><td>${stateText(s, days)}</td>
      <td class="act"><div class="sheet-acts"><button data-sprint="${s.id}">Print</button><a class="btnlink" href="api/sheets/${encodeURIComponent(s.id)}/pdf" download>Download PDF</a>${s.password === 'kept' && html`<button data-schanged="${s.id}" title="The person has signed in and chosen their own password: remove it from the kept sheet">Password changed</button>`}<button class="icon ghost" data-sdel="${s.id}" aria-label="Delete this sheet">×</button></div></td></tr>`)}</tbody></table>`
    : html`<p class="note">No sheet has been made for this person yet.</p>`;
  const made = fresh && fresh.sheet.password && html`<div class="panelbox sheet-new"><div class="hdr">New initial password</div><div style="padding:10px 12px;display:flex;flex-direction:column;gap:8px">
      <div class="sheet-pw"><code class="mono" id="sheetPw">${fresh.sheet.password}</code><button id="sheetCopy">Copy</button></div>
      <p class="note">Set it on the AD account <b class="mono">${fresh.sheet.login}</b> with "User must change password at next logon". It is printed on the sheet.</p></div></div>`;
  modal(html`<div class="mh">Entry sheet for ${u.name}</div>
    <div class="mb">${made}
      <div class="panelbox"><div class="hdr">New sheet</div>
        <p class="note">The sheet lists the devices handed out and the initial password for the person's Windows account. Set that password in Active Directory with "User must change password at next logon". The app does not change anything in AD.</p>
        <div class="form sheet-form" style="padding:10px 12px">
          <label for="sheetLogin">Windows sign-in name</label><input id="sheetLogin" class="mono" autocomplete="off" value="${u.login || ''}">
          <label for="sheetPwOn">Password</label><div class="sheet-pwopt"><label class="pchk"><input type="checkbox" id="sheetPwOn"${only ? '' : ' checked'}> <span>A new initial password for the Windows account</span></label>
            <div class="sheet-pwhow" id="sheetPwHow"${only ? ' hidden' : ''}>
              <label class="pchk"><input type="radio" name="sheetPwHow" value="make" checked> <span>Let the app make one: kept on the sheet until marked as changed, at most ${days} days</span></label>
              <label class="pchk"><input type="radio" name="sheetPwHow" value="own" id="sheetPwOwnOn"> <span>Type one: printed on this copy only, never stored</span></label>
              <input id="sheetPwOwn" class="mono" type="text" autocomplete="off" spellcheck="false" maxlength="128" data-lpignore="true" data-1p-ignore placeholder="The password you set in AD" aria-label="Initial password, typed by hand" hidden>
            </div><p class="note">Leave it off when the person already has their account.</p></div>
          <label>Devices</label><div class="sheet-devs">${devs}</div>
          <label for="sheetNote">Note</label><textarea id="sheetNote" rows="2" maxlength="500" placeholder="First day, desk, anything else to write on the sheet"></textarea>
        </div>
        <div class="addrel" style="padding:10px 12px"><button id="sheetMake" class="primary">Make sheet and print</button><label class="sheet-lang"><span>Language of the sheet</span><select id="sheetLang">${Object.entries(SHEET_LANGS).map(([k, v]) => html`<option value="${k}"${k === lastLang() ? ' selected' : ''}>${v}</option>`)}</select></label><span class="note" id="sheetErr"></span></div></div>
      <div class="panelbox"><div class="hdr">Kept sheets <span class="cnt">${list.sheets.length}</span></div>
        <p class="note">Kept encrypted on the server, to print again. The password stays on a kept sheet until it is marked as changed, at most ${days} days.</p>
        <div style="overflow-x:auto;padding:10px 12px">${kept}</div></div>
    </div>
    <div class="mf"><button id="sheetClose">Close</button></div>`, 'wide');
  $('#sheetClose').onclick = closeModal;
  if (fresh && $('#sheetCopy')) $('#sheetCopy').onclick = () => navigator.clipboard.writeText(fresh.sheet.password).then(() => toast('Password copied'), () => toast('Copy it by hand: the browser does not allow it.'));
  /* A password typed by hand: the field shows with its choice; it goes onto the printed sheet and nowhere else. */
  const how = () => { const on = $('#sheetPwOn').checked, own = on && $('#sheetPwOwnOn').checked; $('#sheetPwHow').hidden = !on; $('#sheetPwOwn').hidden = !own; return own; };
  $('#sheetPwOn').onchange = how;
  /* Enter in the sign-in name or the typed password makes the sheet, as the button does. */
  for (const id of ['#sheetLogin', '#sheetPwOwn']) $(id).addEventListener('keydown', e => { if (e.key === 'Enter' && !e.isComposing){ e.preventDefault(); $('#sheetMake').click(); } });
  $$('[name="sheetPwHow"]').forEach(r => r.onchange = () => { if (how()) $('#sheetPwOwn').focus(); });
  $('#sheetMake').onclick = async () => {
    const login = $('#sheetLogin').value.trim(), own = how(), typed = own ? $('#sheetPwOwn').value : '';
    if (!login && $('#sheetPwOn').checked){ $('#sheetErr').textContent = 'Give the Windows sign-in name.'; $('#sheetLogin').focus(); return; }
    if (own && !typed.trim()){ $('#sheetErr').textContent = 'Type the password to print.'; $('#sheetPwOwn').focus(); return; }
    const deviceIds = [...$$('[data-sdev]:checked')].map(c => c.dataset.sdev);
    try {
      const lang = $('#sheetLang').value;
      try { localStorage.setItem('ni-sheet-lang', lang); } catch { /* not kept in this browser */ }
      const r = await call('POST', 'api/sheets', { userId: u.id, deviceIds, login, note: $('#sheetNote').value, password: own ? 'once' : $('#sheetPwOn').checked, lang });
      $('#sheetPwOwn').value = '';
      await sheetModal(u, r, { only });
      /* Printed with the typed password; the kept sheet has none, and the page keeps none either. */
      printSheet(own ? { ...r.sheet, password: typed } : r.sheet);
      if (own) toast('Printed. The password was not stored.');
    } catch (e) { $('#sheetErr').textContent = e.message; }
  };
  const open = async id => (await call('GET', 'api/sheets/' + encodeURIComponent(id))).sheet;
  $$('[data-sprint]').forEach(b => b.onclick = async () => { try { printSheet(await open(b.dataset.sprint)); } catch (e) { toast(e.message); } });
  $$('[data-schanged]').forEach(b => b.onclick = async () => {
    try { await call('POST', `api/sheets/${encodeURIComponent(b.dataset.schanged)}/changed`); toast('The password is removed from the kept sheet'); sheetModal(u); } catch (e) { toast(e.message); }
  });
  $$('[data-sdel]').forEach(b => b.onclick = async () => {
    if (!confirm('Delete this sheet? It cannot be printed again.')) return;
    try { await call('DELETE', 'api/sheets/' + encodeURIComponent(b.dataset.sdel)); toast('Sheet deleted'); sheetModal(u); } catch (e) { toast(e.message); }
  });
}
