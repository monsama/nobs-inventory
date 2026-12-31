/* The same person found twice: by Lansweeper (a login or a name), the directory (LDAP), Microsoft Entra or by hand.
   Strong signs are a shared login, e-mail or user principal name, read the way each source writes them (CORP\amuster,
   amuster@corp.example, AMuster); a weak sign is the same name, in any order and with or without accents ("Muster,
   Anna" is Anna Muster). Two directory accounts are never one person, and a pair marked as not the same is left out.
   Shared by the page (Settings → Users) and the server (the merge, and the syncs reading aliases). No DOM. */
const low = v => String(v || '').trim().toLowerCase();
/* A login without its domain: CORP\amuster and amuster@corp.example are amuster. */
export const loginCore = v => { const t = low(v); return t.includes('\\') ? t.slice(t.lastIndexOf('\\') + 1) : t; };
const localPart = v => { const t = low(v); return t.includes('@') ? t.slice(0, t.indexOf('@')) : t; };
export const normName = v => {
  let t = String(v || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/ß/g, 'ss');
  if (t.includes(',')) { const [last, first] = t.split(',', 2); t = `${first} ${last}`; }
  return t.split(/[^a-z0-9]+/).filter(w => w.length > 1).sort().join(' ');
};
/* The strong keys of a person: logins, e-mail and UPN, full and without the domain, and the aliases kept from merges. */
export function strongKeys(u) {
  const out = new Set();
  const add = v => { const t = low(v); if (!t || t.length < 3) return; out.add(t); const c = loginCore(t), l = localPart(c); if (c.length >= 3) out.add(c); if (l.length >= 3) out.add(l); };
  add(u.login || lsLoginName(u)); add(u.entra && u.entra.upn); add(u.profile && u.profile.mail);
  for (const a of u.aliases || []) if (!/\s/.test(a)) add(a);
  return out;
}
const nameKeys = u => new Set([normName(u.name), ...(u.aliases || []).filter(a => /\s/.test(a)).map(normName)].filter(k => k.includes(' ')));
export const pairKey = (a, b) => [String(a), String(b)].sort().join('|');

/* Groups of people who look like one: [{ ids: [...], why: 'login' | 'name' }]. Strong signs first; a name match only for
   people no strong sign tells apart (two different logins with the same name are two people). */
export function duplicateGroups(users, notSame = []) {
  const skip = new Set(notSame), list = (users || []).filter(u => u && u.id);
  const parent = new Map(list.map(u => [u.id, u.id])), why = new Map();
  const find = x => { while (parent.get(x) !== x) { parent.set(x, parent.get(parent.get(x))); x = parent.get(x); } return x; };
  const ok = (a, b) => a.id !== b.id && !(a.source === 'ldap' && b.source === 'ldap') && !skip.has(pairKey(a.id, b.id));
  const join = (a, b, w) => { const ra = find(a.id), rb = find(b.id); if (ra === rb) return; parent.set(rb, ra); why.set(ra, why.get(ra) === 'login' || w === 'login' || why.get(rb) === 'login' ? 'login' : 'name'); };
  const byKey = new Map();
  for (const u of list) for (const k of strongKeys(u)) byKey.set(k, [...(byKey.get(k) || []), u]);
  for (const group of byKey.values()) for (let i = 1; i < group.length; i++) if (ok(group[0], group[i])) join(group[0], group[i], 'login');
  /* Different logins on both sides tell two people apart, even with the same name. */
  const logins = u => new Set([u.login, ...(u.aliases || []).filter(a => !/\s/.test(a))].map(loginCore).filter(Boolean));
  const differ = (a, b) => { const la = logins(a), lb = logins(b); return la.size && lb.size && ![...la].some(x => lb.has(x)); };
  const byName = new Map();
  for (const u of list) for (const k of nameKeys(u)) byName.set(k, [...(byName.get(k) || []), u]);
  for (const group of byName.values()) for (let i = 0; i < group.length; i++) for (let j = i + 1; j < group.length; j++)
    if (ok(group[i], group[j]) && !differ(group[i], group[j])) join(group[i], group[j], 'name');
  const groups = new Map();
  for (const u of list) { const r = find(u.id); groups.set(r, [...(groups.get(r) || []), u.id]); }
  return [...groups.entries()].filter(([, ids]) => ids.length > 1).map(([r, ids]) => ({ ids, why: why.get(r) || 'name' }));
}
/* Which record to keep: the directory's, then Entra's, then one made here, then Lansweeper's; then the one with a login. */
const RANK = { ldap: 0, entra: 1, manual: 2, lansweeper: 3 };
export const keepOf = people => [...people].sort((a, b) => (RANK[a.source] ?? 2) - (RANK[b.source] ?? 2) || (Number(!!b.login) - Number(!!a.login)) || String(a.id).localeCompare(String(b.id)))[0];

/* Merges the person drop into keep in s (users, objs): devices move, what keep lacks is taken over, drop's login and
   name are kept as aliases (so a sync finds the person again), drop goes. Returns { moved } or throws. */
export function mergePeople(s, keepId, dropId, stamp = '') {
  const keep = s.users.find(u => u.id === keepId), drop = s.users.find(u => u.id === dropId);
  if (!keep || !drop || keep === drop) throw new Error('Pick two different people.');
  if (drop.source === 'ldap') throw new Error(`${drop.name} comes from the directory: keep that one and merge the other into it.`);
  let moved = 0;
  for (const o of s.objs) if (o.uid === drop.id) { o.uid = keep.id; o.user = keep.name; moved++; if (stamp && s.history) (s.history[o.id] ||= []).unshift({ t: stamp, msg: `User ${drop.name} merged into ${keep.name}` }); }
  if (!keep.dept && drop.dept) keep.dept = drop.dept;
  /* A record switched off lends nothing that signs in (its login, its Entra id, its mail address SSO matches by): the
     person kept would sign in as the account that was switched off. Its login stays an alias, for the syncs. */
  const off = drop.active === false;
  if (!keep.profile && drop.profile && !off) keep.profile = drop.profile;
  if (!keep.entra && drop.entra && !off) keep.entra = drop.entra;
  if (!keep.login && drop.login && !off) keep.login = drop.login;
  const ROLE = { admin: 2, viewer: 1, none: 0 };
  /* A merge never widens what the person sees: the role taken from the other record comes with its sites and Own
     devices only; with the same role, the narrower of the two. */
  const scope = u => ({ sites: Array.isArray(u.sites) && u.sites.length ? u.sites : null, own: u.own === true });
  const setScope = ({ sites, own }) => { if (sites) keep.sites = [...sites]; else delete keep.sites; if (own) keep.own = true; else delete keep.own; };
  const rk = ROLE[keep.role] ?? 0, rd = ROLE[drop.role] ?? 0;
  /* Where the role came from goes with it (roleBy: the group rule that gave it), so leaving the group still takes it
     away; with the same role on both, a role given by hand wins. */
  /* A record switched off gives no role: it cannot sign in, and a merge must not lend it to one that can. */
  if (rd > rk && drop.active !== false) { keep.role = drop.role; setScope(scope(drop)); if (drop.roleBy) keep.roleBy = drop.roleBy; else delete keep.roleBy; }
  else if (rd === rk && rd > 0 && drop.active !== false) {
    if (!(keep.roleBy && drop.roleBy)) delete keep.roleBy;
    /* Both limited to sites: only those both may see; none in common leaves Own devices, the narrowest (an empty list
       would mean every site). */
    const a = scope(keep), b = scope(drop), both = a.sites && b.sites ? a.sites.filter(x => b.sites.includes(x)) : null;
    setScope(both && !both.length ? { sites: null, own: true } : { sites: both || a.sites || b.sites, own: a.own || b.own });
  }
  /* Switched back on only when Entra had switched the kept record off: one an admin switched off (or a restore brought
     back off) stays off, whatever the other record was. */
  if (drop.active !== false && keep.active === false && keep.source !== 'ldap' && keep.entraOff === true) { keep.active = true; delete keep.entraOff; delete keep.leftAt; delete keep.leftBy; }
  /* The other record's login and aliases, and its name when it is a full name (with a space) or a login Lansweeper used
     as the name: a one-word name such as "Max" would read as a login, and find the person by someone else's account. */
  const dropName = /\s/.test(String(drop.name || '').trim()) || lsLoginName(drop) ? drop.name : '';
  /* The other record's first, then the kept one's: with logins sorted before names, a merged login is never the one cut. */
  const aliases = new Set();
  for (const v of [drop.login, dropName, ...(drop.aliases || []), ...(keep.aliases || [])]) if (v && low(v) !== low(keep.login) && low(v) !== low(keep.name)) aliases.add(String(v).slice(0, 120));
  /* At most 20: logins first (they find the person; a name only suggests). */
  if (aliases.size) keep.aliases = [...aliases].sort((x, y) => +/\s/.test(x) - +/\s/.test(y)).slice(0, 20);
  s.users = s.users.filter(u => u !== drop);
  return { moved };
}
/* The keys that say for sure two records are one person: a login without its domain (CORP\amuster is amuster), the user
   principal name Entra knows, and the other logins kept as aliases (AD's sAMAccountName and UPN, a merged record's
   login). A name, or only the part of an e-mail before the @, is not enough: those stay suggestions under
   Settings → Users → Duplicates. */
export const exactKeys = u => new Set([u.login, u.entra && u.entra.upn, lsLoginName(u), ...(u.aliases || []).filter(a => !/\s/.test(a))].map(loginCore).filter(k => k.length >= 2));
/* A person Lansweeper made before 0.9.28 has its login as its name and no login ("examplea"): that name is the login. */
/* Not a name the person gave themselves (nameByHand, PUT /api/me): a name typed there is no login of anyone. */
export const lsLoginName = u => u && u.source === 'lansweeper' && !u.login && !u.nameByHand && /^[\p{L}\p{N}_.@'\\-]{2,64}$/u.test(String(u.name || '').trim()) ? String(u.name).trim() : '';
/* Merges the records that share an exact key, after each sync: the directory's record is kept (keepOf), and only records
   a sync made (Lansweeper, Entra) are merged into another, never two directory accounts, an account someone signs in with
   by its own password (hand-made), or a pair marked as not the same. Returns how many records were merged away. */
/* The merges a sync made, on s (not saved with it): the server moves the entry sheets and the sign-in with them on save. */
export const MERGED = Symbol.for('nobs.mergedPeople');
/* Does the merge described above on s.users and notes each one under s[MERGED] for the server. */
export function mergeSamePeople(s, stamp = '') {
  const skip = new Set(s.peopleNotSame || []), byKey = new Map();
  for (const u of s.users || []) for (const k of exactKeys(u)) byKey.set(k, [...(byKey.get(k) || []), u]);
  let n = 0;
  for (const group of byKey.values()) {
    const live = group.filter(u => (s.users || []).includes(u));
    if (live.length < 2) continue;
    const keep = keepOf(live);
    for (const drop of live) {
      if (drop === keep || !['lansweeper', 'entra'].includes(drop.source) || skip.has(pairKey(keep.id, drop.id))) continue;
      /* Not when either is switched off (by an admin, or brought back off by a restore): a sync would take an off record's
         role into a live account, or a live account into an off one. Such a pair stays under Duplicates for an admin. */
      if (keep.active === false || drop.active === false) continue;
      const hadLogin = !!keep.login, what = { keep: keep.id, drop: drop.id, hadLogin, keepName: keep.name, dropName: drop.name, dropSource: drop.source, keepSource: keep.source };
      mergePeople(s, keep.id, drop.id, stamp); n++;
      (s[MERGED] ||= []).push(what);
    }
  }
  return n;
}
