/* When a record without a serial number that has exactly the name of a device with one is a second record of it (Pending
   devices, the "Probably …" chip, "Merge second records"). Shared by the page and the server.
   - Only a host name counts: one word (letters, digits, - and _), carried by no more than the two records. A name with
     spaces, or one many devices share ("Instant On - Hewlett Packard Enterprise" on 18 access points), names a model,
     and each such device is its own.
   - A computer's second record is its dock or USB network adapter: another MAC address is what it has. Any other device
     with another MAC address than the device is another device. */
export const TWIN_COMPUTERS = ['pc', 'notebook'];
export const hostLike = n => /^[a-z0-9][a-z0-9_-]{0,62}$/i.test(String(n || '').trim());
const macOf = m => String(m || '').toLowerCase().replace(/[^0-9a-f]/g, '');
/* The host name of a DNS name (srv02.corp.example → srv02); '' for a name that is none: one with spaces (a model's name,
   "Drucker 2.OG"), an address, a short name. */
export const dnsHost = n => { const k = String(n || '').trim().toLowerCase();
  if (!k.includes('.') || /\s/.test(k) || /^\d{1,3}(\.\d{1,3}){3}$/.test(k)) return '';
  const parts = k.split('.'); return parts.every(Boolean) && hostLike(parts[0]) ? parts[0] : ''; };
/* The key two names of one host share: the host name of a DNS name, a short host name itself; '' for any other name. */
export const hostKey = n => dnsHost(n) || (hostLike(n) ? String(n).trim().toLowerCase() : '');
/* A short name and a DNS name of it (SRV02, srv02.corp.example): one host. Two DNS names of different domains are two. */
export const shortAndDns = (a, b) => { const x = String(a || '').trim().toLowerCase(), y = String(b || '').trim().toLowerCase();
  return !!x && !!y && x !== y && ((!!dnsHost(x) && hostLike(y) && dnsHost(x) === y) || (!!dnsHost(y) && hostLike(x) && dnsHost(y) === x)); };
/** @param {any} rec the record without a serial number  @param {any} dev the device with one  @param {number} named records of this name, both counted */
export function sameNameTwin(rec, dev, named){
  if (!rec || !dev || !hostLike(rec.name) || named > 2) return false;
  if (!TWIN_COMPUTERS.includes(dev.type)) { const a = macOf(rec.mac), b = macOf(dev.mac); if (a && b && a !== b) return false; }
  return true;
}
