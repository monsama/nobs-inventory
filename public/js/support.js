/* Support ends: until when Microsoft supports a device's Windows and its SQL Server. Two dates per version: regular
   support (mainstream: fixes and improvements) and security updates (extended support: security patches only; after
   it the version has no support at all). Windows 10 and 11 have one end per version and edition: both dates are it.
   The dates built in here are Microsoft's (learn.microsoft.com/lifecycle, checked 2026-12-29); Settings → Device types → Support dates
   adds future versions or changes a date (a paid ESU moves the security date out), and those rows win. Shared by the
   page and the server's checks. No DOM. */

/* A row: product (win11, win10, win, server, sql), version (23H2, LTSC 2019, 2019, 2012 R2, 8.1), edition (ent:
   Enterprise and Education, pro: Home and Pro, iot: IoT Enterprise; empty where it makes no difference), the end of
   regular support and of security updates (YYYY-MM-DD; security empty: the same as regular). */
const W = (product, version, edition, regular, security = '') => ({ product, version, edition, regular, security });
/* Windows 10 and 11 by version: [version, Home/Pro end, Enterprise/Education end]. */
const CLIENT = {
  win11: [['21H2', '2023-10-10', '2024-10-08'], ['22H2', '2024-10-08', '2025-10-14'], ['23H2', '2025-11-11', '2026-11-10'],
    ['24H2', '2026-10-13', '2027-10-12'], ['25H2', '2027-10-12', '2028-10-10'], ['26H1', '2028-03-14', '2029-03-13'],
    ['26H2', '2028-10-10', '2029-10-09']],
  win10: [['1507', '2017-05-09', '2017-05-09'], ['1511', '2017-10-10', '2018-04-10'], ['1607', '2018-04-10', '2019-04-09'],
    ['1703', '2018-10-09', '2019-10-08'], ['1709', '2019-04-09', '2020-10-13'], ['1803', '2019-11-12', '2021-05-11'],
    ['1809', '2020-11-10', '2021-05-11'], ['1903', '2020-12-08', '2020-12-08'], ['1909', '2021-05-11', '2022-05-10'],
    ['2004', '2021-12-14', '2021-12-14'], ['20H2', '2022-05-10', '2023-05-09'], ['21H1', '2022-12-13', '2022-12-13'],
    ['21H2', '2023-06-13', '2024-06-11'], ['22H2', '2025-10-14', '2025-10-14']],
};
export const SUPPORT_BUILTIN = [
  ...Object.entries(CLIENT).flatMap(([p, rows]) => rows.flatMap(([v, pro, ent]) => [W(p, v, 'pro', pro), W(p, v, 'ent', ent)])),
  W('win10', 'LTSB 2015', '', '2020-10-13', '2025-10-14'), W('win10', 'LTSB 2016', '', '2021-10-12', '2026-10-13'),
  W('win10', 'LTSC 2019', '', '2024-01-09', '2029-01-09'), W('win10', 'LTSC 2021', '', '2027-01-12'),
  W('win10', 'LTSC 2021', 'iot', '2027-01-12', '2032-01-13'),
  W('win11', 'LTSC 2024', '', '2029-10-09'), W('win11', 'LTSC 2024', 'iot', '2029-10-09', '2034-10-10'),
  W('win', '7', '', '2015-01-13', '2020-01-14'), W('win', '8', '', '2016-01-12'), W('win', '8.1', '', '2018-01-09', '2023-01-10'),
  W('server', '2003', '', '2010-07-13', '2015-07-14'), W('server', '2008', '', '2015-01-13', '2020-01-14'), W('server', '2008 R2', '', '2015-01-13', '2020-01-14'),
  W('server', '2012', '', '2018-10-09', '2023-10-10'), W('server', '2012 R2', '', '2018-10-09', '2023-10-10'),
  W('server', '2016', '', '2022-01-11', '2027-01-12'), W('server', '2019', '', '2024-01-09', '2029-01-09'),
  W('server', '2022', '', '2026-10-13', '2031-10-14'), W('server', '2025', '', '2029-11-13', '2034-11-14'),
  W('sql', '2005', '', '2011-04-12', '2016-04-12'), W('sql', '2008', '', '2014-07-08', '2019-07-09'), W('sql', '2008 R2', '', '2014-07-08', '2019-07-09'),
  W('sql', '2012', '', '2017-07-11', '2022-07-12'), W('sql', '2014', '', '2019-07-09', '2024-07-09'),
  W('sql', '2016', '', '2021-07-13', '2026-07-14'), W('sql', '2017', '', '2022-10-11', '2027-10-12'),
  W('sql', '2019', '', '2025-02-28', '2030-01-08'), W('sql', '2022', '', '2028-01-11', '2033-01-11'),
  W('sql', '2025', '', '2031-01-06', '2036-01-06'),
];
export const SUPPORT_PRODUCTS = { win11: 'Windows 11', win10: 'Windows 10', win: 'Windows', server: 'Windows Server', sql: 'SQL Server' };
export const SUPPORT_EDITIONS = { '': 'Any edition', ent: 'Enterprise / Education', pro: 'Home / Pro', iot: 'IoT Enterprise' };
export const supportKey = r => `${r.product}|${String(r.version || '').trim().toLowerCase()}|${r.edition || ''}`;
/* A row as people read it: Windows 11 23H2 Enterprise / Education, Windows 10 Enterprise LTSC 2019, SQL Server 2019. */
export const supportLabel = r => {
  const ltsc = /^lts[bc]\b/i.test(r.version || '');
  const ed = r.edition === 'iot' ? 'IoT Enterprise' : ltsc ? 'Enterprise' : r.edition ? SUPPORT_EDITIONS[r.edition] : '';
  return ltsc ? `${SUPPORT_PRODUCTS[r.product]} ${ed} ${r.version}` : `${SUPPORT_PRODUCTS[r.product] || r.product} ${r.version}${ed ? ' ' + ed : ''}`;
};
/* The rows in use: the built-in ones with the saved ones over them (same product, version and edition), and the saved
   ones the built-in table has not got. */
export function supportRows(custom){
  /** @type {Map<string, any>} */ const by = new Map(SUPPORT_BUILTIN.map(r => [supportKey(r), { ...r, builtin: true, saved: false }]));
  for (const r of Array.isArray(custom) ? custom : []) if (r && Object.hasOwn(SUPPORT_PRODUCTS, r.product) && typeof r.version === 'string' && r.version && typeof r.regular === 'string') {
    const k = supportKey(r), b = by.get(k);
    by.set(k, { ...r, builtin: !!b, changed: !!b, saved: true, was: b ? { regular: b.regular, security: b.security } : undefined });
  }
  return [...by.values()];
}

/* Windows builds: 10.0.xxxxx says the version. A server and a Windows 11 24H2 share 26100: the text says which. */
const SERVER_BUILD = { 6001: '2008', 6002: '2008', 6003: '2008', 7600: '2008 R2', 7601: '2008 R2', 9200: '2012', 9600: '2012 R2', 14393: '2016', 17763: '2019', 20348: '2022', 26100: '2025' };
const WIN10_BUILD = { 10240: '1507', 10586: '1511', 14393: '1607', 15063: '1703', 16299: '1709', 17134: '1803', 17763: '1809', 18362: '1903', 18363: '1909', 19041: '2004', 19042: '20H2', 19043: '21H1', 19044: '21H2', 19045: '22H2' };
const WIN11_BUILD = { 22000: '21H2', 22621: '22H2', 22631: '23H2', 26100: '24H2', 26200: '25H2', 26300: '26H2', 28000: '26H1' };
const LTSC_BUILD = { 10240: 'LTSB 2015', 14393: 'LTSB 2016', 17763: 'LTSC 2019', 19044: 'LTSC 2021', 26100: 'LTSC 2024' };
/* The Windows a device runs, as a row's product, version and edition, from its system's text ("Windows 11 Enterprise
   (10.0.22631)", "Windows Server 2019 Standard", "Win 2012 R2", "Windows 10 Pro"). null: not Windows, or not known
   which version (a Windows 11 without its build). guess: what was assumed (the edition, or Windows 10's version). */
export function windowsOf(osText){
  const l = String(osText || '').toLowerCase().replace(/\s+/g, ' ').trim();
  if (!l || !/\bwin/.test(l)) return null;
  const b = /\b10\.0\.(\d{4,5})\b/.exec(l), build = b ? +b[1] : 0;
  const srv = l.match(/windows ?server ?(\d{4})( ?r2)?/) || l.match(/\b(?:win(?:dows)?|server) ?(200[38]|201[26]|2019|202[25])( ?r2)?\b/);
  if (srv && srv[1]) return { product: 'server', version: srv[1] + (srv[2] ? ' R2' : ''), edition: '' };
  if (/server/.test(l)) { const v = SERVER_BUILD[build] || SERVER_BUILD[+((/\b6\.\d\.(\d{4})\b/.exec(l) || [])[1] || 0)]; return v ? { product: 'server', version: v, edition: '' } : null; }
  const old = l.match(/\bwin(?:dows)? ?(7|8\.1|8)\b/);
  if (old) return { product: 'win', version: old[1], edition: '' };
  const is11 = /\bwin(?:dows)? ?11\b/.test(l) || build >= 22000, is10 = !is11 && (/\bwin(?:dows)? ?10\b/.test(l) || (build >= 10240 && build < 22000));
  if (!is11 && !is10) return null;
  const product = is11 ? 'win11' : 'win10';
  if (/\blts[bc]\b/.test(l)) {
    const year = (/\blts[bc] ?(20\d\d)\b/.exec(l) || /\b(20\d\d) ?lts[bc]\b/.exec(l) || [])[1], v = year ? (+year < 2019 ? 'LTSB ' : 'LTSC ') + year : LTSC_BUILD[build];
    return v ? { product, version: v, edition: /\biot\b/.test(l) ? 'iot' : '' } : null;
  }
  /* Pro Education and Pro for Workstations go by the Home / Pro dates. */
  const pro = /\b(pro|home|professional|core)\b/.test(l), ent = !pro && /enterprise|education|\biot\b/.test(l);
  const edition = ent ? 'ent' : 'pro', edGuess = !ent && !pro;
  const version = (is11 ? WIN11_BUILD : WIN10_BUILD)[build] || (/\b(\d{2}h\d|1[5-9]0\d|2004)\b/i.exec(l) || [])[1]?.toUpperCase();
  /* Windows 10 without its version: every version has ended by 22H2's end, the last one, so that is what it goes by. */
  if (!version) return is10 ? { product, version: '22H2', edition, guess: 'version' } : null;
  return { product, version, edition, ...(edGuess ? { guess: 'edition' } : {}) };
}
/* The SQL Server versions installed, from the software list: the engine's own entry ("Microsoft SQL Server 2019
   (64-bit)", "SQL Server 2019 Database Engine Services"), not its tools (Management Studio, Native Client, Setup). */
const SQL_NAME = /\bsql server (20\d\d)( r2)?\b/i, SQL_TOOL = /management studio|native client|odbc|ole ?db|setup|browser|writer|vss|compact|localdb|language service|data-tier|clr types|shared management|policies|tools|redist|report|integration|analysis|common files|documentation|books online|upgrade advisor|migration|connector|jdbc|cli|powershell|sdk|smo/i;
const SQL_MAJOR = { 9: '2005', 10: '2008', 11: '2012', 12: '2014', 13: '2016', 14: '2017', 15: '2019', 16: '2022', 17: '2025' };
export function sqlOf(software){
  const out = new Set();
  for (const s of Array.isArray(software) ? software : []) {
    const name = String(s && s.name || ''), m = SQL_NAME.exec(name);
    if (!m || SQL_TOOL.test(name.replace(/database engine services/i, ''))) continue;
    if (!(/\((32|64)-bit\)\s*$/i.test(name) || /database engine services/i.test(name) || /sql server 20\d\d( r2)?\s*$/i.test(name))) continue;
    let v = m[1] + (m[2] ? ' R2' : '');
    /* The version says 2008 R2 (10.50) where the name only says 2008. */
    const ver = /^(\d+)\.(\d+)/.exec(String(s.version || ''));
    if (ver && SQL_MAJOR[+ver[1]]) v = +ver[1] === 10 && +ver[2] >= 50 ? '2008 R2' : SQL_MAJOR[+ver[1]];
    out.add(v);
  }
  return [...out].map(version => ({ product: 'sql', version, edition: '' }));
}

const DAY = 86400000, SOON_DAYS = 183;
/* The end of a day: support ends after its last day (as the words say, "until 13.10.2026"). */
const dayOf = v => { const t = Date.parse(String(v || '') + 'T23:59:59Z'); return Number.isNaN(t) ? null : t; };
/* What one product's support says on a day: ended (no security updates any more), soon (they end within half a year),
   regular (regular support has ended, security updates go on), ok, or unknown (no row for it). */
export function supportState(row, today = Date.now()){
  if (!row) return 'unknown';
  const reg = dayOf(row.regular), sec = dayOf(row.security) ?? reg;
  if (sec !== null && sec < today) return 'ended';
  if (sec !== null && sec - today < SOON_DAYS * DAY) return 'soon';
  if (reg !== null && reg < today) return 'regular';
  return 'ok';
}
const RANK = { ended: 4, soon: 3, regular: 2, ok: 1, unknown: 0 };
/* A device's Windows and SQL Server with their rows and states, the worst first, and the worst state ('' for none).
   sql: the SQL Server versions found by the server, for a device whose software list is not at hand. */
export function supportOf(o, custom, today = Date.now(), rows = supportRows(custom), sql = null){
  if (!o) return { items: [], state: '' };
  const mine = new Map(rows.filter(r => r.saved).map(r => [supportKey(r), r])), by = new Map(rows.map(r => [supportKey(r), r]));
  const sqls = !Object.hasOwn(o, 'software') && Array.isArray(sql) ? sql.map(version => ({ product: 'sql', version: String(version), edition: '' })) : sqlOf(o.software);
  const found = [windowsOf(o.os), ...sqls].filter(Boolean);
  /* A saved row wins, its edition's or one for any edition (a paid ESU for all of them), then Microsoft's. */
  const items = found.map(p => { const k = supportKey(p), ka = supportKey({ ...p, edition: '' });
    const row = mine.get(k) || mine.get(ka) || by.get(k) || by.get(ka) || null; return { ...p, label: supportLabel(row || p), row, state: supportState(row, today) }; })
    .sort((a, b) => RANK[b.state] - RANK[a.state]);
  return { items, state: items.length ? items[0].state : '' };
}

/* The saved rows, as the server checks them: up to 200, each a product, a version, an edition and dates. */
export function supportProblem(v){
  if (v === undefined || v === null) return '';
  if (!Array.isArray(v) || v.length > 200) return 'Support dates are a list of up to 200 rows.';
  const day = x => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x);
  for (const r of v) {
    if (!r || typeof r !== 'object' || Array.isArray(r) || typeof r.product !== 'string' || !Object.hasOwn(SUPPORT_PRODUCTS, r.product)) return 'A support row names Windows 11, Windows 10, Windows, Windows Server or SQL Server.';
    if (typeof r.version !== 'string' || !r.version.trim() || r.version.length > 30) return 'A support row has a version of up to 30 characters.';
    if (r.edition !== undefined && (typeof r.edition !== 'string' || !Object.hasOwn(SUPPORT_EDITIONS, r.edition))) return 'A support row\'s edition is Enterprise / Education, Home / Pro, IoT Enterprise or any.';
    if (!day(r.regular) || !(r.security === undefined || r.security === '' || day(r.security))) return 'A support row has the day its regular support ends, and maybe its security updates, as YYYY-MM-DD.';
    if (r.security && r.security < r.regular) return 'A support row\'s security updates end on or after its regular support.';
    if (Object.keys(r).some(k => !['product', 'version', 'edition', 'regular', 'security'].includes(k))) return 'A support row has a product, version, edition and two dates.';
  }
  return '';
}
