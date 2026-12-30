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
/** @param {any} rec the record without a serial number  @param {any} dev the device with one  @param {number} named records of this name, both counted */
export function sameNameTwin(rec, dev, named){
  if (!rec || !dev || !hostLike(rec.name) || named > 2) return false;
  if (!TWIN_COMPUTERS.includes(dev.type)) { const a = macOf(rec.mac), b = macOf(dev.mac); if (a && b && a !== b) return false; }
  return true;
}
