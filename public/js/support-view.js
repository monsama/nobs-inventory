/* Support ends on the page: a device's Windows and SQL Server support (support.js) with the dates in use (the built-in
   ones and those saved under Settings → Device types → Support dates), in words, for the list's icon, the device's
   page, the filter and the Table. */
import { dayText, setSupportIs, st } from './01-core.js';
import { supportOf, supportRows, SUPPORT_PRODUCTS } from './support.js';

/* The rows, made again only when the saved ones change. */
let rowsFor = null, rows = [];
export const supportTable = () => { if (rowsFor !== st.support) { rowsFor = st.support; rows = supportRows(st.support); } return rows; };
/* The SQL Server versions the server found on each device (api/software/sql, server-load.js): the page reads a device's
   software only for its page, so the others go by these. */
export const SQL_VERSIONS = new Map();
export const deviceSupport = o => supportOf(o, st.support, Date.now(), supportTable(), SQL_VERSIONS.get(o.id) || null);
export const SUPPORT_WORD = { ended: 'Support ended', soon: 'Support ends soon', regular: 'Security updates only', ok: 'Supported', unknown: 'Support not known' };
/* One product's support in words: "Windows Server 2016: regular support ended 11.01.2022, security updates until 12.01.2027". */
export function supportLine(i){
  const r = i.row;
  if (!r) return `${i.label}: no support dates for it (Settings → Device types → Support dates)`;
  const reg = r.regular, sec = r.security || r.regular, past = d => Date.parse(d + 'T23:59:59Z') < Date.now();
  const guess = i.guess === 'edition' ? ' (edition not known: Home / Pro dates)' : i.guess === 'version' ? ' (version not known: the last version\'s dates)' : '';
  const one = !r.security || r.security === r.regular;
  if (one) return `${i.label}${guess}: support ${past(sec) ? 'ended' : 'until'} ${dayText(sec)}`;
  return `${i.label}${guess}: regular support ${past(reg) ? 'ended' : 'until'} ${dayText(reg)}, security updates ${past(sec) ? 'ended' : 'until'} ${dayText(sec)}`;
}
export const supportTip = sp => sp.items.map(supportLine).join('\n');
/* The sidebar's filter: support ended, ends within half a year, or only security updates left. */
export const SUPPORT_FILTERS = { ended: 'Support ended', soon: 'Ends within 6 months', regular: 'Security updates only' };
export const SUPPORT_TIPS = { ended: 'Windows or SQL Server without security updates any more',
  soon: 'Windows or SQL Server whose security updates end within six months', regular: 'Regular support has ended; security updates go on' };
export const supportFilter = (o, k) => o.status !== 'retired' && deviceSupport(o).state === k;
setSupportIs(supportFilter);
/* The device page's key fact: each product short, with when its support ends ("Windows Server 2016 until 12.01.2027",
   "SQL Server 2014 ended"); the full lines in the tooltip. null: neither Windows nor SQL Server found. */
export function supportFact(o){
  const sp = deviceSupport(o);
  if (!sp.items.length) return null;
  const short = i => { const n = `${SUPPORT_PRODUCTS[i.product]} ${i.version}`, r = i.row; if (!r) return `${n}: not known`;
    const sec = r.security || r.regular; return i.state === 'ended' ? `${n} ended` : `${n} until ${dayText(sec)}`; };
  return { text: sp.items.map(short).join(' · '), parts: sp.items.map(i => ({ text: short(i), state: i.state })), tip: supportTip(sp), state: sp.state };
}
